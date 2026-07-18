import { Hero, Item } from '../../types/game'
import { UNIT_CONFIGS } from '../config/units'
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
  const level = getSkillLevel(hero, 'luck')
  const variance = 0.9 + Math.random() * (0.2 + level * 0.08)
  return Math.max(0, Math.floor(amount * getLuckMultiplier(hero) * variance))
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
    const unit = UNIT_CONFIGS[slot.unitType]
    if (!unit) return sum
    const perUnit = unit.hp + unit.attack * 2 * offense + unit.defense * 2 * defense + unit.speed
    return sum + Math.floor(perUnit * slot.count)
  }, 0)
}
