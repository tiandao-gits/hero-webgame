import { create } from 'zustand'
import { BattleUnit, Position, HeroSkill } from '../types/game'
import { UNIT_CONFIGS, getAttackRange, isMageUnit, getAttackRangeClass } from '../game/config/units'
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
  critRate?: number
  critDamage?: number
  skills?: HeroSkill[]
}

interface BattleState {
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

  // Actions
  initBattle: (playerArmy: any[], enemyArmy: any[], playerHero?: HeroBattleData | null, enemyHero?: HeroBattleData | null, bossUnitTypes?: string[]) => void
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
  endBattle: (result: 'victory' | 'defeat' | 'draw' | 'retreat') => void
  // 计算当前单位的可移动范围、攻击范围和可攻击目标
  computeRangeForCurrent: () => void
  // 敌方 AI 自动行动（移动 + 攻击 + 技能）
  maybeRunEnemyAI: () => void
  // 切换自动/手动战斗
  toggleAutoBattle: () => void
}

const GRID_WIDTH = 11
const GRID_HEIGHT = 9

// 远程兵种判断：攻击范围 > 1 视为远程
function isRanged(unitType: string): boolean {
  return getAttackRange(unitType) > 1
}

// ===== 近战冲锋能力 =====
// 近战单位（攻击范围=1）在战斗第一回合获得 +2 移动范围，用于快速接近远程单位
// 缩小近战 vs 远程的机动性差距
function getMoveRange(unit: BattleUnit, currentTurn: number): number {
  const baseRange = Math.max(1, Math.floor(unit.speed / 2))
  if (currentTurn === 1 && !unit.isHero && getAttackRangeClass(unit.unitType) === 'melee') {
    return baseRange + 2
  }
  return baseRange
}

// ===== Boss 机制辅助函数 =====

// 检查所有 Boss 单位是否需要触发狂暴（HP < 50% 且尚未狂暴）
// 返回更新后的 units 数组
function checkBossEnrage(units: BattleUnit[], logs: { id: string; message: string; side: 'player' | 'enemy' | 'system' }[]): BattleUnit[] {
  let changed = false
  const newUnits = units.map(u => {
    if (u.isBoss && !u.enraged && u.currentHp > 0 && u.currentHp <= u.maxHp * 0.5) {
      changed = true
      const bossName = UNIT_CONFIGS[u.unitType]?.name || u.unitType
      logs.push(makeLog(`🔥 ${bossName} 进入狂暴状态！攻击力 +50%，速度 +2！`, 'system'))
      return { ...u, enraged: true, attack: Math.floor(u.attack * 1.5), speed: u.speed + 2 }
    }
    return u
  })
  return changed ? newUnits : units
}

