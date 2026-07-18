import { BattleUnit, Position } from '../../../types/game'
import { getAttackRange } from '../../config/units'
import { getMoveRange, manhattan } from './rules'
import { countThreatsAtPosition, estimateDamage, findRetreatPosition, isLowHp } from './threat'

export type LowHpDecision =
  | { action: 'attack'; target: BattleUnit }
  | { action: 'retreat'; pos: Position }
  | { action: 'advance'; pos: Position; target: BattleUnit }
  | { action: 'stand' }

function attackValue(attacker: BattleUnit, target: BattleUnit): number {
  const damage = estimateDamage(attacker, target)
  if (damage >= target.currentHp) return 1000 + (target.isHero ? 800 : 0)
  return (damage / target.maxHp) * 200 + (target.isHero && isLowHp(target) ? 120 : 0) + (isLowHp(target) ? 60 : 0)
}

export function evaluateLowHpAction(
  unit: BattleUnit,
  enemies: BattleUnit[],
  allies: BattleUnit[],
  allUnits: BattleUnit[],
  currentTurn: number,
  legalMoveTiles: Position[]
): LowHpDecision {
  void allUnits
  const attackRange = unit.isHero ? 2 : getAttackRange(unit.unitType)
  const moveRange = getMoveRange(unit, currentTurn)
  const currentIsSafe = countThreatsAtPosition(unit.position, enemies, currentTurn).immediateThreats === 0

  const inRange = unit.hasAttacked
    ? []
    : enemies.filter(enemy => manhattan(unit.position, enemy.position) <= attackRange)
  const bestAttackTarget = inRange.sort((a, b) => attackValue(unit, b) - attackValue(unit, a))[0] || null
  const currentAttackValue = bestAttackTarget ? attackValue(unit, bestAttackTarget) : 0

  let retreatValue = 0
  let bestRetreatPosition: Position | null = null
  if (!unit.hasMoved && !currentIsSafe) {
    bestRetreatPosition = findRetreatPosition(unit, enemies, allies, currentTurn, legalMoveTiles)
    if (bestRetreatPosition) {
      const threats = countThreatsAtPosition(bestRetreatPosition, enemies, currentTurn)
      retreatValue += Math.max(0, 2 - threats.immediateThreats) * 80
      if (threats.nextTurnThreats === 0) {
        retreatValue += 500 + (allies.length === 0 ? 200 : 0)
      } else {
        retreatValue -= threats.nextTurnThreats * 120 + (allies.length === 0 ? 400 : 0)
      }
      const fastestEnemy = enemies.length ? Math.max(...enemies.map(enemy => getMoveRange(enemy, currentTurn))) : 0
      if (!allies.length && moveRange < fastestEnemy) retreatValue *= 0.4
    }
  }

  let advanceValue = 0
  let bestAdvancePosition: Position | null = null
  let bestAdvanceTarget: BattleUnit | null = null
  if (!unit.hasMoved && !unit.hasAttacked) {
    for (const position of legalMoveTiles) {
        const distance = manhattan(unit.position, position)
        const attackable = enemies.filter(enemy => enemy.currentHp > 0 && manhattan(position, enemy.position) <= attackRange)
        if (!attackable.length) continue
        const threats = countThreatsAtPosition(position, enemies, currentTurn)
        if (threats.immediateThreats > 0) continue

        const target = attackable.sort((a, b) => attackValue(unit, b) - attackValue(unit, a))[0]
        const canKill = estimateDamage(unit, target) >= target.currentHp
        const value = attackValue(unit, target) - (canKill ? 0 : threats.nextTurnThreats * 100) - distance * 5
        if (value > advanceValue) {
          advanceValue = value
          bestAdvancePosition = position
          bestAdvanceTarget = target
        }
    }
  }

  if (bestAttackTarget?.isHero && estimateDamage(unit, bestAttackTarget) >= bestAttackTarget.currentHp) {
    return { action: 'attack', target: bestAttackTarget }
  }
  if (currentIsSafe && bestAttackTarget) return { action: 'attack', target: bestAttackTarget }
  if (advanceValue > 150 && bestAdvancePosition && bestAdvanceTarget) {
    return { action: 'advance', pos: bestAdvancePosition, target: bestAdvanceTarget }
  }
  if (currentIsSafe) return { action: 'stand' }
  if (currentAttackValue >= retreatValue && bestAttackTarget) return { action: 'attack', target: bestAttackTarget }
  if (retreatValue > 0 && bestRetreatPosition) return { action: 'retreat', pos: bestRetreatPosition }
  if (bestAttackTarget) return { action: 'attack', target: bestAttackTarget }
  return { action: 'stand' }
}
