import { UNIT_CONFIGS } from '../../game/config/units'
import { findNearestPassable, isPassable } from '../../game/utils/terrainUtils'
import { buildEnclosure, carveCorridor, ensureAllPassableConnected, ensureConnectivity, generateDungeonMaze, type RoomDef } from '../../game/utils/mapStructureUtils'
import { Castle, DungeonMap, Faction, GameState, Hero, MapEntity, Position, Potion, Resources, Task } from '../../types/game'
import { createStoryTasks, pickRandomEvent } from '../../game/story/storyData'
import { createMixedMonsterArmy } from './armyGeneration'
import { calculateMonsterPower } from './power'
import { rollRandomDrop } from '../../game/config/items'
import { createInitialFactionAIState } from '../../game/ai/world/factionAIState'
import { placeFatherLegacyEncounter } from './fixedMapEvents'
import { WALL_HP_SCALE } from './castleMaintenanceRules'

export const initialResources: Resources = {
  gold: 8000,
  wood: 50,
  ore: 30,
  gems: 10,
  sulfur: 5,
  mercury: 5,
  food: 200
}

// 药水配置
export const POTION_CONFIGS: Record<string, Omit<Potion, 'id'>> = {
  heal_hp: { name: '治疗药水', type: 'heal_hp', value: 50, icon: '🧪', description: '恢复50点生命值' },
  heal_mana: { name: '魔法药水', type: 'heal_mana', value: 30, icon: '💧', description: '恢复30点法力值' },
  buff_attack: { name: '力量药水', type: 'buff_attack', value: 5, duration: 10, icon: '⚔️', description: '攻击力+5，持续10回合' },
  buff_defense: { name: '铁壁药水', type: 'buff_defense', value: 5, duration: 10, icon: '🛡️', description: '防御力+5，持续10回合' },
  weaken_enemy: { name: '虚弱药剂', type: 'weaken_enemy', value: 20, duration: 3, icon: '☠️', description: '战斗中使敌军攻防降低20%，持续3回合' },
  town_portal: { name: '回城卷轴', type: 'town_portal', value: 1, icon: '🌀', description: '仅在大地图使用，立刻返回最近的己方城堡' },
  temp_action: { name: '疾行药水', type: 'temp_action', value: 3, icon: '💨', description: '本回合行动力+3' }
}

// 技能配置统一从 game/config/skills.ts 导入（SKILL_CONFIGS）
// 升级所需经验（降低前期升级所需经验，加速英雄成长）
// 创建初始英雄
export const createInitialHero = (): Hero => ({
  id: 'hero_1',
  name: '罗兰',
  factionId: 'player',
  level: 1,
  exp: 0,
  hp: 100,
  maxHp: 100,
  mana: 10,
  maxMana: 10,
  attributes: {
    attack: 2,
    defense: 2,
    mana: 10,
    knowledge: 5
  },
  skills: [],
  skillPoints: 1,
  equipment: {
    weapon: null,
    armor: null,
    accessory: null
  },
  potions: [
    { id: 'potion_1', ...POTION_CONFIGS.heal_hp },
    { id: 'potion_2', ...POTION_CONFIGS.heal_hp }
  ],
  buffs: [],
  actionPoints: 5,
  maxActionPoints: 5,
  position: { x: 10, y: 10 },
  army: {
    slots: [
      { unitType: 'pikeman', count: 20, followingHero: true },
      { unitType: 'archer', count: 10, followingHero: true }
    ]
  },
  inventory: []
})

// 创建初始城堡
export const createInitialCastle = (): Castle => ({
  id: 'castle_1',
  name: '狮鹫城堡',
  owner: 'player',
  factionId: 'player',
  position: { x: 8, y: 8 },
  buildings: [
    { id: 'building_1', type: 'farm', level: 1 },
    { id: 'building_2', type: 'mine', level: 1 },
    { id: 'building_3', type: 'sawmill', level: 1 }
  ],
  garrison: {
    slots: [
      { unitType: 'pikeman', count: 30, followingHero: false }
    ]
  },
  wallHp: 100 * WALL_HP_SCALE,
  maxWallHp: 100 * WALL_HP_SCALE,
  siegeEquipment: [],
  construction: null,
  gold: 0,
  population: 100,
  maxPopulation: 200,
  taxRate: 0.1
})

// 创建敌方城堡
export const createEnemyCastle = (id: string, factionId: string, x: number, y: number): Castle => ({
  id,
  name: `${factionId === 'enemy_1' ? '暗影' : factionId === 'enemy_2' ? '亡灵' : '深渊'}要塞`,
  owner: 'enemy',
  factionId,
  position: { x, y },
  buildings: [
    { id: `${id}_farm`, type: 'farm', level: 2 },
    { id: `${id}_barracks`, type: 'barracks', level: 1 }
  ],
  garrison: {
    slots: factionId === 'enemy_3'
      ? [
          { unitType: 'Infernal', count: 15, followingHero: false },
          { unitType: 'Demon', count: 6, followingHero: false },
          { unitType: 'RiftMage', count: 3, followingHero: false }
        ]
      : factionId === 'enemy_2'
      ? [
          { unitType: 'Skeleton', count: 40, followingHero: false },
          { unitType: 'Zombie', count: 20, followingHero: false },
          { unitType: 'Ghost', count: 8, followingHero: false }
        ]
      : [
          { unitType: 'Goblin', count: 35, followingHero: false },
          { unitType: 'Orc', count: 18, followingHero: false },
          { unitType: 'Wolf', count: 12, followingHero: false }
        ]
  },
  wallHp: 200 * WALL_HP_SCALE,
  maxWallHp: 200 * WALL_HP_SCALE,
  siegeEquipment: [],
  gold: 0,
  population: 100,
  maxPopulation: 300,
  taxRate: 0.1
})

