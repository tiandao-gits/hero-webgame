import type { AITarget } from './types'
import type { Castle, Faction, Hero, WarOperation } from '../../../types/game'
import { calculateHeroPower, calculateMonsterPower, useGameStore } from '../../../stores/gameStore'
import { ensureFactionAIState } from './factionAIState'
import { planExpeditionTransfer, recoverHeroAtFriendlyCastle } from './logistics'
import { calculateDistance, smartMove } from './navigation'
import { synchronizeFactionMembers } from './factionState'
import { updateFactionIntelligence } from './intelligence'

const OPERATION_ADVANTAGE = 1.3
const PLAYER_ASSAULT_ADVANTAGE = 1.15
const COALITION_SUPPORT_FACTOR = 0.6
const MAX_OPERATION_HISTORY = 6

function castlePower(castle: Castle): number {
  return castle.wallHp + castle.garrison.slots.reduce(
    (sum, slot) => sum + calculateMonsterPower(slot.unitType, slot.count),
    0
  )
}

function updateOperations(
  factionId: string,
  updater: (operations: WarOperation[]) => WarOperation[]
): void {
  useGameStore.setState(current => ({
    factions: current.factions.map(faction => {
      if (faction.id !== factionId) return faction
      const ai = ensureFactionAIState(faction)
      const operations = updater(ai.operations)
      const completed = operations.filter(operation => operation.stage === 'complete').slice(-MAX_OPERATION_HISTORY)
      const active = operations.filter(operation => operation.stage !== 'complete')
      return { ...faction, ai: { ...ai, operations: [...completed, ...active] } }
    })
  }))
}

function patchOperation(factionId: string, operationId: string, patch: Partial<WarOperation>): void {
  updateOperations(factionId, operations => operations.map(operation =>
    operation.id === operationId ? { ...operation, ...patch } : operation
  ))
}

function targetForOperation(operation: WarOperation): AITarget | null {
  const state = useGameStore.getState()
  if (operation.targetType === 'hero') {
    const hero = state.heroes.find(candidate => candidate.id === operation.targetId && candidate.hp > 0)
    return hero ? { type: 'hero', id: hero.id, position: hero.position, priority: 100 } : null
  }
  const castle = state.castles.find(candidate => candidate.id === operation.targetId && candidate.factionId === operation.targetFactionId)
  return castle ? { type: 'castle', id: castle.id, position: castle.position, priority: 100 } : null
}

function targetPower(target: AITarget): number {
  const state = useGameStore.getState()
  if (target.type === 'hero') {
    const hero = state.heroes.find(candidate => candidate.id === target.id)
    return hero ? calculateHeroPower(hero) : 0
  }
  if (target.type === 'castle') {
    const castle = state.castles.find(candidate => candidate.id === target.id)
    return castle ? castlePower(castle) : 0
  }
  return 0
}

function selectOperationTarget(faction: Faction): { target: AITarget; targetFactionId: string } | null {
  const state = useGameStore.getState()
  const ai = ensureFactionAIState(faction)
  const enemies = state.factions.filter(other =>
    other.id !== faction.id && faction.diplomacyStatus[other.id] === 'war'
  )
  const enemyIds = new Set(enemies.map(enemy => enemy.id))
  const atWarWithPlayer = enemyIds.has('player')
  const sharedPlayerTargetId = atWarWithPlayer
    ? state.factions
        .filter(other => other.id !== faction.id && !other.isPlayer && other.diplomacyStatus.player === 'war')
        .flatMap(other => ensureFactionAIState(other).operations)
        .find(operation =>
          operation.stage !== 'complete'
          && operation.targetFactionId === 'player'
          && (operation.targetType === 'castle' || operation.targetType === 'hero')
        )?.targetId
    : undefined
  const targets = ai.intelReports
    .filter(report => enemyIds.has(report.targetFactionId))
    .filter(report => report.targetType === 'castle' || state.turn - report.lastSeenTurn <= 10)
    .map(report => ({
      target: {
        type: report.targetType,
        id: report.targetId,
        position: { ...report.position },
        priority: report.targetType === 'castle' ? 100 : 90
      } as AITarget,
      targetFactionId: report.targetFactionId,
      power: (report.powerMin + report.powerMax) / 2,
      sharedFocus: report.targetId === sharedPlayerTargetId,
      playerTarget: report.targetFactionId === 'player'
    }))
  const selected = targets.sort((a, b) =>
    Number(b.sharedFocus) - Number(a.sharedFocus)
    || Number(b.playerTarget) - Number(a.playerTarget)
    || a.power - b.power
    || b.target.priority - a.target.priority
  )[0]
  return selected ? { target: selected.target, targetFactionId: selected.targetFactionId } : null
}

