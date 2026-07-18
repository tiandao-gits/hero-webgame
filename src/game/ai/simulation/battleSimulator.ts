import { UNIT_CONFIGS } from '../../config/units'
import type { FixedBattleScenario, SimulationStackDefinition } from './fixedScenarios'
import type { RandomSource } from './seededRandom'

interface SimulationStack {
  id: string
  side: 'player' | 'enemy'
  count: number
  initialCount: number
  hpPerUnit: number
  totalHp: number
  attack: number
  defense: number
  speed: number
  ranged: boolean
  mage: boolean
}

export interface BattleSimulationResult {
  winner: 'player' | 'enemy' | 'draw'
  turns: number
  playerLossRate: number
  enemyLossRate: number
}

export interface BattleBatchReport {
  scenarioId: string
  runs: number
  playerWins: number
  enemyWins: number
  draws: number
  playerWinRate: number
  averageTurns: number
  averagePlayerLossRate: number
  averageEnemyLossRate: number
}

const RANGED_TYPES = new Set(['archer', 'archer_2', 'archer_3', 'Necromancer', 'Lich', 'Witch', 'siege_ballista'])
const MAGE_TYPES = new Set(['Necromancer', 'Lich', 'Witch'])

function makeStack(definition: SimulationStackDefinition, side: 'player' | 'enemy', index: number): SimulationStack {
  const config = definition.hero ? null : UNIT_CONFIGS[definition.unitType]
  if (!definition.hero && !config) throw new Error(`固定阵容包含未知兵种: ${definition.unitType}`)
  const hp = definition.hero ? 180 : config!.hp
  return {
    id: `${side}_${index}_${definition.unitType}`,
    side,
    count: definition.count,
    initialCount: definition.count,
    hpPerUnit: hp,
    totalHp: hp * definition.count,
    attack: definition.hero ? 28 : config!.attack,
    defense: definition.hero ? 20 : config!.defense,
    speed: definition.hero ? 8 : config!.speed,
    ranged: definition.hero || RANGED_TYPES.has(definition.unitType),
    mage: MAGE_TYPES.has(definition.unitType)
  }
}

function alive(stacks: SimulationStack[], side: 'player' | 'enemy'): SimulationStack[] {
  return stacks.filter(stack => stack.side === side && stack.count > 0)
}

function chooseTarget(enemies: SimulationStack[]): SimulationStack {
  return enemies.slice().sort((a, b) => {
    const score = (target: SimulationStack) =>
      target.attack * target.count + (target.ranged ? 90 : 0) + (target.mage ? 130 : 0) - target.totalHp * 0.03
    return score(b) - score(a) || a.id.localeCompare(b.id)
  })[0]
}

function applyDamage(target: SimulationStack, rawDamage: number): void {
  const reduced = Math.max(1, rawDamage * (1 - target.defense / (target.defense + 25)))
  target.totalHp = Math.max(0, target.totalHp - reduced)
  target.count = target.totalHp <= 0 ? 0 : Math.ceil(target.totalHp / target.hpPerUnit)
}

function lossRate(stacks: SimulationStack[], side: 'player' | 'enemy'): number {
  const own = stacks.filter(stack => stack.side === side)
  const initial = own.reduce((sum, stack) => sum + stack.initialCount, 0)
  const remaining = own.reduce((sum, stack) => sum + stack.count, 0)
  return initial > 0 ? (initial - remaining) / initial : 0
}

/** 轻量自动结算器，用于比较 AI 参数趋势；真实规则仍由 battleStore 执行。 */
export function simulateBattle(scenario: FixedBattleScenario, random: RandomSource): BattleSimulationResult {
  const stacks = [
    ...scenario.player.map((stack, index) => makeStack(stack, 'player', index)),
    ...scenario.enemy.map((stack, index) => makeStack(stack, 'enemy', index))
  ]
  let turn = 0
  for (turn = 1; turn <= 80; turn++) {
    const initiative = stacks
      .filter(stack => stack.count > 0)
      .map(stack => ({ stack, tieBreaker: random() }))
      .sort((a, b) => b.stack.speed - a.stack.speed || b.tieBreaker - a.tieBreaker)
    for (const { stack: attacker } of initiative) {
      if (attacker.count <= 0) continue
      const enemies = alive(stacks, attacker.side === 'player' ? 'enemy' : 'player')
      if (!enemies.length) break
      const target = chooseTarget(enemies)
      const variance = 0.9 + random() * 0.2
      const rangeFactor = attacker.ranged ? 1.08 : 1
      const rawDamage = attacker.attack * attacker.count * variance * rangeFactor
      applyDamage(target, rawDamage)
      if (attacker.mage && enemies.length >= 2) {
        const secondary = enemies.find(enemy => enemy.id !== target.id && enemy.count > 0)
        if (secondary) applyDamage(secondary, rawDamage * 0.28)
      }
    }
    if (!alive(stacks, 'player').length || !alive(stacks, 'enemy').length) break
  }
  const playerAlive = alive(stacks, 'player').length > 0
  const enemyAlive = alive(stacks, 'enemy').length > 0
  return {
    winner: playerAlive === enemyAlive ? 'draw' : playerAlive ? 'player' : 'enemy',
    turns: Math.min(turn, 80),
    playerLossRate: lossRate(stacks, 'player'),
    enemyLossRate: lossRate(stacks, 'enemy')
  }
}

export function simulateBattleBatch(
  scenario: FixedBattleScenario,
  runs: number,
  randomFactory: (run: number) => RandomSource
): BattleBatchReport {
  const results = Array.from({ length: runs }, (_, run) => simulateBattle(scenario, randomFactory(run)))
  const playerWins = results.filter(result => result.winner === 'player').length
  const enemyWins = results.filter(result => result.winner === 'enemy').length
  const draws = results.length - playerWins - enemyWins
  return {
    scenarioId: scenario.id,
    runs,
    playerWins,
    enemyWins,
    draws,
    playerWinRate: playerWins / Math.max(1, playerWins + enemyWins),
    averageTurns: results.reduce((sum, result) => sum + result.turns, 0) / runs,
    averagePlayerLossRate: results.reduce((sum, result) => sum + result.playerLossRate, 0) / runs,
    averageEnemyLossRate: results.reduce((sum, result) => sum + result.enemyLossRate, 0) / runs
  }
}
