// 技能配置数据

export interface SkillConfig {
  id: string
  name: string
  description: string
  icon: string
  maxLevel: 3 // 基础、高级、专家
  /** 学习或升级一级所需技能点 */
  skillPointCost: number
  /** 技能类型：被动（默认）/ 主动 */
  type?: 'passive' | 'active'
  /** false 时仅保留给旧存档展示，不允许新学习。 */
  implemented?: boolean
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
  /** 主动伤害公式：基础伤害 + 攻击力倍率；升级可同时提高两部分。 */
  damage?: {
    base: number
    basePerLevel: number
    attackScale: number
    attackScalePerLevel: number
    chainDecay?: number
  }
  effect: (level: number) => string
}

export function getActiveSkillDamageFormula(config: SkillConfig, level: number) {
  const damage = config.damage
  if (!damage) return null
  const normalizedLevel = Math.max(1, Math.min(config.maxLevel, level))
  const levelOffset = normalizedLevel - 1
  return {
    baseDamage: damage.base + damage.basePerLevel * levelOffset,
    attackScale: damage.attackScale + damage.attackScalePerLevel * levelOffset,
    chainDecay: damage.chainDecay ?? 1
  }
}

export function getActiveSkillRawDamage(config: SkillConfig, level: number, attack: number): number {
  const formula = getActiveSkillDamageFormula(config, level)
  if (!formula) return 0
  return Math.max(1, Math.floor(formula.baseDamage + formula.attackScale * Math.max(0, attack)))
}

function describeDamage(config: SkillConfig, level: number): string {
  const formula = getActiveSkillDamageFormula(config, level)
  return formula ? `${formula.baseDamage} + ${formula.attackScale.toFixed(1)}× 攻击力` : '0'
}

