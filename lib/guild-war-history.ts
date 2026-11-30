import 'server-only';

import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { getCharacterReference } from './character-reference';
import { displaySourceText } from './display-text';
import { equipmentName } from './equipment-filters';
import { getNativeGearLabelMap, resolveGearLabel } from './gear-attribute-labels';
import { compareDefenseTower, type TowerComparison } from './guild-war-diff';
import { getGuildWar, type WarRecord } from './guild-war';
import { localDatabase } from './local-game-data';
import { getVerifiedEquipmentList } from './verified-equipment';

type ScreenPosition = {
  position: number;
  element: string | null;
  character: { id: string; name: string; imageUrl: string } | null;
};
type ScreenDefender = { name: string; level: number | null; positions: ScreenPosition[] };
type ScreenTower = { number: number; occupied: number; capacity: number; lineupOpened?: boolean; defenders?: ScreenDefender[] };
type ScreenCopy = {
  sourceKind: 'guildwar-own-weekly-screen'; guildAlias: string; capturedAt: string; towers: ScreenTower[];
};
type Snapshot = {
  id: string; week: string; capturedAt: string; kind: 'defense' | 'screen';
  seasonNo?: number; battleNo?: number | null;
};
export type GuildDefenseHistory = {
  snapshots: Snapshot[];
  selected: Snapshot | null;
  screen: ScreenTower[] | null;
  comparison: { previous: Snapshot; towers: Record<number, TowerComparison> } | null;
};
type PublishedVersion = Pick<GuildDefenseHistory, 'screen' | 'comparison'> & {
  deployment: NonNullable<Awaited<ReturnType<typeof getGuildWar>>>['deployment'];
};
export type PublishedGuildDefenseHistory = {
  snapshots: Snapshot[];
  versions: Record<string, PublishedVersion>;
};
export type PublishedGuildDefensePayload = PublishedGuildDefenseHistory | {
  encoding: 'gzip-base64';
  data: string;
};

export function selectPublishedGuildDefenseHistory(payload: PublishedGuildDefensePayload | undefined, id: string | undefined) {
  if (!payload) return null;
  let history: PublishedGuildDefenseHistory;
  if ('encoding' in payload) {
    if (payload.encoding !== 'gzip-base64' || typeof payload.data !== 'string' || payload.data.length > 16 * 1024 * 1024) {
      throw new Error('每週防禦快照格式不符');
    }
    history = JSON.parse(gunzipSync(Buffer.from(payload.data, 'base64'), { maxOutputLength: 80 * 1024 * 1024 }).toString('utf8'));
  } else {
    history = payload;
  }
  const candidates = history.snapshots.filter(snapshot => {
    const version = history.versions[snapshot.id];
    const view = snapshot.kind === 'screen' ? version?.screen : version?.deployment;
    return view && Number.isFinite(Date.parse(snapshot.capturedAt));
  })
    .map(snapshot => ({ ...snapshot, week: defenseWeek(snapshot.capturedAt) }));
  const { snapshots, selected } = latestWeeklyDefense(candidates, id);
  const version = selected ? history.versions[selected.id] : undefined;
  const view: GuildDefenseHistory = {
    snapshots, selected, screen: version?.screen ?? null, comparison: version?.comparison ?? null,
  };
  return { view, deployment: version?.deployment ?? null };
}

const alias = (value: string) => createHash('sha256').update(value).digest('hex').slice(0, 20);
const date = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' });
const dayMs = 24 * 60 * 60 * 1000;

function weekTuesday(day: Date) {
  day.setUTCDate(day.getUTCDate() + 1 - (day.getUTCDay() + 6) % 7);
  return day;
}

export function defenseWeek(timestamp: string) {
  const parts = date.formatToParts(new Date(timestamp));
  const part = (name: string) => Number(parts.find(value => value.type === name)?.value);
  const taipei = new Date(Date.UTC(part('year'), part('month') - 1, part('day')));
  // Monday's adjustment belongs to the cycle named for the following Tuesday.
  return weekTuesday(taipei).toISOString().slice(0, 10);
}

