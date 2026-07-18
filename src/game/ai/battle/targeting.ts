import { BattleUnit, Position } from '../../../types/game'
import { getAttackRange } from '../../config/units'
import { BATTLE_GRID_WIDTH, manhattan } from './rules'
import { isLowHp } from './threat'
import type { TacticalContext } from './tacticalContext'
import { selectCoordinatedTarget } from './tacticalContext'

export function computeAttackableTargets(units: BattleUnit[], unit: BattleUnit | undefined): BattleUnit[] {
  if (!unit || unit.hasAttacked) return []
  const range = unit.isHero ? 2 : getAttackRange(unit.unitType)
  return units.filter(target => target.side !== unit.side && manhattan(target.position, unit.position) <= range)
}

export function isMeleeUnit(unit: BattleUnit): boolean {
  return unit.isHero || getAttackRange(unit.unitType) <= 1
}

export function countFrontlineAllies(unit: BattleUnit, allUnits: BattleUnit[]): number {
  return allUnits.filter(ally =>
    ally.side === unit.side && ally.id !== unit.id && !ally.isHero && isMeleeUnit(ally) && ally.currentHp > 0
  ).length
}

export function isInDanger(unit: BattleUnit, enemies: BattleUnit[]): boolean {
  return enemies.filter(enemy => manhattan(enemy.position, unit.position) <= 1).length >= 2
}

export function getForwardness(unit: BattleUnit): number {
  return unit.side === 'player' ? unit.position.x : BATTLE_GRID_WIDTH - 1 - unit.position.x
}

export function getPosForwardness(pos: Position, side: 'player' | 'enemy'): number {
  return side === 'player' ? pos.x : BATTLE_GRID_WIDTH - 1 - pos.x
}

export function getFrontlineForwardness(allies: BattleUnit[]): number {
  const meleeAllies = allies.filter(ally => !ally.isHero && isMeleeUnit(ally) && ally.currentHp > 0)
  return meleeAllies.length ? Math.max(...meleeAllies.map(getForwardness)) : -1
}

export function getRearRangedForwardness(allies: BattleUnit[]): number {
  const rangedAllies = allies.filter(ally => !ally.isHero && !isMeleeUnit(ally) && ally.currentHp > 0)
  return rangedAllies.length ? Math.min(...rangedAllies.map(getForwardness)) : -1
}

export function selectTarget(
  unit: BattleUnit,
  enemies: BattleUnit[],
  allUnits: BattleUnit[],
  currentTurn: number,
  context?: TacticalContext
): { target: BattleUnit; minDist: number } {
  void allUnits
  void currentTurn
  const coordinated = context ? selectCoordinatedTarget(unit, enemies, context) : null
  if (coordinated) return { target: coordinated, minDist: manhattan(unit.position, coordinated.position) }
  return enemies.reduce(
    (best, enemy) => {
      const distance = manhattan(unit.position, enemy.position)
      return distance < best.minDist ? { target: enemy, minDist: distance } : best
    },
    { target: enemies[0], minDist: manhattan(unit.position, enemies[0].position) }
  )
}

export function selectAttackTarget(
  unit: BattleUnit,
  enemies: BattleUnit[],
  attackRange: number,
  context?: TacticalContext
): BattleUnit | null {
  const inRange = enemies.filter(enemy => manhattan(unit.position, enemy.position) <= attackRange)
  if (!inRange.length) return null
  if (context) return selectCoordinatedTarget(unit, inRange, context, attackRange)
  return inRange.sort((a, b) => a.currentHp - b.currentHp)[0]
}

export function isProtectedByMelee(pos: Position, enemies: BattleUnit[], allies: BattleUnit[]): boolean {
  return allies.some(ally =>
    isMeleeUnit(ally) && enemies.some(enemy => {
      const allyToEnemy = manhattan(ally.position, enemy.position)
      return allyToEnemy < manhattan(pos, enemy.position) && allyToEnemy <= 2
    })
  )
}

export function hasMeleeEngaging(enemies: BattleUnit[], allies: BattleUnit[]): boolean {
  return allies.some(ally => isMeleeUnit(ally) && enemies.some(enemy => manhattan(ally.position, enemy.position) <= 2))
}

/**
 * 为残血敌人做一对一追击预约。每个目标最多一个追击者，其余单位保持原有阵型职责。
 */
export function selectAssignedPursuitTarget(
  unit: BattleUnit,
  allies: BattleUnit[],
  enemies: BattleUnit[]
): BattleUnit | null {
  if (isLowHp(unit)) return null
  const targets = enemies
    .filter(enemy => !enemy.isHero && isLowHp(enemy))
    .sort((a, b) => a.currentHp / a.maxHp - b.currentHp / b.maxHp || a.id.localeCompare(b.id))
  if (!targets.length) return null

  const availablePursuers = [unit, ...allies]
    .filter(candidate => !isLowHp(candidate) && !candidate.hasMoved && !candidate.hasAttacked)
  const assignments = new Map<string, BattleUnit>()
  targets.forEach(target => {
    const pursuer = availablePursuers
      .filter(candidate => !assignments.has(candidate.id))
      .sort((a, b) =>
        manhattan(a.position, target.position) - manhattan(b.position, target.position) ||
        b.speed - a.speed ||
        a.id.localeCompare(b.id)
      )[0]
    if (pursuer) assignments.set(pursuer.id, target)
  })
  return assignments.get(unit.id) || null
}
