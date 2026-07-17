// 建筑配置数据

import { Resources } from '../../types/game'

export interface BuildingConfig {
  id: string
  name: string
  description: string
  maxLevel: number
  cost: (level: number) => Resources
  production?: (level: number) => Partial<Resources>
  icon: string
  unlockLevel?: number
}

export const BUILDING_CONFIGS: Record<string, BuildingConfig> = {
  farm: {
    id: 'farm',
    name: '农田',
    description: '生产食物，供养军队',
    maxLevel: 5,
    cost: (level) => ({
      gold: 500 * level,
      wood: 5 * level,
      ore: 0,
      gems: 0,
      sulfur: 0,
      mercury: 0,
      food: 0
    }),
    production: (level) => ({
      food: 10 * level
    }),
    icon: '🌾'
  },
  mine: {
    id: 'mine',
    name: '矿场',
    description: '开采矿石资源',
    maxLevel: 5,
    cost: (level) => ({
      gold: 800 * level,
      wood: 10 * level,
      ore: 0,
      gems: 0,
      sulfur: 0,
      mercury: 0,
      food: 0
    }),
    production: (level) => ({
      ore: 2 * level
    }),
    icon: '⛏️'
  },
  sawmill: {
    id: 'sawmill',
    name: '伐木场',
    description: '采伐木材资源',
    maxLevel: 5,
    cost: (level) => ({
      gold: 600 * level,
      wood: 0,
      ore: 5 * level,
      gems: 0,
      sulfur: 0,
      mercury: 0,
      food: 0
    }),
    production: (level) => ({
      wood: 2 * level
    }),
    icon: '🪓'
  },
  tavern: {
    id: 'tavern',
    name: '酒馆',
    description: '招募英雄',
    maxLevel: 3,
    cost: (level) => ({
      gold: 2000 * level,
      wood: 15 * level,
      ore: 5 * level,
      gems: 0,
      sulfur: 0,
      mercury: 0,
      food: 0
    }),
    icon: '🍺'
  },
  barracks: {
    id: 'barracks',
    name: '校场',
    description: '训练士兵',
    maxLevel: 5,
    cost: (level) => ({
      gold: 1000 * level,
      wood: 10 * level,
      ore: 10 * level,
      gems: 0,
      sulfur: 0,
      mercury: 0,
      food: 0
    }),
    icon: '🏛️'
  },
  smithy: {
    id: 'smithy',
    name: '铁匠铺',
    description: '制造武器和防具',
    maxLevel: 3,
    cost: (level) => ({
      gold: 1500 * level,
      wood: 8 * level,
      ore: 15 * level,
      gems: 0,
      sulfur: 0,
      mercury: 0,
      food: 0
    }),
    icon: '🔨'
  },
  market: {
    id: 'market',
    name: '市场',
    description: '增加金币收入',
    maxLevel: 3,
    cost: (level) => ({
      gold: 1200 * level,
      wood: 12 * level,
      ore: 0,
      gems: 0,
      sulfur: 0,
      mercury: 0,
      food: 0
    }),
    production: (level) => ({
      gold: 300 * level
    }),
    icon: '🏪'
  },
  wall: {
    id: 'wall',
    name: '城墙',
    description: '增加城堡防御',
    maxLevel: 5,
    cost: (level) => ({
      gold: 1000 * level,
      wood: 5 * level,
      ore: 20 * level,
      gems: 0,
      sulfur: 0,
      mercury: 0,
      food: 0
    }),
    icon: '🏰'
  },
  workshop: {
    id: 'workshop',
    name: '工坊',
    description: '生产攻城装备',
    maxLevel: 3,
    cost: (level) => ({
      gold: 2000 * level,
      wood: 15 * level,
      ore: 10 * level,
      gems: 0,
      sulfur: 0,
      mercury: 0,
      food: 0
    }),
    icon: '⚙️'
  }
}
