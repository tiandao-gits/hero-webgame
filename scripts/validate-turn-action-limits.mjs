import { createInitialCastle, createInitialHero } from '../src/stores/game/initialState.ts'
import { useGameStore } from '../src/stores/gameStore.ts'
import { WALL_REPAIR_HP } from '../src/stores/game/castleMaintenanceRules.ts'

let failures = 0
const check = (condition, message) => {
  if (condition) {
    console.log(`  ✓ ${message}`)
  } else {
    console.error(`  ✗ ${message}`)
    failures++
  }
}

const richResources = () => ({
  gold: 10_000,
  wood: 100,
  ore: 100,
  gems: 100,
  sulfur: 100,
  mercury: 100,
  food: 100
})

const hero = createInitialHero()
const castle = { ...createInitialCastle(), wallHp: 400, maxWallHp: 1_000 }
useGameStore.setState({
  turn: 7,
  heroes: [hero],
  castles: [castle],
  mapEntities: [],
  resources: richResources()
})

console.log('每回合操作限制与税收所规则验证')

useGameStore.getState().repairCastleWall(castle.id, WALL_REPAIR_HP)
useGameStore.getState().repairCastleWall(castle.id, WALL_REPAIR_HP)
let state = useGameStore.getState()
check(state.castles[0].wallHp === 700, '同一城堡同回合只能修复一次')
check(state.resources.gold === 9_700 && state.resources.ore === 95, '重复修复不会重复扣除资源')

useGameStore.getState().upgradeCastleWall(castle.id)
useGameStore.getState().upgradeCastleWall(castle.id)
state = useGameStore.getState()
check(state.castles[0].maxWallHp === 1_500, '同一城堡同回合只能升级城墙一次')
check(state.resources.gold === 8_200 && state.resources.wood === 90 && state.resources.ore === 65, '重复升级城墙不会重复扣除资源')

useGameStore.setState({
  turn: 8,
  castles: state.castles.map(current => ({ ...current, wallHp: 1_000 }))
})
useGameStore.getState().repairCastleWall(castle.id, WALL_REPAIR_HP)
state = useGameStore.getState()
check(state.castles[0].wallHp === 1_300 && state.castles[0].lastWallRepairTurn === 8, '进入下一回合后可以再次修复城墙')

useGameStore.setState({
  resources: { ...richResources(), gold: 100 },
  castles: [{ ...createInitialCastle(), gold: 500, taxRate: 0.1 }],
  heroes: [{ ...hero, position: { x: 8, y: 9 } }]
})
useGameStore.getState().collectCastleGold(hero.id)
useGameStore.getState().setTaxRate(castle.id, 0.5)
state = useGameStore.getState()
check(state.resources.gold === 100 && state.castles[0].gold === 500, '无税收所不能收取城堡金币')
check(state.castles[0].taxRate === 0.1, '无税收所不能调整税率')

useGameStore.setState({
  castles: state.castles.map(current => ({
    ...current,
    buildings: [...current.buildings, { id: 'tax_office_test', type: 'tax_office', level: 1 }]
  }))
})
useGameStore.getState().collectCastleGold(hero.id)
useGameStore.getState().setTaxRate(castle.id, 0.5)
state = useGameStore.getState()
check(state.resources.gold === 600 && state.castles[0].gold === 0, '建有税收所后可以收取城堡金币')
check(state.castles[0].taxRate === 0.5, '建有税收所后可以调整税率')

useGameStore.setState({
  turn: 9,
  resources: richResources(),
  mapEntities: [{
    id: 'tribe_test',
    type: 'neutral_tribe',
    position: { x: 9, y: 9 },
    data: { name: '测试部落', level: 1, tributeLevel: 1, ownerFactionId: 'player', originalArmy: [] }
  }]
})
useGameStore.getState().upgradeVassal('tribe_test')
useGameStore.getState().upgradeVassal('tribe_test')
state = useGameStore.getState()
check(state.mapEntities[0].data.tributeLevel === 2, '同一部落同回合只能升级朝贡一次')
check(state.resources.gold === 8_000 && state.resources.wood === 60 && state.resources.ore === 80, '重复升级朝贡不会重复扣除资源')

useGameStore.setState({ turn: 10 })
useGameStore.getState().upgradeVassal('tribe_test')
state = useGameStore.getState()
check(state.mapEntities[0].data.tributeLevel === 3, '进入下一回合后可以再次升级朝贡')

useGameStore.setState({
  turn: 11,
  gamePhase: 'map',
  currentBattleEntityId: null,
  resources: richResources(),
  heroes: [{ ...hero, position: { x: 8, y: 9 } }],
  mapEntities: [{
    id: 'tribe_bribe_test',
    type: 'neutral_tribe',
    position: { x: 9, y: 9 },
    data: { name: '贿赂测试部落', level: 1, favor: 0, tributeLevel: 1, ownerFactionId: null, originalArmy: [] }
  }]
})
useGameStore.getState().bribeTribe('tribe_bribe_test', hero.id)
useGameStore.getState().bribeTribe('tribe_bribe_test', hero.id)
state = useGameStore.getState()
check(state.mapEntities[0].data.favor === 20 && state.mapEntities[0].data.lastBribeTurn === 11, '同一部落同回合只能贿赂一次')
check(state.resources.gold === 9_700, '重复贿赂不会重复扣除金币')

useGameStore.setState({ turn: 12 })
useGameStore.getState().bribeTribe('tribe_bribe_test', hero.id)
state = useGameStore.getState()
check(state.mapEntities[0].data.favor === 40 && state.resources.gold === 9_400, '进入下一回合后可以再次贿赂')

useGameStore.setState({
  turn: 13,
  gamePhase: 'map',
  currentBattleEntityId: null,
  mapEntities: [{
    id: 'tribe_attack_test',
    type: 'neutral_tribe',
    position: { x: 9, y: 9 },
    data: { name: '攻打测试部落', level: 1, favor: 0, tributeLevel: 1, ownerFactionId: null, originalArmy: [] }
  }]
})
const firstAttackStarted = useGameStore.getState().attackTribe('tribe_attack_test', hero.id)
const repeatedAttackStarted = useGameStore.getState().attackTribe('tribe_attack_test', hero.id)
state = useGameStore.getState()
check(firstAttackStarted && !repeatedAttackStarted, '同一部落同回合只能发起攻打一次')
check(state.mapEntities[0].data.lastAttackTurn === 13 && state.currentBattleEntityId === 'tribe_attack_test', '攻打机会在进入战斗时立即记录')

useGameStore.setState({ turn: 14, gamePhase: 'map', currentBattleEntityId: null })
const nextTurnAttackStarted = useGameStore.getState().attackTribe('tribe_attack_test', hero.id)
state = useGameStore.getState()
check(nextTurnAttackStarted && state.mapEntities[0].data.lastAttackTurn === 14, '进入下一回合后可以再次攻打部落')

process.exit(failures === 0 ? 0 : 1)
