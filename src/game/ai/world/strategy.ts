import { Faction, Hero, MapEntity } from '../../../types/game'
import { UNIT_CONFIGS } from '../../config/units'
import { calculateHeroPower, calculateMapEntityPower, calculateMonsterPower, useGameStore } from '../../../stores/gameStore'
import { calculateDistance, clampPosition, smartMove } from './navigation'
import { AIDecision, AITarget } from './types'
import { synchronizeFactionMembers } from './factionState'
import { recoverHeroAtFriendlyCastle } from './logistics'
import { getDefenseAssignment } from './defense'
import { ensureFactionAIState } from './factionAIState'


export function executeHeroDecision(hero: Hero, faction: Faction): void {
  executeDecision(hero, decideHeroAction(hero, faction), faction)
}

export function decideHeroAction(hero: Hero, faction: Faction): AIDecision {
  if (hero.hp < hero.maxHp * 0.3) return 'retreat'
  if (getDefenseAssignment(hero, faction)) return 'defend'

  const targets = findTargets(hero, faction)
  const combatTargets = targets.filter(target => ['hero', 'castle', 'tribe', 'monster'].includes(target.type))
  if (hero.army.slots.length > 0 && selectBestTarget(hero, combatTargets, faction)) return 'attack'
  return 'explore'
}

export function findTargets(hero: Hero, faction: Faction): AITarget[] {
  const state = useGameStore.getState()
  const ai = ensureFactionAIState(state.factions.find(candidate => candidate.id === faction.id) || faction)
  const targets: AITarget[] = []
  const knownTiles = new Set(ai.knownTiles)

  ai.intelReports.forEach(report => {
    if (faction.diplomacyStatus[report.targetFactionId] !== 'war') return
    if (report.targetType === 'hero' && state.turn - report.lastSeenTurn > 10) return
    const stillExists = report.targetType === 'hero'
      ? state.heroes.some(candidate => candidate.id === report.targetId && candidate.hp > 0)
      : state.castles.some(candidate => candidate.id === report.targetId && candidate.factionId === report.targetFactionId)
    if (!stillExists) return
    const distance = calculateDistance(hero.position, report.position)
    targets.push({
      type: report.targetType,
      id: report.targetId,
      position: { ...report.position },
      priority: (report.targetType === 'hero' ? 100 : 80) - distance
    })
  })

  state.mapEntities.forEach(entity => {
    if (!knownTiles.has(`${entity.position.x}-${entity.position.y}`)) return
    const distance = calculateDistance(hero.position, entity.position)
    if (entity.type === 'resource') {
      targets.push({ type: 'resource', id: entity.id, position: entity.position, priority: 50 - distance })
    } else if (entity.type === 'monster') {
      const clearanceBonus = state.castles.some(castle =>
        castle.factionId === faction.id && calculateDistance(castle.position, entity.position) <= 10
      ) ? 15 : 0
      targets.push({ type: 'monster', id: entity.id, position: entity.position, priority: 65 + clearanceBonus - distance })
    } else if (entity.type === 'neutral_tribe' && entity.data.ownerFactionId !== faction.id) {
      const priority = (entity.data.ownerFactionId !== null ? 75 : 70) - distance
      targets.push({ type: 'tribe', id: entity.id, position: entity.position, priority })
    }
  })

  return targets.sort((a, b) => b.priority - a.priority)
}

function executeDecision(hero: Hero, decision: AIDecision, faction: Faction): void {
  switch (decision) {
    case 'retreat': executeRetreat(hero, faction); break
    case 'attack': executeAttack(hero, faction); break
    case 'explore': executeExplore(hero, faction); break
    case 'defend': executeDefend(hero, faction); break
  }
}

function executeRetreat(hero: Hero, faction: Faction): void {
  const state = useGameStore.getState()
  const homeCastle = state.castles.find(castle => castle.factionId === faction.id)
  if (!homeCastle) return
  if (recoverHeroAtFriendlyCastle(hero, faction)) {
    state.addTurnNotification('ai_action', `${faction.name} 的 ${hero.name} 在 ${homeCastle.name} 完成整补`)
    return
  }
  const before = { ...hero.position }
  smartMove(hero, homeCastle.position)
  const moved = useGameStore.getState().heroes.find(candidate => candidate.id === hero.id)
  if (moved && calculateDistance(before, moved.position) > 0) {
    state.addTurnNotification('ai_action', `${faction.name} 的 ${hero.name} 因受伤向 ${homeCastle.name} 撤退`)
  }
}

