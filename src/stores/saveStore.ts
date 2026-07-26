import { create } from 'zustand'
import { useGameStore } from './gameStore'
import { GameState } from '../types/game'
import { repairSavedMapAccessibility } from './game/saveMigrationRules'
import { WALL_HP_PER_POPULATION_LEVEL, WALL_HP_SCALE } from './game/castleMaintenanceRules'
import { retuneFatherLegacyGuard } from './game/fixedMapEvents'

// 玩家可手动存档的槽位数量
export const SAVE_SLOT_COUNT = 5
// 自动存档槽位索引（独立于玩家槽位，玩家只能读取，不能存/删）
export const AUTO_SAVE_SLOT_INDEX = 5
// 总槽位数（玩家槽位 + 自动存档槽位）
export const TOTAL_SLOT_COUNT = SAVE_SLOT_COUNT + 1
const STORAGE_KEY = 'heroes3_save_slots'

// 存档格式版本号：旧存档缺字段或字段语义变更时递增。
// 读档时若存档版本号低于当前版本，会触发 migrateSaveState 补齐/转换字段。
export const SAVE_VERSION = 4

// 单个存档槽位的元信息（列表展示用）
export interface SaveSlotMeta {
  // 槽位是否有存档
  occupied: boolean
  // 存档时间戳
  savedAt: number
  // 游戏回合数
  turn: number
  // 玩家金币（快速预览）
  gold: number
  // 玩家英雄数
  heroCount: number
  // 玩家城堡数
  castleCount: number
  // 是否持有帝王之剑
  hasEmperorSword: boolean
  // 已击杀 Boss 数
  killedBossCount: number
  // 是否为自动存档槽位
  isAutoSave?: boolean
}

// 完整存档数据
interface SaveData {
  meta: SaveSlotMeta
  // 完整游戏状态（不含方法）
  state: Partial<GameState> & { saveVersion?: number }
}

// UI 状态：加载/保存时的反馈
interface SaveStore {
  // 全部槽位的元信息（含自动存档槽位）
  slots: SaveSlotMeta[]
  // 刷新槽位元信息（从 localStorage 读取）
  refreshSlots: () => void
  // 保存当前游戏到指定槽位（禁止写入自动存档槽位）
  saveToSlot: (slotIndex: number) => boolean
  // 从指定槽位加载游戏
  loadFromSlot: (slotIndex: number) => boolean
  // 删除指定槽位的存档（禁止删除自动存档槽位）
  deleteSlot: (slotIndex: number) => void
  // 槽位是否有存档
  isSlotOccupied: (slotIndex: number) => boolean
  // 自动存档（每回合开始时调用，写入 AUTO_SAVE_SLOT_INDEX）
  autoSave: () => boolean
  // 判断是否为自动存档槽位
  isAutoSaveSlot: (slotIndex: number) => boolean
}

// 从 localStorage 读取所有存档
function loadAllSaves(): Record<number, SaveData> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    return JSON.parse(raw)
  } catch {
    return {}
  }
}

// 写入所有存档。返回是否写入成功——
// 隐私模式、quota 超限、禁用 localStorage 等场景下会失败，
// 调用方必须检查返回值，避免"假保存"让玩家进度丢失。
function writeAllSaves(saves: Record<number, SaveData>): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saves))
    // 部分浏览器在 quota 超限时 setItem 不抛异常但实际未写入，回读校验一次
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return false
    // 仅校验能解析且包含本次写入的槽位键，不深比较内容（性能考虑）
    const parsed = JSON.parse(raw) as Record<number, SaveData>
    return Object.keys(saves).every(k => k in parsed)
  } catch (e) {
    console.error('保存失败：localStorage 写入异常', e)
    return false
  }
}

// 从游戏状态构造元信息
function buildMetaFromState(isAuto: boolean): SaveSlotMeta {
  const gs = useGameStore.getState()
  return {
    occupied: true,
    savedAt: Date.now(),
    turn: gs.turn,
    gold: gs.resources.gold,
    heroCount: gs.heroes.length,
    castleCount: gs.castles.filter(c => c.owner === 'player').length,
    hasEmperorSword: (gs as any).hasEmperorSword || false,
    killedBossCount: ((gs as any).killedBosses || []).length,
    isAutoSave: isAuto
  }
}

