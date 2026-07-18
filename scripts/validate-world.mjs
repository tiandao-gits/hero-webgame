import { createServer } from 'vite'

const server = await createServer({
  appType: 'custom',
  server: { middlewareMode: true },
  logLevel: 'silent'
})

try {
  const gameModule = await server.ssrLoadModule('/src/stores/gameStore.ts')
  const aiModule = await server.ssrLoadModule('/src/game/ai/AIManager.ts')
  const battleModule = await server.ssrLoadModule('/src/stores/battleStore.ts')
  const { useGameStore, calculateHeroPower, calculateMonsterPower } = gameModule
  const { AIManager } = aiModule
  const { useBattleStore } = battleModule

  useGameStore.getState().startNewGame()
  let state = useGameStore.getState()

  const inspectMainMap = current => {
    const objects = [
      ...current.heroes.map(value => ({ kind: 'hero', id: value.id, position: value.position })),
      ...current.castles.map(value => ({ kind: 'castle', id: value.id, position: value.position })),
      ...current.mapEntities.map(value => ({ kind: 'entity', id: value.id, position: value.position }))
    ]
    const byPosition = new Map()
    for (const object of objects) {
      const key = `${object.position.x}-${object.position.y}`
      const values = byPosition.get(key) || []
      values.push(`${object.kind}:${object.id}`)
      byPosition.set(key, values)
    }
    return {
      objectCount: objects.length,
      overlaps: [...byPosition.entries()].filter(([, values]) => values.length > 1),
      impassableObjects: objects
        .filter(object => ['mountain', 'water'].includes(current.terrain[object.position.y]?.[object.position.x]))
        .map(object => object.id)
    }
  }

  const initialMap = inspectMainMap(state)
  const dungeons = state.dungeons.map(dungeon => {
    const positions = new Map()
    dungeon.entities.forEach(entity => {
      const key = `${entity.position.x}-${entity.position.y}`
      const ids = positions.get(key) || []
      ids.push(entity.id)
      positions.set(key, ids)
    })
    return {
      id: dungeon.id,
      overlaps: [...positions.entries()].filter(([, ids]) => ids.length > 1),
      impassableEntities: dungeon.entities
        .filter(entity => ['mountain', 'water'].includes(dungeon.terrain?.[entity.position.y]?.[entity.position.x]))
        .map(entity => entity.id)
    }
  })

  const originalEnemyHeroIds = state.heroes.filter(hero => hero.factionId === 'enemy_1').map(hero => hero.id)
  useGameStore.setState(current => ({
    turn: 10,
    narrativeScene: null,
    factions: current.factions.map(faction => faction.id === 'enemy_1'
      ? { ...faction, diplomacyStatus: { ...faction.diplomacyStatus, player: 'war' } }
      : faction
    )
  }))
  AIManager.executeAITurn('enemy_1')
  state = useGameStore.getState()
  const activeOperation = state.factions.find(faction => faction.id === 'enemy_1')?.ai?.operations
    .find(operation => operation.stage !== 'complete')
  const assignedHero = state.heroes.find(hero => hero.id === activeOperation?.assignedHeroId)
  const assignedPower = assignedHero ? calculateHeroPower(assignedHero) : 0
  const afterDispatchMap = inspectMainMap(state)

  useBattleStore.getState().initBattle({
    playerArmy: [{ unitType: 'pikeman', count: 20 }],
    enemyArmy: [{ unitType: 'Goblin', count: 20 }],
    battleType: 'field',
    region: 'forest'
  })
  await new Promise(resolve => setTimeout(resolve, 20))
  const battle = useBattleStore.getState()
  const obstacleKeys = new Set(battle.obstacles.map(obstacle => `${obstacle.position.x}-${obstacle.position.y}`))
  const obstacleInMoveRange = battle.movableTiles.some(tile => obstacleKeys.has(`${tile.x}-${tile.y}`))
  const currentUnit = battle.units.find(unit => unit.id === battle.turnOrder[battle.currentTurnIndex])
  const beforeBlockedMove = currentUnit ? { ...currentUnit.position } : null
  if (currentUnit && battle.obstacles[0]) {
    battle.moveUnit(currentUnit.id, battle.obstacles[0].position)
  }
  const afterBlockedMove = currentUnit
    ? useBattleStore.getState().units.find(unit => unit.id === currentUnit.id)?.position
    : null
  const blockedMoveRejected = beforeBlockedMove?.x === afterBlockedMove?.x && beforeBlockedMove?.y === afterBlockedMove?.y

  const report = {
    initialMap,
    dungeons,
    aiExpedition: {
      operationCreated: Boolean(activeOperation),
      operationStage: activeOperation?.stage || null,
      assignedExistingHero: Boolean(assignedHero && originalEnemyHeroIds.includes(assignedHero.id)),
      noAirDroppedHero: state.heroes
        .filter(hero => hero.factionId === 'enemy_1')
        .every(hero => originalEnemyHeroIds.includes(hero.id)),
      mixedUnitTypes: assignedHero?.army.slots.map(slot => slot.unitType) || [],
      assignedPower,
      requiredPower: activeOperation?.requiredPower || 0,
      departureGuarded: !['march', 'attack'].includes(activeOperation?.stage || '') ||
        assignedPower >= (activeOperation?.requiredPower || 0) * 0.9,
      mapAfterDispatch: afterDispatchMap
    },
    battleObstacles: {
      count: battle.obstacles.length,
      obstacleInMoveRange,
      blockedMoveRejected
    }
  }

  console.log(JSON.stringify(report, null, 2))
  const failed = initialMap.overlaps.length > 0 ||
    initialMap.impassableObjects.length > 0 ||
    dungeons.some(dungeon => dungeon.overlaps.length > 0 || dungeon.impassableEntities.length > 0) ||
    !report.aiExpedition.operationCreated ||
    !report.aiExpedition.assignedExistingHero ||
    !report.aiExpedition.noAirDroppedHero ||
    report.aiExpedition.mixedUnitTypes.length < 2 ||
    !report.aiExpedition.departureGuarded ||
    afterDispatchMap.overlaps.length > 0 ||
    battle.obstacles.length === 0 ||
    obstacleInMoveRange ||
    !blockedMoveRejected
  if (failed) process.exitCode = 1
} finally {
  await server.close()
}
