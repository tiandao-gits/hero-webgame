// 兵种配置数据

// 兵种类别：怪物 / 势力兵种
export type UnitCategory = 'monster' | 'faction'
// 势力标识
export type FactionId = 'player' | 'enemy_1' | 'enemy_2' | 'enemy_3' | 'neutral'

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
  // ===== 训练场升级系统 =====
  // 升级来源：该兵种由哪个兵种升级而来（如 pikeman_2 的 upgradeFrom = 'pikeman'）
  upgradeFrom?: string
  // 兵种等级（1=基础, 2=精锐, 3=皇家）
  upgradeLevel?: number
  // 升级所需资源（单个士兵）
  upgradeCost?: { gold: number; ore?: number; gems?: number }
  // 所需训练场等级
  trainingGroundLevel?: number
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
    cost: { gold: 3000, resources: { gems: 5 } },
    icon: '👼',
    description: '玩家势力传说生物',
    category: 'faction',
    faction: 'player',
    barracksLevel: 5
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
    barracksLevel: 5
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
    icon: '🏇',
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
    icon: '🧙',
    description: '亡灵军团强大亡灵法师',
    category: 'faction',
    faction: 'enemy_2',
    barracksLevel: 5
  },

  // ========== 敌方势力3（深渊教团）特殊高级兵种 ==========
  Infernal: {
    id: 'infernal',
    name: '炽炎魔',
    hp: 30,
    attack: 12,
    defense: 8,
    speed: 6,
    cost: { gold: 200, resources: { sulfur: 1 } },
    icon: '🔥',
    description: '深渊教团的低阶火焰兵，擅长快速压迫',
    category: 'faction',
    faction: 'enemy_3',
    barracksLevel: 2
  },
  AbyssWarrior: {
    id: 'abysswarrior',
    name: '炼狱武士',
    hp: 120,
    attack: 28,
    defense: 24,
    speed: 7,
    cost: { gold: 1500, resources: { ore: 4, sulfur: 2 } },
    icon: '🗡️',
    description: '重甲突进的深渊精锐，承担正面突破',
    category: 'faction',
    faction: 'enemy_3',
    barracksLevel: 5
  },
  RiftMage: {
    id: 'riftmage',
    name: '裂隙法师',
    hp: 75,
    attack: 32,
    defense: 14,
    speed: 5,
    cost: { gold: 1400, resources: { gems: 2, mercury: 2 } },
    icon: '🌀',
    description: '操纵裂隙火焰的远程法师，召唤受法力与持续回合限制',
    category: 'faction',
    faction: 'enemy_3',
    barracksLevel: 5
  },

  // ========== 训练场升级兵种（不同级别为不同单位，不可混编） ==========
  // 枪兵精锐（Lv2）
  pikeman_2: {
    id: 'pikeman_2',
    name: '枪兵 II',
    hp: 15,
    attack: 5,
    defense: 7,
    speed: 5,
    cost: { gold: 60 },
    icon: '🗡️',
    description: '精锐枪兵，攻防提升',
    category: 'faction',
    basic: true,
    barracksLevel: 1,
    upgradeFrom: 'pikeman',
    upgradeLevel: 2,
    upgradeCost: { gold: 180, ore: 3 },
    trainingGroundLevel: 1
  },
  // 枪兵皇家（Lv3）
  pikeman_3: {
    id: 'pikeman_3',
    name: '枪兵 III',
    hp: 20,
    attack: 7,
    defense: 9,
    speed: 6,
    cost: { gold: 60 },
    icon: '🗡️',
    description: '皇家枪兵，铜墙铁壁',
    category: 'faction',
    basic: true,
    barracksLevel: 1,
    upgradeFrom: 'pikeman_2',
    upgradeLevel: 3,
    upgradeCost: { gold: 220, ore: 5 },
    trainingGroundLevel: 3
  },
  // 弓箭手精锐（Lv2）
  archer_2: {
    id: 'archer_2',
    name: '弓箭手 II',
    hp: 15,
    attack: 8,
    defense: 4,
    speed: 5,
    cost: { gold: 100 },
    icon: '🏹',
    description: '精锐弓箭手，火力更强',
    category: 'faction',
    basic: true,
    barracksLevel: 1,
    upgradeFrom: 'archer',
    upgradeLevel: 2,
    upgradeCost: { gold: 180, ore: 3 },
    trainingGroundLevel: 1
  },
  // 弓箭手皇家（Lv3）
  archer_3: {
    id: 'archer_3',
    name: '弓箭手 III',
    hp: 20,
    attack: 10,
    defense: 5,
    speed: 6,
    cost: { gold: 100 },
    icon: '🏹',
    description: '皇家弓箭手，箭无虚发',
    category: 'faction',
    basic: true,
    barracksLevel: 1,
    upgradeFrom: 'archer_2',
    upgradeLevel: 3,
    upgradeCost: { gold: 180, ore: 5, gems: 1 },
    trainingGroundLevel: 3
  },
  // 剑士精锐（Lv2）
  Swordsman_2: {
    id: 'swordsman_2',
    name: '剑士 II',
    hp: 50,
    attack: 13,
    defense: 15,
    speed: 6,
    cost: { gold: 300, resources: { ore: 2 } },
    icon: '⚔️',
    description: '精锐剑士，坚不可摧',
    category: 'faction',
    basic: true,
    barracksLevel: 3,
    upgradeFrom: 'Swordsman',
    upgradeLevel: 2,
    upgradeCost: { gold: 430, ore: 6 },
    trainingGroundLevel: 1
  },
  // 剑士皇家（Lv3）
  Swordsman_3: {
    id: 'swordsman_3',
    name: '剑士 III',
    hp: 70,
    attack: 16,
    defense: 18,
    speed: 7,
    cost: { gold: 300, resources: { ore: 2 } },
    icon: '⚔️',
    description: '皇家剑士，所向披靡',
    category: 'faction',
    basic: true,
    barracksLevel: 3,
    upgradeFrom: 'Swordsman_2',
    upgradeLevel: 3,
    upgradeCost: { gold: 500, ore: 10, gems: 2 },
    trainingGroundLevel: 3
  },
  // 狮鹫精锐（Lv2）
  Griffin_2: {
    id: 'griffin_2',
    name: '狮鹫 II',
    hp: 38,
    attack: 10,
    defense: 10,
    speed: 7,
    cost: { gold: 200, resources: { ore: 1 } },
    icon: '🦅',
    description: '精锐狮鹫，制空优势',
    category: 'faction',
    faction: 'player',
    barracksLevel: 2,
    upgradeFrom: 'Griffin',
    upgradeLevel: 2,
    upgradeCost: { gold: 340, ore: 4 },
    trainingGroundLevel: 1
  },
  // 狮鹫皇家（Lv3）
  Griffin_3: {
    id: 'griffin_3',
    name: '狮鹫 III',
    hp: 50,
    attack: 13,
    defense: 12,
    speed: 8,
    cost: { gold: 200, resources: { ore: 1 } },
    icon: '🦅',
    description: '皇家狮鹫，天空霸主',
    category: 'faction',
    faction: 'player',
    barracksLevel: 2,
    upgradeFrom: 'Griffin_2',
    upgradeLevel: 3,
    upgradeCost: { gold: 350, ore: 6, gems: 2 },
    trainingGroundLevel: 3
  },

  // ========== 怪物（不可招募，野外中立） ==========
  Goblin: {
    id: 'goblin',
    name: '哥布林',
    hp: 9,
    attack: 4,
    defense: 2,
    speed: 4,
    cost: { gold: 30 },
    icon: '👺',
    description: '弱小的地精',
    category: 'monster'
  },
  Orc: {
    id: 'orc',
    name: '兽人',
    hp: 28,
    attack: 9,
    defense: 5,
    speed: 4,
    cost: { gold: 80 },
    icon: '👹',
    description: '野蛮的兽人战士',
    category: 'monster'
  },
  Wolf: {
    id: 'wolf',
    name: '狼',
    hp: 18,
    attack: 7,
    defense: 3,
    speed: 6,
    cost: { gold: 50 },
    icon: '🐺',
    description: '快速的野兽',
    category: 'monster'
  },
  Troll: {
    id: 'troll',
    name: '巨魔',
    hp: 72,
    attack: 20,
    defense: 14,
    speed: 3,
    cost: { gold: 300 },
    icon: '🧌',
    description: '巨大的怪物',
    category: 'monster'
  },
  Skeleton: {
    id: 'skeleton',
    name: '骷髅',
    hp: 14,
    attack: 5,
    defense: 3,
    speed: 4,
    cost: { gold: 40 },
    icon: '🦴',
    description: '亡灵战士',
    category: 'monster'
  },
  Zombie: {
    id: 'zombie',
    name: '僵尸',
    hp: 22,
    attack: 7,
    defense: 7,
    speed: 2,
    cost: { gold: 60 },
    icon: '🧟',
    description: '缓慢但坚韧的亡灵',
    category: 'monster'
  },
  Vampire: {
    id: 'vampire',
    name: '吸血鬼',
    hp: 54,
    attack: 17,
    defense: 14,
    speed: 7,
    cost: { gold: 250 },
    icon: '🧛',
    description: '吸血怪物，攻击吸血',
    category: 'monster'
  },
  Witch: {
    id: 'witch',
    name: '女巫',
    hp: 36,
    attack: 25,
    defense: 9,
    speed: 5,
    cost: { gold: 350 },
    icon: '🧙‍♀️',
    description: '使用黑暗魔法的女巫',
    category: 'monster'
  },
  Demon: {
    id: 'demon',
    name: '恶魔',
    hp: 108,
    attack: 30,
    defense: 26,
    speed: 6,
    cost: { gold: 500 },
    icon: '👿',
    description: '来自地狱的恶魔',
    category: 'monster'
  },
  Ghost: {
    id: 'ghost',
    name: '幽灵',
    hp: 27,
    attack: 14,
    defense: 17,
    speed: 8,
    cost: { gold: 180 },
    icon: '👻',
    description: '飘忽不定的灵体',
    category: 'monster'
  },
  Spider: {
    id: 'spider',
    name: '巨蛛',
    hp: 32,
    attack: 11,
    defense: 7,
    speed: 5,
    cost: { gold: 120 },
    icon: '🕷️',
    description: '巨大的毒蜘蛛',
    category: 'monster'
  },
  Bear: {
    id: 'bear',
    name: '巨熊',
    hp: 45,
    attack: 14,
    defense: 10,
    speed: 4,
    cost: { gold: 150 },
    icon: '🐻',
    description: '强壮的野兽',
    category: 'monster'
  },
  Bandit: {
    id: 'bandit',
    name: '强盗',
    hp: 22,
    attack: 9,
    defense: 5,
    speed: 5,
    cost: { gold: 70 },
    icon: '🥷',
    description: '拦路抢劫的强盗',
    category: 'monster'
  },
  Minotaur: {
    id: 'minotaur',
    name: '牛头怪',
    hp: 90,
    attack: 25,
    defense: 20,
    speed: 5,
    cost: { gold: 400 },
    icon: '🐂',
    description: '半人半牛的怪物',
    category: 'monster'
  },
  Werewolf: {
    id: 'werewolf',
    name: '狼人',
    hp: 63,
    attack: 20,
    defense: 14,
    speed: 7,
    cost: { gold: 280 },
    icon: '🐾',
    description: '月圆之夜的恐怖生物',
    category: 'monster'
  },
  Golem: {
    id: 'golem',
    name: '石像鬼',
    hp: 144,
    attack: 24,
    defense: 34,
    speed: 3,
    cost: { gold: 600 },
    icon: '🗿',
    description: '由魔法驱动的石像',
    category: 'monster'
  },
  // ===== 中等战力过渡怪物（填补 120/150/170 战力区间） =====
  Ogre: {
    id: 'ogre',
    name: '食人魔',
    hp: 99,
    attack: 30,
    defense: 26,
    speed: 5,
    cost: { gold: 500 },
    icon: '🧟‍♂️',
    description: '体型庞大的蛮力怪物',
    category: 'monster'
  },
  Wyvern: {
    id: 'wyvern',
    name: '双足飞龙',
    hp: 126,
    attack: 37,
    defense: 24,
    speed: 8,
    cost: { gold: 700 },
    icon: '🪽',
    description: '毒性飞龙，速度极快',
    category: 'monster'
  },
  Cerberus: {
    id: 'cerberus',
    name: '地狱犬',
    hp: 144,
    attack: 42,
    defense: 27,
    speed: 9,
    cost: { gold: 850 },
    icon: '🐕',
    description: '三头地狱犬，凶猛异常',
    category: 'monster'
  },
  Hydra: {
    id: 'hydra',
    name: '九头蛇',
    hp: 216,
    attack: 42,
    defense: 30,
    speed: 5,
    cost: { gold: 1500 },
    icon: '🐙',
    description: '砍掉一个头会长出两个',
    category: 'monster'
  },
  Phoenix: {
    id: 'phoenix',
    name: '凤凰',
    hp: 324,
    attack: 68,
    defense: 60,
    speed: 11,
    cost: { gold: 2500, resources: { sulfur: 4 } },
    icon: '🔥',
    description: '浴火重生的神鸟',
    category: 'monster'
  },
  Basilisk: {
    id: 'basilisk',
    name: '蛇怪',
    hp: 126,
    attack: 34,
    defense: 27,
    speed: 5,
    cost: { gold: 800 },
    icon: '🦎',
    description: '凝视即可致死',
    category: 'monster'
  },
  Chimera: {
    id: 'chimera',
    name: '奇美拉',
    hp: 171,
    attack: 37,
    defense: 29,
    speed: 7,
    cost: { gold: 1100 },
    icon: '🦁',
    description: '狮头羊身蛇尾的怪物',
    category: 'monster'
  },
  Cyclops: {
    id: 'cyclops',
    name: '独眼巨人',
    hp: 198,
    attack: 48,
    defense: 24,
    speed: 4,
    cost: { gold: 1300 },
    icon: '👁️',
    description: '巨大的独眼生物',
    category: 'monster'
  },
  Medusa: {
    id: 'medusa',
    name: '美杜莎',
    hp: 117,
    attack: 30,
    defense: 20,
    speed: 6,
    cost: { gold: 700 },
    icon: '🪬',
    description: '蛇发女妖，凝视石化',
    category: 'monster'
  },
  Dragon: {
    id: 'dragon',
    name: '巨龙',
    hp: 450,
    attack: 94,
    defense: 77,
    speed: 10,
    cost: { gold: 3000 },
    icon: '🐲',
    description: '强大的龙',
    category: 'monster'
  },

  // ========== 攻城机器（普通部队单位，可编入英雄队伍参战） ==========
  siege_catapult: {
    id: 'siege_catapult',
    name: '投石车',
    hp: 40,
    attack: 50,
    defense: 10,
    speed: 3,
    cost: { gold: 1000, resources: { wood: 10, ore: 5 } },
    icon: '🪨',
    description: '攻城机器，远程攻击城墙/城门，对结构体伤害×2',
    category: 'faction',
    basic: false,
    barracksLevel: 1
  },
  siege_ballista: {
    id: 'siege_ballista',
    name: '弩车',
    hp: 35,
    attack: 35,
    defense: 8,
    speed: 4,
    cost: { gold: 1500, resources: { wood: 8, ore: 8 } },
    icon: '🎯',
    description: '攻城机器，远程攻击，射速较快',
    category: 'faction',
    basic: false,
    barracksLevel: 1
  },
  siege_siegeTower: {
    id: 'siege_siegeTower',
    name: '攻城塔',
    hp: 80,
    attack: 20,
    defense: 20,
    speed: 2,
    cost: { gold: 2000, resources: { wood: 15, ore: 3 } },
    icon: '🏰',
    description: '攻城机器，高血量近战，可掩护部队靠近城墙',
    category: 'faction',
    basic: false,
    barracksLevel: 1
  },

  // ========== 三大终极 Boss ==========
  BossRedDragon: {
    id: 'bossreddragon',
    name: '赤焰龙皇',
    hp: 8000,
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
    hp: 7000,
    attack: 100,
    defense: 90,
    speed: 8,
    cost: { gold: 9000 },
    icon: '👑',
    description: '统御亡灵的终极Boss，掌握死亡法则',
    category: 'monster',
    isBoss: true
  },
  BossDemonLord: {
    id: 'bossdemonlord',
    name: '深渊魔王',
    hp: 9000,
    attack: 110,
    defense: 100,
    speed: 9,
    cost: { gold: 12000 },
    icon: '😈',
    description: '来自深渊的终极Boss，毁灭的化身',
    category: 'monster',
    isBoss: true
  },
  BossEmperorSoul: {
    id: 'bossemperorsoul',
    name: '帝王魂魄',
    hp: 12000,
    attack: 50,
    defense: 30,
    speed: 8,
    cost: { gold: 15000 },
    icon: '⚜️',
    description: '魂渊深处守护辉光誓约的帝王残魂，半血后进入辉光共鸣阶段',
    category: 'monster',
    isBoss: true
  }
}

