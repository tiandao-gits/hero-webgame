import { create } from 'zustand'
import { useGameStore } from './gameStore'
import { GameState } from '../types/game'

// 玩家可手动存档的槽位数量
export const SAVE_SLOT_COUNT = 5
// 自动存档槽位索引（独立于玩家槽位，玩家只能读取，不能存/删）
export const AUTO_SAVE_SLOT_INDEX = 5
// 总槽位数（玩家槽位 + 自动存档槽位）
export const TOTAL_SLOT_COUNT = SAVE_SLOT_COUNT + 1
const STORAGE_KEY = 'heroes3_save_slots'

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
  state: Partial<GameState>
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

// 写入所有存档
function writeAllSaves(saves: Record<number, SaveData>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saves))
  } catch (e) {
    console.error('保存失败：localStorage 写入异常', e)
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
function buildStateToSave(): Partial<GameState> {
  const gs = useGameStore.getState()
  return {
    turn: gs.turn,
    phase: gs.phase,
    resources: gs.resources,
    heroes: gs.heroes,
    castles: gs.castles,
    mapEntities: gs.mapEntities,
    selectedHero: gs.selectedHero,
    gamePhase: gs.gamePhase,
    tasks: gs.tasks,
    factions: gs.factions,
    gameOver: gs.gameOver,
    allianceRequests: gs.allianceRequests,
    mapSize: gs.mapSize,
    terrain: gs.terrain,
    currentLayer: gs.currentLayer,
    dungeons: gs.dungeons,
    currentDungeonId: gs.currentDungeonId,
    exploredTiles: gs.exploredTiles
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
      writeAllSaves(saves)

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
      // 兼容旧存档：城堡补齐新增字段（gold/population/maxPopulation/taxRate）
      const migratedCastles = (stateToRestore.castles || []).map(c => ({
        ...c,
        gold: c.gold ?? 0,
        population: c.population ?? 100,
        maxPopulation: c.maxPopulation ?? Math.floor((c.maxWallHp || 100) / 50) * 100,
        taxRate: c.taxRate ?? 0.1
      }))
      // 重置战斗状态，避免加载后卡在战斗界面
      useGameStore.setState({
        ...stateToRestore,
        // 这些字段不持久化，重置为默认
        showHeroDeathAnimation: false,
        currentBattleEntityId: null,
        turnNotifications: [],
        recruitPrompt: null,
        castleBattlePrompt: null,
        castleBattleMode: null,
        pendingActivityLog: [],
        // 兼容旧存档：城堡字段迁移
        castles: migratedCastles,
        // 兼容旧存档：若没有 exploredTiles 字段则初始化为空
        exploredTiles: stateToRestore.exploredTiles || {},
        // 兼容旧存档：若没有 terrain 字段则用空数组（GameMap 会兜底重新生成视图，但寻路会受影响——建议开新档）
        terrain: stateToRestore.terrain || [],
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
    writeAllSaves(saves)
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
      writeAllSaves(saves)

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
