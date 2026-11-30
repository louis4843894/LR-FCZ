import * as React from 'react';
import { gzipSync } from 'node:zlib';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { GuildWarPanel } from '../app/_components/guild-war-panel';
import { GuildDefenseHistoryNav, WeeklyDefenseScreen } from '../app/_components/guild-defense-history';
import { defenseWeek, defenseWeekLabel, selectPublishedGuildDefenseHistory, type PublishedGuildDefenseHistory } from '../lib/guild-war-history';

const oldDeployment = {
  seasonNo: 454, battleNo: 2, seasonStatus: 'second_standby', status: 'partial',
  capturedAt: '2026-11-26T10:05:41Z', historicalContext: false,
  uniqueHumanDefenders: 0, unitCount: 0, equippedCount: 0, towers: [],
};

describe('weekly guild defense navigation', () => {
  it('opens the selected screen tower and shows photographed defenders in position order', () => {
    vi.stubGlobal('React', React);
    try {
      const selected = { id: 'latest', week: '2026-12-01', capturedAt: '2026-11-30T14:26:12Z', kind: 'screen' as const };
      const html = renderToStaticMarkup(React.createElement(WeeklyDefenseScreen, {
        history: {
          snapshots: [selected], selected, comparison: null,
          screen: [
            { number: 1, occupied: 1, capacity: 2 },
            { number: 10, occupied: 1, capacity: 4, defenders: [{ name: '駐防者', level: 40, positions: [
              { position: 2, character: null, element: null },
              { position: 1, character: null, element: 'LIGHT' },
            ] }] },
          ],
        },
        towerCode: '10',
      }));
      expect(html).toContain('tower=10&amp;defense=latest#weekly-tower');
      expect(html).toContain('主堡駐防名單');
      expect(html).toContain('駐防者');
      expect(html.indexOf('位置 1')).toBeLessThan(html.indexOf('位置 2'));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('counts Monday adjustment in the coming Tuesday cycle in Taipei', () => {
    expect(defenseWeek('2026-11-29T15:59:59Z')).toBe('2026-11-24');
    expect(defenseWeek('2026-11-29T16:00:00Z')).toBe('2026-12-01');
    expect(defenseWeek('2026-11-30T16:00:00Z')).toBe('2026-12-01');
    expect(defenseWeekLabel('2026-12-01')).toBe('第 49 週 · 2026/12/01');
    expect(defenseWeekLabel(defenseWeek('2027-01-01T07:00:00Z'))).toBe('第 53 週 · 2026/12/29');
  });

  it('selects the same tower overview from compressed and plain history', () => {
    const history: PublishedGuildDefenseHistory = {
      snapshots: [{ id: 'snapshot', week: '2026-11-30', capturedAt: '2026-11-30T14:26:12Z', kind: 'screen' }],
      versions: { snapshot: { screen: [{ number: 10, occupied: 4, capacity: 4, lineupOpened: true }], comparison: null, deployment: null } },
    };
    const plain = selectPublishedGuildDefenseHistory(history, 'snapshot');
    const packed = { encoding: 'gzip-base64' as const, data: gzipSync(JSON.stringify(history)).toString('base64') };
    expect(selectPublishedGuildDefenseHistory(packed, 'snapshot')).toEqual(plain);
    expect(selectPublishedGuildDefenseHistory(packed, 'snapshot')?.view.screen?.[0].occupied).toBe(4);
    expect(plain?.view.selected?.week).toBe('2026-12-01');
  });

  it('opens the latest usable week and maps old links to that week’s newest capture', () => {
    vi.stubGlobal('React', React);
    try {
      const history: PublishedGuildDefenseHistory = {
        snapshots: [
          { id: 'missing', week: '2026-12-07', capturedAt: '2026-12-08T09:00:00Z', kind: 'screen' },
          { id: 'tuesday', week: '2026-11-30', capturedAt: '2026-12-01T03:00:00Z', kind: 'screen' },
          { id: 'monday', week: '2026-11-30', capturedAt: '2026-11-30T14:26:12Z', kind: 'screen' },
          { id: 'original', week: '2026-11-23', capturedAt: oldDeployment.capturedAt, kind: 'defense' },
        ],
        versions: {
          tuesday: { screen: [{ number: 10, occupied: 4, capacity: 4 }], comparison: null, deployment: null },
          monday: { screen: [{ number: 10, occupied: 3, capacity: 4 }], comparison: null, deployment: null },
          original: { screen: null, comparison: null, deployment: oldDeployment },
        },
      };
      const latest = selectPublishedGuildDefenseHistory(history, undefined);
      expect(latest?.view.selected?.id).toBe('tuesday');
      expect(selectPublishedGuildDefenseHistory(history, 'monday')?.view.screen?.[0].occupied).toBe(4);
      expect(selectPublishedGuildDefenseHistory(history, 'original')?.deployment).toBe(oldDeployment);
      const html = renderToStaticMarkup(React.createElement(GuildDefenseHistoryNav, {
        history: latest?.view,
        publishedAt: oldDeployment.capturedAt,
        tower: '10',
      }));
      expect(html).toContain('第 49 週 · 2026/12/01');
      expect(html).toContain('第 48 週 · 2026/11/24');
      expect(html).toContain('defense=tuesday#defense');
      expect(html).toContain('defense=original#defense');
      expect(html).not.toMatch(/本週各次採集|第 \d+ 次|defense=monday|第 50 週|11\/26|11\/30/);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('remains visible above published defenses while weekly data is absent', () => {
    vi.stubGlobal('React', React);
    try {
      const html = renderToStaticMarkup(React.createElement(GuildWarPanel, {
        towerCode: '10',
        war: {
          overview: null, savedConfigurations: [], deployedTeams: 0,
          deployment: {
            ...oldDeployment,
            towers: [{ code: 31, number: 10, label: '主堡', readState: 'not_read', screenObservation: undefined,
              defenderCount: null, defenders: null }],
          },
        },
      }));
      expect(html).toContain('aria-label="每週防禦快照"');
      expect(html).toContain('第 48 週 · 2026/11/24');
      expect(html).toContain('每週快照待同步');
      expect(html.indexOf('每週防禦快照')).toBeLessThan(html.indexOf('選擇防禦塔'));
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
