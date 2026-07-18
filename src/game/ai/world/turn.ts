import { useGameStore } from '../../../stores/gameStore'
import {
  developEconomy,
  gainHeroExperience,
  progressAIConstruction,
  recruitHeroForFaction,
  recruitUnitsForFaction,
  settleFactionEconomy
} from './economy'
import { executeHeroDecision } from './strategy'
import { synchronizeFactionMembers } from './factionState'
import { maintainCastleDefense, updateDefensePlan } from './defense'
import { activeOperationHeroIds, processWarOperations } from './operations'
import { updateFactionIntelligence } from './intelligence'

export function executeFactionTurn(factionId: string): void {
  const state = useGameStore.getState()
  const faction = state.factions.find(candidate => candidate.id === factionId)
  if (!faction) return

  updateFactionIntelligence(faction)

  progressAIConstruction(faction)
  settleFactionEconomy(faction)
  let currentFaction = useGameStore.getState().factions.find(candidate => candidate.id === factionId) || faction
  updateDefensePlan(currentFaction)
  currentFaction = useGameStore.getState().factions.find(candidate => candidate.id === factionId) || currentFaction
  maintainCastleDefense(currentFaction)
  developEconomy(currentFaction)
  currentFaction = useGameStore.getState().factions.find(candidate => candidate.id === factionId) || currentFaction
  recruitUnitsForFaction(currentFaction)
  recruitHeroForFaction(currentFaction)
  currentFaction = useGameStore.getState().factions.find(candidate => candidate.id === factionId) || currentFaction
  processWarOperations(currentFaction)
  gainHeroExperience(currentFaction)

  currentFaction = useGameStore.getState().factions.find(candidate => candidate.id === factionId) || currentFaction
  const operationHeroIds = activeOperationHeroIds(currentFaction)
  useGameStore.getState().heroes
    .filter(hero => hero.factionId === factionId && hero.hp > 0)
    .filter(hero => !operationHeroIds.has(hero.id))
    .forEach(hero => executeHeroDecision(hero, currentFaction))

  const current = useGameStore.getState()
  useGameStore.setState({
    factions: synchronizeFactionMembers(current.factions, current.heroes, current.castles)
  })
}
