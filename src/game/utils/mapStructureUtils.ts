// 地图结构工具：房间/走廊/enclosure/连通性修复/地下城迷宫
// 纯函数模块，无 Zustand 依赖。单向 import terrainUtils（避免循环依赖）。
// terrainUtils 不反向 import 本模块；地下城迷宫由 initialState/generateDungeons 直接调用。

import { isPassable, type TerrainType } from './terrainUtils'

type Pos = { x: number; y: number }

export interface RoomDef {
  center: Pos
  radius: number
  label?: string
}

// 挖矩形房间，center 居中，半径 radius（即 (2r+1)×(2r+1)），全部设为 floor
export function carveRoom(
  terrain: TerrainType[][],
  center: Pos,
  radius: number,
  floor: TerrainType = 'grass'
): void {
  const size = terrain.length
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const x = center.x + dx
      const y = center.y + dy
      if (x < 0 || x >= size || y < 0 || y >= size) continue
      terrain[y][x] = floor
    }
  }
}

// L 形走廊（先 x 后 y），返回走廊格子列表（含 from 和 to）
// 与 gameStore.startNewGame 中的 carveCorridor 行为一致，抽出为共享工具
export function carveCorridor(
  terrain: TerrainType[][],
  from: Pos,
  to: Pos,
  floor: TerrainType = 'road'
): Pos[] {
  const cells: Pos[] = []
  let x = from.x
  let y = from.y
  while (x !== to.x) {
    cells.push({ x, y })
    terrain[y][x] = floor
    x += Math.sign(to.x - x)
  }
  while (y !== to.y) {
    cells.push({ x, y })
    terrain[y][x] = floor
    y += Math.sign(to.y - y)
  }
  cells.push({ x: to.x, y: to.y })
  terrain[to.y][to.x] = floor
  return cells
}

// 围 enclosure：center 周围 radius 的正方形外圈设为 wall，内部设为 floor，留一个入口
// entranceSide: 入口所在边。返回入口坐标；若 center 太靠边无法围则返回 null
export function buildEnclosure(
  terrain: TerrainType[][],
  center: Pos,
  radius: number,
  entranceSide: 'north' | 'south' | 'east' | 'west' = 'south',
  wall: TerrainType = 'mountain',
  floor: TerrainType = 'grass'
): { entrance: Pos } | null {
  const size = terrain.length
  const minX = center.x - radius
  const maxX = center.x + radius
  const minY = center.y - radius
  const maxY = center.y + radius
  if (minX < 0 || maxX >= size || minY < 0 || maxY >= size) return null

  // 内部先铺 floor
  for (let y = minY + 1; y <= maxY - 1; y++) {
    for (let x = minX + 1; x <= maxX - 1; x++) {
      terrain[y][x] = floor
    }
  }
  // 外圈设为 wall
  for (let x = minX; x <= maxX; x++) {
    terrain[minY][x] = wall
    terrain[maxY][x] = wall
  }
  for (let y = minY; y <= maxY; y++) {
    terrain[y][minX] = wall
    terrain[y][maxX] = wall
  }
  // 入口：对应边的中点
  let entrance: Pos
  if (entranceSide === 'north') entrance = { x: center.x, y: minY }
  else if (entranceSide === 'south') entrance = { x: center.x, y: maxY }
  else if (entranceSide === 'west') entrance = { x: minX, y: center.y }
  else entrance = { x: maxX, y: center.y }
  terrain[entrance.y][entrance.x] = floor
  return { entrance }
}

// 在 terrain 上找离 start 最近且在 reachableSet 中的格子（BFS 逐层，可穿过障碍）
// 用于连通性修复：把孤岛 anchor 连回主连通区
function findNearestReachable(
  terrain: TerrainType[][],
  start: Pos,
  reachableSet: Set<string>
): Pos | null {
  const size = terrain.length
  const visited = new Set<string>([`${start.x}-${start.y}`])
  const q: Pos[] = [start]
  while (q.length) {
    const cur = q.shift()!
    if (reachableSet.has(`${cur.x}-${cur.y}`)) return cur
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cur.x + dx
      const ny = cur.y + dy
      if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue
      const k = `${nx}-${ny}`
      if (visited.has(k)) continue
      visited.add(k)
      // 走廊挖掘可穿过障碍，所以都加入队列（不检查 isPassable）
      q.push({ x: nx, y: ny })
    }
  }
  return null
}

