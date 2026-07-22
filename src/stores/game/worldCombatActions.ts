import type { StoreApi } from 'zustand'
import { canAttackWorldHero } from '../../game/utils/diplomacyRules'
import type { GameStore } from '../gameStore'
import { ui } from '../uiStore'
import { spendWorldAttackActionPoint } from './worldActionRules'

type GameStoreGet = StoreApi<GameStore>['getState']
type GameStoreSet = StoreApi<GameStore>['setState']
type WorldCombatActionKeys = 'engageWorldHero'

export function createWorldCombatActions(
  set: GameStoreSet,
  get: GameStoreGet
): Pick<GameStore, WorldCombatActionKeys> {
  return {
    engageWorldHero: (attackerHeroId, defenderHeroId) => {
      const state = get()
      const attacker = state.heroes.find(hero => hero.id === attackerHeroId)
      const defender = state.heroes.find(hero => hero.id === defenderHeroId)
      if (!attacker || !defender || state.selectedHero !== attackerHeroId) return false
      if (!canAttackWorldHero(state.factions, attacker, defender)) {
        ui.toast.warning('当前未与该势力宣战，无法攻击其英雄')
        return false
      }
      const heroes = spendWorldAttackActionPoint(state.heroes, attackerHeroId)
      if (!heroes) {
        ui.toast.warning('行动力不足，无法发起攻击')
        return false
      }
      set({
        heroes,
        currentBattleEnemyHeroId: defender.id,
        currentBattleEntityId: null,
        currentBattleCastleId: null,
        gamePhase: 'battle'
      })
      return true
    }
  }
}
