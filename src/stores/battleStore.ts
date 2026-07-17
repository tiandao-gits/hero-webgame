import { create } from 'zustand'
import { BattleUnit, Position } from '../types/game'
import { UNIT_CONFIGS, getAttackRange, isMageUnit } from '../game/config/units'
import { AudioManager } from '../game/audio/AudioManager'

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
}

interface BattleState {
  units: BattleUnit[]
  selectedUnit: string | null
  turnOrder: string[]
  currentTurnIndex: number
  battlePhase: 'deploy' | 'combat' | 'result'
  result: 'victory' | 'defeat' | 'draw' | null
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

  // Actions
  initBattle: (playerArmy: any[], enemyArmy: any[], playerHero?: HeroBattleData | null, enemyHero?: HeroBattleData | null) => void
  selectUnit: (unitId: string | null) => void
  setActionMode: (mode: 'auto' | 'move' | 'attack') => void
  moveUnit: (unitId: string, position: Position) => void
  attackUnit: (attackerId: string, targetId: string) => void
  // 法师类单位施放技能（AoE 伤害）
  castSkill: (casterId: string, targetId: string) => void
  // 英雄施放技能（消耗法力，对目标及相邻敌人造成大量伤害）
  castHeroSkill: (heroUnitId: string, targetId: string) => void
  // 等待：把当前单位推到本轮最后行动
  waitUnit: () => void
  // 防御：本回合不再行动
  defendUnit: () => void
  endUnitTurn: () => void
  // 结束玩家回合：所有玩家单位跳过行动，直接轮到敌方
  endPlayerTurn: () => void
  nextTurn: () => void
  endBattle: (result: 'victory' | 'defeat' | 'draw') => void
  // 计算当前单位的可移动范围、攻击范围和可攻击目标
  computeRangeForCurrent: () => void
  // 敌方 AI 自动行动（移动 + 攻击 + 技能）
  maybeRunEnemyAI: () => void
}

const GRID_WIDTH = 11
const GRID_HEIGHT = 9

// 远程兵种判断：攻击范围 > 1 视为远程
function isRanged(unitType: string): boolean {
  return getAttackRange(unitType) > 1
}

// 创建战斗单位
const createBattleUnit = (
  unitType: string,
  count: number,
  position: Position,
  side: 'player' | 'enemy'
): BattleUnit => {
  const config = UNIT_CONFIGS[unitType] || UNIT_CONFIGS.Goblin
  return {
    id: `${side}_${unitType}_${Math.random().toString(36).slice(2, 7)}`,
    unitType,
    count,
    currentHp: config.hp * count,
    maxHp: config.hp * count,
    attack: config.attack,
    defense: config.defense,
    speed: config.speed,
    position,
    side,
    hasMoved: false,
    hasAttacked: false
  }
}

// 计算曼哈顿距离
function manhattan(a: Position, b: Position): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y)
}

let logSeq = 0
function makeLog(message: string, side: 'player' | 'enemy' | 'system') {
  return { id: `log_${Date.now()}_${logSeq++}`, message, side }
}

