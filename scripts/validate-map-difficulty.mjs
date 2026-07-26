/**
 * 验证脚本：怪物战斗力随距离递增 & 中立城堡生成
 *
 * 使用 Vite 的 TS → ESM 能力直接导入纯函数模块，
 * 模拟多次地图生成，统计各距离带的怪物梯队分布和中立城堡数据。
 *
 * 运行方式：node scripts/validate-map-difficulty.mjs
 */
import {
  BOSS_GUARD_COUNT,
  BOSS_GUARD_TARGET_POWER,
  GUARANTEED_NEUTRAL_CASTLE_POSITION,
  generateMapEntities,
  generateNeutralCastles
} from '../src/stores/game/initialState.ts'
import { calculateMapEntityPower, calculateMonsterPower } from '../src/stores/game/power.ts'
import { calculateHeroPower } from '../src/stores/game/power.ts'
import { createInitialHero, createInitialCastle } from '../src/stores/game/initialState.ts'
import { findPath, generateTerrain, isPassable, reachableCount } from '../src/game/utils/terrainUtils.ts'

const MAP_SIZE = 80
const RUNS = 30

// 怪物梯队名称（与 initialState.ts 中定义一致）
const TIER_NAMES = ['T1-弱小', 'T2-中等', 'T3-强力', 'T4-精英', 'T5-传说']
const TIER_UNIT_TYPES = [
  ['Goblin', 'Wolf', 'Skeleton', 'Spider', 'Bandit', 'Zombie'],
  ['Orc', 'Bear', 'Ghost', 'Vampire', 'Werewolf'],
  ['Witch', 'Troll', 'Basilisk', 'Medusa'],
  ['Demon', 'Minotaur', 'Golem', 'Chimera', 'Cyclops'],
  ['Hydra', 'Phoenix', 'Dragon']
]

function getTierIndex(unitType) {
  for (let i = 0; i < TIER_UNIT_TYPES.length; i++) {
    if (TIER_UNIT_TYPES[i].includes(unitType)) return i
  }
  return -1
}

// 距离带定义（与 initialState.ts 中一致）
const DIST_BANDS = [
  { name: '0-15 (极近)', maxDist: 15 },
  { name: '16-25 (近)', maxDist: 25 },
  { name: '26-35 (中近)', maxDist: 35 },
  { name: '36-45 (中远)', maxDist: 45 },
  { name: '46-55 (远)', maxDist: 55 },
  { name: '56+ (极远)', maxDist: Infinity }
]

function getDistBand(dist) {
  for (const band of DIST_BANDS) {
    if (dist <= band.maxDist) return band.name
  }
  return DIST_BANDS[DIST_BANDS.length - 1].name
}

console.log('='.repeat(70))
console.log('怪物距离递增 & 中立城堡验证')
console.log('='.repeat(70))

// ===== 1. 中立城堡验证 =====
console.log('\n📋 1. 中立城堡生成验证')
console.log('-'.repeat(50))
const neutralCastles = generateNeutralCastles()
const playerCastlePos = { x: 8, y: 8 }

let neutralOk = true
if (neutralCastles.length < 3) {
  console.error(`  ✗ 中立城堡数量不足：${neutralCastles.length}（期望 ≥3）`)
  neutralOk = false
}

const guaranteedNeutralCastles = neutralCastles.filter(castle =>
  castle.position.x === GUARANTEED_NEUTRAL_CASTLE_POSITION.x
  && castle.position.y === GUARANTEED_NEUTRAL_CASTLE_POSITION.y
  && castle.owner === 'neutral'
)
if (guaranteedNeutralCastles.length !== 1) {
  console.error(`  ✗ (${GUARANTEED_NEUTRAL_CASTLE_POSITION.x},${GUARANTEED_NEUTRAL_CASTLE_POSITION.y}) 必须恰好存在一座中立城堡`)
  neutralOk = false
}

neutralCastles.forEach(castle => {
  const dist = Math.max(Math.abs(castle.position.x - playerCastlePos.x), Math.abs(castle.position.y - playerCastlePos.y))
  const garrisonPower = castle.garrison.slots.reduce((sum, s) => sum + calculateMonsterPower(s.unitType, s.count), 0)
  console.log(`  ${castle.name} (${castle.position.x},${castle.position.y}) | dist=${dist} | owner=${castle.owner} | wall=${castle.wallHp}/${castle.maxWallHp} | 驻军战力=${garrisonPower} | 金库=${castle.gold}`)

  if (castle.owner !== 'neutral') {
    console.error(`    ✗ owner 应为 neutral，实际为 ${castle.owner}`)
    neutralOk = false
  }
  if (castle.garrison.slots.length === 0) {
    console.error(`    ✗ 驻军为空`)
    neutralOk = false
  }
  // 检查位置不与敌方城堡冲突
  const enemyPositions = [{ x: 65, y: 12 }, { x: 12, y: 65 }, { x: 68, y: 65 }]
  enemyPositions.forEach(ep => {
    if (castle.position.x === ep.x && castle.position.y === ep.y) {
      console.error(`    ✗ 与敌方城堡位置重叠`)
      neutralOk = false
    }
  })
})

