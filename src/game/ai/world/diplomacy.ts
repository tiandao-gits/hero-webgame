import { useGameStore } from '../../../stores/gameStore'
import { smartMove } from './navigation'

export function executeAIDiplomacy(factionId: string): void {
  const state = useGameStore.getState()
  const faction = state.factions.find(candidate => candidate.id === factionId)
  const playerFaction = state.factions.find(candidate => candidate.id === 'player')
  if (!faction || !playerFaction) return

  const relation = faction.relation
  if (relation > 60 && faction.diplomacyStatus.player === 'peace') {
    state.formAlliance(factionId, 'player')
    state.addTurnNotification('diplomacy', `${faction.name} 与你方缔结了同盟！`)
  }

  const candidates = state.factions
    .filter(other =>
      other.id !== factionId &&
      faction.diplomacyStatus[other.id] === 'peace' &&
      !(faction.peaceTurns[other.id] > 0)
    )
    .map(other => {
      const weakness = faction.power / Math.max(1, other.power)
      const playerBias = other.id === 'player' ? 0.45 : 0
      const hostility = other.id === 'player' ? Math.max(0, -relation / 100) : 0.15
      return { other, score: weakness + playerBias + hostility }
    })
    .sort((a, b) => b.score - a.score)

  const bestTarget = candidates[0]
  // 新王国前 7 回合为明确准备期；四势力下仍把首战中位控制在约 12~15 回合。
  if (bestTarget && state.turn >= 8 && !state.narrativeScene) {
    const aggressionChance = Math.min(0.2, 0.02 + (state.turn - 8) * 0.004)
    if ((relation < -30 && bestTarget.other.id === 'player') || Math.random() < aggressionChance) {
      state.declareWar(factionId, bestTarget.other.id)
      state.addTurnNotification('diplomacy', `${faction.name} 向 ${bestTarget.other.name} 正式宣战！`)
    }
  }

  state.allianceRequests
    .filter((request: any) => request.toFactionId === factionId && request.accepted === null)
    .forEach((request: any) => {
      const shouldAccept = relation > 30 && Math.random() > 0.3
      if (!shouldAccept) {
        state.respondAllianceWar(request.id, false)
        return
      }

      state.respondAllianceWar(request.id, true)
      const hero = state.heroes.find(candidate => candidate.factionId === factionId && candidate.hp > 0)
      const target = request.targetType === 'hero'
        ? state.heroes.find(candidate => candidate.id === request.targetId)
        : state.castles.find(candidate => candidate.id === request.targetId)
      if (hero && target) smartMove(hero, target.position)
    })
}