// 创建中立城堡（可被玩家或 AI 攻打占领）
// difficulty: 1=简单(近) / 2=中等(中) / 3=困难(远)，影响驻军规模与城墙
export const createNeutralCastle = (
  id: string,
  x: number,
  y: number,
  difficulty: 1 | 2 | 3 = 1
): Castle => {
  const namePool = [
    '银松堡', '风息堡', '渡鸦堡', '石冠堡', '晨星堡',
    '暮色堡', '铁壁堡', '苍鹰堡', '红岩堡', '寒霜堡'
  ]
  const idx = Math.abs(x * 7 + y * 13) % namePool.length

  // 驻军按难度递增：近处弱兵种少量，远处强兵种大量
  let garrisonSlots: { unitType: string; count: number; followingHero: boolean }[]
  if (difficulty === 1) {
    garrisonSlots = [
      { unitType: 'pikeman', count: 20 + Math.floor(Math.random() * 12), followingHero: false },
      { unitType: 'archer', count: 12 + Math.floor(Math.random() * 8), followingHero: false },
      { unitType: 'Swordsman', count: 5 + Math.floor(Math.random() * 5), followingHero: false }
    ]
  } else if (difficulty === 2) {
    garrisonSlots = [
      { unitType: 'pikeman', count: 30 + Math.floor(Math.random() * 15), followingHero: false },
      { unitType: 'archer', count: 20 + Math.floor(Math.random() * 10), followingHero: false },
      { unitType: 'Swordsman', count: 12 + Math.floor(Math.random() * 8), followingHero: false },
      { unitType: 'Griffin', count: 3 + Math.floor(Math.random() * 4), followingHero: false }
    ]
  } else {
    garrisonSlots = [
      { unitType: 'Swordsman', count: 25 + Math.floor(Math.random() * 15), followingHero: false },
      { unitType: 'archer', count: 28 + Math.floor(Math.random() * 12), followingHero: false },
      { unitType: 'Griffin', count: 8 + Math.floor(Math.random() * 6), followingHero: false },
      { unitType: 'Orc', count: 14 + Math.floor(Math.random() * 8), followingHero: false },
      { unitType: 'Golem', count: 3 + Math.floor(Math.random() * 4), followingHero: false }
    ]
  }

  const wallHp = (difficulty === 1 ? 120 : difficulty === 2 ? 160 : 200) * WALL_HP_SCALE

  return {
    id,
    name: namePool[idx],
    owner: 'neutral',
    factionId: 'neutral',
    position: { x, y },
    buildings: [
      { id: `${id}_farm`, type: 'farm', level: 1 },
      { id: `${id}_barracks`, type: 'barracks', level: difficulty }
    ],
    garrison: { slots: garrisonSlots },
    wallHp,
    maxWallHp: wallHp,
    siegeEquipment: [],
    construction: null,
    gold: 500 + difficulty * 500,   // 中立城堡金库（抢夺或占领后可获取）
    population: 80,
    maxPopulation: 100 + difficulty * 50,
    taxRate: 0.1
  }
}

/** 开局必定存在的近郊中立城堡坐标。 */
export const GUARANTEED_NEUTRAL_CASTLE_POSITION = { x: 22, y: 18 } as const
export const BOSS_GUARD_COUNT = 3
export const BOSS_GUARD_TARGET_POWER = 8_000

// 生成中立城堡列表（固定位置，分布在距玩家城堡不同距离的环形带上）
export const generateNeutralCastles = (): Castle[] => {
  // 玩家城堡在 (8,8)；敌方城堡在 (65,12)/(12,65)/(68,65)
  // 中立城堡分布在中间地带，避免与敌方城堡太近
  const specs: { id: string; x: number; y: number; difficulty: 1 | 2 | 3 }[] = [
    {
      id: 'castle_neutral_1',
      x: GUARANTEED_NEUTRAL_CASTLE_POSITION.x,
      y: GUARANTEED_NEUTRAL_CASTLE_POSITION.y,
      difficulty: 1
    }, // 距玩家 ~16，简单
    { id: 'castle_neutral_2', x: 18, y: 42, difficulty: 2 },  // 距玩家 ~36，中等
    { id: 'castle_neutral_3', x: 42, y: 22, difficulty: 2 },  // 距玩家 ~36，中等
    { id: 'castle_neutral_4', x: 50, y: 48, difficulty: 3 },  // 距玩家 ~48，困难
    { id: 'castle_neutral_5', x: 30, y: 58, difficulty: 3 }   // 距玩家 ~52，困难
  ]
  return specs.map(s => createNeutralCastle(s.id, s.x, s.y, s.difficulty))
}

