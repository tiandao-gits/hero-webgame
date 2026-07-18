import { UNIT_CONFIGS } from '../../game/config/units'
import { calculateArmyPower, calculateHeroSelfPower } from '../../game/utils/gameRules'
import { Castle, GameState, Hero, MapEntity } from '../../types/game'

export function calculateHeroPower(hero: Hero): number {
  return calculateHeroSelfPower(hero) + calculateArmyPower(hero)
}

export function calculateMonsterPower(unitType: string, count: number): number {
  const config = UNIT_CONFIGS[unitType]
  if (!config) return count * 10
  return (config.hp + config.attack * 2 + config.defense * 2 + config.speed) * count
}

export function calculateMapEntityPower(entity: MapEntity): number {
  const army = entity.data?.army as { unitType: string; count: number }[] | undefined
  if (army?.length) return army.reduce((sum, slot) => sum + calculateMonsterPower(slot.unitType, slot.count), 0)
  return calculateMonsterPower(entity.data?.unitType, entity.data?.count || 0)
}

export function calculateEnemyHeroPower(hero: Hero): number {
  return calculateHeroPower(hero)
}

export function calculateGarrisonPower(castle: Castle): number {
  return castle.garrison.slots.reduce((sum, slot) => sum + calculateMonsterPower(slot.unitType, slot.count), 0)
}

export function calculateFactionPower(state: GameState, factionId: string): number {
  const heroPower = state.heroes
    .filter(hero => hero.factionId === factionId)
    .reduce((sum, hero) => sum + calculateHeroPower(hero), 0)
  const castlePower = state.castles
    .filter(castle => castle.factionId === factionId || castle.owner === factionId || (factionId === 'player' && castle.owner === 'player'))
    .reduce((sum, castle) => sum + calculateGarrisonPower(castle), 0)
  return heroPower + castlePower
}
