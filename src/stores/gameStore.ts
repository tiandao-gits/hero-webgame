import { create } from 'zustand'
import { GameState, Hero, Castle, Resources, GamePhase, Position, MapEntity, Task, Potion, Item, Building, PotionType, NarrativeScene } from '../types/game'
import { AIManager } from '../game/ai/AIManager'
import { UNIT_CONFIGS } from '../game/config/units'
import { createRoyalLegacyItems, rollRandomDrop } from '../game/config/items'
import { BUILDING_CONFIGS } from '../game/config/buildings'
import { RESOURCE_NAMES } from '../game/config/resources'
import { AudioManager } from '../game/audio/AudioManager'
import { generateTerrain, findPath, findNearestPassable, isPassable, reachableCount } from '../game/utils/terrainUtils'
import { carveCorridor, ensureConnectivity } from '../game/utils/mapStructureUtils'
import { ui } from './uiStore'
import { useSaveStore } from './saveStore'
import { applyLuck, getHeroArmyCapacity, getHeroArmyCount, getHeroVisionRange } from '../game/utils/gameRules'
import { blocksPathTraversal } from '../game/utils/mapEntityRules'
import { canAttackWorldCastle, enforcePlayerAllianceLimit } from '../game/utils/diplomacyRules'
import { getUnitRecycleRefund } from '../game/utils/unitRecyclingRules'
import { synchronizeFactionMembers, detectEliminatedFactions } from '../game/ai/world/factionState'
import { ensureFactionAIState } from '../game/ai/world/factionAIState'
export { EXP_FOR_LEVEL } from './game/progression'
import { finishBattleAction } from './game/battleResultActions'
import { createMixedMonsterArmy, MixedArmySlot } from './game/armyGeneration'
import { chooseOverwhelmedMonsterOutcome, MONSTER_OVERWHELM_POWER_RATIO } from './game/monsterEncounterRules'
import { createHeroActions } from './game/heroActions'
import { createCastleActions } from './game/castleActions'
import { createDiplomacyActions } from './game/diplomacyActions'
import { createDebugCheatActions } from './game/debugCheatActions'
import { createWorldCombatActions } from './game/worldCombatActions'
import { spendWorldAttackActionPoint } from './game/worldActionRules'
import { WALL_HP_PER_POPULATION_LEVEL } from './game/castleMaintenanceRules'
import { applyHeroExperience } from './game/progression'
import { getNarrativeScene } from '../game/story/storyData'
import { areTaskPrerequisitesMet, isTaskComplete } from '../game/story/taskRules'
import { getNextStoryBeat } from '../game/story/storyProgression'
import { createFatherLegacyScene, createFactionEliminationScene } from '../game/story/mapEventScenes'
import {
  createEnemyCastle,
  createInitialCastle,
  createInitialFactions,
  createInitialHero,
  createInitialTasks,
  createRandomNarrative,
  createTaskStoryText,
  generateDungeons,
  generateMapEntities,
  generateNeutralCastles,
  initialResources
} from './game/initialState'
export { POTION_CONFIGS } from './game/initialState'
import {
  calculateFactionPower,
  calculateHeroPower,
  calculateMapEntityPower,
  calculateMonsterPower
} from './game/power'
export { calculateEnemyHeroPower, calculateFactionPower, calculateGarrisonPower, calculateHeroPower, calculateMapEntityPower, calculateMonsterPower } from './game/power'

// 视野范围
// 计算玩家方英雄视野内的格子 key（用于战争迷雾）
function computeVisibleTiles(heroes: Hero[], mapSize: number): string[] {
  const visible: string[] = []
  const seen = new Set<string>()
  // 只用玩家方英雄的视野揭示地图
  heroes.filter(h => h.factionId === 'player').forEach(hero => {
    const viewRange = getHeroVisionRange(hero)
    const viewRangeSq = viewRange * viewRange
    for (let dy = -viewRange; dy <= viewRange; dy++) {
      for (let dx = -viewRange; dx <= viewRange; dx++) {
        // 用平方距离比较，避免调用 Math.sqrt
        const distSq = dx * dx + dy * dy
        if (distSq <= viewRangeSq) {
          const nx = hero.position.x + dx
          const ny = hero.position.y + dy
          if (nx >= 0 && nx < mapSize && ny >= 0 && ny < mapSize) {
            const key = `${nx}-${ny}`
            if (!seen.has(key)) {
              seen.add(key)
              visible.push(key)
            }
          }
        }
      }
    }
  })
  return visible
}

// 获取当前层的 key（主地图为 'main'，地下城为 dungeonId）
function getCurrentLayerKey(state: GameState): string {
  return state.currentLayer === 'dungeon' ? (state.currentDungeonId || 'dungeon') : 'main'
}

// 获取当前层的地图尺寸
function getCurrentMapSize(state: GameState): number {
  if (state.currentLayer === 'dungeon' && state.currentDungeonId) {
    const dung = state.dungeons.find(d => d.id === state.currentDungeonId)
    if (dung) return dung.size
  }
  return state.mapSize || 80
}

// 合并已探索格子：把新可见格子加入当前层已探索集合
function mergeExplored(exploredTiles: Record<string, string[]>, layerKey: string, newVisible: string[]): Record<string, string[]> {
  const prev = new Set(exploredTiles[layerKey] || [])
  newVisible.forEach(k => prev.add(k))
  return { ...exploredTiles, [layerKey]: Array.from(prev) }
}

// 增量合并：仅当确有新格子时才创建新引用。
// 已探索区域很大时（数千格），每步动画全量 Set 重建开销显著；
// 多数情况下英雄在已探索区域内移动，无新格子 → 返回原引用，
// 配合细粒度 selector 可让 GameMap 的 fogOfWar useMemo 跳过重算。
function mergeExploredIncremental(
  exploredTiles: Record<string, string[]>,
  layerKey: string,
  newVisible: string[]
): Record<string, string[]> {
  const prevArr = exploredTiles[layerKey] || []
  const prevSet = new Set(prevArr)
  const additions: string[] = []
  for (let i = 0; i < newVisible.length; i++) {
    const k = newVisible[i]
    if (!prevSet.has(k)) additions.push(k)
  }
  if (additions.length === 0) return exploredTiles // 无新格子，保持引用不变
  return { ...exploredTiles, [layerKey]: prevArr.concat(additions) }
}

export interface GameStore extends GameState {
  /** 仅用于大地图逐格动画；移动期间 UI 可暂停昂贵的可达范围重算。 */
  movingHeroId: string | null
  // Actions
  startNewGame: () => void
  setGamePhase: (phase: GamePhase) => void
  selectHero: (heroId: string | null) => void
  moveHero: (heroId: string, position: Position) => void
  endTurn: () => void
  addResources: (resources: Partial<Resources>) => void
  spendResources: (resources: Partial<Resources>) => boolean
  addHero: (hero: Hero) => void
  addCastle: (castle: Castle) => void
  addMapEntity: (entity: MapEntity) => void
  removeMapEntity: (entityId: string) => void
  updateHero: (heroId: string, updates: Partial<Hero>) => void
  updateCastle: (castleId: string, updates: Partial<Castle>) => void
  // 加速建造：消耗宝石立即完成当前建造中的建筑
  rushConstruction: (castleId: string) => void
  addTask: (task: Task) => void
  completeTask: (taskId: string) => void
  updateFactionRelation: (factionId: string, change: number) => void
  advanceMissionProgress: (targetFactionId: string) => void
  checkGameOver: () => 'win' | 'lose' | null
  // 新增功能
  usePotion: (heroId: string, potionId: string) => void
  // 背包：把物品加入英雄背包
  addItemToInventory: (heroId: string, item: Item) => void
  // 装备物品（从背包取下装备到对应槽位，原装备放回背包）
  equipItem: (heroId: string, itemId: string) => void
  // 卸下装备（从装备槽放回背包）
  unequipItem: (heroId: string, slot: 'weapon' | 'armor' | 'accessory') => void
  levelUpHero: (heroId: string, attributeChoice: 'attack' | 'defense' | 'mana' | 'knowledge') => void
  learnSkill: (heroId: string, skillId: string) => void
  purchasePotion: (heroId: string, potionType: PotionType) => void
  transferPotion: (fromHeroId: string, toHeroId: string, potionId: string) => void
  useTownPortal: (heroId: string, potionId: string) => void
  upgradeEquipmentQuality: (heroId: string, itemId: string) => void
  recycleUnits: (source: 'hero' | 'castle', sourceId: string, unitType: string, count: number) => void
  requestAllianceWar: (fromFactionId: string, targetFactionId: string, targetType: 'hero' | 'castle', targetId: string) => void
  respondAllianceWar: (requestId: string, accept: boolean) => void
  occupyCastle: (castleId: string, newOwnerId: string) => void
  repairCastleWall: (castleId: string, amount: number) => void
  upgradeCastleWall: (castleId: string) => void
  produceSiegeEquipment: (castleId: string, equipmentType: 'catapult' | 'ballista' | 'siegeTower') => void
  declareWar: (factionId1: string, factionId2: string) => void
  makePeace: (factionId1: string, factionId2: string) => void
  formAlliance: (factionId1: string, factionId2: string) => void
  checkHeroDeath: (heroId: string) => void
  handleBattleResult: (heroId: string, damage: number) => void
  // 动画状态
  showHeroDeathAnimation: boolean
  // 阵亡动画数据快照：触发动画时保存死亡英雄与目标城堡
  // （英雄随后即从 heroes 数组移除，组件不能再反查，必须消费此快照）
  deathAnimation: { hero: Hero; castle: Castle } | null
  setShowHeroDeathAnimation: (show: boolean) => void
  // 当前战斗目标（用于战斗结束后清理地图实体）
  currentBattleEntityId: string | null
  setCurrentBattleEntityId: (id: string | null) => void
  // 当前攻城战目标城堡 id（野战时为 null）
  currentBattleCastleId: string | null
  setCurrentBattleCastleId: (id: string | null) => void
  // 当前敌方英雄野战目标 id（攻击大地图上的非己方英雄时设置，野战以外为 null）
  currentBattleEnemyHeroId: string | null
  setCurrentBattleEnemyHeroId: (id: string | null) => void
  engageWorldHero: (attackerHeroId: string, defenderHeroId: string) => boolean
  // 结束战斗并处理后续（移除怪物/给经验/英雄死亡/返回地图）
  finishBattle: (result: 'victory' | 'defeat' | 'draw' | 'retreat') => void
  // 部队调度：在英雄与城堡之间转移兵力（direction: 'toCastle' 英雄->城堡, 'toHero' 城堡->英雄）
  transferUnits: (heroId: string, castleId: string, unitType: string, count: number, direction: 'toCastle' | 'toHero') => void
  // 训练场：升级城堡驻军或附近英雄的士兵（heroId 缺省时升级驻军）
  upgradeUnit: (castleId: string, fromUnitType: string, toUnitType: string, count: number, heroId?: string) => void
  // 判断英雄是否在城堡附近（相邻或同格）
  isHeroNearCastle: (heroId: string) => boolean
  // 收取城堡金库（英雄到达城堡周围时自动/手动触发）
  collectCastleGold: (heroId: string) => void
  // 设置城堡税率（0~0.5）
  setTaxRate: (castleId: string, rate: number) => void
  // 回合通知系统（资源获取 / AI 行动 / 建筑/生产完成）
  turnNotifications: { id: string; type: 'resource' | 'ai_action' | 'diplomacy' | 'construction'; message: string }[]
  addTurnNotification: (type: 'resource' | 'ai_action' | 'diplomacy' | 'construction', message: string) => void
  clearTurnNotifications: () => void
  // 待报告活动日志（本回合累积，下回合开始时刷新到 turnNotifications）
  pendingActivityLog: string[]
  addPendingActivity: (msg: string) => void
  // 城堡战斗模式：'raid' 抢夺 / 'siege' 攻城 / null（未选择）
  castleBattleMode: 'raid' | 'siege' | null
  // 城堡战斗选择提示（玩家攻击敌方城堡时弹出抢夺/攻城选择）
  castleBattlePrompt: { castleId: string; heroId: string } | null
  setCastleBattlePrompt: (prompt: { castleId: string; heroId: string } | null) => void
  resolveCastleBattle: (mode: 'raid' | 'siege') => void
  // AI 回合进行中（控制全屏遮罩显示）
  aiTurnActive: boolean
  // 战斗奖励（胜利后展示在结算弹窗）
  battleRewards: {
    exp: number
    gold: number
    items: { name: string; icon: string }[]
    bossKilled: boolean
    levelUp: boolean
    newLevel: number
  } | null
  clearBattleRewards: () => void
  // 中立部队招募提示（战斗力碾压时怪物想加入我方）
  // army 为完整混编队伍（支持多兵种），保持与 MapEntity.data.army 一致的结构
  recruitPrompt: { entityId: string; heroId: string; army: { unitType: string; count: number }[] } | null
  acceptRecruit: () => void
  rejectRecruit: () => void
  // 怪物逃跑提示（战斗力碾压时怪物逃跑并留下战利品）
  fleeLootPrompt: {
    entityId: string
    heroId: string
    armyDesc: string
    gold: number
    item: { name: string; icon: string } | null
    itemData: Item | null
  } | null
  dismissFleeLoot: () => void
  // 中立部落系统：贿赂（花金币提升好感，≥100归顺）
  bribeTribe: (entityId: string, heroId: string) => void
  // 中立部落系统：发起攻打（同一部落每回合最多一次）
  attackTribe: (entityId: string, heroId: string) => boolean
  // 中立部落系统：升级附属地（消耗资源，提升朝贡等级）
  upgradeVassal: (entityId: string) => void
  // 中立部落系统：AI 攻打中立部落胜利后接管附属
  transferTribeOwnership: (entityId: string, newOwnerFactionId: string) => void
  // 已击杀的 Boss 列表
  killedBosses: string[]
  // 神器：帝王之剑（集齐三大Boss获得）
  hasEmperorSword: boolean
  // 怪物定期刷新：上次刷新回合（每 10 回合刷新一波新怪物）
  lastMonsterRefreshTurn: number
  refreshMonsters: () => void
  // 地下城相关
  enterDungeon: (dungeonId: string, heroId: string) => void
  exitDungeon: (heroId: string) => void
  // 检查并完成任务
  checkTasks: () => void
  // 领取任务奖励
  claimTaskReward: (taskId: string) => void
  claimedTaskIds: string[]
  narrativeScene: NarrativeScene | null
  resolveNarrativeChoice: (choiceId: string) => void
  queueNarrativeScene: (scene: NarrativeScene) => void
  // 调试秘籍入口；返回是否识别并成功执行。
  executeDebugCheat: (command: string) => boolean
}