// 创建初始派系
export const createInitialFactions = (): Faction[] => [
  {
    id: 'player',
    name: '玩家',
    power: 100,
    relation: 0,
    isPlayer: true,
    castles: ['castle_1'],
    heroes: ['hero_1'],
    diplomacyStatus: {
      enemy_1: 'peace',
      enemy_2: 'peace',
      enemy_3: 'peace'
    },
    peaceTurns: {},
    missionProgress: { enemy_1: 0, enemy_2: 0, enemy_3: 0 }
  },
  {
    id: 'enemy_1',
    name: '暗影王国',
    power: 150,
    relation: -20,
    isPlayer: false,
    castles: ['castle_enemy_1'],
    heroes: ['hero_enemy_1'],
    diplomacyStatus: {
      player: 'peace',
      enemy_2: 'peace',
      enemy_3: 'peace'
    },
    peaceTurns: {},
    ai: createInitialFactionAIState('enemy_1')
  },
  {
    id: 'enemy_2',
    name: '亡灵军团',
    power: 120,
    relation: -10,
    isPlayer: false,
    castles: ['castle_enemy_2'],
    heroes: ['hero_enemy_2'],
    diplomacyStatus: {
      player: 'peace',
      enemy_1: 'peace',
      enemy_3: 'peace'
    },
    peaceTurns: {},
    ai: createInitialFactionAIState('enemy_2')
  },
  {
    id: 'enemy_3',
    name: '深渊教团',
    power: 135,
    relation: -15,
    isPlayer: false,
    castles: ['castle_enemy_3'],
    heroes: ['hero_enemy_3'],
    diplomacyStatus: {
      player: 'peace',
      enemy_1: 'peace',
      enemy_2: 'peace'
    },
    peaceTurns: {},
    ai: createInitialFactionAIState('enemy_3')
  }
]

// JSON 是任务与随机事件的事实来源；保留导出名以兼容 Store 入口。
export const createInitialTasks = createStoryTasks
export const createRandomNarrative = pickRandomEvent

export const createTaskStoryText = (task: Task, state: GameState & { killedBosses?: string[] }): string => {
  const hero = state.heroes.find(h => h.factionId === 'player')
  const castle = state.castles.find(c => c.owner === 'player' || c.factionId === 'player')
  const heroName = hero?.name || '罗兰'
  const castleName = castle?.name || '狮鹫城堡'
  const factionNames = state.factions.filter(f => !f.isPlayer).map(f => f.name).join('与')
  const bossNames = (state.killedBosses || []).map((id: string) => {
    const entity = state.mapEntities.find(candidate => candidate.id === id)
    const unitType = entity?.data?.unitType as string | undefined
    return unitType ? (UNIT_CONFIGS[unitType]?.name || unitType) : id
  })

  switch (task.id) {
    case 'task_1':
      return `${heroName} 已完成 ${castleName} 周边的资源路线勘察，木材、矿石与粮食运输线被标记在王国地图上。`
    case 'task_2':
      return `${heroName} 已清剿5个真实地图上的怪物营地，${castleName} 通往边境的道路暂时恢复安全。`
    case 'task_3':
      return `${heroName} 在 ${factionNames || '邻近势力'} 之间完成了一次停战谈判，新的外交状态已经同步到势力面板。`
    case 'task_4':
      return `${heroName} 击败了 ${bossNames[0] || '一名终极首领'} 及其混编护卫，首领所在地图据点已从威胁名单中移除。`
    case 'task_5':
      return `${bossNames.join('、') || '三大终极首领'} 已全部倒下，${heroName} 将帝王之剑带回 ${castleName}，大陆主线由此进入终章。`
    default:
      return `${heroName} 完成了“${task.title}”：${task.description}`
  }
}

// 生成玩家周边弱怪（战斗力为玩家的 150%-250%，大幅强于玩家）
// 在玩家起始位置附近 6-16 格范围内生成弱怪营地
const generateNearbyWeakMonsters = (
  terrain: string[][],
  playerPos: Position,
  playerPower: number,
  occupied: Set<string>
): MapEntity[] => {
  const entities: MapEntity[] = []
  const passKey = (x: number, y: number) => `${x}-${y}`
  const size = terrain.length

  // 弱怪类型池（只用低级怪物）
  const weakMonsterPool = [
    { unitType: 'Goblin', powerPerUnit: 15 },
    { unitType: 'Wolf', powerPerUnit: 28 },
    { unitType: 'Skeleton', powerPerUnit: 22 },
    { unitType: 'Spider', powerPerUnit: 43 },
    { unitType: 'Bandit', powerPerUnit: 33 },
    { unitType: 'Zombie', powerPerUnit: 30 },
    { unitType: 'Orc', powerPerUnit: 39 },
  ]

  // 在玩家附近指定距离范围找可通行位置
  const findNearbyPos = (minDist: number, maxDist: number): Position | null => {
    for (let tries = 0; tries < 300; tries++) {
      const angle = Math.random() * Math.PI * 2
      const dist = minDist + Math.random() * (maxDist - minDist)
      const x = Math.round(playerPos.x + Math.cos(angle) * dist)
      const y = Math.round(playerPos.y + Math.sin(angle) * dist)
      if (x < 2 || x >= size - 2 || y < 2 || y >= size - 2) continue
      if (!isPassable(terrain[y]?.[x] as any)) continue
      if (occupied.has(passKey(x, y))) continue
      occupied.add(passKey(x, y))
      return { x, y }
    }
    return null
  }

  // 生成 12 个弱怪营地，目标战力为玩家的 150%-250%
  const campCount = 12
  for (let i = 0; i < campCount; i++) {
    const pos = findNearbyPos(6, 18)
    if (!pos) continue

    // 目标战力：玩家的 150%-250%（大幅强于玩家）
    const targetRatio = 1.5 + Math.random() * 1.0
    const targetPower = Math.floor(playerPower * targetRatio)

    // 随机生成 1~5 种编队，单兵种营地与混编军团都可能出现。
    const monster = weakMonsterPool[Math.floor(Math.random() * weakMonsterPool.length)]
    const supportPool = weakMonsterPool.map(entry => entry.unitType)
    const army = createMixedMonsterArmy(monster.unitType, supportPool, targetPower)
    const primary = army[0]

    entities.push({
      id: `weak_monster_${i}`,
      type: 'monster',
      position: pos,
      data: { unitType: primary.unitType, count: primary.count, army }
    })
  }

  return entities
}

