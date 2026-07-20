// 建筑配置数据

import { Resources } from '../../types/game'

export type BuildingCategory = 'economy' | 'military' | 'service' | 'commerce'

export interface BuildingConfig {
  id: string
  name: string
  description: string
  maxLevel: number
  cost: (level: number) => Resources
  production?: (level: number) => Partial<Resources>
  /** 建造/升级所需回合数 */
  buildTurns: (level: number) => number
  icon: string
  category: BuildingCategory
  unlockLevel?: number
  /** 隐藏建筑（不在建筑列表显示，如城墙走独立升级区） */
  hidden?: boolean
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
      food: 150 * Math.pow(2, level - 1)
    }),
    buildTurns: (level) => level,
    icon: '🌾',
    category: 'economy'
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
      ore: 5 * level
    }),
    buildTurns: (level) => level === 1 ? 1 : level + 1,
    icon: '⛏️',
    category: 'economy'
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
      wood: 5 * level
    }),
    buildTurns: (level) => level === 1 ? 1 : level + 1,
    icon: '🪓',
    category: 'economy'
  },
  tavern: {
    id: 'tavern',
    name: '酒馆',
    description: '招募英雄',
    maxLevel: 2,
    cost: (level) => ({
      gold: 2000 * level,
      wood: 15 * level,
      ore: 5 * level,
      gems: 0,
      sulfur: 0,
      mercury: 0,
      food: 0
    }),
    buildTurns: (level) => level === 1 ? 1 : level + 2,
    icon: '🍺',
    category: 'service'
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
    buildTurns: (level) => level === 1 ? 1 : level + 1,
    icon: '🏛️',
    category: 'military'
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
    buildTurns: (level) => level === 1 ? 1 : level + 2,
    icon: '🔨',
    category: 'service'
  },
  market: {
    id: 'market',
    name: '市场',
    description: '增加金币收入',
    maxLevel: 5,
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
      // 平滑边际收益，避免 Lv.5 指数产出在两回合内回本并摧毁中后期金流。
      gold: [0, 350, 700, 1200, 1900, 2800][level] || 2800
    }),
    buildTurns: (level) => level === 1 ? 1 : level + 1,
    icon: '🏪',
    category: 'commerce'
  },
  shop: {
    id: 'shop',
    name: '商店',
    description: '出售药水、削弱药剂和回城卷轴，英雄需在城堡周围购买',
    maxLevel: 3,
    cost: (level) => ({
      gold: 1000 * level,
      wood: 8 * level,
      ore: 4 * level,
      gems: 0,
      sulfur: 0,
      mercury: 0,
      food: 0
    }),
    buildTurns: (level) => level,
    icon: '🧪',
    category: 'service'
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
    buildTurns: (level) => level,
    icon: '🏰',
    category: 'military',
    hidden: true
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
    buildTurns: (level) => level === 1 ? 1 : level + 2,
    icon: '⚙️',
    category: 'military'
  },
  training_ground: {
    id: 'training_ground',
    name: '训练场',
    description: '升级与回收士兵，最高五级；Lv1解锁精锐，Lv3解锁皇家，Lv5降低训练费用',
    maxLevel: 5,
    cost: (level) => ({
      gold: 2500 * level,
      wood: 20 * level,
      ore: 15 * level,
      gems: 0,
      sulfur: 0,
      mercury: 0,
      food: 0
    }),
    buildTurns: (level) => level === 1 ? 1 : level + 2,
    icon: '🏫',
    category: 'military'
  },
  chamber_of_commerce: {
    id: 'chamber_of_commerce',
    name: '商会',
    description: '按百分比提升市场金币收益，每级 +10% 市场 + 100 金币',
    maxLevel: 5,
    cost: (level) => ({
      gold: 1500 * level,
      wood: 10 * level,
      ore: 5 * level,
      gems: 0,
      sulfur: 0,
      mercury: 0,
      food: 0
    }),
    production: (level) => ({ gold: 100 * level }),
    buildTurns: (level) => level === 1 ? 1 : level + 2,
    icon: '💼',
    category: 'commerce'
  },
  tax_office: {
    id: 'tax_office',
    name: '税收所',
    description: '每回合按人口×税率产出金币，累积在城堡金库',
    maxLevel: 5,
    cost: (level) => ({
      gold: 1200 * level,
      wood: 8 * level,
      ore: 8 * level,
      gems: 0,
      sulfur: 0,
      mercury: 0,
      food: 0
    }),
    buildTurns: (level) => level === 1 ? 1 : level + 1,
    icon: '🏦',
    category: 'commerce'
  }
}
