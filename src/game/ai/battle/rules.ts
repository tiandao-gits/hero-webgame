import { BattleUnit, Position } from '../../../types/game'
import { getAttackRange, getAttackRangeClass } from '../../config/units'

export const BATTLE_GRID_WIDTH = 11
export const BATTLE_GRID_HEIGHT = 9

export function manhattan(a: Position, b: Position): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y)
}

export function isRanged(unitType: string): boolean {
  return getAttackRange(unitType) > 1
}

export function getMoveRange(unit: BattleUnit, currentTurn: number): number {
  const baseRange = Math.max(1, Math.floor(unit.speed / 2))
  if (currentTurn === 1 && !unit.isHero && getAttackRangeClass(unit.unitType) === 'melee') {
    return baseRange + 2
  }
  return baseRange
}