/** 只创建持久任务，不生成英雄或兵力。 */
export function ensureWarOperation(faction: Faction): WarOperation | null {
  const state = useGameStore.getState()
  const currentFaction = state.factions.find(candidate => candidate.id === faction.id) || faction
  updateFactionIntelligence(currentFaction)
  const refreshedFaction = useGameStore.getState().factions.find(candidate => candidate.id === faction.id) || currentFaction
  const ai = ensureFactionAIState(refreshedFaction)
  const existing = ai.operations.find(operation => operation.stage !== 'complete')
  if (existing) return existing

  const selection = selectOperationTarget(refreshedFaction)
  const sourceCastle = state.castles
    .filter(castle => castle.factionId === faction.id)
    .sort((a, b) => castlePower(b) - castlePower(a))[0]
  if (!selection || !sourceCastle) return null

  const assignedHero = state.heroes
    .filter(hero => hero.factionId === faction.id && hero.hp >= hero.maxHp * 0.5)
    .sort((a, b) => calculateDistance(a.position, sourceCastle.position) - calculateDistance(b.position, sourceCastle.position))[0]
  const operation: WarOperation = {
    id: `operation_${faction.id}_${state.turn}_${selection.target.id}`,
    factionId: faction.id,
    targetFactionId: selection.targetFactionId,
    targetType: selection.target.type as 'hero' | 'castle',
    targetId: selection.target.id,
    targetPosition: { ...selection.target.position },
    sourceCastleId: sourceCastle.id,
    assignedHeroId: assignedHero?.id || null,
    stage: 'assemble',
    requiredPower: Math.max(
      600,
      Math.ceil(targetPower(selection.target) * (
        selection.targetFactionId === 'player' ? PLAYER_ASSAULT_ADVANTAGE : OPERATION_ADVANTAGE
      ))
    ),
    createdTurn: state.turn,
    lastProgressTurn: state.turn,
    failedAttacks: 0,
    path: [{ ...(assignedHero?.position || sourceCastle.position) }]
  }
  updateOperations(faction.id, operations => [...operations, operation])
  state.addTurnNotification(
    'ai_action',
    `${faction.name} 建立持续作战任务：在 ${sourceCastle.name} 集结，目标为 ${selection.target.type === 'castle' ? '城堡' : '英雄'} ${selection.target.id}`
  )
  return operation
}

function assignHero(operation: WarOperation, faction: Faction): Hero | null {
  const state = useGameStore.getState()
  const assigned = operation.assignedHeroId
    ? state.heroes.find(hero => hero.id === operation.assignedHeroId && hero.hp > 0)
    : null
  if (assigned) return assigned
  const source = state.castles.find(castle => castle.id === operation.sourceCastleId)
  if (!source) return null
  const usedHeroIds = new Set(
    ensureFactionAIState(state.factions.find(candidate => candidate.id === faction.id) || faction).operations
      .filter(candidate => candidate.stage !== 'complete' && candidate.id !== operation.id)
      .map(candidate => candidate.assignedHeroId)
      .filter((id): id is string => Boolean(id))
  )
  const hero = state.heroes
    .filter(candidate => candidate.factionId === faction.id && candidate.hp >= candidate.maxHp * 0.5 && !usedHeroIds.has(candidate.id))
    .sort((a, b) => calculateDistance(a.position, source.position) - calculateDistance(b.position, source.position))[0]
  if (hero) patchOperation(faction.id, operation.id, { assignedHeroId: hero.id, lastProgressTurn: state.turn })
  return hero || null
}

function assembleOperation(operation: WarOperation, faction: Faction): void {
  const state = useGameStore.getState()
  const hero = assignHero(operation, faction)
  const source = state.castles.find(castle => castle.id === operation.sourceCastleId && castle.factionId === faction.id)
  if (!hero || !source) return
  if (calculateDistance(hero.position, source.position) > 1) {
    const before = { ...hero.position }
    smartMove(hero, source.position)
    const moved = useGameStore.getState().heroes.find(candidate => candidate.id === hero.id)
    if (moved && calculateDistance(before, moved.position) > 0) {
      patchOperation(faction.id, operation.id, {
        lastProgressTurn: state.turn,
        path: [...operation.path, { ...moved.position }]
      })
    }
    return
  }

  const currentFaction = state.factions.find(candidate => candidate.id === faction.id) || faction
  const ai = ensureFactionAIState(currentFaction)
  const reserveTotalPower = ai.defenseReserve[source.id] || 300
  const reserveArmyPower = Math.max(0, reserveTotalPower - source.wallHp)
  const heroBasePower = Math.max(0, calculateHeroPower({ ...hero, army: { slots: [] } }))
  const transfer = planExpeditionTransfer(
    source.garrison.slots,
    hero.army.slots,
    Math.max(0, operation.requiredPower - heroBasePower),
    reserveArmyPower
  )
  const nextHero = { ...hero, army: { slots: transfer.heroSlots } }
  const power = calculateHeroPower(nextHero)
  const movedCount = Object.values(transfer.transferred).reduce((sum, count) => sum + count, 0)
  if (movedCount > 0) {
    useGameStore.setState(current => ({
      heroes: current.heroes.map(candidate => candidate.id === hero.id ? nextHero : candidate),
      castles: current.castles.map(castle => castle.id === source.id ? { ...castle, garrison: { slots: transfer.garrisonSlots } } : castle)
    }))
    state.addTurnNotification('ai_action', `${faction.name} 从 ${source.name} 调集 ${movedCount} 名真实驻军编入 ${hero.name}`)
  }
  if (power >= operation.requiredPower * 0.9) {
    patchOperation(faction.id, operation.id, { stage: 'march', lastProgressTurn: state.turn })
  }
}