function executeAttack(hero: Hero, faction: Faction): void {
  const state = useGameStore.getState()
  const bestTarget = selectBestTarget(hero, findTargets(hero, faction), faction)
  if (!bestTarget) return

  const before = { ...hero.position }
  smartMove(hero, bestTarget.position)
  const updatedHero = useGameStore.getState().heroes.find(candidate => candidate.id === hero.id)
  if (updatedHero && calculateDistance(before, updatedHero.position) > 0) {
    state.addTurnNotification(
      'ai_action',
      `${faction.name} 的 ${hero.name} 向${targetTypeText(bestTarget.type)}「${getTargetName(bestTarget)}」推进`
    )
  }
  if (updatedHero && calculateDistance(updatedHero.position, bestTarget.position) <= 1) {
    autoResolveBattle(updatedHero, bestTarget, faction)
  }
}

function autoResolveBattle(hero: Hero, target: AITarget, faction: Faction): void {
  const state = useGameStore.getState()
  const attackerPower = calculateHeroPower(hero)
  let defenderPower = 0
  let defenderName = ''
  let targetEntity: MapEntity | undefined

  if (target.type === 'hero') {
    const enemyHero = state.heroes.find(candidate => candidate.id === target.id)
    if (!enemyHero) return
    defenderPower = calculateHeroPower(enemyHero)
    defenderName = enemyHero.name
  } else if (target.type === 'castle') {
    const castle = state.castles.find(candidate => candidate.id === target.id)
    if (!castle) return
    defenderPower = castle.wallHp + castle.garrison.slots.reduce(
      (sum, slot) => sum + calculateMonsterPower(slot.unitType, slot.count),
      0
    )
    defenderName = castle.name
  } else if (target.type === 'tribe') {
    targetEntity = state.mapEntities.find(entity => entity.id === target.id)
    if (!targetEntity) return
    defenderPower = targetEntity.data.originalArmy.reduce(
      (sum: number, slot: { unitType: string; count: number }) => sum + calculateMonsterPower(slot.unitType, slot.count),
      0
    )
    defenderName = targetEntity.data.name
  } else if (target.type === 'monster') {
    targetEntity = state.mapEntities.find(entity => entity.id === target.id && entity.type === 'monster')
    if (!targetEntity) return
    defenderPower = calculateMapEntityPower(targetEntity)
    defenderName = getTargetName(target)
  } else {
    return
  }

  const ratio = defenderPower > 0 ? attackerPower / defenderPower : 5
  if (ratio >= 1.08) {
    const lossRatio = ratio >= 2 ? 0.1 : ratio >= 1.5 ? 0.2 : ratio >= 1.2 ? 0.35 : 0.5
    const updatedSlots = hero.army.slots
      .map(slot => ({ ...slot, count: Math.max(0, Math.floor(slot.count * (1 - lossRatio))) }))
      .filter(slot => slot.count > 0)
    useGameStore.getState().updateHero(hero.id, { army: { slots: updatedSlots } })
    resolveVictory(target, targetEntity, defenderName, faction)
  } else {
    const updatedSlots = hero.army.slots
      .map(slot => ({ ...slot, count: Math.max(0, Math.floor(slot.count * 0.3)) }))
      .filter(slot => slot.count > 0)
    useGameStore.getState().updateHero(hero.id, {
      army: { slots: updatedSlots },
      hp: Math.max(1, Math.floor(hero.hp * 0.5))
    })
    useGameStore.getState().addTurnNotification('ai_action', `${faction.name} 的 ${hero.name} 攻打 ${defenderName} 失败，损失惨重`)
  }
}

function resolveVictory(target: AITarget, targetEntity: MapEntity | undefined, defenderName: string, faction: Faction): void {
  const state = useGameStore.getState()
  if (target.type === 'hero') {
    const defeatedHero = state.heroes.find(hero => hero.id === target.id)
    if (!defeatedHero) return
    state.addTurnNotification('ai_action', `${faction.name} 击败了英雄 ${defeatedHero.name}！`)
    const remainingHeroes = useGameStore.getState().heroes.filter(hero => hero.id !== target.id)
    const nextHero = remainingHeroes.find(hero => hero.factionId === 'player' && hero.hp > 0)
    const currentSelected = useGameStore.getState().selectedHero
    const factions = synchronizeFactionMembers(state.factions, remainingHeroes, state.castles)
    useGameStore.setState({
      heroes: remainingHeroes,
      factions,
      selectedHero: currentSelected === target.id ? (nextHero ? nextHero.id : null) : currentSelected
    })
  } else if (target.type === 'castle') {
    const castle = state.castles.find(candidate => candidate.id === target.id)
    if (!castle) return
    state.addTurnNotification('ai_action', `${faction.name} 攻占了城堡 ${castle.name}！`)
    state.updateCastle(castle.id, {
      owner: 'enemy',
      factionId: faction.id,
      garrison: { slots: [] },
      wallHp: Math.floor(castle.wallHp / 2)
    })
  } else if (target.type === 'tribe' && targetEntity) {
    state.transferTribeOwnership(targetEntity.id, faction.id)
    state.addTurnNotification('ai_action', `${faction.name} 攻占了中立部落 ${defenderName}，成为其附属地！`)
  } else if (target.type === 'monster' && targetEntity) {
    state.removeMapEntity(targetEntity.id)
    state.addTurnNotification('ai_action', `${faction.name} 清剿了 ${defenderName}，周边道路恢复安全`)
  }
}

