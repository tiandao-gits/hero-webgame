import { deriveBattleRegion } from '../src/game/utils/battleEnvironmentRules.ts'
import { getCastlesForMapLayer, getHeroesForMapLayer } from '../src/game/utils/mapLayerRules.ts'
import { generateFieldObstacles } from '../src/stores/battle/battlefieldRules.ts'

let failures = 0
const check = (condition, message) => {
  if (condition) console.log(`  ✓ ${message}`)
  else { console.error(`  ✗ ${message}`); failures++ }
}

console.log('地图层隔离与战斗环境验证')
const heroes = [
  { id: 'player', factionId: 'player', position: { x: 5, y: 5 } },
  { id: 'ground_enemy', factionId: 'enemy_1', position: { x: 5, y: 5 } }
]
const castles = [{ id: 'ground_castle', position: { x: 5, y: 5 } }]
check(getHeroesForMapLayer(heroes, 'dungeon', 'player').map(hero => hero.id).join() === 'player', '地下城只暴露进入地下城的英雄')
check(getCastlesForMapLayer(castles, 'dungeon').length === 0, '地下城不能命中地面城堡')
check(getHeroesForMapLayer(heroes, 'main', 'player').length === 2, '返回地面后恢复全部地面英雄')
check(getCastlesForMapLayer(castles, 'main').length === 1, '返回地面后恢复城堡')

const terrain = [['grass', 'forest'], ['desert', 'snow']]
check(deriveBattleRegion('main', null, terrain, { x: 0, y: 1 }) === 'desert', '地面战斗使用地表区域')
check(deriveBattleRegion('dungeon', 'dungeon_1', terrain, { x: 0, y: 0 }) === 'cave', '矿坑和魂渊使用洞穴战场')
check(deriveBattleRegion('dungeon', 'dungeon_2', terrain, { x: 0, y: 0 }) === 'crypt', '古墓使用墓穴战场')

const dungeonKinds = new Set(['stalagmite', 'crystal', 'bones', 'pillar', 'web', 'rock'])
const groundOnlyKinds = new Set(['tree', 'bush', 'stump', 'log'])
let caveDistinct = true
let cryptDistinct = true
for (let run = 0; run < 30; run++) {
  caveDistinct &&= generateFieldObstacles('cave').every(obstacle => dungeonKinds.has(obstacle.kind) && !groundOnlyKinds.has(obstacle.kind))
  cryptDistinct &&= generateFieldObstacles('crypt').every(obstacle => dungeonKinds.has(obstacle.kind) && !groundOnlyKinds.has(obstacle.kind))
}
check(caveDistinct, '洞穴战场只生成地下专属障碍')
check(cryptDistinct, '墓穴战场只生成地下专属障碍')

process.exit(failures === 0 ? 0 : 1)