function latestWeeklyDefense(candidates: Snapshot[], id: string | undefined) {
  const requestedWeek = candidates.find(snapshot => snapshot.id === id)?.week;
  const byWeek = new Map<string, Snapshot>();
  for (const snapshot of [...candidates].sort((a, b) => Date.parse(b.capturedAt) - Date.parse(a.capturedAt))) {
    if (!byWeek.has(snapshot.week)) byWeek.set(snapshot.week, snapshot);
  }
  const snapshots = [...byWeek.values()];
  return { snapshots, selected: (requestedWeek ? byWeek.get(requestedWeek) : undefined) ?? snapshots[0] ?? null };
}

export function defenseWeekLabel(week: string) {
  const tuesday = Date.parse(`${week}T00:00:00Z`);
  const year = new Date(tuesday + 2 * dayMs).getUTCFullYear();
  const first = weekTuesday(new Date(Date.UTC(year, 0, 4)));
  const number = 1 + (tuesday - first.getTime()) / (7 * dayMs);
  return `第 ${number} 週 · ${week.replaceAll('-', '/')}`;
}

function validScreenDefenders(tower: ScreenTower) {
  if (tower.defenders === undefined) return true;
  return Array.isArray(tower.defenders) && tower.defenders.length <= tower.occupied && tower.defenders.every(defender =>
    defender && typeof defender.name === 'string' && defender.name.trim().length > 0 && defender.name.length <= 80 &&
    (defender.level === null || (Number.isInteger(defender.level) && defender.level > 0)) &&
    Array.isArray(defender.positions) && defender.positions.length <= 20 &&
    defender.positions.every(slot => slot && Number.isInteger(slot.position) && slot.position > 0 && slot.position <= 20 &&
      (slot.element === null || /^(FIRE|WATER|TREE|LIGHT|DARK)$/.test(slot.element)) &&
      (slot.character === null || (slot.character && /^[A-Za-z0-9_-]+$/.test(slot.character.id) &&
        typeof slot.character.name === 'string' && slot.character.name.trim().length > 0 &&
        /^\/site-assets\/characters\/[A-Za-z0-9_-]+\.[a-f0-9]{12}\.png$/.test(slot.character.imageUrl)))) &&
    new Set(defender.positions.map(slot => slot.position)).size === defender.positions.length);
}

