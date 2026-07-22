import {
  canAttackWorldCastle,
  canAttackWorldHero,
  getFactionName
} from '../src/game/utils/diplomacyRules.ts'

const attacker = { id: 'hero_player', factionId: 'player' }
const defender = { id: 'hero_other', factionId: 'other' }
const foreignCastle = { id: 'castle_other', owner: 'enemy', factionId: 'other' }
const neutralCastle = { id: 'castle_neutral', owner: 'neutral', factionId: 'neutral' }

const makeFactions = status => [
  { id: 'player', name: '玩家', diplomacyStatus: { other: status } },
  { id: 'other', name: '北境联盟', diplomacyStatus: { player: status } }
]

let failures = 0
const check = (condition, message) => {
  if (condition) console.log(`  ✓ ${message}`)
  else { console.error(`  ✗ ${message}`); failures++ }
}

console.log('大地图外交攻击准入验证')
check(!canAttackWorldHero(makeFactions('peace'), attacker, defender), '和平状态不能攻击其他势力英雄')
check(!canAttackWorldHero(makeFactions('alliance'), attacker, defender), '同盟状态不能攻击其他势力英雄')
check(canAttackWorldHero(makeFactions('war'), attacker, defender), '宣战后可以攻击其他势力英雄')
check(!canAttackWorldCastle(makeFactions('peace'), attacker, foreignCastle), '和平状态不能攻击其他势力城堡')
check(!canAttackWorldCastle(makeFactions('alliance'), attacker, foreignCastle), '同盟状态不能攻击其他势力城堡')
check(canAttackWorldCastle(makeFactions('war'), attacker, foreignCastle), '宣战后可以攻击其他势力城堡')
check(canAttackWorldCastle(makeFactions('peace'), attacker, neutralCastle), '中立城堡保留中立占领规则')
check(getFactionName(makeFactions('peace'), 'other') === '北境联盟', '英雄信息可解析具体势力名称')

process.exit(failures === 0 ? 0 : 1)