// 从游戏状态构造要持久化的部分状态
function buildStateToSave(): Partial<GameState> & { saveVersion: number } {
  const gs = useGameStore.getState()
  return {
    // 存档版本号：读档时用于判断是否需要迁移字段
    saveVersion: SAVE_VERSION,
    turn: gs.turn,
    phase: gs.phase,
    resources: gs.resources,
    heroes: gs.heroes,
    castles: gs.castles,
    mapEntities: gs.mapEntities,
    selectedHero: gs.selectedHero,
    gamePhase: gs.gamePhase,
    tasks: gs.tasks,
    claimedTaskIds: gs.claimedTaskIds,
    factions: gs.factions,
    gameOver: gs.gameOver,
    allianceRequests: gs.allianceRequests,
    mapSize: gs.mapSize,
    terrain: gs.terrain,
    currentLayer: gs.currentLayer,
    dungeons: gs.dungeons,
    currentDungeonId: gs.currentDungeonId,
    exploredTiles: gs.exploredTiles,
    killedBosses: gs.killedBosses,
    hasEmperorSword: gs.hasEmperorSword,
    monstersKilled: gs.monstersKilled,
    resourcesCollected: gs.resourcesCollected,
    storyFlags: gs.storyFlags,
    reputation: gs.reputation,
    oathBroken: gs.oathBroken,
    pendingStoryEvents: gs.pendingStoryEvents,
    // 保留怪物刷新进度，避免读档后计时错乱（旧档没有此字段时由迁移逻辑补 0）
    lastMonsterRefreshTurn: gs.lastMonsterRefreshTurn
  }
}

// 旧存档字段迁移：补齐新增字段、转换旧格式。
// 不修改 narrativeScene 等运行时 UI 状态——读档时强制重置为默认值，避免残留卡住玩家。
function migrateSaveState(state: Partial<GameState> & { saveVersion?: number }): Partial<GameState> {
  const s = state as any
  // v3 将全地图城墙/城门耐久统一扩大 10 倍；旧存档只迁移一次。
  const shouldScaleCastleHp = (s.saveVersion ?? 0) < 3
  const shouldRetuneFatherLegacyGuard = (s.saveVersion ?? 0) < 4
  const migratedCastles = (s.castles || []).map((c: any) => {
    const legacyWallHp = c.wallHp ?? 100
    const legacyMaxWallHp = c.maxWallHp ?? 100
    const wallHp = shouldScaleCastleHp ? legacyWallHp * WALL_HP_SCALE : legacyWallHp
    const maxWallHp = shouldScaleCastleHp ? legacyMaxWallHp * WALL_HP_SCALE : legacyMaxWallHp
    return {
      ...c,
      wallHp,
      maxWallHp,
      gold: c.gold ?? 0,
      population: c.population ?? 100,
      maxPopulation: c.maxPopulation ?? Math.floor(maxWallHp / WALL_HP_PER_POPULATION_LEVEL) * 100,
      taxRate: c.taxRate ?? 0.1,
      // 旧档城堡可能缺 garrison 结构
      garrison: c.garrison ?? { slots: [] }
    }
  })
  // 英雄字段迁移：补齐后期新增的 inventory/potions/equipment/skillPoints 等字段
  // 旧档缺这些字段时打开英雄详情会崩溃
  const migratedHeroes = (s.heroes || []).map((h: any) => ({
    ...h,
    inventory: h.inventory ?? [],
    potions: h.potions ?? [],
    equipment: h.equipment ?? { weapon: null, armor: null, accessory: null },
    buffs: h.buffs ?? [],
    skills: h.skills ?? [],
    skillPoints: h.skillPoints ?? 0,
    army: h.army ?? { slots: [] },
    troopAttackBonuses: h.troopAttackBonuses ?? {}
  }))
  // 势力字段迁移：补齐后期新增的外交字段
  const migratedFactions = (s.factions || []).map((f: any) => ({
    ...f,
    diplomacyStatus: f.diplomacyStatus ?? {},
    peaceTurns: f.peaceTurns ?? {},
    missionProgress: f.missionProgress ?? {},
    relation: f.relation ?? 0,
    ai: f.ai ?? null
  }))
  // 清理 storyFlags 中节点图重构前的旧字段：
  // __pendingResponse 是旧 _playerchoice/_response 两阶段补丁暂存回应数据的 JSON 字符串，
  // 节点图模式下不再使用；旧存档可能残留，读档时删除避免泄漏。
  const migratedStoryFlags = { ...(s.storyFlags || {}) }
  delete migratedStoryFlags.__pendingResponse
  const migratedMapEntities = shouldRetuneFatherLegacyGuard
    ? (s.mapEntities || []).map(retuneFatherLegacyGuard)
    : (s.mapEntities || [])
  return {
    ...s,
    castles: migratedCastles,
    heroes: migratedHeroes,
    factions: migratedFactions,
    mapEntities: migratedMapEntities,
    // 这些字段在旧档中可能不存在，补默认值
    exploredTiles: s.exploredTiles || {},
    storyFlags: migratedStoryFlags,
    reputation: s.reputation || 0,
    oathBroken: s.oathBroken || 0,
    pendingStoryEvents: s.pendingStoryEvents || {},
    claimedTaskIds: s.claimedTaskIds || [],
    killedBosses: s.killedBosses || [],
    hasEmperorSword: s.hasEmperorSword || false,
    lastMonsterRefreshTurn: s.lastMonsterRefreshTurn ?? 0,
    terrain: s.terrain || []
  }
}