export const useBattleStore = create<BattleState>((set, get) => ({
  units: [],
  selectedUnit: null,
  turnOrder: [],
  currentTurnIndex: 0,
  battlePhase: 'deploy',
  result: null,
  currentTurn: 1,
  maxTurns: 100,
  logs: [],
  movableTiles: [],
  attackRangeTiles: [],
  attackableTargetIds: [],
  aiThinking: false,
  actionMode: 'auto',

  initBattle: (playerArmy, enemyArmy, playerHero = null, enemyHero = null) => {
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
        unitType: `hero_${playerHero.id}`,
        count: 1,
        currentHp: playerHero.hp,
        maxHp: playerHero.maxHp,
        attack: playerHero.attack + playerHero.level * 2,
        defense: playerHero.defense + playerHero.level,
        speed: 8, // 英雄速度较快，优先行动
        position: { x: 0, y: 0 },
        side: 'player',
        hasMoved: false,
        hasAttacked: false,
        isHero: true,
        heroId: playerHero.id,
        mana: playerHero.mana,
        maxMana: playerHero.maxMana
      })
    }

    // 创建玩家普通单位（左侧，x=0；y 按 slot 数量均匀分布到 9 行，避开英雄位置 y=0）
    const playerStartY = playerHero ? 1 : 0
    playerArmy.forEach((slot, index) => {
      const totalSlots = playerArmy.length
      const y = totalSlots === 1
        ? Math.floor(GRID_HEIGHT / 2)
        : Math.floor(playerStartY + (index * (GRID_HEIGHT - 1 - playerStartY)) / (totalSlots - 1))
      const unit = createBattleUnit(slot.unitType, slot.count, { x: 0, y }, 'player')
      playerUnits.push(unit)
    })

    // 创建敌方英雄单位（右侧后排，x=GRID_WIDTH-1, y=0）
    if (enemyHero) {
      enemyUnits.push({
        id: `enemy_hero_${enemyHero.id}`,
        unitType: `hero_${enemyHero.id}`,
        count: 1,
        currentHp: enemyHero.hp,
        maxHp: enemyHero.maxHp,
        attack: enemyHero.attack + enemyHero.level * 2,
        defense: enemyHero.defense + enemyHero.level,
        speed: 8,
        position: { x: GRID_WIDTH - 1, y: 0 },
        side: 'enemy',
        hasMoved: false,
        hasAttacked: false,
        isHero: true,
        heroId: enemyHero.id,
        mana: enemyHero.mana,
        maxMana: enemyHero.maxMana
      })
    }

    // 创建敌方普通单位（右侧，x=GRID_WIDTH-1；y 同样均匀分布）
    const enemyStartY = enemyHero ? 1 : 0
    enemyArmy.forEach((slot, index) => {
      const totalSlots = enemyArmy.length
      const y = totalSlots === 1
        ? Math.floor(GRID_HEIGHT / 2)
        : Math.floor(enemyStartY + (index * (GRID_HEIGHT - 1 - enemyStartY)) / (totalSlots - 1))
      const unit = createBattleUnit(slot.unitType, slot.count, { x: GRID_WIDTH - 1, y }, 'enemy')
      enemyUnits.push(unit)
    })

    const allUnits = [...playerUnits, ...enemyUnits]

    // 按速度排序行动顺序（速度快先行动）
    const turnOrder = [...allUnits].sort((a, b) => b.speed - a.speed).map(u => u.id)

    set({
      units: allUnits,
      turnOrder,
      currentTurnIndex: 0,
      battlePhase: 'combat',
      selectedUnit: turnOrder[0],
      currentTurn: 1,
      result: null,
      logs: [makeLog('战斗开始！', 'system')],
      aiThinking: false,
      actionMode: 'auto',
      movableTiles: [],
      attackRangeTiles: [],
      attackableTargetIds: []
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
    const unit = state.units.find(u => u.id === unitId)
    // 已经移动过，或者已经攻击过（一旦攻击就不能再移动）则不能移动
    if (!unit || unit.hasMoved || unit.hasAttacked) return
    // 不能移动到有单位的格子
    if (state.units.some(u => u.id !== unitId && u.position.x === position.x && u.position.y === position.y)) return

    const newUnits = state.units.map(u =>
      u.id === unitId ? { ...u, position, hasMoved: true } : u
    )
    set({ units: newUnits })
    // 移动后重新计算攻击范围（仍可攻击）
    get().computeRangeForCurrent()
  },

  attackUnit: (attackerId, targetId) => {
    const state = get()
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
    const damageReduction = target.defense / (target.defense + 25)
    const damage = Math.floor(baseDamage * (1 - damageReduction))

    const newTargetHp = target.currentHp - damage
    const targetDead = newTargetHp <= 0
    const newCount = targetDead ? 0 : Math.ceil((newTargetHp / target.maxHp) * target.count)

    const attackerName = attacker.isHero ? '英雄' : (UNIT_CONFIGS[attacker.unitType]?.name || attacker.unitType)
    const targetName = target.isHero ? '敌方英雄' : (UNIT_CONFIGS[target.unitType]?.name || target.unitType)
    const newLogs = [...state.logs]
    newLogs.push(makeLog(
      `${attackerName}（${attacker.count}）攻击 ${targetName}，造成 ${damage} 伤害${targetDead ? '并将其消灭！' : ''}`,
      attacker.side
    ))

    // 攻击后：hasAttacked=true，并且一旦攻击就不能再移动 → hasMoved=true
    let newUnits = state.units.map(u => {
      if (u.id === targetId) {
        return { ...u, currentHp: Math.max(0, newTargetHp), count: newCount }
      }
      if (u.id === attackerId) {
        return { ...u, hasAttacked: true, hasMoved: true }
      }
      return u
    })

    // 移除死亡单位
    newUnits = newUnits.filter(u => u.count > 0)

    AudioManager.play('attack')

    set({ units: newUnits, logs: newLogs.slice(-30) })

    // 检查战斗结束（英雄阵亡 → 失败/胜利）
    const playerHeroDead = !newUnits.some(u => u.side === 'player' && u.isHero) && state.units.some(u => u.side === 'player' && u.isHero)
    const enemyHeroDead = !newUnits.some(u => u.side === 'enemy' && u.isHero) && state.units.some(u => u.side === 'enemy' && u.isHero)
    const playerUnits = newUnits.filter(u => u.side === 'player')
    const enemyUnits = newUnits.filter(u => u.side === 'enemy')

    if (playerHeroDead || playerUnits.length === 0) {
      get().endBattle('defeat')
      return
    } else if (enemyHeroDead || enemyUnits.length === 0) {
      get().endBattle('victory')
      return
    }

    // 攻击后单位本回合不能再行动（已攻击 + 已移动），自动结束本回合
    setTimeout(() => get().endUnitTurn(), 400)
  },

  // 法师类单位施放技能：对目标及其相邻敌方单位造成 AoE 伤害
  castSkill: (casterId, targetId) => {
    const state = get()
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
        const reduction = u.defense / (u.defense + 25)
        const dmg = Math.floor(skillDamage * (1 - reduction))
        const newHp = u.currentHp - dmg
        totalDamage += dmg
        const dead = newHp <= 0
        if (dead) killedCount++
        const cnt = dead ? 0 : Math.ceil((newHp / u.maxHp) * u.count)
        return { ...u, currentHp: Math.max(0, newHp), count: cnt }
      }
      return u
    })

    newLogs.push(makeLog(
      `闪电链造成共 ${totalDamage} 伤害${killedCount > 0 ? `，消灭 ${killedCount} 个敌方单位` : ''}`,
      caster.side
    ))

    newUnits = newUnits.filter(u => u.count > 0)
    AudioManager.play('attack')

    set({ units: newUnits, logs: newLogs.slice(-30) })

    // 检查英雄阵亡
    const playerHeroDead = !newUnits.some(u => u.side === 'player' && u.isHero) && state.units.some(u => u.side === 'player' && u.isHero)
    const enemyHeroDead = !newUnits.some(u => u.side === 'enemy' && u.isHero) && state.units.some(u => u.side === 'enemy' && u.isHero)
    const playerUnits = newUnits.filter(u => u.side === 'player')
    const enemyUnits = newUnits.filter(u => u.side === 'enemy')
    if (playerHeroDead || playerUnits.length === 0) {
      get().endBattle('defeat')
      return
    } else if (enemyHeroDead || enemyUnits.length === 0) {
      get().endBattle('victory')
      return
    }

    // 施法后单位本回合不能再行动，自动结束
    setTimeout(() => get().endUnitTurn(), 400)
  },

  // 英雄施放技能：消耗法力，对目标及相邻敌人造成大量伤害
  castHeroSkill: (heroUnitId, targetId) => {
    const state = get()
    const hero = state.units.find(u => u.id === heroUnitId)
    const target = state.units.find(u => u.id === targetId)
    if (!hero || !target || !hero.isHero || hero.hasAttacked) return
    if (hero.side === target.side) return
    // 法力不足
    if ((hero.mana || 0) < 5) return

    // 英雄技能范围 4 格
    const range = 4
    const dist = manhattan(hero.position, target.position)
    if (dist > range) return

    // 技能伤害 = 英雄攻击 × 等级 × 1.5
    const skillDamage = Math.floor(hero.attack * (1.5 + (hero.maxMana || 10) * 0.05))

    // 命中目标及相邻敌方单位
    const splashTargets = state.units.filter(u =>
      u.side !== hero.side && manhattan(u.position, target.position) <= 1
    )

    const newLogs = [...state.logs]
    newLogs.push(makeLog(`英雄施放了【神圣审判】！`, hero.side))

    let killedCount = 0
    let totalDamage = 0
    let newUnits = state.units.map(u => {
      if (u.id === heroUnitId) {
        return { ...u, hasAttacked: true, hasMoved: true, mana: Math.max(0, (u.mana || 0) - 5) }
      }
      if (splashTargets.some(t => t.id === u.id)) {
        const reduction = u.defense / (u.defense + 25)
        const dmg = Math.floor(skillDamage * (1 - reduction))
        const newHp = u.currentHp - dmg
        totalDamage += dmg
        const dead = newHp <= 0
        if (dead) killedCount++
        const cnt = dead ? 0 : Math.ceil((newHp / u.maxHp) * u.count)
        return { ...u, currentHp: Math.max(0, newHp), count: cnt }
      }
      return u
    })

    newLogs.push(makeLog(
      `神圣审判造成共 ${totalDamage} 伤害${killedCount > 0 ? `，消灭 ${killedCount} 个敌方单位` : ''}`,
      hero.side
    ))

    newUnits = newUnits.filter(u => u.count > 0)
    AudioManager.play('attack')

    set({ units: newUnits, logs: newLogs.slice(-30) })

    // 检查英雄阵亡
    const playerHeroDead = !newUnits.some(u => u.side === 'player' && u.isHero) && state.units.some(u => u.side === 'player' && u.isHero)
    const enemyHeroDead = !newUnits.some(u => u.side === 'enemy' && u.isHero) && state.units.some(u => u.side === 'enemy' && u.isHero)
    const playerUnits = newUnits.filter(u => u.side === 'player')
    const enemyUnits = newUnits.filter(u => u.side === 'enemy')
    if (playerHeroDead || playerUnits.length === 0) {
      get().endBattle('defeat')
      return
    } else if (enemyHeroDead || enemyUnits.length === 0) {
      get().endBattle('victory')
      return
    }

    setTimeout(() => get().endUnitTurn(), 400)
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
      // 没有敌方单位了，直接结算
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

    set({
      currentTurnIndex: enemyIdx,
      selectedUnit: aliveOrder[enemyIdx],
      units: resetUnits,
      currentTurn: newTurn,
      turnOrder: aliveOrder,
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
    const newUnits = state.units.map(u =>
      u.id === currentUnit?.id ? { ...u, hasMoved: false, hasAttacked: false } : u
    )

    // 当索引回绕时，说明完成了一轮，回合数+1
    const wrapped = nextIndex <= prevIndex
    const newTurn = wrapped ? state.currentTurn + 1 : state.currentTurn

    if (newTurn > state.maxTurns) {
      get().endBattle('draw')
      return
    }

    set({
      currentTurnIndex: nextIndex,
      selectedUnit: state.turnOrder[nextIndex],
      units: newUnits,
      currentTurn: newTurn,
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
    set(state => ({
      battlePhase: 'result',
      result,
      logs: [makeLog(result === 'victory' ? '战斗胜利！' : result === 'defeat' ? '战斗失败...' : '战斗和局', 'system'), ...state.logs].slice(0, 30)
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

    // ===== 可移动范围（绿色高亮 - BFS，受 speed 限制） =====
    // 一旦攻击过就不能再移动
    let movable: Position[] = []
    if (!unit.hasMoved && !unit.hasAttacked) {
      const moveRange = Math.max(1, Math.floor(unit.speed / 2))
      const occupied = new Set(state.units.filter(u => u.id !== unit.id).map(u => `${u.position.x}-${u.position.y}`))
      for (let dy = -moveRange; dy <= moveRange; dy++) {
        for (let dx = -moveRange; dx <= moveRange; dx++) {
          const dist = Math.abs(dx) + Math.abs(dy)
          if (dist === 0 || dist > moveRange) continue
          const nx = unit.position.x + dx
          const ny = unit.position.y + dy
          if (nx < 0 || nx >= GRID_WIDTH || ny < 0 || ny >= GRID_HEIGHT) continue
          if (occupied.has(`${nx}-${ny}`)) continue
          movable.push({ x: nx, y: ny })
        }
      }
    }

    set({
      movableTiles: movable,
      attackRangeTiles: rangeTiles,
      attackableTargetIds: targets.map(t => t.id)
    })
  },

  maybeRunEnemyAI: () => {
    const state = get()
    if (state.battlePhase !== 'combat') return
    const currentId = state.turnOrder[state.currentTurnIndex]
    const unit = state.units.find(u => u.id === currentId)
    if (!unit) return
    // 仅敌方单位自动行动
    if (unit.side !== 'enemy') return

    set({ aiThinking: true })

    setTimeout(() => {
      runEnemyAction(unit.id)
    }, 700)
  }
}))

// 计算单位可攻击的敌方目标（基于兵种攻击范围）
function computeAttackableTargets(units: BattleUnit[], unit: BattleUnit | undefined): BattleUnit[] {
  if (!unit || unit.hasAttacked) return []
  const enemies = units.filter(u => u.side !== unit.side)
  const range = unit.isHero ? 2 : getAttackRange(unit.unitType)
  // 按攻击范围判断（曼哈顿距离 ≤ range）
  return enemies.filter(e => manhattan(e.position, unit.position) <= range)
}

// ========== 敌方 AI 行动实现（移动 + 攻击 + 技能） ==========
function runEnemyAction(unitId: string) {
  const state = useBattleStore.getState()
  const unit = state.units.find(u => u.id === unitId)
  if (!unit) {
    useBattleStore.setState({ aiThinking: false })
    return
  }
  const enemies = state.units.filter(u => u.side === 'player')
  if (enemies.length === 0) {
    useBattleStore.setState({ aiThinking: false })
    return
  }

  // 选择最近的玩家单位作为目标
  let target = enemies[0]
  let minDist = manhattan(unit.position, target.position)
  for (const e of enemies) {
    const d = manhattan(unit.position, e.position)
    if (d < minDist) {
      minDist = d
      target = e
    }
  }

  const attackRange = unit.isHero ? 2 : getAttackRange(unit.unitType)
  const mageUnit = !unit.isHero && isMageUnit(unit.unitType)

  // ===== 1. 敌方英雄单位：50% 概率施放英雄技能 =====
  if (unit.isHero && !unit.hasAttacked && minDist <= 4 && (unit.mana || 0) >= 5 && Math.random() < 0.5) {
    useBattleStore.getState().castHeroSkill(unit.id, target.id)
    useBattleStore.setState({ aiThinking: false })
    return
  }

  // ===== 1b. 法师类单位：35% 概率施放 AoE 技能（优先攻击聚集的敌人） =====
  if (mageUnit && !unit.hasAttacked && minDist <= attackRange && Math.random() < 0.35) {
    // 找到相邻敌方单位最多的目标（最大化 AoE 收益）
    let bestSkillTarget = target
    let bestSplashCount = -1
    for (const e of enemies) {
      const dist = manhattan(unit.position, e.position)
      if (dist > attackRange) continue
      const splash = enemies.filter(x => manhattan(x.position, e.position) <= 1).length
      if (splash > bestSplashCount) {
        bestSplashCount = splash
        bestSkillTarget = e
      }
    }
    useBattleStore.getState().castSkill(unit.id, bestSkillTarget.id)
    useBattleStore.setState({ aiThinking: false })
    return
  }

  // ===== 2. 若目标已在攻击范围内 → 直接攻击 =====
  if (minDist <= attackRange && !unit.hasAttacked) {
    useBattleStore.getState().attackUnit(unit.id, target.id)
    useBattleStore.setState({ aiThinking: false })
    return
  }

  // ===== 3. 不在攻击范围内 → 必须移动靠近目标（核心修复：之前会卡住不动） =====
  if (!unit.hasMoved) {
    const moveRange = Math.max(1, Math.floor(unit.speed / 2))
    const occupied = new Set(state.units.filter(u => u.id !== unit.id).map(u => `${u.position.x}-${u.position.y}`))
    let bestPos: Position | null = null
    let bestScore = -Infinity

    for (let dy = -moveRange; dy <= moveRange; dy++) {
      for (let dx = -moveRange; dx <= moveRange; dx++) {
        const dist = Math.abs(dx) + Math.abs(dy)
        if (dist === 0 || dist > moveRange) continue
        const nx = unit.position.x + dx
        const ny = unit.position.y + dy
        if (nx < 0 || nx >= GRID_WIDTH || ny < 0 || ny >= GRID_HEIGHT) continue
        if (occupied.has(`${nx}-${ny}`)) continue
        // 评分策略：
        // - 能在该位置攻击到敌人（远程/近战都适用）→ 大幅加分
        // - 越靠近最近敌人越好（近战/远程未到射程时都应靠近）
        const distToNearest = Math.min(...enemies.map(e => manhattan(e.position, { x: nx, y: ny })))
        const canHitFromHere = enemies.some(e => manhattan(e.position, { x: nx, y: ny }) <= attackRange) ? 100 : 0
        // 距离越小得分越高（用负数让距离近的得分高）
        const score = canHitFromHere - distToNearest
        if (score > bestScore) {
          bestScore = score
          bestPos = { x: nx, y: ny }
        }
      }
    }

    if (bestPos) {
      useBattleStore.getState().moveUnit(unit.id, bestPos)
      // 移动后尝试攻击
      setTimeout(() => {
        const s2 = useBattleStore.getState()
        const u2 = s2.units.find(u => u.id === unitId)
        if (u2 && !u2.hasAttacked) {
          // 找最近且在攻击范围内的敌人
          const enemies2 = s2.units.filter(u => u.side === 'player')
          let t2: BattleUnit | null = null
          let md2 = Infinity
          for (const e of enemies2) {
            const d = manhattan(u2.position, e.position)
            if (d <= attackRange && d < md2) {
              md2 = d
              t2 = e
            }
          }
          if (t2) {
            useBattleStore.getState().attackUnit(unitId, t2.id)
          } else {
            useBattleStore.getState().endUnitTurn()
          }
        } else {
          // 已经攻击过或单位不存在，结束回合
          useBattleStore.getState().endUnitTurn()
        }
        useBattleStore.setState({ aiThinking: false })
      }, 350)
      return
    }
  }

  // ===== 4. 无法移动或移动后仍无法攻击 → 结束本回合 =====
  // 若已移动但没攻击，再检查一次能否攻击
  if (!unit.hasAttacked) {
    const enemies2 = state.units.filter(u => u.side === 'player')
    let t2: BattleUnit | null = null
    let md2 = Infinity
    for (const e of enemies2) {
      const d = manhattan(unit.position, e.position)
      if (d <= attackRange && d < md2) {
        md2 = d
        t2 = e
      }
    }
    if (t2) {
      useBattleStore.getState().attackUnit(unitId, t2.id)
    } else {
      useBattleStore.getState().endUnitTurn()
    }
  } else {
    useBattleStore.getState().endUnitTurn()
  }
  useBattleStore.setState({ aiThinking: false })
}

export { GRID_WIDTH, GRID_HEIGHT, isRanged }
