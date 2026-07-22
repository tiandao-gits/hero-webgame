import type { StoreApi } from 'zustand'
import type { GameStore } from '../gameStore'
import { ui } from '../uiStore'

type GameStoreGet = StoreApi<GameStore>['getState']
type GameStoreSet = StoreApi<GameStore>['setState']
type DebugCheatActionKeys = 'executeDebugCheat'

const normalizeCheat = (command: string) => command.trim().toLowerCase().replace(/\s+/g, ' ')

const SUPERPOWER_BACKUP_KEYS = {
  active: '_debugSuperpowerActive',
  heroId: '_debugSuperpowerHeroId',
  hp: '_debugSuperpowerHp',
  maxHp: '_debugSuperpowerMaxHp',
  attack: '_debugSuperpowerAttack',
  defense: '_debugSuperpowerDefense'
} as const

const revealEveryTile = (size: number): string[] => {
  const tiles: string[] = []
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) tiles.push(`${x}-${y}`)
  }
  return tiles
}

export function createDebugCheatActions(
  set: GameStoreSet,
  get: GameStoreGet
): Pick<GameStore, DebugCheatActionKeys> {
  return {
    executeDebugCheat: (command) => {
      const cheat = normalizeCheat(command)

      if (cheat === 'superpower on') {
        const state = get()
        const protagonist = state.heroes.find(hero => hero.id === 'hero_1' && hero.factionId === 'player')
          || state.heroes.find(hero => hero.factionId === 'player')
        if (!protagonist) {
          ui.toast.error('秘籍执行失败：当前没有主角')
          return false
        }

        const alreadyActive = state.storyFlags[SUPERPOWER_BACKUP_KEYS.active] === true
          && state.storyFlags[SUPERPOWER_BACKUP_KEYS.heroId] === protagonist.id
        const storyFlags = alreadyActive
          ? state.storyFlags
          : {
              ...state.storyFlags,
              [SUPERPOWER_BACKUP_KEYS.active]: true,
              [SUPERPOWER_BACKUP_KEYS.heroId]: protagonist.id,
              [SUPERPOWER_BACKUP_KEYS.hp]: protagonist.hp,
              [SUPERPOWER_BACKUP_KEYS.maxHp]: protagonist.maxHp,
              [SUPERPOWER_BACKUP_KEYS.attack]: protagonist.attributes.attack,
              [SUPERPOWER_BACKUP_KEYS.defense]: protagonist.attributes.defense
            }
        set({
          heroes: state.heroes.map(hero => hero.id === protagonist.id
            ? {
                ...hero,
                hp: 99_999,
                maxHp: 99_999,
                attributes: {
                  ...hero.attributes,
                  attack: 99_999,
                  defense: 999
                }
            }
            : hero),
          storyFlags
        })
        ui.toast.success('秘籍已开启：主角获得超级力量')
        return true
      }

      if (cheat === 'superpower off') {
        const state = get()
        const backupHeroId = state.storyFlags[SUPERPOWER_BACKUP_KEYS.heroId]
        const backupHp = state.storyFlags[SUPERPOWER_BACKUP_KEYS.hp]
        const backupMaxHp = state.storyFlags[SUPERPOWER_BACKUP_KEYS.maxHp]
        const backupAttack = state.storyFlags[SUPERPOWER_BACKUP_KEYS.attack]
        const backupDefense = state.storyFlags[SUPERPOWER_BACKUP_KEYS.defense]
        const hasBackup = state.storyFlags[SUPERPOWER_BACKUP_KEYS.active] === true
          && typeof backupHeroId === 'string'
          && typeof backupHp === 'number'
          && typeof backupMaxHp === 'number'
          && typeof backupAttack === 'number'
          && typeof backupDefense === 'number'
        if (!hasBackup) {
          ui.toast.info('超级力量尚未开启')
          return true
        }

        const storyFlags = { ...state.storyFlags }
        Object.values(SUPERPOWER_BACKUP_KEYS).forEach(key => delete storyFlags[key])
        set({
          heroes: state.heroes.map(hero => hero.id === backupHeroId
            ? {
                ...hero,
                hp: backupHp,
                maxHp: backupMaxHp,
                attributes: {
                  ...hero.attributes,
                  attack: backupAttack,
                  defense: backupDefense
                }
              }
            : hero),
          storyFlags
        })
        ui.toast.success('秘籍已关闭：主角属性与血量已恢复')
        return true
      }

      if (cheat === 'givememoregold') {
        const state = get()
        set({ resources: { ...state.resources, gold: state.resources.gold + 100_000 } })
        ui.toast.success('秘籍生效：金币 +100000')
        return true
      }

      if (cheat === 'mist rolls away') {
        const state = get()
        const exploredTiles: Record<string, string[]> = {
          ...state.exploredTiles,
          main: revealEveryTile(state.mapSize)
        }
        state.dungeons.forEach(dungeon => {
          exploredTiles[dungeon.id] = revealEveryTile(dungeon.size)
        })
        set({ exploredTiles })
        ui.toast.success('秘籍生效：所有战争迷雾已消散')
        return true
      }

      ui.toast.warning('无效的游戏秘籍')
      return false
    }
  }
}
