/**
 * Current balance audit for the live source tree.
 *
 * The script deliberately reads unit data from src/game/config/units.ts so the
 * unit table cannot silently drift from the game. Other formulas are mirrored
 * below and tagged with their source file in the generated JSON.
 *
 * Run: node scripts/current-balance-simulation.mjs
 */

import { readFileSync } from 'node:fs'

const ROOT = new URL('../', import.meta.url)
const unitSource = readFileSync(new URL('src/game/config/units.ts', ROOT), 'utf8')

function seededRandom(seed = 0x18c0ffee) {
  let value = seed >>> 0
  return () => {
    value += 0x6D2B79F5
    let x = value
    x = Math.imul(x ^ (x >>> 15), x | 1)
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61)
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
}

const rng = seededRandom()

function numberField(block, field, fallback = 0) {
  const match = block.match(new RegExp(`\\b${field}:\\s*(\\d+(?:\\.\\d+)?)`))
  return match ? Number(match[1]) : fallback
}

function stringField(block, field, fallback = '') {
  const match = block.match(new RegExp(`\\b${field}:\\s*'([^']*)'`))
  return match ? match[1] : fallback
}

function parseUnits(source) {
  const start = source.indexOf('export const UNIT_CONFIGS')
  const end = source.indexOf('// 获取可招募的势力兵种')
  const table = source.slice(start, end > start ? end : undefined)
  const units = []
  const pattern = /^  ([A-Za-z0-9_]+): \{\r?\n([\s\S]*?)^  \},?$/gm
  for (const match of table.matchAll(pattern)) {
    const [key, block] = [match[1], match[2]]
    const costBlock = block.match(/cost:\s*\{([\s\S]*?)\},?\r?\n/)?.[1] || ''
    const resourceBlock = costBlock.match(/resources:\s*\{([^}]*)\}/)?.[1] || ''
    const unit = {
      key,
      id: stringField(block, 'id', key),
      name: stringField(block, 'name', key),
      hp: numberField(block, 'hp'),
      attack: numberField(block, 'attack'),
      defense: numberField(block, 'defense'),
      speed: numberField(block, 'speed'),
      gold: numberField(costBlock, 'gold'),
      wood: numberField(resourceBlock, 'wood'),
      ore: numberField(resourceBlock, 'ore'),
      gems: numberField(resourceBlock, 'gems'),
      sulfur: numberField(resourceBlock, 'sulfur'),
      mercury: numberField(resourceBlock, 'mercury'),
      category: stringField(block, 'category'),
      faction: stringField(block, 'faction'),
      barracksLevel: numberField(block, 'barracksLevel'),
      upgradeFrom: stringField(block, 'upgradeFrom'),
      upgradeLevel: numberField(block, 'upgradeLevel', 1),
      isBoss: /\bisBoss:\s*true/.test(block)
    }
    unit.power = unit.hp + unit.attack * 2 + unit.defense * 2 + unit.speed
    units.push(unit)
  }

  const rangesText = source.slice(source.indexOf('export const ATTACK_RANGES'))
  const ranges = new Map()
  for (const match of rangesText.matchAll(/\b([A-Za-z][A-Za-z0-9_]*):\s*(\d+)/g)) {
    ranges.set(match[1], Number(match[2]))
  }
  for (const unit of units) unit.range = ranges.get(unit.key) || 1
  return units
}

const units = parseUnits(unitSource)
const byKey = Object.fromEntries(units.map(unit => [unit.key, unit]))

const percentile = (values, p) => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))]
}
const mean = values => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length)
const round = (value, digits = 2) => Number(value.toFixed(digits))

function heroSelfPower({ level, attack, defense, maxHp, maxMana }) {
  return Math.floor(level * 80 + attack * 45 + defense * 40 + maxHp * 2 + maxMana * 8)
}

function stackPower(entries) {
  return entries.reduce((sum, [key, count]) => sum + (byKey[key]?.power || 10) * count, 0)
}

