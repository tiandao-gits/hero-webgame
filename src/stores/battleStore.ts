import { create } from 'zustand'
import { BattleUnit, Position, HeroSkill, BattleType, BattleRegion, SiegeStructure, BattleObstacle, Castle } from '../types/game'
import { UNIT_CONFIGS, getAttackRange, isMageUnit } from '../game/config/units'
import { AudioManager } from '../game/audio/AudioManager'
import { BATTLE_GRID_HEIGHT as GRID_HEIGHT, BATTLE_GRID_WIDTH as GRID_WIDTH, getMoveRange, isRanged, manhattan } from '../game/ai/battle/rules'
import {
  computeAttackableTargets,
  countFrontlineAllies,
  getFrontlineForwardness,
  getPosForwardness,
  getRearRangedForwardness,
  hasMeleeEngaging,
  isInDanger,
  isMeleeUnit,
  isProtectedByMelee,
  selectAssignedPursuitTarget,
  selectAttackTarget,
  selectTarget
} from '../game/ai/battle/targeting'
import { countThreatsAtPosition, evaluatePositionSafety, isLowHp } from '../game/ai/battle/threat'
import { evaluateLowHpAction } from '../game/ai/battle/lowHpStrategy'
import {
  buildTacticalContext,
  evaluateRolePosition,
  isPositionReserved,
  reserveTargetDamage,
  reserveUnitPosition,
  type TacticalContext
} from '../game/ai/battle/tacticalContext'
import { chooseBestHeroSkill, chooseMageSkillTarget } from '../game/ai/battle/skillEvaluation'
import { bossSummonMinions, checkBossEnrage, summonRiftMinions } from './battle/bossRules'
import { computeMovableBFS, createSiegeStructures, checkSiegeWinCondition, generateFieldObstacles } from './battle/battlefieldRules'
import { makeBattleLog as makeLog } from './battle/battleLog'
import { checkPlayerStalemate, checkStalemate } from './battle/turnRules'
import { createBattleUnit, getRemainingStackCount } from './battle/unitFactory'
import { createSkillActions } from './battle/skillActions'
import { calculateSiegeStructureDamage } from './battle/siegeDamageRules'
import { ui } from './uiStore'

// 英雄战斗单位配置
interface HeroBattleData {
  id: string
  name: string
  level: number
  hp: number
  maxHp: number
  attack: number
  defense: number
  speed: number
  mana: number
  maxMana: number
  critRate?: number
  critDamage?: number
  lifeSteal?: number
  skills?: HeroSkill[]
  troopAttackBonuses?: Record<string, number>
}

// ===== 战斗初始化配置（统一 initBattle 入参） =====
interface BattleInitConfig {
  playerArmy: { unitType: string; count: number; currentHp?: number }[]
  enemyArmy: { unitType: string; count: number; currentHp?: number }[]
  playerHero?: HeroBattleData | null
  enemyHero?: HeroBattleData | null
  bossUnitTypes?: string[]
  /** 剧情战前选择对 Boss 总生命的倍率。 */
  bossHpMultiplier?: number
  /** 剧情战前祈祷使 Boss 第一回合无法行动。 */
  skipBossFirstTurn?: boolean
  // 战斗类型：默认 'field'
  battleType?: BattleType
  // 野战区域配色（field 时必填，默认 'grass'）
  region?: BattleRegion
  // 攻城战防守方（siege 时必填，默认 'enemy'）
  defenderSide?: 'player' | 'enemy'
  // 攻城战目标城堡（siege 时必填，用于派生城墙/城门 HP 和防御）
  castle?: Castle
}

export interface BattleState {
  units: BattleUnit[]
  selectedUnit: string | null
  turnOrder: string[]
  currentTurnIndex: number
  battlePhase: 'deploy' | 'combat' | 'result'
  result: 'victory' | 'defeat' | 'draw' | 'retreat' | null
  currentTurn: number
  maxTurns: number
  // 最近的战斗日志（伤害/死亡提示）
  logs: { id: string; message: string; side: 'player' | 'enemy' | 'system' }[]
  // 当前回合的可移动格子（绿色高亮）
  movableTiles: Position[]
  // 当前回合的攻击范围格子（红色高亮 - 含空格，仅展示范围）
  attackRangeTiles: Position[]
  // 当前回合可攻击的敌方单位 id 列表（红色边框）
  attackableTargetIds: string[]
  // 敌方 AI 是否正在思考
  aiThinking: boolean
  // 行动模式：'auto' 自动（绿+红同时显示） / 'move' 仅移动 / 'attack' 仅攻击
  actionMode: 'auto' | 'move' | 'attack'
  // 自动战斗开关：开启后玩家单位也由 AI 自动行动
  autoBattle: boolean
  // 1v1残血追击僵局连续回合数（达到5时AI自动撤退）
  stalemateRounds: number
  // ===== 双地图系统字段 =====
  // 战斗类型：野战 / 攻城战
  battleType: BattleType
  // 野战区域配色
  region: BattleRegion
  // 野战障碍物（真实阻挡移动）
  obstacles: BattleObstacle[]
  // 攻城战结构体（城墙/城门）
  siegeStructures: SiegeStructure[]
  // 攻城战防守方阵营（决定城门通行权）
  defenderSide: 'player' | 'enemy'
  // 当前可攻击的攻城结构体 id 列表（玩家方可点击攻击）
  attackableStructureIds: string[]
  /** 主动技能目标选择态：玩家点击主动技能后置位，选择目标后清除 */
  pendingActiveSkill: {
    skillId: string
    casterId: string
    validTargetIds: string[]
  } | null
  /** 玩家追逐僵局连续回合数（仅剩玩家英雄且被敌人追逐却无法触及，5 回合强制撤退） */
  playerStalemateRounds: number
  /** 是否显示战斗背包面板（玩家回合可打开使用药水） */
  showBattleBackpack: boolean
  /** 每个阵营每回合共享的军团黑板：集火、保护目标、伤害与站位预约。 */
  tacticalContexts: Record<'player' | 'enemy', TacticalContext | null>

  // Actions
  initBattle: (config: BattleInitConfig) => void
  selectUnit: (unitId: string | null) => void
  setActionMode: (mode: 'auto' | 'move' | 'attack') => void
  moveUnit: (unitId: string, position: Position) => void
  attackUnit: (attackerId: string, targetId: string) => void
  // 攻城战：攻击城墙/城门结构体
  attackSiegeStructure: (attackerId: string, structureId: string) => void
  // 法师类单位施放技能（AoE 伤害）
  castSkill: (casterId: string, targetId: string) => void
  /** 英雄施放主动技能（按 skillId 查表，含 4 种 castType 分支） */
  castActiveSkill: (heroUnitId: string, skillId: string, targetId: string) => void
  /** 玩家开始主动技能目标选择：计算合法目标并置 pendingActiveSkill */
  beginActiveSkillTargeting: (heroUnitId: string, skillId: string) => void
  /** 取消主动技能目标选择 */
  cancelActiveSkillTargeting: () => void
  /** 战斗中使用药水：对 BattleUnit 应用效果 + 从 gameStore 英雄身上消耗药水 */
  usePotionInBattle: (heroUnitId: string, potionId: string) => void
  /** 切换战斗背包面板显示 */
  setShowBattleBackpack: (show: boolean) => void
  /** 尝试撤退：根据敌人距离计算失败率，失败则结束玩家回合，成功则结束战斗 */
  attemptRetreat: () => void
  // 等待：把当前单位推到本轮最后行动
  waitUnit: () => void
  // 防御：本回合不再行动
  defendUnit: () => void
  endUnitTurn: () => void
  // 结束玩家回合：所有玩家单位跳过行动，直接轮到敌方
  endPlayerTurn: () => void
  nextTurn: () => void
  endBattle: (result: 'victory' | 'defeat' | 'draw' | 'retreat') => void
  // 计算当前单位的可移动范围、攻击范围和可攻击目标
  computeRangeForCurrent: () => void
  // 敌方 AI 自动行动（移动 + 攻击 + 技能）
  maybeRunEnemyAI: () => void
  // 切换自动/手动战斗
  toggleAutoBattle: () => void
}

