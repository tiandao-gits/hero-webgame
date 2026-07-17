// 兵种配置数据

// 兵种类别：怪物 / 势力兵种
export type UnitCategory = 'monster' | 'faction'
// 势力标识
export type FactionId = 'player' | 'enemy_1' | 'enemy_2' | 'neutral'

export interface UnitConfig {
  id: string
  name: string
  hp: number
  attack: number
  defense: number
  speed: number
  cost: {
    gold: number
    resources?: {
      wood?: number
      ore?: number
      gems?: number
      sulfur?: number
      mercury?: number
    }
  }
  icon: string
  description: string
  // 兵种类别
  category: UnitCategory
  // 所属势力（faction 类兵种必填）；basic=true 表示各势力共享的基础兵种
  faction?: FactionId
  basic?: boolean
  // 所需校场等级（仅 faction 类兵种）
  barracksLevel?: number
  // 是否为 Boss
  isBoss?: boolean
}

export const UNIT_CONFIGS: Record<string, UnitConfig> = {
  // ========== 基础兵种（各势力共享，basic=true） ==========
  pikeman: {
    id: 'pikeman',
    name: '枪兵',
    hp: 10,
    attack: 4,
    defense: 5,
    speed: 4,
    cost: { gold: 60 },
    icon: '🗡️',
    description: '基础步兵，防御较高',
    category: 'faction',
    basic: true,
    barracksLevel: 1
  },
  archer: {
    id: 'archer',
    name: '弓箭手',
    hp: 10,
    attack: 6,
    defense: 3,
    speed: 4,
    cost: { gold: 100 },
    icon: '🏹',
    description: '基础远程攻击单位',
    category: 'faction',
    basic: true,
    barracksLevel: 1
  },
  Swordsman: {
    id: 'swordsman',
    name: '剑士',
    hp: 35,
    attack: 10,
    defense: 12,
    speed: 5,
    cost: { gold: 300, resources: { ore: 2 } },
    icon: '⚔️',
    description: '基础精锐步兵，攻防均衡',
    category: 'faction',
    basic: true,
    barracksLevel: 3
  },
  Priest: {
    id: 'priest',
    name: '牧师',
    hp: 45,
    attack: 14,
    defense: 10,
    speed: 5,
    cost: { gold: 550, resources: { gems: 1 } },
    icon: '⛪',
    description: '基础治疗单位，可以治疗友军',
    category: 'faction',
    basic: true,
    barracksLevel: 4
  },

  // ========== 玩家势力（神圣联盟）特殊高级兵种 ==========
  Griffin: {
    id: 'griffin',
    name: '狮鹫',
    hp: 25,
    attack: 8,
    defense: 8,
    speed: 6,
    cost: { gold: 200, resources: { ore: 1 } },
    icon: '🦅',
    description: '玩家势力飞行单位，速度快',
    category: 'faction',
    faction: 'player',
    barracksLevel: 2
  },
  Cavalier: {
    id: 'cavalier',
    name: '骑士',
    hp: 100,
    attack: 20,
    defense: 20,
    speed: 7,
    cost: { gold: 1000, resources: { ore: 5, gems: 2 } },
    icon: '🐴',
    description: '玩家势力最强陆地单位',
    category: 'faction',
    faction: 'player',
    barracksLevel: 5
  },
  Angel: {
    id: 'angel',
    name: '天使',
    hp: 200,
    attack: 50,
    defense: 50,
    speed: 12,
    cost: { gold: 3000, resources: { gems: 5, sulfur: 3 } },
    icon: '👼',
    description: '玩家势力传说生物',
    category: 'faction',
    faction: 'player',
    barracksLevel: 6
  },

  // ========== 敌方势力1（暗影王国）特殊高级兵种 ==========
  ShadowKnight: {
    id: 'shadowknight',
    name: '暗影骑士',
    hp: 90,
    attack: 22,
    defense: 18,
    speed: 7,
    cost: { gold: 900 },
    icon: '🖤',
    description: '暗影王国精锐骑兵',
    category: 'faction',
    faction: 'enemy_1',
    barracksLevel: 5
  },
  Necromancer: {
    id: 'necromancer',
    name: '死灵法师',
    hp: 60,
    attack: 28,
    defense: 12,
    speed: 5,
    cost: { gold: 1500, resources: { gems: 3 } },
    icon: '🧙‍♂️',
    description: '暗影王国亡灵法师',
    category: 'faction',
    faction: 'enemy_1',
    barracksLevel: 6
  },

  // ========== 敌方势力2（亡灵军团）特殊高级兵种 ==========
  DeathKnight: {
    id: 'deathknight',
    name: '死亡骑士',
    hp: 110,
    attack: 24,
    defense: 22,
    speed: 6,
    cost: { gold: 1100 },
    icon: '💀',
    description: '亡灵军团不死骑士',
    category: 'faction',
    faction: 'enemy_2',
    barracksLevel: 5
  },
  Lich: {
    id: 'lich',
    name: '巫妖',
    hp: 90,
    attack: 30,
    defense: 20,
    speed: 6,
    cost: { gold: 1200, resources: { gems: 3 } },
    icon: '💀',
    description: '亡灵军团强大亡灵法师',
    category: 'faction',
    faction: 'enemy_2',
    barracksLevel: 6
  },

  // ========== 怪物（不可招募，野外中立） ==========
  Goblin: {
    id: 'goblin',
    name: '哥布林',
    hp: 5,
    attack: 2,
    defense: 1,
    speed: 4,
    cost: { gold: 30 },
    icon: '👺',
    description: '弱小的地精',
    category: 'monster'
  },
  Orc: {
    id: 'orc',
    name: '兽人',
    hp: 15,
    attack: 5,
    defense: 3,
    speed: 4,
    cost: { gold: 80 },
    icon: '👹',
    description: '野蛮的兽人战士',
    category: 'monster'
  },
  Wolf: {
    id: 'wolf',
    name: '狼',
    hp: 10,
    attack: 4,
    defense: 2,
    speed: 6,
    cost: { gold: 50 },
    icon: '🐺',
    description: '快速的野兽',
    category: 'monster'
  },
  Troll: {
    id: 'troll',
    name: '巨魔',
    hp: 40,
    attack: 12,
    defense: 8,
    speed: 3,
    cost: { gold: 300 },
    icon: '🧌',
    description: '巨大的怪物',
    category: 'monster'
  },
  Skeleton: {
    id: 'skeleton',
    name: '骷髅',
    hp: 8,
    attack: 3,
    defense: 2,
    speed: 4,
    cost: { gold: 40 },
    icon: '💀',
    description: '亡灵战士',
    category: 'monster'
  },
  Zombie: {
    id: 'zombie',
    name: '僵尸',
    hp: 12,
    attack: 4,
    defense: 4,
    speed: 2,
    cost: { gold: 60 },
    icon: '🧟',
    description: '缓慢但坚韧的亡灵',
    category: 'monster'
  },
  Vampire: {
    id: 'vampire',
    name: '吸血鬼',
    hp: 30,
    attack: 10,
    defense: 8,
    speed: 7,
    cost: { gold: 250 },
    icon: '🧛',
    description: '吸血怪物，攻击吸血',
    category: 'monster'
  },
  Witch: {
    id: 'witch',
    name: '女巫',
    hp: 20,
    attack: 15,
    defense: 5,
    speed: 5,
    cost: { gold: 350 },
    icon: '🧙‍♀️',
    description: '使用黑暗魔法的女巫',
    category: 'monster'
  },
  Demon: {
    id: 'demon',
    name: '恶魔',
    hp: 60,
    attack: 18,
    defense: 15,
    speed: 6,
    cost: { gold: 500 },
    icon: '😈',
    description: '来自地狱的恶魔',
    category: 'monster'
  },
  Ghost: {
    id: 'ghost',
    name: '幽灵',
    hp: 15,
    attack: 8,
    defense: 10,
    speed: 8,
    cost: { gold: 180 },
    icon: '👻',
    description: '飘忽不定的灵体',
    category: 'monster'
  },
  Spider: {
    id: 'spider',
    name: '巨蛛',
    hp: 18,
    attack: 6,
    defense: 4,
    speed: 5,
    cost: { gold: 120 },
    icon: '🕷️',
    description: '巨大的毒蜘蛛',
    category: 'monster'
  },
  Bear: {
    id: 'bear',
    name: '巨熊',
    hp: 25,
    attack: 8,
    defense: 6,
    speed: 4,
    cost: { gold: 150 },
    icon: '🐻',
    description: '强壮的野兽',
    category: 'monster'
  },
  Bandit: {
    id: 'bandit',
    name: '强盗',
    hp: 12,
    attack: 5,
    defense: 3,
    speed: 5,
    cost: { gold: 70 },
    icon: '🥷',
    description: '拦路抢劫的强盗',
    category: 'monster'
  },
  Minotaur: {
    id: 'minotaur',
    name: '牛头怪',
    hp: 50,
    attack: 15,
    defense: 12,
    speed: 5,
    cost: { gold: 400 },
    icon: '🐂',
    description: '半人半牛的怪物',
    category: 'monster'
  },
  Werewolf: {
    id: 'werewolf',
    name: '狼人',
    hp: 35,
    attack: 12,
    defense: 8,
    speed: 7,
    cost: { gold: 280 },
    icon: '🐺',
    description: '月圆之夜的恐怖生物',
    category: 'monster'
  },
  Golem: {
    id: 'golem',
    name: '石像鬼',
    hp: 80,
    attack: 14,
    defense: 20,
    speed: 3,
    cost: { gold: 600 },
    icon: '🗿',
    description: '由魔法驱动的石像',
    category: 'monster'
  },
  Hydra: {
    id: 'hydra',
    name: '九头蛇',
    hp: 120,
    attack: 25,
    defense: 18,
    speed: 5,
    cost: { gold: 1500 },
    icon: '🐍',
    description: '砍掉一个头会长出两个',
    category: 'monster'
  },
  Phoenix: {
    id: 'phoenix',
    name: '凤凰',
    hp: 180,
    attack: 40,
    defense: 35,
    speed: 11,
    cost: { gold: 2500, resources: { sulfur: 4 } },
    icon: '🔥',
    description: '浴火重生的神鸟',
    category: 'monster'
  },
  Basilisk: {
    id: 'basilisk',
    name: '蛇怪',
    hp: 70,
    attack: 20,
    defense: 16,
    speed: 5,
    cost: { gold: 800 },
    icon: '🦎',
    description: '凝视即可致死',
    category: 'monster'
  },
  Chimera: {
    id: 'chimera',
    name: '奇美拉',
    hp: 95,
    attack: 22,
    defense: 17,
    speed: 7,
    cost: { gold: 1100 },
    icon: '🦁',
    description: '狮头羊身蛇尾的怪物',
    category: 'monster'
  },
  Cyclops: {
    id: 'cyclops',
    name: '独眼巨人',
    hp: 110,
    attack: 28,
    defense: 14,
    speed: 4,
    cost: { gold: 1300 },
    icon: '👁️',
    description: '巨大的独眼生物',
    category: 'monster'
  },
  Medusa: {
    id: 'medusa',
    name: '美杜莎',
    hp: 65,
    attack: 18,
    defense: 12,
    speed: 6,
    cost: { gold: 700 },
    icon: '🐍',
    description: '蛇发女妖，凝视石化',
    category: 'monster'
  },
  Dragon: {
    id: 'dragon',
    name: '巨龙',
    hp: 250,
    attack: 55,
    defense: 45,
    speed: 10,
    cost: { gold: 3000 },
    icon: '🐉',
    description: '强大的龙',
    category: 'monster'
  },

  // ========== 三大终极 Boss ==========
  BossRedDragon: {
    id: 'bossreddragon',
    name: '赤焰龙皇',
    hp: 800,
    attack: 120,
    defense: 80,
    speed: 12,
    cost: { gold: 10000 },
    icon: '🐉',
    description: '盘踞火山深处的终极Boss，吐息可焚毁城池',
    category: 'monster',
    isBoss: true
  },
  BossLichKing: {
    id: 'bosslichking',
    name: '巫妖之王',
    hp: 700,
    attack: 100,
    defense: 90,
    speed: 8,
    cost: { gold: 9000 },
    icon: '💀',
    description: '统御亡灵的终极Boss，掌握死亡法则',
    category: 'monster',
    isBoss: true
  },
  BossDemonLord: {
    id: 'bossdemonlord',
    name: '深渊魔王',
    hp: 900,
    attack: 110,
    defense: 100,
    speed: 9,
    cost: { gold: 12000 },
    icon: '😈',
    description: '来自深渊的终极Boss，毁灭的化身',
    category: 'monster',
    isBoss: true
  }
}

