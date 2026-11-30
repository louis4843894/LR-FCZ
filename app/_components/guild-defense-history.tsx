import Link from 'next/link';
import Image from 'next/image';
import { defenseChangeLabels } from '../../lib/guild-war-diff';
import { defenseWeek, defenseWeekLabel, type GuildDefenseHistory } from '../../lib/guild-war-history';
import { viewerElementName } from '../../lib/defense-viewer';

export function defenseLink(tower?: string, version?: string, q?: string, fragment = 'defense') {
  const search = new URLSearchParams();
  if (tower) search.set('tower', tower);
  if (version) search.set('defense', version);
  if (q) search.set('q', q);
  return `?${search.toString()}#${fragment}`;
}

export function GuildDefenseHistoryNav({ history, publishedAt, tower, q }: {
  history?: GuildDefenseHistory; publishedAt?: string; tower?: string; q?: string;
}) {
  const snapshots = history?.snapshots ?? [];
  const published = publishedAt && Number.isFinite(Date.parse(publishedAt))
    ? { id: undefined, week: defenseWeek(publishedAt) } : undefined;
  const weeks = snapshots.length ? snapshots : published ? [published] : [];
  const selected = history?.selected ?? weeks[0];
  return <div className="war-history">
    <nav className="war-weekly-nav" aria-label="每週防禦快照">
      <strong>每週防禦</strong>
      {weeks.map(({ id, week }) => <Link key={week} aria-current={week === selected?.week ? 'page' : undefined}
        href={defenseLink(tower, id, q)}>{defenseWeekLabel(week)}</Link>)}
    </nav>
    {snapshots.length === 0 && <p className="war-history-status">目前可查看已發布的防禦。每週快照待同步。</p>}
  </div>;
}

export function WeeklyDefenseScreen({ history, towerCode, q }: { history: GuildDefenseHistory; towerCode?: string; q?: string }) {
  if (!history.screen || !history.selected) return null;
  const towers = [...history.screen].sort((a, b) => a.number - b.number);
  const selected = towers.find(tower => String(tower.number) === towerCode) ?? towers[0];
  if (!selected) return null;
  const label = (number: number) => number === 10 ? '主堡' : `${number} 號塔`;
  const opened = towers.filter(tower => tower.defenders !== undefined).length;
  return <div className="war-weekly-summary">
    <h3>駐防畫面</h3>
    {opened > 0 && <p>已整理 {opened}／{towers.length} 座塔的駐防名單，選擇塔號查看。</p>}
    <nav className="war-tower-grid" aria-label="選擇本週防禦塔">
      {towers.map(tower => <Link className="war-tower" prefetch={false} key={tower.number}
        aria-current={tower.number === selected.number ? 'page' : undefined}
        href={defenseLink(String(tower.number), history.selected?.id, q, 'weekly-tower')}>
        <strong>{label(tower.number)}</strong>
        <span>駐防 {tower.occupied}／{tower.capacity}</span>
        {tower.defenders && <span>查看駐防名單</span>}
      </Link>)}
    </nav>
    <section className="war-selected-tower" id="weekly-tower" aria-label={`${label(selected.number)}駐防`}>
      <h3>{label(selected.number)}駐防名單</h3>
      {selected.defenders === undefined ? <p>這份畫面已核對駐防計數。</p> : selected.defenders.length === 0 ? <p>畫面未顯示駐防名單。</p> : <>
        <p>角色依畫面排列。圖鑑候選會標示在位置下方。此畫面未顯示裝備及詞條。</p>
        {selected.defenders.map((defender, index) => <details className="war-defender" key={index} open={index === 0}>
          <summary>
            <h4 className="war-defender-heading">
              <span className="war-defender-name">{defender.name}</span>
              {defender.level !== null && <span className="war-defender-level" data-known="true">Lv. {defender.level}</span>}
            </h4>
            <small>{defender.positions.length} 個已核對位置</small>
          </summary>
          <ol className="war-weekly-positions" aria-label={`${defender.name}的角色位置`}>
            {[...defender.positions].sort((a, b) => a.position - b.position).map(slot => <li key={slot.position}>
              <span>位置 {slot.position}</span>
              {slot.character && <Image src={slot.character.imageUrl} alt="" width={52} height={52} unoptimized />}
              <strong>{slot.character ? slot.character.name : '角色未辨識'}</strong>
              {slot.character && <small>圖鑑候選</small>}
              {slot.element && <span className="war-tower-element" data-element={slot.element}>{viewerElementName(slot.element)}</span>}
            </li>)}
          </ol>
        </details>)}
      </>}
    </section>
  </div>;
}

export function WeeklyDefenseChanges({ history, tower }: { history: GuildDefenseHistory; tower: number }) {
  const comparison = history.comparison;
  if (!comparison && history.selected?.kind === 'defense') return <p>此版本是已保存最早的一份駐防快照。</p>;
  if (!comparison) return null;
  const changes = comparison.towers[tower];
  return <section className="war-weekly-changes" aria-label="此塔配置差異">
    <h4>與上一份完整駐防快照比對</h4>
    {!changes?.comparable ? <p>兩份快照需要都有此塔駐防明細才能比對。</p> : changes.changes.length ? <ul>
      {changes.changes.map(({ kind, defender, detail }, index) => <li key={index}>
        <span className="war-change-badge" data-kind={kind}>{defenseChangeLabels[kind]}</span>
        <span><strong>{defender || '名稱未知'}</strong><br />{detail}</span>
      </li>)}
    </ul> : <p>兩份快照中可核對的欄位沒有變動。來源缺少的欄位保持未知。</p>}
  </section>;
}