export const useBattleStore = create<BattleState>((set, get) => ({
  units: [],
  selectedUnit: null,
  turnOrder: [],
  currentTurnIndex: 0,
  battlePhase: 'deploy',
  result: null,
  currentTurn: 1,
  maxTurns: 50,
  logs: [],
  movableTiles: [],
  attackRangeTiles: [],
  attackableTargetIds: [],
aiThinking: false,
  actionMode: 'auto',
  autoBattle: false,
  stalemateRounds: 0,
  // 双地图系统字段初始值
  battleType: 'field',
  region: 'grass',
  obstacles: [],
  siegeStructures: [],
  defenderSide: 'enemy',
  attackableStructureIds: [],
  pendingActiveSkill: null,
  playerStalemateRounds: 0,
  showBattleBackpack: false,
  tacticalContexts: { player: null, enemy: null },

  initBattle: (config) => {
    const { playerArmy, enemyArmy, playerHero = null, enemyHero = null, bossUnitTypes } = config
    const battleType: BattleType = config.battleType || 'field'
    const region: BattleRegion = config.region || 'grass'
    const defenderSide: 'player' | 'enemy' = config.defenderSide || 'enemy'
    // 校验：任一方军队为空且无英雄直接判负（避免 turnOrder 为空导致 nextTurn 除零）
    const playerHasUnits = playerArmy && playerArmy.length > 0
    const enemyHasUnits = enemyArmy && enemyArmy.length > 0
    if (!playerHasUnits && !playerHero) {
      set({ battlePhase: 'result', result: 'defeat', units: [], turnOrder: [] })
      return
    }
    if (!enemyHasUnits && !enemyHero) {
      set({ battlePhase: 'result', result: 'victory', units: [], turnOrder: [] })
      return
    }

    const playerUnits: BattleUnit[] = []
    const enemyUnits: BattleUnit[] = []

    // 创建玩家英雄单位（左侧后排，x=0, y=0）
    if (playerHero) {
      playerUnits.push({
        id: `player_hero_${playerHero.id}`,
        unitType: 'hero',
        count: 1,
        currentHp: playerHero.hp,
        maxHp: playerHero.maxHp,
        attack: playerHero.attack + playerHero.level * 2,
        defense: playerHero.defense + playerHero.level,
        speed: playerHero.speed, // 英雄速度由装备加成决定
        position: { x: 0, y: 0 },
        side: 'player',
        hasMoved: false,
        hasAttacked: false,
        isHero: true,
        heroId: playerHero.id,
        mana: playerHero.mana,
        maxMana: playerHero.maxMana,
        critRate: playerHero.critRate || 0,
        critDamage: playerHero.critDamage || 1.5,
        lifeSteal: playerHero.lifeSteal || 0,
        skillCooldowns: {},
        heroSkills: playerHero.skills || []
      })
    }

    // 创建玩家普通单位（左侧，x=0；y 按 slot 数量均匀分布到 9 行，避开英雄位置 y=0）
    const playerStartY = playerHero ? 1 : 0
    playerArmy.forEach((slot, index) => {
      const totalSlots = playerArmy.length
      const y = totalSlots === 1
        ? Math.floor(GRID_HEIGHT / 2)
        : Math.floor(playerStartY + (index * (GRID_HEIGHT - 1 - playerStartY)) / (totalSlots - 1))
      const unit = createBattleUnit(slot.unitType, slot.count, { x: 0, y }, 'player', playerHero?.level, playerHero?.skills, playerHero?.troopAttackBonuses, slot.currentHp)
      playerUnits.push(unit)
    })

    // 创建敌方英雄单位（右侧后排；攻城战时防守方在城墙内 x=GRID_WIDTH-3）
    const enemyHeroX = battleType === 'siege' ? GRID_WIDTH - 3 : GRID_WIDTH - 1
    if (enemyHero) {
      enemyUnits.push({
        id: `enemy_hero_${enemyHero.id}`,
        unitType: 'hero',
        count: 1,
        currentHp: enemyHero.hp,
        maxHp: enemyHero.maxHp,
        attack: enemyHero.attack + enemyHero.level * 2,
        defense: enemyHero.defense + enemyHero.level,
        speed: enemyHero.speed || 8,
        position: { x: enemyHeroX, y: 0 },
        side: 'enemy',
        hasMoved: false,
        hasAttacked: false,
        isHero: true,
        heroId: enemyHero.id,
        mana: enemyHero.mana,
        maxMana: enemyHero.maxMana,
        critRate: enemyHero.critRate || 0,
        critDamage: enemyHero.critDamage || 1.5,
        lifeSteal: enemyHero.lifeSteal || 0,
        skillCooldowns: {},
        heroSkills: enemyHero.skills || []
      })
    }

    // 创建敌方普通单位（右侧；攻城战时在城墙内 x=GRID_WIDTH-3，野战 x=GRID_WIDTH-1）
    const enemyStartY = enemyHero ? 1 : 0
    enemyArmy.forEach((slot, index) => {
      const totalSlots = enemyArmy.length
      const y = totalSlots === 1
        ? Math.floor(GRID_HEIGHT / 2)
        : Math.floor(enemyStartY + (index * (GRID_HEIGHT - 1 - enemyStartY)) / (totalSlots - 1))
      const unit = createBattleUnit(slot.unitType, slot.count, { x: enemyHeroX, y }, 'enemy', undefined, undefined, undefined, slot.currentHp)
      // 标记 Boss 单位
      if (bossUnitTypes && bossUnitTypes.includes(slot.unitType)) {
        unit.isBoss = true
        const hpRatio = unit.maxHp > 0 ? unit.currentHp / unit.maxHp : 1
        const hpMultiplier = Math.max(0.5, Math.min(1, config.bossHpMultiplier || 1))
        unit.maxHp = Math.max(1, Math.floor(unit.maxHp * hpMultiplier))
        unit.currentHp = Math.max(1, Math.min(unit.maxHp, Math.floor(unit.maxHp * hpRatio)))
        if (config.skipBossFirstTurn) unit.skipTurnUntil = 1
      }
      enemyUnits.push(unit)
    })

    const allUnits = [...playerUnits, ...enemyUnits]

    // 按速度排序行动顺序（速度快先行动）
    const turnOrder = [...allUnits].sort((a, b) => b.speed - a.speed).map(u => u.id)

    // ===== 生成战场装饰/结构体 =====
    const obstacles = battleType === 'field'
      ? generateFieldObstacles(region, allUnits.map(unit => unit.position))
      : []
    const siegeStructures = battleType === 'siege' && config.castle
      ? createSiegeStructures(config.castle, defenderSide)
      : []

    set({
      units: allUnits,
      turnOrder,
      currentTurnIndex: 0,
      battlePhase: 'combat',
      selectedUnit: turnOrder[0],
      currentTurn: 1,
      result: null,
      logs: [makeLog(battleType === 'siege' ? '攻城战开始！攻破城门并全灭守军即可获胜！' : '战斗开始！', 'system')],
      aiThinking: false,
      actionMode: 'auto',
      autoBattle: false,
      stalemateRounds: 0,
      movableTiles: [],
      attackRangeTiles: [],
      attackableTargetIds: [],
      // 双地图系统字段
      battleType,
      region,
      obstacles,
      siegeStructures,
      defenderSide,
      attackableStructureIds: [],
      pendingActiveSkill: null,
      playerStalemateRounds: 0,
      showBattleBackpack: false,
      tacticalContexts: { player: null, enemy: null }
    })

    // 计算首个单位的行动范围
    setTimeout(() => get().computeRangeForCurrent(), 0)
    // 如果首个单位是敌方，触发 AI
    setTimeout(() => get().maybeRunEnemyAI(), 100)
  },

  selectUnit: (unitId) => {
    set({ selectedUnit: unitId, actionMode: 'auto' })
  },

  setActionMode: (mode) => {
    set({ actionMode: mode })
  },

  moveUnit: (unitId, position) => {
    const state = get()
    // 回合归属校验：仅当前行动单位可移动。
    // 否则玩家可选中其他友军“借”当前单位的 movableTiles 行动，一回合多动；
    // 顺带拦截回合已推进后才触发的过期 AI 定时器行动。
    if (state.turnOrder[state.currentTurnIndex] !== unitId) return
    const unit = state.units.find(u => u.id === unitId)
    // 已经移动过，或者已经攻击过（一旦攻击就不能再移动）则不能移动
    if (!unit || unit.hasMoved || unit.hasAttacked) return
    // 不能移动到有单位的格子
    if (state.units.some(u => u.id !== unitId && u.position.x === position.x && u.position.y === position.y)) return
    // 只能移动到 BFS 已确认可达的格子，禁止跨越障碍或城墙“瞬移”。
    if (!state.movableTiles.some(tile => tile.x === position.x && tile.y === position.y)) return

    const newUnits = state.units.map(u =>
      u.id === unitId ? { ...u, position, hasMoved: true } : u
    )
    set({ units: newUnits })
    // 移动后重新计算攻击范围（仍可攻击）
    get().computeRangeForCurrent()
  },

  attackUnit: (attackerId, targetId) => {
    const state = get()
    if (state.battlePhase !== 'combat') return  // 战斗已结束，拒绝操作
    // 回合归属校验：仅当前行动单位可攻击（同 moveUnit）
    if (state.turnOrder[state.currentTurnIndex] !== attackerId) return
    const attacker = state.units.find(u => u.id === attackerId)
    const target = state.units.find(u => u.id === targetId)

    if (!attacker || !target || attacker.hasAttacked) return
    if (attacker.side === target.side) return

    // 校验攻击距离（英雄单位攻击范围固定 2 格）
    const range = attacker.isHero ? 2 : getAttackRange(attacker.unitType)
    const dist = manhattan(attacker.position, target.position)
    if (dist > range) return

    // 计算伤害（参考 HoMM3 简化公式）
    const baseDamage = Math.max(1, attacker.attack * attacker.count)
    const damageReduction = target.defense / (target.defense + 20)
    let damage = Math.floor(baseDamage * (1 - damageReduction))

    // 暴击判定（英雄装备武器可提供暴击率）
    const critRate = attacker.critRate || 0
    const critDamage = attacker.critDamage || 1.5
    const isCrit = critRate > 0 && Math.random() * 100 < critRate
    if (isCrit) {
      damage = Math.floor(damage * critDamage)
    }

    const newTargetHp = target.currentHp - damage
    const effectiveDamage = Math.min(damage, target.currentHp)
    const lifeStealHealing = attacker.isHero
      ? Math.min(attacker.maxHp - attacker.currentHp, Math.floor(effectiveDamage * (attacker.lifeSteal || 0) / 100))
      : 0
    const targetDead = newTargetHp <= 0
    const newCount = getRemainingStackCount(target, newTargetHp)
    const soldiersLost = Math.max(0, target.count - newCount)

    const attackerName = attacker.isHero ? '英雄' : (UNIT_CONFIGS[attacker.unitType]?.name || attacker.unitType)
    const targetName = target.isHero ? '敌方英雄' : (UNIT_CONFIGS[target.unitType]?.name || target.unitType)
    const newLogs = [...state.logs]
    newLogs.push(makeLog(
      `${attackerName}（${attacker.count}）攻击 ${targetName}，造成 ${damage} 伤害${soldiersLost > 0 && !target.isHero ? `，消灭 ${soldiersLost} 名士兵` : ''}${isCrit ? '（暴击！）' : ''}${targetDead ? '并全灭该部队！' : ''}`,
      attacker.side
    ))
    if (lifeStealHealing > 0) {
      newLogs.push(makeLog(`皇家宝剑汲取生命，英雄恢复 ${lifeStealHealing} 点生命。`, attacker.side))
    }

    // ===== Boss AOE 吐息：Boss 攻击时对目标相邻的敌方单位造成 50% 溅射伤害 =====
    const splashDamageTargets: { unit: BattleUnit; dmg: number }[] = []
    if (attacker.isBoss) {
      const splashTargets = state.units.filter(u =>
        u.side !== attacker.side &&
        u.id !== targetId &&
        u.currentHp > 0 &&
        manhattan(u.position, target.position) <= 1
      )
      for (const st of splashTargets) {
        const splashDmg = Math.floor(damage * 0.5)
        if (splashDmg > 0) splashDamageTargets.push({ unit: st, dmg: splashDmg })
      }
      if (splashDamageTargets.length > 0) {
        newLogs.push(makeLog(
          `🐉 ${attackerName} 的吐息波及 ${splashDamageTargets.length} 个单位！`,
          attacker.side
        ))
      }
    }

    // 攻击后：hasAttacked=true，并且一旦攻击就不能再移动 → hasMoved=true
    let newUnits = state.units.map(u => {
      if (u.id === targetId) {
        return { ...u, currentHp: Math.max(0, newTargetHp), count: newCount }
      }
      // Boss AOE 吐息伤害
      const splashHit = splashDamageTargets.find(s => s.unit.id === u.id)
      if (splashHit) {
        const splashHp = Math.max(0, u.currentHp - splashHit.dmg)
        const splashCount = getRemainingStackCount(u, splashHp)
        return { ...u, currentHp: splashHp, count: splashCount }
      }
      if (u.id === attackerId) {
        return { ...u, currentHp: u.currentHp + lifeStealHealing, hasAttacked: true, hasMoved: true }
      }
      return u
    })

    // ===== Boss 狂暴检查：Boss 受到伤害后 HP < 50% 时触发狂暴 =====
    newUnits = checkBossEnrage(newUnits, newLogs)

    // 移除死亡单位
    newUnits = newUnits.filter(u => u.count > 0)

    AudioManager.play(isCrit ? 'attackCritical' : 'attack')

    set({ units: newUnits, logs: newLogs.slice(-30) })

    // 检查战斗结束（英雄阵亡 → 失败/胜利）
    const playerHeroDead = !newUnits.some(u => u.side === 'player' && u.isHero) && state.units.some(u => u.side === 'player' && u.isHero)
    const enemyHeroDead = !newUnits.some(u => u.side === 'enemy' && u.isHero) && state.units.some(u => u.side === 'enemy' && u.isHero)
    const playerUnits = newUnits.filter(u => u.side === 'player')
    const enemyUnits = newUnits.filter(u => u.side === 'enemy')

    // ===== 攻城战特殊胜负判定（需同时满足：守军全灭 + 城门攻破） =====
    if (state.battleType === 'siege') {
      const siegeResult = checkSiegeWinCondition(newUnits, state.siegeStructures, state.defenderSide)
      if (siegeResult === 'attacker_win') { get().endBattle('victory'); return }
      if (siegeResult === 'defender_win') { get().endBattle('defeat'); return }
      // 攻城战：守军全灭但城门未破 → 继续战斗（攻击方继续打城门）
      // 攻城战不因英雄阵亡直接判负，只看攻城胜负条件
    } else {
      // 野战：先检查敌方是否全灭（优先判定胜利，避免英雄同回合阵亡被误判为失败）
      if (enemyUnits.length === 0 || enemyHeroDead) {
        get().endBattle('victory')
        return
      }
      if (playerUnits.length === 0) {
        get().endBattle('defeat')
        return
      }
      if (playerHeroDead) {
        newLogs.push(makeLog('英雄阵亡，战斗失败。幸存部队将在结算后撤回城堡。', 'system'))
        set({ logs: newLogs.slice(-30) })
        get().endBattle('defeat')
        return
      }
    }

    // 攻击后单位本回合不能再行动（已攻击 + 已移动），自动结束本回合。
    // 中危 #2：保留当前回合归属快照，定时器触发前校验回合仍是攻击者本人。
    // 否则玩家在 400ms 内点击"结束回合"会推进 currentTurnIndex，
    // 等 400ms 定时器触发 endUnitTurn 时会再次推进，跳过下一单位行动。
    const attackerSnapshot = attackerId
    setTimeout(() => {
      const s = get()
      if (s.battlePhase !== 'combat') return
      if (s.turnOrder[s.currentTurnIndex] !== attackerSnapshot) return
      get().endUnitTurn()
    }, 400)
  },

  // ===== 攻城战：攻击城墙/城门结构体 =====
  attackSiegeStructure: (attackerId, structureId) => {
    const state = get()
    if (state.battlePhase !== 'combat') return
    if (state.battleType !== 'siege') return
    // 回合归属校验：仅当前行动单位可攻击结构体（同 moveUnit）
    if (state.turnOrder[state.currentTurnIndex] !== attackerId) return
    const attacker = state.units.find(u => u.id === attackerId)
    const structure = state.siegeStructures.find(s => s.id === structureId)
    if (!attacker || !structure || attacker.hasAttacked) return
    // 仅攻击方可攻击结构体（attacker.side !== defenderSide）
    if (attacker.side === state.defenderSide) return
    // 校验距离
    const range = attacker.isHero ? 2 : getAttackRange(attacker.unitType)
    const dist = manhattan(attacker.position, structure.position)
    if (dist > range) return

    const { damage, grazed, isSiegeWeapon } = calculateSiegeStructureDamage(attacker, structure)

    const newHp = Math.max(0, structure.hp - damage)
    const newlyDestroyed = !structure.destroyed && newHp <= structure.maxHp * 0.1
    const updatedStructures = state.siegeStructures.map(s =>
      s.id === structureId
        ? { ...s, hp: newHp, destroyed: s.destroyed || newHp <= s.maxHp * 0.1 }
        : s
    )

    const attackerName = attacker.isHero ? '英雄' : (UNIT_CONFIGS[attacker.unitType]?.name || attacker.unitType)
    const structName = structure.type === 'gate' ? '城门' : '城墙'
    const newLogs = [...state.logs]
    newLogs.push(makeLog(
      `${attackerName} 攻击 ${structName}，${grazed ? '勉强擦边，仅造成' : '造成'} ${damage} 伤害${isSiegeWeapon ? '（攻城武器，无结构减伤）' : '（城防减伤 90%）'}${newlyDestroyed ? '并将其攻破！' : ''}`,
      attacker.side
    ))

    // 标记攻击者已行动
    const newUnits = state.units.map(u =>
      u.id === attackerId ? { ...u, hasAttacked: true, hasMoved: true } : u
    )

    AudioManager.play(grazed ? 'battleMiss' : 'attack')
    set({ units: newUnits, siegeStructures: updatedStructures, logs: newLogs.slice(-30) })

    // 检查攻城胜负
    const siegeResult = checkSiegeWinCondition(newUnits, updatedStructures, state.defenderSide)
    if (siegeResult === 'attacker_win') { get().endBattle('victory'); return }
    if (siegeResult === 'defender_win') { get().endBattle('defeat'); return }

    // 重新计算行动范围（结构体状态变化影响可通行性）。
    // 中危 #2：与 attackUnit 同理，定时器触发前校验回合仍是攻击者本人，
    // 避免与"结束回合"按钮竞争推进 currentTurnIndex。
    const attackerSnapshot = attackerId
    setTimeout(() => {
      const s = get()
      if (s.battlePhase !== 'combat') return
      if (s.turnOrder[s.currentTurnIndex] !== attackerSnapshot) return
      get().computeRangeForCurrent()
      get().endUnitTurn()
    }, 400)
  },

  // 法师类单位施放技能：对目标及其相邻敌方单位造成 AoE 伤害
castSkill: (casterId, targetId) => {
const state = get()
if (state.battlePhase !== 'combat') return  // 战斗已结束，拒绝操作
    // 回合归属校验：仅当前行动单位可施法（同 moveUnit）
    if (state.turnOrder[state.currentTurnIndex] !== casterId) return
const caster = state.units.find(u => u.id === casterId)
    const target = state.units.find(u => u.id === targetId)
    if (!caster || !target || caster.hasAttacked) return
    if (!isMageUnit(caster.unitType)) return
    if (caster.side === target.side) return

    // 校验距离（法师攻击范围 6 格内可施法）
    const range = getAttackRange(caster.unitType)
    const dist = manhattan(caster.position, target.position)
    if (dist > range) return

    const casterConfig = UNIT_CONFIGS[caster.unitType]
    // 技能伤害：基础伤害的 70%，命中目标 + 相邻所有敌方单位
    const baseDamage = Math.max(1, caster.attack * caster.count)
    const skillDamage = Math.floor(baseDamage * 0.7)

    // 找到目标及其相邻的敌方单位
    const splashTargets = state.units.filter(u =>
      u.side !== caster.side && manhattan(u.position, target.position) <= 1
    )

    const newLogs = [...state.logs]
    newLogs.push(makeLog(
      `${casterConfig?.name || caster.unitType} 施放了【闪电链】！`,
      caster.side
    ))

    let killedCount = 0
    let totalDamage = 0
    let newUnits = state.units.map(u => {
      if (u.id === casterId) {
        return { ...u, hasAttacked: true, hasMoved: true }
      }
      if (splashTargets.some(t => t.id === u.id)) {
        const reduction = u.defense / (u.defense + 20)
        const dmg = Math.floor(skillDamage * (1 - reduction))
        const newHp = u.currentHp - dmg
        totalDamage += dmg
        const dead = newHp <= 0
        if (dead) killedCount++
        const cnt = getRemainingStackCount(u, newHp)
        return { ...u, currentHp: Math.max(0, newHp), count: cnt }
      }
      return u
    })

    newLogs.push(makeLog(
      `闪电链造成共 ${totalDamage} 伤害${killedCount > 0 ? `，消灭 ${killedCount} 个敌方单位` : ''}`,
      caster.side
    ))

    newUnits = newUnits.filter(u => u.count > 0)

    // ===== Boss 狂暴检查（法师技能伤害也可能触发） =====
    newUnits = checkBossEnrage(newUnits, newLogs)

    AudioManager.play('attack')

    set({ units: newUnits, logs: newLogs.slice(-30) })

    // 检查英雄阵亡
    const playerHeroDead = !newUnits.some(u => u.side === 'player' && u.isHero) && state.units.some(u => u.side === 'player' && u.isHero)
    const enemyHeroDead = !newUnits.some(u => u.side === 'enemy' && u.isHero) && state.units.some(u => u.side === 'enemy' && u.isHero)
    const playerUnits = newUnits.filter(u => u.side === 'player')
    const enemyUnits = newUnits.filter(u => u.side === 'enemy')
    // ===== 攻城战特殊胜负判定 =====
    if (state.battleType === 'siege') {
      const siegeResult = checkSiegeWinCondition(newUnits, state.siegeStructures, state.defenderSide)
      if (siegeResult === 'attacker_win') { get().endBattle('victory'); return }
      if (siegeResult === 'defender_win') { get().endBattle('defeat'); return }
    } else {
      // 野战：先检查敌方是否全灭（优先判定胜利）
      if (enemyUnits.length === 0 || enemyHeroDead) {
        get().endBattle('victory')
        return
      }
      if (playerUnits.length === 0) {
        get().endBattle('defeat')
        return
      }
      if (playerHeroDead) {
        newLogs.push(makeLog('英雄阵亡，战斗失败。幸存部队将在结算后撤回城堡。', 'system'))
        set({ logs: newLogs.slice(-30) })
        get().endBattle('defeat')
        return
      }
    }

    // 施法后单位本回合不能再行动，自动结束。
    // 中危 #2：与 attackUnit 同理，校验回合归属避免与"结束回合"按钮竞争。
    const casterSnapshot = casterId
    setTimeout(() => {
      const s = get()
      if (s.battlePhase !== 'combat') return
      if (s.turnOrder[s.currentTurnIndex] !== casterSnapshot) return
      get().endUnitTurn()
    }, 400)
  },

  ...createSkillActions(set, get),

  // 尝试撤退：根据敌人距离计算失败率
  // 失败率公式：failureRate = clamp(0.1, 0.8, 0.8 - minDist * 0.1)
  // 距离 0-1 → 80% 失败，距离 2 → 70% ... 距离 7+ → 10%
  // 失败：留在战斗界面，立即结束玩家回合，轮到敌人行动
  // 成功：endBattle('retreat')
  attemptRetreat: () => {
    const state = get()
    if (state.battlePhase !== 'combat') return
    // 中危 #1：撤退只能在玩家回合触发。AI 思考中 / 敌方回合中调用撤退会与
    // maybeRunEnemyAI 的 700ms 定时器竞争，导致 endPlayerTurn 与 AI 的
    // endUnitTurn 同时推进 currentTurnIndex，跳过敌方单位行动。
    if (state.aiThinking) return
    const currentId = state.turnOrder[state.currentTurnIndex]
    const currentUnit = state.units.find(u => u.id === currentId)
    if (!currentUnit || currentUnit.side !== 'player') return

    // 找到玩家英雄单位（撤退以英雄为锚点）
    const playerHero = state.units.find(u => u.side === 'player' && u.isHero && u.currentHp > 0)
    if (!playerHero) {
      // 没有玩家英雄在场，无法撤退
      ui.toast.error('没有英雄在场，无法撤退！')
      return
    }

    // 计算离玩家英雄最近的敌人距离
    const enemies = state.units.filter(u => u.side === 'enemy' && u.currentHp > 0)
    if (enemies.length === 0) {
      // 没有敌人，撤退必成功
      ui.toast.success('撤退成功！')
      get().endBattle('retreat')
      return
    }

    const minDist = Math.min(...enemies.map(e => manhattan(playerHero.position, e.position)))
    // 失败率：距离越近概率越高
    // 距离 0 → 80%，距离 1 → 70%，距离 2 → 60% ... 距离 7+ → 10%
    const failureRate = Math.max(0.1, Math.min(0.8, 0.8 - minDist * 0.1))
    const failed = Math.random() < failureRate

    if (failed) {
      // 撤退失败：留在战斗界面，立即结束玩家回合，轮到敌人行动
      const newLogs = [...state.logs, makeLog(`❌ 撤退失败！敌人距离过近（距离 ${minDist} 格，失败率 ${Math.round(failureRate * 100)}%），无法脱身。`, 'system')]
      set({ logs: newLogs.slice(-30) })
      ui.toast.error(`撤退失败！敌人距离过近，立即结束我方回合。`)
      get().endPlayerTurn()
    } else {
      // 撤退成功
      const newLogs = [...state.logs, makeLog(`✅ 撤退成功！（距离 ${minDist} 格，失败率 ${Math.round(failureRate * 100)}%）`, 'system')]
      set({ logs: newLogs.slice(-30) })
      ui.toast.success('撤退成功！')
      get().endBattle('retreat')
    }
  },

  waitUnit: () => {
    const state = get()
    const currentId = state.turnOrder[state.currentTurnIndex]
    if (!currentId) return
    // 把当前单位移到行动顺序末尾（仅本轮有效）
    const remaining = state.turnOrder.filter(id => id !== currentId)
    const newOrder = [...remaining, currentId]
    set({ turnOrder: newOrder, movableTiles: [], attackRangeTiles: [], attackableTargetIds: [] })
    setTimeout(() => get().nextTurn(), 0)
  },

  defendUnit: () => {
    // 防御：本回合不再行动
    get().endUnitTurn()
  },

  // 结束玩家回合：所有玩家单位跳过行动，直接轮到敌方
  endPlayerTurn: () => {
    const state = get()
    if (state.battlePhase !== 'combat') return
    // 将所有玩家单位标记为已行动+已移动，这样 nextTurn 会跳过它们
    const newUnits = state.units.map(u =>
      u.side === 'player' ? { ...u, hasMoved: true, hasAttacked: true } : u
    )
    set({ units: newUnits, movableTiles: [], attackRangeTiles: [], attackableTargetIds: [] })

    // 找到第一个敌方单位的索引并跳转
    const aliveIds = new Set(newUnits.map(u => u.id))
    const aliveOrder = state.turnOrder.filter(id => aliveIds.has(id))
    if (aliveOrder.length === 0) return

    // 找当前索引之后的第一个敌方单位
    const currentIdx = state.currentTurnIndex
    let enemyIdx = -1
    for (let i = 1; i <= aliveOrder.length; i++) {
      const idx = (currentIdx + i) % aliveOrder.length
      const u = newUnits.find(x => x.id === aliveOrder[idx])
      if (u && u.side === 'enemy') {
        enemyIdx = idx
        break
      }
    }
    if (enemyIdx === -1) {
      // 没有敌方单位了
      // 攻城战：守军全灭但城门未破 → 不结束战斗，玩家继续攻城（重置玩家单位行动）
      if (state.battleType === 'siege') {
        const siegeResult = checkSiegeWinCondition(newUnits, state.siegeStructures, state.defenderSide)
        if (siegeResult === 'attacker_win') {
          get().endBattle('victory')
          return
        }
        // 城门未破：重置所有玩家单位，进入新一轮（回合数+1）
        const resetAllPlayer = newUnits.map(u =>
          u.side === 'player' ? { ...u, hasMoved: false, hasAttacked: false } : u
        )
        const playerIds = state.turnOrder.filter(id => resetAllPlayer.some(u => u.id === id))
        const newTurn = state.currentTurn + 1
        if (newTurn > state.maxTurns) {
          get().endBattle('draw')
          return
        }
        set({
          units: resetAllPlayer,
          turnOrder: playerIds,
          currentTurnIndex: 0,
          selectedUnit: playerIds[0] || null,
          currentTurn: newTurn,
          movableTiles: [],
          attackRangeTiles: [],
          attackableTargetIds: [],
          actionMode: 'auto'
        })
        setTimeout(() => get().computeRangeForCurrent(), 0)
        return
      }
      // 野战：没有敌方单位了，直接结算
      get().endBattle('victory')
      return
    }

    // 重置目标敌方单位行动状态
    const targetUnit = newUnits.find(u => u.id === aliveOrder[enemyIdx])
    const resetUnits = newUnits.map(u =>
      u.id === targetUnit?.id ? { ...u, hasMoved: false, hasAttacked: false } : u
    )

    // 判断是否回绕（回合数+1）
    const wrapped = enemyIdx <= currentIdx
    const newTurn = wrapped ? state.currentTurn + 1 : state.currentTurn
    if (newTurn > state.maxTurns) {
      get().endBattle('draw')
      return
    }

    // ★ 1v1残血追击僵局检测：连续5回合无法触及对方 → AI自动撤退
    // ★ Boss 战跳过僵局撤退：Boss 战不可撤退，必须分出胜负
    let newStalemateRounds = state.stalemateRounds
    let newPlayerStalemateRounds = state.playerStalemateRounds
    if (wrapped && !resetUnits.some(u => u.side === 'enemy' && u.isBoss)) {
      const { shouldRetreat, newStalemate } = checkStalemate(resetUnits, newTurn, state.stalemateRounds)
      if (shouldRetreat) {
        set(state2 => ({
          battlePhase: 'result',
          result: 'retreat',
          stalemateRounds: 5,
          logs: [makeLog('僵局持续5回合，AI选择撤退...', 'system'), ...state2.logs].slice(0, 30)
        }))
        return
      }
      newStalemateRounds = newStalemate

      // ★ 玩家追逐僵局检测：玩家英雄被追逐5回合 → 系统强制撤退（100%成功）
      const playerStalemate = checkPlayerStalemate(resetUnits, newTurn, state.playerStalemateRounds)
      if (playerStalemate.shouldRetreat) {
        set(state2 => ({
          battlePhase: 'result',
          result: 'retreat',
          playerStalemateRounds: 5,
          logs: [makeLog('英雄被追逐5回合无法脱身，系统强制撤退成功！', 'system'), ...state2.logs].slice(0, 30)
        }))
        return
      }
      newPlayerStalemateRounds = playerStalemate.newStalemate
    }

    set({
      currentTurnIndex: enemyIdx,
      selectedUnit: aliveOrder[enemyIdx],
      units: resetUnits,
      currentTurn: newTurn,
      turnOrder: aliveOrder,
      stalemateRounds: newStalemateRounds,
      playerStalemateRounds: newPlayerStalemateRounds,
      actionMode: 'auto'
    })

    setTimeout(() => {
      get().computeRangeForCurrent()
      get().maybeRunEnemyAI()
    }, 0)
  },

  endUnitTurn: () => {
    get().nextTurn()
  },

  nextTurn: () => {
    const state = get()
    if (state.battlePhase !== 'combat') return
    if (state.turnOrder.length === 0) return

    let prevIndex = state.currentTurnIndex
    let nextIndex = (prevIndex + 1) % state.turnOrder.length
    let safety = 0

    // 跳过已死亡的单位
    while (nextIndex !== prevIndex && !state.units.find(u => u.id === state.turnOrder[nextIndex]) && safety < 100) {
      nextIndex = (nextIndex + 1) % state.turnOrder.length
      safety++
    }

    // 如果下一个单位已死亡，尝试找下一个存活单位
    if (!state.units.find(u => u.id === state.turnOrder[nextIndex])) {
      // 全部死亡？找任意存活单位
      const aliveIds = state.units.map(u => u.id)
      const aliveInOrder = state.turnOrder.filter(id => aliveIds.includes(id))
      if (aliveInOrder.length === 0) return
      // 重新构建顺序
      const newOrder = aliveInOrder
      const newIdx = 0
      const currentUnit = state.units.find(u => u.id === newOrder[newIdx])
      const newUnits = state.units.map(u =>
        u.id === currentUnit?.id ? { ...u, hasMoved: false, hasAttacked: false } : u
      )
      set({
        turnOrder: newOrder,
        currentTurnIndex: newIdx,
        selectedUnit: newOrder[newIdx],
        units: newUnits,
        movableTiles: [],
        attackRangeTiles: [],
        attackableTargetIds: [],
        actionMode: 'auto'
      })
      setTimeout(() => {
        get().computeRangeForCurrent()
        get().maybeRunEnemyAI()
      }, 0)
      return
    }

    // 重置下一单位的行动状态
    const currentUnit = state.units.find(u => u.id === state.turnOrder[nextIndex])
    let newUnits = state.units.map(u =>
      u.id === currentUnit?.id ? { ...u, hasMoved: false, hasAttacked: false } : u
    )

    // 当索引回绕时，说明完成了一轮，回合数+1
    const wrapped = nextIndex <= prevIndex
    const newTurn = wrapped ? state.currentTurn + 1 : state.currentTurn

    if (newTurn > state.maxTurns) {
      get().endBattle('draw')
      return
    }

    // ★ 1v1残血追击僵局检测：连续5回合无法触及对方 → AI自动撤退
    // ★ Boss 战跳过僵局撤退：Boss 战不可撤退，必须分出胜负
    let newStalemateRounds = state.stalemateRounds
    let newPlayerStalemateRounds = state.playerStalemateRounds
    if (wrapped && !newUnits.some(u => u.side === 'enemy' && u.isBoss)) {
      const { shouldRetreat, newStalemate } = checkStalemate(newUnits, newTurn, state.stalemateRounds)
      if (shouldRetreat) {
        set(state2 => ({
          battlePhase: 'result',
          result: 'retreat',
          stalemateRounds: 5,
          logs: [makeLog('僵局持续5回合，AI选择撤退...', 'system'), ...state2.logs].slice(0, 30)
        }))
        return
      }
      newStalemateRounds = newStalemate

      // ★ 玩家追逐僵局检测：玩家英雄被追逐5回合 → 系统强制撤退（100%成功）
      const playerStalemate = checkPlayerStalemate(newUnits, newTurn, state.playerStalemateRounds)
      if (playerStalemate.shouldRetreat) {
        set(state2 => ({
          battlePhase: 'result',
          result: 'retreat',
          playerStalemateRounds: 5,
          logs: [makeLog('英雄被追逐5回合无法脱身，系统强制撤退成功！', 'system'), ...state2.logs].slice(0, 30)
        }))
        return
      }
      newPlayerStalemateRounds = playerStalemate.newStalemate
    }

    // ===== Boss 召唤小怪：每轮回合开始时有概率触发 =====
    let newTurnOrder = state.turnOrder
    const newLogs = [...state.logs]
    if (wrapped) {
      const summonBlocked = [
        ...state.obstacles.map(obstacle => obstacle.position),
        ...state.siegeStructures.filter(structure => !structure.destroyed).map(structure => structure.position)
      ]
      const summonResult = bossSummonMinions(newUnits, newTurn, summonBlocked)
      if (summonResult.summoned && summonResult.logMsg) {
        newUnits = summonResult.units
        // 将召唤的小怪加入行动顺序末尾
        const summonedId = newUnits[newUnits.length - 1].id
        newTurnOrder = [...newTurnOrder, summonedId]
        newLogs.push(makeLog(summonResult.logMsg, 'enemy'))
      }

      const riftResult = summonRiftMinions(newUnits, newTurn, summonBlocked)
      if (riftResult.summonedId && riftResult.logMsg) {
        newUnits = riftResult.units
        newTurnOrder = [...newTurnOrder, riftResult.summonedId]
        newLogs.push(makeLog(riftResult.logMsg, 'system'))
      }

      // ===== 主动技能 CD 递减：每完成一轮（所有单位各行动一次）所有英雄主动技能 CD -1 =====
      newUnits = newUnits.map(u => {
        if (!u.isHero || !u.skillCooldowns) return u
        const newCds: Record<string, number> = {}
        let changed = false
        for (const [sid, cd] of Object.entries(u.skillCooldowns)) {
          const n = Math.max(0, cd - 1)
          if (n > 0) newCds[sid] = n
          if (n !== cd) changed = true
        }
        return changed ? { ...u, skillCooldowns: newCds } : u
      })
    }

    set({
      currentTurnIndex: nextIndex,
      selectedUnit: state.turnOrder[nextIndex],
      units: newUnits,
      currentTurn: newTurn,
      turnOrder: newTurnOrder,
      stalemateRounds: newStalemateRounds,
      playerStalemateRounds: newPlayerStalemateRounds,
      logs: newLogs.slice(-30),
      movableTiles: [],
      attackRangeTiles: [],
      attackableTargetIds: [],
      actionMode: 'auto'
    })

    setTimeout(() => {
      get().computeRangeForCurrent()
      get().maybeRunEnemyAI()
    }, 0)
  },

  endBattle: (result) => {
    // 防重入：战斗已结束时不再覆写结果
    if (get().battlePhase === 'result') return
    set(state => ({
      battlePhase: 'result',
      result,
      logs: [makeLog(result === 'victory' ? '战斗胜利！' : result === 'defeat' ? '战斗失败...' : result === 'retreat' ? '已撤退' : '战斗和局', 'system'), ...state.logs].slice(0, 30)
    }))
  },

  computeRangeForCurrent: () => {
    const state = get()
    const currentId = state.turnOrder[state.currentTurnIndex]
    const unit = state.units.find(u => u.id === currentId)
    if (!unit) {
      set({ movableTiles: [], attackRangeTiles: [], attackableTargetIds: [] })
      return
    }

    // ===== 攻击范围（红色高亮 - 显示该单位可攻击到的所有格子） =====
    const attackRange = unit.isHero ? 2 : getAttackRange(unit.unitType)
    const rangeTiles: Position[] = []
    for (let dy = -attackRange; dy <= attackRange; dy++) {
      for (let dx = -attackRange; dx <= attackRange; dx++) {
        const d = Math.abs(dx) + Math.abs(dy)
        if (d === 0 || d > attackRange) continue
        const nx = unit.position.x + dx
        const ny = unit.position.y + dy
        if (nx < 0 || nx >= GRID_WIDTH || ny < 0 || ny >= GRID_HEIGHT) continue
        rangeTiles.push({ x: nx, y: ny })
      }
    }

    // 可攻击的敌方目标（在攻击范围内）
    const targets = computeAttackableTargets(state.units, unit)

    // ===== 可移动范围（绿色高亮 - 受 speed 限制） =====
    // 一旦攻击过就不能再移动
    let movable: Position[] = []
    if (!unit.hasMoved && !unit.hasAttacked) {
      const moveRange = getMoveRange(unit, state.currentTurn)
      const occupied = new Set(state.units.filter(u => u.id !== unit.id).map(u => `${u.position.x}-${u.position.y}`))
      // 野战与攻城战统一使用 BFS：野战绕开树木/岩石，攻城战同时尊重城墙和城门。
      movable = computeMovableBFS(
        unit,
        state.siegeStructures,
        state.defenderSide,
        occupied,
        moveRange,
        state.obstacles
      )
    }

    // ===== 攻城战：计算可攻击的城墙/城门结构体（仅攻击方） =====
    let attackableStructureIds: string[] = []
    if (state.battleType === 'siege' && unit.side !== state.defenderSide && !unit.hasAttacked) {
      attackableStructureIds = state.siegeStructures
        .filter(s => !s.destroyed && manhattan(s.position, unit.position) <= attackRange)
        .map(s => s.id)
    }

    set({
      movableTiles: movable,
      attackRangeTiles: rangeTiles,
      attackableTargetIds: targets.map(t => t.id),
      attackableStructureIds
    })
  },

  maybeRunEnemyAI: () => {
    const state = get()
    if (state.battlePhase !== 'combat') return
    const currentId = state.turnOrder[state.currentTurnIndex]
    const unit = state.units.find(u => u.id === currentId)
    if (!unit) return
    if (unit.skipTurnUntil && state.currentTurn <= unit.skipTurnUntil) {
      set(current => ({ logs: [...current.logs, makeLog(`${UNIT_CONFIGS[unit.unitType]?.name || unit.unitType} 受剧情影响，本回合无法行动。`, 'system')].slice(-30) }))
      get().endUnitTurn()
      return
    }
    // 敌方单位始终自动行动；玩家单位仅在自动战斗模式下自动行动
    if (unit.side === 'enemy') {
      set({ aiThinking: true })
      setTimeout(() => {
        runAutoAction(unit.id)
      }, 700)
    } else if (unit.side === 'player' && state.autoBattle) {
      set({ aiThinking: true })
      setTimeout(() => {
        runAutoAction(unit.id)
      }, 700)
    }
  },

  toggleAutoBattle: () => {
    set(state => ({ autoBattle: !state.autoBattle }))
    // 若刚开启自动战斗且当前是玩家单位回合，立即触发自动行动
    const s = get()
    if (s.autoBattle && s.battlePhase === 'combat' && !s.aiThinking) {
      const currentId = s.turnOrder[s.currentTurnIndex]
      const unit = s.units.find(u => u.id === currentId)
      if (unit && unit.side === 'player') {
        s.maybeRunEnemyAI()
      }
    }
  }
}))