// 玩家城堡周边的初级练级怪：固定单兵种，战力低于初始英雄但不会弱到触发“碾压”。
const generateStarterCastleMonsters = (
  terrain: string[][],
  castlePos: Position,
  playerPower: number,
  occupied: Set<string>
): MapEntity[] => {
  const entities: MapEntity[] = []
  const size = terrain.length
  const starterTypes = ['Goblin', 'Wolf', 'Skeleton', 'Bandit', 'Zombie']

  const findCampPosition = (): Position | null => {
    for (let tries = 0; tries < 300; tries++) {
      const angle = Math.random() * Math.PI * 2
      const distance = 4 + Math.random() * 7
      const x = Math.round(castlePos.x + Math.cos(angle) * distance)
      const y = Math.round(castlePos.y + Math.sin(angle) * distance)
      if (x < 2 || x >= size - 2 || y < 2 || y >= size - 2) continue
      const key = `${x}-${y}`
      if (!isPassable(terrain[y]?.[x] as any) || occupied.has(key)) continue
      occupied.add(key)
      return { x, y }
    }
    return null
  }

  for (let i = 0; i < 8; i++) {
    const position = findCampPosition()
    if (!position) continue
    const unitType = starterTypes[i % starterTypes.length]
    const unitPower = Math.max(1, calculateMonsterPower(unitType, 1))
    const targetPower = playerPower * (0.55 + Math.random() * 0.25)
    const count = Math.max(3, Math.floor(targetPower / unitPower))
    const army = [{ unitType, count }]
    entities.push({
      id: `starter_monster_${i}`,
      type: 'monster',
      position,
      data: { unitType, count, army }
    })
  }

  return entities
}

// 距离玩家城堡越远，怪物越强。
// 按切比雪夫距离划分距离带，每带给出 T1~T5 的权重，近处几乎全是弱怪，远处以强怪为主。
// 当 playerPos 缺省时退化为原始的均匀权重（兼容旧调用方）。
const DIST_BANDS: { maxDist: number; weights: number[] }[] = [
  { maxDist: 15,  weights: [80, 18, 2, 0, 0] },     // 极近：几乎全是 T1
  { maxDist: 25,  weights: [45, 38, 14, 3, 0] },    // 近：T1 为主，少量 T2/T3
  { maxDist: 35,  weights: [18, 38, 32, 10, 2] },   // 中近：T2 为主
  { maxDist: 45,  weights: [5, 22, 38, 28, 7] },    // 中远：T3 为主
  { maxDist: 55,  weights: [0, 8, 28, 46, 18] },    // 远：T4 为主
  { maxDist: Infinity, weights: [0, 0, 12, 50, 38] } // 极远：T4/T5 为主
]

// 根据距离选择怪物梯队（返回与 monsterTiers 相同结构的对象）
function pickMonsterTierByDistance(
  dist: number,
  tiers: { types: string[]; countRange: [number, number]; weight: number }[]
): { types: string[]; countRange: [number, number]; weight: number } {
  const band = DIST_BANDS.find(b => dist <= b.maxDist) || DIST_BANDS[DIST_BANDS.length - 1]
  const totalW = band.weights.reduce((s, w) => s + w, 0)
  if (totalW <= 0) return tiers[0]
  let r = Math.random() * totalW
  for (let i = 0; i < band.weights.length; i++) {
    if (r < band.weights[i]) return tiers[i]
    r -= band.weights[i]
  }
  return tiers[0]
}

