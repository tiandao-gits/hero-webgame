import { getAttackRangeClass } from '../../game/config/units'
import type { BattleUnit, SiegeStructure } from '../../types/game'

export const ORDINARY_UNIT_STRUCTURE_DAMAGE_RATIO = 0.1
export const SIEGE_WEAPON_STRUCTURE_DAMAGE_MULTIPLIER = 2

export interface SiegeStructureDamageResult {
  damage: number
  grazed: boolean
  isSiegeWeapon: boolean
}

/** 普通单位攻击城墙/城门减伤 90%；攻城武器不受该减伤并保留原有双倍结构伤害。 */
export function calculateSiegeStructureDamage(
  attacker: BattleUnit,
  structure: SiegeStructure
): SiegeStructureDamageResult {
  const rawDamage = attacker.attack * attacker.count - (structure.defense || 0)
  const grazed = rawDamage <= 0
  const damageAfterDefense = Math.max(1, rawDamage)
  const isSiegeWeapon = !attacker.isHero && getAttackRangeClass(attacker.unitType) === 'siege'
  const damage = isSiegeWeapon
    ? Math.max(1, Math.floor(damageAfterDefense * SIEGE_WEAPON_STRUCTURE_DAMAGE_MULTIPLIER))
    : Math.max(1, Math.floor(damageAfterDefense * ORDINARY_UNIT_STRUCTURE_DAMAGE_RATIO))

  return { damage, grazed, isSiegeWeapon }
}
