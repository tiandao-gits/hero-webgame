import { createServer } from 'vite'

Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined }
})

const server = await createServer({ appType: 'custom', server: { middlewareMode: true }, logLevel: 'silent' })
const assert = (condition, message) => { if (!condition) throw new Error(message) }

const unit = (id, side, x, y, overrides = {}) => ({
  id,
  unitType: 'pikeman',
  count: 10,
  currentHp: 100,
  maxHp: 100,
  attack: 8,
  defense: 5,
  speed: 4,
  position: { x, y },
  side,
  hasMoved: false,
  hasAttacked: false,
  ...overrides
})

try {
  const tactical = await server.ssrLoadModule('/src/game/ai/battle/tacticalContext.ts')
  const threat = await server.ssrLoadModule('/src/game/ai/battle/threat.ts')
  const skills = await server.ssrLoadModule('/src/game/ai/battle/skillEvaluation.ts')
  const { useBattleStore } = await server.ssrLoadModule('/src/stores/battleStore.ts')
  const { useGameStore } = await server.ssrLoadModule('/src/stores/gameStore.ts')
  const { updateFactionIntelligence } = await server.ssrLoadModule('/src/game/ai/world/intelligence.ts')
  const { ensureWarOperation, processWarOperations } = await server.ssrLoadModule('/src/game/ai/world/operations.ts')

  const attackerA = unit('attacker_a', 'enemy', 5, 4, { attack: 20 })
  const attackerB = unit('attacker_b', 'enemy', 5, 5, { attack: 20 })
  const fragile = unit('fragile', 'player', 4, 4, { currentHp: 20, maxHp: 100, attack: 25 })
  const healthy = unit('healthy', 'player', 4, 5, { currentHp: 100, maxHp: 100, attack: 12 })
  let context = tactical.buildTacticalContext([attackerA, attackerB, fragile, healthy], 'enemy', 1)
  const firstTarget = tactical.selectCoordinatedTarget(attackerA, [fragile, healthy], context, 2)
  assert(firstTarget, '军团黑板未选择集火目标')
  context = tactical.reserveTargetDamage(context, attackerA, firstTarget)
  const secondTarget = tactical.selectCoordinatedTarget(attackerB, [fragile, healthy], context, 2)
  assert(secondTarget && secondTarget.id !== firstTarget.id, '已预约致死伤害后仍发生过量集火')
  context = tactical.reserveUnitPosition(context, attackerA.id, { x: 5, y: 3 })
  assert(tactical.isPositionReserved(context, attackerB.id, { x: 5, y: 3 }), '站位预约未阻止友军拥堵')
  assert(!tactical.isPositionReserved(context, attackerA.id, { x: 5, y: 3 }), '预约单位不能使用自己的预约格')

  const archer = unit('archer_enemy', 'enemy', 3, 2, { unitType: 'archer' })
  const openThreat = threat.countThreatsAtPosition({ x: 0, y: 2 }, [archer], 1, {
    remainingUnitIds: new Set([archer.id])
  })
  const blockedThreat = threat.countThreatsAtPosition({ x: 0, y: 2 }, [archer], 1, {
    blockedPositions: new Set(['2-2']),
    remainingUnitIds: new Set([archer.id])
  })
  const actedThreat = threat.countThreatsAtPosition({ x: 0, y: 2 }, [archer], 1, {
    remainingUnitIds: new Set()
  })
  assert(openThreat.immediateThreats === 1, '开放射线上的远程威胁未识别')
  assert(blockedThreat.immediateThreats === 0, '障碍物未阻断远程射线威胁')
  assert(actedThreat.immediateThreats === 0, '已完成行动的单位仍计入即时威胁')

  const hero = unit('hero', 'enemy', 3, 3, {
    unitType: 'hero', isHero: true, count: 1, currentHp: 180, maxHp: 180,
    attack: 30, defense: 18, mana: 30, maxMana: 30, skillCooldowns: {}
  })
  const clusteredEnemies = [
    unit('cluster_1', 'player', 5, 3),
    unit('cluster_2', 'player', 5, 4),
    unit('cluster_3', 'player', 6, 3)
  ]
  const areaChoice = skills.chooseBestHeroSkill(hero, [{ id: 'frost_nova', level: 3 }], [], clusteredEnemies)
  assert(areaChoice?.skillId === 'frost_nova' && areaChoice.affectedUnitIds.length >= 2, '英雄未按范围总收益选择 AoE 技能')
  const woundedAlly = unit('wounded', 'enemy', 3, 4, { currentHp: 10, maxHp: 180 })
  const healHero = { ...hero, maxMana: 100, mana: 100 }
  const healChoice = skills.chooseBestHeroSkill(healHero, [{ id: 'heal', level: 3 }], [woundedAlly], [])
  assert(healChoice?.skillId === 'heal' && healChoice.targetId === woundedAlly.id, '治疗技能未按有效治疗和救援收益选择目标')
  const mage = unit('mage', 'enemy', 3, 3, { unitType: 'Lich', attack: 28, count: 8 })
  const mageChoice = skills.chooseMageSkillTarget(mage, clusteredEnemies)
  assert(mageChoice && mageChoice.affectedUnitIds.length >= 2, '法师高收益范围技能仍未稳定触发')

  const moraleHero = { ...hero, id: 'morale_hero', side: 'player', currentHp: 5, position: { x: 1, y: 1 } }
  const moraleSoldier = unit('morale_soldier', 'player', 1, 2)
  const moraleEnemy = unit('morale_enemy', 'enemy', 2, 1, { attack: 100, count: 10 })
  useBattleStore.setState({
    units: [moraleHero, moraleSoldier, moraleEnemy],
    battlePhase: 'combat',
    result: null,
    battleType: 'field',
    logs: []
  })
  useBattleStore.getState().attackUnit(moraleEnemy.id, moraleHero.id)
  assert(useBattleStore.getState().result === 'retreat', '玩家英雄阵亡仍被直接判为失败而非军心撤退')
  assert(useBattleStore.getState().units.some(item => item.id === moraleSoldier.id), '英雄阵亡错误清除了幸存部队')

  useGameStore.getState().startNewGame()
  let state = useGameStore.getState()
  const enemyFaction = state.factions.find(faction => faction.id === 'enemy_1')
  const enemyCastle = state.castles.find(castle => castle.factionId === 'enemy_1')
  const playerHero = state.heroes.find(hero => hero.factionId === 'player')
  assert(enemyFaction, '缺少 P2 侦察测试势力')
  assert(enemyCastle && playerHero, '缺少 P2 侦察测试实体')
  useGameStore.setState(current => ({
    heroes: current.heroes.map(hero => hero.id === playerHero.id
      ? { ...hero, position: { x: enemyCastle.position.x - 2, y: enemyCastle.position.y } }
      : hero)
  }))
  const reports = updateFactionIntelligence(enemyFaction)
  const observed = reports.find(report => report.lastSeenTurn > 0)
  assert(enemyFaction.ai || useGameStore.getState().factions.find(f => f.id === enemyFaction.id)?.ai, '侦察状态未持久化')
  assert(reports.every(report => report.powerMin <= report.powerMax), '侦察战力区间非法')
  assert(reports.some(report => report.targetType === 'castle'), '公开城堡情报未生成')
  assert(observed?.targetType === 'hero', '进入侦察范围的敌方英雄未生成近似战力报告')

  useGameStore.setState(current => ({
    factions: current.factions.map(faction => faction.id === 'enemy_1'
      ? { ...faction, diplomacyStatus: { ...faction.diplomacyStatus, player: 'war' } }
      : faction)
  }))
  state = useGameStore.getState()
  const operation = ensureWarOperation(state.factions.find(faction => faction.id === 'enemy_1'))
  assert(operation?.path.length === 1, '远征任务未记录初始行军轨迹')
  if (operation) processWarOperations(useGameStore.getState().factions.find(faction => faction.id === 'enemy_1'))
  const updatedOperation = useGameStore.getState().factions
    .find(faction => faction.id === 'enemy_1')?.ai?.operations.find(item => item.id === operation?.id)
  assert(updatedOperation && updatedOperation.path.length >= 1, '远征阶段更新丢失行军轨迹')

  console.log(JSON.stringify({
    blackboard: { focusTarget: firstTarget.id, redirectedTarget: secondTarget.id, reservedPositions: context.reservedPositions },
    threat: { open: openThreat, blocked: blockedThreat, acted: actedThreat },
    skills: { hero: areaChoice, heal: healChoice, mage: mageChoice, heroDeathResult: useBattleStore.getState().result },
    intelligence: { reports: reports.length, observed: observed?.id || null },
    operation: { id: operation?.id, stage: updatedOperation?.stage, pathLength: updatedOperation?.path.length }
  }, null, 2))
} finally {
  await server.close()
}
