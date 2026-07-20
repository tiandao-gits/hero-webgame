import type { ArmySlot, Building, BuildingType, Faction, Hero, Resources } from '../../../types/game'
import { BUILDING_CONFIGS } from '../../config/buildings'
import { UNIT_CONFIGS } from '../../config/units'
import { useGameStore } from '../../../stores/gameStore'
import { addResources, ensureFactionAIState, spendResources } from './factionAIState'

const GOLD_RESERVE = 800
const HERO_RECRUIT_COST: Partial<Resources> = { gold: 2500, food: 100 }
const HERO_RECRUIT_COOLDOWN = 8

export interface FactionEconomyReport {
  income: Resources
  maintenance: Pick<Resources, 'gold' | 'food'>
  resources: Resources
  saving: boolean
}

function emptyResources(): Resources {
  return { gold: 0, wood: 0, ore: 0, gems: 0, sulfur: 0, mercury: 0, food: 0 }
}

function troopCount(slots: ArmySlot[]): number {
  return slots.reduce((sum, slot) => sum + Math.max(0, slot.count), 0)
}

/** 按真实城堡、建筑与附属地计算收入，并支付英雄与军队维护费。 */
export function settleFactionEconomy(faction: Faction): FactionEconomyReport {
  const state = useGameStore.getState()
  const ai = ensureFactionAIState(faction)
  const castles = state.castles.filter(castle => castle.factionId === faction.id)
  const heroes = state.heroes.filter(hero => hero.factionId === faction.id && hero.hp > 0)
  const income = emptyResources()

  castles.forEach(castle => {
    income.gold += 150
    castle.buildings.forEach(building => {
      const production = BUILDING_CONFIGS[building.type]?.production?.(building.level)
      if (!production) return
      Object.entries(production).forEach(([key, value]) => {
        income[key as keyof Resources] += value || 0
      })
    })
  })

  state.mapEntities.forEach(entity => {
    if (entity.type !== 'neutral_tribe' || entity.data.ownerFactionId !== faction.id) return
    const multiplier = entity.data.level * (entity.data.tributeLevel || 1)
    income.gold += 100 * multiplier
    income.food += 8 * multiplier
  })

  const allTroops = heroes.reduce((sum, hero) => sum + troopCount(hero.army.slots), 0) +
    castles.reduce((sum, castle) => sum + troopCount(castle.garrison.slots), 0)
  const maintenance = {
    gold: heroes.length * 30,
    food: allTroops
  }

  const withIncome = addResources(ai.resources, income)
  const resources = {
    ...withIncome,
    gold: Math.max(0, withIncome.gold - maintenance.gold),
    food: Math.max(0, withIncome.food - maintenance.food)
  }
  const saving = withIncome.gold < maintenance.gold || withIncome.food < maintenance.food || resources.gold < GOLD_RESERVE
  const netGold = income.gold - maintenance.gold
  const nextAI = {
    ...ai,
    resources,
    economyMode: saving ? 'saving' as const : 'normal' as const,
    incomeForecast: [...ai.incomeForecast, netGold].slice(-10)
  }

  useGameStore.setState(current => ({
    factions: current.factions.map(candidate => candidate.id === faction.id ? { ...candidate, ai: nextAI } : candidate)
  }))
  return { income, maintenance, resources, saving }
}

/** 推进 AI 城堡自己的建造队列；玩家建造仍由 gameStore 处理。 */
export function progressAIConstruction(faction: Faction): void {
  const state = useGameStore.getState()
  const messages: string[] = []
  const castles = state.castles.map(castle => {
    if (castle.factionId !== faction.id || !castle.construction) return castle
    const remainingTurns = castle.construction.remainingTurns - 1
    if (remainingTurns > 0) {
      return { ...castle, construction: { ...castle.construction, remainingTurns } }
    }
    const order = castle.construction
    const existing = castle.buildings.find(building => building.type === order.type)
    const buildings: Building[] = existing
      ? castle.buildings.map(building => building.type === order.type ? { ...building, level: order.targetLevel } : building)
      : [...castle.buildings, { id: `ai_building_${castle.id}_${order.type}_${state.turn}`, type: order.type, level: order.targetLevel }]
    messages.push(`${faction.name} 的 ${castle.name} 完成 ${BUILDING_CONFIGS[order.type].name} Lv.${order.targetLevel}`)
    return { ...castle, buildings, construction: null }
  })
  useGameStore.setState({ castles })
  messages.forEach(message => useGameStore.getState().addTurnNotification('construction', message))
}

