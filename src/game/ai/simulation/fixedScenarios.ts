export interface SimulationStackDefinition {
  unitType: string
  count: number
  hero?: boolean
}

export interface FixedBattleScenario {
  id: string
  name: string
  tags: string[]
  player: SimulationStackDefinition[]
  enemy: SimulationStackDefinition[]
}

const mirror = (id: string, name: string, tags: string[], army: SimulationStackDefinition[]): FixedBattleScenario => ({
  id,
  name,
  tags,
  player: army.map(stack => ({ ...stack })),
  enemy: army.map(stack => ({ ...stack }))
})

/** P3 固定阵容：每次平衡改动均用同一批输入回归。 */
export const FIXED_BATTLE_SCENARIOS: FixedBattleScenario[] = [
  mirror('melee', '近战阵容', ['melee'], [
    { unitType: 'pikeman', count: 80 },
    { unitType: 'Swordsman', count: 24 },
    { unitType: 'Cavalier', count: 8 }
  ]),
  mirror('ranged', '远程阵容', ['ranged'], [
    { unitType: 'pikeman', count: 55 },
    { unitType: 'archer', count: 55 },
    { unitType: 'archer_2', count: 18 }
  ]),
  mirror('mage', '法师阵容', ['mage', 'aoe'], [
    { unitType: 'ShadowKnight', count: 10 },
    { unitType: 'Necromancer', count: 16 },
    { unitType: 'Lich', count: 8 }
  ]),
  mirror('hero', '英雄协同阵容', ['hero', 'support'], [
    { unitType: 'hero', count: 1, hero: true },
    { unitType: 'pikeman', count: 60 },
    { unitType: 'archer', count: 45 },
    { unitType: 'Priest', count: 10 }
  ]),
  mirror('boss', 'Boss 混编阵容', ['boss', 'mixed'], [
    { unitType: 'BossRedDragon', count: 1 },
    { unitType: 'Demon', count: 10 },
    { unitType: 'Witch', count: 12 },
    { unitType: 'Goblin', count: 35 }
  ]),
  mirror('siege', '攻城器械阵容', ['siege', 'mixed'], [
    { unitType: 'siege_catapult', count: 2 },
    { unitType: 'siege_ballista', count: 3 },
    { unitType: 'pikeman', count: 55 },
    { unitType: 'archer', count: 35 }
  ])
]

