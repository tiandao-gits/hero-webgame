// 物品配置数据 — 重新设计的武器防具系统
// 每件装备可提供多种属性加成（攻击/防御/生命/速度/法力/暴击）
// 品质分级：common(普通) / rare(稀有) / epic(史诗) / legendary(传说)

import { Item, ItemRarity } from '../../types/game'

// 品质颜色（用于UI显示）
export const RARITY_COLORS: Record<ItemRarity, string> = {
  common: 'text-gray-300',
  uncommon: 'text-green-300',
  rare: 'text-blue-300',
  epic: 'text-purple-300',
  legendary: 'text-orange-300'
}

export const RARITY_LABELS: Record<ItemRarity, string> = {
  common: '普通',
  uncommon: '优良',
  rare: '极品',
  epic: '圣器',
  legendary: '神器'
}

export const RARITY_BORDER_COLORS: Record<ItemRarity, string> = {
  common: 'border-gray-500/40',
  uncommon: 'border-green-500/50',
  rare: 'border-blue-500/50',
  epic: 'border-purple-500/50',
  legendary: 'border-orange-500/60'
}

// 预定义装备模板（用于铁匠铺制造 & 战斗掉落）
export interface ItemTemplate {
  id: string
  name: string
  type: 'weapon' | 'armor' | 'accessory'
  rarity: ItemRarity
  attack?: number
  defense?: number
  hp?: number
  speed?: number
  mana?: number
  critRate?: number
  critDamage?: number
  lifeSteal?: number
  special?: string
  levelRequired: number
  // 制造所需铁匠铺等级（0=不可制造，仅掉落）
  smithyLevel?: number
  // 制造所需资源
  craftCost?: { gold: number; wood?: number; ore?: number; gems?: number }
}

// ===== 武器（攻击 + 暴击） =====
// T1-T2 普通, T3 稀有, T4 史诗, T5 传说
// ★ 需求 6：武器攻击力大幅增强（约 3 倍），让装备成长更有吸引力
const WEAPON_TEMPLATES: ItemTemplate[] = [
  { id: 'tpl_iron_sword', name: '铁剑', type: 'weapon', rarity: 'common', attack: 9, critRate: 5, levelRequired: 1, smithyLevel: 1, craftCost: { gold: 500, wood: 2, ore: 5 } },
  { id: 'tpl_steel_sword', name: '钢剑', type: 'weapon', rarity: 'common', attack: 18, critRate: 10, levelRequired: 2, smithyLevel: 2, craftCost: { gold: 900, wood: 3, ore: 9 } },
  { id: 'tpl_mithril_sword', name: '秘银剑', type: 'weapon', rarity: 'rare', attack: 30, critRate: 15, speed: 1, levelRequired: 4, smithyLevel: 3, craftCost: { gold: 1800, wood: 3, ore: 15, gems: 1 } },
  { id: 'tpl_dragon_sword', name: '龙晶剑', type: 'weapon', rarity: 'epic', attack: 48, critRate: 20, speed: 2, critDamage: 1.8, levelRequired: 6, smithyLevel: 3, special: '攻击附带灼烧效果' },
  { id: 'tpl_holy_sword', name: '圣剑·裁决', type: 'weapon', rarity: 'legendary', attack: 75, critRate: 30, speed: 3, critDamage: 2.0, levelRequired: 8, special: '圣光加持，对亡灵造成额外伤害' },
  // 宝箱专属高攻击武器（仅掉落，不可制造 —— 无 smithyLevel/craftCost）
  { id: 'tpl_phoenix_sword', name: '凤凰之剑', type: 'weapon', rarity: 'legendary', attack: 65, critRate: 25, speed: 3, critDamage: 2.0, levelRequired: 7, special: '浴火重生，攻击附带灼烧' },
  { id: 'tpl_abyss_blade', name: '深渊之刃', type: 'weapon', rarity: 'legendary', attack: 70, critRate: 20, speed: 2, critDamage: 2.2, levelRequired: 8, special: '深渊吞噬，对 Boss 额外伤害' },
]

// ===== 护甲（防御 + 生命） =====
const ARMOR_TEMPLATES: ItemTemplate[] = [
  { id: 'tpl_leather_armor', name: '皮甲', type: 'armor', rarity: 'common', defense: 3, hp: 20, levelRequired: 1, smithyLevel: 1, craftCost: { gold: 550, wood: 2, ore: 6 } },
  { id: 'tpl_chain_mail', name: '锁子甲', type: 'armor', rarity: 'common', defense: 6, hp: 40, levelRequired: 2, smithyLevel: 2, craftCost: { gold: 1100, wood: 1, ore: 11 } },
  { id: 'tpl_plate_armor', name: '板甲', type: 'armor', rarity: 'rare', defense: 10, hp: 80, levelRequired: 4, smithyLevel: 3, craftCost: { gold: 2100, wood: 3, ore: 18 } },
  { id: 'tpl_mithril_armor', name: '秘银甲', type: 'armor', rarity: 'epic', defense: 15, hp: 120, speed: 1, levelRequired: 6, smithyLevel: 3, special: '轻如鸿毛，坚如磐石' },
  { id: 'tpl_dragon_armor', name: '龙鳞甲', type: 'armor', rarity: 'legendary', defense: 25, hp: 200, speed: 2, levelRequired: 8, special: '免疫火焰伤害' },
]

