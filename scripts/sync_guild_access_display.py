"""Upload the validated guild display models to the private Supabase table."""

import argparse
import base64
import gzip
import hashlib
from io import BytesIO
import json
import os
import re
from urllib.parse import urlencode
from urllib.request import urlopen

from export_site_display import ASSET, ORIGIN, ROOT, assert_safe, rewrite, strings, validate_png
from import_supabase import anon_client, rpc, service_client, SupabaseApiError

MAX_WEEKLY_COMPRESSED = 12 * 1024 * 1024
MAX_WEEKLY_EXPANDED = 80 * 1024 * 1024


def pack_weekly_history(history):
    assert_safe(history)
    raw = json.dumps(history, ensure_ascii=False, separators=(',', ':'), allow_nan=False).encode('utf-8')
    if len(raw) > MAX_WEEKLY_EXPANDED:
        raise ValueError('Weekly guild history exceeds the display size limit')
    packed = gzip.compress(raw, mtime=0)
    if len(packed) > MAX_WEEKLY_COMPRESSED:
        raise ValueError('Weekly guild history exceeds the compressed size limit')
    return {'encoding': 'gzip-base64', 'data': base64.b64encode(packed).decode('ascii')}


def unpack_weekly_history(history):
    if not history or 'encoding' not in history:
        return history
    if history['encoding'] != 'gzip-base64' or len(history['data']) > MAX_WEEKLY_COMPRESSED * 4 // 3:
        raise ValueError('Invalid compressed weekly guild history')
    packed = base64.b64decode(history['data'], validate=True)
    with gzip.GzipFile(fileobj=BytesIO(packed)) as archive:
        raw = archive.read(MAX_WEEKLY_EXPANDED + 1)
    if len(raw) > MAX_WEEKLY_EXPANDED:
        raise ValueError('Weekly guild history exceeds the display size limit')
    result = json.loads(raw)
    assert_safe(result)
    return result


def load_guild_models():
    folder = ROOT / "data/site-display"
    manifest = json.loads((folder / "manifest.json").read_bytes())
    models = []
    for record in manifest["files"]:
        name = record["name"]
        if not re.fullmatch(r"guilds|guild-[a-f0-9]{20}", name):
            continue
        snapshot = (folder / f"{name}.json.gz").read_bytes()
        if hashlib.sha256(snapshot).hexdigest() != record["sha256"]:
            raise ValueError(f"Guild display checksum mismatch: {name}")
        model = json.loads(gzip.decompress(snapshot))
        if (model["kind"], model["schemaVersion"], model["name"]) != ("lr-site-display", 1, name):
            raise ValueError(f"Invalid guild display snapshot: {name}")
        assert_safe(model)
        data = model['data']
        if history := data.get('weeklyDefense'):
            data = {**data, 'weeklyDefense': pack_weekly_history(history)}
        models.append({"name": name, "model": data})
    index = next(row["model"] for row in models if row["name"] == "guilds")
    expected = {"guild-" + guild["alias"] for guild in index["guilds"]} | {"guilds"}
    if len(models) != 101 or {row["name"] for row in models} != expected:
        raise ValueError("Guild display export is incomplete")
    return models


def load_weekly_history(guild_alias):
    url = ORIGIN + '/api/local-site-export?' + urlencode({'part': 'guild-weekly', 'alias': guild_alias})
    with urlopen(url, timeout=120) as response:
        history = json.load(response)
    ids = [row['id'] for row in history['snapshots']]
    if not ids or len(ids) != len(set(ids)) or set(ids) != set(history['versions']):
        raise ValueError('Weekly guild display snapshots are incomplete')
    assert_safe(history)

    manifest = json.loads((ROOT / 'data/site-display/manifest.json').read_bytes())
    assets = {}
    for row in manifest['assets']:
        match = re.fullmatch(r'/site-assets/(characters|gear)/([A-Za-z0-9_-]{1,160})\.([a-f0-9]{12})\.png', row['url'])
        if match and match[3] == row['sha256'][:12]:
            assets.setdefault((match[1], match[2]), []).append(row)
    urls = {}
    for local in sorted({value for value in strings(history) if ASSET.fullmatch(value)}):
        matches = assets.get(ASSET.fullmatch(local).groups(), [])
        if len(matches) != 1:
            raise ValueError('Weekly guild history refers to a PNG outside the validated public catalog')
        public, expected = matches[0]['url'], matches[0]['sha256']
        png = (ROOT / 'public' / public.lstrip('/')).read_bytes()
        validate_png(png)
        if hashlib.sha256(png).hexdigest() != expected:
            raise ValueError('Weekly guild history public asset checksum mismatch')
        urls[local] = public
    display = rewrite(history, urls)
    assert_safe(display)
    return display


def merge_weekly_history(previous, new):
    if not previous:
        return new
    snapshots = {row['id']: row for row in previous['snapshots']}
    snapshots.update((row['id'], row) for row in new['snapshots'])
    return {
        'snapshots': sorted(snapshots.values(), key=lambda row: row['capturedAt'], reverse=True),
        'versions': {**previous['versions'], **new['versions']},
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--guild", help="Publish only the detail model for this public guild alias")
    parser.add_argument("--refresh-weekly", action="store_true", help="Add weekly snapshots to the existing private guild model")
    args = parser.parse_args()
    if args.refresh_weekly:
        if not args.guild or not re.fullmatch('[a-f0-9]{20}', args.guild):
            parser.error('--refresh-weekly requires a valid --guild alias')
        weekly = load_weekly_history(args.guild)
        if not args.apply:
            print(f"Validated {len(weekly['snapshots'])} weekly guild snapshots. No remote changes.")
            return
    else:
        models = load_guild_models()
        if args.guild:
            models = [row for row in models if row["name"] == "guild-" + args.guild]
            if not models:
                parser.error("Guild alias is missing from the validated snapshot")
    if not args.apply:
        print(f"Validated {len(models)} guild display models. No remote changes.")
        return

    if not os.environ.get("SUPABASE_SECRET_KEY"):
        raise SystemExit("Load the local sync credentials before using --apply.")
    endpoint = "/rest/v1/guild_private_display"
    client = service_client()
    public = anon_client()
    for operation in (lambda: public.request("GET", endpoint), lambda: rpc(public, "guild_access_display", {"p_name": "guilds"})):
        try:
            operation()
        except SupabaseApiError as error:
            if error.status not in (401, 403, 404):
                raise
        else:
            raise RuntimeError("Anonymous guild data access was not denied")
    if args.refresh_weekly:
        name = 'guild-' + args.guild
        current = client.request('GET', endpoint, params={'name': 'eq.' + name, 'select': 'name,model'})
        if len(current) != 1 or current[0]['name'] != name:
            raise RuntimeError('The existing private guild display was not found')
        model = current[0]['model']
        previous = unpack_weekly_history(model.get('weeklyDefense'))
        published = pack_weekly_history(merge_weekly_history(previous, weekly))
        models = [{'name': name, 'model': {**model, 'weeklyDefense': published}}]
        assert_safe(models)
    saved = client.request("POST", endpoint, params={"on_conflict": "name", "select": "name"},
                           payload=models, prefer="resolution=merge-duplicates,return=representation")
    if {row["name"] for row in saved} != {row["name"] for row in models}:
        raise RuntimeError("Upload receipt did not match the guild display export")
    if args.guild:
        current = client.request("GET", endpoint, params={"name": "eq." + models[0]["name"], "select": "name,model"})
        if current != models:
            raise RuntimeError("Published guild data did not match the validated model")
    print(f"Published {len(saved)} guild display models. Anonymous access denied.")


if __name__ == "__main__":
    main()
