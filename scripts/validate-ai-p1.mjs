import { createServer } from 'vite'

Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: () => null,
    setItem: () => undefined,
    removeItem: () => undefined
  }
})

const server = await createServer({
  appType: 'custom',
  server: { middlewareMode: true },
  logLevel: 'silent'
})

const nonNegative = resources => Object.values(resources).every(value => Number.isFinite(value) && value >= 0)
const troopTotal = (state, factionId) =>
  state.heroes
    .filter(hero => hero.factionId === factionId)
    .flatMap(hero => hero.army.slots)
    .reduce((sum, slot) => sum + slot.count, 0) +
  state.castles
    .filter(castle => castle.factionId === factionId)
    .flatMap(castle => castle.garrison.slots)
    .reduce((sum, slot) => sum + slot.count, 0)

try {
  const gameModule = await server.ssrLoadModule('/src/stores/gameStore.ts')
  const economyModule = await server.ssrLoadModule('/src/game/ai/world/economy.ts')
  const defenseModule = await server.ssrLoadModule('/src/game/ai/world/defense.ts')
  const operationModule = await server.ssrLoadModule('/src/game/ai/world/operations.ts')
  const logisticsModule = await server.ssrLoadModule('/src/game/ai/world/logistics.ts')
  const turnModule = await server.ssrLoadModule('/src/game/ai/world/turn.ts')
  const buildingModule = await server.ssrLoadModule('/src/game/config/buildings.ts')
  const unitModule = await server.ssrLoadModule('/src/game/config/units.ts')
  const { useGameStore, calculateHeroPower } = gameModule
  const {
    developEconomy,
    recruitHeroForFaction,
    recruitUnitsForFaction,
    settleFactionEconomy
  } = economyModule
  const { assessCastleThreats, updateDefensePlan } = defenseModule
  const { ensureWarOperation, processWarOperations } = operationModule
  const { recoverHeroAtFriendlyCastle } = logisticsModule
  const { executeFactionTurn } = turnModule
  const { BUILDING_CONFIGS } = buildingModule
  const { UNIT_CONFIGS } = unitModule

  const reset = () => {
    useGameStore.getState().startNewGame()
    return useGameStore.getState()
  }
  const faction = id => useGameStore.getState().factions.find(item => item.id === id)

  reset()
  const economyBefore = faction('enemy_1').ai.resources
  const economyReport = settleFactionEconomy(faction('enemy_1'))
  const economyAfterSettlement = faction('enemy_1').ai.resources
  developEconomy(faction('enemy_1'))
  const economyAfterBuild = faction('enemy_1').ai.resources
  const enemyCastleAfterBuild = useGameStore.getState().castles.find(castle => castle.factionId === 'enemy_1')
  const marketCost = BUILDING_CONFIGS.market.cost(1)
  const economy = {
    before: economyBefore,
    income: economyReport.income,
    maintenance: economyReport.maintenance,
    afterSettlement: economyAfterSettlement,
    afterBuild: economyAfterBuild,
    resourcesNonNegative: nonNegative(economyAfterBuild),
    missingBuildingStarted: enemyCastleAfterBuild?.construction?.type === 'market',
    buildCostPaid: economyAfterSettlement.gold - economyAfterBuild.gold === marketCost.gold &&
      economyAfterSettlement.wood - economyAfterBuild.wood === marketCost.wood
  }

  reset()
  settleFactionEconomy(faction('enemy_1'))
  const recruitCastleBefore = useGameStore.getState().castles.find(castle => castle.factionId === 'enemy_1')
  const recruitResourcesBefore = faction('enemy_1').ai.resources
  const goblinsBefore = recruitCastleBefore.garrison.slots.find(slot => slot.unitType === 'Goblin')?.count || 0
  recruitUnitsForFaction(faction('enemy_1'))
  const recruitCastleAfter = useGameStore.getState().castles.find(castle => castle.factionId === 'enemy_1')
  const recruitResourcesAfter = faction('enemy_1').ai.resources
  const goblinsAfter = recruitCastleAfter.garrison.slots.find(slot => slot.unitType === 'Goblin')?.count || 0
  const recruited = goblinsAfter - goblinsBefore
  const recruitment = {
    recruited,
    costPaid: recruited > 0 && recruitResourcesBefore.gold - recruitResourcesAfter.gold === UNIT_CONFIGS.Goblin.cost.gold * recruited,
    resourcesNonNegative: nonNegative(recruitResourcesAfter)
  }

  reset()
  const enemyCastle = useGameStore.getState().castles.find(castle => castle.factionId === 'enemy_1')
  useGameStore.setState(current => ({
    heroes: current.heroes.filter(hero => hero.factionId !== 'enemy_1'),
    castles: current.castles.map(castle => castle.id === enemyCastle.id
      ? { ...castle, buildings: [...castle.buildings, { id: 'test_tavern', type: 'tavern', level: 1 }] }
      : castle)
  }))
  const heroRecruitGoldBefore = faction('enemy_1').ai.resources.gold
  recruitHeroForFaction(faction('enemy_1'))
  const recruitedHero = useGameStore.getState().heroes.find(hero => hero.factionId === 'enemy_1')
  const heroRecruitment = {
    createdAtTavern: Boolean(recruitedHero),
    startsWithoutFreeArmy: recruitedHero?.army.slots.length === 0,
    goldPaid: heroRecruitGoldBefore - faction('enemy_1').ai.resources.gold === 2500,
    cooldownRecorded: faction('enemy_1').ai.lastHeroRecruitTurn === useGameStore.getState().turn
  }

  reset()
  const damagedHero = useGameStore.getState().heroes.find(hero => hero.factionId === 'enemy_1')
  useGameStore.setState(current => ({
    heroes: current.heroes.map(hero => hero.id === damagedHero.id ? { ...hero, hp: 10, mana: 0 } : hero)
  }))
  const healingGoldBefore = faction('enemy_1').ai.resources.gold
  recoverHeroAtFriendlyCastle(useGameStore.getState().heroes.find(hero => hero.id === damagedHero.id), faction('enemy_1'))
  const healedHero = useGameStore.getState().heroes.find(hero => hero.id === damagedHero.id)
  const healingGoldAfter = faction('enemy_1').ai.resources.gold
  const healing = {
    hpBefore: 10,
    hpAfter: healedHero.hp,
    manaAfter: healedHero.mana,
    costPaid: healingGoldBefore > healingGoldAfter,
    resourcesNonNegative: nonNegative(faction('enemy_1').ai.resources)
  }

  reset()
  const threatenedCastle = useGameStore.getState().castles.find(castle => castle.factionId === 'enemy_1')
  useGameStore.setState(current => ({
    heroes: current.heroes.map(hero => hero.factionId === 'player'
      ? { ...hero, position: { x: threatenedCastle.position.x - 2, y: threatenedCastle.position.y } }
      : hero),
    factions: current.factions.map(item => item.id === 'enemy_1'
      ? { ...item, diplomacyStatus: { ...item.diplomacyStatus, player: 'war' } }
      : item)
  }))
  const threats = assessCastleThreats(faction('enemy_1'))
  const reserves = updateDefensePlan(faction('enemy_1'))
  const threat = threats.find(item => item.castle.id === threatenedCastle.id)
  const defense = {
    detected: Boolean(threat),
    enemyPower: threat?.enemyPower || 0,
    requiredDefensePower: threat?.requiredDefensePower || 0,
    reserveSynchronized: reserves[threatenedCastle.id] === threat?.requiredDefensePower
  }

  reset()
  useGameStore.setState(current => ({
    factions: current.factions.map(item => item.id === 'enemy_1'
      ? { ...item, diplomacyStatus: { ...item.diplomacyStatus, player: 'war' } }
      : item)
  }))
  const heroIdsBefore = useGameStore.getState().heroes.filter(hero => hero.factionId === 'enemy_1').map(hero => hero.id)
  const troopsBefore = troopTotal(useGameStore.getState(), 'enemy_1')
  updateDefensePlan(faction('enemy_1'))
  const createdOperation = ensureWarOperation(faction('enemy_1'))
  processWarOperations(faction('enemy_1'))
  const stateAfterAssembly = useGameStore.getState()
  const persistedOperation = faction('enemy_1').ai.operations.find(item => item.id === createdOperation?.id)
  const assignedHero = stateAfterAssembly.heroes.find(hero => hero.id === persistedOperation?.assignedHeroId)
  const troopsAfter = troopTotal(stateAfterAssembly, 'enemy_1')
  const operationAgain = ensureWarOperation(faction('enemy_1'))
  const operation = {
    created: Boolean(createdOperation),
    persisted: createdOperation?.id === operationAgain?.id,
    assignedExistingHero: Boolean(assignedHero && heroIdsBefore.includes(assignedHero.id)),
    noAirDroppedHero: stateAfterAssembly.heroes.filter(hero => hero.factionId === 'enemy_1').every(hero => heroIdsBefore.includes(hero.id)),
    troopConservation: troopsBefore === troopsAfter,
    stage: persistedOperation?.stage,
    departureGuarded: !['march', 'attack'].includes(persistedOperation?.stage || '') ||
      calculateHeroPower(assignedHero) >= persistedOperation.requiredPower * 0.9
  }

  reset()
  useGameStore.setState(current => ({
    factions: current.factions.map(item => item.id === 'enemy_1'
      ? { ...item, diplomacyStatus: { ...item.diplomacyStatus, player: 'war' } }
      : item)
  }))
  const stageHistory = []
  const resourceHistory = []
  const distanceHistory = []
  for (let index = 0; index < 16; index++) {
    useGameStore.setState(current => ({
      turn: current.turn + 1,
      heroes: current.heroes.map(hero => hero.factionId === 'enemy_1'
        ? { ...hero, actionPoints: hero.maxActionPoints }
        : hero)
    }))
    executeFactionTurn('enemy_1')
    const ai = faction('enemy_1').ai
    const latest = ai.operations[ai.operations.length - 1]
    stageHistory.push(latest?.stage || 'none')
    resourceHistory.push({ ...ai.resources })
    const marchingHero = useGameStore.getState().heroes.find(hero => hero.id === latest?.assignedHeroId)
    distanceHistory.push(marchingHero && latest
      ? Math.abs(marchingHero.position.x - latest.targetPosition.x) + Math.abs(marchingHero.position.y - latest.targetPosition.y)
      : null)
  }
  const longWar = {
    stageHistory,
    distanceHistory,
    resourcesNonNegative: resourceHistory.every(nonNegative),
    reachedMarch: stageHistory.includes('march'),
    reachedAttackOrComplete: stageHistory.includes('attack') || stageHistory.includes('complete'),
    targetChangedHands: useGameStore.getState().castles.some(castle => castle.id === 'castle_1' && castle.factionId === 'enemy_1') ||
      !useGameStore.getState().heroes.some(hero => hero.id === 'hero_1')
  }

  reset()
  const capturableCastle = useGameStore.getState().castles.find(castle => castle.factionId === 'enemy_1')
  const castleRelationBefore = faction('enemy_1').relation
  useGameStore.setState(current => ({
    castles: current.castles.map(castle => castle.id === capturableCastle.id
      ? { ...castle, wallHp: 0, garrison: { slots: [] } }
      : castle)
  }))
  useGameStore.getState().occupyCastle(capturableCastle.id, 'player')
  const castleRelationAfter = faction('enemy_1').relation
  const castleOwnershipChanged = useGameStore.getState().castles.some(castle => castle.id === capturableCastle.id && castle.factionId === 'player')

  reset()
  const contestedTribe = useGameStore.getState().mapEntities.find(entity => entity.type === 'neutral_tribe')
  const tribeRelationBefore = faction('enemy_2').relation
  useGameStore.setState(current => ({
    mapEntities: current.mapEntities.map(entity => entity.id === contestedTribe.id
      ? { ...entity, data: { ...entity.data, ownerFactionId: 'enemy_2' } }
      : entity)
  }))
  useGameStore.getState().transferTribeOwnership(contestedTribe.id, 'player')
  const tribeRelationAfter = faction('enemy_2').relation
  const diplomaticConsequences = {
    castlePenalty: castleRelationBefore - castleRelationAfter,
    tribePenalty: tribeRelationBefore - tribeRelationAfter,
    castleOwnershipChanged
  }

  reset()
  useGameStore.setState(current => ({
    factions: current.factions.map(item => item.id === 'enemy_1' ? { ...item, relation: -20 } : item),
    narrativeScene: null
  }))
  const originalRandom = Math.random
  Math.random = () => 0.99
  useGameStore.getState().endTurn()
  await new Promise(resolve => setTimeout(resolve, 900))
  Math.random = originalRandom
  const relation = {
    before: -20,
    after: faction('enemy_1').relation,
    noAutomaticDrift: faction('enemy_1').relation === -20
  }

  const report = { economy, recruitment, heroRecruitment, healing, defense, operation, longWar, diplomaticConsequences, relation }
  console.log(JSON.stringify(report, null, 2))

  const failed = !economy.resourcesNonNegative || !economy.missingBuildingStarted || !economy.buildCostPaid ||
    recruitment.recruited <= 0 || !recruitment.costPaid || !recruitment.resourcesNonNegative ||
    !heroRecruitment.createdAtTavern || !heroRecruitment.startsWithoutFreeArmy || !heroRecruitment.goldPaid || !heroRecruitment.cooldownRecorded ||
    healing.hpAfter <= healing.hpBefore || !healing.costPaid || !healing.resourcesNonNegative ||
    !defense.detected || defense.requiredDefensePower <= 0 || !defense.reserveSynchronized ||
    !operation.created || !operation.persisted || !operation.assignedExistingHero || !operation.noAirDroppedHero ||
    !operation.troopConservation || !operation.departureGuarded ||
    !longWar.resourcesNonNegative || !longWar.reachedMarch || !longWar.reachedAttackOrComplete || !longWar.targetChangedHands ||
    diplomaticConsequences.castlePenalty !== 25 || diplomaticConsequences.tribePenalty !== 20 || !diplomaticConsequences.castleOwnershipChanged ||
    !relation.noAutomaticDrift
  if (failed) process.exitCode = 1
} finally {
  await server.close()
}