// ===== 饰品（多种属性） =====
const ACCESSORY_TEMPLATES: ItemTemplate[] = [
  { id: 'tpl_ring_power', name: '力量之戒', type: 'accessory', rarity: 'common', attack: 3, levelRequired: 1, smithyLevel: 1, craftCost: { gold: 400, ore: 3 } },
  { id: 'tpl_amulet_guard', name: '守护护符', type: 'accessory', rarity: 'common', defense: 3, hp: 30, levelRequired: 2, smithyLevel: 1, craftCost: { gold: 400, ore: 3 } },
  { id: 'tpl_wind_boots', name: '疾风靴', type: 'accessory', rarity: 'rare', speed: 2, attack: 5, levelRequired: 3, smithyLevel: 2, craftCost: { gold: 1200, ore: 6, gems: 1 } },
  { id: 'tpl_mage_ring', name: '法师之戒', type: 'accessory', rarity: 'epic', mana: 10, attack: 8, critRate: 10, levelRequired: 5, smithyLevel: 3, craftCost: { gold: 1800, ore: 6, gems: 2 } },
  { id: 'tpl_king_crown', name: '王者之冠', type: 'accessory', rarity: 'legendary', attack: 10, defense: 10, hp: 100, mana: 10, speed: 1, levelRequired: 8, special: '全属性大幅提升' },
]

// 所有模板合集
export const ALL_ITEM_TEMPLATES: ItemTemplate[] = [
  ...WEAPON_TEMPLATES,
  ...ARMOR_TEMPLATES,
  ...ACCESSORY_TEMPLATES
]

// 兼容旧代码的 ITEM_CONFIGS（保留接口）
export const ITEM_CONFIGS: Record<string, Item> = {
  iron_sword: { id: 'iron_sword', name: '铁剑', type: 'weapon', attack: 9, critRate: 5, rarity: 'common', levelRequired: 1 },
  steel_sword: { id: 'steel_sword', name: '钢剑', type: 'weapon', attack: 18, critRate: 10, rarity: 'common', levelRequired: 2 },
  magic_sword: { id: 'magic_sword', name: '秘银剑', type: 'weapon', attack: 30, critRate: 15, speed: 1, rarity: 'rare', levelRequired: 4 },
  legendary_sword: { id: 'legendary_sword', name: '圣剑·裁决', type: 'weapon', attack: 75, critRate: 30, speed: 3, critDamage: 2.0, rarity: 'legendary', special: '圣光加持', levelRequired: 8 },
  leather_armor: { id: 'leather_armor', name: '皮甲', type: 'armor', defense: 3, hp: 20, rarity: 'common', levelRequired: 1 },
  chain_mail: { id: 'chain_mail', name: '锁子甲', type: 'armor', defense: 6, hp: 40, rarity: 'common', levelRequired: 2 },
  plate_armor: { id: 'plate_armor', name: '板甲', type: 'armor', defense: 10, hp: 80, rarity: 'rare', levelRequired: 4 },
  dragon_armor: { id: 'dragon_armor', name: '龙鳞甲', type: 'armor', defense: 25, hp: 200, speed: 2, rarity: 'legendary', special: '免疫火焰伤害', levelRequired: 8 },
  ring_of_power: { id: 'ring_of_power', name: '力量之戒', type: 'accessory', attack: 3, rarity: 'common', levelRequired: 1 },
  amulet_of_protection: { id: 'amulet_of_protection', name: '守护护符', type: 'accessory', defense: 3, hp: 30, rarity: 'common', levelRequired: 2 },
  cloak_of_kings: { id: 'cloak_of_kings', name: '王者之冠', type: 'accessory', attack: 10, defense: 10, hp: 100, mana: 10, speed: 1, rarity: 'legendary', special: '全属性提升', levelRequired: 8 }
}

// 固定地图事件“父亲的遗物”专属装备，不进入普通掉落与铁匠铺池。
export function createRoyalLegacyItems(uniqueSeed = Date.now()): Item[] {
  return [
    {
      id: `royal_sword_${uniqueSeed}`,
      name: '皇家宝剑',
      type: 'weapon',
      rarity: 'legendary',
      attack: 50,
      lifeSteal: 10,
      special: '王室传承：普通攻击造成实际伤害的10%转化为生命',
      levelRequired: 1
    },
    {
      id: `royal_armor_${uniqueSeed}`,
      name: '皇家宝甲',
      type: 'armor',
      rarity: 'legendary',
      defense: 10,
      hp: 100,
      special: '先王亲征时所穿的王室宝甲',
      levelRequired: 1
    }
  ]
}

