import type { Castle, DiplomacyStatus, Faction, Hero } from '../../types/game'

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
