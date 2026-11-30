import * as React from 'react';
import { gzipSync } from 'node:zlib';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { GuildWarPanel } from '../app/_components/guild-war-panel';
import { selectPublishedGuildDefenseHistory, type PublishedGuildDefenseHistory } from '../lib/guild-war-history';

describe('weekly guild defense navigation', () => {
  it('selects the same tower overview from compressed and plain history', () => {
    const history: PublishedGuildDefenseHistory = {
      snapshots: [{ id: 'snapshot', week: '2026-11-30', capturedAt: '2026-11-30T14:26:12Z', kind: 'screen' }],
      versions: { snapshot: { screen: [{ number: 10, occupied: 4, capacity: 4, lineupOpened: true }], comparison: null, deployment: null } },
    };
    const plain = selectPublishedGuildDefenseHistory(history, 'snapshot');
    const packed = { encoding: 'gzip-base64' as const, data: gzipSync(JSON.stringify(history)).toString('base64') };
    expect(selectPublishedGuildDefenseHistory(packed, 'snapshot')).toEqual(plain);
    expect(selectPublishedGuildDefenseHistory(packed, 'snapshot')?.view.screen?.[0].occupied).toBe(4);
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
      expect(html).toContain('原有快照');
      expect(html).toContain('每週快照待同步');
      expect(html.indexOf('每週防禦快照')).toBeLessThan(html.indexOf('選擇防禦塔'));
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
