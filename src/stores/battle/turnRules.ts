import { getAttackRange } from '../../game/config/units'
import { getMoveRange, manhattan } from '../../game/ai/battle/rules'
import { BattleUnit } from '../../types/game'

export function checkStalemate(units: BattleUnit[], currentTurn: number, previous: number) {
  const alive = units.filter(unit => unit.currentHp > 0)
  if (alive.length !== 2) return { shouldRetreat: false, newStalemate: 0 }
  const player = alive.find(unit => unit.side === 'player')
  const enemy = alive.find(unit => unit.side === 'enemy')
  if (!player || !enemy || player.currentHp > player.maxHp * 0.3 || enemy.currentHp > enemy.maxHp * 0.3) {
    return { shouldRetreat: false, newStalemate: 0 }
  }
  const distance = manhattan(player.position, enemy.position)
  const reach = (unit: BattleUnit) => getMoveRange(unit, currentTurn) + (unit.isHero ? 2 : getAttackRange(unit.unitType))
  if (distance <= reach(player) || distance <= reach(enemy)) return { shouldRetreat: false, newStalemate: 0 }
  const newStalemate = previous + 1
  return { shouldRetreat: newStalemate >= 5, newStalemate }
}

export function checkPlayerStalemate(units: BattleUnit[], currentTurn: number, previous: number) {
  const alive = units.filter(unit => unit.currentHp > 0)
  const playerUnits = alive.filter(unit => unit.side === 'player')
  const enemies = alive.filter(unit => unit.side === 'enemy')
  if (playerUnits.length !== 1 || !playerUnits[0].isHero || !enemies.length) return { shouldRetreat: false, newStalemate: 0 }
  const hero = playerUnits[0]
  const heroReach = getMoveRange(hero, currentTurn) + 2
  const canEngage = enemies.some(enemy => {
    const distance = manhattan(hero.position, enemy.position)
    const enemyReach = getMoveRange(enemy, currentTurn) + (enemy.isHero ? 2 : getAttackRange(enemy.unitType))
    return distance <= heroReach || distance <= enemyReach
  })
  if (canEngage) return { shouldRetreat: false, newStalemate: 0 }
  const newStalemate = previous + 1
  return { shouldRetreat: newStalemate >= 5, newStalemate }
}
