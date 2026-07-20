import { UNIT_CONFIGS } from '../../game/config/units'
import { BATTLE_GRID_HEIGHT, BATTLE_GRID_WIDTH } from '../../game/ai/battle/rules'
import { BattleUnit, Position } from '../../types/game'
import { BattleLog, makeBattleLog } from './battleLog'

export function checkBossEnrage(units: BattleUnit[], logs: BattleLog[]): BattleUnit[] {
  let changed = false
  const nextUnits = units.map(unit => {
    if (!unit.isBoss || unit.enraged || unit.currentHp <= 0 || unit.currentHp > unit.maxHp * 0.5) return unit
    changed = true
    const name = UNIT_CONFIGS[unit.unitType]?.name || unit.unitType
    logs.push(makeBattleLog(`🔥 ${name} 进入狂暴状态！攻击力 +50%，速度 +2！`, 'system'))
    return { ...unit, enraged: true, attack: Math.floor(unit.attack * 1.5), speed: unit.speed + 2 }
  })
  return changed ? nextUnits : units
}

export function bossSummonMinions(units: BattleUnit[], currentTurn: number, blocked: Position[] = []): {
  units: BattleUnit[]
  summoned: boolean
  logMsg: string | null
} {
  const boss = units.find(unit => unit.isBoss && unit.side === 'enemy' && unit.currentHp > 0)
  if (!boss || currentTurn % 2 !== 0 || units.filter(unit => unit.side === 'enemy' && unit.currentHp > 0).length >= 8 || Math.random() > 0.3) {
    return { units, summoned: false, logMsg: null }
  }
  const types = ['Goblin', 'Skeleton', 'Wolf', 'Spider']
  const unitType = types[Math.floor(Math.random() * types.length)]
  const count = 3 + Math.floor(Math.random() * 5)
  const config = UNIT_CONFIGS[unitType] || UNIT_CONFIGS.Goblin
  const occupied = new Set(units.map(unit => `${unit.position.x}-${unit.position.y}`))
  blocked.forEach(position => occupied.add(`${position.x}-${position.y}`))
  let position = null
  for (let dy = -2; dy <= 2 && !position; dy++) {
    for (let dx = -2; dx <= 2 && !position; dx++) {
      const x = boss.position.x + dx
      const y = boss.position.y + dy
      if (x < 0 || x >= BATTLE_GRID_WIDTH || y < 0 || y >= BATTLE_GRID_HEIGHT || Math.abs(dx) + Math.abs(dy) === 0) continue
      if (!occupied.has(`${x}-${y}`)) position = { x, y }
    }
  }
  if (!position) return { units, summoned: false, logMsg: null }
  const minion: BattleUnit = {
    id: `enemy_${unitType}_summon_${Math.random().toString(36).slice(2, 7)}`,
    unitType, count, currentHp: config.hp * count, maxHp: config.hp * count,
    attack: config.attack, defense: config.defense, speed: config.speed,
    position, side: 'enemy', hasMoved: false, hasAttacked: false
  }
  const bossName = UNIT_CONFIGS[boss.unitType]?.name || boss.unitType
  return { units: [...units, minion], summoned: true, logMsg: `召唤！${bossName} 召唤了 ${count} 个 ${config.name || unitType}！` }
}

export function summonRiftMinions(units: BattleUnit[], currentTurn: number, blocked: Position[] = []): {
  units: BattleUnit[]
  summonedId: string | null
  logMsg: string | null
} {
  if (currentTurn % 3 !== 0) return { units, summonedId: null, logMsg: null }
  const mage = units.find(unit => unit.unitType === 'RiftMage' && unit.currentHp > 0
    && (unit.mana || 0) >= 20 && (unit.summonsUsed || 0) < 2)
  if (!mage || units.filter(unit => unit.side === mage.side && unit.currentHp > 0).length >= 9) {
    return { units, summonedId: null, logMsg: null }
  }
  const occupied = new Set(units.map(unit => `${unit.position.x}-${unit.position.y}`))
  blocked.forEach(position => occupied.add(`${position.x}-${position.y}`))
  let position = null
  for (let radius = 1; radius <= 3 && !position; radius++) {
    for (const [dx, dy] of [[radius, 0], [-radius, 0], [0, radius], [0, -radius]]) {
      const x = mage.position.x + dx
      const y = mage.position.y + dy
      if (x >= 0 && x < BATTLE_GRID_WIDTH && y >= 0 && y < BATTLE_GRID_HEIGHT && !occupied.has(`${x}-${y}`)) position = { x, y }
    }
  }
  if (!position) return { units, summonedId: null, logMsg: null }
  const config = UNIT_CONFIGS.Infernal
  const count = 2 + Math.floor(currentTurn / 6)
  const summonedId = `${mage.side}_Infernal_rift_${Math.random().toString(36).slice(2, 7)}`
  const summoned: BattleUnit = {
    id: summonedId, unitType: 'Infernal', count,
    currentHp: config.hp * count, maxHp: config.hp * count,
    attack: config.attack, defense: config.defense, speed: config.speed,
    position, side: mage.side, hasMoved: false, hasAttacked: false
  }
  const updated = units.map(unit => unit.id === mage.id
    ? { ...unit, mana: (unit.mana || 0) - 20, summonsUsed: (unit.summonsUsed || 0) + 1 }
    : unit)
  return { units: [...updated, summoned], summonedId, logMsg: `裂隙召唤！裂隙法师消耗 20 法力召来 ${count} 个炽炎魔。` }
}
