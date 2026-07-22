import { UNIT_CONFIGS } from '../src/game/config/units.ts'
import { createDebugCheatActions } from '../src/stores/game/debugCheatActions.ts'

let failures = 0
const check = (condition, message) => {
  if (condition) console.log(`  ✓ ${message}`)
  else {
    console.error(`  ✗ ${message}`)
    failures++
  }
}

let state = {
  heroes: [{
    id: 'hero_1',
    factionId: 'player',
    hp: 100,
    maxHp: 100,
    attributes: { attack: 10, defense: 5 }
  }],
  resources: { gold: 50, wood: 0, ore: 0, gems: 0, sulfur: 0, mercury: 0, food: 0 },
  mapSize: 3,
  dungeons: [{
    id: 'debug_dungeon',
    name: '测试地下城',
    size: 2,
    entryPosition: { x: 0, y: 0 },
    returnPosition: { x: 0, y: 0 },
    entities: [],
    cleared: false
  }],
  exploredTiles: { main: ['0-0'] },
  storyFlags: {}
}
const set = patch => {
  state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) }
}
const get = () => state
const { executeDebugCheat } = createDebugCheatActions(set, get)

console.log('调试秘籍与 Boss 生命验证')

check(executeDebugCheat('  SUPERPOWER   ON  '), '秘籍输入忽略大小写和多余空格')
const protagonist = state.heroes[0]
check(
  protagonist.hp === 99_999 && protagonist.maxHp === 99_999 &&
    protagonist.attributes.attack === 99_999 && protagonist.attributes.defense === 999,
  'superpower on 将主角攻防与生命设为指定数值'
)
check(executeDebugCheat('superpower on'), '重复开启超级力量不会覆盖原始属性备份')
check(executeDebugCheat('superpower off'), 'superpower off 可正常识别')
check(
  state.heroes[0].hp === 100 && state.heroes[0].maxHp === 100 &&
    state.heroes[0].attributes.attack === 10 && state.heroes[0].attributes.defense === 5,
  'superpower off 精确恢复开启前的攻防与血量'
)
check(!Object.keys(state.storyFlags).some(key => key.startsWith('_debugSuperpower')), '关闭后清除超级力量备份')

executeDebugCheat('givememoregold')
executeDebugCheat('givememoregold')
check(state.resources.gold === 200_050, 'givememoregold 每次增加 100000 金币')

check(executeDebugCheat('mist rolls away'), 'mist rolls away 可正常识别')
check(state.exploredTiles.main.length === 9, '主地图战争迷雾全部消失')
check(state.exploredTiles.debug_dungeon.length === 4, '地下城战争迷雾全部消失')

check(UNIT_CONFIGS.BossRedDragon.hp === 8_000, '赤焰龙皇生命提升 10 倍')
check(UNIT_CONFIGS.BossLichKing.hp === 7_000, '巫妖之王生命提升 10 倍')
check(UNIT_CONFIGS.BossDemonLord.hp === 9_000, '深渊魔王生命提升 10 倍')
check(UNIT_CONFIGS.BossEmperorSoul.hp === 12_000, '帝王魂魄生命提升 10 倍')

process.exit(failures === 0 ? 0 : 1)
