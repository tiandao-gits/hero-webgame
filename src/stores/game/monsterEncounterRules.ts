export const MONSTER_OVERWHELM_POWER_RATIO = 2
export const OVERWHELMED_MONSTER_BATTLE_CHANCE = 0.3
export const OVERWHELMED_MONSTER_RECRUIT_CHANCE = 0.35

export type OverwhelmedMonsterOutcome = 'battle' | 'recruit' | 'flee'

/**
 * 怪物被玩家队伍碾压时的遭遇结果：
 * 30% 坚持战斗，35% 请求归顺，35% 逃跑并留下战利品。
 */
export function chooseOverwhelmedMonsterOutcome(roll: number): OverwhelmedMonsterOutcome {
  if (roll < OVERWHELMED_MONSTER_BATTLE_CHANCE) return 'battle'
  if (roll < OVERWHELMED_MONSTER_BATTLE_CHANCE + OVERWHELMED_MONSTER_RECRUIT_CHANCE) return 'recruit'
  return 'flee'
}
