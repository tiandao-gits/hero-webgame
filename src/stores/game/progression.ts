import type { Hero } from '../../types/game'

export const EXP_FOR_LEVEL = (level: number): number => level * 600

/** 所有玩家经验来源只累计经验，升级与属性选择统一由 levelUpHero 完成。 */
export function applyHeroExperience(hero: Hero, amount: number): Hero {
  return { ...hero, exp: Math.max(0, hero.exp + Math.floor(amount)) }
}
