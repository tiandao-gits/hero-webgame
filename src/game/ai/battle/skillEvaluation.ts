import type { BattleUnit, HeroSkill } from '../../../types/game'
import { getActiveSkillDamageFormula, getActiveSkillRawDamage, SKILL_CONFIGS } from '../../config/skills'
import { getAttackRange } from '../../config/units'
import { manhattan } from './rules'
import { unitThreatValue } from './tacticalContext'

export interface SkillChoice {
  skillId: string
  targetId: string
  score: number
  affectedUnitIds: string[]
}

function reducedDamage(rawDamage: number, target: BattleUnit): number {
  return Math.max(1, Math.floor(rawDamage * (1 - target.defense / (target.defense + 20))))
}

function damageValue(rawDamage: number, target: BattleUnit): number {
  const damage = reducedDamage(rawDamage, target)
  const effective = Math.min(damage, target.currentHp)
  const killBonus = damage >= target.currentHp ? 140 + unitThreatValue(target) * 0.15 : 0
  return effective + killBonus
}

export function basicAttackValue(attacker: BattleUnit, enemies: BattleUnit[]): number {
  const range = attacker.isHero ? 2 : getAttackRange(attacker.unitType)
  const rawDamage = Math.max(1, attacker.attack * attacker.count)
  return enemies
    .filter(enemy => manhattan(attacker.position, enemy.position) <= range)
    .reduce((best, enemy) => Math.max(best, damageValue(rawDamage, enemy)), 0)
}

export function chooseBestHeroSkill(
  hero: BattleUnit,
  learnedSkills: HeroSkill[],
  allies: BattleUnit[],
  enemies: BattleUnit[]
): SkillChoice | null {
  const choices: SkillChoice[] = []
  for (const skill of learnedSkills) {
    const config = SKILL_CONFIGS[skill.id]
    if (!config || config.type !== 'active' || skill.level < 1) continue
    if ((hero.mana || 0) < (config.manaCost || 0)) continue
    if ((hero.skillCooldowns?.[skill.id] || 0) > 0) continue
    const resourceCost = (config.manaCost || 0) * 3 + (config.cd || 0) * 7

    if (config.castType === 'heal') {
      const healAmount = Math.floor((hero.maxMana || 0) * (1.5 + skill.level * 0.5))
      const castRange = config.castRange || 1
      for (const target of [hero, ...allies].filter(unit => manhattan(hero.position, unit.position) <= castRange)) {
        const missing = Math.max(0, target.maxHp - target.currentHp)
        if (missing <= 0) continue
        const effective = Math.min(healAmount, missing)
        const overflow = Math.max(0, healAmount - missing)
        const rescueBonus = target.currentHp / target.maxHp <= 0.3 ? 120 : 0
        choices.push({
          skillId: skill.id,
          targetId: target.id,
          score: effective + rescueBonus - overflow * 0.35 - resourceCost,
          affectedUnitIds: [target.id]
        })
      }
      continue
    }

    const castRange = config.castRange || 1
    for (const target of enemies.filter(enemy => manhattan(hero.position, enemy.position) <= castRange)) {
      let affected: BattleUnit[] = []
      let score = 0
      if (config.castType === 'single') {
        affected = [target]
        score = damageValue(getActiveSkillRawDamage(config, skill.level, hero.attack), target)
      } else if (config.castType === 'aoe') {
        affected = enemies.filter(enemy => manhattan(enemy.position, target.position) <= 1)
        const rawDamage = getActiveSkillRawDamage(config, skill.level, hero.attack)
        score = affected.reduce((sum, enemy) => sum + damageValue(rawDamage, enemy), 0)
      } else if (config.castType === 'chain') {
        const maxJumps = 3 + skill.level
        const remaining = enemies.filter(enemy => enemy.id !== target.id)
        affected = [target]
        let current = target
        for (let jump = 1; jump < maxJumps; jump++) {
          const next = remaining
            .filter(enemy => !affected.some(hit => hit.id === enemy.id) && manhattan(enemy.position, current.position) <= 2)
            .sort((a, b) => manhattan(a.position, current.position) - manhattan(b.position, current.position))[0]
          if (!next) break
          affected.push(next)
          current = next
        }
        const rawDamage = getActiveSkillRawDamage(config, skill.level, hero.attack)
        const chainDecay = getActiveSkillDamageFormula(config, skill.level)?.chainDecay ?? 1
        score = affected.reduce((sum, enemy, index) =>
          sum + damageValue(Math.floor(rawDamage * Math.pow(chainDecay, index)), enemy), 0)
      }
      if (affected.length) {
        choices.push({
          skillId: skill.id,
          targetId: target.id,
          score: score - resourceCost,
          affectedUnitIds: affected.map(unit => unit.id)
        })
      }
    }
  }

  const best = choices.sort((a, b) => b.score - a.score || a.skillId.localeCompare(b.skillId))[0]
  const attackScore = basicAttackValue(hero, enemies)
  return best && best.score > Math.max(35, attackScore * 1.05) ? best : null
}

export function chooseMageSkillTarget(caster: BattleUnit, enemies: BattleUnit[]): SkillChoice | null {
  const range = getAttackRange(caster.unitType)
  const rawDamage = Math.floor(Math.max(1, caster.attack * caster.count) * 0.7)
  const choices = enemies
    .filter(target => manhattan(caster.position, target.position) <= range)
    .map(target => {
      const affected = enemies.filter(enemy => manhattan(enemy.position, target.position) <= 1)
      const score = affected.reduce((sum, enemy) => sum + damageValue(rawDamage, enemy), 0)
      return {
        skillId: 'mage_aoe',
        targetId: target.id,
        score,
        affectedUnitIds: affected.map(enemy => enemy.id)
      }
    })
    .sort((a, b) => b.score - a.score || a.targetId.localeCompare(b.targetId))
  const best = choices[0]
  const attackScore = basicAttackValue(caster, enemies)
  return best && best.affectedUnitIds.length >= 2 && best.score > attackScore * 1.05 ? best : null
}