// 获取某势力可招募的所有兵种（基础兵种 + 该势力专属兵种）
export function getFactionUnits(factionId: FactionId): UnitConfig[] {
  return Object.values(UNIT_CONFIGS).filter(
    u => u.category === 'faction' && (u.basic || u.faction === factionId)
  )
}

// 获取所有怪物类型（用于随机生成野外怪物）
export function getMonsterUnits(): UnitConfig[] {
  return Object.values(UNIT_CONFIGS).filter(
    u => u.category === 'monster' && !u.isBoss
  )
}

// 获取所有 Boss
export function getBossUnits(): UnitConfig[] {
  return Object.values(UNIT_CONFIGS).filter(u => u.isBoss)
}

// ========== 攻击范围规则 ==========
// 近战 1 格 / 英雄类 2 格 / 弓箭 3 格 / 攻城 5 格 / 法师 6 格
export const ATTACK_RANGES: Record<string, number> = {
  // 近战 1 格
  pikeman: 1, Swordsman: 1, Goblin: 1, Orc: 1, Wolf: 1, Skeleton: 1, Zombie: 1,
  Vampire: 1, Bandit: 1, Bear: 1, Spider: 1, Minotaur: 1, Werewolf: 1, Troll: 1,
  Hydra: 1, Basilisk: 1,
  // 英雄类（骑兵/飞行/冲锋）2 格
  Griffin: 2, Cavalier: 2, Angel: 2, ShadowKnight: 2, DeathKnight: 2,
  Phoenix: 2, Chimera: 2, Dragon: 2, BossRedDragon: 2, BossDemonLord: 2,
  // 弓箭 3 格
  archer: 3, Medusa: 3,
  // 攻城 5 格
  Golem: 5, Cyclops: 5,
  // 法师 6 格
  Priest: 6, Necromancer: 6, Lich: 6, Witch: 6, Demon: 6, Ghost: 6, BossLichKing: 6
}

// 获取兵种攻击范围（格数），未配置默认为近战 1 格
export function getAttackRange(unitType: string): number {
  return ATTACK_RANGES[unitType] ?? 1
}

// 获取兵种攻击范围类别
export function getAttackRangeClass(unitType: string): 'melee' | 'hero' | 'archer' | 'siege' | 'mage' {
  const r = ATTACK_RANGES[unitType]
  if (r === 6) return 'mage'
  if (r === 5) return 'siege'
  if (r === 3) return 'archer'
  if (r === 2) return 'hero'
  return 'melee'
}

// 是否为法师类（可施放技能）
export function isMageUnit(unitType: string): boolean {
  return getAttackRangeClass(unitType) === 'mage'
}
