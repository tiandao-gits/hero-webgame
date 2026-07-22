import type { GameState, Position } from '../../types/game'
import { ensureAllPassableConnected, ensureConnectivity } from '../../game/utils/mapStructureUtils'

function repairTerrain(terrain: string[][] | undefined, start: Position | undefined, anchors: Position[]): string[][] {
  if (!terrain?.length || !start) return terrain || []
  const repaired = terrain.map(row => [...row])
  ensureConnectivity(repaired as any, [start, ...anchors])
  ensureAllPassableConnected(repaired as any, start)
  return repaired
}

/** 修复旧存档中的障碍内实体和可通行孤岛，不改变存档字段结构。 */
export function repairSavedMapAccessibility(state: Partial<GameState>): Partial<GameState> {
  const mainStart = state.castles?.find(castle => castle.owner === 'player')?.position
    || state.heroes?.find(hero => hero.factionId === 'player')?.position
    || state.mapEntities?.[0]?.position

  const mainAnchors = [
    ...(state.castles || []).map(castle => castle.position),
    ...(state.heroes || []).map(hero => hero.position),
    ...(state.mapEntities || []).map(entity => entity.position)
  ]

  const dungeons = state.dungeons?.map(dungeon => ({
    ...dungeon,
    terrain: repairTerrain(
      dungeon.terrain,
      dungeon.entryPosition,
      dungeon.entities.map(entity => entity.position)
    )
  }))

  return {
    ...state,
    terrain: repairTerrain(state.terrain, mainStart, mainAnchors),
    ...(dungeons ? { dungeons } : {})
  }
}
