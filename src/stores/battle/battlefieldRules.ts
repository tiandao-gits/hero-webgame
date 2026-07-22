import { BATTLE_GRID_HEIGHT, BATTLE_GRID_WIDTH } from '../../game/ai/battle/rules'
import { BattleObstacle, BattleRegion, BattleUnit, Castle, Position, SiegeStructure } from '../../types/game'

export function generateFieldObstacles(region: BattleRegion, reserved: Position[] = []): BattleObstacle[] {
  const obstacles: BattleObstacle[] = []
  const underground = region === 'cave' || region === 'crypt'
  const count = underground
    ? 9 + Math.floor(Math.random() * 6)
    : 6 + Math.floor(Math.random() * 5)
  const pools: Record<BattleRegion, BattleObstacle['kind'][]> = {
    forest: ['tree', 'tree', 'tree', 'bush', 'log'], grass: ['tree', 'bush', 'bush', 'rock', 'stump'],
    desert: ['rock', 'rock', 'rock', 'stump', 'bush'], mountain: ['rock', 'rock', 'rock', 'stump', 'bush'],
    snow: ['rock', 'stump', 'bush', 'log', 'tree'],
    cave: ['stalagmite', 'stalagmite', 'crystal', 'rock', 'web'],
    crypt: ['bones', 'bones', 'pillar', 'web', 'rock']
  }
  const pool = pools[region] || pools.grass
  const used = new Set(reserved.map(position => `${position.x}-${position.y}`))
  for (let index = 0; index < count; index++) {
    for (let attempt = 0; attempt < 20; attempt++) {
      const x = 1 + Math.floor(Math.random() * (BATTLE_GRID_WIDTH - 2))
      const y = Math.floor(Math.random() * BATTLE_GRID_HEIGHT)
      const key = `${x}-${y}`
      if (used.has(key)) continue
      used.add(key)
      obstacles.push({ position: { x, y }, kind: pool[Math.floor(Math.random() * pool.length)] })
      break
    }
  }
  while (obstacles.length && !hasCrossMapRoute(obstacles)) obstacles.pop()
  return obstacles
}

function hasCrossMapRoute(obstacles: BattleObstacle[]): boolean {
  const blocked = new Set(obstacles.map(obstacle => `${obstacle.position.x}-${obstacle.position.y}`))
  const visited = new Set<string>()
  const queue: Position[] = []
  for (let y = 0; y < BATTLE_GRID_HEIGHT; y++) {
    if (!blocked.has(`0-${y}`)) { queue.push({ x: 0, y }); visited.add(`0-${y}`) }
  }
  for (let head = 0; head < queue.length; head++) {
    const position = queue[head]
    if (position.x === BATTLE_GRID_WIDTH - 1) return true
    for (const next of [
      { x: position.x + 1, y: position.y }, { x: position.x - 1, y: position.y },
      { x: position.x, y: position.y + 1 }, { x: position.x, y: position.y - 1 }
    ]) {
      const key = `${next.x}-${next.y}`
      if (next.x < 0 || next.x >= BATTLE_GRID_WIDTH || next.y < 0 || next.y >= BATTLE_GRID_HEIGHT || blocked.has(key) || visited.has(key)) continue
      visited.add(key); queue.push(next)
    }
  }
  return false
}

export function createSiegeStructures(castle: Castle, _defenderSide: 'player' | 'enemy'): SiegeStructure[] {
  const gateHp = Math.max(500, castle.wallHp)
  const gateMaxHp = Math.max(500, castle.maxWallHp)
  // 耐久扩大 10 倍后，防御等级仍按原比例成长。
  const gateDefense = Math.max(1, Math.floor(castle.maxWallHp / 500))
  const wallHp = Math.max(200, Math.floor(castle.wallHp / 10))
  const wallMaxHp = Math.max(200, Math.floor(castle.maxWallHp / 10))
  const gates: SiegeStructure[] = [4, 5].map(y => ({
    id: `gate_${y}`, type: 'gate' as const, position: { x: 6, y }, hp: gateHp,
    maxHp: gateMaxHp, defense: gateDefense, destroyed: false
  }))
  const walls: SiegeStructure[] = [0, 1, 2, 3, 6, 7, 8].map(y => ({
    id: `wall_${y}`, type: 'wall' as const, position: { x: 6, y }, hp: wallHp,
    maxHp: wallMaxHp, defense: Math.max(0, Math.floor(gateDefense / 2)), destroyed: false
  }))
  return [...gates, ...walls]
}

export function isTilePassable(
  position: Position,
  unit: BattleUnit,
  structures: SiegeStructure[],
  defenderSide: 'player' | 'enemy',
  obstacles: BattleObstacle[] = []
): boolean {
  if (obstacles.some(obstacle => obstacle.position.x === position.x && obstacle.position.y === position.y)) return false
  const structure = structures.find(candidate => candidate.position.x === position.x && candidate.position.y === position.y)
  if (!structure || structure.destroyed) return true
  return structure.type !== 'wall' && unit.side === defenderSide
}

export function computeMovableBFS(
  unit: BattleUnit,
  structures: SiegeStructure[],
  defenderSide: 'player' | 'enemy',
  occupied: Set<string>,
  moveRange: number,
  obstacles: BattleObstacle[] = []
): Position[] {
  const result: Position[] = []
  const visited = new Set([`${unit.position.x}-${unit.position.y}`])
  const queue = [{ position: unit.position, distance: 0 }]
  for (let head = 0; head < queue.length; head++) {
    const current = queue[head]
    if (current.distance >= moveRange) continue
    for (const next of [
      { x: current.position.x + 1, y: current.position.y }, { x: current.position.x - 1, y: current.position.y },
      { x: current.position.x, y: current.position.y + 1 }, { x: current.position.x, y: current.position.y - 1 }
    ]) {
      const key = `${next.x}-${next.y}`
      if (next.x < 0 || next.x >= BATTLE_GRID_WIDTH || next.y < 0 || next.y >= BATTLE_GRID_HEIGHT || visited.has(key) || occupied.has(key)) continue
      if (!isTilePassable(next, unit, structures, defenderSide, obstacles)) continue
      visited.add(key); result.push(next); queue.push({ position: next, distance: current.distance + 1 })
    }
  }
  return result
}

export function checkSiegeWinCondition(units: BattleUnit[], structures: SiegeStructure[], defenderSide: 'player' | 'enemy') {
  const attackerSide = defenderSide === 'player' ? 'enemy' : 'player'
  if (!units.some(unit => unit.side === attackerSide && unit.count > 0)) return 'defender_win' as const
  if (!units.some(unit => unit.side === defenderSide && unit.count > 0)) {
    const gates = structures.filter(structure => structure.type === 'gate')
    if (gates.length && gates.every(gate => gate.destroyed)) return 'attacker_win' as const
  }
  return null
}