// Boss 召唤小怪：每个回合开始时，Boss 有 30% 概率召唤 1 组小怪
// 返回 { units, logs, summoned } - 新增的单位会追加到 units 末尾
function bossSummonMinions(units: BattleUnit[], currentTurn: number): { units: BattleUnit[]; summoned: boolean; logMsg: string | null } {
  const boss = units.find(u => u.isBoss && u.side === 'enemy' && u.currentHp > 0)
  if (!boss) return { units, summoned: false, logMsg: null }
  // 每 2 回合才有机会召唤一次，且场上敌方单位不超过 8 个
  if (currentTurn % 2 !== 0) return { units, summoned: false, logMsg: null }
  if (units.filter(u => u.side === 'enemy' && u.currentHp > 0).length >= 8) return { units, summoned: false, logMsg: null }
  // 30% 概率召唤
  if (Math.random() > 0.3) return { units, summoned: false, logMsg: null }

  // 召唤的小怪类型（弱小怪物）
  const minionTypes = ['Goblin', 'Skeleton', 'Wolf', 'Spider']
  const minionType = minionTypes[Math.floor(Math.random() * minionTypes.length)]
  const minionCount = 3 + Math.floor(Math.random() * 5) // 3~7 只
  const config = UNIT_CONFIGS[minionType] || UNIT_CONFIGS.Goblin

  // 找一个空位（Boss 附近 2 格内）
  const occupied = new Set(units.map(u => `${u.position.x}-${u.position.y}`))
  let summonPos: Position | null = null
  for (let dy = -2; dy <= 2 && !summonPos; dy++) {
    for (let dx = -2; dx <= 2 && !summonPos; dx++) {
      const nx = boss.position.x + dx
      const ny = boss.position.y + dy
      if (nx < 0 || nx >= GRID_WIDTH || ny < 0 || ny >= GRID_HEIGHT) continue
      if (Math.abs(dx) + Math.abs(dy) === 0) continue
      if (!occupied.has(`${nx}-${ny}`)) {
        summonPos = { x: nx, y: ny }
      }
    }
  }
  if (!summonPos) return { units, summoned: false, logMsg: null }

  const minion: BattleUnit = {
    id: `enemy_${minionType}_summon_${Math.random().toString(36).slice(2, 7)}`,
    unitType: minionType,
    count: minionCount,
    currentHp: config.hp * minionCount,
    maxHp: config.hp * minionCount,
    attack: config.attack,
    defense: config.defense,
    speed: config.speed,
    position: summonPos,
    side: 'enemy',
    hasMoved: false,
    hasAttacked: false
  }

  const bossName = UNIT_CONFIGS[boss.unitType]?.name || boss.unitType
  const minionName = config.name || minionType
  return {
    units: [...units, minion],
    summoned: true,
    logMsg: `召唤！${bossName} 召唤了 ${minionCount} 个 ${minionName}！`
  }
}

// ===== 英雄等级 & 技能对部队的加成 =====
// 英雄等级越高，部队获得攻防百分比加成，最高不超过 10%
// 公式: bonus = min(0.10, heroLevel * 0.01)
// 技能加成: offense Lv N → 攻击力 ×(1 + N*0.10)，defense Lv N → 防御力 ×(1 + N*0.10)
function computeHeroTroopBonus(heroLevel: number, heroSkills?: HeroSkill[]): { atkMult: number; defMult: number } {
  // 英雄等级加成（最高 10%）
  const levelBonus = Math.min(0.10, heroLevel * 0.01)
  let atkMult = 1 + levelBonus
  let defMult = 1 + levelBonus

  // 技能加成
  if (heroSkills) {
    const offense = heroSkills.find(s => s.id === 'offense')
    const defenseSkill = heroSkills.find(s => s.id === 'defense')
    if (offense && offense.level > 0) atkMult *= 1 + offense.level * 0.10
    if (defenseSkill && defenseSkill.level > 0) defMult *= 1 + defenseSkill.level * 0.10
  }
  return { atkMult, defMult }
}

