import { createInitialCastle, createInitialFactions, createInitialHero } from '../src/stores/game/initialState.ts'
import { useGameStore } from '../src/stores/gameStore.ts'

let failures = 0
const check = (condition, message) => {
  if (condition) console.log(`  ✓ ${message}`)
  else {
    console.error(`  ✗ ${message}`)
    failures++
  }
}

const baseHero = { ...createInitialHero(), actionPoints: 5, maxActionPoints: 5 }
const factionsAtWar = createInitialFactions().map(faction => faction.id === 'player'
  ? { ...faction, diplomacyStatus: { ...faction.diplomacyStatus, enemy_1: 'war' } }
  : faction.id === 'enemy_1'
    ? { ...faction, diplomacyStatus: { ...faction.diplomacyStatus, player: 'war' } }
    : faction)

console.log('大地图攻击行动力消耗验证')

const enemyHero = {
  ...baseHero,
  id: 'enemy_action_cost_test',
  factionId: 'enemy_1',
  position: { x: 1, y: 0 }
}
useGameStore.setState({
  heroes: [baseHero, enemyHero],
  selectedHero: baseHero.id,
  factions: factionsAtWar,
  gamePhase: 'map',
  currentBattleEnemyHeroId: null
})
useGameStore.getState().engageWorldHero(baseHero.id, enemyHero.id)
let state = useGameStore.getState()
check(state.heroes.find(hero => hero.id === baseHero.id)?.actionPoints === 4, '攻击其他势力英雄消耗 1 点行动力')

const castle = {
  ...createInitialCastle(),
  id: 'castle_action_cost_test',
  owner: 'enemy',
  factionId: 'enemy_1',
  garrison: { slots: [{ unitType: 'Pikeman', count: 1, followingHero: false }] }
}
useGameStore.setState({
  heroes: [baseHero],
  selectedHero: baseHero.id,
  castles: [castle],
  castleBattlePrompt: { castleId: castle.id, heroId: baseHero.id },
  currentBattleCastleId: castle.id,
  gamePhase: 'map'
})
useGameStore.getState().resolveCastleBattle('siege')
state = useGameStore.getState()
check(state.heroes[0].actionPoints === 4, '确认攻打城堡后消耗 1 点行动力')

useGameStore.setState({
  turn: 20,
  heroes: [{ ...baseHero, position: { x: 0, y: 0 } }],
  selectedHero: baseHero.id,
  mapEntities: [{
    id: 'tribe_action_cost_test',
    type: 'neutral_tribe',
    position: { x: 1, y: 0 },
    data: { name: '行动力测试部落', level: 1, favor: 0, tributeLevel: 1, ownerFactionId: null, originalArmy: [] }
  }],
  gamePhase: 'map',
  currentBattleEntityId: null
})
useGameStore.getState().attackTribe('tribe_action_cost_test', baseHero.id)
state = useGameStore.getState()
check(state.heroes[0].actionPoints === 4, '攻打部落消耗 1 点行动力')

useGameStore.setState({
  heroes: [{ ...baseHero, position: { x: 0, y: 0 } }],
  selectedHero: baseHero.id,
  castles: [],
  mapEntities: [{
    id: 'monster_action_cost_test',
    type: 'monster',
    position: { x: 1, y: 0 },
    data: { unitType: 'Goblin', count: 1, forceBattle: true }
  }],
  terrain: Array.from({ length: 3 }, () => Array(3).fill('grass')),
  mapSize: 3,
  currentLayer: 'main',
  currentDungeonId: null,
  movingHeroId: null,
  gamePhase: 'map',
  currentBattleEntityId: null,
  currentBattleCastleId: null
})
useGameStore.getState().moveHero(baseHero.id, { x: 1, y: 0 })
state = useGameStore.getState()
check(state.heroes[0].actionPoints === 4, '攻击野怪消耗 1 点行动力')

useGameStore.setState({
  heroes: [{ ...baseHero, actionPoints: 0 }, enemyHero],
  selectedHero: baseHero.id,
  factions: factionsAtWar,
  gamePhase: 'map',
  currentBattleEnemyHeroId: null
})
const startedWithoutActionPoints = useGameStore.getState().engageWorldHero(baseHero.id, enemyHero.id)
state = useGameStore.getState()
check(!startedWithoutActionPoints && state.gamePhase === 'map', '行动力为 0 时不能发起攻击')

process.exit(failures === 0 ? 0 : 1)
