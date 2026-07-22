export const MONSTER_OVERWHELM_POWER_RATIO = 2

export type OverwhelmedMonsterOutcome = 'battle' | 'recruit' | 'flee'

/**
 * 怪物被玩家队伍碾压时的遭遇结果：
 * 50% 坚持战斗，25% 请求归顺，25% 逃跑并留下战利品。
 */
export function chooseOverwhelmedMonsterOutcome(roll: number): OverwhelmedMonsterOutcome {
  if (roll < 0.5) return 'battle'
  if (roll < 0.75) return 'recruit'
  return 'flee'
}