// AI 自动行动编排：战术计算拆分在 game/ai/battle 下，本函数只负责调用 store 动作。
function getLegalMoveTiles(state: BattleState, unit: BattleUnit): Position[] {
  if (unit.hasMoved) return []
  const occupied = new Set(state.units.filter(other => other.id !== unit.id).map(other => `${other.position.x}-${other.position.y}`))
  return computeMovableBFS(
    unit,
    state.siegeStructures,
    state.defenderSide,
    occupied,
    getMoveRange(unit, state.currentTurn),
    state.obstacles
  )
}

function getTacticalContext(state: BattleState, side: 'player' | 'enemy'): TacticalContext {
  const existing = state.tacticalContexts[side]
  if (existing?.turn === state.currentTurn) return existing
  const context = buildTacticalContext(state.units, side, state.currentTurn)
  useBattleStore.setState(current => ({
    tacticalContexts: { ...current.tacticalContexts, [side]: context }
  }))
  return context
}

function reserveCoordinatedAttack(attacker: BattleUnit, target: BattleUnit): void {
  const state = useBattleStore.getState()
  const context = getTacticalContext(state, attacker.side)
  const nextContext = reserveTargetDamage(context, attacker, target)
  useBattleStore.setState(current => ({
    tacticalContexts: { ...current.tacticalContexts, [attacker.side]: nextContext }
  }))
  useBattleStore.getState().attackUnit(attacker.id, target.id)
}

