import type { Resources } from '../../types/game'
import type { UnitConfig } from '../config/units'

const RECYCLE_RATE = 0.5

/**
 * 计算兵种回收所得。界面预览与 Store 结算必须共用此函数，避免显示价格
 * 和实际到账不一致。
 *
 * 皇家兵种（升级等级 3）以及招募本身消耗宝石的高级兵种具有宝石回收价值。
 * 仍按 50% 回收，但只要本次回收数量大于 0，至少返还 1 颗宝石，避免单个
 * 高级兵种因向下取整而完全失去宝石价值。
 */
export function getUnitRecycleRefund(config: UnitConfig, count: number): Resources {
  const amount = Math.max(0, Math.floor(count))
  const specialCost = config.cost.resources || {}
  const gemValuePerUnit = specialCost.gems || ((config.upgradeLevel || 0) >= 3 ? 1 : 0)
  const calculatedGems = Math.floor(gemValuePerUnit * amount * RECYCLE_RATE)

  return {
    gold: Math.floor(config.cost.gold * amount * RECYCLE_RATE),
    wood: 0,
    ore: Math.floor((specialCost.ore || 0) * amount * RECYCLE_RATE),
    gems: amount > 0 && gemValuePerUnit > 0 ? Math.max(1, calculatedGems) : 0,
    sulfur: 0,
    mercury: 0,
    food: 0
  }
}
