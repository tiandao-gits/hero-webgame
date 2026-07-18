import type { BattleUnit, Position } from '../../../types/game'
import { getAttackRange, isMageUnit } from '../../config/units'
import { manhattan } from './rules'

export type BattleRole = 'frontline' | 'ranged' | 'mage' | 'support' | 'hero' | 'boss'

export interface TacticalContext {
  side: 'player' | 'enemy'
  turn: number
  focusTargetId: string | null
  protectTargetId: string | null
  threatRanking: string[]
  roleByUnitId: Record<string, BattleRole>
  reservedDamage: Record<string, number>
  reservedPositions: Record<string, string>
  rallyPoint: Position
}

export function classifyBattleRole(unit: BattleUnit): BattleRole {
  if (unit.isBoss) return 'boss'
  if (unit.isHero) return 'hero'
  if (isMageUnit(unit.unitType)) return 'mage'
  const range = getAttackRange(unit.unitType)
  if (range >= 3) return 'ranged'
  if (unit.attack <= unit.defense * 0.7) return 'support'
  return 'frontline'
}

export function unitThreatValue(unit: BattleUnit): number {
  const range = unit.isHero ? 2 : getAttackRange(unit.unitType)
  const role = classifyBattleRole(unit)
  const roleBonus = role === 'mage' ? 90 : role === 'ranged' ? 55 : role === 'boss' ? 120 : role === 'hero' ? 45 : 0
  const survivability = unit.currentHp / Math.max(1, unit.maxHp)
  return unit.attack * Math.max(1, unit.count) + unit.speed * 6 + range * 18 + roleBonus + survivability * 30
}

function expectedDamage(attacker: BattleUnit, target: BattleUnit): number {
  const base = Math.max(1, attacker.attack * Math.max(1, attacker.count))
  return Math.max(1, Math.floor(base * (1 - target.defense / (target.defense + 20))))
}

export function buildTacticalContext(
  units: BattleUnit[],
  side: 'player' | 'enemy',
  turn: number
): TacticalContext {
  const allies = units.filter(unit => unit.side === side && unit.currentHp > 0)
  const enemies = units.filter(unit => unit.side !== side && unit.currentHp > 0)
  const roleByUnitId = Object.fromEntries(allies.map(unit => [unit.id, classifyBattleRole(unit)]))
  const threatRanking = enemies
    .slice()
    .sort((a, b) => unitThreatValue(b) - unitThreatValue(a) || a.id.localeCompare(b.id))
    .map(unit => unit.id)
  const availableDamage = allies.reduce((sum, unit) => sum + Math.max(1, unit.attack * unit.count), 0)
  const focusTarget = enemies
    .slice()
    .sort((a, b) => {
      const score = (unit: BattleUnit) =>
        unitThreatValue(unit) +
        (unit.currentHp <= availableDamage * 0.45 ? 140 : 0) -
        unit.currentHp * 0.08
      return score(b) - score(a) || a.id.localeCompare(b.id)
    })[0]
  const protectTarget = allies
    .filter(unit => ['hero', 'ranged', 'mage', 'support'].includes(roleByUnitId[unit.id]))
    .sort((a, b) => a.currentHp / a.maxHp - b.currentHp / b.maxHp || a.id.localeCompare(b.id))[0]
  const averageY = allies.length
    ? Math.round(allies.reduce((sum, unit) => sum + unit.position.y, 0) / allies.length)
    : 4
  const frontX = allies.length
    ? (side === 'player'
        ? Math.max(...allies.map(unit => unit.position.x))
        : Math.min(...allies.map(unit => unit.position.x)))
    : (side === 'player' ? 2 : 13)
  return {
    side,
    turn,
    focusTargetId: focusTarget?.id || null,
    protectTargetId: protectTarget?.id || null,
    threatRanking,
    roleByUnitId,
    reservedDamage: {},
    reservedPositions: {},
    rallyPoint: { x: side === 'player' ? Math.max(0, frontX - 1) : Math.min(14, frontX + 1), y: averageY }
  }
}