// 生成地图实体（实体只会放在可通行地形上，且不重叠）
export const generateMapEntities = (
  terrain: string[][],
  playerPos?: Position,
  playerPower?: number,
  reservedPositions: Position[] = [],
  playerCastlePos?: Position
): MapEntity[] => {
  const entities: MapEntity[] = []
  const size = terrain.length
  // 地图物体生成前先预留英雄和城堡位置，避免不同渲染层之间发生重叠。
  const occupied = new Set<string>(reservedPositions.map(pos => `${pos.x}-${pos.y}`))
  const passKey = (x: number, y: number) => `${x}-${y}`

  // 固定地图事件优先落位并预留整个密室，后续随机资源/怪物不得覆盖。
  entities.push(...placeFatherLegacyEncounter(terrain, occupied))

  // 在可通行且未被占用的格子中随机取一个位置
  const randomPassablePos = (): Position | null => {
    for (let tries = 0; tries < 200; tries++) {
      const x = Math.floor(Math.random() * (size - 6)) + 3
      const y = Math.floor(Math.random() * (size - 6)) + 3
      if (!isPassable(terrain[y]?.[x] as any)) continue
      if (occupied.has(passKey(x, y))) continue
      occupied.add(passKey(x, y))
      return { x, y }
    }
    return null
  }
  // 指定中心附近找可通行位置（用于 Boss/传送点等固定位置）
  const nearPassablePos = (cx: number, cy: number): Position | null => {
    const p = findNearestPassable(terrain as any, { x: cx, y: cy }, 12, occupied)
    if (!p) return null
    occupied.add(passKey(p.x, p.y))
    return p
  }

  // 添加资源（40 个）
  // ★ 大幅提升资源点数量：按资源稀有度分梯度（金币最多、宝石最少）
  //   原先 1-5 数量过少，玩家拾取无成就感，现改为有意义的数量
  for (let i = 0; i < 40; i++) {
    const pos = randomPassablePos()
    if (!pos) continue
    const resourceType = ['gold', 'wood', 'ore', 'gems'][Math.floor(Math.random() * 4)] as
      | 'gold' | 'wood' | 'ore' | 'gems'
    // 各资源按稀有度给量：金币 200-800 / 木材 30-100 / 矿石 30-100 / 宝石 5-20
    const amountRange: Record<string, [number, number]> = {
      gold: [200, 800],
      wood: [30, 100],
      ore: [30, 100],
      gems: [5, 20]
    }
    const [min, max] = amountRange[resourceType]
    const amount = min + Math.floor(Math.random() * (max - min + 1))
    entities.push({
      id: `resource_${i}`,
      type: 'resource',
      position: pos,
      data: {
        resourceType,
        amount
      }
    })
  }

  // 添加怪物（50 个，散布全图，按距玩家城堡远近决定梯队）
  // 距离越近 → 梯队越低（T1 弱小）；距离越远 → 梯队越高（T5 传说）
  // T1 弱小 / T2 中等 / T3 强力 / T4 精英 / T5 传说
  const monsterTiers: { types: string[]; countRange: [number, number]; weight: number }[] = [
    { types: ['Goblin', 'Wolf', 'Skeleton', 'Spider', 'Bandit', 'Zombie'], countRange: [30, 80], weight: 40 },
    { types: ['Orc', 'Bear', 'Ghost', 'Vampire', 'Werewolf'], countRange: [22, 55], weight: 30 },
    { types: ['Witch', 'Troll', 'Basilisk', 'Medusa'], countRange: [15, 40], weight: 18 },
    { types: ['Demon', 'Minotaur', 'Golem', 'Chimera', 'Cyclops'], countRange: [8, 25], weight: 10 },
    { types: ['Hydra', 'Phoenix', 'Dragon'], countRange: [3, 8], weight: 2 }
  ]
  for (let i = 0; i < 50; i++) {
    const pos = randomPassablePos()
    if (!pos) continue
    // 根据距玩家城堡的距离选择怪物梯队（越远越强）
    const dist = playerPos
      ? Math.max(Math.abs(pos.x - playerPos.x), Math.abs(pos.y - playerPos.y))
      : 0
    const tier = pickMonsterTierByDistance(dist, monsterTiers)
    const unitType = tier.types[Math.floor(Math.random() * tier.types.length)]
    const count = tier.countRange[0] + Math.floor(Math.random() * (tier.countRange[1] - tier.countRange[0] + 1))
    const tierIndex = monsterTiers.indexOf(tier)
    const supportPool = [
      ...tier.types,
      ...monsterTiers[Math.max(0, tierIndex - 1)].types
    ]
    const army = createMixedMonsterArmy(unitType, supportPool, calculateMonsterPower(unitType, count))
    const primary = army[0]
    entities.push({
      id: `monster_${i}`,
      type: 'monster',
      position: pos,
      data: { unitType: primary.unitType, count: primary.count, army }
    })
  }

  // 添加三大终极 Boss（地图角落，buildEnclosure 围 5×5 单入口区域 + 三段强力怪卡口）
  // 单入口 enclosure 让 Boss 只有一条路可达，卡口怪构成必经地（需求 8）
  const bossGuardPool = ['Dragon', 'Minotaur', 'Golem', 'Demon', 'Wyvern', 'Cerberus']
  // 固定 Boss 巢穴覆盖随机实体；整块区域先清空，避免中心、墙体或卡口发生重叠。
  const absorbBossAreaEntities = (center: Position, radius: number) => {
    const areaSet = new Set<string>()
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        areaSet.add(passKey(center.x + dx, center.y + dy))
      }
    }
    for (let i = entities.length - 1; i >= 0; i--) {
      const k = passKey(entities[i].position.x, entities[i].position.y)
      if (areaSet.has(k)) {
        occupied.delete(k)
        entities.splice(i, 1)
      }
    }
  }
  const placeBossWithGuards = (
    bossId: string,
    nearCx: number, nearCy: number,
    bossUnitType: string,
    bossArmy: { unitType: string; count: number }[]
  ) => {
    const bossPos = { x: nearCx, y: nearCy }
    absorbBossAreaEntities(bossPos, 2)
    occupied.delete(passKey(bossPos.x, bossPos.y))
    // 围 enclosure（5×5，南侧入口）；靠边失败则用 bossPos 南侧作入口
    const enc = buildEnclosure(terrain as any, bossPos, 2, 'south')
    const entrance = enc?.entrance ?? { x: bossPos.x, y: Math.min(bossPos.y + 2, size - 1) }
    // enclosure 全域加入 occupied，避免后续宝箱/部落落在巢穴内
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        occupied.add(passKey(bossPos.x + dx, bossPos.y + dy))
      }
    }
    // 南侧入口向外建立一格宽走廊；左右山墙封死，三名守卫依次占据中心线。
    // 玩家无法从侧面绕开任意守卫，必须从外到内连续突破三处枢纽。
    const approachEndY = Math.min(entrance.y + BOSS_GUARD_COUNT, size - 1)
    const approachCells = new Set<string>()
    for (let y = entrance.y; y <= approachEndY; y++) {
      for (let dx = -1; dx <= 1; dx++) approachCells.add(passKey(entrance.x + dx, y))
    }
    for (let i = entities.length - 1; i >= 0; i--) {
      if (approachCells.has(passKey(entities[i].position.x, entities[i].position.y))) {
        occupied.delete(passKey(entities[i].position.x, entities[i].position.y))
        entities.splice(i, 1)
      }
    }
    for (let y = entrance.y; y <= approachEndY; y++) {
      terrain[y][entrance.x] = 'road'
      occupied.add(passKey(entrance.x, y))
      for (const wallX of [entrance.x - 1, entrance.x + 1]) {
        if (wallX < 0 || wallX >= size) continue
        terrain[y][wallX] = 'mountain'
        occupied.add(passKey(wallX, y))
      }
    }

    for (let g = 0; g < BOSS_GUARD_COUNT; g++) {
      const guardPosition = { x: entrance.x, y: entrance.y + g }
      const unitType = bossGuardPool[Math.floor(Math.random() * bossGuardPool.length)]
      const army = createMixedMonsterArmy(unitType, bossGuardPool, BOSS_GUARD_TARGET_POWER, 4)
      const actualPower = army.reduce(
        (sum, slot) => sum + calculateMonsterPower(slot.unitType, slot.count),
        0
      )
      entities.push({
        id: `${bossId}_guard_${g}`,
        type: 'monster',
        position: guardPosition,
        data: {
          unitType: army[0].unitType,
          count: army[0].count,
          army,
          actualPower,
          bossGuardFor: bossId,
          chokeIndex: g,
          fixedEncounter: 'boss_guard',
          forceBattle: true
        }
      })
    }
    entities.push({
      id: bossId,
      type: 'monster',
      position: bossPos,
      data: { unitType: bossUnitType, count: 1, isBoss: true, army: bossArmy }
    })
  }

  placeBossWithGuards('boss_red_dragon', 72, 8, 'BossRedDragon',
    [{ unitType: 'BossRedDragon', count: 1 }, { unitType: 'Cerberus', count: 30 }, { unitType: 'Demon', count: 20 }, { unitType: 'Witch', count: 18 }, { unitType: 'Dragon', count: 3 }])
  placeBossWithGuards('boss_lich_king', 8, 72, 'BossLichKing',
    [{ unitType: 'BossLichKing', count: 1 }, { unitType: 'Skeleton', count: 60 }, { unitType: 'Ghost', count: 24 }, { unitType: 'Witch', count: 18 }, { unitType: 'Vampire', count: 10 }])
  placeBossWithGuards('boss_demon_lord', 72, 72, 'BossDemonLord',
    [{ unitType: 'BossDemonLord', count: 1 }, { unitType: 'Minotaur', count: 30 }, { unitType: 'Demon', count: 20 }, { unitType: 'Witch', count: 18 }, { unitType: 'Golem', count: 8 }])

  // 添加中立部落（可攻打/贿赂成为附属地，朝贡，升级）
  const tribeNames = ['石斧部落', '黑石部落', '苍狼部落', '黄金部落', '青铜部落', '冰霜部落', '烈焰部落', '风暴部落', '幽林部落', '雷霆部落']
  const tribeUnitPool = ['pikeman', 'archer', 'Swordsman', 'Griffin']
  // #4：前 2 个中立部落放在玩家主城附近 8-16 格内，确保开局可接触
  const findNearbyTribePos = (): Position | null => {
    if (!playerPos) return randomPassablePos()
    for (let tries = 0; tries < 300; tries++) {
      const angle = Math.random() * Math.PI * 2
      const dist = 8 + Math.random() * 8
      const x = Math.round(playerPos.x + Math.cos(angle) * dist)
      const y = Math.round(playerPos.y + Math.sin(angle) * dist)
      if (x < 2 || x >= size - 2 || y < 2 || y >= size - 2) continue
      if (!isPassable(terrain[y]?.[x] as any)) continue
      if (occupied.has(`${x}-${y}`)) continue
      occupied.add(`${x}-${y}`)
      return { x, y }
    }
    return randomPassablePos()
  }
  for (let i = 0; i < 8; i++) {
    const pos = i < 2 ? findNearbyTribePos() : randomPassablePos()
    if (!pos) continue
    // 开局附近固定提供一个一级中立部落，其余仍随机 1-5 级。
    const level = i === 0 ? 1 : Math.floor(Math.random() * 5) + 1
    // 原始部队：根据等级生成不同规模的部队
    const armySize = Math.min(3, 1 + Math.floor(level / 2))
    const originalArmy: { unitType: string; count: number }[] = []
    for (let j = 0; j < armySize; j++) {
      const unitType = tribeUnitPool[Math.floor(Math.random() * tribeUnitPool.length)]
      const count = Math.floor(level * 5 + Math.random() * 10) + 5
      originalArmy.push({ unitType, count })
    }
    entities.push({
      id: `neutral_tribe_${i}`,
      type: 'neutral_tribe',
      position: pos,
      data: {
        name: tribeNames[i % tribeNames.length],
        level,
        originalArmy,
        ownerFactionId: null,    // null=中立，未被附属
        favor: 0,                // 好感度 0-100
        tributeLevel: 1          // 朝贡等级 1-3
      }
    })
  }

  // 添加宝箱：10 普通 + 10 高价值（强力怪守卫 + 单入口 enclosure，需求 6）
  const chestGuardPool = ['Minotaur', 'Golem', 'Ogre', 'Wyvern', 'Vampire', 'Chimera']
  // 10 个普通宝箱
  for (let i = 0; i < 10; i++) {
    const pos = randomPassablePos()
    if (!pos) continue
    entities.push({
      id: `chest_${i}`,
      type: 'chest',
      position: pos,
      data: { loot: generateRandomLoot() }
    })
  }
  // 为贵重宝箱寻找一块完整空地：3×3 围栏及南侧接近路线都不能覆盖其他实体。
  const findGuardedChestCenter = (): Position | null => {
    for (let tries = 0; tries < 500; tries++) {
      const x = 3 + Math.floor(Math.random() * Math.max(1, size - 6))
      const y = 3 + Math.floor(Math.random() * Math.max(1, size - 7))
      if (!isPassable(terrain[y]?.[x] as any)) continue
      let clear = true
      for (let dy = -1; dy <= 3 && clear; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (occupied.has(passKey(x + dx, y + dy))) {
            clear = false
            break
          }
        }
      }
      if (clear) return { x, y }
    }
    return null
  }

  // 10 个高价值守卫宝箱：3×3 障碍围栏，仅留一个由强力怪占据的入口。
  for (let i = 0; i < 10; i++) {
    const pos = findGuardedChestCenter()
    if (!pos) continue
    const enc = buildEnclosure(terrain as any, pos, 1, 'south')
    if (!enc) continue
    const entrance = enc.entrance
    // enclosure 全域加入 occupied
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        occupied.add(passKey(pos.x + dx, pos.y + dy))
      }
    }
    // 守卫直接占据唯一入口；玩家必须先击败守卫才能进入围栏拾取宝箱。
    const unitType = chestGuardPool[Math.floor(Math.random() * chestGuardPool.length)]
    const count = 8 + Math.floor(Math.random() * 8) // 8-15
    const army = createMixedMonsterArmy(unitType, chestGuardPool, calculateMonsterPower(unitType, count))
    entities.push({
      id: `guarded_chest_guard_${i}`,
      type: 'monster',
      position: entrance,
      data: { unitType: army[0].unitType, count: army[0].count, army, guardsChestId: `guarded_chest_${i}` }
    })
    // 入口外接走廊
    carveCorridor(terrain as any, entrance, { x: entrance.x, y: Math.min(entrance.y + 2, size - 1) }, 'road')
    entities.push({
      id: `guarded_chest_${i}`,
      type: 'chest',
      position: pos,
      data: { loot: generateRandomLoot(true) }
    })
  }

  // 添加传送点（通往地下城），放在可通行格
  const tp1 = nearPassablePos(40, 30)
  if (tp1) entities.push({ id: 'teleport_dungeon_1', type: 'teleport', position: tp1, data: { dungeonId: 'dungeon_1', name: '幽暗矿坑入口' } })
  const tp2 = nearPassablePos(30, 50)
  if (tp2) entities.push({ id: 'teleport_dungeon_2', type: 'teleport', position: tp2, data: { dungeonId: 'dungeon_2', name: '古墓密道入口' } })
  const tp3 = nearPassablePos(48, 67)
  if (tp3) entities.push({ id: 'teleport_dungeon_3', type: 'teleport', position: tp3, data: { dungeonId: 'dungeon_3', name: '魂渊封印入口' } })

  // 添加玩家周边弱怪（战斗力为玩家的 50%-70%）
  if (playerPos && playerPower) {
    const weakMonsters = generateNearbyWeakMonsters(terrain, playerPos, playerPower, occupied)
    entities.push(...weakMonsters)
  }

  // 城堡附近额外生成单兵种初级怪，供开局稳定练级。
  if (playerPower && (playerCastlePos || playerPos)) {
    entities.push(...generateStarterCastleMonsters(
      terrain,
      playerCastlePos || playerPos!,
      playerPower,
      occupied
    ))
  }

  // 最终可达性兜底：所有实体格先强制纳入主连通区，再连接剩余可通行孤岛。
  // 这样资源、普通怪、部落、宝箱和传送门都不会生成在障碍内或不可达区域；
  // 单入口宝箱/Boss 的入口仍保留，地形连通检查不会绕过守卫的实体占位。
  const accessibilityStart = playerPos || reservedPositions[0] || entities[0]?.position
  if (accessibilityStart) {
    ensureConnectivity(terrain as any, [accessibilityStart, ...entities.map(entity => entity.position)])
    ensureAllPassableConnected(terrain as any, accessibilityStart)
  }

  return entities
}