const initialPower = {
  playerHero: heroSelfPower({ level: 1, attack: 2, defense: 2, maxHp: 100, maxMana: 10 })
    + stackPower([['pikeman', 20], ['archer', 10]]),
  playerGarrison: stackPower([['pikeman', 30]]),
  enemy1Hero: heroSelfPower({ level: 2, attack: 3, defense: 3, maxHp: 120, maxMana: 15 })
    + stackPower([['Goblin', 18], ['Orc', 8]]),
  enemy2Hero: heroSelfPower({ level: 2, attack: 4, defense: 2, maxHp: 130, maxMana: 12 })
    + stackPower([['Skeleton', 20], ['Zombie', 10]]),
  enemyGarrison: stackPower([['Goblin', 20], ['Orc', 10]])
}
initialPower.playerFaction = initialPower.playerHero + initialPower.playerGarrison
initialPower.enemy1Faction = initialPower.enemy1Hero + initialPower.enemyGarrison
initialPower.enemy2Faction = initialPower.enemy2Hero + initialPower.enemyGarrison

const BUILDINGS = {
  farm: {
    cost: level => ({ gold: 500 * level, wood: 5 * level }),
    turns: level => level,
    food: level => 150 * 2 ** (level - 1)
  },
  mine: { ore: level => 5 * level },
  sawmill: { wood: level => 5 * level },
  market: {
    cost: level => ({ gold: 1200 * level, wood: 12 * level }),
    turns: level => level === 1 ? 1 : level + 1,
    gold: level => 350 * 2 ** (level - 1)
  },
  barracks: {
    cost: level => ({ gold: 1000 * level, wood: 10 * level, ore: 10 * level }),
    turns: level => level === 1 ? 1 : level + 1
  },
  training_ground: {
    cost: level => ({ gold: 2500 * level, wood: 20 * level, ore: 15 * level }),
    turns: level => level === 1 ? 1 : level + 2
  },
  smithy: {
    cost: level => ({ gold: 1500 * level, wood: 8 * level, ore: 15 * level }),
    turns: level => level === 1 ? 1 : level + 2
  },
  shop: {
    cost: level => ({ gold: 1000 * level, wood: 8 * level, ore: 4 * level }),
    turns: level => level
  }
}

function canAfford(resources, cost) {
  return Object.entries(cost).every(([key, value]) => (resources[key] || 0) >= value)
}

function simulateEconomy(turns, plan) {
  const resources = { gold: 8000, wood: 50, ore: 30, gems: 10, sulfur: 5, mercury: 5, food: 200 }
  const levels = { farm: 1, mine: 1, sawmill: 1, barracks: 1, market: 0, training_ground: 0, smithy: 0, shop: 0 }
  let construction = null
  let planIndex = 0
  const snapshots = {}

  for (let turn = 1; turn <= turns; turn++) {
    if (!construction && planIndex < plan.length) {
      const next = plan[planIndex]
      const expectedLevel = (levels[next.type] || 0) + 1
      if (next.level !== expectedLevel) throw new Error(`Invalid plan step ${next.type} ${next.level}`)
      const config = BUILDINGS[next.type]
      const cost = config.cost(next.level)
      if (canAfford(resources, cost)) {
        for (const [key, value] of Object.entries(cost)) resources[key] -= value
        construction = { ...next, remaining: config.turns(next.level) }
        planIndex++
      }
    }

    resources.gold += 150 + (levels.market ? BUILDINGS.market.gold(levels.market) : 0)
    resources.wood += BUILDINGS.sawmill.wood(levels.sawmill)
    resources.ore += BUILDINGS.mine.ore(levels.mine)
    resources.food += BUILDINGS.farm.food(levels.farm) - 32

    if (construction) {
      construction.remaining--
      if (construction.remaining <= 0) {
        levels[construction.type] = construction.level
        construction = null
      }
    }
    if ([10, 20, 30, 50, turns].includes(turn)) {
      snapshots[turn] = { resources: { ...resources }, levels: { ...levels }, queuedSteps: plan.length - planIndex }
    }
  }
  return snapshots
}

const marketPlan = [1, 2, 3, 4, 5].map(level => ({ type: 'market', level }))
const balancedPlan = [
  ['market', 1], ['farm', 2], ['barracks', 2], ['market', 2],
  ['training_ground', 1], ['farm', 3], ['barracks', 3], ['market', 3],
  ['smithy', 1], ['shop', 1]
].map(([type, level]) => ({ type, level }))