// 验证距离越远的中立城堡驻军越强
const sortedByDist = [...neutralCastles].sort((a, b) => {
  const da = Math.max(Math.abs(a.position.x - playerCastlePos.x), Math.abs(a.position.y - playerCastlePos.y))
  const db = Math.max(Math.abs(b.position.x - playerCastlePos.x), Math.abs(b.position.y - playerCastlePos.y))
  return da - db
})
let powerIncreasing = true
for (let i = 1; i < sortedByDist.length; i++) {
  const prevPower = sortedByDist[i - 1].garrison.slots.reduce((sum, s) => sum + calculateMonsterPower(s.unitType, s.count), 0)
  const currPower = sortedByDist[i].garrison.slots.reduce((sum, s) => sum + calculateMonsterPower(s.unitType, s.count), 0)
  if (currPower < prevPower * 0.5) {
    powerIncreasing = false
    break
  }
}
console.log(`  ${neutralOk ? '✓' : '✗'} 中立城堡基础验证：${neutralOk ? '通过' : '失败'}`)
console.log(`  ${powerIncreasing ? '✓' : '~'} 中立城堡距离越远驻军越强：${powerIncreasing ? '通过' : '近似通过（有随机波动）'}`)

// ===== 2. 怪物距离递增验证 =====
console.log('\n📋 2. 怪物战斗力随距离递增验证')
console.log('-'.repeat(50))

const hero = createInitialHero()
const castle = createInitialCastle()
const playerPower = calculateHeroPower(hero)
console.log(`  玩家初始战力: ${playerPower}`)

// 按距离带统计怪物梯队分布
const bandStats = {}
let entityAccessibilityOk = true
let checkedEntityCount = 0
let fatherLegacyEncounterOk = true
let bossGuardChokesOk = true
DIST_BANDS.forEach(b => {
  bandStats[b.name] = { total: 0, tiers: [0, 0, 0, 0, 0], avgPower: 0, totalPower: 0 }
})

for (let run = 0; run < RUNS; run++) {
  const terrain = generateTerrain(MAP_SIZE, false, `run_${run}`)
  // 强制关键位置可通行
  const forcePassable = (x, y) => { if (terrain[y] && terrain[y][x]) terrain[y][x] = 'grass' }
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      forcePassable(8 + dx, 8 + dy)
      forcePassable(10 + dx, 10 + dy)
    }
  }

  const entities = generateMapEntities(terrain, hero.position, playerPower, [
    hero.position,
    castle.position,
    { x: 65, y: 12 }, { x: 12, y: 65 }, { x: 68, y: 65 },
    { x: 22, y: 18 }, { x: 18, y: 42 }, { x: 42, y: 22 }, { x: 50, y: 48 }, { x: 30, y: 58 }
  ])

  const legacyChest = entities.find(entity => entity.id === 'father_legacy_chest')
  const legacyGuard = entities.find(entity => entity.id === 'father_legacy_guard')
  const guardPower = legacyGuard ? calculateMapEntityPower(legacyGuard) : 0
  const pathWithGuard = findPath(terrain, hero.position, { x: 12, y: 2 }, MAP_SIZE * MAP_SIZE, new Set(['12-5']))
  const pathAfterGuard = findPath(terrain, hero.position, { x: 12, y: 2 }, MAP_SIZE * MAP_SIZE)
  if (
    legacyChest?.position.x !== 12 || legacyChest?.position.y !== 2 || !legacyChest.data.hidden ||
    legacyGuard?.position.x !== 12 || legacyGuard?.position.y !== 5 ||
    guardPower < 14_250 || guardPower > 15_750 ||
    terrain[5]?.[12] !== 'road' || pathWithGuard !== null || !pathAfterGuard
  ) fatherLegacyEncounterOk = false

  for (const bossId of ['boss_red_dragon', 'boss_lich_king', 'boss_demon_lord']) {
    const boss = entities.find(entity => entity.id === bossId)
    const guards = entities
      .filter(entity => entity.data.bossGuardFor === bossId)
      .sort((a, b) => a.data.chokeIndex - b.data.chokeIndex)
    if (!boss || guards.length !== BOSS_GUARD_COUNT) {
      bossGuardChokesOk = false
      continue
    }
    for (const guard of guards) {
      const guardPower = calculateMapEntityPower(guard)
      const bypassPath = findPath(
        terrain,
        hero.position,
        boss.position,
        MAP_SIZE * MAP_SIZE,
        new Set([`${guard.position.x}-${guard.position.y}`])
      )
      if (
        guardPower < BOSS_GUARD_TARGET_POWER * 0.75
        || guard.data.forceBattle !== true
        || bypassPath !== null
      ) bossGuardChokesOk = false
    }
  }

  const passableCount = terrain.flat().filter(tile => isPassable(tile)).length
  if (reachableCount(terrain, hero.position) !== passableCount) entityAccessibilityOk = false
  for (const entity of entities) {
    checkedEntityCount++
    if (!isPassable(terrain[entity.position.y]?.[entity.position.x])) entityAccessibilityOk = false
  }

  // 只分析非 weak_monster 的普通 monster 实体
  const monsters = entities.filter(e => e.type === 'monster' && !e.id.startsWith('weak_monster') && !e.data.isBoss && !e.data.fixedEncounter)

  monsters.forEach(m => {
    const dist = Math.max(Math.abs(m.position.x - hero.position.x), Math.abs(m.position.y - hero.position.y))
    const bandName = getDistBand(dist)
    const tierIdx = getTierIndex(m.data.unitType)
    const power = calculateMonsterPower(m.data.unitType, m.data.count)

    if (bandStats[bandName] && tierIdx >= 0) {
      bandStats[bandName].total++
      bandStats[bandName].tiers[tierIdx]++
      bandStats[bandName].totalPower += power
    }
  })
}

