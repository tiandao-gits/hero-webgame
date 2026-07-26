import type { BattleUnit } from '../../../types/game'

export const HERO_ACTIVE_SKILL_RANGE = 6
export const HERO_SKILL_EXECUTION_THRESHOLD = 0.2

export function isActiveSkillTargetInRange(caster: BattleUnit, target: BattleUnit): boolean {
  const distance = Math.abs(caster.position.x - target.position.x)
    + Math.abs(caster.position.y - target.position.y)
  return distance <= HERO_ACTIVE_SKILL_RANGE
}

/**
 * 主动技能不能从非残血状态直接秒杀英雄；英雄在命中前已不高于 20% 最大生命时
 * 才允许被技能击杀。普通兵种不受该保护。
 */
export function getHpAfterActiveSkillDamage(target: BattleUnit, damage: number): number {
  const nextHp = target.currentHp - Math.max(0, Math.floor(damage))
  if (!target.isHero || nextHp > 0) return Math.max(0, nextHp)
  const executionThreshold = Math.max(1, Math.floor(target.maxHp * HERO_SKILL_EXECUTION_THRESHOLD))
  return target.currentHp <= executionThreshold ? 0 : 1
}
