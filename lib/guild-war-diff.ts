import type { WarRecord } from './guild-war';

type Tower = NonNullable<WarRecord['towers']>[number];
type Defender = NonNullable<Tower['defenders']>[number];
type Team = Defender['teams'][number];
type Unit = Team['units'][number];
type Gear = Unit['equipment'][string];

export const defenseChangeLabels = {
  character: '角色更換', order: '順序變動', equipment: '裝備變動', affix: '詞條變動',
} as const;
type ChangeKind = keyof typeof defenseChangeLabels;
export type DefenseChange = { kind: ChangeKind; defender: string; detail: string };
export type TowerComparison = { comparable: boolean; changes: DefenseChange[] };
export type DefenseChangeNames = {
  character: (id: string) => string;
  equipment: (id: string) => string;
  affix: (value: NonNullable<Gear['actualEffects']>['entries'][number]) => string;
};

const slots = { weapon: '武器', armor: '防具', accessory: '飾品' } as const;
const position = (unit: Unit) => `位置 ${unit.position + 1}`;
const unitKey = (unit: Unit) => JSON.stringify([unit.characterId, unit.characterInstanceId]);

function equipmentChanged(before: Gear, after: Gear) {
  return before.state !== after.state || before.equipmentId !== after.equipmentId ||
    (before.enhancement != null && after.enhancement != null && before.enhancement !== after.enhancement) ||
    (before.instanceGrade != null && after.instanceGrade != null && before.instanceGrade !== after.instanceGrade) ||
    (before.equipmentInstanceIdentity != null && after.equipmentInstanceIdentity != null &&
      (before.equipmentInstanceIdentity.namespace !== after.equipmentInstanceIdentity.namespace ||
       before.equipmentInstanceIdentity.value !== after.equipmentInstanceIdentity.value));
}

const affixKey = (entry: NonNullable<Gear['actualEffects']>['entries'][number]) =>
  JSON.stringify([entry.sourceField ?? entry.index, entry.attributeId, entry.valueGradeRaw, entry.attributeTypeRaw]);

function compareTeams(before: Team[], after: Team[], defender: string, names: DefenseChangeNames) {
  const changes: DefenseChange[] = [];
  const add = (kind: ChangeKind, detail: string) => changes.push({ kind, defender, detail });
  const beforeTeams = new Map(before.map(team => [team.teamNo, team.units]));
  const afterTeams = new Map(after.map(team => [team.teamNo, team.units]));
  const gearName = (gear: Gear) => gear.equipmentId
    ? `${names.equipment(gear.equipmentId)}${gear.enhancement != null ? ` +${gear.enhancement}` : ''}`
    : '未穿戴';

  for (const number of new Set([...beforeTeams.keys(), ...afterTeams.keys()])) {
    const oldUnits = beforeTeams.get(number) ?? [];
    const newUnits = afterTeams.get(number) ?? [];
    const oldByIdentity = new Map(oldUnits.map(unit => [unitKey(unit), unit]));
    const newIdentities = new Set(newUnits.map(unitKey));
    const removed = oldUnits.filter(unit => !newIdentities.has(unitKey(unit)));
    const removedByPosition = new Map(removed.map(unit => [unit.position, unit]));
    const prefix = `第 ${number} 隊`;

    for (const unit of newUnits) {
      const previous = oldByIdentity.get(unitKey(unit));
      const name = names.character(unit.characterId);
      const location = `${prefix} ${position(unit)}`;
      if (!previous) {
        const replaced = removedByPosition.get(unit.position);
        add('character', `${location} · ${replaced ? `${names.character(replaced.characterId)} → ${name}` : `加入 ${name}`}`);
        removedByPosition.delete(unit.position);
        continue;
      }
      if (previous.position !== unit.position) add('order', `${prefix} ${name} · ${position(previous)} → ${position(unit)}`);

      for (const [slot, label] of Object.entries(slots)) {
        const oldGear = previous.equipment[slot];
        const newGear = unit.equipment[slot];
        if (!oldGear || !newGear || oldGear.state === 'unknown' || newGear.state === 'unknown') continue;
        const context = `${location} ${name} · ${label}`;
        if (equipmentChanged(oldGear, newGear)) {
          const oldName = gearName(oldGear);
          const newName = gearName(newGear);
          add('equipment', `${context} · ${oldName === newName ? `${newName}（同名裝備實例或品級變動）` : `${oldName} → ${newName}`}`);
        }

        const priorAffixes = oldGear.actualEffects?.entries;
        const nextAffixes = newGear.actualEffects?.entries;
        if (!priorAffixes?.length || !nextAffixes?.length) continue;
        const oldKeys = new Set(priorAffixes.map(affixKey));
        const newKeys = new Set(nextAffixes.map(affixKey));
        const oldValues = priorAffixes.filter(entry => !newKeys.has(affixKey(entry))).map(names.affix);
        const newValues = nextAffixes.filter(entry => !oldKeys.has(affixKey(entry))).map(names.affix);
        if (oldValues.length || newValues.length) {
          const oldText = oldValues.join('、');
          const newText = newValues.join('、');
          add('affix', `${context} · ${oldText === newText ? `${newText}（配置有變動）` : `${oldText || '無該項'} → ${newText || '無該項'}`}`);
        }
      }
    }
    for (const unit of removedByPosition.values()) add('character', `${prefix} ${position(unit)} · 移除 ${names.character(unit.characterId)}`);
  }
  return changes;
}

export function compareDefenseTower(before: Tower | undefined, after: Tower, names: DefenseChangeNames): TowerComparison {
  if (before?.readState !== 'success' || after.readState !== 'success' || !before.defenders || !after.defenders) {
    return { comparable: false, changes: [] };
  }
  const old = new Map(before.defenders.map(defender => [defender.playerId, defender]));
  const current = new Map(after.defenders.map(defender => [defender.playerId, defender]));
  const changes: DefenseChange[] = [];
  for (const defender of after.defenders) {
    const previous = old.get(defender.playerId);
    if (previous) changes.push(...compareTeams(previous.teams, defender.teams, defender.playerName, names));
    else changes.push({ kind: 'character', defender: defender.playerName, detail: '本塔新增此駐防配置' });
  }
  for (const defender of before.defenders) {
    if (!current.has(defender.playerId)) changes.push({ kind: 'character', defender: defender.playerName, detail: '本塔少了此駐防配置' });
  }
  return { comparable: true, changes };
}