// 创建战斗单位
// heroLevel / heroSkills: 英雄等级和技能，用于对部队施加攻防加成（仅玩家方）
const createBattleUnit = (
  unitType: string,
  count: number,
  position: Position,
  side: 'player' | 'enemy',
  heroLevel?: number,
  heroSkills?: HeroSkill[]
): BattleUnit => {
  const config = UNIT_CONFIGS[unitType] || UNIT_CONFIGS.Goblin
  let attack = config.attack
  let defense = config.defense

  // 玩家方部队享受英雄等级 & 技能加成
  if (side === 'player' && heroLevel && heroLevel > 0) {
    const { atkMult, defMult } = computeHeroTroopBonus(heroLevel, heroSkills)
    attack = Math.round(attack * atkMult)
    defense = Math.round(defense * defMult)
  }

  return {
    id: `${side}_${unitType}_${Math.random().toString(36).slice(2, 7)}`,
    unitType,
    count,
    currentHp: config.hp * count,
    maxHp: config.hp * count,
    attack,
    defense,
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
autoBattle: false,

  initBattle: (playerArmy, enemyArmy, playerHero = null, enemyHero = null, bossUnitTypes) => {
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
        critDamage: playerHero.critDamage || 1.5
      })
    }

    // 创建玩家普通单位（左侧，x=0；y 按 slot 数量均匀分布到 9 行，避开英雄位置 y=0）
    const playerStartY = playerHero ? 1 : 0
    playerArmy.forEach((slot, index) => {
      const totalSlots = playerArmy.length
      const y = totalSlots === 1
        ? Math.floor(GRID_HEIGHT / 2)
        : Math.floor(playerStartY + (index * (GRID_HEIGHT - 1 - playerStartY)) / (totalSlots - 1))
      const unit = createBattleUnit(slot.unitType, slot.count, { x: 0, y }, 'player', playerHero?.level, playerHero?.skills)
      playerUnits.push(unit)
    })

    // 创建敌方英雄单位（右侧后排，x=GRID_WIDTH-1, y=0）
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
        position: { x: GRID_WIDTH - 1, y: 0 },
        side: 'enemy',
        hasMoved: false,
        hasAttacked: false,
        isHero: true,
        heroId: enemyHero.id,
        mana: enemyHero.mana,
        maxMana: enemyHero.maxMana,
        critRate: enemyHero.critRate || 0,
        critDamage: enemyHero.critDamage || 1.5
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
      // 标记 Boss 单位
      if (bossUnitTypes && bossUnitTypes.includes(slot.unitType)) {
        unit.isBoss = true
      }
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
      autoBattle: false,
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
    if (state.battlePhase !== 'combat') return  // 战斗已结束，拒绝操作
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
    const targetDead = newTargetHp <= 0
    const newCount = targetDead ? 0 : Math.ceil((newTargetHp / target.maxHp) * target.count)

    const attackerName = attacker.isHero ? '英雄' : (UNIT_CONFIGS[attacker.unitType]?.name || attacker.unitType)
    const targetName = target.isHero ? '敌方英雄' : (UNIT_CONFIGS[target.unitType]?.name || target.unitType)
    const newLogs = [...state.logs]
    newLogs.push(makeLog(
      `${attackerName}（${attacker.count}）攻击 ${targetName}，造成 ${damage} 伤害${isCrit ? '（暴击！）' : ''}${targetDead ? '并将其消灭！' : ''}`,
      attacker.side
    ))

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
        const splashDead = splashHp <= 0
        const splashCount = splashDead ? 0 : Math.ceil((splashHp / u.maxHp) * u.count)
        return { ...u, currentHp: splashHp, count: splashCount }
      }
      if (u.id === attackerId) {
        return { ...u, hasAttacked: true, hasMoved: true }
      }
      return u
    })

    // ===== Boss 狂暴检查：Boss 受到伤害后 HP < 50% 时触发狂暴 =====
    newUnits = checkBossEnrage(newUnits, newLogs)

    // 移除死亡单位
    newUnits = newUnits.filter(u => u.count > 0)

    AudioManager.play('attack')

    set({ units: newUnits, logs: newLogs.slice(-30) })

    // 检查战斗结束（英雄阵亡 → 失败/胜利）
    const playerHeroDead = !newUnits.some(u => u.side === 'player' && u.isHero) && state.units.some(u => u.side === 'player' && u.isHero)
    const enemyHeroDead = !newUnits.some(u => u.side === 'enemy' && u.isHero) && state.units.some(u => u.side === 'enemy' && u.isHero)
    const playerUnits = newUnits.filter(u => u.side === 'player')
    const enemyUnits = newUnits.filter(u => u.side === 'enemy')

    // 先检查敌方是否全灭（优先判定胜利，避免英雄同回合阵亡被误判为失败）
    if (enemyHeroDead || enemyUnits.length === 0) {
      get().endBattle('victory')
      return
    }
    if (playerHeroDead || playerUnits.length === 0) {
      get().endBattle('defeat')
      return
    }

    // 攻击后单位本回合不能再行动（已攻击 + 已移动），自动结束本回合
    setTimeout(() => get().endUnitTurn(), 400)
  },

  // 法师类单位施放技能：对目标及其相邻敌方单位造成 AoE 伤害