function marchOperation(operation: WarOperation, faction: Faction): void {
  const state = useGameStore.getState()
  const hero = assignHero(operation, faction)
  const target = targetForOperation(operation)
  if (!target) {
    patchOperation(faction.id, operation.id, { stage: 'complete', lastProgressTurn: state.turn })
    return
  }
  if (!hero) return
  const before = { ...hero.position }
  smartMove(hero, target.position)
  const moved = useGameStore.getState().heroes.find(candidate => candidate.id === hero.id)
  const patch: Partial<WarOperation> = { targetPosition: { ...target.position } }
  if (moved && calculateDistance(before, moved.position) > 0) {
    patch.lastProgressTurn = state.turn
    patch.path = [...operation.path, { ...moved.position }]
  }
  if (moved && calculateDistance(moved.position, target.position) <= 1) patch.stage = 'attack'
  patchOperation(faction.id, operation.id, patch)
  if (moved && calculateDistance(before, moved.position) > 0) {
    state.addTurnNotification('ai_action', `${faction.name} 的 ${hero.name} 正沿作战任务路线向 ${operation.targetId} 行军`)
  }
}

function resolveOperationBattle(hero: Hero, operation: WarOperation, faction: Faction): 'victory' | 'defeat' | 'invalid' {
  const state = useGameStore.getState()
  const target = targetForOperation(operation)
  if (!target || faction.diplomacyStatus[operation.targetFactionId] !== 'war') return 'invalid'
  const defenderPower = targetPower(target)
  const coalitionSupporters = operation.targetFactionId === 'player'
    ? state.factions
        .filter(other =>
          other.id !== faction.id
          && !other.isPlayer
          && other.diplomacyStatus.player === 'war'
        )
        .flatMap(other => ensureFactionAIState(other).operations)
        .filter(otherOperation =>
          otherOperation.stage === 'attack'
          && otherOperation.targetId === operation.targetId
          && otherOperation.assignedHeroId
        )
        .map(otherOperation => state.heroes.find(candidate =>
          candidate.id === otherOperation.assignedHeroId
          && candidate.hp > 0
          && calculateDistance(candidate.position, target.position) <= 2
        ))
        .filter((candidate): candidate is Hero => Boolean(candidate))
    : []
  const supportPower = coalitionSupporters.reduce(
    (sum, supporter) => sum + calculateHeroPower(supporter) * COALITION_SUPPORT_FACTOR,
    0
  )
  const attackerPower = calculateHeroPower(hero) + supportPower
  if (coalitionSupporters.length > 0) {
    state.addTurnNotification(
      'ai_action',
      `${faction.name} 联合 ${coalitionSupporters.map(supporter => supporter.name).join('、')} 集中兵力进攻 ${operation.targetId}`
    )
  }
  const ratio = defenderPower > 0 ? attackerPower / defenderPower : 5
  if (ratio < 1.08) {
    const remainingRatio = ratio >= 0.85 ? 0.55 : 0.35
    const slots = hero.army.slots
      .map(slot => ({ ...slot, count: Math.max(0, Math.floor(slot.count * remainingRatio)) }))
      .filter(slot => slot.count > 0)
    state.updateHero(hero.id, { army: { slots }, hp: Math.max(1, Math.floor(hero.hp * 0.55)) })
    state.addTurnNotification('ai_action', `${faction.name} 的 ${hero.name} 攻击 ${operation.targetId} 失败，任务转入撤退整补`)
    return 'defeat'
  }

  const lossRatio = ratio >= 2 ? 0.1 : ratio >= 1.5 ? 0.2 : ratio >= 1.2 ? 0.35 : 0.5
  const survivorSlots = hero.army.slots
    .map(slot => ({ ...slot, count: Math.max(0, Math.floor(slot.count * (1 - lossRatio))) }))
    .filter(slot => slot.count > 0)
  state.updateHero(hero.id, { army: { slots: survivorSlots } })
  if (target.type === 'hero') {
    const remainingHeroes = useGameStore.getState().heroes.filter(candidate => candidate.id !== target.id)
    const current = useGameStore.getState()
    useGameStore.setState({
      heroes: remainingHeroes,
      factions: synchronizeFactionMembers(current.factions, remainingHeroes, current.castles),
      selectedHero: current.selectedHero === target.id
        ? (remainingHeroes.find(candidate => candidate.factionId === 'player' && candidate.hp > 0)?.id || null)
        : current.selectedHero
    })
  } else if (target.type === 'castle') {
    const castle = useGameStore.getState().castles.find(candidate => candidate.id === target.id)
    if (castle) state.updateCastle(castle.id, {
      owner: faction.id === 'player' ? 'player' : 'enemy',
      factionId: faction.id,
      garrison: { slots: [] },
      wallHp: Math.max(1, Math.floor(castle.maxWallHp * 0.35))
    })
  }
  state.addTurnNotification('ai_action', `${faction.name} 的持续作战任务击败 ${operation.targetId}`)
  return 'victory'
}