const economy = {
  baseline: simulateEconomy(50, []),
  marketRush: simulateEconomy(50, marketPlan),
  balanced: simulateEconomy(50, balancedPlan)
}

const marketRoi = [1, 2, 3, 4, 5].map(level => {
  const previous = level === 1 ? 0 : BUILDINGS.market.gold(level - 1)
  const gain = BUILDINGS.market.gold(level) - previous
  const cost = BUILDINGS.market.cost(level).gold
  return { level, output: BUILDINGS.market.gold(level), marginalOutput: gain, goldCost: cost, simplePaybackTurns: round(cost / gain) }
})

const capacityFood = [0, 1, 2, 3].map(leadershipLevel => {
  const capacity = 180 * 2 ** leadershipLevel
  const farmLevel = leadershipLevel + 1
  const farmFood = BUILDINGS.farm.food(farmLevel)
  return {
    leadershipLevel,
    capacity,
    pairedFarmLevel: farmLevel,
    farmFood,
    netFoodAtFullCapacity: farmFood - capacity - 2
  }
})

function simulateLuck() {
  const result = []
  for (let level = 0; level <= 3; level++) {
    const rewards = []
    for (let i = 0; i < 100000; i++) {
      const variance = 0.9 + rng() * (0.2 + level * 0.08)
      rewards.push(Math.floor(1000 * (1 + level * 0.2) * variance))
    }
    result.push({
      level,
      describedMultiplier: round(1 + level * 0.2, 3),
      simulatedMeanMultiplier: round(mean(rewards) / 1000, 3),
      p05: percentile(rewards, 0.05),
      p95: percentile(rewards, 0.95)
    })
  }
  return result
}

function simulateEquipmentUpgrade(runs = 100000) {
  const costs = [500, 1000, 2500, 5000]
  const chances = [1, 0.82, 0.58, 0.32]
  const totals = []
  const attempts = []
  for (let run = 0; run < runs; run++) {
    let quality = 0
    let gold = 0
    let tries = 0
    while (quality < 4 && tries < 10000) {
      gold += costs[quality]
      tries++
      quality = rng() <= chances[quality] ? quality + 1 : 0
    }
    totals.push(gold)
    attempts.push(tries)
  }
  return {
    runs,
    meanGold: round(mean(totals)),
    medianGold: percentile(totals, 0.5),
    p90Gold: percentile(totals, 0.9),
    p95Gold: percentile(totals, 0.95),
    meanAttempts: round(mean(attempts)),
    medianAttempts: percentile(attempts, 0.5)
  }
}

function simulateAI(runs = 50000, turns = 60) {
  const snapshots = Object.fromEntries([10, 20, 40, 60].map(turn => [turn, []]))
  for (let run = 0; run < runs; run++) {
    let farm = 2
    let market = 2
    let barracks = 2
    let garrisonPower = stackPower([['Goblin', 20], ['Orc', 10]])
    let garrisonCount = 30
    let exp = 0
    let level = 2
    for (let turn = 1; turn <= turns; turn++) {
      if (rng() <= 0.12) {
        if (farm < 5) farm++
        else if (market < 5) market++
        else if (barracks < 5) barracks++
      }
      if (rng() <= 0.55) {
        const type = barracks >= 3 ? 'Swordsman' : barracks >= 2 ? 'archer' : 'pikeman'
        const count = Math.floor(barracks * 2 + rng() * 3) + 2
        garrisonCount += count
        garrisonPower += (byKey[type]?.power || 10) * count
      }
      exp += 45
      while (exp >= level * 1000) level++
      if (snapshots[turn]) snapshots[turn].push({ farm, market, barracks, garrisonCount, garrisonPower, level })
    }
  }
  return Object.fromEntries(Object.entries(snapshots).map(([turn, rows]) => [turn, {
    farmMean: round(mean(rows.map(row => row.farm))),
    marketMean: round(mean(rows.map(row => row.market))),
    barracksMean: round(mean(rows.map(row => row.barracks))),
    garrisonCountMean: round(mean(rows.map(row => row.garrisonCount))),
    garrisonCountP10: percentile(rows.map(row => row.garrisonCount), 0.1),
    garrisonCountP90: percentile(rows.map(row => row.garrisonCount), 0.9),
    garrisonPowerMean: round(mean(rows.map(row => row.garrisonPower))),
    heroLevelMean: round(mean(rows.map(row => row.level)))
  }]))
}