// 初始资源（增加初始资源量，让前期发展更顺畅）
export const useGameStore = create<GameStore>((set, get) => ({
  // Initial state
  turn: 1,
  phase: 'player',
  resources: initialResources,
  heroes: [],
  castles: [],
  mapEntities: [],
  selectedHero: null,
  gamePhase: 'menu',
  tasks: [],
  factions: [],
  gameOver: null,
  allianceRequests: [],
showHeroDeathAnimation: false,
deathAnimation: null,
currentBattleEntityId: null,
currentBattleCastleId: null,
currentBattleEnemyHeroId: null,
turnNotifications: [],
aiTurnActive: false,
recruitPrompt: null,
fleeLootPrompt: null,
pendingActivityLog: [],
castleBattleMode: null,
castleBattlePrompt: null,
  killedBosses: [],
  hasEmperorSword: false,
  lastMonsterRefreshTurn: 0,
  battleRewards: null,
  mapSize: 80,
  terrain: [],
  currentLayer: 'main',
  dungeons: [],
  currentDungeonId: null,
  claimedTaskIds: [],
  narrativeScene: null,
  storyFlags: {},
  reputation: 0,
  oathBroken: 0,
  pendingStoryEvents: {},
  monstersKilled: 0,
  resourcesCollected: 0,
  exploredTiles: {},
  movingHeroId: null,

  // Actions
  startNewGame: () => {
    const MAP_SIZE = 80
    // 生成主地图地形（含森林/沙漠/山脉/水域/雪地/道路，更复杂真实）
    const terrain = generateTerrain(MAP_SIZE, false) as string[][]

    // 强制关键位置可通行：玩家城堡/英雄、敌方城堡/英雄
    const forcePassable = (x: number, y: number) => {
      if (terrain[y] && terrain[y][x]) terrain[y][x] = 'grass'
    }
    // 玩家城堡 (8,8)、英雄 (10,10) 周围一格保证可通行
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        forcePassable(8 + dx, 8 + dy)
        forcePassable(10 + dx, 10 + dy)
      }
    }
    // 敌方城堡位置保证可通行
    forcePassable(65, 12)
    forcePassable(64, 12)
    forcePassable(66, 12)
    forcePassable(12, 65)
    forcePassable(12, 64)
    forcePassable(12, 66)
    forcePassable(68, 65)
    forcePassable(68, 64)
    forcePassable(68, 66)

    // 战略据点之间必须存在至少一条可达走廊，否则持久战争任务会创建成功却永远无法行军。
    // carveCorridor 抽出到 mapStructureUtils，这里收集走廊格子用于实体预留
    const strategicCorridorPositions: Position[] = []
    const carveStrategic = (from: Position, to: Position) => {
      strategicCorridorPositions.push(...carveCorridor(terrain as any, from, to, 'road'))
    }
    carveStrategic({ x: 64, y: 12 }, { x: 10, y: 10 })
    carveStrategic({ x: 12, y: 64 }, { x: 10, y: 10 })
    carveStrategic({ x: 68, y: 64 }, { x: 10, y: 10 })

    // 连通性修复：forest 改障碍后，用 ensureConnectivity 保证关键锚点全连通
    // 锚点含玩家/城堡/Boss 角落/传送门近似位置；generateMapEntities 末尾会再修复一次
    ensureConnectivity(terrain as any, [
      { x: 10, y: 10 }, { x: 8, y: 8 },
      { x: 65, y: 12 }, { x: 12, y: 65 }, { x: 68, y: 65 },
      { x: 72, y: 8 }, { x: 8, y: 72 }, { x: 72, y: 72 },
      { x: 40, y: 30 }, { x: 30, y: 50 }, { x: 48, y: 67 }
    ])
    // 保留原兜底：若仍可达率过低，沿玩家行列清理一圈
    if (reachableCount(terrain as any, { x: 10, y: 10 }) < MAP_SIZE * MAP_SIZE * 0.5) {
      for (let i = 0; i < MAP_SIZE; i += 1) {
        forcePassable(i, 10)
        forcePassable(10, i)
      }
    }

    const hero = createInitialHero()
    const castle = createInitialCastle()
    const enemyCastle1 = createEnemyCastle('castle_enemy_1', 'enemy_1', 65, 12)
    const enemyCastle2 = createEnemyCastle('castle_enemy_2', 'enemy_2', 12, 65)
    const enemyCastle3 = createEnemyCastle('castle_enemy_3', 'enemy_3', 68, 65)
    // 生成中立城堡（可攻打占领），分布在玩家与敌方势力之间的中间地带
    const neutralCastles = generateNeutralCastles()
    // 强制中立城堡位置及其周围一格可通行
    neutralCastles.forEach(nc => {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          forcePassable(nc.position.x + dx, nc.position.y + dy)
        }
      }
    })
    // 英雄出生在城堡相邻格而不是城堡本身，且这些格子已经被强制为可通行。
    const eh1Pos = { x: 64, y: 12 }
    const eh2Pos = { x: 12, y: 64 }
    const eh3Pos = { x: 68, y: 64 }
    // 生成地图实体，并传入玩家位置和战力以生成周边弱怪
    const playerPower = calculateHeroPower(hero)
    const entities = generateMapEntities(terrain, hero.position, playerPower, [
      hero.position,
      castle.position,
      enemyCastle1.position,
      enemyCastle2.position,
      enemyCastle3.position,
      ...neutralCastles.map(nc => nc.position),
      eh1Pos,
      eh2Pos,
      eh3Pos,
      ...strategicCorridorPositions
    ], castle.position)
    const factions = createInitialFactions()
    const tasks = createInitialTasks()
    const dungeons = generateDungeons()

    // 创建两个敌方英雄（之前缺失，导致 AI 回合无英雄可行动、无行动通知）
    // 敌方英雄放在其城堡附近的可通行格上
    const enemyHero1: Hero = {
      id: 'hero_enemy_1',
      name: '莫甘娜',
      factionId: 'enemy_1',
      level: 4,
      exp: 0,
      hp: 160,
      maxHp: 160,
      mana: 20,
      maxMana: 20,
      attributes: { attack: 6, defense: 5, mana: 20, knowledge: 8 },
      skills: [],
      skillPoints: 0,
      equipment: { weapon: null, armor: null, accessory: null },
      potions: [],
      buffs: [],
      actionPoints: 6,
      maxActionPoints: 6,
      position: eh1Pos,
      army: { slots: [
        { unitType: 'Goblin', count: 35, followingHero: true },
        { unitType: 'Orc', count: 16, followingHero: true },
        { unitType: 'Wolf', count: 12, followingHero: true }
      ] },
      inventory: []
    }
    const enemyHero2: Hero = {
      id: 'hero_enemy_2',
      name: '死亡领主',
      factionId: 'enemy_2',
      level: 4,
      exp: 0,
      hp: 170,
      maxHp: 170,
      mana: 16,
      maxMana: 16,
      attributes: { attack: 7, defense: 4, mana: 16, knowledge: 7 },
      skills: [],
      skillPoints: 0,
      equipment: { weapon: null, armor: null, accessory: null },
      potions: [],
      buffs: [],
      actionPoints: 6,
      maxActionPoints: 6,
      position: eh2Pos,
      army: { slots: [
        { unitType: 'Skeleton', count: 40, followingHero: true },
        { unitType: 'Zombie', count: 20, followingHero: true },
        { unitType: 'Ghost', count: 8, followingHero: true }
      ] },
      inventory: []
    }
    const enemyHero3: Hero = {
      id: 'hero_enemy_3',
      name: '大祭司伊格尼斯',
      factionId: 'enemy_3',
      level: 5,
      exp: 0,
      hp: 165,
      maxHp: 165,
      mana: 25,
      maxMana: 25,
      attributes: { attack: 5, defense: 5, mana: 25, knowledge: 10 },
      skills: [],
      skillPoints: 0,
      equipment: { weapon: null, armor: null, accessory: null },
      potions: [],
      buffs: [],
      actionPoints: 6,
      maxActionPoints: 6,
      position: eh3Pos,
      army: { slots: [
        { unitType: 'Infernal', count: 12, followingHero: true },
        { unitType: 'RiftMage', count: 4, followingHero: true },
        { unitType: 'Demon', count: 5, followingHero: true }
      ] },
      inventory: []
    }

    // ★ 重新计算所有势力的真实战力（替代 createInitialFactions 中硬编码的 100/150/120）
    // 此前硬编码值远低于实际战力（英雄+驻军），导致外交面板开局就显示过低
    const allHeroes = [hero, enemyHero1, enemyHero2, enemyHero3]
    const allCastles = [castle, enemyCastle1, enemyCastle2, enemyCastle3, ...neutralCastles]
    const factionsWithRealPower = factions.map(faction => ({
      ...faction,
      power: calculateFactionPower(
        { heroes: allHeroes, castles: allCastles } as GameState,
        faction.id
      )
    }))

    set({
      turn: 1,
      phase: 'player',
      resources: initialResources,
      heroes: allHeroes,
      castles: allCastles,
      mapEntities: entities,
      selectedHero: hero.id,
      gamePhase: 'map',
      tasks,
      factions: factionsWithRealPower,
      gameOver: null,
      allianceRequests: [],
      mapSize: MAP_SIZE,
      terrain,
      currentLayer: 'main',
      dungeons,
      currentDungeonId: null,
      killedBosses: [],
      hasEmperorSword: false,
      lastMonsterRefreshTurn: 0,
      claimedTaskIds: [],
turnNotifications: [],
aiTurnActive: false,
recruitPrompt: null,
fleeLootPrompt: null,
battleRewards: null,
      narrativeScene: getNarrativeScene('story_prologue'),
      storyFlags: {},
      reputation: 0,
      oathBroken: 0,
      pendingStoryEvents: {},
      monstersKilled: 0,
      resourcesCollected: 0,
      pendingActivityLog: [],
      movingHeroId: null,
      castleBattleMode: null,
      castleBattlePrompt: null,
      // 初始化战争迷雾：基于玩家英雄初始视野
      exploredTiles: { main: computeVisibleTiles([hero], MAP_SIZE) }
    })
  },

  setGamePhase: (phase) => set({ gamePhase: phase }),

  selectHero: (heroId) => set({ selectedHero: heroId }),

  moveHero: (heroId, position) => {
    const state = get()
    if (state.movingHeroId) return
    const hero = state.heroes.find(h => h.id === heroId)
    if (!hero) return
    if (hero.position.x === position.x && hero.position.y === position.y) return

    // 获取当前层地形（主地图 / 地下城）
    const getActiveTerrain = (): string[][] => {
      if (state.currentLayer === 'dungeon' && state.currentDungeonId) {
        const dung = state.dungeons.find(d => d.id === state.currentDungeonId)
        if (dung?.terrain && dung.terrain.length) return dung.terrain
        // 兜底：现场生成一份（不持久化，仅用于本次寻路）
        return generateTerrain(dung?.size || 30, true, state.currentDungeonId) as unknown as string[][]
      }
      return state.terrain && state.terrain.length ? state.terrain : generateTerrain(state.mapSize || 80, false) as unknown as string[][]
    }
    const terrain = getActiveTerrain()

    const inDungeonAtStart = state.currentLayer === 'dungeon' && Boolean(state.currentDungeonId)
    const pathEntities = inDungeonAtStart
      ? (state.dungeons.find(d => d.id === state.currentDungeonId)?.entities || [])
      : state.mapEntities
    const blockedPositions = new Set<string>()
    pathEntities
      .filter(blocksPathTraversal)
      .forEach(entity => blockedPositions.add(`${entity.position.x}-${entity.position.y}`))
    if (!inDungeonAtStart) {
      state.castles.forEach(castle => blockedPositions.add(`${castle.position.x}-${castle.position.y}`))
      state.heroes
        .filter(other => other.id !== heroId)
        .forEach(other => blockedPositions.add(`${other.position.x}-${other.position.y}`))
    }

    // 单位与己方建筑不可作为落脚点；敌方城堡在路径末端由交互逻辑处理。
    const destinationHero = !inDungeonAtStart
      ? state.heroes.find(other => other.id !== heroId && other.position.x === position.x && other.position.y === position.y)
      : undefined
    const destinationCastle = !inDungeonAtStart
      ? state.castles.find(castle => castle.position.x === position.x && castle.position.y === position.y)
      : undefined
    // 中立城堡也允许玩家英雄走到格子上触发交互（与敌方城堡同理）
    const isAttackableCastle = destinationCastle
      && hero.factionId === 'player'
      && canAttackWorldCastle(state.factions, hero, destinationCastle)
    if (destinationHero || (destinationCastle && !isAttackableCastle)) {
      if (hero.factionId === 'player') ui.toast.warning('目标格已被单位或建筑占用')
      return
    }

    // BFS 寻路：绕开地形、建筑和单位；资源与宝箱允许作为途中格并自动拾取。
    // 长距离战略行军需要允许 BFS 覆盖整张当前地图；固定 2000 会让 80×80 地图上的
    // 合法远征路径在搜索到终点前被错误截断。
    const pathSearchLimit = getCurrentMapSize(state) ** 2
    let path = findPath(terrain as any, hero.position, position, pathSearchLimit, blockedPositions)
    if (!path || path.length === 0) {
      // 找不到路径：原地不动（仅玩家英雄提示，AI静默）
      if (hero.factionId === 'player') {
        ui.toast.warning(`${hero.name} 无法到达该位置（路径被阻挡）`)
      }
      return
    }

    // 受行动力限制：截断路径
    if (path.length > hero.actionPoints) {
      path = path.slice(0, hero.actionPoints)
    }
    if (path.length === 0) return

    const layerKey = getCurrentLayerKey(state)
    const mapSize = getCurrentMapSize(state)

    // 处理某个格子上的实体（自动吃资源/宝箱；遇敌开战；传送）
    // 返回 true 表示应中断后续移动
    const handleEntityAt = (pos: Position): boolean => {
      const cur = get()
      const curHero = cur.heroes.find(h => h.id === heroId)
      if (!curHero) return true

      const inDungeon = cur.currentLayer === 'dungeon' && cur.currentDungeonId

      // ★ 攻城战检测：玩家英雄踩到敌方或中立城堡 → 弹出抢夺/攻城选择（中断移动）
      // 注意：仅在主地图层检测（地下城无城堡）；AI 英雄攻城由 AIManager 自动结算，不走战斗界面
      if (!inDungeon) {
        const castle = cur.castles.find(c => c.position.x === pos.x && c.position.y === pos.y)
        if (castle && (castle.owner === 'enemy' || castle.owner === 'neutral') && curHero.factionId === 'player') {
          if (!canAttackWorldCastle(cur.factions, curHero, castle)) {
            ui.toast.warning('当前未与该势力宣战，无法攻击其城堡')
            return true
          }
          // 驻军为空且城墙已破 → 直接占领（避免空战斗）
          if (castle.garrison.slots.length === 0 && castle.wallHp <= castle.maxWallHp * 0.1) {
            const heroes = spendWorldAttackActionPoint(cur.heroes, curHero.id)
            if (!heroes) {
              ui.toast.warning('行动力不足，无法占领城堡')
              return true
            }
            set({ heroes })
            get().occupyCastle(castle.id, 'player')
            return true
          }
          // 弹出抢夺/攻城选择（不直接进入战斗，等待玩家选择）
          set({
            castleBattlePrompt: { castleId: castle.id, heroId: curHero.id },
            currentBattleCastleId: castle.id,
            currentBattleEntityId: null
          })
          return true // 中断移动，等待玩家选择抢夺或攻城
        }
      }

      const activeEntities = inDungeon
        ? (cur.dungeons.find(d => d.id === cur.currentDungeonId)?.entities || [])
        : cur.mapEntities
      const entity = activeEntities.find(e => e.position.x === pos.x && e.position.y === pos.y)
      if (!entity) return false

      const removeEntityFromCurrentLayer = (entityId: string) => {
        if (inDungeon) {
          return {
            dungeons: cur.dungeons.map(d =>
              d.id === cur.currentDungeonId
                ? { ...d, entities: d.entities.filter(e => e.id !== entityId) }
                : d
            )
          }
        }
        return { mapEntities: cur.mapEntities.filter(e => e.id !== entityId) }
      }

      if (entity.type === 'resource') {
        // 自动拾取资源，继续移动
        const resourceType = entity.data.resourceType as keyof Resources
        if (curHero.factionId !== 'player') {
          const amount = Math.max(0, Math.floor(entity.data.amount || 0))
          set({
            factions: cur.factions.map(faction => {
              if (faction.id !== curHero.factionId) return faction
              const ai = ensureFactionAIState(faction)
              return {
                ...faction,
                ai: {
                  ...ai,
                  resources: { ...ai.resources, [resourceType]: ai.resources[resourceType] + amount }
                }
              }
            }),
            ...removeEntityFromCurrentLayer(entity.id)
          })
          get().addTurnNotification('ai_action', `${curHero.name} 为所属势力收集 ${amount} ${RESOURCE_NAMES[resourceType] || '资源'}`)
          return false
        }
        const amount = applyLuck(curHero, entity.data.amount)
        const newResources = { ...cur.resources }
        newResources[resourceType] += amount
        set({
          resources: newResources,
          ...removeEntityFromCurrentLayer(entity.id),
          resourcesCollected: cur.resourcesCollected + 1
        })
        get().checkTasks()
        ui.toast.success(`拾取 ${amount} ${RESOURCE_NAMES[resourceType] || '资源'}`)
        return false // 继续移动
      } else if (entity.type === 'chest') {
        // 自动开宝箱，继续移动
        const loot = entity.data.loot
        if (entity.data.specialEvent === 'father_legacy') {
          const legacyItems = createRoyalLegacyItems()
          set({
            heroes: cur.heroes.map(candidate => candidate.id === curHero.id
              ? { ...candidate, inventory: [...(candidate.inventory || []), ...legacyItems] }
              : candidate),
            ...removeEntityFromCurrentLayer(entity.id),
            storyFlags: { ...cur.storyFlags, fatherLegacyFound: true },
            narrativeScene: createFatherLegacyScene()
          })
          ui.toast.success('获得皇家宝剑与皇家宝甲')
          return true
        }
        const newResources = { ...cur.resources }
        let lootMsg = '获得宝箱'
        if (loot.type === 'gold') {
          // 宝箱金币按商会等级加成：+10% × 商会等级
          const nearestPlayerCastle = cur.castles
            .filter(c => c.owner === 'player')
            .sort((a, b) =>
              (Math.abs(a.position.x - curHero.position.x) + Math.abs(a.position.y - curHero.position.y)) -
              (Math.abs(b.position.x - curHero.position.x) + Math.abs(b.position.y - curHero.position.y))
            )[0]
          const chamberLevel = nearestPlayerCastle?.buildings.find(b => b.type === 'chamber_of_commerce')?.level || 0
          const boostedAmount = applyLuck(curHero, Math.floor(loot.amount * (1 + chamberLevel * 0.1)))
          newResources.gold += boostedAmount
          lootMsg = `宝箱：获得 ${boostedAmount} 金币${chamberLevel > 0 ? `（商会加成 +${chamberLevel * 10}%）` : ''}`
        } else if (loot.type === 'resource') {
          const luckyAmount = applyLuck(curHero, loot.amount)
          newResources[loot.resourceType as keyof Resources] += luckyAmount
          lootMsg = `宝箱：获得 ${luckyAmount} ${RESOURCE_NAMES[loot.resourceType] || '资源'}（幸运术已结算）`
        } else if (loot.type === 'equipment') {
          // 装备加入英雄背包：优先用 loot.itemData（generateRandomLoot 生成的完整对象），
          // 旧格式 loot.item==='random_weapon' 走 rollRandomDrop 兜底（attack 不再固定 3）
          let newItem: Item
          if (loot.itemData) {
            newItem = { ...(loot.itemData as Item), id: `item_${Date.now()}` }
          } else {
            const dropped = rollRandomDrop(false, 0.8)
            newItem = dropped
              ? { ...dropped, id: `item_${Date.now()}` }
              : { id: `item_${Date.now()}`, name: loot.itemName || '神秘装备', type: 'weapon', attack: 9, levelRequired: 1 }
          }
          get().addItemToInventory(curHero.id, newItem)
          lootMsg = `宝箱：获得装备 ${newItem.name}${newItem.attack ? `（攻击 +${newItem.attack}）` : ''}`
        } else if (loot.type === 'potion') {
          // 药水加入英雄背包
          const newPotion: Potion = {
            id: `potion_${Date.now()}`,
            name: loot.name || '治疗药水',
            type: 'heal_hp',
            value: loot.value || 50,
            icon: '🧪',
            description: '从宝箱中获得的药水'
          }
          get().updateHero(curHero.id, {
            potions: [...curHero.potions, newPotion]
          })
          lootMsg = `宝箱：获得 ${newPotion.name}`
        }
        set({
          resources: newResources,
          ...removeEntityFromCurrentLayer(entity.id)
        })
        ui.toast.success(lootMsg)
        return false // 继续移动
      } else if (entity.type === 'monster') {
        // 遇敌开战，中断移动
        const unitConfig = UNIT_CONFIGS[entity.data.unitType]
        const isBoss = unitConfig?.isBoss === true
        const heroPower = calculateHeroPower(curHero)
        const monsterPower = calculateMapEntityPower(entity)

        // ★ AI 英雄遇怪物：自动结算，不进入战斗界面
        // 修复 bug：AI 回合时 AI 英雄踩到怪物会错误触发战斗界面，且无玩家英雄时战斗地图为空
        if (curHero.factionId !== 'player') {
          if (heroPower >= monsterPower * 1.2) {
            // AI 英雄击败怪物：移除怪物实体
            set({ ...removeEntityFromCurrentLayer(entity.id) })
          } else {
            // AI 英雄不敌怪物：受到伤害（HP 损失 30%），怪物保留
            const damage = Math.floor(curHero.maxHp * 0.3)
            set({
              heroes: cur.heroes.map(h =>
                h.id === curHero.id ? { ...h, hp: Math.max(1, h.hp - damage) } : h
              )
            })
          }
          return true // 中断移动
        }

        const heroesAfterAttack = spendWorldAttackActionPoint(cur.heroes, curHero.id)
        if (!heroesAfterAttack) {
          ui.toast.warning('行动力不足，无法攻击野怪')
          return true
        }
        // 进入战斗、Boss 前置剧情、招募或逃跑都属于一次完整遭遇，只扣一次。
        set({ heroes: heroesAfterAttack })

        // 玩家英雄：正常触发战斗界面或招募提示
        const bossSceneById: Record<string, string> = {
          bosslichking: 'story_boss_lich',
          bossreddragon: 'story_boss_dragon',
          bossdemonlord: 'story_boss_demon',
          bossemperorsoul: 'story_boss_emperor'
        }
        const bossSceneId = isBoss ? bossSceneById[unitConfig?.id || ''] : undefined
        if (bossSceneId && !cur.storyFlags[`scene_${bossSceneId}`]) {
          const scene = getNarrativeScene(bossSceneId)
          if (scene) {
            set({
              narrativeScene: scene,
              storyFlags: {
                ...cur.storyFlags,
                [`scene_${bossSceneId}`]: true,
                pendingBattleEntityId: entity.id
              }
            })
            return true
          }
        }
        const monsterArmy = (entity.data.army as MixedArmySlot[] | undefined)
          ?? (entity.data.unitType ? [{ unitType: entity.data.unitType, count: entity.data.count }] : [])
        // 玩家达到界面定义的“碾压”战力（2倍以上）且非 Boss 时，怪物可能：
        //   1) 被军威折服，主动归顺（招募）
        //   2) 畏惧逃跑，留下战利品（逃跑+掉落）
        //   3) 仍然战斗
        // 总体 30% 战斗；另外 70% 在招募与逃跑间等分，混编队伍整体处理。
        if (!isBoss && !entity.data.forceBattle && heroPower >= monsterPower * MONSTER_OVERWHELM_POWER_RATIO) {
          const outcome = chooseOverwhelmedMonsterOutcome(Math.random())
          if (outcome === 'recruit') {
            // 35% 概率：招募
            set({
              recruitPrompt: {
                entityId: entity.id,
                heroId: curHero.id,
                army: monsterArmy.map(slot => ({ unitType: slot.unitType, count: slot.count }))
              }
            })
          } else if (outcome === 'flee') {
            // 35% 概率：逃跑 + 战利品
            const armyDesc = monsterArmy.map(slot => `${UNIT_CONFIGS[slot.unitType]?.name || slot.unitType}×${slot.count}`).join('、')
            // 战利品：金币 = 怪物战力/8 + 怪物数量 × 随机(3~10)
            const monsterCount = monsterArmy.reduce((s, slot) => s + slot.count, 0)
            const fleeGold = Math.floor(monsterPower / 8 + monsterCount * (3 + Math.random() * 7))
            // 掉落装备：50% 概率掉一件非Boss装备
            const powerRatio = monsterPower / Math.max(1, heroPower)
            const fleeItem = Math.random() < 0.5 ? rollRandomDrop(false, powerRatio) : null
            const fleeItemDisplay = fleeItem
              ? { name: fleeItem.name, icon: fleeItem.type === 'weapon' ? '⚔️' : fleeItem.type === 'armor' ? '🛡️' : '💍' }
              : null

            // 移除怪物实体，给予战利品
            const layerUpdate = (cur.currentLayer === 'dungeon' && cur.currentDungeonId)
              ? {
                  dungeons: cur.dungeons.map(d =>
                    d.id === cur.currentDungeonId
                      ? { ...d, entities: d.entities.filter(e => e.id !== entity.id) }
                      : d
                  )
                }
              : { mapEntities: cur.mapEntities.filter(e => e.id !== entity.id) }

            // 给金币
            const newResources = { ...cur.resources, gold: cur.resources.gold + fleeGold }
            // 给装备（放入英雄背包）
            let updatedHeroes = heroesAfterAttack
            if (fleeItem) {
              updatedHeroes = heroesAfterAttack.map(h =>
                h.id === curHero.id
                  ? { ...h, inventory: [...(h.inventory || []), fleeItem] }
                  : h
              )
            }

            set({
              ...layerUpdate,
              resources: newResources,
              heroes: updatedHeroes,
              fleeLootPrompt: {
                entityId: entity.id,
                heroId: curHero.id,
                armyDesc,
                gold: fleeGold,
                item: fleeItemDisplay,
                itemData: fleeItem
              }
            })
          } else {
            // 30% 概率：战斗
            set({ gamePhase: 'battle', currentBattleEntityId: entity.id, currentBattleCastleId: null })
          }
        } else {
          // 防御性清除 currentBattleCastleId，避免上次取消城堡战斗残留导致错误进入攻城战
          set({ gamePhase: 'battle', currentBattleEntityId: entity.id, currentBattleCastleId: null })
        }
        return true // 中断
      } else if (entity.type === 'teleport') {
        // 传送，中断移动
        if (entity.data.isExit) {
          get().exitDungeon(curHero.id)
        } else if (entity.data.dungeonId) {
          get().enterDungeon(entity.data.dungeonId, curHero.id)
        }
        return true // 中断
      }
      // neutral_city / artifact / neutral_tribe：到达即停（不再继续移动）
      // 中立部落通过 MapEntityInfo 弹窗交互（攻打/贿赂/升级），不自动开战
      return true
    }

    // 玩家方英雄：逐格动画移动，每步重绘地图、更新战争迷雾，并自动处理途中实体
    if (hero.factionId === 'player') {
      let idx = 0
      const STEP_MS = 90
      set({ movingHeroId: heroId })
      const finishMovement = () => {
        if (get().movingHeroId === heroId) set({ movingHeroId: null })
      }
      const step = () => {
        const cur = get()
        if (cur.movingHeroId !== heroId) return
        if (idx >= path!.length) {
          finishMovement()
          AudioManager.play('move')
          // 玩家英雄移动结束后自动收取相邻城堡金库税收
          get().collectCastleGold(heroId)
          return
        }
        const next = path![idx]
        // 怪物、部落、遗迹等实体以及敌方城堡都在相邻格触发交互，
        // 英雄不会先站到它们的格子上，从根源上避免视觉与逻辑重叠。
        const snapshot = get()
        const currentEntities = snapshot.currentLayer === 'dungeon' && snapshot.currentDungeonId
          ? (snapshot.dungeons.find(d => d.id === snapshot.currentDungeonId)?.entities || [])
          : snapshot.mapEntities
        const blockingEntity = currentEntities.find(entity =>
          entity.position.x === next.x && entity.position.y === next.y && blocksPathTraversal(entity)
        )
        const blockingCastle = snapshot.currentLayer === 'main' && snapshot.castles.some(castle =>
          castle.position.x === next.x && castle.position.y === next.y &&
          castle.owner !== 'player'
        )
        const blockingHero = snapshot.currentLayer === 'main' && snapshot.heroes.some(other =>
          other.id !== heroId && other.position.x === next.x && other.position.y === next.y
        )
        if (blockingEntity || blockingCastle || blockingHero) {
          const isRequestedDestination = idx === path!.length - 1
            && next.x === position.x
            && next.y === position.y
          if (isRequestedDestination && !blockingHero) {
            finishMovement()
            handleEntityAt(next)
          } else {
            // 行进期间若刷新或移动产生了新阻挡，基于最新占位自动绕行；
            // 不把途中单位当作玩家主动选择的战斗目标。
            finishMovement()
            get().moveHero(heroId, position)
          }
          return
        }
        // 先检查目标格实体：遇敌/传送则原地中断（不走进去，保持当前格）
        // 这里采用“走进该格再触发”的方式：更新位置后处理实体
        const heroes = cur.heroes.map(h =>
          h.id === heroId
            ? { ...h, position: next, actionPoints: Math.max(0, h.actionPoints - 1) }
            : h
        )
        // 性能优化：只有移动的英雄视野会变化，无需重算所有玩家英雄；
        // 增量合并在无新揭示格子时返回原引用，避免 GameMap fogOfWar 无谓重算
        const movedHero = heroes.find(h => h.id === heroId)!
        const exploredTiles = mergeExploredIncremental(
          cur.exploredTiles,
          layerKey,
          computeVisibleTiles([movedHero], mapSize)
        )
        set({ heroes, exploredTiles })
        if (idx === 0) AudioManager.play('move')

        // 处理该格实体
        const stop = handleEntityAt(next)
        idx++
        if (stop) {
          finishMovement()
          return // 中断后续移动
        }
        setTimeout(step, STEP_MS)
      }
      step()
      return
    }

    // AI 英雄：直接跳到路径终点（不逐格动画），扣行动力，处理终点实体
    const finalPos = path[path.length - 1]
    const updatedHeroes = state.heroes.map(h =>
      h.id === heroId
        ? { ...h, position: finalPos, actionPoints: Math.max(0, h.actionPoints - path.length) }
        : h
    )
    // AI 英雄移动不影响玩家视野（computeVisibleTiles 只用 player 英雄），无需更新 exploredTiles
    set({ heroes: updatedHeroes })
    handleEntityAt(finalPos)
  },

  endTurn: () => {
    const initialState = get()
    const allianceLimit = enforcePlayerAllianceLimit(initialState.factions)
    if (allianceLimit.dissolvedFactionIds.length > 0) {
      set({ factions: allianceLimit.factions })
      const names = allianceLimit.dissolvedFactionIds
        .map(id => initialState.factions.find(faction => faction.id === id)?.name || id)
        .join('、')
      get().addPendingActivity(`🤝 同盟数量超过上限，已自动解除与 ${names} 的同盟关系`)
      ui.toast.warning(`同盟数量超过上限，已自动解除与 ${names} 的关系`)
    }
    const state = get()

    // 计算资源产出
    let production: Resources = { gold: 0, wood: 0, ore: 0, gems: 0, sulfur: 0, mercury: 0, food: 0 }

    state.castles.forEach(castle => {
      if (castle.owner === 'player') {
        // 每座己方城堡提供基础贸易税，保证未建市场的开局也有稳定金币收入。
        production.gold += 150
        // 商会加成：市场金币收益 +10% × 商会等级 + 商会自身额外 100 金币 × 商会等级
        const marketBuilding = castle.buildings.find(b => b.type === 'market')
        const chamberBuilding = castle.buildings.find(b => b.type === 'chamber_of_commerce')
        // 市场基础产出（单独处理以便商会加成）
        if (marketBuilding) {
          const marketConfig = BUILDING_CONFIGS.market
          const baseProd = marketConfig.production!(marketBuilding.level)
          const baseGold = baseProd.gold || 0
          production.gold += baseGold
          // 商会百分比加成
          if (chamberBuilding) {
            const chamberBoost = Math.floor(baseGold * 0.1 * chamberBuilding.level)
            production.gold += chamberBoost
          }
        }
        // 其他建筑（含商会自身的 production = 100×等级）
        castle.buildings.forEach(building => {
          if (building.type === 'market') return  // 已单独处理
          const config = BUILDING_CONFIGS[building.type]
          if (config?.production) {
            const prod = config.production(building.level)
            Object.entries(prod).forEach(([key, val]) => {
              if (val) {
                production[key as keyof Resources] += val
              }
            })
          }
        })
      }
    })

    // 重置英雄行动力，更新buff持续回合
    let updatedHeroes = state.heroes.map(hero => {
      const updatedBuffs = hero.buffs
        .map(buff => ({ ...buff, remainingTurns: buff.remainingTurns - 1 }))
        .filter(buff => buff.remainingTurns > 0)

      return {
        ...hero,
        actionPoints: hero.maxActionPoints,
        buffs: updatedBuffs
      }
    })

    // 食物消耗：每个英雄 2 食物，每个士兵 1 食物
    let foodConsumption = 0
    updatedHeroes.forEach(hero => {
      if (hero.factionId === 'player' && hero.hp > 0) {
        foodConsumption += 2
        hero.army.slots.forEach(slot => {
          foodConsumption += slot.count
        })
      }
    })

    let currentFood = state.resources.food + production.food - foodConsumption
    let desertionMessage = ''

    // 食物不足 → 士兵逃亡
    if (currentFood < 0) {
      currentFood = 0
      // 每个玩家英雄的部队逃亡 10%（少于1则固定逃亡1个）
      updatedHeroes = updatedHeroes.map(hero => {
        if (hero.factionId !== 'player' || hero.hp <= 0) return hero
        const newSlots = hero.army.slots.map(slot => {
          const desertion = Math.max(1, Math.floor(slot.count * 0.1))
          const newCount = Math.max(0, slot.count - desertion)
          return { ...slot, count: newCount }
        }).filter(s => s.count > 0)
        return { ...hero, army: { slots: newSlots } }
      })
      desertionMessage = '⚠️ 食物耗尽！部队发生逃亡（每支部队损失10%兵力）'
    }

    // ========== 中立部落系统：每回合处理 ==========
    // 1) 中立部落（未被附属）：原始部队每回合按级别增加
    // 2) 玩家附属地：按朝贡等级朝贡资源给玩家
    // 3) AI 附属地：朝贡资源给对应 AI 势力（直接加到 AI 资源池，AIManager 内部处理；这里只显示通知）
    let tribeGrowthMessage = ''
    let playerTributeMessage = ''
    const updatedMapEntities = state.mapEntities.map(entity => {
      if (entity.type !== 'neutral_tribe') return entity
      const data = entity.data
      if (data.ownerFactionId === null) {
        // 中立：原始部队每回合按级别增加
        const growthPerSlot = data.level * 2  // 每个部队每回合 +level*2 个
        const newArmy = data.originalArmy.map((slot: { unitType: string; count: number; currentHp?: number }) => {
          const hpPerUnit = UNIT_CONFIGS[slot.unitType]?.hp || 1
          return {
            ...slot,
            count: slot.count + growthPerSlot,
            currentHp: slot.currentHp === undefined
              ? undefined
              : slot.currentHp + growthPerSlot * hpPerUnit
          }
        })
        return { ...entity, data: { ...data, originalArmy: newArmy } }
      } else if (data.ownerFactionId === 'player') {
// 玩家附属地朝贡：金币 100*level*tributeLevel，食物 8*level*tributeLevel
        const swordAllianceMultiplier = state.hasEmperorSword && state.storyFlags.soulMerged ? 1.15 : 1
        const tributeGold = Math.floor(100 * data.level * (data.tributeLevel || 1) * swordAllianceMultiplier)
        const tributeFood = Math.floor(8 * data.level * (data.tributeLevel || 1) * swordAllianceMultiplier)
        production.gold += tributeGold
        production.food += tributeFood
        if (!playerTributeMessage) {
          playerTributeMessage = `🏛️ 附属地朝贡：${data.name} +${tributeGold}金币 +${tributeFood}食物`
        } else {
          playerTributeMessage += `；${data.name} +${tributeGold}金币 +${tributeFood}食物`
        }
        return entity
      } else {
        // AI 势力附属地：朝贡通知（实际资源由 AIManager 处理，这里仅记录）
        return entity
      }
    })

    // 收集本回合新中立部队出现的信息（仅记录新部落增长通知，太频繁则不通知）
    void tribeGrowthMessage

    // 更新派系关系与停战回合。关系只由外交、战斗和占领事件改变，不再自动回到 0。
    // 同时重算每个势力的整体战力 = 所有英雄战力 + 所有城堡驻军战力
    const updatedFactions = state.factions.map(faction => {
      const newRelation = faction.relation

      // 减少停战回合
      const newPeaceTurns: Record<string, number> = {}
      Object.entries(faction.peaceTurns).forEach(([targetId, turns]) => {
        if (turns > 0) {
          newPeaceTurns[targetId] = turns - 1
        }
      })

      return {
        ...faction,
        relation: newRelation,
        peaceTurns: newPeaceTurns,
        power: calculateFactionPower(state, faction.id)
      }
    })

    // 检查游戏结束条件
    const gameOver = get().checkGameOver()

    // 建筑建造进度推进 + 人口增长 + 税收累积
    const constructionMessages: string[] = []
    const updatedCastles = state.castles.map(castle => {
      if (castle.owner !== 'player') return castle
      // ===== 人口增长（受税率影响）=====
      // 城墙耐久扩大 10 倍后，每 500 HP 仍对应原来一级人口容量。
      // 增长率公式：growthRate = 0.08 - taxRate × 0.32（转折点 25%）
      //   税率 0%  → +8%/回合（低税吸引移民，快速增长）
      //   税率 10% → +4.8%/回合（默认平衡点）
      //   税率 25% → 0%（零增长转折点）
      //   税率 30% → -1.6%/回合（开始流失）
      //   税率 50% → -8%/回合（高税导致人口严重流失）
      const newMaxPop = Math.floor(castle.maxWallHp / WALL_HP_PER_POPULATION_LEVEL) * 100
      const taxOffice = castle.buildings.find(building => building.type === 'tax_office')
      const effectiveTaxRate = taxOffice ? castle.taxRate : 0
      const growthRate = 0.08 - effectiveTaxRate * 0.32
      const growth = Math.floor(newMaxPop * growthRate)
      // 人口流失时不能低于 0；增长时不能超过上限
      const newPop = Math.max(0, Math.min(newMaxPop, castle.population + growth))
      let updated: Castle = { ...castle, maxPopulation: newMaxPop, population: newPop }

      // ===== 税收累积：taxGold = floor(population * taxRate * taxOfficeLevel) =====
      // 仅当城堡建有税收所时产出，金币累积在城堡金库（不自动计入总账）
      if (taxOffice) {
        const taxGold = Math.floor(updated.population * updated.taxRate * taxOffice.level)
        if (taxGold > 0) {
          updated = { ...updated, gold: updated.gold + taxGold }
        }
      }

      // ===== 建造进度推进 =====
      if (!updated.construction) return updated
      const con = updated.construction
      const newRemaining = con.remainingTurns - 1
      if (newRemaining <= 0) {
        // 建造完成
        const buildingConfig = BUILDING_CONFIGS[con.type]
        const existingBuilding = updated.buildings.find(b => b.type === con.type)
        let newBuildings: Building[]
        if (existingBuilding) {
          newBuildings = updated.buildings.map(b =>
            b.type === con.type ? { ...b, level: con.targetLevel } : b
          )
        } else {
          newBuildings = [...updated.buildings, { id: `building_${Date.now()}_${con.type}`, type: con.type, level: con.targetLevel }]
        }
        constructionMessages.push(`🏗️ ${buildingConfig.name} 升级到 Lv.${con.targetLevel}！`)
        return { ...updated, buildings: newBuildings, construction: null }
      }
      return { ...updated, construction: { ...con, remainingTurns: newRemaining } }
    })

    set({
      turn: state.turn + 1,
      phase: 'ai',
      resources: {
        gold: state.resources.gold + production.gold,
        wood: state.resources.wood + production.wood,
        ore: state.resources.ore + production.ore,
        gems: state.resources.gems + production.gems,
        sulfur: state.resources.sulfur + production.sulfur,
        mercury: state.resources.mercury + production.mercury,
        food: currentFood
      },
      heroes: updatedHeroes,
      factions: updatedFactions,
      mapEntities: updatedMapEntities,
      castles: updatedCastles,
      gameOver,
      narrativeScene: state.narrativeScene
    })

    // 建造完成提示（写入待报告活动日志，下一回合开始时在回合报告中显示）
    constructionMessages.forEach(msg => get().addPendingActivity(msg))
    if (constructionMessages.length > 0) AudioManager.play('castleBuild')

    // 食物耗尽逃亡提示
    if (desertionMessage) {
      ui.toast.error(desertionMessage)
    }
    // 附属地朝贡提示
    if (playerTributeMessage) {
      ui.toast.success(playerTributeMessage)
    }

    // ===== AI 回合：显示全屏遮罩，执行 AI 行动，完成后关闭 =====
    // 开启全屏遮罩（先渲染，AI 行动放到下一帧执行）
    set({ aiTurnActive: true })

    setTimeout(() => {
      const currentState = get()
      // 过滤已灭亡势力（eliminated）和无英雄无城堡的空壳势力，避免 AI 尝试控制
      const aiFactions = currentState.factions.filter(f => !f.isPlayer && !f.eliminated && (f.heroes.length > 0 || f.castles.length > 0))

      // 清空上一回合通知，准备收集本回合 AI 行动
      get().clearTurnNotifications()

      // 同步执行所有 AI 势力行动
      aiFactions.forEach(faction => {
        // AI外交决策
        AIManager.executeAIDiplomacy(faction.id)
        // AI行动决策
        AIManager.executeAITurn(faction.id)
      })

      // ★ 重新计算所有势力战力（AI 招兵/升级后战力已变化，需用最新状态更新 faction.power）
      // 此前 endTurn 开头用旧 state 计算的 power 不含本回合 AI 成长，导致外交面板显示偏低
      const updatedState = get()
      const syncedFactions = synchronizeFactionMembers(updatedState.factions, updatedState.heroes, updatedState.castles).map(faction => ({
        ...faction,
        power: calculateFactionPower(updatedState, faction.id)
      }))
      // ★ 检测势力灭亡：英雄与城堡全部丧失的非玩家势力标记为 eliminated，
      // 不再参与 AI 行动与外交面板。返回新灭亡势力列表用于播放退出剧情。
      const { factions: refreshedFactions, newlyEliminated } = detectEliminatedFactions(syncedFactions)

      // 添加资源获取通知（玩家本回合产出）
      const resourceParts: string[] = []
      if (production.gold > 0) resourceParts.push(`金币 +${production.gold}`)
      if (production.wood > 0) resourceParts.push(`木材 +${production.wood}`)
      if (production.ore > 0) resourceParts.push(`矿石 +${production.ore}`)
      if (production.gems > 0) resourceParts.push(`宝石 +${production.gems}`)
      if (production.sulfur > 0) resourceParts.push(`硫磺 +${production.sulfur}`)
      if (production.mercury > 0) resourceParts.push(`水晶 +${production.mercury}`)
      if (production.food > 0) resourceParts.push(`食物 +${production.food}`)
      if (foodConsumption > 0) resourceParts.push(`食物消耗 -${foodConsumption}`)
      if (resourceParts.length > 0) {
        get().addTurnNotification('resource', `第 ${state.turn + 1} 回合收支：${resourceParts.join('，')}`)
      }

      // 刷新待报告活动日志到回合报告（建筑/训练/生产/制造完成等）
      const pendingLog = get().pendingActivityLog
      if (pendingLog.length > 0) {
        pendingLog.forEach(msg => {
          get().addTurnNotification('construction', msg)
        })
        set({ pendingActivityLog: [] })
      }

      // 检查任务（停战/外交任务可能因 AI 行动而完成）
      get().checkTasks()

      // 怪物定期刷新：每 10 回合在地图上刷新一批新怪物（不同级别不同战力）
      const newTurn = state.turn + 1
      if (newTurn - (get().lastMonsterRefreshTurn || 0) >= 10) {
        get().refreshMonsters()
      }

      // 第10回合起，每回合10%概率触发不可跳过的剧情式随机事件。
      if (newTurn >= 10 && Math.random() < 0.1 && !get().narrativeScene) {
        const event = createRandomNarrative(newTurn, get())
        if (event) get().queueNarrativeScene(event)
      }

      // AI 行动完成，关闭遮罩并切回玩家回合
      // ★ 防御性修复：强制重置 gamePhase 为 'map'
      // 防止 AI 回合期间因任何原因（如 AI 英雄踩到怪物）错误设置了 gamePhase: 'battle'
      // 导致 AI 回合结束后战斗界面被触发
      // ★ 同步刷新所有势力 power（含本回合 AI 招兵/升级后的真实战力，避免外交面板显示偏低）
      // 保留一个很短的报告展示窗口，让玩家能看清 AI 本回合的真实行动与侦察结果。
      setTimeout(() => {
        set({ aiTurnActive: false, phase: 'player', gamePhase: 'map', factions: refreshedFactions })
        get().checkTasks()

        // ★ 势力灭亡剧情：本回合有势力被消灭时，播放"XXX 退出争锋"剧情
        if (newlyEliminated.length > 0) {
          const factionNames = newlyEliminated.map(f => f.name).join('、')
          get().queueNarrativeScene(createFactionEliminationScene(factionNames))
        }

        // ★ 自动存档：在新玩家回合开始时写入自动存档槽位（每回合一次）
        // 此时状态已更新为新回合（turn 已 +1，资源/英雄已结算，AI 行动已完成）
        try {
          useSaveStore.getState().autoSave()
        } catch (e) {
          console.error('自动存档失败（不影响游戏继续）', e)
        }
      }, 700)
    }, 400)
  },

  addResources: (resources) => {
    const state = get()
    const newResources = { ...state.resources }
    Object.entries(resources).forEach(([key, value]) => {
      if (value) {
        newResources[key as keyof Resources] += value
      }
    })
    set({ resources: newResources })
  },

  spendResources: (resources) => {
    const state = get()
    const newResources = { ...state.resources }
    
    // 检查是否有足够资源
    for (const [key, value] of Object.entries(resources)) {
      if (value && newResources[key as keyof Resources] < value) {
        return false
      }
    }
    
    // 扣除资源
    for (const [key, value] of Object.entries(resources)) {
      if (value) {
        newResources[key as keyof Resources] -= value
      }
    }
    
    set({ resources: newResources })
    return true
  },

  addHero: (hero) => {
    const state = get()
    const occupied = new Set<string>()
    state.heroes.forEach(h => occupied.add(`${h.position.x}-${h.position.y}`))
    state.castles.forEach(c => occupied.add(`${c.position.x}-${c.position.y}`))
    state.mapEntities.forEach(e => occupied.add(`${e.position.x}-${e.position.y}`))
    const position = findNearestPassable(state.terrain as any, hero.position, 15, occupied)
    if (!position) return
    const heroes = [...state.heroes, { ...hero, position }]
    set({ heroes, factions: synchronizeFactionMembers(state.factions, heroes, state.castles) })
  },

  addCastle: (castle) => {
    const state = get()
    const occupied = new Set<string>()
    state.heroes.forEach(h => occupied.add(`${h.position.x}-${h.position.y}`))
    state.castles.forEach(c => occupied.add(`${c.position.x}-${c.position.y}`))
    state.mapEntities.forEach(e => occupied.add(`${e.position.x}-${e.position.y}`))
    const position = findNearestPassable(state.terrain as any, castle.position, 15, occupied)
    if (!position) return
    const castles = [...state.castles, { ...castle, position }]
    set({ castles, factions: synchronizeFactionMembers(state.factions, state.heroes, castles) })
  },

  addMapEntity: (entity) => {
    const state = get()
    const occupied = new Set<string>()
    state.heroes.forEach(h => occupied.add(`${h.position.x}-${h.position.y}`))
    state.castles.forEach(c => occupied.add(`${c.position.x}-${c.position.y}`))
    state.mapEntities.forEach(e => occupied.add(`${e.position.x}-${e.position.y}`))
    const position = findNearestPassable(state.terrain as any, entity.position, 15, occupied)
    if (!position) return
    set({ mapEntities: [...state.mapEntities, { ...entity, position }] })
  },

  removeMapEntity: (entityId) => {
    const state = get()
    set({ mapEntities: state.mapEntities.filter(e => e.id !== entityId) })
  },

  updateHero: (heroId, updates) => {
    const state = get()
    const heroes = state.heroes.map(h => h.id === heroId ? { ...h, ...updates } : h)
    set({
      heroes,
      factions: synchronizeFactionMembers(state.factions, heroes, state.castles)
    })
  },

  updateCastle: (castleId, updates) => {
    const state = get()
    const castles = state.castles.map(c => c.id === castleId ? { ...c, ...updates } : c)
    set({
      castles,
      factions: synchronizeFactionMembers(state.factions, state.heroes, castles)
    })
  },

  // 加速建造：消耗宝石立即完成当前建造中的建筑
  // 每剩余 1 回合需要 3 颗宝石，让玩家能更快解锁高级兵种
  rushConstruction: (castleId) => {
    const state = get()
    const castle = state.castles.find(c => c.id === castleId)
    if (!castle || !castle.construction) {
      ui.toast.error('当前没有正在建造的建筑')
      return
    }
    const con = castle.construction
    const gemCost = con.remainingTurns * 3
    if (state.resources.gems < gemCost) {
      ui.toast.error(`宝石不足，需要 ${gemCost} 颗宝石加速建造`)
      return
    }

    // 完成建造
    const buildingConfig = BUILDING_CONFIGS[con.type]
    const existingBuilding = castle.buildings.find(b => b.type === con.type)
    let newBuildings: Building[]
    if (existingBuilding) {
      newBuildings = castle.buildings.map(b =>
        b.type === con.type ? { ...b, level: con.targetLevel } : b
      )
    } else {
      newBuildings = [...castle.buildings, { id: `building_${Date.now()}_${con.type}`, type: con.type, level: con.targetLevel }]
    }

    set({
      resources: { ...state.resources, gems: state.resources.gems - gemCost },
      castles: state.castles.map(c =>
        c.id === castleId ? { ...c, buildings: newBuildings, construction: null } : c
      )
    })
    ui.toast.success(`🏗️ ${buildingConfig.name} 加速完成，升级到 Lv.${con.targetLevel}！消耗 ${gemCost} 颗宝石`)
  },

  addTask: (task) => {
    const state = get()
    set({ tasks: [...state.tasks, task] })
  },

  completeTask: (taskId) => {
    const state = get()
    set({
      tasks: state.tasks.map(t => t.id === taskId ? { ...t, completed: true } : t)
    })
  },

  updateFactionRelation: (factionId, change) => {
    const state = get()
    set({
      factions: state.factions.map(f =>
        f.id === factionId ? { ...f, relation: f.relation + change } : f
      )
    })
  },

  // 推进玩家对某势力的外交任务进度（完成当前任务后调用）
  advanceMissionProgress: (targetFactionId) => {
    const state = get()
    set({
      factions: state.factions.map(f => {
        if (f.id !== 'player') return f
        const current = f.missionProgress?.[targetFactionId] ?? 0
        return {
          ...f,
          missionProgress: { ...(f.missionProgress || {}), [targetFactionId]: current + 1 }
        }
      })
    })
  },

  checkGameOver: () => {
    const state = get()

    // 检查玩家是否失败（所有城堡被占领且所有英雄阵亡）
    const playerCastles = state.castles.filter(c => c.owner === 'player')
    const playerHeroes = state.heroes.filter(h => h.factionId === 'player')

    if (playerCastles.length === 0 && playerHeroes.length === 0) {
      return 'lose'
    }

    // 胜利由终章任务和结局演出收束；提前消灭旧势力会进入“异军突起”，不能直接结算。
    if (state.storyFlags.endingResolved) {
      return 'win'
    }

    return null
  },

  // 使用药水
  ...createHeroActions(set, get),

  // 调试秘籍
  ...createDebugCheatActions(set, get),

  // 大地图势力战斗准入
  ...createWorldCombatActions(set, get),

  // 英雄死亡机制
  checkHeroDeath: (heroId: string) => {
    const state = get()
    const hero = state.heroes.find(h => h.id === heroId)
    if (!hero || hero.hp > 0) return

    // 播放阵亡音效
    AudioManager.play('heroDeath')

    // 英雄死亡，部队返回最近的城堡
    const nearestCastle = state.castles
      .filter(c => c.owner === 'player')
      .sort((a, b) => {
        const distA = Math.abs(a.position.x - hero.position.x) + Math.abs(a.position.y - hero.position.y)
        const distB = Math.abs(b.position.x - hero.position.x) + Math.abs(b.position.y - hero.position.y)
        return distA - distB
      })[0]

    if (nearestCastle) {
      // 将英雄部队转移到城堡驻军（不可变更新：重建 slots 数组，避免污染原 state）
      const mergedSlots = [...nearestCastle.garrison.slots]
      hero.army.slots.forEach(slot => {
        const existingIdx = mergedSlots.findIndex(s => s.unitType === slot.unitType)
        if (existingIdx >= 0) {
          mergedSlots[existingIdx] = {
            ...mergedSlots[existingIdx],
            count: mergedSlots[existingIdx].count + slot.count
          }
        } else {
          mergedSlots.push({ ...slot, followingHero: false })
        }
      })
      const updatedGarrison = { ...nearestCastle.garrison, slots: mergedSlots }

      // 触发死亡动画（保存快照：英雄即将从 heroes 移除，组件无法反查）
      set({ showHeroDeathAnimation: true, deathAnimation: { hero, castle: nearestCastle } })

      // 移除英雄，并自动选择下一个玩家英雄（如果没有则清空）
      const remainingHeroes = state.heroes.filter(h => h.id !== heroId)
      const nextHero = remainingHeroes.find(h => h.factionId === 'player' && h.hp > 0)
      set({
        castles: state.castles.map(c =>
          c.id === nearestCastle.id
            ? { ...c, garrison: updatedGarrison }
            : c
        ),
        heroes: remainingHeroes,
        factions: synchronizeFactionMembers(state.factions, remainingHeroes, state.castles),
        selectedHero: nextHero ? nextHero.id : null
      })
    } else {
      // 没有城堡，直接移除英雄
      const remainingHeroes = state.heroes.filter(h => h.id !== heroId)
      const nextHero = remainingHeroes.find(h => h.factionId === 'player' && h.hp > 0)
      set({
        heroes: remainingHeroes,
        factions: synchronizeFactionMembers(state.factions, remainingHeroes, state.castles),
        selectedHero: nextHero ? nextHero.id : null
      })
    }
  },

  // 设置英雄死亡动画显示状态（关闭时一并清空快照，避免下次动画残留旧数据）
  setShowHeroDeathAnimation: (show: boolean) => {
    set(show
      ? { showHeroDeathAnimation: true }
      : { showHeroDeathAnimation: false, deathAnimation: null })
  },

  // 设置当前战斗目标实体 ID
  setCurrentBattleEntityId: (id: string | null) => {
    set({ currentBattleEntityId: id })
  },

  setCurrentBattleCastleId: (id: string | null) => {
    set({ currentBattleCastleId: id })
  },

  setCurrentBattleEnemyHeroId: (id: string | null) => {
    set({ currentBattleEnemyHeroId: id })
  },

  // 结束战斗并处理后续：移除怪物/给经验/英雄死亡/返回地图
  finishBattle: (result) => finishBattleAction(get, set, result),

  // 清除战斗奖励（关闭结算弹窗时调用）
  clearBattleRewards: () => set({ battleRewards: null }),

  ...createCastleActions(set, get),

  // 添加回合通知
  addTurnNotification: (type, message) => {
    const state = get()
    set({
      turnNotifications: [
        ...state.turnNotifications,
        { id: `notify_${Date.now()}_${Math.random()}`, type, message }
      ]
    })
  },

  // 清空回合通知
  clearTurnNotifications: () => {
    set({ turnNotifications: [] })
  },

  // 同意中立部队加入我方（支持混编队伍，整体归顺）
  acceptRecruit: () => {
    const state = get()
    const prompt = state.recruitPrompt
    if (!prompt) return

    const hero = state.heroes.find(h => h.id === prompt.heroId)
    if (!hero) {
      set({ recruitPrompt: null })
      return
    }
    const totalRecruitCount = prompt.army.reduce((sum, slot) => sum + slot.count, 0)
    const capacity = getHeroArmyCapacity(hero)
    if (getHeroArmyCount(hero) + totalRecruitCount > capacity) {
      set({ recruitPrompt: null })
      ui.toast.error(`无法收编：带兵上限 ${capacity}，当前已有 ${getHeroArmyCount(hero)} 人，需 ${totalRecruitCount} 人`)
      return
    }

    // 把怪物军队的所有兵种合并入英雄军队（按 unitType 聚合）
    const newSlotMap = new Map<string, number>()
    hero.army.slots.forEach(slot => newSlotMap.set(slot.unitType, slot.count))
    prompt.army.forEach(slot => {
      newSlotMap.set(slot.unitType, (newSlotMap.get(slot.unitType) || 0) + slot.count)
    })
    const newSlots = Array.from(newSlotMap.entries()).map(([unitType, count]) => ({
      unitType,
      count,
      followingHero: true
    }))

    // 根据当前所在层移除对应实体
    const inDungeon = state.currentLayer === 'dungeon' && state.currentDungeonId
    const layerUpdate = inDungeon
      ? {
          dungeons: state.dungeons.map(d =>
            d.id === state.currentDungeonId
              ? { ...d, entities: d.entities.filter(e => e.id !== prompt.entityId) }
              : d
          )
        }
      : { mapEntities: state.mapEntities.filter(e => e.id !== prompt.entityId) }

    set({
      heroes: state.heroes.map(h => h.id === prompt.heroId ? { ...h, army: { slots: newSlots } } : h),
      ...layerUpdate,
      recruitPrompt: null
    })

    AudioManager.play('recruit')
    const armyDesc = prompt.army.map(slot => `${UNIT_CONFIGS[slot.unitType]?.name || slot.unitType}×${slot.count}`).join('、')
    ui.toast.success(`中立部队 ${armyDesc} 加入了你的军队！`)
  },

  // 拒绝招募，进入战斗
  rejectRecruit: () => {
    const state = get()
    const prompt = state.recruitPrompt
    if (!prompt) return

    set({
      recruitPrompt: null,
      currentBattleEntityId: prompt.entityId,
      gamePhase: 'battle'
    })
  },

  // 关闭怪物逃跑战利品提示（战利品已在触发时发放，此操作仅关闭弹窗）
  dismissFleeLoot: () => {
    set({ fleeLootPrompt: null })
  },

  // 贿赂中立部落：花金币提升好感度（+15），好感≥100则归顺玩家
  // 消耗 = 500 * 部落等级
  bribeTribe: (entityId, heroId) => {
    const state = get()
    const hero = state.heroes.find(h => h.id === heroId)
    if (!hero) {
      ui.toast.error('未选择英雄')
      return
    }
    // 必须相邻或同格才能贿赂
    const entity = state.mapEntities.find(e => e.id === entityId)
    if (!entity) {
      ui.toast.error('未找到该部落')
      return
    }
    const dist = Math.abs(hero.position.x - entity.position.x) + Math.abs(hero.position.y - entity.position.y)
    if (dist > 1) {
      ui.toast.warning('英雄需移动到部落相邻位置才能贿赂')
      return
    }
    // 只有中立部落可贿赂（已被别人附属的不能贿赂，必须攻打）
    if (entity.data.ownerFactionId !== null) {
      ui.toast.warning('该部落已是其他势力附属，必须攻打才能夺占')
      return
    }
    if (entity.data.lastBribeTurn === state.turn) {
      ui.toast.warning('该部落本回合已经贿赂过了')
      return
    }
    const cost = 300 * (entity.data.level || 1)
    if (state.resources.gold < cost) {
      ui.toast.error(`金币不足，需要 ${cost} 金币`)
      return
    }

    const newFavor = Math.min(100, (entity.data.favor || 0) + 20)
    const becomeVassal = newFavor >= 100

    const newEntities = state.mapEntities.map(e => {
      if (e.id !== entityId) return e
      return {
        ...e,
        data: {
          ...e.data,
          favor: newFavor,
          ownerFactionId: becomeVassal ? 'player' : e.data.ownerFactionId,
          lastBribeTurn: state.turn
        }
      }
    })

    set({
      resources: { ...state.resources, gold: state.resources.gold - cost },
      mapEntities: newEntities
    })

    if (becomeVassal) {
      AudioManager.play('victory')
      ui.toast.success(`🎉 ${entity.data.name} 好感度达到 100，已归顺成为你的附属地！每回合将朝贡。`)
    } else {
      ui.toast.success(`贿赂 ${entity.data.name} 成功，好感度 +20（当前 ${newFavor}/100）`)
    }
  },

  // 攻打部落：合法发起时立即消耗本回合的攻打机会，避免撤退后重复挑战
  attackTribe: (entityId, heroId) => {
    const state = get()
    const hero = state.heroes.find(h => h.id === heroId)
    if (!hero) {
      ui.toast.error('未选择英雄')
      return false
    }
    const entity = state.mapEntities.find(e => e.id === entityId && e.type === 'neutral_tribe')
    if (!entity) {
      ui.toast.error('未找到该部落')
      return false
    }
    const dist = Math.abs(hero.position.x - entity.position.x) + Math.abs(hero.position.y - entity.position.y)
    if (dist > 1) {
      ui.toast.warning('英雄需移动到部落相邻位置才能攻打')
      return false
    }
    if (entity.data.ownerFactionId === 'player') {
      ui.toast.warning('不能攻打自己的附属部落')
      return false
    }
    if (entity.data.lastAttackTurn === state.turn) {
      ui.toast.warning('该部落本回合已经攻打过了')
      return false
    }
    const heroes = spendWorldAttackActionPoint(state.heroes, heroId)
    if (!heroes) {
      ui.toast.warning('行动力不足，无法攻打部落')
      return false
    }

    set({
      heroes,
      mapEntities: state.mapEntities.map(current => current.id === entityId
        ? { ...current, data: { ...current.data, lastAttackTurn: state.turn } }
        : current),
      currentBattleEntityId: entityId,
      currentBattleCastleId: null,
      gamePhase: 'battle'
    })
    return true
  },

  // 升级附属地：消耗资源提升朝贡等级（1→2→3，最高3级）
  // 消耗 = 金币 1000*新等级 + 木材 20*新等级 + 矿石 10*新等级
  upgradeVassal: (entityId) => {
    const state = get()
    const entity = state.mapEntities.find(e => e.id === entityId)
    if (!entity) return
    if (entity.data.ownerFactionId !== 'player') {
      ui.toast.warning('只能升级自己的附属地')
      return
    }
    if (entity.data.lastTributeUpgradeTurn === state.turn) {
      ui.toast.warning('该部落本回合已经升级过朝贡')
      return
    }
    const currentLevel = entity.data.tributeLevel || 1
    if (currentLevel >= 3) {
      ui.toast.warning('附属地已达最高朝贡等级')
      return
    }
    const newLevel = currentLevel + 1
    const cost = {
      gold: 1000 * newLevel,
      wood: 20 * newLevel,
      ore: 10 * newLevel
    }
    if (state.resources.gold < cost.gold || state.resources.wood < cost.wood || state.resources.ore < cost.ore) {
      ui.toast.error(`资源不足：需要 ${cost.gold} 金币、${cost.wood} 木材、${cost.ore} 矿石`)
      return
    }

    const newEntities = state.mapEntities.map(e => {
      if (e.id !== entityId) return e
      return {
        ...e,
        data: { ...e.data, tributeLevel: newLevel, lastTributeUpgradeTurn: state.turn }
      }
    })

    set({
      resources: {
        ...state.resources,
        gold: state.resources.gold - cost.gold,
        wood: state.resources.wood - cost.wood,
        ore: state.resources.ore - cost.ore
      },
      mapEntities: newEntities
    })

    AudioManager.play('click')
    ui.toast.success(`附属地 ${entity.data.name} 升级到 ${newLevel} 级朝贡！每回合将产出更多资源`)
  },

  // AI 攻打中立部落胜利后接管附属（同时增加朝贡等级 1，最多3级）
  transferTribeOwnership: (entityId, newOwnerFactionId) => {
    const state = get()
    const entity = state.mapEntities.find(e => e.id === entityId)
    if (!entity) return
    const newEntities = state.mapEntities.map(e => {
      if (e.id !== entityId) return e
      return {
        ...e,
        data: {
          ...e.data,
          ownerFactionId: newOwnerFactionId,
          // 接管后原始部队被消灭，但作为附属地每回合产出，需保留少量驻军
          originalArmy: e.data.originalArmy || [],
          favor: 0
        }
      }
    })
    const previousOwnerId = entity.data.ownerFactionId as string | null
    const offendedFactionId = newOwnerFactionId === 'player' && previousOwnerId && previousOwnerId !== 'player'
      ? previousOwnerId
      : previousOwnerId === 'player' && newOwnerFactionId !== 'player'
        ? newOwnerFactionId
        : null
    set({
      mapEntities: newEntities,
      factions: offendedFactionId
        ? state.factions.map(faction => faction.id === offendedFactionId
          ? { ...faction, relation: Math.max(-100, faction.relation - 20) }
          : faction)
        : state.factions
    })
  },

  // 怪物定期刷新：每 10 回合在地图上随机生成一批新怪物（不同级别不同战力）
  refreshMonsters: () => {
    const state = get()
    const terrain = state.terrain && state.terrain.length ? state.terrain : null
    if (!terrain) return

    // 怪物按战力分档
    // T1 弱小：Goblin/Wolf/Skeleton/Spider/Bandit/Zombie
    // T2 中等：Orc/Bear/Ghost/Vampire/Werewolf
    // T3 强力：Witch/Troll/Basilisk/Medusa
    // T4 精英：Demon/Minotaur/Golem/Chimera/Cyclops
    // T5 传说：Hydra/Phoenix/Dragon（罕见刷新）
    const tierPool: { tier: number; types: string[]; countRange: [number, number]; weight: number }[] = [
      { tier: 1, types: ['Goblin', 'Wolf', 'Skeleton', 'Spider', 'Bandit', 'Zombie'], countRange: [8, 20], weight: 40 },
      { tier: 2, types: ['Orc', 'Bear', 'Ghost', 'Vampire', 'Werewolf'], countRange: [6, 15], weight: 30 },
      { tier: 3, types: ['Witch', 'Troll', 'Basilisk', 'Medusa'], countRange: [4, 10], weight: 18 },
      { tier: 4, types: ['Demon', 'Minotaur', 'Golem', 'Chimera', 'Cyclops'], countRange: [3, 8], weight: 10 },
      { tier: 5, types: ['Hydra', 'Phoenix', 'Dragon'], countRange: [1, 3], weight: 2 }
    ]
    // 加权随机抽取一档
    const totalWeight = tierPool.reduce((s, t) => s + t.weight, 0)
    const pickTier = (): typeof tierPool[0] => {
      let r = Math.random() * totalWeight
      for (const t of tierPool) {
        if (r < t.weight) return t
        r -= t.weight
      }
      return tierPool[0]
    }

    // 在地图上随机找可通行且无实体的格子
    const mapSize = state.mapSize || 80
    const occupiedKeys = new Set(state.mapEntities.map(e => `${e.position.x},${e.position.y}`))
    state.castles.forEach(c => occupiedKeys.add(`${c.position.x},${c.position.y}`))
    state.heroes.forEach(h => occupiedKeys.add(`${h.position.x},${h.position.y}`))

    const findEmptyPos = (): Position | null => {
      for (let i = 0; i < 30; i++) {
        const x = Math.floor(Math.random() * mapSize)
        const y = Math.floor(Math.random() * mapSize)
        if (!isPassable(terrain[y]?.[x] as any)) continue
        if (occupiedKeys.has(`${x},${y}`)) continue
        return { x, y }
      }
      return null
    }

    // 新刷新的怪物数量：基础 10 个 + 当前回合数 / 10
    const refreshCount = 10 + Math.floor(state.turn / 10)
    const newEntities: MapEntity[] = []
    for (let i = 0; i < refreshCount; i++) {
      const pos = findEmptyPos()
      if (!pos) continue
      const tier = pickTier()
      const unitType = tier.types[Math.floor(Math.random() * tier.types.length)]
      const count = tier.countRange[0] + Math.floor(Math.random() * (tier.countRange[1] - tier.countRange[0] + 1))
      const tierIndex = tierPool.indexOf(tier)
      const supportTypes = [...tier.types, ...tierPool[Math.max(0, tierIndex - 1)].types]
      const army = createMixedMonsterArmy(unitType, supportTypes, calculateMonsterPower(unitType, count))
      const primary = army[0]
      newEntities.push({
        id: `monster_refresh_${state.turn}_${i}_${Math.random().toString(36).slice(2, 6)}`,
        type: 'monster',
        position: pos,
        data: { unitType: primary.unitType, count: primary.count, army }
      })
      occupiedKeys.add(`${pos.x},${pos.y}`)
    }

    if (newEntities.length > 0) {
      set({
        mapEntities: [...state.mapEntities, ...newEntities],
        lastMonsterRefreshTurn: state.turn
      })
      ui.toast.success(`🌀 怪物潮汐！地图上刷新了 ${newEntities.length} 个新怪物！`)
    }
  },

  // 战斗后处理
  handleBattleResult: (heroId: string, damage: number) => {
    const state = get()
    const hero = state.heroes.find(h => h.id === heroId)
    if (!hero) return

    const newHp = Math.max(0, hero.hp - damage)
    set({
      heroes: state.heroes.map(h => 
        h.id === heroId ? { ...h, hp: newHp } : h
      )
    })

    // 检查英雄是否死亡
    if (newHp <= 0) {
      get().checkHeroDeath(heroId)
    }
  },

  // 升级英雄
  recycleUnits: (source, sourceId, unitType, count) => {
    const amount = Math.max(0, Math.floor(count))
    if (amount <= 0) return
    const state = get()
    const config = UNIT_CONFIGS[unitType]
    if (!config) return
    if (source === 'hero') {
      const hero = state.heroes.find(h => h.id === sourceId)
      const slot = hero?.army.slots.find(s => s.unitType === unitType)
      if (!hero || !slot || slot.count < amount || !get().isHeroNearCastle(hero.id)) {
        ui.toast.error('英雄部队回收需要英雄在己方城堡附近且数量充足')
        return
      }
    } else {
      const castle = state.castles.find(c => c.id === sourceId)
      const slot = castle?.garrison.slots.find(s => s.unitType === unitType)
      if (!castle || !slot || slot.count < amount) return
    }
    const refund = getUnitRecycleRefund(config, amount)
    set({
      resources: {
        ...state.resources,
        gold: state.resources.gold + refund.gold,
        gems: state.resources.gems + refund.gems,
        ore: state.resources.ore + refund.ore
      },
      heroes: source === 'hero' ? state.heroes.map(h => h.id === sourceId ? { ...h, army: { slots: h.army.slots.map(s => s.unitType === unitType ? { ...s, count: s.count - amount } : s).filter(s => s.count > 0) } } : h) : state.heroes,
      castles: source === 'castle' ? state.castles.map(c => c.id === sourceId ? { ...c, garrison: { slots: c.garrison.slots.map(s => s.unitType === unitType ? { ...s, count: s.count - amount } : s).filter(s => s.count > 0) } } : c) : state.castles
    })
    ui.toast.success(`回收 ${config.name} ×${amount}：金币 +${refund.gold}${refund.ore ? `，矿石 +${refund.ore}` : ''}${refund.gems ? `，钻石 +${refund.gems}` : ''}`)
  },

  ...createDiplomacyActions(set, get),

  // 占领城堡
  occupyCastle: (castleId, newOwnerId) => {
    const state = get()
    const castle = state.castles.find(c => c.id === castleId)
    if (!castle) return

    // 检查占领条件：驻军消灭且城墙血量低于10%
    if (castle.garrison.slots.length > 0) return
    if (castle.wallHp > castle.maxWallHp * 0.1) return

    const updatedCastle = {
      ...castle,
      owner: newOwnerId as 'player' | 'enemy' | 'neutral',
      factionId: newOwnerId
    }

    AudioManager.play('castleCapture')
    const castles = state.castles.map(c => c.id === castleId ? updatedCastle : c)
    const previousOwnerId = castle.factionId || (castle.owner === 'player' ? 'player' : null)
    const offendedFactionId = newOwnerId === 'player' && previousOwnerId && previousOwnerId !== 'player'
      ? previousOwnerId
      : previousOwnerId === 'player' && newOwnerId !== 'player'
        ? newOwnerId
        : null
    const synchronizedFactions = synchronizeFactionMembers(state.factions, state.heroes, castles)
    set({
      castles,
      factions: offendedFactionId
        ? synchronizedFactions.map(faction => faction.id === offendedFactionId
          ? { ...faction, relation: Math.max(-100, faction.relation - 25) }
          : faction)
        : synchronizedFactions
    })

    if (newOwnerId === 'player') {
      ui.toast.success(`你成功占领了城堡「${castle.name}」！`)
    } else {
      ui.toast.warning(`${castle.name} 被敌方势力占领！`)
    }
  },

  // 生产攻城装备
  produceSiegeEquipment: (castleId, equipmentType) => {
    const state = get()
    const castle = state.castles.find(c => c.id === castleId)
    if (!castle) return

    const workshop = castle.buildings.find(b => b.type === 'workshop')
    if (!workshop) {
      ui.toast.error('必须先建造工坊才能生产攻城器械')
      return
    }

    const requiredLevels: Record<string, number> = { catapult: 1, ballista: 2, siegeTower: 3 }
    const requiredLevel = requiredLevels[equipmentType]
    if (!requiredLevel || workshop.level < requiredLevel) {
      ui.toast.error(`生产该攻城器械需要工坊 Lv.${requiredLevel || 1}`)
      return
    }

    const costs: Record<string, { gold: number; wood: number; ore: number }> = {
      catapult: { gold: 1000, wood: 10, ore: 5 },
      ballista: { gold: 1500, wood: 8, ore: 8 },
      siegeTower: { gold: 2000, wood: 15, ore: 3 }
    }

    const cost = costs[equipmentType]
    if (!cost) return

    if (state.resources.gold < cost.gold ||
        state.resources.wood < cost.wood ||
        state.resources.ore < cost.ore) {
      ui.toast.error('生产攻城器械所需资源不足')
      return
    }

    // 映射 equipmentType → 单位 unitType（与 units.ts 配置一致）
    const unitTypeMap: Record<string, string> = {
      catapult: 'siege_catapult',
      ballista: 'siege_ballista',
      siegeTower: 'siege_siegeTower'
    }
    const unitType = unitTypeMap[equipmentType]
    if (!unitType) return

    // 添加到驻军 slot（同 unitType 叠加 count），便于通过 transferUnits 编入英雄队伍参战
    const existingSlot = castle.garrison.slots.find(s => s.unitType === unitType)
    let newSlots
    if (existingSlot) {
      newSlots = castle.garrison.slots.map(s =>
        s.unitType === unitType ? { ...s, count: s.count + 1 } : s
      )
    } else {
      newSlots = [...castle.garrison.slots, { unitType, count: 1, followingHero: false }]
    }

    const updatedCastle = {
      ...castle,
      garrison: { ...castle.garrison, slots: newSlots }
    }

    set({
      castles: state.castles.map(c => c.id === castleId ? updatedCastle : c),
      resources: {
        gold: state.resources.gold - cost.gold,
        wood: state.resources.wood - cost.wood,
        ore: state.resources.ore - cost.ore,
        gems: state.resources.gems,
        sulfur: state.resources.sulfur,
        mercury: state.resources.mercury,
        food: state.resources.food
      }
    })

    // 写入待报告活动日志，下一回合报告中通告
    const equipNameMap: Record<string, string> = {
      catapult: '投石机',
      ballista: '弩炮',
      siegeTower: '攻城塔'
    }
    const equipName = equipNameMap[equipmentType] || equipmentType
    get().addPendingActivity(`⚙️ 生产完成：1 台 ${equipName} 已加入驻军`)
    ui.toast.success(`${equipName} 已生产并加入城堡驻军`)
  },


  // 进入地下城：将英雄传送到地下城入口，切换地图层
  enterDungeon: (dungeonId, heroId) => {
    const state = get()
    const dungeon = state.dungeons.find(d => d.id === dungeonId)
    if (!dungeon) return
    if (dungeonId === 'dungeon_3' && !['bossreddragon', 'bosslichking', 'bossdemonlord'].every(id => state.killedBosses.includes(id))) {
      ui.toast.info('魂渊封印需要寒霜、炎核与深渊三道本源碎片才能开启')
      return
    }

    const hero = state.heroes.find(h => h.id === heroId)
    if (!hero) return

    AudioManager.play('click')

    // 生成地下城地形（洞穴风格），并保证入口可通行
    const dungTerrain = dungeon.terrain?.length
      ? dungeon.terrain.map(row => [...row])
      : generateTerrain(dungeon.size, true, dungeonId) as unknown as string[][]
    if (dungTerrain[dungeon.entryPosition.y]?.[dungeon.entryPosition.x]) {
      dungTerrain[dungeon.entryPosition.y][dungeon.entryPosition.x] = 'cave'
    }

    const occupied = new Set(dungeon.entities.map(e => `${e.position.x}-${e.position.y}`))
    let arrival = findNearestPassable(dungTerrain as any, dungeon.entryPosition, 15, occupied)
    if (!arrival) {
      // 兜底：强制入口南侧一格可通行再尝试（迷宫入口房偶尔被随机房间挤压时救援）
      const sx = dungeon.entryPosition.x
      const sy = Math.min(dungeon.entryPosition.y + 1, dungeon.size - 1)
      if (dungTerrain[sy]?.[sx] !== undefined) dungTerrain[sy][sx] = 'cave'
      arrival = findNearestPassable(dungTerrain as any, dungeon.entryPosition, 3, occupied)
    }
    if (!arrival) {
      ui.toast.error('地下城入口附近没有可用落点')
      return
    }
    const updatedHeroes = state.heroes.map(h =>
      h.id === heroId
        ? { ...h, position: arrival }
        : h
    )
    // 更新地下城层的战争迷雾，并持久化地下城地形
    const exploredTiles = mergeExplored(
      state.exploredTiles,
      dungeonId,
      computeVisibleTiles(updatedHeroes, dungeon.size)
    )

    set({
      currentLayer: 'dungeon',
      currentDungeonId: dungeonId,
      heroes: updatedHeroes,
      exploredTiles,
      dungeons: state.dungeons.map(d =>
        d.id === dungeonId ? { ...d, terrain: dungTerrain } : d
      )
    })

    ui.toast.info(`你进入了地下城「${dungeon.name}」`)
  },

  // 退出地下城：返回主地图的传送点位置
  exitDungeon: (heroId) => {
    const state = get()
    const dungeon = state.dungeons.find(d => d.id === state.currentDungeonId)
    if (!dungeon) return

    const hero = state.heroes.find(h => h.id === heroId)
    if (!hero) return

    AudioManager.play('click')

    // 检查地下城是否已清空（无怪物）
    const hasMonsters = dungeon.entities.some(e => e.type === 'monster')
    const cleared = !hasMonsters

    const occupied = new Set(state.mapEntities.map(e => `${e.position.x}-${e.position.y}`))
    state.castles.forEach(c => occupied.add(`${c.position.x}-${c.position.y}`))
    state.heroes.filter(h => h.id !== heroId).forEach(h => occupied.add(`${h.position.x}-${h.position.y}`))
    const arrival = findNearestPassable(state.terrain as any, dungeon.returnPosition, 8, occupied)
    if (!arrival) {
      ui.toast.error('传送点附近没有可用落点')
      return
    }
    const updatedHeroes = state.heroes.map(h =>
      h.id === heroId
        ? { ...h, position: arrival }
        : h
    )
    // 更新主地图层的战争迷雾
    const exploredTiles = mergeExplored(
      state.exploredTiles,
      'main',
      computeVisibleTiles(updatedHeroes, state.mapSize || 80)
    )

    set({
      currentLayer: 'main',
      currentDungeonId: null,
      dungeons: state.dungeons.map(d =>
        d.id === dungeon.id ? { ...d, cleared } : d
      ),
      heroes: updatedHeroes,
      exploredTiles
    })

    if (cleared) {
      ui.toast.success(`你完成了地下城「${dungeon.name}」的探索，返回主地图`)
    } else {
      ui.toast.info(`你从地下城「${dungeon.name}」撤回主地图`)
    }
    get().checkTasks()
  },

  // 检查任务完成情况（不发放奖励，玩家可在任务面板手动领取）
  checkTasks: () => {
    const state = get()
    const completedPass = state.tasks.map(task => {
      if (task.completed || !task.available) return task
      const done = isTaskComplete(task, state)
      if (done) {
        ui.toast.success(`任务完成：「${task.title}」可前往任务面板领取奖励`)
        AudioManager.play('questComplete')
      }
      return done ? { ...task, completed: true } : task
    })
    const updatedTasks = completedPass.map(task => ({
      ...task,
      available: task.available || areTaskPrerequisitesMet(task, completedPass, state)
    }))
    const storyFlags = { ...state.storyFlags }
    updatedTasks.forEach(task => {
      const completionFlag = task.storyFlags?.setOnComplete
      if (task.completed && typeof completionFlag === 'string') {
        storyFlags[completionFlag] = true
      }
    })

    let narrativeScene = state.narrativeScene
    let gameOver = state.gameOver
    if (!narrativeScene) {
      const beat = getNextStoryBeat({ ...state, tasks: updatedTasks, storyFlags }, updatedTasks)
      if (beat) {
        narrativeScene = beat.scene
        storyFlags[beat.marker] = true
        if (beat.outcome) gameOver = beat.outcome
        AudioManager.play('questNew')
      }
    }
    set({ tasks: updatedTasks, storyFlags, narrativeScene, gameOver })
  },

  // 领取任务奖励
  claimTaskReward: (taskId) => {
    const state = get()
    if (state.claimedTaskIds.includes(taskId)) return
    const task = state.tasks.find(t => t.id === taskId)
    if (!task || !task.completed) return

    const reward = task.rewardData || {}
    const newResources = { ...state.resources }
    if (reward.gold) newResources.gold += reward.gold
    if (reward.wood) newResources.wood += reward.wood
    if (reward.ore) newResources.ore += reward.ore
    if (reward.gems) newResources.gems += reward.gems
    if (reward.sulfur) newResources.sulfur += reward.sulfur
    if (reward.mercury) newResources.mercury += reward.mercury
    if (reward.food) newResources.food += reward.food

    const expGain = reward.exp || 0

    set({
      resources: newResources,
      claimedTaskIds: [...state.claimedTaskIds, taskId],
      heroes: state.heroes.map(h =>
        h.id === state.selectedHero && expGain > 0
          ? applyHeroExperience(h, expGain)
          : h
      ),
      narrativeScene: {
        id: `story_task_${taskId}`,
        title: `任务完成：${task.title}`,
        speaker: '王国书记官',
        portrait: task.type === 'boss' ? '🏆' : '📜',
        text: `${createTaskStoryText(task, state)} 奖励已经发放，任务进度、地图变化与相关势力状态均已写入王国战史。`,
        mandatory: true,
        choices: [{ id: 'mission_continue', label: '继续远征', description: task.reward || '推进主线。' }]
      }
    })

    AudioManager.play('levelUp')
    ui.toast.success(`领取任务奖励：「${task.title}」${task.reward || ''}`)
  }
}))
