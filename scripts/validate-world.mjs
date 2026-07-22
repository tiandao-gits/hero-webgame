/**
 * 验证脚本：地图可达性 + 地下城迷宫连通性（需求 5）
 *
 * 仅依赖纯地形/结构工具（terrainUtils + mapStructureUtils），不引入 storyData 链
 * （后者含 Vite 专属 import.meta.glob，无法在纯 node 下运行）。
 *
 * 覆盖：
 * - 主地图 30 次生成：全部可通行格 100% 连通；关键锚点从玩家起点可达
 * - 连通修复后仍保留森林、山脉、水域等障碍地形
 * - 地下城迷宫：generateDungeonMaze 生成后，入口房→宝箱房→Boss房互相可达
 * - 地下城入口落点：findNearestPassable 入口附近 15 格内必有可通行落点（需求3 根因A）
 *
 * 运行方式（需先用 esbuild 打包，因 .ts 内部用无扩展名 import）：
 *   node_modules/.bin/esbuild scripts/validate-world.mjs --bundle --platform=node --format=esm --outfile=scripts/.validate-world-bundle.mjs
 *   node scripts/.validate-world-bundle.mjs
 */
import { generateTerrain, reachableCount, findPath, isPassable, findNearestPassable } from '../src/game/utils/terrainUtils.ts'
import { carveCorridor, ensureAllPassableConnected, ensureConnectivity, generateDungeonMaze } from '../src/game/utils/mapStructureUtils.ts'
import { blocksPathTraversal } from '../src/game/utils/mapEntityRules.ts'

const MAP_SIZE = 80
const RUNS = 30

// 主地图关键锚点（与 startNewGame 一致）
const MAIN_ANCHORS = [
  { x: 10, y: 10, label: '玩家英雄' },
  { x: 8, y: 8, label: '玩家城堡' },
  { x: 65, y: 12, label: '敌方城堡1' },
  { x: 12, y: 65, label: '敌方城堡2' },
  { x: 68, y: 65, label: '敌方城堡3' },
  { x: 72, y: 8, label: 'Boss红龙(近似)' },
  { x: 8, y: 72, label: 'Boss巫妖(近似)' },
  { x: 72, y: 72, label: 'Boss魔王(近似)' },
  { x: 40, y: 30, label: '传送门1(近似)' },
  { x: 30, y: 50, label: '传送门2(近似)' },
  { x: 48, y: 67, label: '传送门3(近似)' }
]

// 复刻 startNewGame 的主地图地形预处理
function prepareMainMap() {
  const terrain = generateTerrain(MAP_SIZE, false)
  const forcePassable = (x, y) => { if (terrain[y] && terrain[y][x]) terrain[y][x] = 'grass' }
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      forcePassable(8 + dx, 8 + dy)
      forcePassable(10 + dx, 10 + dy)
    }
  }
  ;[[65,12],[64,12],[66,12],[12,65],[12,64],[12,66],[68,65],[68,64],[68,66]].forEach(([x,y]) => forcePassable(x,y))
  carveCorridor(terrain, { x: 64, y: 12 }, { x: 10, y: 10 }, 'road')
  carveCorridor(terrain, { x: 12, y: 64 }, { x: 10, y: 10 }, 'road')
  carveCorridor(terrain, { x: 68, y: 64 }, { x: 10, y: 10 }, 'road')
  ensureConnectivity(terrain, MAIN_ANCHORS.map(a => ({ x: a.x, y: a.y })))
  ensureAllPassableConnected(terrain, { x: 10, y: 10 })
  return terrain
}

let failures = 0
const fail = (msg) => { console.error(`  ✗ ${msg}`); failures++ }

console.log('='.repeat(70))
console.log('地图可达性 + 地下城迷宫连通性验证（需求5）')
console.log('='.repeat(70))

// ===== 1. 主地图可达性验证 =====
console.log('\n📋 1. 主地图可达性验证（30 次生成）')
console.log('-'.repeat(50))

