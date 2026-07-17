// 技能配置数据

export interface SkillConfig {
  id: string
  name: string
  description: string
  icon: string
  maxLevel: 3 // 基础、高级、专家
  effect: (level: number) => string
}

export const SKILL_CONFIGS: Record<string, SkillConfig> = {
  offense: {
    id: 'offense',
    name: '进攻术',
    description: '增加部队攻击力',
    icon: '⚔️',
    maxLevel: 3,
    effect: (level) => `攻击力 +${level * 10}%`
  },
  defense: {
    id: 'defense',
    name: '防御术',
    description: '增加部队防御力',
    icon: '🛡️',
    maxLevel: 3,
    effect: (level) => `防御力 +${level * 10}%`
  },
  tactics: {
    id: 'tactics',
    name: '战术',
    description: '战斗开始时增加行动力',
    icon: '📋',
    maxLevel: 3,
    effect: (level) => `初始行动力 +${level * 2}`
  },
  leadership: {
    id: 'leadership',
    name: '领导术',
    description: '增加部队士气',
    icon: '👑',
    maxLevel: 3,
    effect: (level) => `士气 +${level}`
  },
  luck: {
    id: 'luck',
    name: '幸运术',
    description: '增加部队幸运',
    icon: '🍀',
    maxLevel: 3,
    effect: (level) => `幸运 +${level}`
  },
  diplomacy: {
    id: 'diplomacy',
    name: '外交术',
    description: '可以招募中立生物',
    icon: '🤝',
    maxLevel: 3,
    effect: (level) => `招募费用 -${level * 20}%`
  },
  pathfinding: {
    id: 'pathfinding',
    name: '寻路术',
    description: '减少地形移动惩罚',
    icon: '🗺️',
    maxLevel: 3,
    effect: (level) => `地形消耗 -${level * 25}%`
  },
  scouting: {
    id: 'scouting',
    name: '侦察术',
    description: '增加视野范围',
    icon: '👁️',
    maxLevel: 3,
    effect: (level) => `视野 +${level * 2}`
  },
  logistics: {
    id: 'logistics',
    name: '后勤学',
    description: '增加行动力',
    icon: '🎒',
    maxLevel: 3,
    effect: (level) => `行动力 +${level}`
  },
  wisdom: {
    id: 'wisdom',
    name: '智慧',
    description: '增加法力值',
    icon: '📚',
    maxLevel: 3,
    effect: (level) => `法力值 +${level * 10}`
  },
  mysticism: {
    id: 'mysticism',
    name: '神秘术',
    description: '加快法力恢复',
    icon: '✨',
    maxLevel: 3,
    effect: (level) => `法力恢复 +${level}`
  },
  eagleeye: {
    id: 'eagleeye',
    name: '鹰眼术',
    description: '增加远程攻击伤害',
    icon: '🎯',
    maxLevel: 3,
    effect: (level) => `远程伤害 +${level * 10}%`
  }
}