castSkill: (casterId, targetId) => {
const state = get()
if (state.battlePhase !== 'combat') return  // 战斗已结束，拒绝操作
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

    // ===== Boss 狂暴检查（法师技能伤害也可能触发） =====
    newUnits = checkBossEnrage(newUnits, newLogs)

    AudioManager.play('attack')

    set({ units: newUnits, logs: newLogs.slice(-30) })

    // 检查英雄阵亡
    const playerHeroDead = !newUnits.some(u => u.side === 'player' && u.isHero) && state.units.some(u => u.side === 'player' && u.isHero)
    const enemyHeroDead = !newUnits.some(u => u.side === 'enemy' && u.isHero) && state.units.some(u => u.side === 'enemy' && u.isHero)
    const playerUnits = newUnits.filter(u => u.side === 'player')
    const enemyUnits = newUnits.filter(u => u.side === 'enemy')
    // 先检查敌方是否全灭（优先判定胜利）
    if (enemyHeroDead || enemyUnits.length === 0) {
      get().endBattle('victory')
      return
    }
    if (playerHeroDead || playerUnits.length === 0) {
      get().endBattle('defeat')
      return
    }

    // 施法后单位本回合不能再行动，自动结束
    setTimeout(() => get().endUnitTurn(), 400)
  },

  // 英雄施放技能：消耗法力，对目标及相邻敌人造成大量伤害