let minReachableRatio = 1
let anchorFailCount = 0
let minTerrainKinds = Infinity
let minBlockedTiles = Infinity
let minRoadTiles = Infinity
for (let run = 0; run < RUNS; run++) {
  const terrain = prepareMainMap()
  const reachable = reachableCount(terrain, { x: 10, y: 10 })
  const passable = terrain.flat().filter(tile => isPassable(tile)).length
  const ratio = passable > 0 ? reachable / passable : 0
  minReachableRatio = Math.min(minReachableRatio, ratio)
  if (reachable !== passable) fail(`run${run}: 仍有 ${passable - reachable} 个可通行格不可达`)

  const terrainKinds = new Set(terrain.flat()).size
  const blockedTiles = terrain.flat().filter(tile => !isPassable(tile)).length
  const roadTiles = terrain.flat().filter(tile => tile === 'road').length
  minTerrainKinds = Math.min(minTerrainKinds, terrainKinds)
  minBlockedTiles = Math.min(minBlockedTiles, blockedTiles)
  minRoadTiles = Math.min(minRoadTiles, roadTiles)
  if (terrainKinds < 7) fail(`run${run}: 地形种类仅 ${terrainKinds} 种，丰富性不足`)
  if (blockedTiles < MAP_SIZE * MAP_SIZE * 0.08) fail(`run${run}: 障碍格仅 ${blockedTiles}，地形被过度清理`)
  if (roadTiles < MAP_SIZE * 4) fail(`run${run}: 道路格仅 ${roadTiles}，道路网络不足`)

  for (let i = 1; i < MAIN_ANCHORS.length; i++) {
    const path = findPath(terrain, { x: 10, y: 10 }, { x: MAIN_ANCHORS[i].x, y: MAIN_ANCHORS[i].y }, MAP_SIZE * MAP_SIZE)
    if (!path) { fail(`run${run}: ${MAIN_ANCHORS[i].label} 不可达`); anchorFailCount++ }
  }
}
console.log(`  可通行格最低连通率: ${(minReachableRatio * 100).toFixed(1)}% ${minReachableRatio === 1 ? '✓' : '✗'}`)
console.log(`  锚点不可达次数: ${anchorFailCount} ${anchorFailCount === 0 ? '✓' : '✗'}`)
console.log(`  最少地形种类: ${minTerrainKinds}，最少障碍格: ${minBlockedTiles}`)
console.log(`  最少道路格: ${minRoadTiles} ${minRoadTiles >= MAP_SIZE * 4 ? '✓' : '✗'}`)

// ===== 2. 地下城迷宫连通性验证 =====
console.log('\n📋 2. 地下城迷宫连通性验证（generateDungeonMaze）')
console.log('-'.repeat(50))

const DUNGEON_SIZE = 30
const entryRoom = { center: { x: 15, y: 15 }, radius: 2, label: 'entry' }
const chestRoom = { center: { x: 25, y: 25 }, radius: 2, label: 'chest' }
const bossRoom = { center: { x: 15, y: 4 }, radius: 2, label: 'boss' }

let dungeonFail = 0
let minDeadEnds = Infinity
let minJunctions = Infinity
let minDungeonWalls = Infinity
for (let run = 0; run < 10; run++) {
  const seed = 3.1 + run * 1.7
  const fixedRooms = [entryRoom, chestRoom, ...(run % 3 === 0 ? [bossRoom] : [])]
  const terrain = generateDungeonMaze(DUNGEON_SIZE, seed, fixedRooms)
  let deadEnds = 0
  let junctions = 0
  let walls = 0
  for (let y = 1; y < DUNGEON_SIZE - 1; y++) {
    for (let x = 1; x < DUNGEON_SIZE - 1; x++) {
      if (!isPassable(terrain[y][x])) {
        walls++
        continue
      }
      const exits = [[1,0],[-1,0],[0,1],[0,-1]]
        .filter(([dx, dy]) => isPassable(terrain[y + dy][x + dx])).length
      if (exits === 1) deadEnds++
      if (exits >= 3) junctions++
    }
  }
  minDeadEnds = Math.min(minDeadEnds, deadEnds)
  minJunctions = Math.min(minJunctions, junctions)
  minDungeonWalls = Math.min(minDungeonWalls, walls)
  if (deadEnds < 4) { fail(`dungeon run${run}: 死胡同仅 ${deadEnds} 个，迷宫过于简单`); dungeonFail++ }
  if (junctions < 20) { fail(`dungeon run${run}: 岔路仅 ${junctions} 个，迷宫分支不足`); dungeonFail++ }
  if (walls < DUNGEON_SIZE * DUNGEON_SIZE * 0.25) { fail(`dungeon run${run}: 石壁仅 ${walls} 格，地下城过于空旷`); dungeonFail++ }

  // 入口格可通行
  if (!isPassable(terrain[entryRoom.center.y]?.[entryRoom.center.x])) {
    fail(`dungeon run${run}: 入口格不可通行`); dungeonFail++
  }
  // 入口 → 宝箱 可达
  const pathChest = findPath(terrain, entryRoom.center, chestRoom.center, DUNGEON_SIZE * DUNGEON_SIZE)
  if (!pathChest) { fail(`dungeon run${run}: 入口→宝箱不可达`); dungeonFail++ }
  // 入口 → Boss 可达（仅 run%3===0）
  if (run % 3 === 0) {
    const pathBoss = findPath(terrain, entryRoom.center, bossRoom.center, DUNGEON_SIZE * DUNGEON_SIZE)
    if (!pathBoss) { fail(`dungeon run${run}: 入口→Boss不可达`); dungeonFail++ }
  }
  // 入口落点：findNearestPassable 入口附近 15 格内必有可通行落点（需求3 根因A）
  const occupied = new Set([`${chestRoom.center.x}-${chestRoom.center.y}`]) // 模拟宝箱占位
  const arrival = findNearestPassable(terrain, entryRoom.center, 15, occupied)
  if (!arrival) { fail(`dungeon run${run}: 入口附近 15 格无可通行落点（需求3根因A）`); dungeonFail++ }
}
console.log(`  地下城问题数: ${dungeonFail} ${dungeonFail === 0 ? '✓' : '✗'}`)
console.log(`  最少死胡同/岔路/石壁: ${minDeadEnds}/${minJunctions}/${minDungeonWalls}`)

