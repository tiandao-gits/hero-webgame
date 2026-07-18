import { mkdir, writeFile } from 'node:fs/promises'
import { createServer } from 'vite'

Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined }
})

const server = await createServer({ appType: 'custom', server: { middlewareMode: true }, logLevel: 'silent' })
const originalRandom = Math.random

try {
  const { FIXED_BATTLE_SCENARIOS } = await server.ssrLoadModule('/src/game/ai/simulation/fixedScenarios.ts')
  const { simulateBattleBatch } = await server.ssrLoadModule('/src/game/ai/simulation/battleSimulator.ts')
  const { createSeededRandom } = await server.ssrLoadModule('/src/game/ai/simulation/seededRandom.ts')
  const { useGameStore, calculateFactionPower } = await server.ssrLoadModule('/src/stores/gameStore.ts')
  const { executeFactionTurn } = await server.ssrLoadModule('/src/game/ai/world/turn.ts')

  const battleRunsPerScenario = 1000
  const battle = FIXED_BATTLE_SCENARIOS.map((scenario, scenarioIndex) =>
    simulateBattleBatch(
      scenario,
      battleRunsPerScenario,
      run => createSeededRandom(20260719 + scenarioIndex * 10000 + run)
    )
  )

  Math.random = createSeededRandom(20260719)
  useGameStore.getState().startNewGame()
  useGameStore.setState(current => ({
    factions: current.factions.map(faction => {
      if (faction.id === 'enemy_1') {
        return { ...faction, diplomacyStatus: { ...faction.diplomacyStatus, player: 'war' } }
      }
      if (faction.id === 'player') {
        return { ...faction, diplomacyStatus: { ...faction.diplomacyStatus, enemy_1: 'war' } }
      }
      return faction
    })
  }))

  const initialOwners = new Map(useGameStore.getState().castles.map(castle => [castle.id, castle.factionId]))
  const curves = []
  let castleCaptures = 0
  let warDuration = 0
  let operationIdleTurns = 0
  let maxOperationStall = 0
  let maxNegativeResourceStreak = 0
  const negativeResourceStreak = new Map()

  for (let turn = 1; turn <= 50; turn++) {
    useGameStore.setState(current => ({
      turn,
      heroes: current.heroes.map(hero => ({ ...hero, actionPoints: hero.maxActionPoints }))
    }))
    for (const factionId of ['enemy_1', 'enemy_2']) executeFactionTurn(factionId)
    const state = useGameStore.getState()
    const resourceSnapshot = {}
    const powerSnapshot = {}
    const operationSnapshot = []
    for (const faction of state.factions.filter(item => !item.isPlayer)) {
      const resources = faction.ai?.resources || {}
      resourceSnapshot[faction.id] = { ...resources }
      powerSnapshot[faction.id] = calculateFactionPower(state, faction.id)
      const hasNegative = Object.values(resources).some(value => value < 0)
      const streak = hasNegative ? (negativeResourceStreak.get(faction.id) || 0) + 1 : 0
      negativeResourceStreak.set(faction.id, streak)
      maxNegativeResourceStreak = Math.max(maxNegativeResourceStreak, streak)
      for (const operation of faction.ai?.operations || []) {
        if (operation.stage === 'complete') continue
        const stalledTurns = turn - operation.lastProgressTurn
        if (stalledTurns > 0) operationIdleTurns++
        maxOperationStall = Math.max(maxOperationStall, stalledTurns)
        operationSnapshot.push({
          factionId: faction.id,
          id: operation.id,
          stage: operation.stage,
          stalledTurns,
          pathLength: operation.path?.length || 0
        })
      }
    }
    if (state.factions.find(faction => faction.id === 'enemy_1')?.diplomacyStatus.player === 'war') warDuration++
    castleCaptures = state.castles.filter(castle => initialOwners.get(castle.id) !== castle.factionId).length
    curves.push({ turn, resources: resourceSnapshot, power: powerSnapshot, operations: operationSnapshot })
  }

  const equalPowerWinRateMin = Math.min(...battle.map(item => item.playerWinRate))
  const equalPowerWinRateMax = Math.max(...battle.map(item => item.playerWinRate))
  const report = {
    generatedAt: new Date().toISOString(),
    seed: 20260719,
    thresholds: {
      equalPowerWinRate: [0.45, 0.55],
      maxNegativeResourceStreak: 9,
      maxOperationStall: 4
    },
    battle,
    world: {
      turns: 50,
      operationIdleTurns,
      maxOperationStall,
      maxNegativeResourceStreak,
      warDuration,
      castleCaptures,
      curves
    },
    acceptance: {
      equalPowerWinRate: equalPowerWinRateMin >= 0.45 && equalPowerWinRateMax <= 0.55,
      resources: maxNegativeResourceStreak < 10,
      operationProgress: maxOperationStall < 5
    }
  }
  report.acceptance.all = Object.values(report.acceptance).every(Boolean)

  const rows = battle.map(item =>
    `| ${item.scenarioId} | ${(item.playerWinRate * 100).toFixed(1)}% | ${item.averageTurns.toFixed(1)} | ${(item.averagePlayerLossRate * 100).toFixed(1)}% | ${(item.averageEnemyLossRate * 100).toFixed(1)}% |`
  ).join('\n')
  const markdown = `# AI P3 长期校准报告

- 固定种子：${report.seed}
- 每个阵容批次：${battleRunsPerScenario} 场
- 世界模拟：50 回合
- 总体验收：${report.acceptance.all ? '通过' : '未通过'}

## 固定阵容战斗

| 阵容 | 玩家胜率 | 平均回合 | 玩家平均损失 | 敌方平均损失 |
| --- | ---: | ---: | ---: | ---: |
${rows}

## 世界 AI 指标

- 最大资源负数连续回合：${maxNegativeResourceStreak}
- 作战任务最大停滞：${maxOperationStall} 回合
- 作战任务累计闲置：${operationIdleTurns} 次
- enemy_1 战争持续：${warDuration} 回合
- 城堡易手：${castleCaptures} 次

## 阈值

- 同战力胜率 45%–55%：${report.acceptance.equalPowerWinRate ? '通过' : '未通过'}
- AI 资源不连续 10 回合为负：${report.acceptance.resources ? '通过' : '未通过'}
- 战争任务不连续 5 回合无推进：${report.acceptance.operationProgress ? '通过' : '未通过'}

完整逐回合资源、军力与任务曲线见 \`reports/ai-p3-calibration.json\`。
`

  await mkdir('reports', { recursive: true })
  await writeFile('reports/ai-p3-calibration.json', `${JSON.stringify(report, null, 2)}\n`, 'utf8')
  await writeFile('reports/ai-p3-calibration.md', markdown, 'utf8')
  console.log(JSON.stringify({
    battle,
    world: {
      turns: report.world.turns,
      operationIdleTurns,
      maxOperationStall,
      maxNegativeResourceStreak,
      warDuration,
      castleCaptures
    },
    acceptance: report.acceptance
  }, null, 2))
  if (!report.acceptance.all) process.exitCode = 1
} finally {
  Math.random = originalRandom
  await server.close()
}
