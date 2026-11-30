import { describe, expect, it } from 'vitest';
import { compareDefenseTower } from '../lib/guild-war-diff';
import type { WarRecord } from '../lib/guild-war';

type Tower = NonNullable<WarRecord['towers']>[number];
type Unit = NonNullable<Tower['defenders']>[number]['teams'][number]['units'][number];

const names = { character: String, equipment: String, affix: (entry: { valueGradeRaw: number }) => String(entry.valueGradeRaw) };

function unit(characterId: string, position: number): Unit {
  return {
    characterId, position, characterInstanceId: `${characterId}-instance`, level: 1,
    equipment: {
      weapon: {
        state: 'equipped', equipmentId: 'staff', enhancement: 5,
        actualEffects: { entries: [{ index: 0, attributeId: 1, attributeTypeRaw: null, valueGradeRaw: 2 }] },
      },
    },
  };
}

function tower(units: Unit[]): Tower {
  return { code: 11, readState: 'success', defenders: [{
    playerId: 'member', playerName: '成員', retrievedAt: '2026-11-26T10:05:41+00:00',
    isAI: false, withdrawal: null, teams: [{ teamNo: 1, units }],
  }] };
}

describe('weekly guild-defense comparison', () => {
  it('shows replacements, moved instances, gear and affixes independently', () => {
    const prior = tower([unit('A', 0), unit('B', 1), unit('C', 2)]);
    const next = [unit('B', 0), unit('A', 1), unit('D', 2)];
    next[0].equipment.weapon.equipmentId = 'bow';
    next[0].equipment.weapon.actualEffects!.entries[0].valueGradeRaw = 4;

    const result = compareDefenseTower(prior, tower(next), names);
    expect(result.comparable).toBe(true);
    expect(result.changes.map(change => change.kind)).toEqual(['order', 'equipment', 'affix', 'order', 'character']);
    expect(result.changes[0].detail).toContain('位置 2 → 位置 1');
    expect(result.changes[4].detail).toContain('C → D');
  });

  it('distinguishes an unread tower from a confirmed absence', () => {
    const prior = tower([unit('A', 0)]);
    expect(compareDefenseTower(prior, { ...prior, readState: 'not_read', defenders: null }, names))
      .toEqual({ comparable: false, changes: [] });
    expect(compareDefenseTower(prior, { ...prior, defenders: [] }, names))
      .toMatchObject({ comparable: true, changes: [{ kind: 'character', detail: '本塔少了此駐防配置' }] });
  });

  it('does not mark gear changes when the other capture omitted the field', () => {
    const prior = tower([unit('A', 0), unit('B', 1)]);
    const next = [unit('A', 0), unit('B', 1)];
    next[0].equipment.weapon = { state: 'unknown', equipmentId: null };
    next[1].equipment.weapon.actualEffects = null;
    expect(compareDefenseTower(prior, tower(next), names)).toEqual({ comparable: true, changes: [] });
  });
});
