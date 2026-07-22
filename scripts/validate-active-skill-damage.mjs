/**
 * 主动技能伤害回归：固定种子抽样英雄攻击力、技能等级与目标防御，
 * 输出原始/减伤后伤害分位数，并检查“高基础伤害 + 攻击力倍率”的配置不变量。
 *
 * 运行：
 * node_modules/.bin/esbuild scripts/validate-active-skill-damage.mjs --bundle --platform=node --format=esm --outfile=.tmp-active-skill-validation.mjs
 * node .tmp-active-skill-validation.mjs
 */
import { getActiveSkillDamageFormula, getActiveSkillRawDamage, SKILL_CONFIGS } from '../src/game/config/skills.ts'

const SAMPLE_COUNT = 10_000
const DAMAGE_SKILL_IDS = ['fireball', 'frost_nova', 'lightning']
let seed = 20260723
const random = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0
  return seed / 0x100000000
}
const percentile = (sorted, p) => sorted[Math.floor((sorted.length - 1) * p)]

let failures = 0
console.log(`主动技能伤害验证：seed=20260723，samples/skill=${SAMPLE_COUNT}，攻击力=2..50，等级=1..3，目标防御=0..30`)

for (const skillId of DAMAGE_SKILL_IDS) {
  const config = SKILL_CONFIGS[skillId]
  const levelOne = getActiveSkillDamageFormula(config, 1)
  const levelThree = getActiveSkillDamageFormula(config, 3)
  if (!levelOne || !levelThree || levelOne.baseDamage < 100) {
    console.error(`✗ ${skillId}: 缺少高基础伤害公式`)
    failures++
    continue
  }
  if (levelThree.baseDamage <= levelOne.baseDamage || levelThree.attackScale <= levelOne.attackScale) {
    console.error(`✗ ${skillId}: 技能升级未同时提高基础伤害与攻击力倍率`)
    failures++
  }

  const rawSamples = []
  const mitigatedSamples = []
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    const attack = 2 + Math.floor(random() * 49)
    const level = 1 + Math.floor(random() * 3)
    const defense = Math.floor(random() * 31)
    const raw = getActiveSkillRawDamage(config, level, attack)
    const mitigated = Math.max(1, Math.floor(raw * (1 - defense / (defense + 20))))
    rawSamples.push(raw)
    mitigatedSamples.push(mitigated)
  }
  rawSamples.sort((a, b) => a - b)
  mitigatedSamples.sort((a, b) => a - b)
  console.log(
    `${config.name}: raw p10/p50/p90=${percentile(rawSamples, 0.1)}/${percentile(rawSamples, 0.5)}/${percentile(rawSamples, 0.9)}; ` +
    `mitigated p10/p50/p90=${percentile(mitigatedSamples, 0.1)}/${percentile(mitigatedSamples, 0.5)}/${percentile(mitigatedSamples, 0.9)}`
  )
}

console.log(failures === 0 ? '✓ 主动技能伤害验证通过' : `✗ ${failures} 项验证失败`)
process.exit(failures === 0 ? 0 : 1)
