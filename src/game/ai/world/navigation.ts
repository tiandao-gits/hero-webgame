import { Hero, Position } from '../../../types/game'
import { useGameStore } from '../../../stores/gameStore'
import { findPath, isPassable } from '../../utils/terrainUtils'

export function calculateDistance(pos1: Position, pos2: Position): number {
  return Math.abs(pos1.x - pos2.x) + Math.abs(pos1.y - pos2.y)
}

export function clampPosition(x: number, y: number): Position {
  const state = useGameStore.getState()
  const bound = state.currentLayer === 'dungeon' && state.currentDungeonId
    ? (state.dungeons.find(dungeon => dungeon.id === state.currentDungeonId)?.size || state.mapSize || 80) - 1
    : (state.mapSize || 80) - 1
  return {
    x: Math.max(0, Math.min(bound, x)),
    y: Math.max(0, Math.min(bound, y))
  }
}

/** AI 主地图寻路。目标被实体占用时，会选择最短的相邻可达格。 */
export function smartMove(hero: Hero, target: Position): boolean {
  const state = useGameStore.getState()
  const terrain = state.terrain && state.terrain.length ? state.terrain : null
  if (!terrain) return false

  const blocked = new Set<string>()
  state.heroes.filter(other => other.id !== hero.id).forEach(other => blocked.add(`${other.position.x}-${other.position.y}`))
  state.castles.forEach(castle => blocked.add(`${castle.position.x}-${castle.position.y}`))
  state.mapEntities.forEach(entity => blocked.add(`${entity.position.x}-${entity.position.y}`))

  const targetIsSolid = state.heroes.some(other => other.id !== hero.id && calculateDistance(other.position, target) === 0) ||
    state.castles.some(castle => calculateDistance(castle.position, target) === 0) ||
    state.mapEntities.some(entity =>
      calculateDistance(entity.position, target) === 0 &&
      !['resource', 'chest', 'teleport'].includes(entity.type)
    )
  const destinations: Position[] = targetIsSolid
    ? [
        { x: target.x + 1, y: target.y },
        { x: target.x - 1, y: target.y },
        { x: target.x, y: target.y + 1 },
        { x: target.x, y: target.y - 1 }
      ]
    : [target]

  let bestDestination: Position | null = null
  let bestPathLength = Infinity
  for (const destination of destinations) {
    if (!isPassable(terrain[destination.y]?.[destination.x] as any)) continue
    if (blocked.has(`${destination.x}-${destination.y}`)) continue
    const path = findPath(terrain as any, hero.position, destination, 10000, blocked)
    if (path && path.length < bestPathLength) {
      bestPathLength = path.length
      bestDestination = destination
    }
  }

  if (!bestDestination || bestPathLength === 0) return bestPathLength === 0
  state.moveHero(hero.id, bestDestination)
  return true
}