function attackOperation(operation: WarOperation, faction: Faction): void {
  const state = useGameStore.getState()
  const hero = operation.assignedHeroId ? state.heroes.find(candidate => candidate.id === operation.assignedHeroId) : null
  if (!hero) {
    patchOperation(faction.id, operation.id, { assignedHeroId: null, stage: 'assemble' })
    return
  }
  const result = resolveOperationBattle(hero, operation, faction)
  if (result === 'victory' || result === 'invalid') {
    patchOperation(faction.id, operation.id, { stage: 'complete', lastProgressTurn: state.turn })
  } else {
    patchOperation(faction.id, operation.id, {
      stage: 'retreat',
      failedAttacks: operation.failedAttacks + 1,
      lastProgressTurn: state.turn
    })
  }
}

function resupplyOperation(operation: WarOperation, faction: Faction): void {
  const state = useGameStore.getState()
  const hero = operation.assignedHeroId ? state.heroes.find(candidate => candidate.id === operation.assignedHeroId) : null
  const source = state.castles.find(castle => castle.id === operation.sourceCastleId && castle.factionId === faction.id)
  if (!hero || !source) {
    patchOperation(faction.id, operation.id, { stage: 'complete' })
    return
  }
  if (calculateDistance(hero.position, source.position) > 1) {
    const before = { ...hero.position }
    smartMove(hero, source.position)
    const moved = useGameStore.getState().heroes.find(candidate => candidate.id === hero.id)
    if (moved && calculateDistance(before, moved.position) > 0) {
      patchOperation(faction.id, operation.id, {
        lastProgressTurn: state.turn,
        path: [...operation.path, { ...moved.position }]
      })
    }
    return
  }
  recoverHeroAtFriendlyCastle(hero, faction)
  const refreshed = useGameStore.getState().heroes.find(candidate => candidate.id === hero.id)
  if (refreshed && refreshed.hp >= refreshed.maxHp * 0.8) {
    patchOperation(faction.id, operation.id, { stage: 'assemble', lastProgressTurn: state.turn })
  } else if (operation.stage === 'retreat') {
    patchOperation(faction.id, operation.id, { stage: 'resupply', lastProgressTurn: state.turn })
  }
}

export function processWarOperations(faction: Faction): void {
  const currentFaction = useGameStore.getState().factions.find(candidate => candidate.id === faction.id) || faction
  const operation = ensureWarOperation(currentFaction)
  if (!operation) return
  if (operation.stage === 'march' || operation.stage === 'attack') {
    const source = useGameStore.getState().castles.find(castle => castle.id === operation.sourceCastleId)
    const reserve = ensureFactionAIState(currentFaction).defenseReserve[operation.sourceCastleId] || 0
    if (!source || source.factionId !== faction.id) {
      patchOperation(faction.id, operation.id, { stage: 'complete' })
      return
    }
    if (castlePower(source) < reserve) {
      patchOperation(faction.id, operation.id, { stage: 'retreat', lastProgressTurn: useGameStore.getState().turn })
      useGameStore.getState().addTurnNotification('ai_action', `${faction.name} 因 ${source.name} 防守低于下限，召回远征军增援`)
      return
    }
  }
  switch (operation.stage) {
    case 'assemble': assembleOperation(operation, currentFaction); break
    case 'march': marchOperation(operation, currentFaction); break
    case 'attack': attackOperation(operation, currentFaction); break
    case 'retreat':
    case 'resupply': resupplyOperation(operation, currentFaction); break
    case 'complete': break
  }
}

export function activeOperationHeroIds(faction: Faction): Set<string> {
  return new Set(
    ensureFactionAIState(faction).operations
      .filter(operation => operation.stage !== 'complete')
      .map(operation => operation.assignedHeroId)
      .filter((id): id is string => Boolean(id))
  )
}
