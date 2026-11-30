import Link from 'next/link';
import { defenseChangeLabels } from '../../lib/guild-war-diff';
import { defenseWeek, defenseWeekLabel, type GuildDefenseHistory } from '../../lib/guild-war-history';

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
  const published = publishedAt ? snapshots.find(snapshot =>
    snapshot.kind === 'defense' && Date.parse(snapshot.capturedAt) === Date.parse(publishedAt),
  ) ?? { id: undefined, week: defenseWeek(publishedAt), capturedAt: publishedAt, kind: 'defense' as const } : undefined;
  const entries = published && !published.id ? [...snapshots, published] : [...snapshots];
  entries.sort((a, b) => Date.parse(b.capturedAt) - Date.parse(a.capturedAt));
  const selected = history?.selected ?? published;
  const weeks = [...new Set(entries.map(snapshot => snapshot.week))];
  const versions = entries.filter(snapshot => snapshot.week === selected?.week);
  return <div className="war-history">
    <nav className="war-weekly-nav" aria-label="每週防禦快照">
      <strong>每週防禦</strong>
      {weeks.map(week => <Link key={week} aria-current={week === selected?.week ? 'page' : undefined}
        href={defenseLink(tower, entries.find(snapshot => snapshot.week === week)?.id, q)}>{defenseWeekLabel(week)}</Link>)}
    </nav>
    {snapshots.length === 0 && <p className="war-history-status">目前可查看已發布的防禦。每週快照待同步。</p>}
    {versions.length > 1 && <nav className="war-version-nav" aria-label="本週各次採集">
      {versions.map((version, index) => <Link key={version.id ?? version.capturedAt} aria-current={version.id === selected?.id ? 'page' : undefined}
        href={defenseLink(tower, version.id, q)}>第 {versions.length - index} 次 · {version.kind === 'screen' ? '畫面概況' : '駐防配置'}</Link>)}
    </nav>}
  </div>;
}

export function WeeklyDefenseScreen({ history }: { history: GuildDefenseHistory }) {
  if (!history.screen || !history.selected) return null;
  const opened = history.screen.filter(tower => tower.lineupOpened === true).length;
  return <div className="war-weekly-summary">
    <h3>遊戲畫面概況</h3>
    <p>我方調整防禦期間已核對 {opened}／{history.screen.length} 座塔的駐防畫面。</p>
    <p>完整角色、順序、裝備和詞條等可比對欄位尚待取得。</p>
    <ul className="war-tower-grid" aria-label="我方塔畫面計數">
      {[...history.screen].sort((a, b) => a.number - b.number).map(tower => <li className="war-tower" key={tower.number}>
        <strong>{tower.number === 10 ? '主堡' : `${tower.number} 號塔`}</strong>
        <span>畫面計數 {tower.occupied}／{tower.capacity}</span>
        {tower.lineupOpened === true && <span>已開啟駐防名單</span>}
      </li>)}
    </ul>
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