function reserveCoordinatedMove(unit: BattleUnit, position: Position): void {
  const state = useBattleStore.getState()
  const context = getTacticalContext(state, unit.side)
  const nextContext = reserveUnitPosition(context, unit.id, position)
  useBattleStore.setState(current => ({
    tacticalContexts: { ...current.tacticalContexts, [unit.side]: nextContext }
  }))
  useBattleStore.getState().moveUnit(unit.id, position)
}

function runAutoAction(unitId: string) {
  const state = useBattleStore.getState()
  // 战斗已结束，不再执行 AI 行动
  if (state.battlePhase !== 'combat') {
    useBattleStore.setState({ aiThinking: false })
    return
  }
  const unit = state.units.find(u => u.id === unitId)
  if (!unit) {
    useBattleStore.setState({ aiThinking: false })
    return
  }
  // 中危 #3：玩家单位自动行动前复查 autoBattle 标志。
  // maybeRunEnemyAI 在 700ms 前调度了本函数；这段时间内用户可能已关闭自动战斗。
  // 不复查会导致关闭后的瞬间玩家单位仍被 AI 接管一回合，回合状态机错乱。
  if (unit.side === 'player' && !state.autoBattle) {
    useBattleStore.setState({ aiThinking: false })
    return
  }
  // 中危 #2：玩家单位自动行动前校验回合仍是本单位。
  // 700ms 内若用户已点击"结束回合"或手动行动，turnOrder[currentTurnIndex] 已变。
  const currentId = state.turnOrder[state.currentTurnIndex]
  if (currentId !== unitId) {
    useBattleStore.setState({ aiThinking: false })
    return
  }
  const enemies = state.units.filter(u => u.side !== unit.side && u.currentHp > 0)
  const allies = state.units.filter(u => u.side === unit.side && u.id !== unit.id && u.currentHp > 0)
  const tacticalContext = getTacticalContext(state, unit.side)
  const legalMoveTiles = getLegalMoveTiles(state, unit)
    .filter(position => !isPositionReserved(tacticalContext, unit.id, position))
  const remainingUnitIds = new Set(state.turnOrder.slice(state.currentTurnIndex))
  const blockedPositions = new Set([
    ...state.obstacles.map(obstacle => `${obstacle.position.x}-${obstacle.position.y}`),
    ...state.siegeStructures.filter(structure => !structure.destroyed)
      .map(structure => `${structure.position.x}-${structure.position.y}`),
    ...state.units.filter(other => other.id !== unit.id && other.currentHp > 0)
      .map(other => `${other.position.x}-${other.position.y}`)
  ])
  const threatContext = { blockedPositions, remainingUnitIds }
  if (enemies.length === 0) {
    // 攻城战特例：守军全灭但城门未破 → 攻击方继续攻击城门结构体
    if (state.battleType === 'siege' && unit.side !== state.defenderSide && !unit.hasAttacked) {
      const attackRange0 = unit.isHero ? 2 : getAttackRange(unit.unitType)
      const attackableStructs = state.siegeStructures.filter(s =>
        !s.destroyed && manhattan(s.position, unit.position) <= attackRange0
      )
      if (attackableStructs.length > 0) {
        const gateTarget = attackableStructs.find(s => s.type === 'gate') || attackableStructs[0]
        useBattleStore.getState().attackSiegeStructure(unit.id, gateTarget.id)
        useBattleStore.setState({ aiThinking: false })
        return
      }
      // 攻击范围内无结构体 → 朝最近未破坏城门移动
      if (!unit.hasMoved) {
        const moveRange0 = getMoveRange(unit, state.currentTurn)
        const occupied0 = new Set(state.units.filter(u => u.id !== unit.id).map(u => `${u.position.x}-${u.position.y}`))
        const movable0 = computeMovableBFS(unit, state.siegeStructures, state.defenderSide, occupied0, moveRange0, state.obstacles)
        const gates0 = state.siegeStructures.filter(s => !s.destroyed && s.type === 'gate')
        if (gates0.length > 0 && movable0.length > 0) {
          let bestPos0: Position | null = null
          let bestScore0 = Infinity
          for (const pos of movable0) {
            const minDist = Math.min(...gates0.map(g => manhattan(g.position, pos)))
            if (minDist < bestScore0) {
              bestScore0 = minDist
              bestPos0 = pos
            }
          }
          if (bestPos0) {
            reserveCoordinatedMove(unit, bestPos0)
            setTimeout(() => {
              const s3 = useBattleStore.getState()
              const u3 = s3.units.find(u => u.id === unitId)
              if (u3 && !u3.hasAttacked) {
                const ar3 = u3.isHero ? 2 : getAttackRange(u3.unitType)
                const structs3 = s3.siegeStructures.filter(s => !s.destroyed && manhattan(s.position, u3.position) <= ar3)
                if (structs3.length > 0) {
                  const gt3 = structs3.find(s => s.type === 'gate') || structs3[0]
                  useBattleStore.getState().attackSiegeStructure(unitId, gt3.id)
                } else {
                  useBattleStore.getState().endUnitTurn()
                }
              } else {
                useBattleStore.getState().endUnitTurn()
              }
              useBattleStore.setState({ aiThinking: false })
            }, 350)
            return
          }
        }
      }
    }
    useBattleStore.setState({ aiThinking: false })
    return
  }

  const attackRange = unit.isHero ? 2 : getAttackRange(unit.unitType)
  const mageUnit = !unit.isHero && isMageUnit(unit.unitType)
  const ranged = !unit.isHero && isRanged(unit.unitType)
  const melee = isMeleeUnit(unit)
  const frontlineAllies = countFrontlineAllies(unit, state.units)
  const inDanger = isInDanger(unit, enemies)

  const { target, minDist } = selectTarget(unit, enemies, state.units, state.currentTurn, tacticalContext)

  // ====================================================================
  // ★ 追击预约：每个残血目标最多分配一名最近的健康单位。
  // 未被预约的单位继续执行本职战术，避免全军脱离阵型追逐一支残兵。
  // 优先级：追击 > 撤退 > 技能 > 攻击 > 移动
  // ====================================================================
  const pursuitTarget = selectAssignedPursuitTarget(unit, allies, enemies)
  const isPursuitMode = pursuitTarget !== null
  void target
  void minDist
  if (isPursuitMode && pursuitTarget) {
    // 在攻击范围内 → 直接攻击
    if (!unit.hasAttacked && manhattan(unit.position, pursuitTarget.position) <= attackRange) {
      reserveCoordinatedAttack(unit, pursuitTarget)
      useBattleStore.setState({ aiThinking: false })
      return
    }
    // 不在攻击范围 → 朝追击目标移动（无视英雄前线规则）
    if (!unit.hasMoved) {
      let bestPos: Position | null = null
      let bestScore = Infinity
      for (const pos of legalMoveTiles) {
        const d = manhattan(pos, pursuitTarget.position)
        if (d < bestScore) { bestScore = d; bestPos = pos }
      }
      if (bestPos) {
        reserveCoordinatedMove(unit, bestPos)
        setTimeout(() => {
          const s2 = useBattleStore.getState()
          const u2 = s2.units.find(u => u.id === unitId)
          if (u2 && !u2.hasAttacked && manhattan(u2.position, pursuitTarget.position) <= attackRange) {
            reserveCoordinatedAttack(u2, pursuitTarget)
          } else {
            useBattleStore.getState().endUnitTurn()
          }
          useBattleStore.setState({ aiThinking: false })
        }, 350)
        return
      }
    }
    // 无法移动到攻击范围 → 结束回合
    useBattleStore.getState().endUnitTurn()
    useBattleStore.setState({ aiThinking: false })
    return
  }

  // ====================================================================
  // ★ 低血量收益评估：综合比较"攻击" vs "前进攻击" vs "撤退" vs "原地"的收益
  // 不再无条件撤退，而是根据战场形势选择收益最高的行动：
  //   - 能击杀残血英雄 → 必定攻击（巨大战略收益）
  //   - 当前位置安全 + 可攻击 → 直接攻击（不撤退）
  //   - 当前位置安全 + 无法攻击 → 原地待命（观察战场，不无脑后撤）
  //   - 当前位置不安全 + 可前进到安全攻击位且收益 > 阵亡风险 → 前进攻击
  //   - 当前位置不安全 + 无法安全攻击 → 撤退到最近安全位置（不跑到角落）
  //   - 当前位置不安全 + 无法撤退 → 强行攻击换伤害
  // 优先级：收益评估 > 追击 > 技能 > 攻击 > 移动
  // ====================================================================
  if (isLowHp(unit)) {
    const decision = evaluateLowHpAction(unit, enemies, allies, state.units, state.currentTurn, legalMoveTiles)

    // 决策为攻击：立即攻击最佳目标（即使残血，攻击收益更高）
    if (decision.action === 'attack' && !unit.hasAttacked) {
      reserveCoordinatedAttack(unit, decision.target)
      useBattleStore.setState({ aiThinking: false })
      return
    }

    // 决策为撤退：移动到安全位置，撤退后仅在安全时才攻击
    if (decision.action === 'retreat' && !unit.hasMoved) {
      reserveCoordinatedMove(unit, decision.pos)
      // 撤退后评估：仅在仍处于安全位置（无即时威胁）时才攻击
      setTimeout(() => {
        const s2 = useBattleStore.getState()
        const u2 = s2.units.find(u => u.id === unitId)
        if (u2 && !u2.hasAttacked) {
          const enemies2 = s2.units.filter(u => u.side !== u2!.side && u.currentHp > 0)
          const { immediateThreats } = countThreatsAtPosition(u2.position, enemies2, s2.currentTurn)
          // 安全位置（无即时威胁）才尝试攻击
          if (immediateThreats === 0) {
            const currentContext = getTacticalContext(s2, u2.side)
            const atkTarget2 = selectAttackTarget(u2, enemies2, attackRange, currentContext)
            if (atkTarget2) {
              reserveCoordinatedAttack(u2, atkTarget2)
              useBattleStore.setState({ aiThinking: false })
              return
            }
          }
        }
        useBattleStore.getState().endUnitTurn()
        useBattleStore.setState({ aiThinking: false })
      }, 350)
      return
    }

    // ★ 决策为前进攻击：移动到可安全攻击的位置后立即攻击目标
    //   （残血单位发现进去攻击收益 > 阵亡风险时，立即加入攻击）
    if (decision.action === 'advance' && !unit.hasMoved) {
      reserveCoordinatedMove(unit, decision.pos)
      setTimeout(() => {
        const s2 = useBattleStore.getState()
        const u2 = s2.units.find(u => u.id === unitId)
        if (u2 && !u2.hasAttacked) {
          // 再次确认目标仍存活且在攻击范围内
          const target = s2.units.find(u => u.id === decision.target.id && u.currentHp > 0)
          const myAtkRange = u2.isHero ? 2 : getAttackRange(u2.unitType)
          if (target && manhattan(u2.position, target.position) <= myAtkRange) {
            reserveCoordinatedAttack(u2, target)
            useBattleStore.setState({ aiThinking: false })
            return
          }
          // 目标失效 → 退而求其次，攻击范围内其他敌人
          const enemies2 = s2.units.filter(u => u.side !== u2!.side && u.currentHp > 0)
          const currentContext = getTacticalContext(s2, u2.side)
          const fallback = selectAttackTarget(u2, enemies2, myAtkRange, currentContext)
          if (fallback) {
            reserveCoordinatedAttack(u2, fallback)
            useBattleStore.setState({ aiThinking: false })
            return
          }
        }
        useBattleStore.getState().endUnitTurn()
        useBattleStore.setState({ aiThinking: false })
      }, 350)
      return
    }

    // 决策为 stand 或已移动/已攻击 → 继续后续流程（技能/攻击/移动）
  }

  // ====================================================================
  // 英雄通用战术（玩家 & 敌方均适用）：
  //   - 有近战单位时：英雄绝不越过最前方近战单位的前进度
  //   - 无近战单位时：英雄比远程单位稍微靠前（1-2格），充当临时前排
  //   - 被围攻时：原地待命或后撤
  //   - 主动技能施放：按 治疗术 > 冰霜新星/闪电链 > 火球术 优先级
  // ====================================================================
  if (unit.isHero) {
    // 1. 主动技能与普通攻击使用同一收益模型，不再通过随机概率决定是否施放。
    if (!unit.hasAttacked) {
      const choice = chooseBestHeroSkill(unit, unit.heroSkills || [], allies, enemies)
      if (choice) {
        useBattleStore.getState().castActiveSkill(unit.id, choice.skillId, choice.targetId)
        useBattleStore.setState({ aiThinking: false })
        return
      }
    }
    // 2. 敌人在攻击范围内 → 原地攻击
    if (!unit.hasAttacked) {
      const atkTarget = selectAttackTarget(unit, enemies, attackRange, tacticalContext)
      if (atkTarget) {
        reserveCoordinatedAttack(unit, atkTarget)
        useBattleStore.setState({ aiThinking: false })
        return
      }
    }
    // 3. 敌人不在范围内 → 移动策略（带前线保护，双方通用）
    // ★ 移除 !inDanger 限制：被围攻时英雄应尝试移动到更安全的位置，而非原地等死
    //   安全性由 evaluatePositionSafety 评估，会引导英雄避开被围杀的位置
    if (!unit.hasMoved && minDist > attackRange) {
      let bestPos: Position | null = null
      let bestScore = -Infinity

      // 基于x轴的前进度判断前后（不受y轴干扰，对双方阵营均正确）
      const frontlineFwd = getFrontlineForwardness(allies)   // 最前近战的前进度
      const rearRangedFwd = getRearRangedForwardness(allies) // 最靠后远程的前进度
      const hasMeleeAllies = frontlineAllies > 0

      // ★ 检测近战单位是否正在前方与敌人交战（吸引伤害）
      // 有肉盾在前方交战时，英雄应配合参战而非观望：提高攻击权重、降低距离惩罚
      const meleeEngaging = hasMeleeEngaging(enemies, allies)

      for (const legalPosition of legalMoveTiles) {
          const nx = legalPosition.x
          const ny = legalPosition.y

          const candidateFwd = getPosForwardness({ x: nx, y: ny }, unit.side)

          if (hasMeleeAllies && frontlineFwd >= 0) {
            // ★ 有近战单位：英雄的前进度绝不能超过最前方的近战单位
            if (candidateFwd > frontlineFwd) continue
          } else if (rearRangedFwd >= 0) {
            // ★ 无近战但有远程：英雄比最靠后的远程稍微靠前(前进度多1~2)，充当临时前排
            if (candidateFwd > rearRangedFwd + 2) continue  // 不能太靠前
            if (candidateFwd < rearRangedFwd) continue       // 不能比远程还靠后
          }

          // 评分：能攻击到敌人 > 靠近目标(曼哈顿距离仅用于评分倾向) > 安全性
          const canHit = enemies.some(e => manhattan(e.position, { x: nx, y: ny }) <= attackRange)
          // ★ 有近战肉盾在前方交战时，大幅提高攻击配合权重（鼓励英雄配合参战）
          const canHitScore = canHit ? (meleeEngaging ? 250 : 100) : 0
          const myDistFromTarget = manhattan({ x: nx, y: ny }, target.position)
          // ★ 有肉盾掩护时降低距离惩罚（更积极靠近配合），无掩护时保持保守
          const distWeight = meleeEngaging ? 0.3 : 0.5
          // ★ 英雄移动安全评估（高权重）：防止被围杀或成为第一攻击目标
          const safetyScore = evaluatePositionSafety(unit, { x: nx, y: ny }, enemies, allies, state.currentTurn, threatContext)
          // ★ 被近战肉盾掩护的位置额外加分（鼓励英雄待在肉盾后方/侧翼输出）
          const protectedBonus = (canHit && meleeEngaging && isProtectedByMelee({ x: nx, y: ny }, enemies, allies)) ? 60 : 0
          const roleScore = evaluateRolePosition(unit, legalPosition, allies, enemies, tacticalContext)
          const score = canHitScore - myDistFromTarget * distWeight + safetyScore + protectedBonus + roleScore
          if (score > bestScore) {
            bestScore = score
            bestPos = legalPosition
          }
      }

      if (bestPos) {
        reserveCoordinatedMove(unit, bestPos)
        setTimeout(() => {
          const s2 = useBattleStore.getState()
          const u2 = s2.units.find(u => u.id === unitId)
          if (u2 && !u2.hasAttacked) {
            const enemies2 = s2.units.filter(u => u.side !== u2!.side && u.currentHp > 0)
            const currentContext = getTacticalContext(s2, u2.side)
            const atkTarget2 = selectAttackTarget(u2, enemies2, attackRange, currentContext)
            if (atkTarget2) {
              reserveCoordinatedAttack(u2, atkTarget2)
            } else {
              useBattleStore.getState().endUnitTurn()
            }
          } else {
            useBattleStore.getState().endUnitTurn()
          }
          useBattleStore.setState({ aiThinking: false })
        }, 350)
        return
      }
    }
    // 原地待命
    useBattleStore.getState().endUnitTurn()
    useBattleStore.setState({ aiThinking: false })
    return
  }

  // ====================================================================
  // 法师类单位：仅在 AoE 的预期收益高于普通攻击时施放。
  // ====================================================================
  const mageSkillChoice = mageUnit ? chooseMageSkillTarget(unit, enemies) : null
  if (mageUnit && !unit.hasAttacked && minDist <= attackRange && mageSkillChoice) {
    useBattleStore.getState().castSkill(unit.id, mageSkillChoice.targetId)
    useBattleStore.setState({ aiThinking: false })
    return
  }

  // ====================================================================
  // ★ 攻城战攻击方：若攻击范围内有未破坏的城门/城墙结构 → 优先攻击结构体
  // （破城门是攻城战胜利条件，优先于攻击守军）
  // ====================================================================
  if (state.battleType === 'siege' && unit.side !== state.defenderSide && !unit.hasAttacked) {
    const attackableStructs = state.siegeStructures.filter(s =>
      !s.destroyed && manhattan(s.position, unit.position) <= attackRange
    )
    if (attackableStructs.length > 0) {
      // 优先攻击城门，其次城墙
      const structTarget = attackableStructs.find(s => s.type === 'gate') || attackableStructs[0]
      useBattleStore.getState().attackSiegeStructure(unit.id, structTarget.id)
      useBattleStore.setState({ aiThinking: false })
      return
    }
  }

  // ====================================================================
  // 攻击范围内 → 直接攻击（优先英雄/低血量）
  // ====================================================================
  if (!unit.hasAttacked) {
    const atkTarget = selectAttackTarget(unit, enemies, attackRange, tacticalContext)
    if (atkTarget) {
      reserveCoordinatedAttack(unit, atkTarget)
      useBattleStore.setState({ aiThinking: false })
      return
    }
  }

  // ====================================================================
  // 不在攻击范围内 → 移动策略
  // 战术核心：
  //   - 近战单位：冲到前线，但尽量保持阵型不过度突出
  //   - 远程单位：跟随近战推进，保持射程内有目标可打
  //   - 输出配合：近战不送死，远程跟上支援
  // ====================================================================
  if (!unit.hasMoved) {
    let bestPos: Position | null = null
    let bestScore = -Infinity

    // 基于 x 轴的前进度（不受 y 轴干扰，准确判断前后）
    const frontlineFwd = getFrontlineForwardness(allies)  // 最前近战的前进度

    for (const legalPosition of legalMoveTiles) {
        const nx = legalPosition.x
        const ny = legalPosition.y
        const dx = nx - unit.position.x
        const dy = ny - unit.position.y

        const candidateFwd = getPosForwardness({ x: nx, y: ny }, unit.side)
        const distToTarget = manhattan(target.position, { x: nx, y: ny })
        const canHitFromHere = enemies.some(e => manhattan(e.position, { x: nx, y: ny }) <= attackRange)

        // ★ 核心修复：等权 x/y 距离 + 对角线奖励 + 交替方向策略
        // 解决问题：单位只沿 x 轴走，不产生 y 轴偏移
        const dxToTarget = Math.abs(target.position.x - nx)
        const dyToTarget = Math.abs(target.position.y - ny)
        const curDx = Math.abs(target.position.x - unit.position.x)  // 当前位置 x 距离
        const curDy = Math.abs(target.position.y - unit.position.y)  // 当前位置 y 距离
        // 判断移动方向是否朝向目标（用于修正对角线奖励 bug）
        const towardTargetX = Math.sign(dx) === Math.sign(target.position.x - unit.position.x)
        const towardTargetY = Math.sign(dy) === Math.sign(target.position.y - unit.position.y)

        // 基础分：能攻击到敌人 +60（最高优先级）
        let score = canHitFromHere ? 60 : 0
        // 等权 x/y 距离引力（不偏向 x，避免只走 x 轴）
        score -= dxToTarget * 7
        score -= dyToTarget * 7

        // ★ 修复对角线移动奖励：只在对角线方向同时接近目标时才给予奖励
        // 原代码 bug：奖励任何对角线移动，导致追杀边缘目标时偏离最短路径
        // 例如目标在 (0,5)、单位在 (3,5) 时，原代码会奖励 (2,4)/(2,6) 而非 (2,5)
        if (dx !== 0 && dy !== 0 && towardTargetX && towardTargetY) score += 12

        // ★ 交替方向策略（moveRange=1 时关键）：基于位置奇偶性交替走 x/y
        // 防止低速单位只走一个方向，走阶梯形路径接近斜方向目标
        // 修复：只在两个方向都有距离且移动方向朝向目标时才给奖励
        if (curDx > 0 && curDy > 0) {
          const shouldWalkY = (unit.position.x + unit.position.y) % 2 === 0
          if (shouldWalkY) {
            if (dy !== 0 && towardTargetY) score += 8  // 本回合优先 y 方向
          } else {
            if (dx !== 0 && towardTargetX) score += 8  // 本回合优先 x 方向
          }
        }

        if (ranged) {
          // ★ 远程单位战术：跟随近战推进，保持射程内输出
          if (frontlineAllies > 0 && frontlineFwd >= 0) {
            // 用 x 轴前进度判断：远程不能冲到近战前面
            if (candidateFwd > frontlineFwd) score -= 60
            // 鼓励远程推进到前线后方（紧跟近战），不要掉队
            if (candidateFwd <= frontlineFwd) {
              const gapToFrontline = frontlineFwd - candidateFwd
              score -= gapToFrontline * 4  // 离前线越远扣分
            }
            // 能打到敌人额外奖励
            if (canHitFromHere) score += 30
            // 不要太贴近敌人（保持射程内安全距离）
            if (distToTarget < attackRange - 1) score -= 10
          } else {
            // 无近战掩护：谨慎靠近，保持最大射程
            if (canHitFromHere) score += 30
            if (distToTarget < attackRange - 1) score -= 20
          }
        }

        if (melee) {
          // ★ 近战单位战术：冲到前线，但保持阵型不过度突出
          if (canHitFromHere) score += 30
          // 用 x 轴前进度判断：近战尽量推进到前线位置
          if (frontlineFwd >= 0) {
            const fwdDiff = Math.abs(candidateFwd - frontlineFwd)
            score -= fwdDiff * 3
          }
          // 不要孤军深入被包围
          const adjacentEnemiesAtPos = enemies.filter(e => manhattan(e.position, { x: nx, y: ny }) <= 1).length
          const adjacentAlliesAtPos = allies.filter(a => manhattan(a.position, { x: nx, y: ny }) <= 2).length
          if (adjacentEnemiesAtPos > 1 && adjacentAlliesAtPos === 0) {
            score -= 40 // 孤军深入惩罚
          }
        }

        // 被围攻的危险单位：尝试脱离包围
        if (inDanger) {
          const adjacentEnemiesAtPos = enemies.filter(e => manhattan(e.position, { x: nx, y: ny }) <= 1).length
          score -= adjacentEnemiesAtPos * 30
        }

        // ★ 移动安全评估（常规单位使用 0.5 倍权重，英雄已在专属逻辑中以全权重评估）
        // 评估下一回合被围杀/成为第一攻击目标的风险
        const safetyScore = evaluatePositionSafety(unit, { x: nx, y: ny }, enemies, allies, state.currentTurn, threatContext)
        score += safetyScore * 0.5
        score += evaluateRolePosition(unit, legalPosition, allies, enemies, tacticalContext)

        if (score > bestScore) {
          bestScore = score
          bestPos = legalPosition
        }
    }

    if (bestPos) {
      reserveCoordinatedMove(unit, bestPos)
      setTimeout(() => {
        const s2 = useBattleStore.getState()
        const u2 = s2.units.find(u => u.id === unitId)
        if (u2 && !u2.hasAttacked) {
          const enemies2 = s2.units.filter(u => u.side !== u2!.side && u.currentHp > 0)
          const currentContext = getTacticalContext(s2, u2.side)
          const atkTarget2 = selectAttackTarget(u2, enemies2, attackRange, currentContext)
          if (atkTarget2) {
            reserveCoordinatedAttack(u2, atkTarget2)
          } else {
            useBattleStore.getState().endUnitTurn()
          }
        } else {
          useBattleStore.getState().endUnitTurn()
        }
        useBattleStore.setState({ aiThinking: false })
      }, 350)
      return
    }
  }

  // ===== 无法移动或移动后仍无法攻击 → 结束本回合 =====
  if (!unit.hasAttacked) {
    const atkTarget = selectAttackTarget(unit, enemies, attackRange, tacticalContext)
    if (atkTarget) {
      reserveCoordinatedAttack(unit, atkTarget)
    } else {
      useBattleStore.getState().endUnitTurn()
    }
  } else {
    useBattleStore.getState().endUnitTurn()
  }
  useBattleStore.setState({ aiThinking: false })
}

export { GRID_WIDTH, GRID_HEIGHT, isRanged }