// 生成地下城列表：迷宫地形 + 强力怪池 + 出口与入口分离（修复传送门落入即弹出 bug）
export const generateDungeons = (): DungeonMap[] => {
  const createDungeon = (
    id: string,
    name: string,
    returnPosition: Position,
    unitPool: string[],
    chestGold: number,
    unitCountMin: number,
    unitCountMax: number,
    bossUnitType?: string
  ): DungeonMap => {
    const size = 30
    const entryPosition = { x: 15, y: 15 }
    const chestPosition = { x: 25, y: 25 }
    const bossPosition = { x: 15, y: 4 }
    // 出口与入口分离：入口在 (15,15)，出口在南侧 (15,18)，避免英雄落入即触发 exitDungeon（需求 3 根因 C）
    const exitPosition = { x: 15, y: 18 }

    // 迷宫地形：房间+走廊（替代纯噪声），强制入口房/宝箱房/Boss房
    const seed = id.split('_').reduce((s, p) => s + p.charCodeAt(0), 0) * 137 + name.length * 31
    const fixedRooms: RoomDef[] = [
      { center: entryPosition, radius: 2, label: 'entry' },
      { center: chestPosition, radius: 2, label: 'chest' },
    ]
    if (bossUnitType) fixedRooms.push({ center: bossPosition, radius: 2, label: 'boss' })
    const dungeonFloor = id === 'dungeon_2' ? 'crypt' : 'cave'
    const terrain = generateDungeonMaze(size, seed, fixedRooms, dungeonFloor) as unknown as string[][]
    // 入口房向南挖走廊连通出口格，保证出口可达且不与入口落点重叠
    carveCorridor(terrain as any, entryPosition, exitPosition, dungeonFloor)

    const occupied = new Set<string>([
      `${entryPosition.x}-${entryPosition.y}`,
      `${chestPosition.x}-${chestPosition.y}`,
      `${exitPosition.x}-${exitPosition.y}`,
      ...(bossUnitType ? [`${bossPosition.x}-${bossPosition.y}`] : [])
    ])
    const entities: MapEntity[] = []

    // 房间核心格（入口/宝箱/Boss 中心 ±1）禁止落怪，避免堵死关键路径
    const roomCores = [entryPosition, chestPosition, ...(bossUnitType ? [bossPosition] : [])]
    const isRoomCore = (x: number, y: number): boolean =>
      roomCores.some(c => Math.abs(c.x - x) <= 1 && Math.abs(c.y - y) <= 1)

    // 扫描迷宫中所有可通行格作为候选落点（矿坑/墓穴/魂渊使用不同地面）。
    const caveCandidates: Position[] = []
    for (let y = 1; y < size - 1; y++) {
      for (let x = 1; x < size - 1; x++) {
        if (isPassable(terrain[y][x] as any) && !isRoomCore(x, y) && !occupied.has(`${x}-${y}`)) {
          caveCandidates.push({ x, y })
        }
      }
    }
    // Fisher-Yates 打乱候选，让怪物分布更随机
    for (let i = caveCandidates.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[caveCandidates[i], caveCandidates[j]] = [caveCandidates[j], caveCandidates[i]]
    }

    const monsterCount = unitCountMin + Math.floor(Math.random() * (unitCountMax - unitCountMin + 1))
    for (let i = 0; i < monsterCount; i++) {
      // 优先消费 cave 候选；耗尽则随机兜底
      let position: Position | null = caveCandidates.pop() || null
      if (!position) {
        for (let tries = 0; tries < 250; tries++) {
          const candidate = {
            x: Math.floor(Math.random() * (size - 4)) + 2,
            y: Math.floor(Math.random() * (size - 4)) + 2
          }
          const key = `${candidate.x}-${candidate.y}`
          if (!isPassable(terrain[candidate.y]?.[candidate.x] as any) || occupied.has(key) || isRoomCore(candidate.x, candidate.y)) continue
          occupied.add(key)
          position = candidate
          break
        }
      } else {
        occupied.add(`${position.x}-${position.y}`)
      }
      if (!position) continue
      const unitType = unitPool[i % unitPool.length]
      const baseCount = Math.floor(Math.random() * 30) + 30
      const army = createMixedMonsterArmy(unitType, unitPool, calculateMonsterPower(unitType, baseCount))
      entities.push({
        id: `${id}_monster_${i}`,
        type: 'monster',
        position,
        data: { unitType: army[0].unitType, count: army[0].count, army }
      })
    }

    entities.push({
      id: `${id}_chest_1`,
      type: 'chest',
      position: chestPosition,
      data: { loot: { type: 'gold', amount: chestGold } }
    })
    entities.push({
      id: `${id}_exit`,
      type: 'teleport',
      position: exitPosition,
      data: { isExit: true, name: '返回主地图' }
    })
    if (bossUnitType) {
      entities.push({
        id: `${id}_emperor_soul`,
        type: 'monster',
        position: bossPosition,
        data: { unitType: bossUnitType, count: 1, isBoss: true, army: [{ unitType: bossUnitType, count: 1 }, { unitType: 'Demon', count: 12 }, { unitType: 'Vampire', count: 10 }, { unitType: 'Witch', count: 8 }] }
      })
    }

    return { id, name, size, entryPosition, returnPosition, cleared: false, terrain, entities }
  }

  // 三地下城难度递增：d1 T3-T4 / d2 T4 / d3 T4-T5 + BossEmperorSoul
  return [
    createDungeon('dungeon_1', '幽暗矿坑', { x: 40, y: 30 }, ['Minotaur', 'Golem', 'Ogre', 'Wyvern', 'Vampire'], 5000, 8, 15),
    createDungeon('dungeon_2', '古墓密道', { x: 30, y: 50 }, ['Vampire', 'Demon', 'Chimera', 'Cyclops', 'Golem'], 6000, 6, 12),
    createDungeon('dungeon_3', '魂渊', { x: 48, y: 67 }, ['Dragon', 'Hydra', 'Phoenix', 'Cerberus', 'Demon'], 8000, 4, 10, 'BossEmperorSoul')
  ]
}

