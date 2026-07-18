import { createServer } from 'vite'

Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined }
})

const server = await createServer({ appType: 'custom', server: { middlewareMode: true }, logLevel: 'silent' })
const assert = (condition, message) => { if (!condition) throw new Error(message) }

try {
  const { useGameStore } = await server.ssrLoadModule('/src/stores/gameStore.ts')
  const { findTargets, executeHeroDecision } = await server.ssrLoadModule('/src/game/ai/world/strategy.ts')
  const { updateFactionIntelligence } = await server.ssrLoadModule('/src/game/ai/world/intelligence.ts')
  const { evaluateRolePosition, buildTacticalContext } = await server.ssrLoadModule('/src/game/ai/battle/tacticalContext.ts')
  const { isPassable } = await server.ssrLoadModule('/src/game/utils/terrainUtils.ts')

  const reset = () => {
    useGameStore.getState().startNewGame()
    return useGameStore.getState()
  }
  const findFreeNeighbor = (state, origin) => {
    const occupied = new Set([
      ...state.heroes.map(item => `${item.position.x}-${item.position.y}`),
      ...state.castles.map(item => `${item.position.x}-${item.position.y}`),
      ...state.mapEntities.map(item => `${item.position.x}-${item.position.y}`)
    ])
    return [[1, 0], [-1, 0], [0, 1], [0, -1]]
      .map(([dx, dy]) => ({ x: origin.x + dx, y: origin.y + dy }))
      .find(position =>
        position.x >= 0 && position.y >= 0 &&
        position.x < state.mapSize && position.y < state.mapSize &&
        isPassable(state.terrain[position.y]?.[position.x]) &&
        !occupied.has(`${position.x}-${position.y}`)
      )
  }

  let state = reset()
  let enemyFaction = state.factions.find(faction => faction.id === 'enemy_1')
  let enemyHero = state.heroes.find(hero => hero.factionId === 'enemy_1')
  assert(enemyFaction && enemyHero, '缺少剩余问题测试所需的 AI 势力或英雄')
  updateFactionIntelligence(enemyFaction)
  state = useGameStore.getState()
  enemyFaction = state.factions.find(faction => faction.id === 'enemy_1')
  enemyHero = state.heroes.find(hero => hero.factionId === 'enemy_1')
  const unseenHeroTargets = findTargets(enemyHero, enemyFaction).filter(target => target.type === 'hero')
  assert(unseenHeroTargets.length === 0, '非远征英雄仍能发现侦察范围外的敌方英雄')

  const resourcePosition = findFreeNeighbor(state, enemyHero.position)
  assert(resourcePosition, '找不到 AI 资源采集测试格')
  const resourceEntity = {
    id: 'ai_resource_validation',
    type: 'resource',
    position: resourcePosition,
    data: { resourceType: 'wood', amount: 37 }
  }
  useGameStore.setState(current => ({
    mapEntities: [...current.mapEntities, resourceEntity],
    factions: current.factions.map(faction => faction.id === enemyFaction.id
      ? { ...faction, ai: { ...faction.ai, knownTiles: [...new Set([...(faction.ai?.knownTiles || []), `${resourcePosition.x}-${resourcePosition.y}`])] } }
      : faction),
    heroes: current.heroes.map(hero => hero.id === enemyHero.id ? { ...hero, actionPoints: hero.maxActionPoints } : hero)
  }))
  const enemyWoodBefore = useGameStore.getState().factions.find(faction => faction.id === enemyFaction.id).ai.resources.wood
  const playerWoodBefore = useGameStore.getState().resources.wood
  useGameStore.getState().moveHero(enemyHero.id, resourcePosition)
  state = useGameStore.getState()
  const enemyWoodAfter = state.factions.find(faction => faction.id === enemyFaction.id).ai.resources.wood
  assert(enemyWoodAfter - enemyWoodBefore === 37, 'AI 采集资源未进入所属势力资源池')
  assert(state.resources.wood === playerWoodBefore, 'AI 采集资源错误增加了玩家资源')
  assert(!state.mapEntities.some(entity => entity.id === resourceEntity.id), 'AI 采集后资源实体未移除')

  state = reset()
  enemyFaction = state.factions.find(faction => faction.id === 'enemy_1')
  enemyHero = state.heroes.find(hero => hero.factionId === 'enemy_1')
  const monsterPosition = findFreeNeighbor(state, enemyHero.position)
  assert(monsterPosition, '找不到 AI 怪物清剿测试格')
  const monsterEntity = {
    id: 'ai_monster_validation',
    type: 'monster',
    position: monsterPosition,
    data: { unitType: 'Goblin', count: 1, army: [{ unitType: 'Goblin', count: 1 }] }
  }
  useGameStore.setState(current => ({
    mapEntities: [...current.mapEntities, monsterEntity],
    factions: current.factions.map(faction => faction.id === enemyFaction.id
      ? { ...faction, ai: { ...faction.ai, knownTiles: [...new Set([...(faction.ai?.knownTiles || []), `${monsterPosition.x}-${monsterPosition.y}`])] } }
      : faction),
    heroes: current.heroes.map(hero => hero.id === enemyHero.id
      ? { ...hero, actionPoints: hero.maxActionPoints, army: { slots: [{ unitType: 'Orc', count: 30, followingHero: true }] } }
      : hero)
  }))
  state = useGameStore.getState()
  enemyFaction = state.factions.find(faction => faction.id === 'enemy_1')
  enemyHero = state.heroes.find(hero => hero.id === enemyHero.id)
  const monsterTargets = findTargets(enemyHero, enemyFaction).filter(target => target.type === 'monster')
  assert(monsterTargets.some(target => target.id === monsterEntity.id), '已侦察且可击败的怪物未进入 AI 目标集合')
  executeHeroDecision(enemyHero, enemyFaction)
  assert(!useGameStore.getState().mapEntities.some(entity => entity.id === monsterEntity.id), 'AI 未完成可击败怪物的自动清剿')

  const frontline = {
    id: 'frontline', unitType: 'pikeman', count: 10, currentHp: 100, maxHp: 100,
    attack: 8, defense: 12, speed: 4, position: { x: 3, y: 3 }, side: 'player',
    hasMoved: false, hasAttacked: false
  }
  const protectedRanged = {
    ...frontline, id: 'protected', unitType: 'archer', attack: 15, defense: 3,
    position: { x: 2, y: 3 }
  }
  const enemy = { ...frontline, id: 'enemy', side: 'enemy', position: { x: 7, y: 3 } }
  const tacticalContext = buildTacticalContext([frontline, protectedRanged, enemy], 'player', 1)
  tacticalContext.protectTargetId = protectedRanged.id
  const guardingScore = evaluateRolePosition(frontline, { x: 3, y: 3 }, [protectedRanged], [enemy], tacticalContext)
  const abandoningScore = evaluateRolePosition(frontline, { x: 0, y: 0 }, [protectedRanged], [enemy], tacticalContext)
  assert(guardingScore > abandoningScore, '前排角色没有优先保护黑板指定的远程单位')

  console.log(JSON.stringify({
    fogOfWar: { unseenHeroTargets: unseenHeroTargets.length },
    resourceCollection: { enemyWoodBefore, enemyWoodAfter, playerWoodUnchanged: state.resources.wood === playerWoodBefore },
    monsterCleanup: { targetDetected: true, removed: true },
    roleCoordination: { guardingScore, abandoningScore }
  }, null, 2))
} finally {
  await server.close()
}
