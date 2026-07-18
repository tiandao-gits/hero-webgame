import { BattleUnit, Position } from '../../../types/game'
import { getAttackRange } from '../../config/units'
import { getMoveRange, manhattan } from './rules'
import { BATTLE_GRID_HEIGHT, BATTLE_GRID_WIDTH } from './rules'

const SAFE_HP_RATIO = 0.3

export function isLowHp(unit: BattleUnit): boolean {
  return unit.currentHp > 0 && unit.currentHp <= unit.maxHp * SAFE_HP_RATIO
}

export interface ThreatEvaluationContext {
  blockedPositions?: ReadonlySet<string>
  remainingUnitIds?: ReadonlySet<string>
}

export function hasLineOfSight(
  from: Position,
  to: Position,
  blockedPositions: ReadonlySet<string> = new Set()
): boolean {
  let x = from.x
  let y = from.y
  const dx = Math.abs(to.x - from.x)
  const dy = Math.abs(to.y - from.y)
  const sx = from.x < to.x ? 1 : -1
  const sy = from.y < to.y ? 1 : -1
  let error = dx - dy
  while (x !== to.x || y !== to.y) {
    const doubled = error * 2
    if (doubled > -dy) { error -= dy; x += sx }
    if (doubled < dx) { error += dx; y += sy }
    if (x === to.x && y === to.y) return true
    if (blockedPositions.has(`${x}-${y}`)) return false
  }
  return true
}

function canReachAttackPosition(
  enemy: BattleUnit,
  target: Position,
  moveRange: number,
  attackRange: number,
  blockedPositions: ReadonlySet<string>
): boolean {
  const queue: { position: Position; steps: number }[] = [{ position: enemy.position, steps: 0 }]
  const visited = new Set([`${enemy.position.x}-${enemy.position.y}`])
  for (let index = 0; index < queue.length; index++) {
    const current = queue[index]
    if (manhattan(current.position, target) <= attackRange &&
        (attackRange <= 1 || hasLineOfSight(current.position, target, blockedPositions))) return true
    if (current.steps >= moveRange) continue
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const next = { x: current.position.x + dx, y: current.position.y + dy }
      const key = `${next.x}-${next.y}`
      if (next.x < 0 || next.x >= BATTLE_GRID_WIDTH || next.y < 0 || next.y >= BATTLE_GRID_HEIGHT) continue
      if (visited.has(key) || blockedPositions.has(key)) continue
      visited.add(key)
      queue.push({ position: next, steps: current.steps + 1 })
    }
  }
  return false
}

export function countThreatsAtPosition(
  pos: Position,
  enemies: BattleUnit[],
  currentTurn: number,
  context: ThreatEvaluationContext = {}
): {
  immediateThreats: number
  nextTurnThreats: number
} {
  let immediateThreats = 0
  let nextTurnThreats = 0
  const blocked = context.blockedPositions || new Set<string>()
  enemies.forEach(enemy => {
    const attackRange = enemy.isHero ? 2 : getAttackRange(enemy.unitType)
    const distance = manhattan(pos, enemy.position)
    const canStillAct = !enemy.hasAttacked && (!context.remainingUnitIds || context.remainingUnitIds.has(enemy.id))
    const inRangeWithLine = distance <= attackRange && (attackRange <= 1 || hasLineOfSight(enemy.position, pos, blocked))
    if (inRangeWithLine && canStillAct) {
      immediateThreats++
    }
    const moveRange = enemy.hasMoved ? 0 : getMoveRange(enemy, currentTurn)
    if (inRangeWithLine || canReachAttackPosition(enemy, pos, moveRange, attackRange, blocked)) {
      nextTurnThreats++
    }
  })
  return { immediateThreats, nextTurnThreats }
}

function countAllySupportAtPosition(pos: Position, allies: BattleUnit[], currentTurn: number): number {
  return allies.filter(ally => {
    const attackRange = ally.isHero ? 2 : getAttackRange(ally.unitType)
    return manhattan(pos, ally.position) <= getMoveRange(ally, currentTurn) + attackRange + 1
  }).length
}

function wouldBePrimaryTarget(
  unit: BattleUnit,
  pos: Position,
  enemies: BattleUnit[],
  allies: BattleUnit[],
  currentTurn: number
): boolean {
  const canBeAttacked = enemies.some(enemy => {
    const attackRange = enemy.isHero ? 2 : getAttackRange(enemy.unitType)
    return manhattan(pos, enemy.position) <= getMoveRange(enemy, currentTurn) + attackRange
  })
  if (!canBeAttacked) return false

  const attackableAllies = allies.filter(ally => enemies.some(enemy => {
    const attackRange = enemy.isHero ? 2 : getAttackRange(enemy.unitType)
    return manhattan(ally.position, enemy.position) <= getMoveRange(enemy, currentTurn) + attackRange
  }))
  if (!attackableAllies.length) return true

  const minimumAllyHpRatio = Math.min(...attackableAllies.map(ally => ally.currentHp / ally.maxHp))
  return unit.currentHp / unit.maxHp <= minimumAllyHpRatio
}

export function findRetreatPosition(
  unit: BattleUnit,
  enemies: BattleUnit[],
  allies: BattleUnit[],
  currentTurn: number,
  legalMoveTiles: Position[]
): Position | null {
  let bestPosition: Position | null = null
  let bestScore = -Infinity

  for (const position of legalMoveTiles) {
      const distance = manhattan(unit.position, position)
      const x = position.x
      const { immediateThreats, nextTurnThreats } = countThreatsAtPosition(position, enemies, currentTurn)
      let score = -immediateThreats * 200 - nextTurnThreats * 50 - distance * 6
      if (immediateThreats === 0 && nextTurnThreats === 0) score += 300
      score += (unit.side === 'player' ? unit.position.x - x : x - unit.position.x) * 5
      const allyDistances = allies.map(ally => manhattan(position, ally.position))
      if (allyDistances.length) score -= Math.min(...allyDistances) * 3

      if (score > bestScore) {
        bestScore = score
        bestPosition = position
      }
  }
  return bestPosition
}

export function evaluatePositionSafety(
  unit: BattleUnit,
  pos: Position,
  enemies: BattleUnit[],
  allies: BattleUnit[],
  currentTurn: number,
  context: ThreatEvaluationContext = {}
): number {
  const { immediateThreats, nextTurnThreats } = countThreatsAtPosition(pos, enemies, currentTurn, context)
  const allySupport = countAllySupportAtPosition(pos, allies, currentTurn)
  let score = -immediateThreats * 25 - nextTurnThreats * 12 + allySupport * 8
  if (nextTurnThreats >= 3 && allySupport === 0) score -= 60
  if (nextTurnThreats >= 2 && allySupport < nextTurnThreats - 1) score -= 25
  if (unit.isHero && wouldBePrimaryTarget(unit, pos, enemies, allies, currentTurn)) {
    score -= allySupport === 0 ? 40 : 15
  }
  return score
}

export function estimateDamage(attacker: BattleUnit, target: BattleUnit): number {
  const baseDamage = Math.max(1, attacker.attack * attacker.count)
  const damageReduction = target.defense / (target.defense + 20)
  return Math.floor(baseDamage * (1 - damageReduction))
}