function nextBuildOrder(faction: Faction, castleId: string): { buildingType: BuildingType; targetLevel: number } | null {
  const castle = useGameStore.getState().castles.find(candidate => candidate.id === castleId)
  if (!castle || castle.construction) return null
  const missingPriority: BuildingType[] = faction.ai?.strategy === 'aggressive'
    ? ['market', 'sawmill', 'mine', 'tavern', 'barracks', 'workshop']
    : ['market', 'sawmill', 'mine', 'tavern', 'farm', 'barracks', 'wall']
  const missing = missingPriority.find(type => !castle.buildings.some(building => building.type === type))
  if (missing) return { buildingType: missing, targetLevel: 1 }

  const upgradePriority: BuildingType[] = faction.ai?.strategy === 'aggressive'
    ? ['barracks', 'market', 'farm', 'workshop', 'sawmill', 'mine']
    : ['market', 'farm', 'barracks', 'sawmill', 'mine', 'wall']
  for (const type of upgradePriority) {
    const building = castle.buildings.find(candidate => candidate.type === type)
    const config = BUILDING_CONFIGS[type]
    if (building && building.level < config.maxLevel) {
      return { buildingType: type, targetLevel: building.level + 1 }
    }
  }
  return null
}

/** 支持建造缺失建筑，并在开工时一次性扣除真实资源。 */
export function developEconomy(faction: Faction): void {
  const state = useGameStore.getState()
  const currentFaction = state.factions.find(candidate => candidate.id === faction.id) || faction
  const ai = ensureFactionAIState(currentFaction)
  const orders = state.castles
    .filter(castle => castle.factionId === faction.id)
    .map(castle => {
      const order = nextBuildOrder({ ...currentFaction, ai }, castle.id)
      return order ? { castleId: castle.id, ...order } : null
    })
    .filter((order): order is NonNullable<typeof order> => Boolean(order))
  const nextAI = { ...ai, buildQueue: orders }
  if (ai.economyMode === 'saving' || orders.length === 0) {
    useGameStore.setState(current => ({ factions: current.factions.map(item => item.id === faction.id ? { ...item, ai: nextAI } : item) }))
    return
  }

  const order = orders[0]
  const cost = BUILDING_CONFIGS[order.buildingType].cost(order.targetLevel)
  const paid = spendResources(ai.resources, cost)
  if (!paid || paid.gold < GOLD_RESERVE) {
    useGameStore.setState(current => ({
      factions: current.factions.map(item => item.id === faction.id
        ? { ...item, ai: { ...nextAI, economyMode: 'saving' } }
        : item)
    }))
    return
  }

  useGameStore.setState(current => ({
    castles: current.castles.map(castle => castle.id === order.castleId ? {
      ...castle,
      construction: {
        type: order.buildingType,
        targetLevel: order.targetLevel,
        remainingTurns: BUILDING_CONFIGS[order.buildingType].buildTurns(order.targetLevel)
      }
    } : castle),
    factions: current.factions.map(item => item.id === faction.id ? {
      ...item,
      ai: { ...nextAI, resources: paid, buildQueue: orders.slice(1) }
    } : item)
  }))
  useGameStore.getState().addTurnNotification(
    'construction',
    `${faction.name} 在 ${state.castles.find(castle => castle.id === order.castleId)?.name || '城堡'} 开始建设 ${BUILDING_CONFIGS[order.buildingType].name} Lv.${order.targetLevel}`
  )
}

function preferredUnitTypes(factionId: string, barracksLevel: number): string[] {
  if (factionId === 'enemy_1') return barracksLevel >= 3 ? ['Witch', 'Orc', 'Goblin'] : barracksLevel >= 2 ? ['Orc', 'Goblin'] : ['Goblin']
  if (factionId === 'enemy_2') return barracksLevel >= 3 ? ['Ghost', 'Zombie', 'Skeleton'] : barracksLevel >= 2 ? ['Zombie', 'Skeleton'] : ['Skeleton']
  if (factionId === 'enemy_3') return barracksLevel >= 5 ? ['RiftMage', 'AbyssWarrior', 'Infernal'] : barracksLevel >= 2 ? ['Infernal', 'Goblin'] : ['Goblin']
  return barracksLevel >= 3 ? ['Swordsman', 'archer', 'pikeman'] : ['archer', 'pikeman']
}

function multiplyUnitCost(unitType: string, count: number): Partial<Resources> {
  const config = UNIT_CONFIGS[unitType]
  return {
    gold: config.cost.gold * count,
    food: count * 2,
    ...Object.fromEntries(Object.entries(config.cost.resources || {}).map(([key, value]) => [key, (value || 0) * count]))
  }
}

