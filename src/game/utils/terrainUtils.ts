// 地形生成与寻路工具：供 gameStore（路径移动/地图生成）和 GameMap（渲染）共用，保证一致

export type TerrainType =
  | 'grass' | 'forest' | 'mountain' | 'road' | 'water' | 'stone' | 'valley' | 'cave' | 'crypt' | 'desert' | 'snow'

// 不可通行的地形（英雄无法踩踏）
export const BLOCKED_TERRAINS: TerrainType[] = ['mountain', 'water']

export function isPassable(terrain: TerrainType | undefined): boolean {
  if (!terrain) return false
  return !BLOCKED_TERRAINS.includes(terrain)
}

// 伪随机：基于坐标的稳定随机数 [0,1)
function rand2(x: number, y: number, seed = 0): number {
  const v = Math.sin(x * 12.9898 + y * 78.233 + seed * 37.719) * 43758.5453
  return v - Math.floor(v)
}

// 平滑噪声（多频叠加），输出 [-1,1]
function smoothNoise(x: number, y: number, seed = 0): number {
  const n1 = Math.sin(x * 0.12 + y * 0.07 + seed) * Math.cos(y * 0.11 - x * 0.05)
  const n2 = Math.sin(x * 0.06 - y * 0.09 + seed * 1.7) * 0.5
  const n3 = Math.cos(x * 0.21 + y * 0.18 + seed * 0.5) * 0.25
  return Math.max(-1, Math.min(1, n1 + n2 + n3))
}

/**
 * 生成地形图。主地图使用更复杂的多地形（含沙漠/雪地），地下城使用洞穴风格。
 * 主地图保证整体可通行（山区/水域成片但不会完全封死路径）。
 */
export function generateTerrain(
  size: number,
  isDungeon: boolean,
  dungeonId?: string
): TerrainType[][] {
  const map: TerrainType[][] = []
  const seed = isDungeon ? (dungeonId === 'dungeon_2' ? 7.3 : 3.1) : 0

  for (let y = 0; y < size; y++) {
    map[y] = []
    for (let x = 0; x < size; x++) {
      if (isDungeon) {
        const noise = smoothNoise(x, y, seed)
        const r = rand2(x, y, seed)
        if (noise > 0.55) {
          map[y][x] = 'mountain' // 石壁
        } else if (r > 0.94) {
          map[y][x] = 'stone'
        } else if (r > 0.88) {
          map[y][x] = 'water' // 地下水
        } else {
          map[y][x] = dungeonId === 'dungeon_2' ? 'crypt' : 'cave'
        }
      } else {
        const noise = smoothNoise(x, y, seed)
        const r = rand2(x, y, seed)
        // 区域划分：让地形成片更真实
        const regionX = Math.floor(x / 20)
        const regionY = Math.floor(y / 20)
        const regionBias = (regionX + regionY) % 4

        let t: TerrainType = 'grass'
        if (regionBias === 0) {
          // 北西：森林+草地
          if (noise > 0.5) t = 'forest'
          else if (noise > 0.2) t = 'valley'
          else t = 'grass'
        } else if (regionBias === 1) {
          // 北东：沙漠+石
          if (noise > 0.55) t = 'stone'
          else if (noise > 0.15) t = 'desert'
          else t = 'grass'
        } else if (regionBias === 2) {
          // 南西：山脉+水
          if (noise > 0.45) t = 'mountain'
          else if (noise < -0.4) t = 'water'
          else t = 'valley'
        } else {
          // 南东：雪地+森林
          if (noise > 0.5) t = 'snow'
          else if (noise > 0.1) t = 'forest'
          else t = 'grass'
        }

        // 道路网（贯穿地图）
        if ((x % 12 === 0 || y % 12 === 0) && r > 0.6 && t !== 'mountain' && t !== 'water') {
          t = 'road'
        }
        // 随机点缀岩石
        if (r > 0.97 && t === 'grass') t = 'stone'

        map[y][x] = t
      }
    }
  }

  // 主地图：保证边缘一圈可通行（避免英雄出生在角落被卡），并降低阻挡密度
  if (!isDungeon) {
    for (let i = 0; i < size; i++) {
      if (map[0][i] === 'mountain' || map[0][i] === 'water') map[0][i] = 'valley'
      if (map[size - 1][i] === 'mountain' || map[size - 1][i] === 'water') map[size - 1][i] = 'valley'
      if (map[i][0] === 'mountain' || map[i][0] === 'water') map[i][0] = 'valley'
      if (map[i][size - 1] === 'mountain' || map[i][size - 1] === 'water') map[i][size - 1] = 'valley'
    }
  }

  return map
}

