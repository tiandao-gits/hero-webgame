import type { Castle, DiplomacyStatus, Faction, Hero } from '../../types/game'

export const MAX_PLAYER_ALLIANCES = 2

export function getDiplomacyStatus(
  factions: Faction[],
  observerFactionId: string,
  targetFactionId: string
): DiplomacyStatus {
  if (observerFactionId === targetFactionId) return 'alliance'
  return factions.find(faction => faction.id === observerFactionId)
    ?.diplomacyStatus[targetFactionId] || 'peace'
}

export const getFactionName = (factions: Faction[], factionId: string): string =>
  factions.find(faction => faction.id === factionId)?.name || factionId

export function canAttackWorldHero(factions: Faction[], attacker: Hero, defender: Hero): boolean {
  return attacker.factionId !== defender.factionId
    && getDiplomacyStatus(factions, attacker.factionId, defender.factionId) === 'war'
}

export function canAttackWorldCastle(factions: Faction[], attacker: Hero, castle: Castle): boolean {
  if (castle.owner === 'neutral' || castle.factionId === 'neutral') return true
  const defenderFactionId = castle.factionId || (castle.owner === 'player' ? 'player' : '')
  return defenderFactionId !== ''
    && attacker.factionId !== defenderFactionId
    && getDiplomacyStatus(factions, attacker.factionId, defenderFactionId) === 'war'
}

export function getPlayerAllianceIds(factions: Faction[]): string[] {
  const player = factions.find(faction => faction.id === 'player')
  if (!player) return []
  return factions
    .filter(faction => faction.id !== 'player' && player.diplomacyStatus[faction.id] === 'alliance')
    .map(faction => faction.id)
}

export function canFormAllianceByStatus(
  factions: Faction[],
  factionId1: string,
  factionId2: string
): boolean {
  return getDiplomacyStatus(factions, factionId1, factionId2) === 'peace'
    && getDiplomacyStatus(factions, factionId2, factionId1) === 'peace'
}

export function playerAllianceLimitReached(
  factions: Faction[],
  factionId1: string,
  factionId2: string
): boolean {
  if (factionId1 !== 'player' && factionId2 !== 'player') return false
  const targetId = factionId1 === 'player' ? factionId2 : factionId1
  const current = getPlayerAllianceIds(factions)
  return !current.includes(targetId) && current.length >= MAX_PLAYER_ALLIANCES
}

export interface AllianceLimitResult {
  factions: Faction[]
  dissolvedFactionIds: string[]
}

/** 修复旧存档或同回合并发外交造成的超额玩家同盟。 */
export function enforcePlayerAllianceLimit(factions: Faction[]): AllianceLimitResult {
  const player = factions.find(faction => faction.id === 'player')
  if (!player) return { factions, dissolvedFactionIds: [] }
  const allies = factions
    .filter(faction => faction.id !== 'player' && player.diplomacyStatus[faction.id] === 'alliance')
    .sort((a, b) => b.relation - a.relation || b.power - a.power || a.id.localeCompare(b.id))
  const dissolvedFactionIds = allies.slice(MAX_PLAYER_ALLIANCES).map(faction => faction.id)
  if (dissolvedFactionIds.length === 0) return { factions, dissolvedFactionIds }
  const dissolved = new Set(dissolvedFactionIds)

  return {
    dissolvedFactionIds,
    factions: factions.map(faction => {
      if (faction.id === 'player') {
        const diplomacyStatus = { ...faction.diplomacyStatus }
        dissolvedFactionIds.forEach(id => { diplomacyStatus[id] = 'peace' })
        return { ...faction, diplomacyStatus }
      }
      if (!dissolved.has(faction.id)) return faction
      return {
        ...faction,
        relation: Math.min(40, faction.relation),
        diplomacyStatus: { ...faction.diplomacyStatus, player: 'peace' }
      }
    })
  }
}