function getTargetName(target: AITarget): string {
  const state = useGameStore.getState()
  if (target.type === 'hero') return state.heroes.find(hero => hero.id === target.id)?.name || '敌方英雄'
  if (target.type === 'castle') return state.castles.find(castle => castle.id === target.id)?.name || '敌方城堡'
  if (target.type === 'monster') {
    const entity = state.mapEntities.find(item => item.id === target.id)
    return UNIT_CONFIGS[entity?.data?.unitType]?.name || '怪物营地'
  }
  if (target.type === 'tribe') return state.mapEntities.find(entity => entity.id === target.id)?.data.name || '中立部落'
  return '资源点'
}

function targetTypeText(type: AITarget['type']): string {
  const labels: Record<AITarget['type'], string> = {
    hero: '英雄', castle: '城堡', monster: '怪物', tribe: '中立部落', resource: '资源'
  }
  return labels[type]
}

export function selectBestTarget(hero: Hero, targets: AITarget[], faction: Faction): AITarget | null {
  if (targets.length === 0) return null
  const heroPower = calculateHeroPower(hero)
  const beatableTargets = targets.filter(target => heroPower > estimateTargetPower(target, faction) * 1.2)
  if (beatableTargets.length > 0) {
    return beatableTargets.sort((a, b) => {
      const powerDifference = estimateTargetPower(a, faction) - estimateTargetPower(b, faction)
      return powerDifference || calculateDistance(hero.position, a.position) - calculateDistance(hero.position, b.position)
    })[0]
  }
  return null
}

function estimateTargetPower(target: AITarget, faction: Faction): number {
  const state = useGameStore.getState()
  if (target.type === 'hero' || target.type === 'castle') {
    const report = ensureFactionAIState(state.factions.find(candidate => candidate.id === faction.id) || faction)
      .intelReports.find(item => item.targetType === target.type && item.targetId === target.id)
    return report ? (report.powerMin + report.powerMax) / 2 : Infinity
  }
  if (target.type === 'monster') {
    const monster = state.mapEntities.find(entity => entity.id === target.id)
    return monster ? calculateMapEntityPower(monster) : Infinity
  }
  if (target.type === 'tribe') {
    const tribe = state.mapEntities.find(entity => entity.id === target.id)
    return tribe
      ? tribe.data.originalArmy.reduce(
          (sum: number, slot: { unitType: string; count: number }) => sum + calculateMonsterPower(slot.unitType, slot.count),
          0
        )
      : 50
  }
  return 0
}

function executeExplore(hero: Hero, faction: Faction): void {
  const state = useGameStore.getState()
  const resourceTarget = findTargets(hero, faction).find(target => target.type === 'resource')
  if (resourceTarget) {
    const before = { ...hero.position }
    smartMove(hero, resourceTarget.position)
    const moved = useGameStore.getState().heroes.find(candidate => candidate.id === hero.id)
    if (moved && calculateDistance(before, moved.position) > 0) {
      state.addTurnNotification('ai_action', `${faction.name} 的 ${hero.name} 正在收集已侦察资源`)
    }
    return
  }
  const nearestTribe = state.mapEntities
    .filter(entity => entity.type === 'neutral_tribe' && entity.data.ownerFactionId !== faction.id)
    .filter(entity => ensureFactionAIState(faction).knownTiles.includes(`${entity.position.x}-${entity.position.y}`))
    .sort((a, b) => calculateDistance(hero.position, a.position) - calculateDistance(hero.position, b.position))[0]

  if (nearestTribe) {
    smartMove(hero, nearestTribe.position)
  } else {
    const directions = [
      { x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 },
      { x: 1, y: 1 }, { x: -1, y: -1 }, { x: 1, y: -1 }, { x: -1, y: 1 }
    ]
    const direction = directions[Math.floor(Math.random() * directions.length)]
    state.moveHero(hero.id, clampPosition(hero.position.x + direction.x, hero.position.y + direction.y))
  }
  state.addTurnNotification('ai_action', `${faction.name} 的 ${hero.name} 正在探索地图`)
}

function executeDefend(hero: Hero, faction: Faction): void {
  const state = useGameStore.getState()
  const assignment = getDefenseAssignment(hero, faction)
  if (!assignment) return
  if (calculateDistance(hero.position, assignment.castle.position) > 2) {
    smartMove(hero, assignment.castle.position)
  }
  state.addTurnNotification(
    'ai_action',
    `${faction.name} 的 ${hero.name} 正在增援 ${assignment.castle.name}（威胁值 ${Math.round(assignment.score)}）`
  )
}