// 生成随机战利品
export const generateRandomLoot = (forceHighValue = false) => {
  // 高价值宝箱偏向 gold/equipment/resource（去掉 potion），equipment 概率翻倍，金额翻倍
  const lootTypes = forceHighValue
    ? ['gold', 'equipment', 'resource', 'equipment']
    : ['gold', 'equipment', 'potion', 'resource']
  const type = lootTypes[Math.floor(Math.random() * lootTypes.length)]

  switch (type) {
    case 'gold':
      return { type: 'gold', amount: (Math.floor(Math.random() * 2000) + 500) * (forceHighValue ? 2 : 1) }
    case 'equipment': {
      // 返回完整 item 对象：forceHighValue 用 Boss 级掉落池（偏向 epic/legendary）
      const item = forceHighValue ? rollRandomDrop(true, 1.5) : rollRandomDrop(false, 0.8)
      if (item) return { type: 'equipment', itemName: item.name, itemData: item }
      return { type: 'gold', amount: 1500 }
    }
    case 'potion':
      return { type: 'potion', effect: 'heal', value: 50 }
    case 'resource':
      return {
        type: 'resource',
        resourceType: ['wood', 'ore', 'gems'][Math.floor(Math.random() * 3)],
        amount: (Math.floor(Math.random() * 5) + 2) * (forceHighValue ? 2 : 1)
      }
    default:
      return { type: 'gold', amount: 1000 }
  }
}