/** 每座城堡每回合至多执行一个招募订单，所有单位均按配置扣费。 */
export function recruitUnitsForFaction(faction: Faction): void {
  let currentFaction = useGameStore.getState().factions.find(candidate => candidate.id === faction.id) || faction
  let ai = ensureFactionAIState(currentFaction)
  if (ai.economyMode === 'saving') return

  const castles = useGameStore.getState().castles.filter(castle => castle.factionId === faction.id)
  for (const castle of castles) {
    const barracks = castle.buildings.find(building => building.type === 'barracks')
    if (!barracks) continue
    const choices = preferredUnitTypes(faction.id, barracks.level)
    let executed = false
    for (const unitType of choices) {
      const desiredCount = Math.max(2, 3 + barracks.level)
      for (let count = desiredCount; count >= 1; count--) {
        const cost = multiplyUnitCost(unitType, count)
        const paid = spendResources(ai.resources, cost)
        if (!paid || paid.gold < GOLD_RESERVE || paid.food < count * 2) continue
        const existing = castle.garrison.slots.find(slot => slot.unitType === unitType)
        const slots = existing
          ? castle.garrison.slots.map(slot => slot.unitType === unitType ? { ...slot, count: slot.count + count } : slot)
          : [...castle.garrison.slots, { unitType, count, followingHero: false }]
        ai = { ...ai, resources: paid, recruitQueue: [] }
        useGameStore.setState(current => ({
          castles: current.castles.map(candidate => candidate.id === castle.id ? { ...candidate, garrison: { slots } } : candidate),
          factions: current.factions.map(candidate => candidate.id === faction.id ? { ...candidate, ai } : candidate)
        }))
        useGameStore.getState().addTurnNotification('ai_action', `${faction.name} 在 ${castle.name} 招募 ${UNIT_CONFIGS[unitType].name} ×${count}`)
        executed = true
        break
      }
      if (executed) break
    }
    currentFaction = useGameStore.getState().factions.find(candidate => candidate.id === faction.id) || currentFaction
    ai = ensureFactionAIState(currentFaction)
  }
}

/** 英雄只能在有酒馆的城堡、支付金币与食物且冷却结束后招募。 */
export function recruitHeroForFaction(faction: Faction): void {
  const state = useGameStore.getState()
  const currentFaction = state.factions.find(candidate => candidate.id === faction.id) || faction
  const ai = ensureFactionAIState(currentFaction)
  const livingHeroes = state.heroes.filter(hero => hero.factionId === faction.id && hero.hp > 0)
  const castle = state.castles.find(candidate =>
    candidate.factionId === faction.id && candidate.buildings.some(building => building.type === 'tavern')
  )
  if (!castle || livingHeroes.length >= Math.max(1, currentFaction.castles.length)) return
  if (state.turn - ai.lastHeroRecruitTurn < HERO_RECRUIT_COOLDOWN) return
  const paid = spendResources(ai.resources, HERO_RECRUIT_COST)
  if (!paid || paid.gold < GOLD_RESERVE) return

  const level = Math.max(1, Math.floor(state.turn / 12) + 1)
  const hero: Hero = {
    id: `ai_hero_${faction.id}_${state.turn}`,
    name: `${faction.name}新任将领`,
    factionId: faction.id,
    level,
    exp: 0,
    hp: 100 + level * 15,
    maxHp: 100 + level * 15,
    mana: 12 + level * 2,
    maxMana: 12 + level * 2,
    attributes: { attack: 2 + level, defense: 2 + Math.floor(level / 2), mana: 12 + level * 2, knowledge: 5 + level },
    skills: [],
    skillPoints: 0,
    equipment: { weapon: null, armor: null, accessory: null },
    potions: [],
    buffs: [],
    actionPoints: 6,
    maxActionPoints: 6,
    position: { x: castle.position.x + 1, y: castle.position.y },
    army: { slots: [] },
    inventory: []
  }
  useGameStore.setState(current => ({
    factions: current.factions.map(candidate => candidate.id === faction.id ? {
      ...candidate,
      ai: { ...ai, resources: paid, lastHeroRecruitTurn: state.turn }
    } : candidate)
  }))
  useGameStore.getState().addHero(hero)
  useGameStore.getState().addTurnNotification('ai_action', `${faction.name} 在 ${castle.name} 花费军费招募了 ${hero.name}`)
}

export function gainHeroExperience(faction: Faction): void {
  const state = useGameStore.getState()
  state.heroes.filter(hero => hero.factionId === faction.id && hero.hp > 0).forEach(hero => {
    const newExp = hero.exp + 45
    let newLevel = hero.level
    while (newExp >= newLevel * 1000) newLevel++
    if (newLevel > hero.level) {
      state.updateHero(hero.id, {
        exp: newExp,
        level: newLevel,
        maxHp: hero.maxHp + (newLevel - hero.level) * 20,
        hp: hero.hp + (newLevel - hero.level) * 20,
        attributes: { ...hero.attributes, attack: hero.attributes.attack + 1, defense: hero.attributes.defense + 1 }
      })
    } else state.updateHero(hero.id, { exp: newExp })
  })
}
