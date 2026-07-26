import { UNIT_CONFIGS } from '../../game/config/units'
import type { ArmySlot } from '../../types/game'

/**
 * 按原部队的受伤比例拆分并升级，避免部分训练时复制兵力或把伤兵直接回满。
 */
export function upgradeArmySlots(
  slots: ArmySlot[],
  fromUnitType: string,
  toUnitType: string,
  count: number
): ArmySlot[] | null {
  const sourceIndex = slots.findIndex(slot => slot.unitType === fromUnitType)
  if (sourceIndex < 0 || count <= 0 || slots[sourceIndex].count < count) return null

  const source = slots[sourceIndex]
  const sourceHpPerUnit = UNIT_CONFIGS[fromUnitType]?.hp || 1
  const targetHpPerUnit = UNIT_CONFIGS[toUnitType]?.hp || 1
  const sourceMaxHp = Math.max(1, source.count * sourceHpPerUnit)
  const healthRatio = source.currentHp === undefined
    ? 1
    : Math.max(0, Math.min(1, source.currentHp / sourceMaxHp))
  const remainingCount = source.count - count
  const upgradedCurrentHp = source.currentHp === undefined
    ? undefined
    : Math.max(1, Math.round(count * targetHpPerUnit * healthRatio))

  const next = slots.map(slot => ({ ...slot }))
  if (remainingCount > 0) {
    next[sourceIndex] = {
      ...source,
      count: remainingCount,
      currentHp: source.currentHp === undefined
        ? undefined
        : Math.max(1, Math.round(remainingCount * sourceHpPerUnit * healthRatio))
    }
  } else {
    next.splice(sourceIndex, 1)
  }

  const targetIndex = next.findIndex(slot => slot.unitType === toUnitType)
  if (targetIndex >= 0) {
    const target = next[targetIndex]
    const targetExistingHp = target.currentHp ?? target.count * targetHpPerUnit
    next[targetIndex] = {
      ...target,
      count: target.count + count,
      currentHp: upgradedCurrentHp === undefined && target.currentHp === undefined
        ? undefined
        : targetExistingHp + (upgradedCurrentHp ?? count * targetHpPerUnit)
    }
  } else {
    next.push({
      unitType: toUnitType,
      count,
      currentHp: upgradedCurrentHp,
      followingHero: source.followingHero
    })
  }
  return next
}
