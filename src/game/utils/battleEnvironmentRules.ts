import type { BattleRegion, Position } from '../../types/game'

export function deriveBattleRegion(
  layer: 'main' | 'dungeon',
  dungeonId: string | null,
  terrain: string[][],
  position: Position
): BattleRegion {
  if (layer === 'dungeon') return dungeonId === 'dungeon_2' ? 'crypt' : 'cave'
  const terrainType = terrain?.[position.y]?.[position.x] || 'grass'
  const regions: Record<string, BattleRegion> = {
    grass: 'grass', forest: 'forest', valley: 'grass', desert: 'desert', snow: 'snow',
    mountain: 'mountain', stone: 'mountain', cave: 'cave', crypt: 'crypt'
  }
  return regions[terrainType] || 'grass'
}
