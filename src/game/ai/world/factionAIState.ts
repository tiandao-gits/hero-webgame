import type { Faction, FactionAIState, FactionAIStrategy, Resources } from '../../../types/game'

const ZERO_RESOURCES: Resources = {
  gold: 0,
  wood: 0,
  ore: 0,
  gems: 0,
  sulfur: 0,
  mercury: 0,
  food: 0
}

const INITIAL_AI_RESOURCES: Record<string, Resources> = {
  enemy_1: { gold: 5200, wood: 45, ore: 32, gems: 4, sulfur: 2, mercury: 0, food: 520 },
  enemy_2: { gold: 4700, wood: 38, ore: 38, gems: 3, sulfur: 0, mercury: 3, food: 600 }
}

function strategyForFaction(factionId: string): FactionAIStrategy {
  if (factionId === 'enemy_1') return 'aggressive'
  if (factionId === 'enemy_2') return 'balanced'
  return 'defensive'
}

export function createInitialFactionAIState(factionId: string): FactionAIState {
  return {
    resources: { ...(INITIAL_AI_RESOURCES[factionId] || ZERO_RESOURCES) },
    incomeForecast: [],
    strategy: strategyForFaction(factionId),
    economyMode: 'normal',
    knownTiles: [],
    intelReports: [],
    defenseReserve: {},
    buildQueue: [],
    recruitQueue: [],
    operations: [],
    lastHeroRecruitTurn: -10
  }
}

/** 旧存档兼容：补齐新增字段，同时保留已有的 AI 进度。 */
export function ensureFactionAIState(faction: Faction): FactionAIState {
  const initial = createInitialFactionAIState(faction.id)
  const current = faction.ai
  if (!current) return initial
  return {
    ...initial,
    ...current,
    resources: { ...initial.resources, ...current.resources },
    incomeForecast: [...(current.incomeForecast || [])],
    knownTiles: [...(current.knownTiles || [])],
    intelReports: [...(current.intelReports || [])],
    defenseReserve: { ...(current.defenseReserve || {}) },
    buildQueue: [...(current.buildQueue || [])],
    recruitQueue: [...(current.recruitQueue || [])],
    operations: (current.operations || []).map(operation => ({
      ...operation,
      path: [...(operation.path || [])]
    }))
  }
}

export function canAfford(resources: Resources, cost: Partial<Resources>): boolean {
  return Object.entries(cost).every(([key, amount]) =>
    resources[key as keyof Resources] >= (amount || 0)
  )
}

export function spendResources(resources: Resources, cost: Partial<Resources>): Resources | null {
  if (!canAfford(resources, cost)) return null
  const next = { ...resources }
  Object.entries(cost).forEach(([key, amount]) => {
    next[key as keyof Resources] = Math.max(0, next[key as keyof Resources] - (amount || 0))
  })
  return next
}

export function addResources(resources: Resources, income: Partial<Resources>): Resources {
  const next = { ...resources }
  Object.entries(income).forEach(([key, amount]) => {
    next[key as keyof Resources] = Math.max(0, next[key as keyof Resources] + (amount || 0))
  })
  return next
}