function simulateDeclarations(runs = 100000, turns = 40) {
  const firstTurns = []
  const bothTurns = []
  for (let run = 0; run < runs; run++) {
    let wars = 0
    let first = null
    let both = null
    for (let turn = 1; turn <= turns && wars < 2; turn++) {
      const chance = Math.min(0.32, 0.04 + turn * 0.006)
      const attempts = 2 - wars
      for (let i = 0; i < attempts; i++) {
        if (rng() < chance) {
          wars++
          first ??= turn
          if (wars === 2) both = turn
          break // declaration story blocks another declaration in this turn
        }
      }
    }
    firstTurns.push(first ?? turns + 1)
    bothTurns.push(both ?? turns + 1)
  }
  const chanceBy = (values, turn) => round(values.filter(value => value <= turn).length / values.length * 100)
  return {
    firstWarMedianTurn: percentile(firstTurns, 0.5),
    bothWarsMedianTurn: percentile(bothTurns, 0.5),
    firstWarChanceByTurn10Pct: chanceBy(firstTurns, 10),
    firstWarChanceByTurn20Pct: chanceBy(firstTurns, 20),
    bothWarsChanceByTurn10Pct: chanceBy(bothTurns, 10),
    bothWarsChanceByTurn20Pct: chanceBy(bothTurns, 20)
  }
}

function simulateRandomEvents(runs = 100000, turns = 50) {
  const counts = []
  for (let run = 0; run < runs; run++) {
    let count = 0
    for (let turn = 10; turn <= turns; turn++) if (rng() < 0.1) count++
    counts.push(count)
  }
  return {
    turns10Through50: 41,
    meanEvents: round(mean(counts)),
    medianEvents: percentile(counts, 0.5),
    p90Events: percentile(counts, 0.9),
    noEventChancePct: round(counts.filter(value => value === 0).length / counts.length * 100),
    sixOrMoreChancePct: round(counts.filter(value => value >= 6).length / counts.length * 100)
  }
}

/**
 * 新增分析 A：每个势力的独特兵种“战力/千金币”金效对比。
 * 公式与 calculateArmyPower 一致：perUnit = hp + attack*2 + defense*2 + speed（忽略技能系数）。
 * 设计上玩家/暗影/亡灵各有专属高级兵种，这里核对是否存在结构性金效优势。
 */
