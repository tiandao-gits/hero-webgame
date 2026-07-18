// 技能配置数据

export interface SkillConfig {
  id: string
  name: string
  description: string
  icon: string
  maxLevel: 3 // 基础、高级、专家
  /** 技能类型：被动（默认）/ 主动 */
  type?: 'passive' | 'active'
  /** 主动技能：法力消耗（学习等级越高消耗不变） */
  manaCost?: number
  /** 主动技能：冷却回合数（按战斗回合数计） */
  cd?: number
  /** 主动技能：施法目标类型 */
  targetType?: 'enemy' | 'ally' | 'self'
  /** 主动技能：施法范围（曼哈顿距离） */
  castRange?: number
  /** 主动技能：效果类型（决定伤害/治疗/链式逻辑） */
  castType?: 'single' | 'aoe' | 'chain' | 'heal'
  effect: (level: number) => string
}

export const SKILL_CONFIGS: Record<string, SkillConfig> = {
  // ===== 被动技能 =====
  offense: {
    id: 'offense',
    name: '进攻术',
    description: '增加部队攻击力',
    icon: '⚔️',
    maxLevel: 3,
    type: 'passive',
    effect: (level) => `攻击力 +${level * 10}%`
  },
  defense: {
    id: 'defense',
    name: '防御术',
    description: '增加部队防御力',
    icon: '🛡️',
    maxLevel: 3,
    type: 'passive',
    effect: (level) => `防御力 +${level * 10}%`
  },
  tactics: {
    id: 'tactics',
    name: '战术',
    description: '战斗开始时增加行动力',
    icon: '📋',
    maxLevel: 3,
    type: 'passive',
    effect: (level) => `初始行动力 +${level * 2}`
  },
  leadership: {
    id: 'leadership',
    name: '领导术',
    description: '增加部队士气',
    icon: '👑',
    maxLevel: 3,
    type: 'passive',
    effect: (level) => `士气 +${level}`
  },
  luck: {
    id: 'luck',
    name: '幸运术',
    description: '增加部队幸运',
    icon: '🍀',
    maxLevel: 3,
    type: 'passive',
    effect: (level) => `幸运 +${level}`
  },
  diplomacy: {
    id: 'diplomacy',
    name: '外交术',
    description: '可以招募中立生物',
    icon: '🤝',
    maxLevel: 3,
    type: 'passive',
    effect: (level) => `招募费用 -${level * 20}%`
  },
  pathfinding: {
    id: 'pathfinding',
    name: '寻路术',
    description: '减少地形移动惩罚',
    icon: '🗺️',
    maxLevel: 3,
    type: 'passive',
    effect: (level) => `地形消耗 -${level * 25}%`
  },
  scouting: {
    id: 'scouting',
    name: '侦察术',
    description: '增加视野范围',
    icon: '👁️',
    maxLevel: 3,
    type: 'passive',
    effect: (level) => `视野 +${level * 2}`
  },
  logistics: {
    id: 'logistics',
    name: '后勤学',
    description: '增加行动力',
    icon: '🎒',
    maxLevel: 3,
    type: 'passive',
    effect: (level) => `行动力 +${level}`
  },
  wisdom: {
    id: 'wisdom',
    name: '智慧',
    description: '增加法力值',
    icon: '📚',
    maxLevel: 3,
    type: 'passive',
    effect: (level) => `法力值 +${level * 10}`
  },
  mysticism: {
    id: 'mysticism',
    name: '神秘术',
    description: '加快法力恢复',
    icon: '✨',
    maxLevel: 3,
    type: 'passive',
    effect: (level) => `法力恢复 +${level}`
  },
  eagleeye: {
    id: 'eagleeye',
    name: '鹰眼术',
    description: '增加远程攻击伤害',
    icon: '🎯',
    maxLevel: 3,
    type: 'passive',
    effect: (level) => `远程伤害 +${level * 10}%`
  },

  // ===== 主动技能（战斗中手动释放，消耗法力 + CD） =====
  fireball: {
    id: 'fireball',
    name: '火球术',
    description: '对单体敌方单位造成火焰伤害',
    icon: '🔥',
    maxLevel: 3,
    type: 'active',
    manaCost: 4,
    cd: 2,
    targetType: 'enemy',
    castRange: 5,
    castType: 'single',
    effect: (level) => `对单体造成 ${Math.floor(1.5 + level * 0.3)}× 攻击力的火焰伤害`
  },
  frost_nova: {
    id: 'frost_nova',
    name: '冰霜新星',
    description: '对目标及相邻敌人造成冰霜伤害',
    icon: '❄️',
    maxLevel: 3,
    type: 'active',
    manaCost: 8,
    cd: 3,
    targetType: 'enemy',
    castRange: 4,
    castType: 'aoe',
    effect: (level) => `对目标及相邻敌人造成 ${Math.floor(1.2 + level * 0.2)}× 攻击力的冰霜伤害`
  },
  heal: {
    id: 'heal',
    name: '治疗术',
    description: '恢复友方单位生命值',
    icon: '💚',
    maxLevel: 3,
    type: 'active',
    manaCost: 6,
    cd: 2,
    targetType: 'ally',
    castRange: 3,
    castType: 'heal',
    effect: (level) => `恢复 ${(1 + level * 0.3).toFixed(1)}× 最大法力值的生命`
  },
  lightning: {
    id: 'lightning',
    name: '闪电链',
    description: '闪电在多个敌人间跳跃，伤害递减',
    icon: '⚡',
    maxLevel: 3,
    type: 'active',
    manaCost: 10,
    cd: 3,
    targetType: 'enemy',
    castRange: 5,
    castType: 'chain',
    effect: (level) => `连锁 ${2 + level} 个敌人，每跳造成 1.3× 攻击力伤害（递减 30%）`
  }
}