// 根据铁匠铺等级获取可制造的装备模板
export function getCraftableTemplates(smithyLevel: number): ItemTemplate[] {
  return ALL_ITEM_TEMPLATES.filter(t => t.smithyLevel && t.smithyLevel <= smithyLevel)
}

// 根据铁匠铺等级获取可制造的武器模板
export function getCraftableWeapons(smithyLevel: number): ItemTemplate[] {
  return WEAPON_TEMPLATES.filter(t => t.smithyLevel && t.smithyLevel <= smithyLevel)
}

// 根据铁匠铺等级获取可制造的护甲模板
export function getCraftableArmors(smithyLevel: number): ItemTemplate[] {
  return ARMOR_TEMPLATES.filter(t => t.smithyLevel && t.smithyLevel <= smithyLevel)
}

// 根据铁匠铺等级获取可制造的饰品模板
export function getCraftableAccessories(smithyLevel: number): ItemTemplate[] {
  return ACCESSORY_TEMPLATES.filter(t => t.smithyLevel && t.smithyLevel <= smithyLevel)
}

// 将模板转换为 Item 实例（带唯一 id）
export function createItemFromTemplate(template: ItemTemplate): Item {
  return {
    id: `item_${template.id}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: template.name,
    type: template.type,
    rarity: template.rarity,
    attack: template.attack,
    defense: template.defense,
    hp: template.hp,
    speed: template.speed,
    mana: template.mana,
    critRate: template.critRate,
    critDamage: template.critDamage,
    lifeSteal: template.lifeSteal,
    special: template.special,
    levelRequired: template.levelRequired
  }
}

// 随机掉落装备（根据怪物强度决定品质）
// powerRatio: 怪物战力 / 玩家英雄战力（>1 为强敌，掉落更好）
export function rollRandomDrop(isBossKill: boolean, powerRatio: number = 1): Item | null {
  // 掉落概率：Boss 100%，普通怪 30%
  if (!isBossKill && Math.random() > 0.3) return null

  // 品质权重：Boss 偏向高品质，普通怪偏向低品质
  let rarityWeights: Record<ItemRarity, number>
  if (isBossKill) {
    rarityWeights = { common: 0, uncommon: 10, rare: 25, epic: 40, legendary: 25 }
  } else {
    // 普通怪：强敌掉落更好
    const bonus = Math.min(1, powerRatio)
    rarityWeights = {
      common: Math.max(10, 45 - bonus * 25),
      uncommon: 20,
      rare: 30 + bonus * 10,
      epic: 10 + bonus * 15,
      legendary: bonus * 10
    }
  }

  // 按品质权重随机选择
  const totalWeight = Object.values(rarityWeights).reduce((s, w) => s + w, 0)
  let r = Math.random() * totalWeight
  let selectedRarity: ItemRarity = 'common'
  for (const [rarity, weight] of Object.entries(rarityWeights)) {
    if (r < weight) {
      selectedRarity = rarity as ItemRarity
      break
    }
    r -= weight
  }

  // 从该品质的模板中随机选一个
  const candidates = ALL_ITEM_TEMPLATES.filter(t => t.rarity === selectedRarity)
  if (candidates.length === 0) {
    // 兜底：选第一个
    return createItemFromTemplate(ALL_ITEM_TEMPLATES[0])
  }
  const template = candidates[Math.floor(Math.random() * candidates.length)]
  // Boss 掉落加前缀
  const item = createItemFromTemplate(template)
  if (isBossKill && item.rarity !== 'legendary') {
    item.name = `传奇·${item.name}`
    // Boss 掉落属性提升 50%
    if (item.attack) item.attack = Math.floor(item.attack * 1.5)
    if (item.defense) item.defense = Math.floor(item.defense * 1.5)
    if (item.hp) item.hp = Math.floor(item.hp * 1.5)
  }
  return item
}

// 计算英雄装备总加成
export function calculateEquipmentBonuses(equipment: {
  weapon: Item | null
  armor: Item | null
  accessory: Item | null
}): {
  attack: number
  defense: number
  hp: number
  speed: number
  mana: number
  critRate: number
  critDamage: number
  lifeSteal: number
} {
  const bonus = { attack: 0, defense: 0, hp: 0, speed: 0, mana: 0, critRate: 0, critDamage: 0, lifeSteal: 0 }
  const allItems = [equipment.weapon, equipment.armor, equipment.accessory].filter(Boolean) as Item[]
  allItems.forEach(item => {
    bonus.attack += item.attack || 0
    bonus.defense += item.defense || 0
    bonus.hp += item.hp || 0
    bonus.speed += item.speed || 0
    bonus.mana += item.mana || 0
    bonus.critRate += item.critRate || 0
    bonus.lifeSteal += item.lifeSteal || 0
    // 暴击伤害默认 1.5，取最大值而非累加
    if (item.critDamage) {
      bonus.critDamage = Math.max(bonus.critDamage, item.critDamage)
    }
  })
  // 默认暴击伤害 1.5x
  if (bonus.critDamage === 0) bonus.critDamage = 1.5
  return bonus
}
