import type { Resources } from '../../types/game'
import type { UnitConfig } from '../config/units'

export function getRecruitCost(config: UnitConfig, count: number): Resources {
  const amount = Math.max(0, Math.floor(count))
  const special = config.cost.resources || {}
  return {
    gold: config.cost.gold * amount,
    wood: (special.wood || 0) * amount,
    ore: (special.ore || 0) * amount,
    gems: (special.gems || 0) * amount,
    sulfur: (special.sulfur || 0) * amount,
    mercury: (special.mercury || 0) * amount,
    food: amount * 2
  }
}

export function getMaxRecruitable(config: UnitConfig, resources: Resources): number {
  const one = getRecruitCost(config, 1)
  const limits = (Object.keys(one) as Array<keyof Resources>)
    .filter(key => one[key] > 0)
    .map(key => Math.floor(resources[key] / one[key]))
  return Math.max(0, Math.min(9999, ...limits))
}

export function describeMissingRecruitResources(cost: Resources, resources: Resources): string {
  const names: Record<keyof Resources, string> = {
    gold: '金币', wood: '木材', ore: '矿石', gems: '宝石', sulfur: '硫磺', mercury: '水银', food: '食物'
  }
  return (Object.keys(cost) as Array<keyof Resources>)
    .filter(key => resources[key] < cost[key])
    .map(key => `${names[key]}缺少 ${cost[key] - resources[key]}`)
    .join('、')
}
