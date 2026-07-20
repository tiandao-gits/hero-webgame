import type { GameState, MapEntity, Position } from '../../types/game'
import { findNearestPassable } from '../utils/terrainUtils'

function occupiedKeys(state: GameState): Set<string> {
  const occupied = new Set<string>()
  state.heroes.forEach(hero => occupied.add(`${hero.position.x}-${hero.position.y}`))
  state.castles.forEach(castle => occupied.add(`${castle.position.x}-${castle.position.y}`))
  state.mapEntities.forEach(entity => occupied.add(`${entity.position.x}-${entity.position.y}`))
  return occupied
}

function storySpawnPosition(state: GameState, preferred: Position): Position | null {
  return findNearestPassable(state.terrain as any, preferred, 18, occupiedKeys(state))
}

export function appendWeakRaid(state: GameState): MapEntity[] {
  if (state.mapEntities.some(entity => entity.id === 'story_act1_raid')) return state.mapEntities
  const hero = state.heroes.find(candidate => candidate.factionId === 'player')
  const position = storySpawnPosition(state, hero ? { x: hero.position.x + 3, y: hero.position.y + 2 } : { x: 12, y: 12 })
  if (!position) return state.mapEntities
  return [...state.mapEntities, {
    id: 'story_act1_raid',
    type: 'monster',
    position,
    data: {
      name: '趁乱而来的劫掠队',
      unitType: 'Goblin',
      count: 10,
      army: [{ unitType: 'Goblin', count: 10 }, { unitType: 'Wolf', count: 6 }],
      storyEncounter: 'act1_raid'
    }
  }]
}

export function appendRetaliationRaid(state: GameState, id: string, strength = 1): MapEntity[] {
  if (state.mapEntities.some(entity => entity.id === id)) return state.mapEntities
  const hero = state.heroes.find(candidate => candidate.factionId === 'player')
  const position = storySpawnPosition(state, hero ? { x: hero.position.x + 4, y: hero.position.y - 2 } : { x: 16, y: 16 })
  if (!position) return state.mapEntities
  const goblins = Math.max(8, Math.floor(18 * strength))
  const orcs = Math.max(4, Math.floor(8 * strength))
  return [...state.mapEntities, {
    id, type: 'monster', position,
    data: {
      name: '剧情报复军', unitType: 'Goblin', count: goblins + orcs,
      army: [{ unitType: 'Goblin', count: goblins }, { unitType: 'Orc', count: orcs }],
      storyEncounter: 'retaliation'
    }
  }]
}

const FOREIGN_WAVES = [
  [{ unitType: 'Goblin', count: 45 }, { unitType: 'Orc', count: 24 }],
  [{ unitType: 'Infernal', count: 28 }, { unitType: 'AbyssWarrior', count: 14 }, { unitType: 'RiftMage', count: 8 }],
  [{ unitType: 'Demon', count: 24 }, { unitType: 'RiftMage', count: 14 }, { unitType: 'AbyssWarrior', count: 20 }]
]

export function appendForeignInvasionWave(state: GameState, wave: number): MapEntity[] {
  const clampedWave = Math.max(1, Math.min(3, wave))
  const id = `foreign_invasion_wave_${clampedWave}`
  if (state.mapEntities.some(entity => entity.id === id)) return state.mapEntities
  const position = storySpawnPosition(state, { x: 40 + clampedWave * 4, y: 72 - clampedWave * 2 })
  if (!position) return state.mapEntities
  const scoutMultiplier = state.storyFlags.foreignDefectableScout ? 0.85 : 1
  const army = FOREIGN_WAVES[clampedWave - 1].map(slot => ({ ...slot, count: Math.max(1, Math.floor(slot.count * scoutMultiplier)) }))
  return [...state.mapEntities, {
    id,
    type: 'monster',
    position,
    data: {
      name: `异界远征军·第${clampedWave}波`,
      unitType: army[0].unitType,
      count: army.reduce((sum, slot) => sum + slot.count, 0),
      army,
      storyEncounter: 'foreign_invasion',
      foreignWave: clampedWave
    }
  }]
}