// 获取某势力可招募的所有兵种（基础兵种 + 该势力专属兵种）
// 注意：升级兵种（有 upgradeFrom）不可直接招募，只能通过训练场升级获得
export function getFactionUnits(factionId: FactionId): UnitConfig[] {
  return Object.values(UNIT_CONFIGS).filter(
    u => u.category === 'faction' && !u.upgradeFrom && (u.basic || u.faction === factionId)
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
// 近战 1 格 / 冲锋与大型怪 2 格 / 弓弩 3 格 / 法师 4 格 / 攻城器械 5 格
export const ATTACK_RANGES: Record<string, number> = {
  // 近战 1 格
  pikeman: 1, pikeman_2: 1, pikeman_3: 1,
  Swordsman: 1, Swordsman_2: 1, Swordsman_3: 1,
  Goblin: 1, Orc: 1, Wolf: 1, Skeleton: 1, Zombie: 1,
  Vampire: 1, Bandit: 1, Bear: 1, Spider: 1, Minotaur: 1, Werewolf: 1, Troll: 1,
  Hydra: 2, Basilisk: 1, Ogre: 1, Cerberus: 1,
  // 英雄类（骑兵/飞行/冲锋）2 格
  Griffin: 2, Griffin_2: 2, Griffin_3: 2,
  Cavalier: 2, Angel: 2, ShadowKnight: 2, DeathKnight: 2,
  Infernal: 2, AbyssWarrior: 2,
  Phoenix: 2, Chimera: 2, Wyvern: 2, Dragon: 2, BossRedDragon: 2, BossDemonLord: 2,
  // 弓箭 3 格
  archer: 3, archer_2: 3, archer_3: 4, Ghost: 3,
  // 法师与特殊远程 4 格
  Priest: 4, Necromancer: 4, Lich: 4, RiftMage: 4, Witch: 4, Medusa: 4, Cyclops: 4, BossLichKing: 4, BossEmperorSoul: 4,
  // 攻城 5 格
  Golem: 1,
  // 攻城机器（投石车/弩车远程 5 格，攻城塔近战 1 格）
  siege_catapult: 5, siege_ballista: 5, siege_siegeTower: 1,
  // 恶魔以中距离火焰攻击
  Demon: 3
}

// 获取兵种攻击范围（格数），未配置默认为近战 1 格
export function getAttackRange(unitType: string): number {
  return ATTACK_RANGES[unitType] ?? 1
}

// 获取兵种攻击范围类别
export function getAttackRangeClass(unitType: string): 'melee' | 'hero' | 'archer' | 'siege' | 'mage' {
  const r = ATTACK_RANGES[unitType]
  if (r === 5) return 'siege'
  if (r === 4) return 'mage'
  if (r === 3) return 'archer'
  if (r === 2) return 'hero'
  return 'melee'
}

// 是否为法师类（可施放技能）
export function isMageUnit(unitType: string): boolean {
  return getAttackRangeClass(unitType) === 'mage'
}

// ===== 训练场升级系统辅助函数 =====

// 获取兵种的升级等级（1=基础, 2=精锐, 3=皇家）
export function getUnitUpgradeLevel(unitType: string): number {
  return UNIT_CONFIGS[unitType]?.upgradeLevel || 1
}

// 获取兵种的基础类型（如 pikeman_2 → pikeman）
export function getBaseUnitType(unitType: string): string {
  const config = UNIT_CONFIGS[unitType]
  if (!config?.upgradeFrom) return unitType
  // 递归找到最基础类型
  let base = config.upgradeFrom
  while (UNIT_CONFIGS[base]?.upgradeFrom) {
    base = UNIT_CONFIGS[base]!.upgradeFrom!
  }
  return base
}

// 获取某兵种的升级目标（如 pikeman → pikeman_2；已是最高级则返回 null）
export function getUpgradeTarget(unitType: string): string | null {
  return Object.entries(UNIT_CONFIGS).find(([, unit]) => unit.upgradeFrom === unitType)?.[0] || null
}

// 获取从基础兵种到指定等级的升级路径（如 pikeman → [pikeman_2, pikeman_3]）
export function getUpgradeChain(baseUnitType: string): string[] {
  const chain: string[] = []
  let current = baseUnitType
  while (true) {
    const next = getUpgradeTarget(current)
    if (!next) break
    chain.push(next)
    current = next
  }
  return chain
}

// 获取兵种显示名称（含等级标识）
export function getUnitDisplayName(unitType: string): string {
  return UNIT_CONFIGS[unitType]?.name || unitType
}

// 获取兵种等级标识颜色（用于UI显示）
export function getUnitLevelColor(unitType: string): string {
  const level = getUnitUpgradeLevel(unitType)
  if (level >= 3) return 'text-orange-400'
  if (level >= 2) return 'text-purple-400'
  return 'text-medieval-parchment'
}