export const SKILL_CONFIGS: Record<string, SkillConfig> = {
  // ===== 被动技能 =====
  offense: {
    id: 'offense',
    name: '进攻术',
    description: '增加部队攻击力',
    icon: '⚔️',
    maxLevel: 3,
    skillPointCost: 1,
    type: 'passive',
    effect: (level) => `攻击力 +${level * 10}%`
  },
  defense: {
    id: 'defense',
    name: '防御术',
    description: '增加部队防御力',
    icon: '🛡️',
    maxLevel: 3,
    skillPointCost: 1,
    type: 'passive',
    effect: (level) => `防御力 +${level * 10}%`
  },
  tactics: {
    id: 'tactics',
    name: '战术',
    description: '战斗开始时增加行动力',
    icon: '📋',
    maxLevel: 3,
    skillPointCost: 1,
    type: 'passive',
    implemented: false,
    effect: (level) => `初始行动力 +${level * 2}`
  },
  leadership: {
    id: 'leadership',
    name: '领导术',
    description: '决定英雄可带领的士兵总数，每级容量翻倍',
    icon: '👑',
    maxLevel: 3,
    skillPointCost: 1,
    type: 'passive',
    effect: (level) => `带兵上限 ${180 * Math.pow(2, level)}`
  },
  luck: {
    id: 'luck',
    name: '幸运术',
    description: '提高战争、宝箱与资源包的随机奖励',
    icon: '🍀',
    maxLevel: 3,
    skillPointCost: 1,
    type: 'passive',
    effect: (level) => `随机奖励 +${level * 20}%`
  },
  diplomacy: {
    id: 'diplomacy',
    name: '外交术',
    description: '可以招募中立生物',
    icon: '🤝',
    maxLevel: 3,
    skillPointCost: 1,
    type: 'passive',
    effect: (level) => `招募费用 -${level * 20}%`
  },
  pathfinding: {
    id: 'pathfinding',
    name: '寻路术',
    description: '减少地形移动惩罚',
    icon: '🗺️',
    maxLevel: 3,
    skillPointCost: 1,
    type: 'passive',
    implemented: false,
    effect: (level) => `地形消耗 -${level * 25}%`
  },
  scouting: {
    id: 'scouting',
    name: '侦察术',
    description: '增加视野范围',
    icon: '👁️',
    maxLevel: 3,
    skillPointCost: 1,
    type: 'passive',
    implemented: false,
    effect: (level) => `视野 +${level * 2}`
  },
  logistics: {
    id: 'logistics',
    name: '后勤学',
    description: '增加行动力',
    icon: '🎒',
    maxLevel: 3,
    skillPointCost: 1,
    type: 'passive',
    implemented: false,
    effect: (level) => `行动力 +${level}`
  },
  wisdom: {
    id: 'wisdom',
    name: '智慧',
    description: '增加法力值',
    icon: '📚',
    maxLevel: 3,
    skillPointCost: 1,
    type: 'passive',
    implemented: false,
    effect: (level) => `法力值 +${level * 10}`
  },
  mysticism: {
    id: 'mysticism',
    name: '神秘术',
    description: '加快法力恢复',
    icon: '✨',
    maxLevel: 3,
    skillPointCost: 1,
    type: 'passive',
    implemented: false,
    effect: (level) => `法力恢复 +${level}`
  },
  eagleeye: {
    id: 'eagleeye',
    name: '鹰眼术',
    description: '增加大地图格子的可视与可操作范围',
    icon: '🎯',
    maxLevel: 3,
    skillPointCost: 1,
    type: 'passive',
    effect: (level) => `地图视野与操作范围 +${level * 2} 格`
  },

  // ===== 主动技能（战斗中手动释放，消耗法力 + CD） =====
  fireball: {
    id: 'fireball',
    name: '陨星术',
    description: '以极低消耗重创单个高价值目标',
    icon: '🔥',
    maxLevel: 3,
    skillPointCost: 1,
    type: 'active',
    manaCost: 3,
    cd: 1,
    targetType: 'enemy',
    castRange: 6,
    castType: 'single',
    damage: { base: 200, basePerLevel: 80, attackScale: 3, attackScalePerLevel: 0.75 },
    effect: (level) => `对单体造成 ${describeDamage(SKILL_CONFIGS.fireball, level)} 的陨星伤害`
  },
  frost_nova: {
    id: 'frost_nova',
    name: '寒潮领域',
    description: '打击目标与相邻敌军，适合瓦解密集阵型',
    icon: '❄️',
    maxLevel: 3,
    skillPointCost: 1,
    type: 'active',
    manaCost: 7,
    cd: 3,
    targetType: 'enemy',
    castRange: 6,
    castType: 'aoe',
    damage: { base: 140, basePerLevel: 50, attackScale: 2, attackScalePerLevel: 0.4 },
    effect: (level) => `对目标及相邻敌人各造成 ${describeDamage(SKILL_CONFIGS.frost_nova, level)} 的寒潮伤害`
  },
  heal: {
    id: 'heal',
    name: '治疗术',
    description: '大幅恢复友方单位生命值，挽救残血军团',
    icon: '💚',
    maxLevel: 3,
    skillPointCost: 1,
    type: 'active',
    manaCost: 6,
    cd: 2,
    targetType: 'ally',
    castRange: 6,
    castType: 'heal',
    effect: (level) => `恢复 ${(1.5 + level * 0.5).toFixed(1)}× 最大法力值的生命`
  },
  lightning: {
    id: 'lightning',
    name: '雷神裁决',
    description: '闪电在多个敌人间跳跃，快速清理多支残军',
    icon: '⚡',
    maxLevel: 3,
    skillPointCost: 1,
    type: 'active',
    manaCost: 9,
    cd: 3,
    targetType: 'enemy',
    castRange: 6,
    castType: 'chain',
    damage: { base: 160, basePerLevel: 60, attackScale: 2.2, attackScalePerLevel: 0.4, chainDecay: 0.8 },
    effect: (level) => `连锁 ${3 + level} 个敌人，首击造成 ${describeDamage(SKILL_CONFIGS.lightning, level)}，每跳递减 20%`
  }
}