// BFS 寻路：从 from 到 to，避开不可通行格子，返回路径（不含起点，含终点）。找不到返回 null
export function findPath(
  terrain: TerrainType[][],
  from: { x: number; y: number },
  to: { x: number; y: number },
  maxSteps = 2000,
  blocked?: ReadonlySet<string>
): { x: number; y: number }[] | null {
  const size = terrain.length
  if (to.x < 0 || to.x >= size || to.y < 0 || to.y >= size) return null
  if (from.x === to.x && from.y === to.y) return []
  // 终点若不可通行，则取终点附近最近的可通行格作为实际终点
  let goal = to
  if (!isPassable(terrain[to.y]?.[to.x])) {
    let best: { x: number; y: number } | null = null
    let bestD = Infinity
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue
        const nx = to.x + dx
        const ny = to.y + dy
        if (nx >= 0 && nx < size && ny >= 0 && ny < size && isPassable(terrain[ny][nx])) {
          const d = Math.abs(nx - from.x) + Math.abs(ny - from.y)
          if (d < bestD) {
            bestD = d
            best = { x: nx, y: ny }
          }
        }
      }
    }
    if (!best) return null
    goal = best
  }

  const total = size * size
  const key = (x: number, y: number) => y * size + x
  const visited = new Uint8Array(total)
  const prev = new Int32Array(total).fill(-1)
  // 预分配队列容量并用头指针 qHead 替代 shift()，出队从 O(n) 降为 O(1)
  const queue = new Int32Array(total)
  let qHead = 0, qTail = 0
  const startKey = key(from.x, from.y)
  queue[qTail++] = startKey
  visited[startKey] = 1
  let steps = 0
  const dirs = [
    [1, 0], [-1, 0], [0, 1], [0, -1]
  ]
  let found = false
  while (qHead < qTail && steps < maxSteps) {
    const cur = queue[qHead++]
    const cx = cur % size
    const cy = Math.floor(cur / size)
    if (cx === goal.x && cy === goal.y) {
      found = true
      break
    }
    for (const [dx, dy] of dirs) {
      const nx = cx + dx
      const ny = cy + dy
      if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue
      const k = key(nx, ny)
      if (visited[k]) continue
      // 英雄、建筑和地图物体都是真实占位。目标格仍允许被探索，
      // 这样资源拾取/交战等交互可以在路径末端触发，但路径不能穿过它们。
      if (!(nx === goal.x && ny === goal.y) && blocked?.has(`${nx}-${ny}`)) continue
      // 起点已踩，允许探索；非终点目标格必须可通行
      if (!(nx === goal.x && ny === goal.y) && !isPassable(terrain[ny][nx])) continue
      visited[k] = 1
      prev[k] = cur
      queue[qTail++] = k
    }
    steps++
  }

  if (!found) return null

  // 回溯路径
  const path: { x: number; y: number }[] = []
  let cur = key(goal.x, goal.y)
  while (cur !== startKey && cur !== -1) {
    const cx = cur % size
    const cy = Math.floor(cur / size)
    path.push({ x: cx, y: cy })
    cur = prev[cur]
  }
  path.reverse()
  return path
}

// 判断从 start 出发能否到达地图上大部分区域（连通性检查）：BFS 计算可达格子数
export function reachableCount(
  terrain: TerrainType[][],
  start: { x: number; y: number }
): number {
  const size = terrain.length
  const total = size * size
  const key = (x: number, y: number) => y * size + x
  const visited = new Uint8Array(total)
  // 同 findPath：预分配 TypedArray 队列 + 头指针，O(1) 出队
  const queue = new Int32Array(total)
  let qHead = 0, qTail = 0
  const startKey = key(start.x, start.y)
  queue[qTail++] = startKey
  visited[startKey] = 1
  let count = 1
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]]
  while (qHead < qTail) {
    const cur = queue[qHead++]
    const cx = cur % size
    const cy = Math.floor(cur / size)
    for (const [dx, dy] of dirs) {
      const nx = cx + dx
      const ny = cy + dy
      if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue
      const k = key(nx, ny)
      if (visited[k]) continue
      if (!isPassable(terrain[ny][nx])) continue
      visited[k] = 1
      count++
      queue[qTail++] = k
    }
  }
  return count
}

// 在 terrain 上找一个离 center 较近的可通行格子（用于放置实体/英雄）
export function findNearestPassable(
  terrain: TerrainType[][],
  center: { x: number; y: number },
  maxRadius = 15,
  blocked?: ReadonlySet<string>
): { x: number; y: number } | null {
  const size = terrain.length
  const isAvailable = (x: number, y: number) =>
    x >= 0 && x < size && y >= 0 && y < size &&
    isPassable(terrain[y][x]) && !blocked?.has(`${x}-${y}`)
  if (isAvailable(center.x, center.y)) {
    return { x: center.x, y: center.y }
  }
  for (let r = 1; r <= maxRadius; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue
        const nx = center.x + dx
        const ny = center.y + dy
        if (isAvailable(nx, ny)) {
          return { x: nx, y: ny }
        }
      }
    }
  }
  return null
}