castHeroSkill: (heroUnitId, targetId) => {
const state = get()
if (state.battlePhase !== 'combat') return  // 战斗已结束，拒绝操作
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
        const reduction = u.defense / (u.defense + 20)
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

    // ===== Boss 狂暴检查（英雄技能伤害也可能触发） =====
    newUnits = checkBossEnrage(newUnits, newLogs)

    AudioManager.play('attack')

    set({ units: newUnits, logs: newLogs.slice(-30) })

    // 检查英雄阵亡
    const playerHeroDead = !newUnits.some(u => u.side === 'player' && u.isHero) && state.units.some(u => u.side === 'player' && u.isHero)
    const enemyHeroDead = !newUnits.some(u => u.side === 'enemy' && u.isHero) && state.units.some(u => u.side === 'enemy' && u.isHero)
    const playerUnits = newUnits.filter(u => u.side === 'player')
    const enemyUnits = newUnits.filter(u => u.side === 'enemy')
    // 先检查敌方是否全灭（优先判定胜利）
    if (enemyHeroDead || enemyUnits.length === 0) {
      get().endBattle('victory')
      return
    }
    if (playerHeroDead || playerUnits.length === 0) {
      get().endBattle('defeat')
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

    // ===== Boss 召唤小怪：每轮回合开始时有概率触发 =====
    let newTurnOrder = state.turnOrder
    const newLogs = [...state.logs]
    if (wrapped) {
      const summonResult = bossSummonMinions(newUnits, newTurn)
      if (summonResult.summoned && summonResult.logMsg) {
        newUnits = summonResult.units
        // 将召唤的小怪加入行动顺序末尾
        const summonedId = newUnits[newUnits.length - 1].id
        newTurnOrder = [...newTurnOrder, summonedId]
        newLogs.push(makeLog(summonResult.logMsg, 'enemy'))
      }
    }

    set({
      currentTurnIndex: nextIndex,
      selectedUnit: state.turnOrder[nextIndex],
      units: newUnits,
      currentTurn: newTurn,
      turnOrder: newTurnOrder,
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

    // ===== 可移动范围（绿色高亮 - BFS，受 speed 限制） =====
    // 一旦攻击过就不能再移动
    let movable: Position[] = []
    if (!unit.hasMoved && !unit.hasAttacked) {
      const moveRange = getMoveRange(unit, state.currentTurn)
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

// 计算单位可攻击的敌方目标（基于兵种攻击范围）
function computeAttackableTargets(units: BattleUnit[], unit: BattleUnit | undefined): BattleUnit[] {
  if (!unit || unit.hasAttacked) return []
  const enemies = units.filter(u => u.side !== unit.side)
  const range = unit.isHero ? 2 : getAttackRange(unit.unitType)
  // 按攻击范围判断（曼哈顿距离 ≤ range）
  return enemies.filter(e => manhattan(e.position, unit.position) <= range)
}

// ========== AI 自动行动实现（移动 + 攻击 + 技能，敌方/自动模式玩家通用） ==========

// 判断单位是否为近战（攻击范围<=1）
function isMeleeUnit(unit: BattleUnit): boolean {
  if (unit.isHero) return true
  return getAttackRange(unit.unitType) <= 1
}

// 统计友方前排肉盾数量（近战且在前方）
function countFrontlineAllies(unit: BattleUnit, allUnits: BattleUnit[]): number {
  return allUnits.filter(u =>
    u.side === unit.side &&
    u.id !== unit.id &&
    !u.isHero &&
    isMeleeUnit(u) &&
    u.currentHp > 0
  ).length
}

// 判断单位是否处于危险位置（被多个敌人包围）
function isInDanger(unit: BattleUnit, enemies: BattleUnit[]): boolean {
  const adjacentEnemies = enemies.filter(e => manhattan(e.position, unit.position) <= 1)
  return adjacentEnemies.length >= 2
}

// ===== 战术辅助：基于 x 轴的"前进度"判断前后 =====
// 战场布局：玩家方在左(x=0)，敌方在右(x=GRID_WIDTH-1)
// 前进度越大 = 越靠前（越接近敌方）
// 注意：必须用 x 轴判断，不能用曼哈顿距离，否则 y 轴偏移会严重干扰前后判断

// 获取单位的前进度（越大越靠前）
function getForwardness(unit: BattleUnit): number {
  return unit.side === 'player' ? unit.position.x : (GRID_WIDTH - 1 - unit.position.x)
}
// 获取某个候选位置的前进度（针对指定阵营）
function getPosForwardness(pos: Position, side: 'player' | 'enemy'): number {
  return side === 'player' ? pos.x : (GRID_WIDTH - 1 - pos.x)
}

// 获取友方近战单位中"最靠前"的前进度（即前线推进位置）
// 返回 -1 表示没有近战单位
function getFrontlineForwardness(allies: BattleUnit[]): number {
  const meleeAllies = allies.filter(a => !a.isHero && isMeleeUnit(a) && a.currentHp > 0)
  if (meleeAllies.length === 0) return -1
  return Math.max(...meleeAllies.map(a => getForwardness(a)))
}

// 获取友方远程单位中"最靠后"的前进度（远程应待在后方）
// 返回 -1 表示没有远程单位
function getRearRangedForwardness(allies: BattleUnit[]): number {
  const rangedAllies = allies.filter(a => !a.isHero && !isMeleeUnit(a) && a.currentHp > 0)
  if (rangedAllies.length === 0) return -1
  return Math.min(...rangedAllies.map(a => getForwardness(a)))
}

// 选择移动/攻击目标：敌方优先玩家英雄，玩家选最近且有威胁的敌人
function selectTarget(unit: BattleUnit, enemies: BattleUnit[], allUnits: BattleUnit[], currentTurn: number): { target: BattleUnit; minDist: number } {
  const enemyHero = enemies.find(e => e.isHero)
  // 敌方单位且玩家英雄存在 → 优先锁定英雄（在可触及范围内）
  if (unit.side === 'enemy' && enemyHero) {
    const heroDist = manhattan(unit.position, enemyHero.position)
    const moveRange = getMoveRange(unit, currentTurn)
    const attackRange = unit.isHero ? 2 : getAttackRange(unit.unitType)
    if (heroDist <= moveRange + attackRange + 2) {
      return { target: enemyHero, minDist: heroDist }
    }
  }
  // 否则选最近敌人
  let target = enemies[0]
  let minDist = manhattan(unit.position, target.position)
  for (const e of enemies) {
    const d = manhattan(unit.position, e.position)
    if (d < minDist) {
      minDist = d
      target = e
    }
  }
  void allUnits
  return { target, minDist }
}

// 在攻击范围内选择最佳目标
function selectAttackTarget(unit: BattleUnit, enemies: BattleUnit[], attackRange: number): BattleUnit | null {
  const inRange = enemies.filter(e => manhattan(unit.position, e.position) <= attackRange)
  if (inRange.length === 0) return null
  // 敌方优先打英雄
  if (unit.side === 'enemy') {
    const hero = inRange.find(e => e.isHero)
    if (hero) return hero
  }
  // 玩家优先打敌方英雄（如果可触及且血量不高）
  if (unit.side === 'player') {
    const enemyHero = inRange.find(e => e.isHero)
    if (enemyHero && enemyHero.currentHp <= enemyHero.maxHp * 0.5) return enemyHero
  }
  // 否则选血量最低的（更容易击杀）
  return inRange.sort((a, b) => a.currentHp - b.currentHp)[0]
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
  const enemies = state.units.filter(u => u.side !== unit.side && u.currentHp > 0)
  const allies = state.units.filter(u => u.side === unit.side && u.id !== unit.id && u.currentHp > 0)
  if (enemies.length === 0) {
    useBattleStore.setState({ aiThinking: false })
    return
  }

  const attackRange = unit.isHero ? 2 : getAttackRange(unit.unitType)
  const mageUnit = !unit.isHero && isMageUnit(unit.unitType)
  const ranged = !unit.isHero && isRanged(unit.unitType)
  const melee = isMeleeUnit(unit)
  const frontlineAllies = countFrontlineAllies(unit, state.units)
  const inDanger = isInDanger(unit, enemies)

    const { target, minDist } = selectTarget(unit, enemies, state.units, state.currentTurn)

  // ====================================================================
  // 英雄通用战术（玩家 & 敌方均适用）：
  //   - 有近战单位时：英雄绝不越过最前方近战单位的前进度
  //   - 无近战单位时：英雄比远程单位稍微靠前（1-2格），充当临时前排
  //   - 被围攻时：原地待命或后撤
  //   - 技能施放：玩家英雄100%释放，敌方英雄50%概率释放
  // ====================================================================
  if (unit.isHero) {
    // 1. 有法力且敌人在技能范围内 → 施放英雄技能
    //    玩家英雄必定释放；敌方英雄50%概率释放（保留一定随机性）
    const skillCastChance = unit.side === 'player' ? 1.0 : 0.5
    if (!unit.hasAttacked && minDist <= 4 && (unit.mana || 0) >= 5 && Math.random() < skillCastChance) {
      useBattleStore.getState().castHeroSkill(unit.id, target.id)
      useBattleStore.setState({ aiThinking: false })
      return
    }
    // 2. 敌人在攻击范围内 → 原地攻击
    if (!unit.hasAttacked) {
      const atkTarget = selectAttackTarget(unit, enemies, attackRange)
      if (atkTarget) {
        useBattleStore.getState().attackUnit(unit.id, atkTarget.id)
        useBattleStore.setState({ aiThinking: false })
        return
      }
    }
    // 3. 敌人不在范围内 → 移动策略（带前线保护，双方通用）
    if (!unit.hasMoved && !inDanger && minDist > attackRange) {
      const moveRange = getMoveRange(unit, state.currentTurn)
      const occupied = new Set(state.units.filter(u => u.id !== unit.id).map(u => `${u.position.x}-${u.position.y}`))
      let bestPos: Position | null = null
      let bestScore = -Infinity

      // 基于x轴的前进度判断前后（不受y轴干扰，对双方阵营均正确）
      const frontlineFwd = getFrontlineForwardness(allies)   // 最前近战的前进度
      const rearRangedFwd = getRearRangedForwardness(allies) // 最靠后远程的前进度
      const hasMeleeAllies = frontlineAllies > 0

      for (let dy = -moveRange; dy <= moveRange; dy++) {
        for (let dx = -moveRange; dx <= moveRange; dx++) {
          const dist = Math.abs(dx) + Math.abs(dy)
          if (dist === 0 || dist > moveRange) continue
          const nx = unit.position.x + dx
          const ny = unit.position.y + dy
          if (nx < 0 || nx >= GRID_WIDTH || ny < 0 || ny >= GRID_HEIGHT) continue
          if (occupied.has(`${nx}-${ny}`)) continue

          const candidateFwd = getPosForwardness({ x: nx, y: ny }, unit.side)

          if (hasMeleeAllies && frontlineFwd >= 0) {
            // ★ 有近战单位：英雄的前进度绝不能超过最前方的近战单位
            if (candidateFwd > frontlineFwd) continue
          } else if (rearRangedFwd >= 0) {
            // ★ 无近战但有远程：英雄比最靠后的远程稍微靠前(前进度多1~2)，充当临时前排
            if (candidateFwd > rearRangedFwd + 2) continue  // 不能太靠前
            if (candidateFwd < rearRangedFwd) continue       // 不能比远程还靠后
          }

          // 评分：能攻击到敌人 > 靠近目标(曼哈顿距离仅用于评分倾向)
          const canHit = enemies.some(e => manhattan(e.position, { x: nx, y: ny }) <= attackRange) ? 100 : 0
          const myDistFromTarget = manhattan({ x: nx, y: ny }, target.position)
          const score = canHit - myDistFromTarget * 0.5
          if (score > bestScore) {
            bestScore = score
            bestPos = { x: nx, y: ny }
          }
        }
      }

      if (bestPos) {
        useBattleStore.getState().moveUnit(unit.id, bestPos)
        setTimeout(() => {
          const s2 = useBattleStore.getState()
          const u2 = s2.units.find(u => u.id === unitId)
          if (u2 && !u2.hasAttacked) {
            const enemies2 = s2.units.filter(u => u.side !== u2!.side && u.currentHp > 0)
            const atkTarget2 = selectAttackTarget(u2, enemies2, attackRange)
            if (atkTarget2) {
              useBattleStore.getState().attackUnit(unitId, atkTarget2.id)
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
  // 法师类单位：35% 概率施放 AoE 技能（优先攻击聚集的敌人）
  // ====================================================================
  if (mageUnit && !unit.hasAttacked && minDist <= attackRange && Math.random() < 0.35) {
    let bestSkillTarget = target
    let bestSplashCount = -1
    for (const e of enemies) {
      const dist = manhattan(unit.position, e.position)
      if (dist > attackRange) continue
      const splash = enemies.filter(x => manhattan(x.position, e.position) <= 1).length
      const heroBonus = (unit.side === 'enemy' && e.isHero) ? 10 : 0
      const score = splash + heroBonus
      if (score > bestSplashCount) {
        bestSplashCount = score
        bestSkillTarget = e
      }
    }
    useBattleStore.getState().castSkill(unit.id, bestSkillTarget.id)
    useBattleStore.setState({ aiThinking: false })
    return
  }

  // ====================================================================
  // 攻击范围内 → 直接攻击（优先英雄/低血量）
  // ====================================================================
  if (!unit.hasAttacked) {
    const atkTarget = selectAttackTarget(unit, enemies, attackRange)
    if (atkTarget) {
      useBattleStore.getState().attackUnit(unit.id, atkTarget.id)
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
    const moveRange = getMoveRange(unit, state.currentTurn)
    const occupied = new Set(state.units.filter(u => u.id !== unit.id).map(u => `${u.position.x}-${u.position.y}`))
    let bestPos: Position | null = null
    let bestScore = -Infinity

    // 基于 x 轴的前进度（不受 y 轴干扰，准确判断前后）
    const frontlineFwd = getFrontlineForwardness(allies)  // 最前近战的前进度

    for (let dy = -moveRange; dy <= moveRange; dy++) {
      for (let dx = -moveRange; dx <= moveRange; dx++) {
        const dist = Math.abs(dx) + Math.abs(dy)
        if (dist === 0 || dist > moveRange) continue
        const nx = unit.position.x + dx
        const ny = unit.position.y + dy
        if (nx < 0 || nx >= GRID_WIDTH || ny < 0 || ny >= GRID_HEIGHT) continue
        if (occupied.has(`${nx}-${ny}`)) continue

        const candidateFwd = getPosForwardness({ x: nx, y: ny }, unit.side)
        const distToTarget = manhattan(target.position, { x: nx, y: ny })
        const canHitFromHere = enemies.some(e => manhattan(e.position, { x: nx, y: ny }) <= attackRange)

        // ★ 核心修复：等权 x/y 距离 + 对角线奖励 + 交替方向策略
        // 解决问题：单位只沿 x 轴走，不产生 y 轴偏移
        const dxToTarget = Math.abs(target.position.x - nx)
        const dyToTarget = Math.abs(target.position.y - ny)
        const curDx = Math.abs(target.position.x - unit.position.x)  // 当前位置 x 距离
        const curDy = Math.abs(target.position.y - unit.position.y)  // 当前位置 y 距离

        // 基础分：能攻击到敌人 +60（最高优先级）
        let score = canHitFromHere ? 60 : 0
        // 等权 x/y 距离引力（不偏向 x，避免只走 x 轴）
        score -= dxToTarget * 7
        score -= dyToTarget * 7

        // ★ 对角线移动奖励（moveRange>=2 有效）：同时改变 x 和 y 的位置大幅加分
        // 让单位走对角线直线而非 L 形
        if (dx !== 0 && dy !== 0) score += 12

        // ★ 交替方向策略（moveRange=1 时关键）：基于位置奇偶性交替走 x/y
        // 防止低速单位只走一个方向，走阶梯形路径接近斜方向目标
        if (curDx > 0 && curDy > 0) {
          const shouldWalkY = (unit.position.x + unit.position.y) % 2 === 0
          if (shouldWalkY) {
            if (dy !== 0) score += 8  // 本回合优先 y 方向
          } else {
            if (dx !== 0) score += 8  // 本回合优先 x 方向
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

        if (score > bestScore) {
          bestScore = score
          bestPos = { x: nx, y: ny }
        }
      }
    }

    if (bestPos) {
      useBattleStore.getState().moveUnit(unit.id, bestPos)
      setTimeout(() => {
        const s2 = useBattleStore.getState()
        const u2 = s2.units.find(u => u.id === unitId)
        if (u2 && !u2.hasAttacked) {
          const enemies2 = s2.units.filter(u => u.side !== u2!.side && u.currentHp > 0)
          const atkTarget2 = selectAttackTarget(u2, enemies2, attackRange)
          if (atkTarget2) {
            useBattleStore.getState().attackUnit(unitId, atkTarget2.id)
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
    const atkTarget = selectAttackTarget(unit, enemies, attackRange)
    if (atkTarget) {
      useBattleStore.getState().attackUnit(unitId, atkTarget.id)
    } else {
      useBattleStore.getState().endUnitTurn()
    }
  } else {
    useBattleStore.getState().endUnitTurn()
  }
  useBattleStore.setState({ aiThinking: false })
}

export { GRID_WIDTH, GRID_HEIGHT, isRanged }
