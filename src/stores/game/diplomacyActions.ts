import type { StoreApi } from 'zustand'
import type { AllianceWarRequest } from '../../types/game'
import { UNIT_CONFIGS } from '../../game/config/units'
import { getHeroArmyCapacity, getHeroArmyCount } from '../../game/utils/gameRules'
import type { GameStore } from '../gameStore'

type DiplomacyActionKeys =
  | 'requestAllianceWar'
  | 'respondAllianceWar'
  | 'declareWar'
  | 'queueNarrativeScene'
  | 'resolveNarrativeChoice'
  | 'makePeace'
  | 'formAlliance'

type SetGameState = StoreApi<GameStore>['setState']
type GetGameState = StoreApi<GameStore>['getState']

export function createDiplomacyActions(
  set: SetGameState,
  get: GetGameState
): Pick<GameStore, DiplomacyActionKeys> {
  return {
    // 请求同盟协战
    requestAllianceWar: (fromFactionId, targetFactionId, targetType, targetId) => {
      const state = get()
      const fromFaction = state.factions.find(f => f.id === fromFactionId)
      const targetFaction = state.factions.find(f => f.id === targetFactionId)
      if (!fromFaction || !targetFaction) return
  
      // 检查是否是同盟关系
      if (fromFaction.diplomacyStatus[targetFactionId] !== 'alliance') return
  
      const request: AllianceWarRequest = {
        id: `req_${Date.now()}`,
        fromFactionId,
        toFactionId: targetFactionId,
        targetFactionId,
        targetType,
        targetId,
        accepted: null,
        turn: state.turn
      }
  
      set({
        allianceRequests: [...state.allianceRequests, request]
      })
    },
  
    // 响应同盟协战请求
    respondAllianceWar: (requestId, accept) => {
      const state = get()
      const request = state.allianceRequests.find(r => r.id === requestId)
      if (!request) return
  
      const updatedRequests = state.allianceRequests.map(r =>
        r.id === requestId ? { ...r, accepted: accept } : r
      )
  
      let updatedFactions = state.factions
  
      if (!accept) {
        // 拒绝协战，降低友好度
        updatedFactions = state.factions.map(f => {
          if (f.id === request.toFactionId) {
            return {
              ...f,
              relation: f.relation - 20,
              diplomacyStatus: {
                ...f.diplomacyStatus,
                [request.fromFactionId]: 'peace'
              }
            }
          }
          return f
        })
      } else {
        // 接受协战，派遣军队攻击目标
        // 这里简化处理：直接对目标造成伤害
        const targetFaction = state.factions.find(f => f.id === request.targetFactionId)
        if (targetFaction) {
          if (request.targetType === 'hero') {
            const targetHero = state.heroes.find(h => h.id === request.targetId)
            if (targetHero) {
              const damage = 30
              const updatedHeroes = state.heroes.map(h =>
                h.id === request.targetId
                  ? { ...h, hp: Math.max(0, h.hp - damage) }
                  : h
              )
              set({ heroes: updatedHeroes })
            }
          } else if (request.targetType === 'castle') {
            const targetCastle = state.castles.find(c => c.id === request.targetId)
            if (targetCastle) {
              const damage = 50
              const updatedCastles = state.castles.map(c =>
                c.id === request.targetId
                  ? { ...c, wallHp: Math.max(0, c.wallHp - damage) }
                  : c
              )
              set({ castles: updatedCastles })
            }
          }
        }
      }
  
      set({
        allianceRequests: updatedRequests,
        factions: updatedFactions
      })
    },
  
    // 宣战
    declareWar: (factionId1, factionId2) => {
      const state = get()
      const faction1 = state.factions.find(f => f.id === factionId1)
      const faction2 = state.factions.find(f => f.id === factionId2)
      if (!faction1 || !faction2) return
  
      // 检查是否在停战期
      if (faction1.peaceTurns[factionId2] && faction1.peaceTurns[factionId2] > 0) return
  
      const updatedFactions = state.factions.map(f => {
        if (f.id === factionId1) {
          return {
            ...f,
            diplomacyStatus: { ...f.diplomacyStatus, [factionId2]: 'war' as const },
            relation: -100
          }
        }
        if (f.id === factionId2) {
          return {
            ...f,
            diplomacyStatus: { ...f.diplomacyStatus, [factionId1]: 'war' as const },
            relation: -100
          }
        }
        return f
      })
  
      const involvesPlayer = factionId1 === 'player' || factionId2 === 'player'
      const aggressor = faction1.name
      const defender = faction2.name
      const aggressorHero = state.heroes.find(hero => hero.factionId === factionId1)
      const defenderCastle = state.castles.find(castle => castle.factionId === factionId2 || castle.owner === factionId2)
      const armyDescription = aggressorHero?.army.slots
        .slice(0, 5)
        .map(slot => `${UNIT_CONFIGS[slot.unitType]?.name || slot.unitType}×${slot.count}`)
        .join('、')
      set({
        factions: updatedFactions,
        narrativeScene: involvesPlayer ? {
          id: `war_declaration_${state.turn}_${factionId1}_${factionId2}`,
          title: '宣战书',
          speaker: `${aggressor}使者`,
          portrait: '⚔️',
          text: `${aggressor} 已正式向 ${defender} 宣战。${aggressorHero ? `${aggressorHero.name} 正率领 ${armyDescription || '主力军团'} 集结。` : ''}${defenderCastle ? `侦察报告显示其首要方向是 ${defenderCastle.name} 附近的薄弱防线。` : ''}从现在起双方地图单位的进攻行动均处于战争状态。`,
          mandatory: true,
          mode: 'dialogue',
          continueLabel: '确认宣战',
          choices: []
        } : state.narrativeScene
      })
    },
  
    queueNarrativeScene: (scene) => set({ narrativeScene: scene }),
  
    resolveNarrativeChoice: (choiceId) => {
      const state = get()
      const hero = state.heroes.find(h => h.factionId === 'player')
      let resources = { ...state.resources }
      let heroes = state.heroes
      let castles = state.castles
      let factions = state.factions
  
      if (choiceId === 'prologue_ready') resources.gold += 500
      if (choiceId === 'prologue_people') resources.food += 100
      if (choiceId === 'event_caravan_guard') {
        resources.gold = Math.max(0, resources.gold - 300)
        resources.wood += 25
        resources.ore += 20
      }
      if (choiceId === 'event_caravan_tax') resources.gold += 650
      if (choiceId === 'event_plague_quarantine') {
        resources.gold = Math.max(0, resources.gold - 400)
        castles = castles.map(c => c.owner === 'player' ? { ...c, population: Math.max(0, c.population - 5) } : c)
      }
      if (choiceId === 'event_plague_ignore') {
        castles = castles.map(c => c.owner === 'player' ? { ...c, population: Math.max(0, c.population - 25) } : c)
        heroes = heroes.map(h => h.factionId === 'player' ? { ...h, hp: Math.max(1, h.hp - 20), army: { slots: h.army.slots.map(s => ({ ...s, count: Math.max(0, Math.floor(s.count * 0.9)) })).filter(s => s.count > 0) } } : h)
      }
      if (choiceId === 'event_envoy_welcome') {
        resources.gold = Math.max(0, resources.gold - 250)
        factions = factions.map(f => f.isPlayer ? f : { ...f, relation: Math.min(100, f.relation + 12) })
      }
      if (choiceId === 'event_envoy_insult') {
        const target = factions.find(f => !f.isPlayer && f.diplomacyStatus.player !== 'war')
        set({ narrativeScene: null, resources, heroes, castles, factions })
        if (target) get().declareWar(target.id, 'player')
        return
      }
      if (choiceId === 'event_volunteers_accept' && hero) {
        const capacity = getHeroArmyCapacity(hero)
        const room = Math.max(0, capacity - getHeroArmyCount(hero))
        const amount = Math.min(18, room)
        if (amount > 0) {
          heroes = heroes.map(h => h.id === hero.id ? { ...h, army: { slots: [...h.army.slots, { unitType: 'pikeman', count: amount, followingHero: true }] } } : h)
        }
      }
      if (choiceId === 'event_volunteers_pay') resources.gold += 350
  
      set({ narrativeScene: null, resources, heroes, castles, factions })
    },
  
    // 求和
    makePeace: (factionId1, factionId2) => {
      const state = get()
      const faction1 = state.factions.find(f => f.id === factionId1)
      const faction2 = state.factions.find(f => f.id === factionId2)
      if (!faction1 || !faction2) return
  
      // 战力差异越大，求和成功率越高
      const powerDiff = faction1.power - faction2.power
      const successRate = Math.min(0.9, Math.max(0.1, powerDiff / 200 + 0.5))
  
      if (Math.random() < successRate) {
        const updatedFactions = state.factions.map(f => {
          if (f.id === factionId1) {
            return {
              ...f,
              diplomacyStatus: { ...f.diplomacyStatus, [factionId2]: 'peace' as const },
              peaceTurns: { ...f.peaceTurns, [factionId2]: 30 },
              relation: Math.min(0, f.relation + 30)
            }
          }
          if (f.id === factionId2) {
            return {
              ...f,
              diplomacyStatus: { ...f.diplomacyStatus, [factionId1]: 'peace' as const },
              peaceTurns: { ...f.peaceTurns, [factionId1]: 30 },
              relation: Math.min(0, f.relation + 30)
            }
          }
          return f
        })
  
        set({ factions: updatedFactions })
        get().checkTasks()
        return true
      }
  
      return false
    },
  
    // 结盟
    formAlliance: (factionId1, factionId2) => {
      const state = get()
      const faction1 = state.factions.find(f => f.id === factionId1)
      const faction2 = state.factions.find(f => f.id === factionId2)
      if (!faction1 || !faction2) return
  
      // 结盟条件：战力达到一定条件且友好值达到
      const powerCondition = faction1.power >= faction2.power * 0.8
      const relationCondition = faction2.relation >= 50
  
      if (!powerCondition || !relationCondition) return
  
      const updatedFactions = state.factions.map(f => {
        if (f.id === factionId1) {
          return {
            ...f,
            diplomacyStatus: { ...f.diplomacyStatus, [factionId2]: 'alliance' as const },
            relation: 100
          }
        }
        if (f.id === factionId2) {
          return {
            ...f,
            diplomacyStatus: { ...f.diplomacyStatus, [factionId1]: 'alliance' as const },
            relation: 100
          }
        }
        return f
      })
  
      set({ factions: updatedFactions })
    },
  }
}

