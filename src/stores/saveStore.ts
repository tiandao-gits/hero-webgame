import { create } from 'zustand'
import { useGameStore } from './gameStore'
import { GameState } from '../types/game'

// 存档槽位数量
export const SAVE_SLOT_COUNT = 5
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
}

// 完整存档数据
interface SaveData {
  meta: SaveSlotMeta
  // 完整游戏状态（不含方法）
  state: Partial<GameState>
}

// UI 状态：加载/保存时的反馈
interface SaveStore {
  // 5 个槽位的元信息
  slots: SaveSlotMeta[]
  // 刷新槽位元信息（从 localStorage 读取）
  refreshSlots: () => void
  // 保存当前游戏到指定槽位
  saveToSlot: (slotIndex: number) => boolean
  // 从指定槽位加载游戏
  loadFromSlot: (slotIndex: number) => boolean
  // 删除指定槽位的存档
  deleteSlot: (slotIndex: number) => void
  // 槽位是否有存档
  isSlotOccupied: (slotIndex: number) => boolean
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

// 读取槽位元信息列表
function readSlotMetas(): SaveSlotMeta[] {
  const saves = loadAllSaves()
  const slots: SaveSlotMeta[] = []
  for (let i = 0; i < SAVE_SLOT_COUNT; i++) {
    slots.push(saves[i]?.meta || { occupied: false, savedAt: 0, turn: 0, gold: 0, heroCount: 0, castleCount: 0, hasEmperorSword: false, killedBossCount: 0 })
  }
  return slots
}

export const useSaveStore = create<SaveStore>((set, get) => ({
  slots: readSlotMetas(),

  refreshSlots: () => {
    set({ slots: readSlotMetas() })
  },

  saveToSlot: (slotIndex) => {
    try {
      const gs = useGameStore.getState()
      // 收集需要持久化的纯状态字段（排除函数和瞬时 UI 状态）
      const stateToSave: Partial<GameState> = {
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

      const meta: SaveSlotMeta = {
        occupied: true,
        savedAt: Date.now(),
        turn: gs.turn,
        gold: gs.resources.gold,
        heroCount: gs.heroes.length,
        castleCount: gs.castles.filter(c => c.owner === 'player').length,
        hasEmperorSword: (gs as any).hasEmperorSword || false,
        killedBossCount: ((gs as any).killedBosses || []).length
      }

      const saves = loadAllSaves()
      saves[slotIndex] = { meta, state: stateToSave }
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
      // 重置战斗状态，避免加载后卡在战斗界面
      useGameStore.setState({
        ...stateToRestore,
        // 这些字段不持久化，重置为默认
        showHeroDeathAnimation: false,
        currentBattleEntityId: null,
        turnNotifications: [],
        recruitPrompt: null,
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
    const saves = loadAllSaves()
    delete saves[slotIndex]
    writeAllSaves(saves)
    set({ slots: readSlotMetas() })
  },

  isSlotOccupied: (slotIndex) => {
    return get().slots[slotIndex]?.occupied || false
  }
}))