async function screenHistory(guildAlias: string): Promise<ScreenCopy[]> {
  const directory = path.join(process.cwd(), 'data/local/guild-war-weekly');
  const files = await readdir(directory).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  const results = await Promise.all(files.filter(name => /^[\w-]+\.private\.json$/.test(name)).map(async name => {
    let row: ScreenCopy | null;
    try {
      row = JSON.parse(await readFile(path.join(directory, name), 'utf8'));
    } catch (error) {
      if (error instanceof SyntaxError || (error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
    if (row?.sourceKind !== 'guildwar-own-weekly-screen' || row.guildAlias !== guildAlias ||
      !Number.isFinite(Date.parse(row.capturedAt)) || !Array.isArray(row.towers) || row.towers.length !== 10 ||
      row.towers.some(tower => !tower || !Number.isInteger(tower.number) || tower.number < 1 || tower.number > 10 ||
        !Number.isInteger(tower.occupied) || tower.occupied < 0 || !Number.isInteger(tower.capacity) ||
        tower.capacity < 1 || tower.occupied > tower.capacity || !validScreenDefenders(tower)) ||
      new Set(row.towers.map(tower => tower.number)).size !== 10) return null;
    return row;
  }));
  return results.filter((copy): copy is ScreenCopy => copy !== null);
}

async function defenseHistory(guildAlias: string): Promise<WarRecord[]> {
  const database = await localDatabase();
  if (!database) return [];
  try {
    if (!database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='guild_war_sources'").get()) return [];
    const guild = database.prepare(`SELECT DISTINCT guild_id FROM guild_war_sources
      WHERE kind='overview' AND json_extract(payload, '$.side')='ally'`).all().find(row => alias(String(row.guild_id)) === guildAlias);
    if (!guild) return [];
    return database.prepare(`SELECT payload FROM guild_war_sources WHERE guild_id=? AND kind='deployed_defense'
      AND json_extract(payload, '$.side')='ally' ORDER BY captured_at DESC`).all(guild.guild_id)
      .map(row => JSON.parse(String(row.payload)) as WarRecord)
      .filter(record => record.sourceKind === 'verified-guildwar-tower-deployments' &&
        Number.isFinite(Date.parse(record.capturedAt)) && record.towers?.some(tower => tower.readState === 'success'))
      .sort((left, right) => Date.parse(right.capturedAt) - Date.parse(left.capturedAt));
  } finally {
    database.close();
  }
}

export async function getGuildDefenseHistory(guildAlias: string, id: string | undefined, publishing = false) {
  if (process.env.NODE_ENV !== 'development' || !/^[a-f0-9]{20}$/.test(guildAlias)) return null;
  const records = await defenseHistory(guildAlias);
  if (!records.length) return null;
  const screens = await screenHistory(guildAlias);
  const defenses = records.map(record => ({ record, snapshot: {
    id: alias(record.sourceId), week: defenseWeek(record.capturedAt), capturedAt: record.capturedAt,
    kind: 'defense' as const, seasonNo: record.seasonNo, battleNo: record.battleNo,
  } }));
  const visible = screens.map(copy => ({ copy, snapshot: {
    id: alias(`${guildAlias}/${copy.capturedAt}`), week: defenseWeek(copy.capturedAt),
    capturedAt: copy.capturedAt, kind: 'screen' as const,
  } }));
  const candidates: Snapshot[] = [...defenses.map(entry => entry.snapshot), ...visible.map(entry => entry.snapshot)]
    .sort((left, right) => Date.parse(right.capturedAt) - Date.parse(left.capturedAt));
  const { snapshots, selected } = publishing
    ? { snapshots: candidates, selected: candidates.find(snapshot => snapshot.id === id) ?? null }
    : latestWeeklyDefense(candidates, id);
  const index = defenses.findIndex(entry => entry.snapshot.id === selected?.id);
  const deployment = defenses[index]?.record;
  const previous = index >= 0 ? defenses[index + 1] : undefined;
  const view: GuildDefenseHistory = {
    snapshots, selected, screen: visible.find(entry => entry.snapshot.id === selected?.id)?.copy.towers ?? null,
    comparison: null,
  };
  if (deployment && previous) {
    const [characters, equipment, labels] = await Promise.all([getCharacterReference(), getVerifiedEquipmentList(), getNativeGearLabelMap()]);
    const characterNames = new Map(characters?.records.map(record => [record.characterId, record.name]));
    const equipmentNames = new Map(equipment.map(record => [record.itemCode, equipmentName(record)]));
    const oldTowers = new Map(previous.record.towers?.map(tower => [tower.code, tower]));
    view.comparison = {
      previous: previous.snapshot,
      towers: Object.fromEntries((deployment.towers ?? []).map(tower => [tower.code, compareDefenseTower(oldTowers.get(tower.code), tower, {
        character: id => characterNames.get(id) || id,
        equipment: id => equipmentNames.get(id) || id,
        affix: entry => displaySourceText(resolveGearLabel(entry, labels).label) + (publishing ? '' : `（原始階級 ${entry.valueGradeRaw}）`),
      })])),
    };
  }
  return { view, deployment };
}

export async function exportGuildDefenseHistory(guildAlias: string): Promise<PublishedGuildDefenseHistory | null> {
  const history = await getGuildDefenseHistory(guildAlias, undefined, true);
  if (!history) return null;
  const snapshots = history.view.snapshots;
  const versions: PublishedGuildDefenseHistory['versions'] = {};
  for (const { id } of snapshots) {
    const version = await getGuildDefenseHistory(guildAlias, id, true);
    if (!version?.view.selected) throw new Error('公會防禦快照在匯出中變更');
    const { screen, comparison } = version.view;
    const war = version.deployment ? await getGuildWar(guildAlias, undefined, version.deployment) : null;
    versions[id] = { screen, comparison, deployment: war?.deployment ?? null };
  }
  return { snapshots, versions };
}
