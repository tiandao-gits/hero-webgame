import type { AIIntelReport, Castle, Faction, Position } from '../../../types/game'
import { calculateHeroPower, calculateMonsterPower, useGameStore } from '../../../stores/gameStore'
import { ensureFactionAIState } from './factionAIState'

const SCOUT_RADIUS = 8
const INTEL_TTL = 10

function key(position: Position): string {
  return `${position.x}-${position.y}`
}

function castlePower(castle: Castle): number {
  return castle.wallHp + castle.garrison.slots.reduce(
    (sum, slot) => sum + calculateMonsterPower(slot.unitType, slot.count),
    0
  )
}

function powerBand(power: number, observed: boolean): [number, number] {
  const variance = observed ? 0.15 : 0.4
  const round = (value: number) => Math.max(0, Math.round(value / 50) * 50)
  return [round(power * (1 - variance)), round(power * (1 + variance))]
}

function tilesAround(position: Position, radius: number, mapSize: number): string[] {
  const result: string[] = []
  for (let y = Math.max(0, position.y - radius); y <= Math.min(mapSize - 1, position.y + radius); y++) {
    for (let x = Math.max(0, position.x - radius); x <= Math.min(mapSize - 1, position.x + radius); x++) {
      if (Math.abs(x - position.x) + Math.abs(y - position.y) <= radius) result.push(`${x}-${y}`)
    }
  }
  return result
}

/**
 * 刷新势力战争迷雾和侦察报告。英雄必须进入侦察半径才能暴露；城堡位置公开，
 * 但未被实际侦察时只提供较宽的战力区间。
 */
export function updateFactionIntelligence(faction: Faction): AIIntelReport[] {
  const state = useGameStore.getState()
  const ai = ensureFactionAIState(faction)
  const observers = [
    ...state.heroes.filter(hero => hero.factionId === faction.id && hero.hp > 0).map(hero => hero.position),
    ...state.castles.filter(castle => castle.factionId === faction.id).map(castle => castle.position)
  ]
  const visibleTiles = new Set(observers.flatMap(position => tilesAround(position, SCOUT_RADIUS, state.mapSize || 80)))
  const knownTiles = new Set([...ai.knownTiles, ...visibleTiles])
  const currentReports: AIIntelReport[] = []

  state.castles.filter(castle => castle.factionId !== faction.id).forEach(castle => {
    const observed = visibleTiles.has(key(castle.position))
    knownTiles.add(key(castle.position))
    const [powerMin, powerMax] = powerBand(castlePower(castle), observed)
    currentReports.push({
      id: `intel_${faction.id}_castle_${castle.id}`,
      factionId: faction.id,
      targetFactionId: castle.factionId || 'neutral',
      targetType: 'castle',
      targetId: castle.id,
      position: { ...castle.position },
      powerMin,
      powerMax,
      lastSeenTurn: observed ? state.turn : 0
    })
  })

  state.heroes
    .filter(hero => hero.factionId !== faction.id && hero.hp > 0 && visibleTiles.has(key(hero.position)))
    .forEach(hero => {
      const [powerMin, powerMax] = powerBand(calculateHeroPower(hero), true)
      currentReports.push({
        id: `intel_${faction.id}_hero_${hero.id}`,
        factionId: faction.id,
        targetFactionId: hero.factionId,
        targetType: 'hero',
        targetId: hero.id,
        position: { ...hero.position },
        powerMin,
        powerMax,
        lastSeenTurn: state.turn
      })
    })

  const merged = new Map(ai.intelReports
    .filter(report => state.turn - report.lastSeenTurn <= INTEL_TTL || report.targetType === 'castle')
    .map(report => [report.id, report]))
  currentReports.forEach(report => merged.set(report.id, report))
  const intelReports = [...merged.values()]
  useGameStore.setState(current => ({
    factions: current.factions.map(candidate => candidate.id === faction.id
      ? { ...candidate, ai: { ...ensureFactionAIState(candidate), knownTiles: [...knownTiles], intelReports } }
      : candidate)
  }))
  return intelReports
}