// 连通性修复：BFS 从 anchors[0] 出发计算可达集，对每个不可达 anchor 挖 L 走廊到最近可达格
// 返回是否全部连通。maxIterations 防止极端死循环
export function ensureConnectivity(
  terrain: TerrainType[][],
  anchors: Pos[],
  maxIterations = 50
): boolean {
  if (anchors.length === 0) return true
  const size = terrain.length
  const reachable = new Set<string>()

  const bfsFrom = (start: Pos) => {
    reachable.clear()
    const q: Pos[] = [start]
    reachable.add(`${start.x}-${start.y}`)
    while (q.length) {
      const cur = q.shift()!
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cur.x + dx
        const ny = cur.y + dy
        if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue
        const k = `${nx}-${ny}`
        if (reachable.has(k)) continue
        if (!isPassable(terrain[ny][nx])) continue
        reachable.add(k)
        q.push({ x: nx, y: ny })
      }
    }
  }

  // 确保 anchor 本身可通行（否则强制挖开为 road）
  anchors.forEach(a => {
    if (!isPassable(terrain[a.y]?.[a.x])) {
      terrain[a.y][a.x] = 'road'
    }
  })

  bfsFrom(anchors[0])
  for (let iter = 0; iter < maxIterations; iter++) {
    let allReachable = true
    for (let i = 1; i < anchors.length; i++) {
      if (!reachable.has(`${anchors[i].x}-${anchors[i].y}`)) {
        allReachable = false
        const target = findNearestReachable(terrain, anchors[i], reachable)
        if (target) {
          carveCorridor(terrain, anchors[i], target, 'road')
          bfsFrom(anchors[0])
        }
      }
    }
    if (allReachable) return true
  }
  return false
}

// 将所有可通行格合并到 start 所在的连通区。只在不同连通分量之间开最短走廊，
// 保留森林、山脉和水域主体，避免用大面积铺路换取可达性。
export function ensureAllPassableConnected(
  terrain: TerrainType[][],
  start: Pos,
  maxIterations = terrain.length * terrain.length
): boolean {
  const size = terrain.length
  if (size === 0 || start.x < 0 || start.x >= size || start.y < 0 || start.y >= size) return false
  if (!isPassable(terrain[start.y]?.[start.x])) terrain[start.y][start.x] = 'road'

  const reachable = new Set<string>()
  const rebuildReachable = () => {
    reachable.clear()
    const queue: Pos[] = [start]
    reachable.add(`${start.x}-${start.y}`)
    for (let head = 0; head < queue.length; head++) {
      const cur = queue[head]
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cur.x + dx
        const ny = cur.y + dy
        if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue
        const key = `${nx}-${ny}`
        if (reachable.has(key) || !isPassable(terrain[ny][nx])) continue
        reachable.add(key)
        queue.push({ x: nx, y: ny })
      }
    }
  }

  rebuildReachable()
  for (let iteration = 0; iteration < maxIterations; iteration++) {
    let isolated: Pos | null = null
    for (let y = 0; y < size && !isolated; y++) {
      for (let x = 0; x < size; x++) {
        if (isPassable(terrain[y][x]) && !reachable.has(`${x}-${y}`)) {
          isolated = { x, y }
          break
        }
      }
    }
    if (!isolated) return true

    const target = findNearestReachable(terrain, isolated, reachable)
    if (!target) return false
    carveCorridor(terrain, isolated, target, 'road')
    rebuildReachable()
  }
  return false
}