function factionRosterEfficiency() {
  const factions = {
    player: { label: '玩家(神圣联盟)', units: units.filter(u => u.category === 'faction' && !u.upgradeFrom && !u.isBoss && (u.basic || u.faction === 'player') && u.gold > 0) },
    enemy_1: { label: '暗影王国', units: units.filter(u => u.category === 'faction' && !u.upgradeFrom && !u.isBoss && (u.basic || u.faction === 'enemy_1') && u.gold > 0) },
    enemy_2: { label: '亡灵军团', units: units.filter(u => u.category === 'faction' && !u.upgradeFrom && !u.isBoss && (u.basic || u.faction === 'enemy_2') && u.gold > 0) }
  }
  const rows = {}
  for (const [fid, { label, units: list }] of Object.entries(factions)) {
    const expanded = list.map(u => ({
      unit: u.name,
      gold: u.gold,
      power: u.power,
      range: u.range,
      powerPer1000Gold: round(u.power / u.gold * 1000),
      special: (u.key === 'Angel' || u.key === 'Cavalier' || u.key === 'Griffin' || u.key === 'ShadowKnight' || u.key === 'Necromancer' || u.key === 'DeathKnight' || u.key === 'Lich') ? '专属' : (u.basic ? '共享' : '')
    }))
    const elites = expanded.filter(e => e.special === '专属')
    rows[fid] = {
      label,
      recruitableCount: list.length,
      all: expanded.sort((a, b) => b.powerPer1000Gold - a.powerPer1000Gold),
      eliteMeanPowerPer1000Gold: elites.length ? round(mean(elites.map(e => e.powerPer1000Gold))) : null,
      eliteMinPowerPer1000Gold: elites.length ? round(Math.min(...elites.map(e => e.powerPer1000Gold))) : null,
      eliteMaxPowerPer1000Gold: elites.length ? round(Math.max(...elites.map(e => e.powerPer1000Gold))) : null
    }
  }
  // 第 4 势力“深渊教团”设计投影（尚未落地到代码，使用设计文档假定数值）
  const enemy3Design = [
    { unit: '炼狱武士', gold: 1300, hp: 120, attack: 26, defense: 24, speed: 6, range: 1 },
    { unit: '裂隙法师', gold: 1600, hp: 70, attack: 32, defense: 14, speed: 5, range: 4 },
    { unit: '炽炎魔', gold: 400, hp: 30, attack: 14, defense: 8, speed: 8, range: 1 }
  ].map(u => ({ ...u, power: u.hp + u.attack * 2 + u.defense * 2 + u.speed, special: '专属(设计)' }))
  rows.enemy_3 = {
    label: '深渊教团(设计投影)',
    recruitableCount: enemy3Design.length,
    all: enemy3Design.map(u => ({ ...u, powerPer1000Gold: round(u.power / u.gold * 1000) })).sort((a, b) => b.powerPer1000Gold - a.powerPer1000Gold),
    eliteMeanPowerPer1000Gold: round(mean(enemy3Design.map(u => u.power / u.gold * 1000))),
    eliteMinPowerPer1000Gold: round(Math.min(...enemy3Design.map(u => u.power / u.gold * 1000))),
    eliteMaxPowerPer1000Gold: round(Math.max(...enemy3Design.map(u => u.power / u.gold * 1000)))
  }
  return rows
}

/**
 * 新增分析 B：第 4 势力加入后的早期战争压力投影。
 * 真实宣战公式（diplomacy.ts）：aggressionChance = min(0.32, 0.04 + turn*0.006 [+0.08 当最佳目标强度>1.7])
 * 每个敌方势力每回合独立掷骰（真实代码各 faction 各自调用 executeAIDiplomacy）。
 * enemyCount=2 为当前 3 势力局面；enemyCount=3 为新增 enemy_3 后的 4 势力局面。
 */
function simulateDeclarationsForEnemyCount(enemyCount, runs = 200000, turns = 40, withScoreBonus = false) {
  const firstTurns = []
  const allTurns = []
  for (let run = 0; run < runs; run++) {
    let declared = 0
    let first = null
    let all = null
    for (let turn = 1; turn <= turns && declared < enemyCount; turn++) {
      const base = Math.min(0.32, 0.04 + turn * 0.006)
      const chance = withScoreBonus ? Math.min(0.32, base + 0.08) : base
      for (let i = 0; i < enemyCount - declared; i++) {
        if (rng() < chance) {
          declared++
          if (declared === 1) first = turn
          if (declared === enemyCount) all = turn
        }
      }
    }
    firstTurns.push(first ?? turns + 1)
    allTurns.push(all ?? turns + 1)
  }
  const chanceBy = (values, turn) => round(values.filter(v => v <= turn).length / values.length * 100)
  return {
    enemyCount,
    withScoreBonus,
    firstWarMedianTurn: percentile(firstTurns, 0.5),
    allEnemiesWarMedianTurn: percentile(allTurns, 0.5),
    firstWarChanceByTurn10Pct: chanceBy(firstTurns, 10),
    firstWarChanceByTurn20Pct: chanceBy(firstTurns, 20),
    allWarChanceByTurn20Pct: chanceBy(allTurns, 20)
  }
}

function attackDamage(attacker, attackerHp, target) {
  const count = Math.ceil(attackerHp / attacker.hp)
  const baseDamage = Math.max(1, attacker.attack * count)
  return Math.floor(baseDamage * (1 - target.defense / (target.defense + 20)))
}