export function selectCoordinatedTarget(
  attacker: BattleUnit,
  enemies: BattleUnit[],
  context: TacticalContext,
  attackRange?: number
): BattleUnit | null {
  const candidates = attackRange === undefined
    ? enemies
    : enemies.filter(enemy => manhattan(attacker.position, enemy.position) <= attackRange)
  if (!candidates.length) return null
  return candidates.slice().sort((a, b) => {
    const score = (target: BattleUnit) => {
      const damage = expectedDamage(attacker, target)
      const reserved = context.reservedDamage[target.id] || 0
      const remaining = Math.max(0, target.currentHp - reserved)
      const killBonus = damage >= remaining && remaining > 0 ? 180 : 0
      const overkillPenalty = reserved >= target.currentHp ? 260 : Math.max(0, damage - remaining) * 0.5
      const focusBonus = target.id === context.focusTargetId && reserved < target.currentHp ? 85 : 0
      const distancePenalty = manhattan(attacker.position, target.position) * 5
      return unitThreatValue(target) + killBonus + focusBonus - overkillPenalty - distancePenalty
    }
    return score(b) - score(a) || a.id.localeCompare(b.id)
  })[0]
}

export function reserveTargetDamage(
  context: TacticalContext,
  attacker: BattleUnit,
  target: BattleUnit
): TacticalContext {
  return {
    ...context,
    reservedDamage: {
      ...context.reservedDamage,
      [target.id]: (context.reservedDamage[target.id] || 0) + expectedDamage(attacker, target)
    }
  }
}

export function reserveUnitPosition(context: TacticalContext, unitId: string, position: Position): TacticalContext {
  return {
    ...context,
    reservedPositions: { ...context.reservedPositions, [`${position.x}-${position.y}`]: unitId }
  }
}

export function isPositionReserved(context: TacticalContext, unitId: string, position: Position): boolean {
  const owner = context.reservedPositions[`${position.x}-${position.y}`]
  return Boolean(owner && owner !== unitId)
}

/** 将黑板中的角色、保护目标和集结点转成可叠加到移动决策上的站位分。 */
export function evaluateRolePosition(
  unit: BattleUnit,
  position: Position,
  allies: BattleUnit[],
  enemies: BattleUnit[],
  context: TacticalContext
): number {
  const role = context.roleByUnitId[unit.id] || classifyBattleRole(unit)
  const protectTarget = [unit, ...allies].find(ally => ally.id === context.protectTargetId)
  const nearestEnemyDistance = enemies.length
    ? Math.min(...enemies.map(enemy => manhattan(position, enemy.position)))
    : 0
  let score = -manhattan(position, context.rallyPoint) * 2

  if (role === 'frontline' || role === 'boss') {
    score += Math.max(0, 5 - nearestEnemyDistance) * 5
    if (protectTarget && protectTarget.id !== unit.id) {
      const protectDistance = manhattan(position, protectTarget.position)
      score += protectDistance <= 2 ? 28 : -protectDistance * 3
      const betweenOnXAxis = unit.side === 'player'
        ? position.x >= protectTarget.position.x
        : position.x <= protectTarget.position.x
      if (betweenOnXAxis) score += 18
    }
  } else if (role === 'ranged' || role === 'mage') {
    const idealRange = Math.max(3, getAttackRange(unit.unitType))
    score -= Math.abs(nearestEnemyDistance - idealRange) * 6
    if (nearestEnemyDistance <= 1) score -= 45
  } else if (role === 'support') {
    if (protectTarget) {
      const protectDistance = manhattan(position, protectTarget.position)
      score += protectDistance <= 2 ? 35 : -protectDistance * 5
    }
    if (nearestEnemyDistance <= 1) score -= 50
  } else if (role === 'hero') {
    if (protectTarget && protectTarget.id !== unit.id) {
      score -= manhattan(position, protectTarget.position) * 2
    }
    if (nearestEnemyDistance <= 1) score -= 30
  }
  return score
}