// 读取全部槽位元信息列表（含自动存档槽位）
function readSlotMetas(): SaveSlotMeta[] {
  const saves = loadAllSaves()
  const slots: SaveSlotMeta[] = []
  for (let i = 0; i < TOTAL_SLOT_COUNT; i++) {
    const isAuto = i === AUTO_SAVE_SLOT_INDEX
    const empty: SaveSlotMeta = {
      occupied: false,
      savedAt: 0,
      turn: 0,
      gold: 0,
      heroCount: 0,
      castleCount: 0,
      hasEmperorSword: false,
      killedBossCount: 0,
      isAutoSave: isAuto
    }
    slots.push(saves[i]?.meta ? { ...saves[i].meta, isAutoSave: isAuto } : empty)
  }
  return slots
}

export const useSaveStore = create<SaveStore>((set, get) => ({
  slots: readSlotMetas(),

  refreshSlots: () => {
    set({ slots: readSlotMetas() })
  },

  saveToSlot: (slotIndex) => {
    // 禁止写入自动存档槽位
    if (slotIndex === AUTO_SAVE_SLOT_INDEX) {
      console.warn('自动存档槽位不可手动保存')
      return false
    }
    try {
      const meta: SaveSlotMeta = { ...buildMetaFromState(false), isAutoSave: false }
      const saves = loadAllSaves()
      saves[slotIndex] = { meta, state: buildStateToSave() }
      // 检查写入返回值：localStorage 配额超限/隐私模式时 writeAllSaves 会返回 false，
      // 此时槽位实际未保存，必须返回 false 让 UI 提示玩家，避免"假保存"丢进度
      if (!writeAllSaves(saves)) {
        return false
      }

      set({ slots: readSlotMetas() })
      return true
    } catch (e) {
      console.error('保存失败', e)
      return false
    }
  },

  loadFromSlot: (slotIndex) => {
    try {
      const saves = loadAllSaves()
      const save = saves[slotIndex]
      if (!save) return false

      const stateToRestore = save.state
      // 旧存档字段迁移：补齐新增字段（heroes/potions/inventory、factions 外交字段、
      // lastMonsterRefreshTurn 等）。版本号低于当前版本的存档都会经过这里。
      const migrated = repairSavedMapAccessibility(migrateSaveState(stateToRestore))
      // 重置战斗状态，避免加载后卡在战斗界面
      useGameStore.setState({
        ...migrated,
        // 这些字段不持久化，重置为默认
        showHeroDeathAnimation: false,
        deathAnimation: null,
        currentBattleEntityId: null,
        currentBattleCastleId: null,
        currentBattleEnemyHeroId: null,
        castleBattleMode: null,
        turnNotifications: [],
        recruitPrompt: null,
        fleeLootPrompt: null,
        castleBattlePrompt: null,
        pendingActivityLog: [],
        aiTurnActive: false,
        battleRewards: null,
        // narrativeScene 强制重置为 null：旧档可能残留未关闭的剧情场景，
        // 读档后立即弹出会卡住玩家（场景引用的 choice/voice 可能已失效）
        narrativeScene: null,
        // 若恢复时在战斗阶段，强制回到地图
        gamePhase: stateToRestore.gamePhase === 'battle' ? 'map' : stateToRestore.gamePhase
      } as any)

      return true
    } catch (e) {
      console.error('读档失败', e)
      return false
    }
  },

  deleteSlot: (slotIndex) => {
    // 禁止删除自动存档槽位
    if (slotIndex === AUTO_SAVE_SLOT_INDEX) {
      console.warn('自动存档槽位不可手动删除')
      return
    }
    const saves = loadAllSaves()
    delete saves[slotIndex]
    // 删除失败时不刷新 slots，避免 UI 显示已删除但实际还在
    if (!writeAllSaves(saves)) {
      console.error('删除存档失败：localStorage 写入异常')
      return
    }
    set({ slots: readSlotMetas() })
  },

  isSlotOccupied: (slotIndex) => {
    return get().slots[slotIndex]?.occupied || false
  },

  autoSave: () => {
    try {
      const meta: SaveSlotMeta = { ...buildMetaFromState(true), isAutoSave: true }
      const saves = loadAllSaves()
      saves[AUTO_SAVE_SLOT_INDEX] = { meta, state: buildStateToSave() }
      // 自动存档同样需要检查写入返回值，配额超限时返回 false 让调用方感知
      if (!writeAllSaves(saves)) {
        return false
      }

      set({ slots: readSlotMetas() })
      return true
    } catch (e) {
      console.error('自动存档失败', e)
      return false
    }
  },

  isAutoSaveSlot: (slotIndex) => {
    return slotIndex === AUTO_SAVE_SLOT_INDEX
  }
}))