// 房间+走廊迷宫生成（替代地下城纯噪声）
// fixedRooms: 强制必须存在的房间（如入口房/宝箱房/Boss房），floor 为 'cave'
export function generateDungeonMaze(
  size: number,
  seed: number,
  fixedRooms: RoomDef[],
  floor: 'cave' | 'crypt' = 'cave'
): TerrainType[][] {
  const terrain: TerrainType[][] = []
  for (let y = 0; y < size; y++) {
    terrain[y] = []
    for (let x = 0; x < size; x++) {
      terrain[y][x] = 'mountain' // 全石壁
    }
  }

  // 基于种子 的确定性伪随机
  let rngState = Math.floor(seed * 9301 + 49297) % 233280
  if (rngState <= 0) rngState = 1
  const rng = () => {
    rngState = (rngState * 9301 + 49297) % 233280
    return rngState / 233280
  }

  // 深度优先回溯生成一格宽的主迷宫。与顺序连接房间相比，会自然产生岔路、回头路和死胡同。
  const visited = new Set<string>()
  const start = { x: 1, y: 1 }
  const stack: Pos[] = [start]
  visited.add(`${start.x}-${start.y}`)
  terrain[start.y][start.x] = floor
  while (stack.length) {
    const current = stack[stack.length - 1]
    const candidates = [
      { x: current.x + 2, y: current.y, wallX: current.x + 1, wallY: current.y },
      { x: current.x - 2, y: current.y, wallX: current.x - 1, wallY: current.y },
      { x: current.x, y: current.y + 2, wallX: current.x, wallY: current.y + 1 },
      { x: current.x, y: current.y - 2, wallX: current.x, wallY: current.y - 1 }
    ].filter(next =>
      next.x > 0 && next.x < size - 1 && next.y > 0 && next.y < size - 1 &&
      !visited.has(`${next.x}-${next.y}`)
    )
    if (!candidates.length) {
      stack.pop()
      continue
    }
    const next = candidates[Math.floor(rng() * candidates.length)]
    terrain[next.wallY][next.wallX] = floor
    terrain[next.y][next.x] = floor
    visited.add(`${next.x}-${next.y}`)
    stack.push({ x: next.x, y: next.y })
  }

  // 打开少量环路，避免完美迷宫只有唯一解，同时保留路径选择压力。
  const loopCount = Math.max(8, Math.floor(size * 0.35))
  for (let i = 0; i < loopCount; i++) {
    for (let attempt = 0; attempt < 30; attempt++) {
      const x = 2 + Math.floor(rng() * (size - 4))
      const y = 2 + Math.floor(rng() * (size - 4))
      if (isPassable(terrain[y][x])) continue
      const horizontal = isPassable(terrain[y][x - 1]) && isPassable(terrain[y][x + 1])
      const vertical = isPassable(terrain[y - 1][x]) && isPassable(terrain[y + 1][x])
      if (!horizontal && !vertical) continue
      terrain[y][x] = floor
      break
    }
  }

  const rooms: RoomDef[] = [...fixedRooms]
  fixedRooms.forEach(room => carveRoom(terrain, room.center, room.radius, floor))

  // 更多但更紧凑的侧室，让战利品、怪物和道路有明显空间层次。
  const extraCount = 6 + Math.floor(rng() * 4)
  for (let i = 0; i < extraCount; i++) {
    for (let tries = 0; tries < 45; tries++) {
      const radius = 1 + Math.floor(rng() * 2)
      const cx = radius + 1 + Math.floor(rng() * (size - 2 * radius - 2))
      const cy = radius + 1 + Math.floor(rng() * (size - 2 * radius - 2))
      const overlap = rooms.some(r => {
        const d = Math.max(Math.abs(r.center.x - cx), Math.abs(r.center.y - cy))
        return d < r.radius + radius
      })
      if (overlap) continue
      rooms.push({ center: { x: cx, y: cy }, radius })
      carveRoom(terrain, { x: cx, y: cy }, radius, floor)
      break
    }
  }

  // 兜底连通性修复：保证所有房间中心互相可达
  ensureConnectivity(terrain, rooms.map(r => r.center))

  // 可通行装饰地块不会截断迷宫，但会让矿坑、墓穴与魂渊的地表不再完全一致。
  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      if (terrain[y][x] === floor && rng() > 0.93) terrain[y][x] = 'stone'
    }
  }

  return terrain
}