function duelAtEqualDisplayedPower(unitA, unitB, tieAFirst) {
  const targetPower = 5000
  let hpA = Math.max(1, Math.floor(targetPower / unitA.power)) * unitA.hp
  let hpB = Math.max(1, Math.floor(targetPower / unitB.power)) * unitB.hp
  let posA = 0
  let posB = 15
  for (let roundIndex = 1; roundIndex <= 100; roundIndex++) {
    const order = unitA.speed === unitB.speed
      ? (tieAFirst ? ['a', 'b'] : ['b', 'a'])
      : (unitA.speed > unitB.speed ? ['a', 'b'] : ['b', 'a'])
    for (const side of order) {
      if (hpA <= 0 || hpB <= 0) break
      const actor = side === 'a' ? unitA : unitB
      const distance = posB - posA
      if (distance > actor.range) {
        const baseMove = Math.max(1, Math.floor(actor.speed / 2))
        const move = baseMove + (roundIndex === 1 && actor.range === 1 ? 2 : 0)
        if (side === 'a') posA = Math.min(posB - 1, posA + move)
        else posB = Math.max(posA + 1, posB - move)
      }
      if (posB - posA <= actor.range) {
        if (side === 'a') hpB -= attackDamage(unitA, hpA, unitB)
        else hpA -= attackDamage(unitB, hpB, unitA)
      }
    }
    if (hpA <= 0 || hpB <= 0) break
  }
  if (hpA <= 0 && hpB <= 0) return 0.5
  if (hpA <= 0) return 0
  if (hpB <= 0) return 1
  return hpA / (Math.max(1, Math.floor(targetPower / unitA.power)) * unitA.hp)
    > hpB / (Math.max(1, Math.floor(targetPower / unitB.power)) * unitB.hp) ? 1 : 0
}

function combatIndexAudit() {
  const pool = units.filter(unit => unit.category === 'faction' && !unit.isBoss)
  const rows = pool.map(unit => {
    const scores = []
    for (const opponent of pool) {
      if (opponent.key === unit.key) continue
      scores.push(duelAtEqualDisplayedPower(unit, opponent, true))
      scores.push(duelAtEqualDisplayedPower(unit, opponent, false))
    }
    return {
      unit: unit.name,
      key: unit.key,
      displayedPower: unit.power,
      range: unit.range,
      equalPowerWinScorePct: round(mean(scores) * 100)
    }
  }).sort((a, b) => b.equalPowerWinScorePct - a.equalPowerWinScorePct)
  return { strongestAtEqualDisplayedPower: rows.slice(0, 6), weakestAtEqualDisplayedPower: rows.slice(-6).reverse() }
}

const recruitable = units
  .filter(unit => unit.category === 'faction' && !unit.upgradeFrom && !unit.isBoss && unit.gold > 0)
  .map(unit => ({
    unit: unit.name,
    key: unit.key,
    power: unit.power,
    range: unit.range,
    gold: unit.gold,
    powerPer1000GoldIgnoringResources: round(unit.power / unit.gold * 1000)
  }))
  .sort((a, b) => b.powerPer1000GoldIgnoringResources - a.powerPer1000GoldIgnoringResources)

const results = {
  metadata: {
    generatedAt: new Date().toISOString(),
    unitCountParsed: units.length,
    simulationSeed: '0x18c0ffee',
    sources: [
      'src/game/config/units.ts',
      'src/game/config/buildings.ts',
      'src/game/config/skills.ts',
      'src/game/utils/gameRules.ts',
      'src/game/ai/AIManager.ts',
      'src/stores/gameStore.ts',
      'src/stores/battleStore.ts'
    ]
  },
  initialPower,
  marketRoi,
  capacityFood,
  economy,
  luck: simulateLuck(),
  equipmentUpgrade: simulateEquipmentUpgrade(),
  aiGrowth: simulateAI(),
  aiDeclarations: simulateDeclarations(),
  randomEvents: simulateRandomEvents(),
  recruitableEfficiency: recruitable,
  combatIndex: combatIndexAudit(),
  factionRosters: factionRosterEfficiency(),
  declarationProjection: {
    currentThreeFactions: simulateDeclarationsForEnemyCount(2, 200000, 40, false),
    fourFactionsBase: simulateDeclarationsForEnemyCount(3, 200000, 40, false),
    fourFactionsWithScoreBonus: simulateDeclarationsForEnemyCount(3, 200000, 40, true)
  }
}

process.stdout.write(`${JSON.stringify(results, null, 2)}\n`)
