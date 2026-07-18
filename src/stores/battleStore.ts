import { create } from 'zustand'
import { BattleUnit, Position, HeroSkill, BattleType, BattleRegion, SiegeStructure, BattleObstacle, Castle } from '../types/game'
import { UNIT_CONFIGS, getAttackRange, isMageUnit, getAttackRangeClass } from '../game/config/units'
import { SKILL_CONFIGS } from '../game/config/skills'
import { AudioManager } from '../game/audio/AudioManager'
import { ui } from './uiStore'
import { useGameStore } from './gameStore'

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

// ===== 战斗初始化配置（统一 initBattle 入参） =====
interface BattleInitConfig {
  playerArmy: { unitType: string; count: number }[]
  enemyArmy: { unitType: string; count: number }[]
  playerHero?: HeroBattleData | null
  enemyHero?: HeroBattleData | null
  bossUnitTypes?: string[]
  // 战斗类型：默认 'field'
  battleType?: BattleType
  // 野战区域配色（field 时必填，默认 'grass'）
  region?: BattleRegion
  // 攻城战防守方（siege 时必填，默认 'enemy'）
  defenderSide?: 'player' | 'enemy'
  // 攻城战目标城堡（siege 时必填，用于派生城墙/城门 HP 和防御）
  castle?: Castle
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
  // 1v1残血追击僵局连续回合数（达到5时AI自动撤退）
  stalemateRounds: number
  // ===== 双地图系统字段 =====
  // 战斗类型：野战 / 攻城战
  battleType: BattleType
  // 野战区域配色
  region: BattleRegion
  // 野战装饰障碍物（不阻挡移动，仅视觉）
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

// ===== 1v1 残血追击僵局检测 =====
// 检测条件：双方各仅剩 1 个存活单位、双方均为残血（HP < 30%）、双方均无法触及对方（距离 > 移动范围 + 攻击范围）
// 返回 true 表示应触发 AI 撤退
function checkStalemate(units: BattleUnit[], currentTurn: number, prevStalemate: number): { shouldRetreat: boolean; newStalemate: number } {
  const alive = units.filter(u => u.currentHp > 0)
  if (alive.length !== 2) return { shouldRetreat: false, newStalemate: 0 }

  const playerUnit = alive.find(u => u.side === 'player')
  const enemyUnit = alive.find(u => u.side === 'enemy')
  if (!playerUnit || !enemyUnit) return { shouldRetreat: false, newStalemate: 0 }

  // 残血判断：HP <= 30%
  const playerLowHp = playerUnit.currentHp <= playerUnit.maxHp * 0.3
  const enemyLowHp = enemyUnit.currentHp <= enemyUnit.maxHp * 0.3
  if (!playerLowHp || !enemyLowHp) return { shouldRetreat: false, newStalemate: 0 }

  // 双方均无法触及对方（距离 > 移动范围 + 攻击范围）
  const dist = manhattan(playerUnit.position, enemyUnit.position)
  const playerReach = getMoveRange(playerUnit, currentTurn) + (playerUnit.isHero ? 2 : getAttackRange(playerUnit.unitType))
  const enemyReach = getMoveRange(enemyUnit, currentTurn) + (enemyUnit.isHero ? 2 : getAttackRange(enemyUnit.unitType))
  if (dist <= playerReach || dist <= enemyReach) return { shouldRetreat: false, newStalemate: 0 }

  // 满足所有僵局条件
  const newStalemate = prevStalemate + 1
  return { shouldRetreat: newStalemate >= 5, newStalemate }
}

// ===== 玩家追逐僵局检测 =====
// 检测条件：场上仅剩 1 个玩家英雄单位（无其他玩家部队） + 玩家英雄与所有敌人均无法触及对方
// （即玩家英雄一直躲避敌人追逐、敌人也追不上）
// 持续 5 回合 → 系统强制 100% 成功撤退
function checkPlayerStalemate(units: BattleUnit[], currentTurn: number, prevStalemate: number): { shouldRetreat: boolean; newStalemate: number } {
  const alive = units.filter(u => u.currentHp > 0)
  // 玩家方仅剩 1 个存活单位，且必须是英雄
  const playerAlive = alive.filter(u => u.side === 'player')
  if (playerAlive.length !== 1 || !playerAlive[0].isHero) {
    return { shouldRetreat: false, newStalemate: 0 }
  }
  const playerHero = playerAlive[0]
  // 至少有 1 个敌人存活
  const enemies = alive.filter(u => u.side === 'enemy')
  if (enemies.length === 0) return { shouldRetreat: false, newStalemate: 0 }

  // 玩家英雄的触及范围
  const playerReach = getMoveRange(playerHero, currentTurn) + (playerHero.isHero ? 2 : getAttackRange(playerHero.unitType))
  let playerCanReachEnemy = false
  let enemyCanReachPlayer = false
  for (const e of enemies) {
    const dist = manhattan(playerHero.position, e.position)
    if (dist <= playerReach) playerCanReachEnemy = true
    const enemyReach = getMoveRange(e, currentTurn) + (e.isHero ? 2 : getAttackRange(e.unitType))
    if (dist <= enemyReach) enemyCanReachPlayer = true
  }
  // 互相无法触及 → 处于躲避追逐状态
  if (playerCanReachEnemy || enemyCanReachPlayer) {
    return { shouldRetreat: false, newStalemate: 0 }
  }

  // 满足僵局条件：累计回合数
  const newStalemate = prevStalemate + 1
  return { shouldRetreat: newStalemate >= 5, newStalemate }
}

// ===== 双地图系统辅助函数 =====

// 野战障碍物生成：随机放置 6-10 个装饰物，不阻挡移动（纯视觉）
// 障碍物类型根据区域地形选择（森林多树、沙漠多石、山地多石等）
function generateFieldObstacles(region: BattleRegion): BattleObstacle[] {
  const obstacles: BattleObstacle[] = []
  const count = 6 + Math.floor(Math.random() * 5) // 6-10 个
  // 区域对应障碍物类型池
  const kindPool: Record<BattleRegion, BattleObstacle['kind'][]> = {
    forest: ['tree', 'tree', 'tree', 'bush', 'log'],
    grass: ['tree', 'bush', 'bush', 'rock', 'stump'],
    desert: ['rock', 'rock', 'rock', 'stump', 'bush'],
    mountain: ['rock', 'rock', 'rock', 'stump', 'bush'],
    snow: ['rock', 'stump', 'bush', 'log', 'tree'],
    cave: ['rock', 'rock', 'stump', 'bush', 'log'],
    crypt: ['rock', 'stump', 'bush', 'log', 'rock']
  }
  const pool = kindPool[region] || kindPool.grass
  // 避免重叠：记录已占用格子
  const used = new Set<string>()
  // 避开起始区域（x=0 和 x=GRID_WIDTH-1 的列）
  for (let i = 0; i < count; i++) {
    let tries = 0
    while (tries < 20) {
      const x = 1 + Math.floor(Math.random() * (GRID_WIDTH - 2))
      const y = Math.floor(Math.random() * GRID_HEIGHT)
      const key = `${x}-${y}`
      if (!used.has(key)) {
        used.add(key)
        const kind = pool[Math.floor(Math.random() * pool.length)]
        obstacles.push({ position: { x, y }, kind })
        break
      }
      tries++
    }
  }
  return obstacles
}

// 攻城战结构体生成：城墙列在 x=6，城门在 (6,4)(6,5)，城墙在 (6,0-3)(6,6-8)
// 城墙耐久 HP = 大门血量；城墙防御 = 大门防御；战斗时每个城墙格 HP = 城墙耐久 HP 的 1/10，防御 = 1/2
function createSiegeStructures(castle: Castle, _defenderSide: 'player' | 'enemy'): SiegeStructure[] {
  const structures: SiegeStructure[] = []
  const wallX = 6
  // 大门：HP = 城墙耐久 HP，防御 = floor(maxWallHp/50)
  const gateHp = Math.max(50, castle.wallHp)
  const gateMaxHp = Math.max(50, castle.maxWallHp)
  const gateDefense = Math.max(1, Math.floor(castle.maxWallHp / 50))
  // 城墙格：HP = 城墙耐久 HP 的 1/10，防御 = 大门防御的 1/2
  const wallCellHp = Math.max(20, Math.floor(castle.wallHp / 10))
  const wallCellMaxHp = Math.max(20, Math.floor(castle.maxWallHp / 10))
  const wallCellDefense = Math.max(0, Math.floor(gateDefense / 2))
  // 城门（中间 2 格）
  const gateYs = [4, 5]
  for (const y of gateYs) {
    structures.push({
      id: `gate_${y}`,
      type: 'gate',
      position: { x: wallX, y },
      hp: gateHp,
      maxHp: gateMaxHp,
      defense: gateDefense,
      destroyed: false
    })
  }
  // 城墙（上下其余 7 格）
  const wallYs = [0, 1, 2, 3, 6, 7, 8]
  for (const y of wallYs) {
    structures.push({
      id: `wall_${y}`,
      type: 'wall',
      position: { x: wallX, y },
      hp: wallCellHp,
      maxHp: wallCellMaxHp,
      defense: wallCellDefense,
      destroyed: false
    })
  }
  return structures
}

// 判断格子是否可通行（攻城战用）
// - 未破坏城墙：所有人不可通行
// - 未破坏城门：仅防守方可通行
// - 已破坏结构：全员可通行
function isTilePassable(
  pos: Position,
  unit: BattleUnit,
  structures: SiegeStructure[],
  defenderSide: 'player' | 'enemy'
): boolean {
  const struct = structures.find(s => s.position.x === pos.x && s.position.y === pos.y)
  if (!struct) return true // 无结构体，可通行
  if (struct.destroyed) return true // 已破坏，全员可通行
  // 未破坏的城墙：不可通行
  if (struct.type === 'wall') return false
  // 未破坏的城门：仅防守方可通行
  return unit.side === defenderSide
}

// BFS 计算可移动格子（攻城战用，尊重城墙/城门阻挡）
function computeMovableBFS(
  unit: BattleUnit,
  structures: SiegeStructure[],
  defenderSide: 'player' | 'enemy',
  occupied: Set<string>,
  moveRange: number
): Position[] {
  const result: Position[] = []
  const visited = new Set<string>()
  // BFS 队列：{ pos, dist }
  const queue: { pos: Position; dist: number }[] = [{ pos: unit.position, dist: 0 }]
  visited.add(`${unit.position.x}-${unit.position.y}`)
  while (queue.length > 0) {
    const { pos, dist } = queue.shift()!
    if (dist >= moveRange) continue
    // 4 方向邻居
    const neighbors = [
      { x: pos.x + 1, y: pos.y },
      { x: pos.x - 1, y: pos.y },
      { x: pos.x, y: pos.y + 1 },
      { x: pos.x, y: pos.y - 1 }
    ]
    for (const n of neighbors) {
      if (n.x < 0 || n.x >= GRID_WIDTH || n.y < 0 || n.y >= GRID_HEIGHT) continue
      const key = `${n.x}-${n.y}`
      if (visited.has(key)) continue
      // 不能移动到有其他单位的格子
      if (occupied.has(key)) continue
      // 检查城墙/城门通行规则
      if (!isTilePassable(n, unit, structures, defenderSide)) continue
      visited.add(key)
      result.push(n)
      queue.push({ pos: n, dist: dist + 1 })
    }
  }
  return result
}

// 攻城战胜利条件检测
// - 防守方部队全灭 且 所有城门 destroyed → 攻击方胜
// - 攻击方部队全灭 → 防守方胜
function checkSiegeWinCondition(
  units: BattleUnit[],
  structures: SiegeStructure[],
  defenderSide: 'player' | 'enemy'
): 'attacker_win' | 'defender_win' | null {
  const attackerSide: 'player' | 'enemy' = defenderSide === 'player' ? 'enemy' : 'player'
  const attackerUnits = units.filter(u => u.side === attackerSide && u.count > 0)
  const defenderUnits = units.filter(u => u.side === defenderSide && u.count > 0)
  // 攻击方全灭 → 防守方胜
  if (attackerUnits.length === 0) return 'defender_win'
  // 防守方全灭 且 所有城门已破坏 → 攻击方胜
  if (defenderUnits.length === 0) {
    const gates = structures.filter(s => s.type === 'gate')
    if (gates.length > 0 && gates.every(g => g.destroyed)) {
      return 'attacker_win'
    }
  }
  return null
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
      const unit = createBattleUnit(slot.unitType, slot.count, { x: 0, y }, 'player', playerHero?.level, playerHero?.skills)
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
      const unit = createBattleUnit(slot.unitType, slot.count, { x: enemyHeroX, y }, 'enemy')
      // 标记 Boss 单位
      if (bossUnitTypes && bossUnitTypes.includes(slot.unitType)) {
        unit.isBoss = true
      }
      enemyUnits.push(unit)
    })

    const allUnits = [...playerUnits, ...enemyUnits]

    // 按速度排序行动顺序（速度快先行动）
    const turnOrder = [...allUnits].sort((a, b) => b.speed - a.speed).map(u => u.id)

    // ===== 生成战场装饰/结构体 =====
    const obstacles = battleType === 'field' ? generateFieldObstacles(region) : []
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
      showBattleBackpack: false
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

    // ===== 攻城战特殊胜负判定（需同时满足：守军全灭 + 城门攻破） =====
    if (state.battleType === 'siege') {
      const siegeResult = checkSiegeWinCondition(newUnits, state.siegeStructures, state.defenderSide)
      if (siegeResult === 'attacker_win') { get().endBattle('victory'); return }
      if (siegeResult === 'defender_win') { get().endBattle('defeat'); return }
      // 攻城战：守军全灭但城门未破 → 继续战斗（攻击方继续打城门）
      // 攻城战不因英雄阵亡直接判负，只看攻城胜负条件
    } else {
      // 野战：先检查敌方是否全灭（优先判定胜利，避免英雄同回合阵亡被误判为失败）
      if (enemyHeroDead || enemyUnits.length === 0) {
        get().endBattle('victory')
        return
      }
      if (playerHeroDead || playerUnits.length === 0) {
        get().endBattle('defeat')
        return
      }
    }

    // 攻击后单位本回合不能再行动（已攻击 + 已移动），自动结束本回合
    setTimeout(() => get().endUnitTurn(), 400)
  },

  // ===== 攻城战：攻击城墙/城门结构体 =====
  attackSiegeStructure: (attackerId, structureId) => {
    const state = get()
    if (state.battlePhase !== 'combat') return
    if (state.battleType !== 'siege') return
    const attacker = state.units.find(u => u.id === attackerId)
    const structure = state.siegeStructures.find(s => s.id === structureId)
    if (!attacker || !structure || attacker.hasAttacked) return
    // 仅攻击方可攻击结构体（attacker.side !== defenderSide）
    if (attacker.side === state.defenderSide) return
    // 校验距离
    const range = attacker.isHero ? 2 : getAttackRange(attacker.unitType)
    const dist = manhattan(attacker.position, structure.position)
    if (dist > range) return

    // 伤害计算：扣除结构体防御值
    let damage = Math.max(1, attacker.attack * attacker.count - (structure.defense || 0))
    // 攻城类单位（range=5）对结构体伤害 ×2
    if (!attacker.isHero && getAttackRangeClass(attacker.unitType) === 'siege') {
      damage = Math.floor(damage * 2)
    }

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
      `${attackerName} 攻击 ${structName}，造成 ${damage} 伤害${newlyDestroyed ? '并将其攻破！' : ''}`,
      attacker.side
    ))

    // 标记攻击者已行动
    const newUnits = state.units.map(u =>
      u.id === attackerId ? { ...u, hasAttacked: true, hasMoved: true } : u
    )

    AudioManager.play('attack')
    set({ units: newUnits, siegeStructures: updatedStructures, logs: newLogs.slice(-30) })

    // 检查攻城胜负
    const siegeResult = checkSiegeWinCondition(newUnits, updatedStructures, state.defenderSide)
    if (siegeResult === 'attacker_win') { get().endBattle('victory'); return }
    if (siegeResult === 'defender_win') { get().endBattle('defeat'); return }

    // 重新计算行动范围（结构体状态变化影响可通行性）
    setTimeout(() => {
      get().computeRangeForCurrent()
      get().endUnitTurn()
    }, 400)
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
    // ===== 攻城战特殊胜负判定 =====
    if (state.battleType === 'siege') {
      const siegeResult = checkSiegeWinCondition(newUnits, state.siegeStructures, state.defenderSide)
      if (siegeResult === 'attacker_win') { get().endBattle('victory'); return }
      if (siegeResult === 'defender_win') { get().endBattle('defeat'); return }
    } else {
      // 野战：先检查敌方是否全灭（优先判定胜利）
      if (enemyHeroDead || enemyUnits.length === 0) {
        get().endBattle('victory')
        return
      }
      if (playerHeroDead || playerUnits.length === 0) {
        get().endBattle('defeat')
        return
      }
    }

    // 施法后单位本回合不能再行动，自动结束
    setTimeout(() => get().endUnitTurn(), 400)
  },

  // 英雄施放主动技能：按 skillId 查表，支持 single/aoe/chain/heal 四种 castType
  castActiveSkill: (heroUnitId, skillId, targetId) => {
    const state = get()
    if (state.battlePhase !== 'combat') return  // 战斗已结束，拒绝操作
    const hero = state.units.find(u => u.id === heroUnitId)
    const target = state.units.find(u => u.id === targetId)
    if (!hero || !hero.isHero || hero.hasAttacked) return
    const config = SKILL_CONFIGS[skillId]
    if (!config || config.type !== 'active') return

    // 校验英雄已学习该技能并取得 level
    const heroSkill = (hero.heroSkills || []).find(s => s.id === skillId)
    if (!heroSkill || heroSkill.level < 1) return
    const level = heroSkill.level

    // 法力 / CD 校验
    const manaCost = config.manaCost || 0
    if ((hero.mana || 0) < manaCost) return
    if (hero.skillCooldowns?.[skillId] && hero.skillCooldowns[skillId] > 0) return

    // 目标合法性
    if (!target) return
    if (config.targetType === 'enemy' && target.side === hero.side) return
    if (config.targetType === 'ally' && target.side !== hero.side) return
    // ★ 主动技能全屏施展，无距离限制

    const newLogs = [...state.logs]
    newLogs.push(makeLog(`${hero.side === 'player' ? '我方' : '敌方'}英雄施放了【${config.name}】！`, hero.side))

    let killedCount = 0
    let totalDamage = 0
    let totalHeal = 0

    // ===== 计算受影响单位集合 =====
    // affectedIds: 受伤害或治疗的单位 id 集合；dmgMap: id → 伤害值；healMap: id → 治疗值
    const dmgMap = new Map<string, number>()
    const healMap = new Map<string, number>()

    if (config.castType === 'single') {
      // 火球术：单体伤害 = atk × (1.5 + lv×0.3)
      const baseDmg = Math.floor(hero.attack * (1.5 + level * 0.3))
      dmgMap.set(target.id, baseDmg)
    } else if (config.castType === 'aoe') {
      // 冰霜新星：目标及曼哈顿≤1 的所有敌方单位
      const baseDmg = Math.floor(hero.attack * (1.2 + level * 0.2))
      const aoeTargets = state.units.filter(u =>
        u.side !== hero.side && manhattan(u.position, target.position) <= 1
      )
      aoeTargets.forEach(u => dmgMap.set(u.id, baseDmg))
    } else if (config.castType === 'chain') {
      // 闪电链：从 target 起跳，最多 2+level 跳，每跳伤害递减 30%
      const maxJumps = 2 + level
      const baseDmg = hero.attack * 1.3
      const hitIds = new Set<string>()
      let current = target
      for (let i = 0; i < maxJumps; i++) {
        if (!current || hitIds.has(current.id)) break
        hitIds.add(current.id)
        const dmg = Math.floor(baseDmg * Math.pow(0.7, i))
        dmgMap.set(current.id, dmg)
        // 找下一个最近的未命中敌方单位（距离 ≤2）
        const next = state.units
          .filter(u =>
            u.side !== hero.side &&
            !hitIds.has(u.id) &&
            u.currentHp > 0 &&
            manhattan(u.position, current.position) <= 2
          )
          .sort((a, b) => manhattan(a.position, current.position) - manhattan(b.position, current.position))[0]
        current = next || null
      }
    } else if (config.castType === 'heal') {
      // 治疗术：恢复 hero.maxMana × (1 + lv×0.3) HP
      const healAmount = Math.floor((hero.maxMana || 0) * (1 + level * 0.3))
      healMap.set(target.id, healAmount)
    }

    // ===== 应用伤害/治疗到 units =====
    let newUnits = state.units.map(u => {
      if (u.id === heroUnitId) {
        // 英雄消耗法力、置 CD、本回合不能再行动
        const newCds: Record<string, number> = { ...(u.skillCooldowns || {}) }
        newCds[skillId] = config.cd || 0
        return {
          ...u,
          hasAttacked: true,
          hasMoved: true,
          mana: Math.max(0, (u.mana || 0) - manaCost),
          skillCooldowns: newCds
        }
      }
      const dmg = dmgMap.get(u.id)
      if (dmg !== undefined) {
        const reduction = u.defense / (u.defense + 20)
        const actualDmg = Math.floor(dmg * (1 - reduction))
        const newHp = u.currentHp - actualDmg
        totalDamage += actualDmg
        const dead = newHp <= 0
        if (dead) killedCount++
        const cnt = dead ? 0 : Math.ceil((newHp / u.maxHp) * u.count)
        return { ...u, currentHp: Math.max(0, newHp), count: cnt }
      }
      const heal = healMap.get(u.id)
      if (heal !== undefined) {
        const cap = u.maxHp * u.count
        const newHp = Math.min(cap, u.currentHp + heal)
        totalHeal += (newHp - u.currentHp)
        return { ...u, currentHp: newHp }
      }
      return u
    })

    // 写入效果日志
    if (config.castType === 'heal') {
      newLogs.push(makeLog(`${config.name}恢复 ${totalHeal} 生命`, hero.side))
    } else {
      newLogs.push(makeLog(
        `${config.name}造成共 ${totalDamage} 伤害${killedCount > 0 ? `，消灭 ${killedCount} 个单位` : ''}`,
        hero.side
      ))
    }

    newUnits = newUnits.filter(u => u.count > 0)

    // ===== Boss 狂暴检查（技能伤害也可能触发） =====
    newUnits = checkBossEnrage(newUnits, newLogs)

    AudioManager.play('attack')

    set({ units: newUnits, logs: newLogs.slice(-30), pendingActiveSkill: null })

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
      if (enemyHeroDead || enemyUnits.length === 0) {
        get().endBattle('victory')
        return
      }
      if (playerHeroDead || playerUnits.length === 0) {
        get().endBattle('defeat')
        return
      }
    }

    setTimeout(() => get().endUnitTurn(), 400)
  },

  // 玩家开始主动技能目标选择：校验条件并计算合法目标
  beginActiveSkillTargeting: (heroUnitId, skillId) => {
    const state = get()
    if (state.battlePhase !== 'combat') return
    const hero = state.units.find(u => u.id === heroUnitId)
    if (!hero || !hero.isHero || hero.hasAttacked) return
    const config = SKILL_CONFIGS[skillId]
    if (!config || config.type !== 'active') return

    if ((hero.mana || 0) < (config.manaCost || 0)) {
      ui.toast.error('法力不足')
      return
    }
    if (hero.skillCooldowns?.[skillId] && hero.skillCooldowns[skillId] > 0) {
      ui.toast.error(`技能冷却中（剩余 ${hero.skillCooldowns[skillId]} 回合）`)
      return
    }

    // 计算合法目标
    // ★ 主动技能为全屏施展，不受施法范围限制 —— 任意存活单位均可作为目标
    const validTargetIds = state.units
      .filter(u => {
        if (u.currentHp <= 0 || u.count <= 0) return false
        if (config.targetType === 'enemy' && u.side === hero.side) return false
        if (config.targetType === 'ally' && u.side !== hero.side) return false
        return true
      })
      .map(u => u.id)

    if (validTargetIds.length === 0) {
      ui.toast.error('没有合法目标')
      return
    }

    set({
      pendingActiveSkill: { skillId, casterId: heroUnitId, validTargetIds },
      // 清除移动/攻击高亮，避免冲突
      movableTiles: [],
      attackRangeTiles: [],
      attackableTargetIds: []
    })
  },

  // 取消主动技能目标选择
  cancelActiveSkillTargeting: () => {
    set({ pendingActiveSkill: null })
    // 重新计算当前单位行动范围
    get().computeRangeForCurrent()
  },

  // 切换战斗背包面板显示
  setShowBattleBackpack: (show) => {
    set({ showBattleBackpack: show })
  },

  // 战斗中使用药水：对 BattleUnit 应用效果 + 从 gameStore 英雄身上消耗药水
  // 注意：HP 通过 finishBattle 同步回 hero.hp；mana 不被同步，需直接更新 gameStore 英雄
  usePotionInBattle: (heroUnitId, potionId) => {
    const state = get()
    if (state.battlePhase !== 'combat') return
    const unit = state.units.find(u => u.id === heroUnitId)
    if (!unit || !unit.isHero || !unit.heroId) return
    if (unit.currentHp <= 0) return

    // 从 gameStore 查找药水
    const gameState = useGameStore.getState()
    const hero = gameState.heroes.find(h => h.id === unit.heroId)
    if (!hero) return
    const potion = hero.potions.find(p => p.id === potionId)
    if (!potion) return

    // 1. 应用效果到 BattleUnit（立即生效）
    let updatedUnit: BattleUnit = { ...unit }
    const newLogs = [...state.logs]
    switch (potion.type) {
      case 'heal_hp': {
        const before = updatedUnit.currentHp
        updatedUnit.currentHp = Math.min(updatedUnit.maxHp, updatedUnit.currentHp + potion.value)
        const healed = updatedUnit.currentHp - before
        newLogs.push(makeLog(`💊 英雄使用 ${potion.name}，恢复 ${healed} 点生命值`, 'player'))
        break
      }
      case 'heal_mana': {
        const before = updatedUnit.mana || 0
        updatedUnit.mana = Math.min(updatedUnit.maxMana || 0, before + potion.value)
        const healed = updatedUnit.mana - before
        newLogs.push(makeLog(`💧 英雄使用 ${potion.name}，恢复 ${healed} 点法力值`, 'player'))
        break
      }
      case 'buff_attack': {
        updatedUnit.attack = updatedUnit.attack + potion.value
        newLogs.push(makeLog(`⚔️ 英雄使用 ${potion.name}，攻击力 +${potion.value}（持续本战斗）`, 'player'))
        break
      }
      case 'buff_defense': {
        updatedUnit.defense = updatedUnit.defense + potion.value
        newLogs.push(makeLog(`🛡️ 英雄使用 ${potion.name}，防御力 +${potion.value}（持续本战斗）`, 'player'))
        break
      }
      case 'temp_action': {
        // 战斗中不消耗行动点（行动点是大地图概念），转化为提示
        newLogs.push(makeLog(`⚡ 英雄使用 ${potion.name}，但战斗中无法发挥行动点效果`, 'system'))
        break
      }
    }

    // 2. 从 gameStore 英雄身上移除药水（mana 也同步更新到英雄，因为 finishBattle 不同步 mana）
    // 对 HP 不在 gameStore 重复应用（finishBattle 会用 BattleUnit.currentHp 覆盖 hero.hp）
    // 对 mana 在 gameStore 同步更新（finishBattle 不同步 mana，需要这里更新）
    if (potion.type === 'heal_mana') {
      useGameStore.setState(s => ({
        heroes: s.heroes.map(h =>
          h.id === unit.heroId
            ? {
                ...h,
                mana: Math.min(h.maxMana, h.mana + potion.value),
                potions: h.potions.filter(p => p.id !== potionId)
              }
            : h
        )
      }))
    } else if (potion.type === 'heal_hp') {
      // HP：仅消耗药水，hero.hp 会在 finishBattle 时由 BattleUnit.currentHp 同步覆盖
      useGameStore.setState(s => ({
        heroes: s.heroes.map(h =>
          h.id === unit.heroId
            ? { ...h, potions: h.potions.filter(p => p.id !== potionId) }
            : h
        )
      }))
    } else {
      // buff 类：在 gameStore 英雄身上也加 buff（用于战斗结束后下一场战斗的属性来源）
      // temp_action：仅消耗药水
      if (potion.type === 'buff_attack' || potion.type === 'buff_defense') {
        useGameStore.setState(s => ({
          heroes: s.heroes.map(h =>
            h.id === unit.heroId
              ? {
                  ...h,
                  buffs: [...h.buffs, {
                    id: `buff_${Date.now()}`,
                    type: potion.type === 'buff_attack' ? 'attack' : 'defense',
                    value: potion.value,
                    remainingTurns: potion.duration || 10
                  }],
                  potions: h.potions.filter(p => p.id !== potionId)
                }
              : h
          )
        }))
      } else {
        // temp_action：直接消耗
        useGameStore.setState(s => ({
          heroes: s.heroes.map(h =>
            h.id === unit.heroId
              ? { ...h, potions: h.potions.filter(p => p.id !== potionId) }
              : h
          )
        }))
      }
    }

    // 3. 更新战斗单位
    set({
      units: state.units.map(u => u.id === heroUnitId ? updatedUnit : u),
      logs: newLogs.slice(-30)
    })

    // 重新计算行动范围（攻击/防御 buff 可能影响范围）
    get().computeRangeForCurrent()
  },

  // 尝试撤退：根据敌人距离计算失败率
  // 失败率公式：failureRate = clamp(0.1, 0.8, 0.8 - minDist * 0.1)
  // 距离 0-1 → 80% 失败，距离 2 → 70% ... 距离 7+ → 10%
  // 失败：留在战斗界面，立即结束玩家回合，轮到敌人行动
  // 成功：endBattle('retreat')
  attemptRetreat: () => {
    const state = get()
    if (state.battlePhase !== 'combat') return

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
    let newStalemateRounds = state.stalemateRounds
    let newPlayerStalemateRounds = state.playerStalemateRounds
    if (wrapped) {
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
    let newStalemateRounds = state.stalemateRounds
    let newPlayerStalemateRounds = state.playerStalemateRounds
    if (wrapped) {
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
      const summonResult = bossSummonMinions(newUnits, newTurn)
      if (summonResult.summoned && summonResult.logMsg) {
        newUnits = summonResult.units
        // 将召唤的小怪加入行动顺序末尾
        const summonedId = newUnits[newUnits.length - 1].id
        newTurnOrder = [...newTurnOrder, summonedId]
        newLogs.push(makeLog(summonResult.logMsg, 'enemy'))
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
      if (state.battleType === 'siege') {
        // 攻城战：BFS 寻路，尊重城墙/城门通行规则
        movable = computeMovableBFS(unit, state.siegeStructures, state.defenderSide, occupied, moveRange)
      } else {
        // 野战：曼哈顿距离（无阻挡）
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

// ====================================================================
// 低血量撤退与移动安全评估辅助函数
// ====================================================================

// 血量安全阈值：低于 30% 视为危险，单位应主动撤出攻击范围
const SAFE_HP_RATIO = 0.3

function isLowHp(unit: BattleUnit): boolean {
  return unit.currentHp > 0 && unit.currentHp <= unit.maxHp * SAFE_HP_RATIO
}

// 计算某个位置受到的威胁：
//   immediateThreats: 当前已在攻击范围内的敌人数量（本回合即可攻击）
//   nextTurnThreats: 下一回合能移动+攻击到该位置的敌人数量（含即时威胁）
function countThreatsAtPosition(
  pos: Position,
  enemies: BattleUnit[],
  currentTurn: number
): { immediateThreats: number; nextTurnThreats: number } {
  let immediateThreats = 0
  let nextTurnThreats = 0
  for (const e of enemies) {
    const eAttackRange = e.isHero ? 2 : getAttackRange(e.unitType)
    const eMoveRange = getMoveRange(e, currentTurn)
    const dist = manhattan(pos, e.position)
    if (dist <= eAttackRange) {
      immediateThreats++
      nextTurnThreats++
    } else if (dist <= eMoveRange + eAttackRange) {
      nextTurnThreats++
    }
  }
  return { immediateThreats, nextTurnThreats }
}

// 计算某个位置能获得多少友军支援（下一回合友军可移动+攻击到该位置附近的敌人）
function countAllySupportAtPosition(
  pos: Position,
  allies: BattleUnit[],
  currentTurn: number
): number {
  let support = 0
  for (const a of allies) {
    const aAttackRange = a.isHero ? 2 : getAttackRange(a.unitType)
    const aMoveRange = getMoveRange(a, currentTurn)
    // 友军下一回合能威胁到该位置周围 1 格内的敌人 = 可支援
    if (manhattan(pos, a.position) <= aMoveRange + aAttackRange + 1) {
      support++
    }
  }
  return support
}

// 判断单位移动到 pos 后是否会成为敌方"第一攻击目标"
// （即在该位置周围，单位是血量最低的或唯一可被攻击的目标）
function wouldBePrimaryTarget(
  unit: BattleUnit,
  pos: Position,
  enemies: BattleUnit[],
  allies: BattleUnit[],
  currentTurn: number
): boolean {
  // 先确认该位置确实会被敌方威胁
  let canBeAttacked = false
  for (const e of enemies) {
    const eAttackRange = e.isHero ? 2 : getAttackRange(e.unitType)
    const eMoveRange = getMoveRange(e, currentTurn)
    const dist = manhattan(pos, e.position)
    if (dist <= eMoveRange + eAttackRange) {
      canBeAttacked = true
      break
    }
  }
  if (!canBeAttacked) return false

  // 收集敌方下一回合能攻击到的所有友军（排除当前单位的新位置）
  const attackableAllies: BattleUnit[] = []
  for (const a of allies) {
    for (const e of enemies) {
      const eAttackRange = e.isHero ? 2 : getAttackRange(e.unitType)
      const eMoveRange = getMoveRange(e, currentTurn)
      const dist = manhattan(a.position, e.position)
      if (dist <= eMoveRange + eAttackRange) {
        attackableAllies.push(a)
        break
      }
    }
  }

  // 没有其他友军被威胁 → 当前单位是唯一目标
  if (attackableAllies.length === 0) return true

  // 当前单位的血量比例 <= 所有可被攻击友军的最低血量比例 → 会被优先攻击
  const myHpRatio = unit.currentHp / unit.maxHp
  const minAllyHpRatio = Math.min(...attackableAllies.map(a => a.currentHp / a.maxHp))
  return myHpRatio <= minAllyHpRatio
}

// 为低血量单位寻找最佳撤退位置（脱离所有敌方攻击范围）
// ★ 修改：停留在「不被攻击的范围外」即可，不再无脑向地图角落逃跑
//   - 优先选择「最近的」安全位置（而非最远的），保留随时返场观察战场的能力
//   - 弱化方向性撤退奖励，避免单位被推到地图边缘错过参战时机
function findRetreatPosition(
  unit: BattleUnit,
  enemies: BattleUnit[],
  allies: BattleUnit[],
  allUnits: BattleUnit[],
  currentTurn: number
): Position | null {
  const moveRange = getMoveRange(unit, currentTurn)
  const occupied = new Set(allUnits.filter(u => u.id !== unit.id).map(u => `${u.position.x}-${u.position.y}`))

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

      const pos = { x: nx, y: ny }
      const { immediateThreats, nextTurnThreats } = countThreatsAtPosition(pos, enemies, currentTurn)

      let score = 0
      // 即时威胁（当前就在攻击范围内）：强烈惩罚
      score -= immediateThreats * 200
      // 下一回合威胁：中等惩罚
      score -= nextTurnThreats * 50
      // 完全无威胁的位置：额外奖励
      if (immediateThreats === 0 && nextTurnThreats === 0) score += 300

      // ★ 偏好「靠近当前位置」的安全位置：移动距离越短越好（保留返场参战能力）
      score -= dist * 6

      // ★ 弱化方向性撤退奖励（原 15 → 5）：避免被推到地图边缘
      const retreatBonus = unit.side === 'player' ? (unit.position.x - nx) : (nx - unit.position.x)
      score += retreatBonus * 5

      // 靠近友军获得保护
      let minDistToAlly = Infinity
      for (const a of allies) {
        const d = manhattan(pos, a.position)
        if (d < minDistToAlly) minDistToAlly = d
      }
      if (minDistToAlly !== Infinity) {
        score -= minDistToAlly * 3
      }

      if (score > bestScore) {
        bestScore = score
        bestPos = pos
      }
    }
  }

  return bestPos
}

// 评估候选位置的安全性（用于英雄/单位移动决策）
// 返回安全评分：负值表示危险，正值表示安全
function evaluatePositionSafety(
  unit: BattleUnit,
  pos: Position,
  enemies: BattleUnit[],
  allies: BattleUnit[],
  currentTurn: number
): number {
  const { immediateThreats, nextTurnThreats } = countThreatsAtPosition(pos, enemies, currentTurn)
  const allySupport = countAllySupportAtPosition(pos, allies, currentTurn)

  let safetyScore = 0

  // 即时威胁（本回合就会被攻击）：强烈惩罚
  safetyScore -= immediateThreats * 25
  // 下一回合威胁：中等惩罚
  safetyScore -= nextTurnThreats * 12
  // 友军支援：奖励（每个能支援的友军 +8）
  safetyScore += allySupport * 8

  // 被围杀风险评估：3+ 敌人能攻击且无友军支援 → 极度危险
  if (nextTurnThreats >= 3 && allySupport === 0) {
    safetyScore -= 60
  }
  // 2+ 敌人能攻击且友军支援不足 → 危险
  if (nextTurnThreats >= 2 && allySupport < nextTurnThreats - 1) {
    safetyScore -= 25
  }

  // 成为第一攻击目标的风险（英雄重点评估）
  if (unit.isHero && wouldBePrimaryTarget(unit, pos, enemies, allies, currentTurn)) {
    if (allySupport === 0) {
      // 唯一目标/血量最低且无支援 → 严重惩罚
      safetyScore -= 40
    } else {
      safetyScore -= 15
    }
  }

  return safetyScore
}

// ====================================================================
// ★ 残血收益评估系统：综合比较"继续攻击" vs "撤退" vs "原地待命"
// 解决问题：原逻辑残血即无条件撤退，未考虑：
//   - 对方也是残血英雄，继续攻击可消灭他（战略收益远超存活）
//   - 无队友时撤退后仍被追击 → 逃跑必死，不如原地造成伤害
//   - 只有能完全脱离追击（可求和）时撤退收益才高
// ====================================================================

// 估算攻击者对目标造成的伤害（不含暴击，保守下限，用于击杀判定）
// 与 attackUnit 中的伤害公式一致：baseDamage = max(1, attack × count)，减免 = defense/(defense+20)
function estimateDamage(attacker: BattleUnit, target: BattleUnit): number {
  const baseDamage = Math.max(1, attacker.attack * attacker.count)
  const damageReduction = target.defense / (target.defense + 20)
  return Math.floor(baseDamage * (1 - damageReduction))
}

// 残血单位行动收益评估
// ★ 修改：增加「前进攻击」选项 + 当前位置安全时不再无脑后撤
//   - 当前位置安全 + 可攻击 → 攻击
//   - 当前位置安全 + 无法攻击 → 原地待命（观察战场，等待时机）
//   - 当前位置不安全 + 可前进到安全攻击位 → 前进攻击（收益 > 阵亡风险时）
//   - 当前位置不安全 + 无法安全攻击 → 撤退到最近的安全位置
//   - 当前位置不安全 + 无法撤退 → 强行攻击换伤害
function evaluateLowHpAction(
  unit: BattleUnit,
  enemies: BattleUnit[],
  allies: BattleUnit[],
  allUnits: BattleUnit[],
  currentTurn: number
): { action: 'attack'; target: BattleUnit } | { action: 'retreat'; pos: Position } | { action: 'advance'; pos: Position; target: BattleUnit } | { action: 'stand' } {
  const attackRange = unit.isHero ? 2 : getAttackRange(unit.unitType)
  const moveRange = getMoveRange(unit, currentTurn)

  // ========== 0. 评估当前位置安全性 ==========
  const { immediateThreats: currentImmediateThreats } =
    countThreatsAtPosition(unit.position, enemies, currentTurn)
  // 当前位置安全 = 没有敌人能立即攻击到（下一回合威胁容忍，可观察后视情况调整）
  const currentIsSafe = currentImmediateThreats === 0

  // ========== 1. 攻击收益评估（从当前位置攻击） ==========
  const inRangeEnemies = enemies.filter(e => manhattan(unit.position, e.position) <= attackRange)
  let attackValue = 0
  let bestAttackTarget: BattleUnit | null = null

  if (!unit.hasAttacked) {
    for (const e of inRangeEnemies) {
      const dmg = estimateDamage(unit, e)
      let val = 0

      if (dmg >= e.currentHp) {
        // 能击杀目标 → 极高收益（消灭一个敌方单位，同时减少自己被攻击的威胁）
        val += 1000
        // 击杀英雄 → 战略收益翻倍（消灭敌方核心，可能直接取胜）
        if (e.isHero) val += 800
      } else {
        // 不能击杀：按伤害比例计收益
        val += (dmg / e.maxHp) * 200
        // 目标是残血英雄：补刀铺垫价值高（为后续击杀创造条件）
        if (e.isHero && isLowHp(e)) val += 120
        // 目标残血：下回合友军可补刀
        if (isLowHp(e)) val += 60
      }

      if (val > attackValue) {
        attackValue = val
        bestAttackTarget = e
      }
    }
  }

  // ========== 2. 撤退收益评估（仅当前位置不安全时考虑） ==========
  // ★ 关键改动：当前位置已安全 → 不再计算撤退收益（避免无脑后撤）
  let retreatValue = 0
  let bestRetreatPos: Position | null = null

  if (!unit.hasMoved && !currentIsSafe) {
    bestRetreatPos = findRetreatPosition(unit, enemies, allies, allUnits, currentTurn)
    if (bestRetreatPos) {
      const { immediateThreats, nextTurnThreats } = countThreatsAtPosition(bestRetreatPos, enemies, currentTurn)

      // 基础：脱离即时威胁（当前在攻击范围内的敌人数）
      retreatValue += Math.max(0, 2 - immediateThreats) * 80

      if (nextTurnThreats === 0) {
        // ★ 完全脱离所有敌人下一回合追击 → 高收益（存活 + 可求和结束战斗）
        retreatValue += 500
        // 无队友时完全脱离更有价值（孤军能求和，是唯一生路）
        if (allies.length === 0) retreatValue += 200
      } else {
        // 仍被追击：按剩余威胁扣分
        retreatValue -= nextTurnThreats * 120
        // ★ 无队友 + 仍被追击 → 撤退无意义（被追上必死，不如原地换伤害）
        if (allies.length === 0) {
          retreatValue -= 400
        }
      }

      // 机动性对比：孤军且跑不过最快敌人 → 撤退收益大幅打折（迟早被追上）
      const myMoveRange = getMoveRange(unit, currentTurn)
      const maxEnemyMoveRange = enemies.length > 0
        ? Math.max(...enemies.map(e => getMoveRange(e, currentTurn)))
        : 0
      if (allies.length === 0 && myMoveRange < maxEnemyMoveRange) {
        retreatValue *= 0.4
      }
    }
  }

  // ========== 3. 前进攻击收益评估（移动到「可安全攻击」的位置） ==========
  // ★ 新增：发现进去攻击收益 > 阵亡风险时，立即加入攻击
  //   条件：移动到的新位置 immediateThreats === 0（不被即时攻击）
  //   收益：可造成的伤害（击杀额外加成）
  //   风险：下一回合威胁扣分（但若能击杀则风险可接受）
  let advanceValue = 0
  let bestAdvancePos: Position | null = null
  let bestAdvanceTarget: BattleUnit | null = null

  if (!unit.hasMoved && !unit.hasAttacked) {
    const occupied = new Set(allUnits.filter(u => u.id !== unit.id).map(u => `${u.position.x}-${u.position.y}`))
    for (let dy = -moveRange; dy <= moveRange; dy++) {
      for (let dx = -moveRange; dx <= moveRange; dx++) {
        const dist = Math.abs(dx) + Math.abs(dy)
        if (dist > moveRange) continue // 允许 dist === 0（原地）
        const nx = unit.position.x + dx
        const ny = unit.position.y + dy
        if (nx < 0 || nx >= GRID_WIDTH || ny < 0 || ny >= GRID_HEIGHT) continue
        if (dist > 0 && occupied.has(`${nx}-${ny}`)) continue

        const pos = { x: nx, y: ny }
        // 必须能从该位置攻击到至少一个敌人
        const attackable = enemies.filter(e => manhattan(pos, e.position) <= attackRange && e.currentHp > 0)
        if (attackable.length === 0) continue

        // ★ 前进位置必须当前安全（不被即时攻击）
        const { immediateThreats, nextTurnThreats } = countThreatsAtPosition(pos, enemies, currentTurn)
        if (immediateThreats > 0) continue

        // 选最佳攻击目标
        let posBestTarget: BattleUnit | null = null
        let posBestVal = 0
        let posCanKill = false
        for (const e of attackable) {
          const dmg = estimateDamage(unit, e)
          let val = 0
          if (dmg >= e.currentHp) {
            val += 1000
            if (e.isHero) val += 800
          } else {
            val += (dmg / e.maxHp) * 200
            if (e.isHero && isLowHp(e)) val += 120
            if (isLowHp(e)) val += 60
          }
          if (val > posBestVal) {
            posBestVal = val
            posBestTarget = e
            // 重新计算是否能击杀此最佳目标
            posCanKill = dmg >= e.currentHp
          }
        }

        // 前进收益 = 攻击收益 - 风险
        let val = posBestVal
        // 下一回合威胁作为风险扣分（但若能击杀则风险可接受）
        if (!posCanKill) {
          val -= nextTurnThreats * 100
        }
        // 移动距离惩罚（不远走就不远走）
        val -= dist * 5

        if (val > advanceValue) {
          advanceValue = val
          bestAdvancePos = pos
          bestAdvanceTarget = posBestTarget
        }
      }
    }
  }

  // ========== 4. 决策：选择收益最高的行动 ==========

  // ★ 特判：能一击击杀残血英雄 → 必定攻击（巨大战略收益，优先于撤退）
  if (bestAttackTarget && !unit.hasAttacked) {
    const dmg = estimateDamage(unit, bestAttackTarget)
    if (dmg >= bestAttackTarget.currentHp && bestAttackTarget.isHero) {
      return { action: 'attack', target: bestAttackTarget }
    }
  }

  // ★ 当前位置安全 + 有可攻击目标 → 直接攻击（不撤退）
  if (currentIsSafe && bestAttackTarget && !unit.hasAttacked) {
    return { action: 'attack', target: bestAttackTarget }
  }

  // ★ 前进攻击收益高（能造成有效伤害且位置安全）→ 前进加入攻击
  //   阈值 150：即至少能造成 50%+ 伤害或击杀，且风险可控
  if (advanceValue > 150 && bestAdvancePos && bestAdvanceTarget) {
    return { action: 'advance', pos: bestAdvancePos, target: bestAdvanceTarget }
  }

  // ★ 当前位置安全但无攻击目标 → 原地待命（观察战场，不无脑后撤）
  if (currentIsSafe) {
    return { action: 'stand' }
  }

  // 当前位置不安全 → 攻击 or 撤退
  if (attackValue >= retreatValue && bestAttackTarget) {
    return { action: 'attack', target: bestAttackTarget }
  }
  if (retreatValue > 0 && bestRetreatPos) {
    return { action: 'retreat', pos: bestRetreatPos }
  }

  // 最后一搏：当前位置不安全、无法撤退 → 强行攻击换伤害
  if (bestAttackTarget && !unit.hasAttacked) {
    return { action: 'attack', target: bestAttackTarget }
  }

  return { action: 'stand' }
}

// ====================================================================
// ★ 近战肉盾掩护评估：判断英雄在指定位置是否被友方近战单位掩护
// 当近战单位在英雄与敌人之间（更靠近敌人且正在交战）时，英雄处于被掩护状态：
//   - 敌人更可能攻击挡在前面的近战肉盾，而非侧后方的英雄
//   - 英雄可在此掩护下安全输出，配合参战而非观望
// ====================================================================
function isProtectedByMelee(
  pos: Position,
  enemies: BattleUnit[],
  allies: BattleUnit[]
): boolean {
  for (const ally of allies) {
    if (!isMeleeUnit(ally)) continue
    for (const enemy of enemies) {
      const allyToEnemy = manhattan(ally.position, enemy.position)
      const heroToEnemy = manhattan(pos, enemy.position)
      // 近战单位比英雄更靠近该敌人，且近战单位已进入交战范围 → 肉盾掩护成立
      if (allyToEnemy < heroToEnemy && allyToEnemy <= 2) {
        return true
      }
    }
  }
  return false
}

// 检测友方近战单位是否正在前方与敌人交战（吸引伤害）
function hasMeleeEngaging(enemyList: BattleUnit[], allyList: BattleUnit[]): boolean {
  for (const ally of allyList) {
    if (!isMeleeUnit(ally)) continue
    for (const enemy of enemyList) {
      if (manhattan(ally.position, enemy.position) <= 2) return true
    }
  }
  return false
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
        const movable0 = computeMovableBFS(unit, state.siegeStructures, state.defenderSide, occupied0, moveRange0)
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
            useBattleStore.getState().moveUnit(unit.id, bestPos0)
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

    const { target, minDist } = selectTarget(unit, enemies, state.units, state.currentTurn)

  // ====================================================================
  // ★ 追击模式：敌方有单位正在撤退（低血量且本回合已移动），且本单位非残血
  // 则全队追击，可无视英雄在近战后方的 AI 规定
  // 优先级：追击 > 撤退 > 技能 > 攻击 > 移动
  // ====================================================================
  const retreatingEnemies = enemies.filter(e => !e.isHero && isLowHp(e) && e.hasMoved)
  const isPursuitMode = retreatingEnemies.length > 0 && !isLowHp(unit)
  void target
  void minDist
  if (isPursuitMode) {
    // 选择最近撤退敌人为追击目标
    let pursuitTarget = retreatingEnemies[0]
    let pursuitDist = manhattan(unit.position, pursuitTarget.position)
    for (const e of retreatingEnemies) {
      const d = manhattan(unit.position, e.position)
      if (d < pursuitDist) { pursuitDist = d; pursuitTarget = e }
    }

    // 在攻击范围内 → 直接攻击
    if (!unit.hasAttacked && manhattan(unit.position, pursuitTarget.position) <= attackRange) {
      useBattleStore.getState().attackUnit(unit.id, pursuitTarget.id)
      useBattleStore.setState({ aiThinking: false })
      return
    }
    // 不在攻击范围 → 朝追击目标移动（无视英雄前线规则）
    if (!unit.hasMoved) {
      const moveRange = getMoveRange(unit, state.currentTurn)
      const occupied = new Set(state.units.filter(u => u.id !== unit.id).map(u => `${u.position.x}-${u.position.y}`))
      let movable: Position[] = []
      if (state.battleType === 'siege') {
        movable = computeMovableBFS(unit, state.siegeStructures, state.defenderSide, occupied, moveRange)
      } else {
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
      let bestPos: Position | null = null
      let bestScore = Infinity
      for (const pos of movable) {
        const d = manhattan(pos, pursuitTarget.position)
        if (d < bestScore) { bestScore = d; bestPos = pos }
      }
      if (bestPos) {
        useBattleStore.getState().moveUnit(unit.id, bestPos)
        setTimeout(() => {
          const s2 = useBattleStore.getState()
          const u2 = s2.units.find(u => u.id === unitId)
          if (u2 && !u2.hasAttacked && manhattan(u2.position, pursuitTarget.position) <= attackRange) {
            useBattleStore.getState().attackUnit(unitId, pursuitTarget.id)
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
    const decision = evaluateLowHpAction(unit, enemies, allies, state.units, state.currentTurn)

    // 决策为攻击：立即攻击最佳目标（即使残血，攻击收益更高）
    if (decision.action === 'attack' && !unit.hasAttacked) {
      useBattleStore.getState().attackUnit(unit.id, decision.target.id)
      useBattleStore.setState({ aiThinking: false })
      return
    }

    // 决策为撤退：移动到安全位置，撤退后仅在安全时才攻击
    if (decision.action === 'retreat' && !unit.hasMoved) {
      useBattleStore.getState().moveUnit(unit.id, decision.pos)
      // 撤退后评估：仅在仍处于安全位置（无即时威胁）时才攻击
      setTimeout(() => {
        const s2 = useBattleStore.getState()
        const u2 = s2.units.find(u => u.id === unitId)
        if (u2 && !u2.hasAttacked) {
          const enemies2 = s2.units.filter(u => u.side !== u2!.side && u.currentHp > 0)
          const { immediateThreats } = countThreatsAtPosition(u2.position, enemies2, s2.currentTurn)
          // 安全位置（无即时威胁）才尝试攻击
          if (immediateThreats === 0) {
            const atkTarget2 = selectAttackTarget(u2, enemies2, attackRange)
            if (atkTarget2) {
              useBattleStore.getState().attackUnit(unitId, atkTarget2.id)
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
      useBattleStore.getState().moveUnit(unit.id, decision.pos)
      setTimeout(() => {
        const s2 = useBattleStore.getState()
        const u2 = s2.units.find(u => u.id === unitId)
        if (u2 && !u2.hasAttacked) {
          // 再次确认目标仍存活且在攻击范围内
          const target = s2.units.find(u => u.id === decision.target.id && u.currentHp > 0)
          const myAtkRange = u2.isHero ? 2 : getAttackRange(u2.unitType)
          if (target && manhattan(u2.position, target.position) <= myAtkRange) {
            useBattleStore.getState().attackUnit(unitId, target.id)
            useBattleStore.setState({ aiThinking: false })
            return
          }
          // 目标失效 → 退而求其次，攻击范围内其他敌人
          const enemies2 = s2.units.filter(u => u.side !== u2!.side && u.currentHp > 0)
          const fallback = selectAttackTarget(u2, enemies2, myAtkRange)
          if (fallback) {
            useBattleStore.getState().attackUnit(unitId, fallback.id)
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
    // 1. 主动技能：遍历已学主动技能，按优先级选最优目标施放
    //    玩家英雄（autoBattle）必定释放；敌方英雄 80% 概率释放（保留随机性）
    if (!unit.hasAttacked) {
      const skillCastChance = unit.side === 'player' ? 1.0 : 0.8
      if (Math.random() < skillCastChance) {
        const learnedActiveSkills = (unit.heroSkills || []).filter(s => {
          const cfg = SKILL_CONFIGS[s.id]
          return cfg?.type === 'active' && s.level >= 1
        })
        // 按 castType 优先级排序：heal > aoe > chain > single
        const priority: Record<string, number> = { heal: 4, aoe: 3, chain: 2, single: 1 }
        learnedActiveSkills.sort((a, b) =>
          (priority[SKILL_CONFIGS[b.id]?.castType || ''] || 0) -
          (priority[SKILL_CONFIGS[a.id]?.castType || ''] || 0)
        )

        for (const skill of learnedActiveSkills) {
          const config = SKILL_CONFIGS[skill.id]
          if (!config || config.type !== 'active') continue
          if ((unit.mana || 0) < (config.manaCost || 0)) continue
          if (unit.skillCooldowns?.[skill.id] && unit.skillCooldowns[skill.id] > 0) continue
          const castRange = config.castRange || 1

          let bestTarget: BattleUnit | null = null
          if (config.castType === 'heal') {
            // 治疗术：找血量最低的友方单位（含英雄自己）且 HP < 50%
            const candidates = [unit, ...allies].filter(a =>
              a.currentHp < a.maxHp * a.count * 0.5 &&
              manhattan(a.position, unit.position) <= castRange
            )
            bestTarget = candidates.sort((a, b) =>
              (a.currentHp / (a.maxHp * a.count)) - (b.currentHp / (b.maxHp * b.count))
            )[0] || null
          } else {
            // 敌方伤害类技能：找范围内最优目标
            const inRange = enemies.filter(e => manhattan(e.position, unit.position) <= castRange)
            if (config.castType === 'aoe') {
              // AoE：找能让 splash 命中最多敌人的目标
              bestTarget = inRange
                .map(e => ({ e, count: enemies.filter(x => manhattan(x.position, e.position) <= 1).length }))
                .sort((a, b) => b.count - a.count)[0]?.e || null
            } else {
              // single/chain：选血量最高的目标
              bestTarget = inRange.sort((a, b) => b.currentHp - a.currentHp)[0] || null
            }
          }
          if (bestTarget) {
            useBattleStore.getState().castActiveSkill(unit.id, skill.id, bestTarget.id)
            useBattleStore.setState({ aiThinking: false })
            return
          }
        }
      }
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
    // ★ 移除 !inDanger 限制：被围攻时英雄应尝试移动到更安全的位置，而非原地等死
    //   安全性由 evaluatePositionSafety 评估，会引导英雄避开被围杀的位置
    if (!unit.hasMoved && minDist > attackRange) {
      const moveRange = getMoveRange(unit, state.currentTurn)
      const occupied = new Set(state.units.filter(u => u.id !== unit.id).map(u => `${u.position.x}-${u.position.y}`))
      let bestPos: Position | null = null
      let bestScore = -Infinity

      // 基于x轴的前进度判断前后（不受y轴干扰，对双方阵营均正确）
      const frontlineFwd = getFrontlineForwardness(allies)   // 最前近战的前进度
      const rearRangedFwd = getRearRangedForwardness(allies) // 最靠后远程的前进度
      const hasMeleeAllies = frontlineAllies > 0

      // ★ 检测近战单位是否正在前方与敌人交战（吸引伤害）
      // 有肉盾在前方交战时，英雄应配合参战而非观望：提高攻击权重、降低距离惩罚
      const meleeEngaging = hasMeleeEngaging(enemies, allies)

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

          // 评分：能攻击到敌人 > 靠近目标(曼哈顿距离仅用于评分倾向) > 安全性
          const canHit = enemies.some(e => manhattan(e.position, { x: nx, y: ny }) <= attackRange)
          // ★ 有近战肉盾在前方交战时，大幅提高攻击配合权重（鼓励英雄配合参战）
          const canHitScore = canHit ? (meleeEngaging ? 250 : 100) : 0
          const myDistFromTarget = manhattan({ x: nx, y: ny }, target.position)
          // ★ 有肉盾掩护时降低距离惩罚（更积极靠近配合），无掩护时保持保守
          const distWeight = meleeEngaging ? 0.3 : 0.5
          // ★ 英雄移动安全评估（高权重）：防止被围杀或成为第一攻击目标
          const safetyScore = evaluatePositionSafety(unit, { x: nx, y: ny }, enemies, allies, state.currentTurn)
          // ★ 被近战肉盾掩护的位置额外加分（鼓励英雄待在肉盾后方/侧翼输出）
          const protectedBonus = (canHit && meleeEngaging && isProtectedByMelee({ x: nx, y: ny }, enemies, allies)) ? 60 : 0
          const score = canHitScore - myDistFromTarget * distWeight + safetyScore + protectedBonus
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
        const safetyScore = evaluatePositionSafety(unit, { x: nx, y: ny }, enemies, allies, state.currentTurn)
        score += safetyScore * 0.5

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
