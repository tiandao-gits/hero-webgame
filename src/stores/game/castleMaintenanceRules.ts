import type { Resources } from '../../types/game'

export const WALL_HP_SCALE = 10
export const WALL_REPAIR_HP = 30 * WALL_HP_SCALE
export const WALL_UPGRADE_HP = 50 * WALL_HP_SCALE
export const WALL_HP_PER_POPULATION_LEVEL = 50 * WALL_HP_SCALE
export const WALL_REPAIR_COST: Resources = {
  gold: 300,
  wood: 0,
  ore: 5,
  gems: 0,
  sulfur: 0,
  mercury: 0,
  food: 0
}
export const WALL_UPGRADE_COST: Resources = {
  gold: 1500,
  wood: 10,
  ore: 30,
  gems: 0,
  sulfur: 0,
  mercury: 0,
  food: 0
}
export const WALL_MAX_LIMIT = 500 * WALL_HP_SCALE

export const hasEnoughResources = (available: Resources, cost: Resources): boolean =>
  Object.entries(cost).every(([key, amount]) => available[key as keyof Resources] >= amount)

export const subtractResources = (available: Resources, cost: Resources): Resources => ({
  gold: available.gold - cost.gold,
  wood: available.wood - cost.wood,
  ore: available.ore - cost.ore,
  gems: available.gems - cost.gems,
  sulfur: available.sulfur - cost.sulfur,
  mercury: available.mercury - cost.mercury,
  food: available.food - cost.food
})