// ===== 3. forest 障碍验证（需求7）=====
console.log('\n📋 3. forest 不可穿越验证（需求7）')
console.log('-'.repeat(50))
const testTerrain = prepareMainMap()
let forestBlocked = true
let forestCount = 0
for (let y = 0; y < MAP_SIZE; y++) {
  for (let x = 0; x < MAP_SIZE; x++) {
    if (testTerrain[y][x] === 'forest') {
      forestCount++
      if (isPassable(testTerrain[y][x])) forestBlocked = false
    }
  }
}
if (!forestBlocked) fail('forest 地形仍可通行（应不可穿越）')
console.log(`  forest 格子数: ${forestCount}，不可通行: ${forestBlocked ? '✓' : '✗'}`)

// ===== 4. 单位占位寻路验证 =====
console.log('\n📋 4. 单位占位不可穿越验证')
console.log('-'.repeat(50))
const openTerrain = Array.from({ length: 7 }, () => Array.from({ length: 7 }, () => 'grass'))
const occupiedUnit = new Set(['3-3'])
const detourPath = findPath(openTerrain, { x: 1, y: 3 }, { x: 5, y: 3 }, 49, occupiedUnit)
if (!detourPath || detourPath.some(pos => occupiedUnit.has(`${pos.x}-${pos.y}`))) {
  fail('寻路经过了单位占用格')
}
console.log(`  绕开单位占位格: ${detourPath && !detourPath.some(pos => occupiedUnit.has(`${pos.x}-${pos.y}`)) ? '✓' : '✗'}`)

// ===== 5. 可拾取实体穿越验证 =====
console.log('\n📋 5. 资源与宝箱不阻断寻路')
console.log('-'.repeat(50))
const collectibleEntities = [
  { id: 'resource', type: 'resource', position: { x: 2, y: 3 }, data: {} },
  { id: 'chest', type: 'chest', position: { x: 3, y: 3 }, data: {} }
]
const collectibleBlockers = new Set(
  collectibleEntities.filter(blocksPathTraversal).map(entity => `${entity.position.x}-${entity.position.y}`)
)
const collectiblePath = findPath(openTerrain, { x: 1, y: 3 }, { x: 5, y: 3 }, 49, collectibleBlockers)
const crossesCollectibles = collectiblePath?.some(pos => pos.x === 2 && pos.y === 3)
  && collectiblePath.some(pos => pos.x === 3 && pos.y === 3)
if (!crossesCollectibles) fail('寻路没有穿过路线上的资源点与宝箱')
console.log(`  可穿过资源点和宝箱: ${crossesCollectibles ? '✓' : '✗'}`)

// ===== 总结 =====
console.log('\n' + '='.repeat(70))
const allOk = failures === 0
console.log(`总结：${allOk ? '✓ 全部验证通过' : `✗ ${failures} 项验证失败`}`)
console.log('='.repeat(70))
process.exit(allOk ? 0 : 1)
