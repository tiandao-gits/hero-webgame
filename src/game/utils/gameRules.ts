import { Hero, Item } from '../../types/game'
import { getAttackRange, getAttackRangeClass, UNIT_CONFIGS } from '../config/units'
import { calculateEquipmentBonuses } from '../config/items'

export const BASE_ARMY_CAPACITY = 180

export function getSkillLevel(hero: Hero, skillId: string): number {
  return Math.max(0, hero.skills.find(skill => skill.id === skillId)?.level || 0)
}

export function getHeroArmyCapacity(hero: Hero): number {
  return BASE_ARMY_CAPACITY * Math.pow(2, getSkillLevel(hero, 'leadership'))
}

export function getHeroArmyCount(hero: Hero): number {
  return hero.army.slots.reduce((sum, slot) => sum + slot.count, 0)
}

export function getHeroVisionRange(hero: Hero): number {
  return 6 + getSkillLevel(hero, 'eagleeye') * 2
}

export function getLuckMultiplier(hero: Hero): number {
  return 1 + getSkillLevel(hero, 'luck') * 0.2
}

export function applyLuck(hero: Hero, amount: number): number {
  // 幸运术只提高均值，随机波动固定为 ±10%，与技能说明保持同一口径。
  const variance = 0.9 + Math.random() * 0.2
  return Math.max(0, Math.floor(amount * getLuckMultiplier(hero) * variance))
}

export function calculateUnitPower(unitType: string, offense = 1, defense = 1): number {
  const unit = UNIT_CONFIGS[unitType]
  if (!unit) return 10
  const rangeFactors = [1, 1, 1.08, 1.18, 1.3, 1.42]
  const range = Math.max(1, Math.min(5, getAttackRange(unitType)))
  const effectiveHp = unit.hp * ((unit.defense * defense) + 20) / 20
  const attackValue = unit.attack * offense * 4 * rangeFactors[range]
  const mobility = 1 + Math.min(unit.speed, 12) * 0.025
  const rangeClass = getAttackRangeClass(unitType)
  const trait = unit.isBoss ? 1.25 : rangeClass === 'mage' ? 1.15 : unitType === 'Priest' ? 1.1 : 1
  return Math.max(1, Math.round((effectiveHp * 0.55 + attackValue) * mobility * trait))
}

export function getItemPower(item: Item | null): number {
  if (!item) return 0
  const quality = { common: 1, uncommon: 1.2, rare: 1.5, epic: 2, legendary: 2.8 }[item.rarity || 'common']
  const raw = (item.attack || 0) * 45
    + (item.defense || 0) * 40
    + (item.hp || 0) * 2
    + (item.speed || 0) * 35
    + (item.mana || 0) * 12
    + (item.critRate || 0) * 8
    + (item.lifeSteal || 0) * 20
  return Math.floor(raw * quality)
}

export function calculateHeroSelfPower(hero: Hero): number {
  const equipment = calculateEquipmentBonuses(hero.equipment)
  return Math.floor(
    hero.level * 80
    + (hero.attributes.attack + equipment.attack) * 45
    + (hero.attributes.defense + equipment.defense) * 40
    + (hero.maxHp + equipment.hp) * 2
    + (hero.maxMana + equipment.mana) * 8
  )
}

export function calculateArmyPower(hero: Hero): number {
  const offense = 1 + getSkillLevel(hero, 'offense') * 0.1
  const defense = 1 + getSkillLevel(hero, 'defense') * 0.1
  return hero.army.slots.reduce((sum, slot) => {
    return sum + calculateUnitPower(slot.unitType, offense, defense) * slot.count
  }, 0)
}
