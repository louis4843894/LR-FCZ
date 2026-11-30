import * as React from 'react';
import { gzipSync } from 'node:zlib';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { GuildWarPanel } from '../app/_components/guild-war-panel';
import { GuildDefenseHistoryNav } from '../app/_components/guild-defense-history';
import { defenseWeek, defenseWeekLabel, selectPublishedGuildDefenseHistory, type PublishedGuildDefenseHistory } from '../lib/guild-war-history';

describe('weekly guild defense navigation', () => {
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

  it('labels each week with its Tuesday and lists acquisitions by order', () => {
    vi.stubGlobal('React', React);
    try {
      const history: PublishedGuildDefenseHistory = {
        snapshots: [
          { id: 'tuesday', week: '2026-11-30', capturedAt: '2026-12-01T03:00:00Z', kind: 'screen' },
          { id: 'monday', week: '2026-11-30', capturedAt: '2026-11-30T14:26:12Z', kind: 'screen' },
          { id: 'original', week: '2026-11-23', capturedAt: '2026-11-26T10:05:41Z', kind: 'defense' },
        ],
        versions: {},
      };
      const html = renderToStaticMarkup(React.createElement(GuildDefenseHistoryNav, {
        history: selectPublishedGuildDefenseHistory(history, 'tuesday')?.view,
        publishedAt: history.snapshots[2].capturedAt,
        tower: '10',
      }));
      expect(html).toContain('第 49 週 · 2026/12/01');
      expect(html).toContain('第 48 週 · 2026/11/24');
      expect(html).toContain('第 2 次 · 畫面概況');
      expect(html).toContain('第 1 次 · 畫面概況');
      expect(html).toContain('defense=monday#defense');
      expect(html).toContain('defense=original#defense');
      expect(html).not.toMatch(/原有快照|11\/26|11\/30/);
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
            seasonNo: 454, battleNo: 2, seasonStatus: 'second_standby', status: 'partial',
            capturedAt: '2026-11-26T10:05:41Z', historicalContext: false,
            uniqueHumanDefenders: 0, unitCount: 0, equippedCount: 0,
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
