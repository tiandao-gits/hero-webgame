import { UNIT_CONFIGS } from '../../game/config/units'
import { BattleUnit, HeroSkill, Position } from '../../types/game'

function computeHeroTroopBonus(heroLevel: number, heroSkills?: HeroSkill[]): { atkMult: number; defMult: number } {
  const levelBonus = Math.min(0.1, heroLevel * 0.01)
  let atkMult = 1 + levelBonus
  let defMult = 1 + levelBonus
  const offense = heroSkills?.find(skill => skill.id === 'offense')
  const defense = heroSkills?.find(skill => skill.id === 'defense')
  if (offense?.level) atkMult *= 1 + offense.level * 0.1
  if (defense?.level) defMult *= 1 + defense.level * 0.1
  return { atkMult, defMult }
}

export function createBattleUnit(
  unitType: string,
  count: number,
  position: Position,
  side: 'player' | 'enemy',
  heroLevel?: number,
  heroSkills?: HeroSkill[],
  troopAttackBonuses?: Record<string, number>,
  persistedCurrentHp?: number
): BattleUnit {
  const config = UNIT_CONFIGS[unitType] || UNIT_CONFIGS.Goblin
  let attack = config.attack
  let defense = config.defense
  if (side === 'player' && heroLevel && heroLevel > 0) {
    const bonus = computeHeroTroopBonus(heroLevel, heroSkills)
    attack = Math.round(attack * bonus.atkMult)
    defense = Math.round(defense * bonus.defMult)
    if (['Cavalier', 'Griffin', 'Angel'].includes(unitType)) {
      attack += troopAttackBonuses?.knights || 0
    }
  }
  const riftMana = unitType === 'RiftMage' ? 40 : undefined
  const maxHp = config.hp * count
  const currentHp = typeof persistedCurrentHp === 'number'
    ? Math.max(1, Math.min(maxHp, Math.floor(persistedCurrentHp)))
    : maxHp
  return {
    id: `${side}_${unitType}_${Math.random().toString(36).slice(2, 7)}`,
    unitType, count, currentHp, maxHp,
    attack, defense, speed: config.speed, position, side, hasMoved: false, hasAttacked: false,
    mana: riftMana, maxMana: riftMana, summonsUsed: unitType === 'RiftMage' ? 0 : undefined
  }
}

export function getRemainingStackCount(unit: BattleUnit, hp: number): number {
  if (hp <= 0) return 0
  if (unit.isHero) return 1
  return Math.ceil(hp / Math.max(1, UNIT_CONFIGS[unit.unitType]?.hp || 1))
}
