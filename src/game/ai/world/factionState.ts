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

/**
 * 检测并标记已灭亡的非玩家势力（英雄与城堡全部丧失）。
 * 幂等：已标记 eliminated 的势力不会重复触发。
 * 返回更新后的 factions 和本回合新灭亡的势力列表（用于播放退出剧情）。
 *
 * 调用时机：在 synchronizeFactionMembers 之后调用，确保 heroes/castles 数组已同步。
 */
export function detectEliminatedFactions(
  factions: Faction[]
): { factions: Faction[]; newlyEliminated: Faction[] } {
  const newlyEliminated: Faction[] = []
  const updated = factions.map(faction => {
    if (faction.isPlayer || faction.eliminated) return faction
    if (faction.heroes.length === 0 && faction.castles.length === 0) {
      newlyEliminated.push(faction)
      return { ...faction, eliminated: true }
    }
    return faction
  })
  return { factions: updated, newlyEliminated }
}
