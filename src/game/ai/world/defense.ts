import { Castle, Faction, Hero } from '../../../types/game'
import { calculateHeroPower, calculateMonsterPower, useGameStore } from '../../../stores/gameStore'
import { calculateDistance } from './navigation'
import { ensureFactionAIState, spendResources } from './factionAIState'
import { WALL_HP_SCALE } from '../../../stores/game/castleMaintenanceRules'

export interface CastleThreat {
  castle: Castle
  score: number
  nearestEnemyDistance: number
  enemyPower: number
  defensePower: number
  requiredDefensePower: number
}

const DEFENSE_ALERT_RADIUS = 16

function castleDefensePower(castle: Castle): number {
  return castle.wallHp + castle.garrison.slots.reduce(
    (sum, slot) => sum + calculateMonsterPower(slot.unitType, slot.count),
    0
  )
}

export function assessCastleThreats(faction: Faction): CastleThreat[] {
  const state = useGameStore.getState()
  const warEnemies = state.heroes.filter(hero =>
    hero.hp > 0 && hero.factionId !== faction.id && faction.diplomacyStatus[hero.factionId] === 'war'
  )

  return state.castles
    .filter(castle => castle.factionId === faction.id)
    .map(castle => {
      const nearby = warEnemies
        .map(hero => ({ hero, distance: calculateDistance(hero.position, castle.position) }))
        .filter(entry => entry.distance <= DEFENSE_ALERT_RADIUS)
      const nearestEnemyDistance = nearby.length ? Math.min(...nearby.map(entry => entry.distance)) : Infinity
      const enemyPower = nearby.reduce((sum, entry) => sum + calculateHeroPower(entry.hero), 0)
      const defensePower = castleDefensePower(castle)
      const proximity = Number.isFinite(nearestEnemyDistance) ? DEFENSE_ALERT_RADIUS - nearestEnemyDistance + 1 : 0
      const score = nearby.length ? proximity * 20 + (enemyPower / Math.max(1, defensePower)) * 100 : 0
      const requiredDefensePower = nearby.length
        ? Math.max(450, Math.ceil(enemyPower * (nearestEnemyDistance <= 5 ? 1.1 : 0.8)))
        : Math.max(300, Math.ceil(defensePower * 0.45))
      return { castle, score, nearestEnemyDistance, enemyPower, defensePower, requiredDefensePower }
    })
    .filter(threat => threat.score > 0)
    .sort((a, b) => b.score - a.score)
}

/** 每回合把威胁评估写入 AI 防守下限，供增援和远征许可共同使用。 */
export function updateDefensePlan(faction: Faction): Record<string, number> {
  const state = useGameStore.getState()
  const threats = assessCastleThreats(faction)
  const threatByCastle = new Map(threats.map(threat => [threat.castle.id, threat]))
  const defenseReserve = Object.fromEntries(
    state.castles
      .filter(castle => castle.factionId === faction.id)
      .map(castle => {
        const threat = threatByCastle.get(castle.id)
        return [castle.id, threat?.requiredDefensePower || Math.max(300, Math.ceil(castleDefensePower(castle) * 0.45))]
      })
  )
  useGameStore.setState(current => ({
    factions: current.factions.map(candidate => candidate.id === faction.id
      ? { ...candidate, ai: { ...ensureFactionAIState(candidate), defenseReserve } }
      : candidate)
  }))
  return defenseReserve
}

/** 受威胁城堡优先用势力资金修墙；耐久和修复量同步扩大 10 倍。 */
export function maintainCastleDefense(faction: Faction): void {
  const state = useGameStore.getState()
  const target = assessCastleThreats(faction)
    .map(threat => threat.castle)
    .find(castle => castle.wallHp < castle.maxWallHp)
  if (!target) return
  const currentFaction = state.factions.find(candidate => candidate.id === faction.id) || faction
  const ai = ensureFactionAIState(currentFaction)
  const missing = Math.max(0, target.maxWallHp - target.wallHp)
  const affordableHp = Math.floor(Math.max(0, ai.resources.gold - 200))
  const amount = Math.min(25 * WALL_HP_SCALE, missing, affordableHp)
  if (amount <= 0) return
  const paid = spendResources(ai.resources, { gold: amount })
  if (!paid) return
  useGameStore.setState(current => ({
    castles: current.castles.map(castle => castle.id === target.id ? { ...castle, wallHp: castle.wallHp + amount } : castle),
    factions: current.factions.map(candidate => candidate.id === faction.id
      ? { ...candidate, ai: { ...ensureFactionAIState(candidate), resources: paid } }
      : candidate)
  }))
  useGameStore.getState().addTurnNotification('ai_action', `${faction.name} 支付 ${amount} 金币修复 ${target.name} 城墙 ${amount} 点`)
}

/** 每座受威胁城堡只分配最近的一名健康英雄，避免全军同时回防。 */
export function getDefenseAssignment(hero: Hero, faction: Faction): CastleThreat | null {
  const threat = assessCastleThreats(faction)[0]
  if (!threat) return null
  const availableHeroes = useGameStore.getState().heroes
    .filter(candidate =>
      candidate.factionId === faction.id &&
      candidate.hp >= candidate.maxHp * 0.3 &&
      candidate.army.slots.some(slot => slot.count > 0)
    )
    .sort((a, b) =>
      calculateDistance(a.position, threat.castle.position) - calculateDistance(b.position, threat.castle.position) ||
      a.id.localeCompare(b.id)
    )
  return availableHeroes[0]?.id === hero.id ? threat : null
}
