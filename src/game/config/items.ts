// 物品配置数据

import { Item } from '../../types/game'

export const ITEM_CONFIGS: Record<string, Item> = {
  // 武器
  iron_sword: {
    id: 'iron_sword',
    name: '铁剑',
    type: 'weapon',
    attack: 2,
    levelRequired: 1,
    strengthRequired: 5
  },
  steel_sword: {
    id: 'steel_sword',
    name: '钢剑',
    type: 'weapon',
    attack: 5,
    levelRequired: 3,
    strengthRequired: 10
  },
  magic_sword: {
    id: 'magic_sword',
    name: '魔法剑',
    type: 'weapon',
    attack: 10,
    special: '攻击时有几率造成双倍伤害',
    levelRequired: 5,
    strengthRequired: 15
  },
  legendary_sword: {
    id: 'legendary_sword',
    name: '传说之剑',
    type: 'weapon',
    attack: 20,
    special: '攻击附带火焰伤害',
    levelRequired: 10,
    strengthRequired: 25
  },
  
  // 盔甲
  leather_armor: {
    id: 'leather_armor',
    name: '皮甲',
    type: 'armor',
    defense: 2,
    levelRequired: 1,
    strengthRequired: 5
  },
  chain_mail: {
    id: 'chain_mail',
    name: '锁子甲',
    type: 'armor',
    defense: 5,
    levelRequired: 3,
    strengthRequired: 10
  },
  plate_armor: {
    id: 'plate_armor',
    name: '板甲',
    type: 'armor',
    defense: 10,
    levelRequired: 5,
    strengthRequired: 15
  },
  dragon_armor: {
    id: 'dragon_armor',
    name: '龙鳞甲',
    type: 'armor',
    defense: 20,
    special: '免疫火焰伤害',
    levelRequired: 10,
    strengthRequired: 25
  },
  
  // 饰品
  ring_of_power: {
    id: 'ring_of_power',
    name: '力量之戒',
    type: 'accessory',
    attack: 3,
    levelRequired: 2
  },
  amulet_of_protection: {
    id: 'amulet_of_protection',
    name: '防护护符',
    type: 'accessory',
    defense: 3,
    levelRequired: 2
  },
  cloak_of_kings: {
    id: 'cloak_of_kings',
    name: '王者斗篷',
    type: 'accessory',
    attack: 5,
    defense: 5,
    special: '增加领导术效果',
    levelRequired: 8
  }
}
