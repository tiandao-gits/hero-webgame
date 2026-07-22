import type { Hero } from '../../types/game'

export const WORLD_ATTACK_ACTION_POINT_COST = 1

/**
 * 发起一次大地图攻击并扣除行动力。返回 null 表示英雄不存在或行动力不足。
 * 使用不可变更新，供英雄、城堡、部落与野怪战斗入口共用。
 */
export function spendWorldAttackActionPoint(heroes: Hero[], heroId: string): Hero[] | null {
  const hero = heroes.find(candidate => candidate.id === heroId)
  if (!hero || hero.actionPoints < WORLD_ATTACK_ACTION_POINT_COST) return null

  return heroes.map(candidate => candidate.id === heroId
    ? { ...candidate, actionPoints: candidate.actionPoints - WORLD_ATTACK_ACTION_POINT_COST }
    : candidate)
}
