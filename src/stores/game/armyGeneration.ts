import { UNIT_CONFIGS } from '../../game/config/units'
import { calculateMonsterPower } from './power'

export interface MixedArmySlot { unitType: string; count: number }

export function createMixedMonsterArmy(
  primaryType: string,
  supportPool: string[],
  targetPower: number,
  requestedSlots = 1 + Math.floor(Math.random() * 5)
): MixedArmySlot[] {
  const supportTypes = [...new Set(supportPool)]
    .filter(type => type !== primaryType && UNIT_CONFIGS[type])
    .sort(() => Math.random() - 0.5)
  const slotCount = Math.max(1, Math.min(5, requestedSlots, 1 + supportTypes.length))
  const unitTypes = [primaryType, ...supportTypes.slice(0, slotCount - 1)]
  const baseWeights = [0.46, 0.24, 0.15, 0.09, 0.06]
  const totalWeight = baseWeights.slice(0, unitTypes.length).reduce((sum, weight) => sum + weight, 0)
  return unitTypes.map((unitType, index) => ({
    unitType,
    count: Math.max(index === 0 ? 3 : 2, Math.floor((targetPower * (baseWeights[index] / totalWeight)) / Math.max(1, calculateMonsterPower(unitType, 1))))
  }))
}
