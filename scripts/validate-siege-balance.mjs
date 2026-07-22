import { createSiegeStructures } from '../src/stores/battle/battlefieldRules.ts'
import { calculateSiegeStructureDamage } from '../src/stores/battle/siegeDamageRules.ts'
import { createEnemyCastle, createInitialCastle, createNeutralCastle } from '../src/stores/game/initialState.ts'

let failures = 0
const check = (condition, message) => {
  if (condition) console.log(`  ✓ ${message}`)
  else {
    console.error(`  ✗ ${message}`)
    failures++
  }
}

console.log('攻城结构伤害与耐久验证')

const structure = {
  id: 'gate_test',
  type: 'gate',
  position: { x: 1, y: 1 },
  hp: 1_000,
  maxHp: 1_000,
  defense: 0,
  destroyed: false
}
const ordinaryUnit = {
  unitType: 'Pikeman',
  attack: 100,
  count: 1,
  isHero: false
}
const siegeWeapon = {
  unitType: 'siege_catapult',
  attack: 100,
  count: 1,
  isHero: false
}

const ordinaryResult = calculateSiegeStructureDamage(ordinaryUnit, structure)
const siegeResult = calculateSiegeStructureDamage(siegeWeapon, structure)
check(ordinaryResult.damage === 10 && !ordinaryResult.isSiegeWeapon, '普通单位攻击城墙/城门减少 90% 实际伤害')
check(siegeResult.damage === 200 && siegeResult.isSiegeWeapon, '攻城武器不受 90% 减伤并保留双倍结构伤害')

const playerCastle = createInitialCastle()
const enemyCastle = createEnemyCastle('enemy_castle_test', 'enemy_1', 1, 1)
const neutralCastles = [1, 2, 3].map(difficulty => createNeutralCastle(`neutral_${difficulty}`, difficulty, 1, difficulty))
check(playerCastle.wallHp === 1_000 && playerCastle.maxWallHp === 1_000, '玩家城堡耐久提高到原来的 10 倍')
check(enemyCastle.wallHp === 2_000 && enemyCastle.maxWallHp === 2_000, '敌对城堡耐久提高到原来的 10 倍')
check(neutralCastles.map(castle => castle.maxWallHp).join(',') === '1200,1600,2000', '各难度中立城堡耐久提高到原来的 10 倍')

const structures = createSiegeStructures(playerCastle, 'enemy')
const gate = structures.find(candidate => candidate.type === 'gate')
const wall = structures.find(candidate => candidate.type === 'wall')
check(gate?.maxHp === 1_000 && wall?.maxHp === 200, '战场城门和城墙结构耐久均提高到原来的 10 倍')
check(gate?.defense === 2, '耐久提高后结构防御等级保持原成长比例')

let seed = 20260723
const random = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0
  return seed / 0x100000000
}
const ordinarySamples = []
const siegeSamples = []
for (let index = 0; index < 10_000; index++) {
  const attack = 5 + Math.floor(random() * 46)
  const count = 1 + Math.floor(random() * 30)
  const defense = 1 + Math.floor(random() * 10)
  const sampledStructure = { ...structure, defense }
  ordinarySamples.push(calculateSiegeStructureDamage({ ...ordinaryUnit, attack, count }, sampledStructure).damage)
  siegeSamples.push(calculateSiegeStructureDamage({ ...siegeWeapon, attack, count }, sampledStructure).damage)
}
const percentile = (values, ratio) => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor((sorted.length - 1) * ratio)]
}
console.log(`  普通单位伤害 P10/P50/P90: ${percentile(ordinarySamples, 0.1)}/${percentile(ordinarySamples, 0.5)}/${percentile(ordinarySamples, 0.9)}`)
console.log(`  攻城武器伤害 P10/P50/P90: ${percentile(siegeSamples, 0.1)}/${percentile(siegeSamples, 0.5)}/${percentile(siegeSamples, 0.9)}`)

process.exit(failures === 0 ? 0 : 1)