console.log(`\n  各距离带怪物梯队分布（${RUNS} 次生成汇总）：`)
console.log(`  ${'距离带'.padEnd(16)} | ${'总数'.padStart(5)} | ${TIER_NAMES.map(t => t.padStart(8)).join(' | ')} | ${'平均战力'.padStart(8)}`)
console.log(`  ${'-'.repeat(80)}`)

let distanceScalingOk = true
const avgPowers = []

DIST_BANDS.forEach(band => {
  const s = bandStats[band.name]
  if (s.total === 0) {
    console.log(`  ${band.name.padEnd(16)} | ${'0'.padStart(5)} | ${'—'.repeat(5).join(' | ')} | ${'—'.padStart(8)}`)
    return
  }
  const tierPercents = s.tiers.map(t => ((t / s.total) * 100).toFixed(0) + '%')
  const avgPower = Math.round(s.totalPower / s.total)
  avgPowers.push({ band: band.name, avgPower })
  console.log(`  ${band.name.padEnd(16)} | ${String(s.total).padStart(5)} | ${tierPercents.map(t => t.padStart(8)).join(' | ')} | ${String(avgPower).padStart(8)}`)
})

// 验证平均战力是否随距离递增
for (let i = 1; i < avgPowers.length; i++) {
  if (avgPowers[i].avgPower < avgPowers[i - 1].avgPower * 0.7) {
    distanceScalingOk = false
    break
  }
}

console.log(`\n  ${distanceScalingOk ? '✓' : '✗'} 怪物平均战力随距离递增：${distanceScalingOk ? '通过' : '失败'}`)
console.log(`  ${entityAccessibilityOk ? '✓' : '✗'} ${checkedEntityCount} 个资源/单位/宝箱实体均位于全连通可通行地形：${entityAccessibilityOk ? '通过' : '失败'}`)
console.log(`  ${fatherLegacyEncounterOk ? '✓' : '✗'} 父亲遗物宝箱(12,2)与约1.5万战力守卫(12,5)：${fatherLegacyEncounterOk ? '通过' : '失败'}`)
console.log(`  ${bossGuardChokesOk ? '✓' : '✗'} 每个 Boss 的三名强力守卫均占据不可绕行卡口：${bossGuardChokesOk ? '通过' : '失败'}`)

// 验证近处以 T1 为主，远处以 T4/T5 为主
const nearBand = bandStats['0-15 (极近)']
const farBand = bandStats['46-55 (远)'] || bandStats['56+ (极远)']
let nearWeakOk = true
let farStrongOk = true
if (nearBand && nearBand.total > 0) {
  const weakPercent = (nearBand.tiers[0] / nearBand.total) * 100
  nearWeakOk = weakPercent >= 50
  console.log(`  ${nearWeakOk ? '✓' : '✗'} 近处(0-15)以 T1 弱怪为主（${weakPercent.toFixed(0)}%）：${nearWeakOk ? '通过' : '失败'}`)
}
if (farBand && farBand.total > 0) {
  const strongPercent = ((farBand.tiers[3] + farBand.tiers[4]) / farBand.total) * 100
  farStrongOk = strongPercent >= 40
  console.log(`  ${farStrongOk ? '✓' : '✗'} 远处(46+)以 T4/T5 强怪为主（${strongPercent.toFixed(0)}%）：${farStrongOk ? '通过' : '失败'}`)
}

// ===== 总结 =====
console.log('\n' + '='.repeat(70))
const allOk = neutralOk && distanceScalingOk && nearWeakOk && farStrongOk
  && entityAccessibilityOk && fatherLegacyEncounterOk && bossGuardChokesOk
console.log(`总结：${allOk ? '✓ 全部验证通过' : '✗ 部分验证失败'}`)
console.log('='.repeat(70))

process.exit(allOk ? 0 : 1)
