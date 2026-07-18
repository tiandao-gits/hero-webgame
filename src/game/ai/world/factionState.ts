import { Castle, Faction, Hero } from '../../../types/game'

function castleFactionId(castle: Castle): string | null {
  if (castle.factionId) return castle.factionId
  return castle.owner === 'player' ? 'player' : null
}

/** 以实体归属为唯一事实源，重建势力成员缓存。 */
export function synchronizeFactionMembers(
  factions: Faction[],
  heroes: Hero[],
  castles: Castle[]
): Faction[] {
  return factions.map(faction => ({
    ...faction,
    heroes: heroes.filter(hero => hero.factionId === faction.id).map(hero => hero.id),
    castles: castles.filter(castle => castleFactionId(castle) === faction.id).map(castle => castle.id)
  }))
}

export function factionMembersAreSynchronized(
  factions: Faction[],
  heroes: Hero[],
  castles: Castle[]
): boolean {
  const synchronized = synchronizeFactionMembers(factions, heroes, castles)
  return factions.every((faction, index) =>
    faction.heroes.join('|') === synchronized[index].heroes.join('|') &&
    faction.castles.join('|') === synchronized[index].castles.join('|')
  )
}
