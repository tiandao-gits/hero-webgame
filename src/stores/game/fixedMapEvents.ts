import type { MapEntity } from '../../types/game'
import { createMixedMonsterArmy } from './armyGeneration'
import { calculateMonsterPower } from './power'

export const FATHER_LEGACY_CHEST_POSITION = { x: 12, y: 2 } as const
export const FATHER_LEGACY_GUARD_POSITION = { x: 12, y: 5 } as const
export const FATHER_LEGACY_GUARD_TARGET_POWER = 15_000

function createLegacyGuardArmy() {
  const army = createMixedMonsterArmy(
    'Dragon',
    ['Hydra', 'Phoenix', 'Minotaur', 'Golem'],
    FATHER_LEGACY_GUARD_TARGET_POWER,
    5
  )
  const currentPower = army.reduce((sum, slot) => sum + calculateMonsterPower(slot.unitType, slot.count), 0)
  const primaryPower = Math.max(1, calculateMonsterPower(army[0].unitType, 1))
  const correction = Math.round((FATHER_LEGACY_GUARD_TARGET_POWER - currentPower) / primaryPower)
  army[0] = { ...army[0], count: Math.max(1, army[0].count + correction) }
  return army
}

/** 将旧存档中的遗物守卫同步到当前固定战力配置。 */
export function retuneFatherLegacyGuard(entity: MapEntity): MapEntity {
  if (entity.id !== 'father_legacy_guard') return entity
  const army = createLegacyGuardArmy()
  const actualPower = army.reduce(
    (sum, slot) => sum + calculateMonsterPower(slot.unitType, slot.count),
    0
  )
  return {
    ...entity,
    data: {
      ...entity.data,
      unitType: army[0].unitType,
      count: army[0].count,
      army,
      targetPower: FATHER_LEGACY_GUARD_TARGET_POWER,
      actualPower
    }
  }
}

/**
 * 在地图北侧建立先王遗物密室：边界山墙封闭，(12,5) 是唯一入口。
 * occupied 同时预留墙体和室内，避免后续随机实体覆盖固定事件。
 */
export function placeFatherLegacyEncounter(terrain: string[][], occupied: Set<string>): MapEntity[] {
  if (terrain.length <= 5 || terrain.some(row => row.length <= 14)) return []

  for (let y = 0; y <= 5; y++) {
    for (let x = 10; x <= 14; x++) {
      const boundary = x === 10 || x === 14 || y === 0 || y === 5
      terrain[y][x] = boundary ? 'mountain' : 'stone'
      occupied.add(`${x}-${y}`)
    }
  }
  terrain[FATHER_LEGACY_GUARD_POSITION.y][FATHER_LEGACY_GUARD_POSITION.x] = 'road'
  terrain[FATHER_LEGACY_CHEST_POSITION.y][FATHER_LEGACY_CHEST_POSITION.x] = 'stone'

  // 从唯一入口向玩家初始区域铺设预留道路，确保连通修复无需从密室侧墙另开出口。
  for (let y = 6; y <= 10; y++) {
    terrain[y][12] = 'road'
    occupied.add(`12-${y}`)
  }
  for (let x = 10; x <= 12; x++) {
    terrain[10][x] = 'road'
    occupied.add(`${x}-10`)
  }

  const guard = retuneFatherLegacyGuard({
    id: 'father_legacy_guard',
    type: 'monster',
    position: { ...FATHER_LEGACY_GUARD_POSITION },
    data: {
      fixedEncounter: 'father_legacy',
      forceBattle: true
    }
  })
  return [
    guard,
    {
      id: 'father_legacy_chest',
      type: 'chest',
      position: { ...FATHER_LEGACY_CHEST_POSITION },
      data: {
        hidden: true,
        revealDistance: 2,
        specialEvent: 'father_legacy',
        loot: { type: 'royal_legacy' }
      }
    }
  ]
}
