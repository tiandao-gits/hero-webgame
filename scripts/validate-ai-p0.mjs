import { createServer } from 'vite'

const server = await createServer({
  appType: 'custom',
  server: { middlewareMode: true },
  logLevel: 'silent'
})

const assert = (condition, message) => {
  if (!condition) throw new Error(message)
}

const stackTotals = slots => slots.reduce((totals, slot) => {
  totals[slot.unitType] = (totals[slot.unitType] || 0) + slot.count
  return totals
}, {})

try {
  const { useGameStore } = await server.ssrLoadModule('/src/stores/gameStore.ts')
  const { planGarrisonTransfer, recoverHeroAtFriendlyCastle } = await server.ssrLoadModule('/src/game/ai/world/logistics.ts')
  const { factionMembersAreSynchronized, synchronizeFactionMembers } = await server.ssrLoadModule('/src/game/ai/world/factionState.ts')
  const { assessCastleThreats, getDefenseAssignment } = await server.ssrLoadModule('/src/game/ai/world/defense.ts')
  const { decideHeroAction } = await server.ssrLoadModule('/src/game/ai/world/strategy.ts')
  const { selectAssignedPursuitTarget } = await server.ssrLoadModule('/src/game/ai/battle/targeting.ts')
  const { findRetreatPosition } = await server.ssrLoadModule('/src/game/ai/battle/threat.ts')
  const { evaluateLowHpAction } = await server.ssrLoadModule('/src/game/ai/battle/lowHpStrategy.ts')

  const garrison = [
    { unitType: 'pikeman', count: 20, followingHero: false },
    { unitType: 'archer', count: 15, followingHero: false }
  ]
  const heroArmy = [{ unitType: 'pikeman', count: 4, followingHero: true }]
  const beforeTotals = stackTotals([...garrison, ...heroArmy])
  const transfer = planGarrisonTransfer(garrison, heroArmy, 7)
  const afterTotals = stackTotals([...transfer.garrisonSlots, ...transfer.heroSlots])
  assert(JSON.stringify(beforeTotals) === JSON.stringify(afterTotals), '驻军转移后兵力不守恒')
  assert(transfer.transferred.pikeman === 7 && transfer.transferred.archer === 7, '多兵种转移计划不正确')

  const makeUnit = (id, x, hp = 100) => ({
    id, unitType: 'pikeman', count: 10, currentHp: hp, maxHp: 100,
    attack: 5, defense: 5, speed: 4, position: { x, y: 4 }, side: 'player',
    hasMoved: false, hasAttacked: false
  })
  const pursuers = [makeUnit('p1', 2), makeUnit('p2', 4), makeUnit('p3', 6)]
  const retreating = { ...makeUnit('target', 8, 20), side: 'enemy' }
  const assigned = pursuers.filter(unit =>
    selectAssignedPursuitTarget(unit, pursuers.filter(other => other.id !== unit.id), [retreating])?.id === retreating.id
  )
  assert(assigned.length === 1 && assigned[0].id === 'p3', '单个残兵必须只预约最近的一名追击者')

  const lowHpUnit = { ...makeUnit('low', 4, 20), side: 'player' }
  const threateningEnemy = { ...makeUnit('enemy', 5, 100), side: 'enemy' }
  const legalMoves = [{ x: 3, y: 4 }, { x: 3, y: 3 }]
  const retreatPosition = findRetreatPosition(lowHpUnit, [threateningEnemy], [], 2, legalMoves)
  assert(retreatPosition && legalMoves.some(pos => pos.x === retreatPosition.x && pos.y === retreatPosition.y), '撤退位置不在合法移动集合')
  const lowHpDecision = evaluateLowHpAction(lowHpUnit, [threateningEnemy], [], [lowHpUnit, threateningEnemy], 2, legalMoves)
  if (lowHpDecision.action === 'retreat' || lowHpDecision.action === 'advance') {
    assert(legalMoves.some(pos => pos.x === lowHpDecision.pos.x && pos.y === lowHpDecision.pos.y), '残血决策产生非法移动候选')
  }

  useGameStore.getState().startNewGame()
  let state = useGameStore.getState()
  const enemyCastle = state.castles.find(castle => castle.factionId === 'enemy_1')
  const enemyHero = state.heroes.find(hero => hero.factionId === 'enemy_1')
  const playerHero = state.heroes.find(hero => hero.factionId === 'player')
  assert(enemyCastle && enemyHero && playerHero, '测试地图缺少初始实体')

  useGameStore.setState(current => ({
    heroes: current.heroes.map(hero => {
      if (hero.id === playerHero.id) return { ...hero, position: { x: enemyCastle.position.x - 3, y: enemyCastle.position.y } }
      if (hero.id === enemyHero.id) return { ...hero, position: { x: enemyCastle.position.x - 1, y: enemyCastle.position.y }, hp: 10 }
      return hero
    }),
    factions: current.factions.map(faction => faction.id === 'enemy_1'
      ? { ...faction, diplomacyStatus: { ...faction.diplomacyStatus, player: 'war' } }
      : faction
    )
  }))
  state = useGameStore.getState()
  const faction = state.factions.find(candidate => candidate.id === 'enemy_1')
  const woundedHero = state.heroes.find(hero => hero.id === enemyHero.id)
  assert(faction && woundedHero, '测试势力或英雄不存在')

  const threats = assessCastleThreats(faction)
  const healthyHero = { ...woundedHero, hp: woundedHero.maxHp }
  useGameStore.getState().updateHero(healthyHero.id, { hp: healthyHero.maxHp })
  const assignment = getDefenseAssignment(healthyHero, faction)
  assert(threats.length > 0 && assignment?.castle.id === enemyCastle.id, '城堡威胁没有产生防守分配')
  assert(decideHeroAction(healthyHero, faction) === 'defend', '防守决策仍是死代码')

  useGameStore.getState().updateHero(woundedHero.id, { hp: 10, position: { x: enemyCastle.position.x - 1, y: enemyCastle.position.y } })
  const beforeHeal = useGameStore.getState().heroes.find(hero => hero.id === woundedHero.id).hp
  assert(recoverHeroAtFriendlyCastle(useGameStore.getState().heroes.find(hero => hero.id === woundedHero.id), faction), '英雄在城堡旁未触发治疗')
  const afterHeal = useGameStore.getState().heroes.find(hero => hero.id === woundedHero.id).hp
  assert(afterHeal > beforeHeal && afterHeal <= woundedHero.maxHp, '英雄治疗数值非法')

  state = useGameStore.getState()
  const staleFactions = state.factions.map(entry => entry.id === 'enemy_1' ? { ...entry, heroes: [], castles: [] } : entry)
  const synchronized = synchronizeFactionMembers(staleFactions, state.heroes, state.castles)
  assert(factionMembersAreSynchronized(synchronized, state.heroes, state.castles), '势力成员列表同步失败')

  const reserveHero = { ...state.heroes.find(hero => hero.factionId === 'enemy_2'), id: 'p0_sync_reserve', factionId: 'enemy_1', position: { x: 60, y: 10 } }
  useGameStore.getState().addHero(reserveHero)
  assert(useGameStore.getState().factions.find(entry => entry.id === 'enemy_1').heroes.includes(reserveHero.id), '新增英雄未同步到势力成员列表')
  useGameStore.getState().updateHero(reserveHero.id, { factionId: 'enemy_2' })
  const afterTransferState = useGameStore.getState()
  assert(!afterTransferState.factions.find(entry => entry.id === 'enemy_1').heroes.includes(reserveHero.id), '英雄转籍后仍残留在旧势力')
  assert(afterTransferState.factions.find(entry => entry.id === 'enemy_2').heroes.includes(reserveHero.id), '英雄转籍后未加入新势力')

  console.log(JSON.stringify({
    legalMovement: true,
    pursuitReservation: { assigned: assigned.map(unit => unit.id) },
    garrisonConservation: { beforeTotals, afterTotals, transferred: transfer.transferred },
    defense: { castle: assignment.castle.name, threatScore: Math.round(assignment.score) },
    healing: { before: beforeHeal, after: afterHeal },
    factionMembersSynchronized: factionMembersAreSynchronized(afterTransferState.factions, afterTransferState.heroes, afterTransferState.castles)
  }, null, 2))
} finally {
  await server.close()
}
