import { ArmySlot, Faction, Hero } from '../../../types/game'
import { useGameStore } from '../../../stores/gameStore'
import { calculateMonsterPower } from '../../../stores/gameStore'
import { calculateDistance } from './navigation'
import { ensureFactionAIState, spendResources } from './factionAIState'

export interface ArmyTransferResult {
  garrisonSlots: ArmySlot[]
  heroSlots: ArmySlot[]
  transferred: Record<string, number>
}

/** 按所需战力和城堡守军下限集结远征军；兵力只在两个数组间移动。 */
export function planExpeditionTransfer(
  garrisonSlots: ArmySlot[],
  heroSlots: ArmySlot[],
  requiredArmyPower: number,
  reserveArmyPower: number
): ArmyTransferResult {
  const transferred: Record<string, number> = {}
  const nextGarrison = garrisonSlots.map(slot => ({ ...slot }))
  const nextHero = heroSlots.map(slot => ({ ...slot }))
  let heroArmyPower = nextHero.reduce(
    (sum, slot) => sum + calculateMonsterPower(slot.unitType, slot.count),
    0
  )
  let garrisonPower = nextGarrison.reduce(
    (sum, slot) => sum + calculateMonsterPower(slot.unitType, slot.count),
    0
  )

  for (const source of nextGarrison) {
    if (heroArmyPower >= requiredArmyPower || garrisonPower <= reserveArmyPower) break
    const unitPower = Math.max(1, calculateMonsterPower(source.unitType, 1))
    const needed = Math.ceil((requiredArmyPower - heroArmyPower) / unitPower)
    const allowedByReserve = Math.floor((garrisonPower - reserveArmyPower) / unitPower)
    const allowedBySlot = Math.max(0, Math.floor(source.count * 0.7))
    const count = Math.min(source.count, needed, allowedByReserve, allowedBySlot)
    if (count <= 0) continue
    source.count -= count
    heroArmyPower += count * unitPower
    garrisonPower -= count * unitPower
    transferred[source.unitType] = count
    const target = nextHero.find(slot => slot.unitType === source.unitType)
    if (target) target.count += count
    else nextHero.push({ unitType: source.unitType, count, followingHero: true })
  }

  return {
    garrisonSlots: nextGarrison.filter(slot => slot.count > 0),
    heroSlots: nextHero.filter(slot => slot.count > 0),
    transferred
  }
}

/** 一次性生成并应用兵力变化，避免多次更新覆盖前一次扣减。 */
export function planGarrisonTransfer(
  garrisonSlots: ArmySlot[],
  heroSlots: ArmySlot[],
  maxPerSlot: number
): ArmyTransferResult {
  const transferred: Record<string, number> = {}
  const nextGarrison = garrisonSlots
    .map(slot => {
      const count = slot.count >= 5 ? Math.min(slot.count, maxPerSlot) : 0
      if (count > 0) transferred[slot.unitType] = (transferred[slot.unitType] || 0) + count
      return { ...slot, count: slot.count - count }
    })
    .filter(slot => slot.count > 0)

  const nextHero = heroSlots.map(slot => ({ ...slot }))
  Object.entries(transferred).forEach(([unitType, count]) => {
    const existing = nextHero.find(slot => slot.unitType === unitType)
    if (existing) existing.count += count
    else nextHero.push({ unitType, count, followingHero: true })
  })

  return { garrisonSlots: nextGarrison, heroSlots: nextHero, transferred }
}

/** 友方英雄在己方城堡相邻格整补；返回本回合是否进行了恢复。 */
export function recoverHeroAtFriendlyCastle(hero: Hero, faction: Faction): boolean {
  const state = useGameStore.getState()
  const castle = state.castles.find(candidate =>
    candidate.factionId === faction.id && calculateDistance(candidate.position, hero.position) <= 1
  )
  if (!castle || (hero.hp >= hero.maxHp && hero.mana >= hero.maxMana)) return false

  const currentFaction = state.factions.find(candidate => candidate.id === faction.id) || faction
  const ai = ensureFactionAIState(currentFaction)
  const desiredHpGain = Math.max(0, Math.min(hero.maxHp - hero.hp, Math.ceil(hero.maxHp * 0.25)))
  const desiredManaGain = Math.max(0, Math.min(hero.maxMana - hero.mana, Math.ceil(hero.maxMana * 0.2)))
  const affordableGold = Math.max(0, ai.resources.gold - 200)
  const hpGain = Math.min(desiredHpGain, Math.floor(affordableGold / 2))
  const manaGain = Math.min(desiredManaGain, Math.max(0, affordableGold - hpGain * 2))
  if (hpGain <= 0 && manaGain <= 0) return false
  const paid = spendResources(ai.resources, { gold: hpGain * 2 + manaGain })
  if (!paid) return false
  const hp = Math.min(hero.maxHp, hero.hp + hpGain)
  const mana = Math.min(hero.maxMana, hero.mana + manaGain)
  useGameStore.setState(current => ({
    heroes: current.heroes.map(candidate => candidate.id === hero.id ? { ...candidate, hp, mana } : candidate),
    factions: current.factions.map(candidate => candidate.id === faction.id
      ? { ...candidate, ai: { ...ensureFactionAIState(candidate), resources: paid } }
      : candidate)
  }))
  state.addTurnNotification(
    'ai_action',
    `${faction.name} 的 ${hero.name} 在 ${castle.name} 花费 ${hpGain * 2 + manaGain} 金币整补，生命 ${hero.hp}→${hp}，法力 ${hero.mana}→${mana}`
  )
  return true
}
