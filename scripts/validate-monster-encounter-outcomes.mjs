import {
  MONSTER_OVERWHELM_POWER_RATIO,
  chooseOverwhelmedMonsterOutcome
} from '../src/stores/game/monsterEncounterRules.ts'

let failures = 0
const check = (condition, message) => {
  if (condition) console.log(`  ✓ ${message}`)
  else {
    console.error(`  ✗ ${message}`)
    failures++
  }
}

console.log('非 Boss 碾压遭遇概率验证')

check(MONSTER_OVERWHELM_POWER_RATIO === 2, '巨大战力差保持为主角战力至少达到野怪 2 倍')
check(chooseOverwhelmedMonsterOutcome(0.299999) === 'battle', '30% 边界以内继续战斗')
check(chooseOverwhelmedMonsterOutcome(0.3) === 'recruit', '30% 边界开始进入招募')
check(chooseOverwhelmedMonsterOutcome(0.65) === 'flee', '65% 边界开始进入逃跑')

const counts = { battle: 0, recruit: 0, flee: 0 }
for (let index = 0; index < 10_000; index++) {
  const roll = (index + 0.5) / 10_000
  counts[chooseOverwhelmedMonsterOutcome(roll)]++
}
check(counts.battle === 3_000, '继续战斗概率为 30%')
check(counts.recruit === 3_500 && counts.flee === 3_500, '招募与逃跑各占 35%，合计 70%')

process.exit(failures === 0 ? 0 : 1)
