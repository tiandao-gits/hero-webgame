import { UNIT_CONFIGS } from '../../game/config/units'
import { findNearestPassable, generateTerrain, isPassable } from '../../game/utils/terrainUtils'
import { getHeroArmyCount } from '../../game/utils/gameRules'
import { Castle, DungeonMap, Faction, GameState, Hero, MapEntity, NarrativeScene, Position, Potion, Resources, Task } from '../../types/game'
import { createMixedMonsterArmy } from './armyGeneration'
import { calculateMonsterPower } from './power'
import { createInitialFactionAIState } from '../../game/ai/world/factionAIState'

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
  wallHp: 100,
  maxWallHp: 100,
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
  name: `${factionId === 'enemy_1' ? '暗影' : '亡灵'}要塞`,
  owner: 'enemy',
  factionId,
  position: { x, y },
  buildings: [
    { id: `${id}_farm`, type: 'farm', level: 2 },
    { id: `${id}_barracks`, type: 'barracks', level: 1 }
  ],
  garrison: {
    slots: [
      { unitType: 'Goblin', count: 20, followingHero: false },
      { unitType: 'Orc', count: 10, followingHero: false }
    ]
  },
  wallHp: 150,
  maxWallHp: 150,
  siegeEquipment: [],
  gold: 0,
  population: 100,
  maxPopulation: 300,
  taxRate: 0.1
})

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
      enemy_2: 'peace'
    },
    peaceTurns: {},
    missionProgress: { enemy_1: 0, enemy_2: 0 }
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
      enemy_2: 'peace'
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
      enemy_1: 'peace'
    },
    peaceTurns: {},
    ai: createInitialFactionAIState('enemy_2')
  }
]

// 创建初始任务
export const createInitialTasks = (): Task[] => [
  {
    id: 'task_1',
    title: '探索未知领域',
    description: '让罗兰从狮鹫城堡出发，探索主地图并收集至少3个资源点',
    type: 'main',
    completed: false,
    reward: '1000金币，5宝石',
    rewardData: { gold: 1000, gems: 5 }
  },
  {
    id: 'task_2',
    title: '击败怪物',
    description: '清剿狮鹫领边境的5个怪物营地，为城堡打开安全通道',
    type: 'main',
    completed: false,
    reward: '经验值+500，500金币',
    rewardData: { gold: 500, exp: 500 }
  },
  {
    id: 'task_3',
    title: '建立外交关系',
    description: '在暗影王国或亡灵军团中选择一方，通过外交达成停战协议',
    type: 'side',
    completed: false,
    reward: '500金币，3宝石',
    rewardData: { gold: 500, gems: 3 }
  },
  {
    id: 'task_4',
    title: '挑战Boss',
    description: '找到并击败地图上的任意一个终极Boss',
    type: 'boss',
    completed: false,
    reward: '3000金币，5宝石',
    rewardData: { gold: 3000, gems: 5 }
  },
  {
    id: 'task_5',
    title: '帝王之剑（主线）',
    description: '击败地图上三大终极Boss（赤焰龙皇、巫妖之王、深渊魔王），获得地图唯一神器「帝王之剑」',
    type: 'main',
    completed: false,
    reward: '神器：帝王之剑',
    rewardData: { gold: 5000 }
  }
]

export const createRandomNarrative = (turn: number, state: GameState): NarrativeScene => {
  const castle = state.castles.find(c => c.owner === 'player' || c.factionId === 'player')
  const hero = state.heroes.find(h => h.factionId === 'player')
  const foreignFactions = state.factions.filter(f => !f.isPlayer)
  const envoyFaction = foreignFactions[turn % Math.max(1, foreignFactions.length)]
  const threat = state.mapEntities.find(entity => entity.type === 'monster')
  const threatType = threat?.data?.unitType as string | undefined
  const threatName = threatType ? (UNIT_CONFIGS[threatType]?.name || threatType) : '边境怪物'
  const armyCount = hero ? getHeroArmyCount(hero) : 0
  const castleName = castle?.name || '狮鹫城堡'
  const heroName = hero?.name || '罗兰'
  const factionName = envoyFaction?.name || '邻近势力'
  const scenes: Omit<NarrativeScene, 'id'>[] = [
    {
      title: '迷途商队', speaker: '商队领队', portrait: '🐫', mandatory: true,
      text: `前往 ${castleName} 的商队在 ${threatName} 营地附近受阻，请求 ${heroName} 派出部队护送。当前远征军共 ${armyCount} 人，这次决定会直接影响城堡补给。`,
      choices: [
        { id: 'event_caravan_guard', label: '出资护送', description: '支付300金币，获得25木材与20矿石。' },
        { id: 'event_caravan_tax', label: '征收通行税', description: '获得650金币，但错过物资。' }
      ]
    },
    {
      title: '边城疫病', speaker: '城堡医师', portrait: '🩺', mandatory: true,
      text: `${castleName} 的居民区出现疫病，医师警告它可能蔓延到 ${heroName} 的部队。立即隔离代价高昂，放任则会损失城堡人口与现有兵力。`,
      choices: [
        { id: 'event_plague_quarantine', label: '立即隔离', description: '支付400金币，仅损失少量人口。' },
        { id: 'event_plague_ignore', label: '维持生产', description: '英雄扣血、部队与人口受损。' }
      ]
    },
    {
      title: '不请自来的使者', speaker: '异邦使者', portrait: '📜', mandatory: true,
      text: `${factionName} 的使者抵达 ${castleName}，试探你对边境驻军的态度。礼遇会改善与该势力的关系，羞辱则可能让真实地图上的这支势力立即宣战。`,
      choices: [
        { id: 'event_envoy_welcome', label: '设宴款待', description: '支付250金币，提升其他势力友好度。' },
        { id: 'event_envoy_insult', label: '逐出使者', description: '可能导致一个势力立即宣战。' }
      ]
    },
    {
      title: '边境义勇军', speaker: '民兵队长', portrait: '🛡️', mandatory: true,
      text: `${castleName} 周边村落组织了枪兵义勇军，希望加入 ${heroName} 当前的 ${armyCount} 人队伍。是否能全部接纳，取决于英雄领导术提供的真实带兵上限。`,
      choices: [
        { id: 'event_volunteers_accept', label: '编入军队', description: '在带兵上限内获得最多18名枪兵。' },
        { id: 'event_volunteers_pay', label: '安排守备', description: '获得350金币地方捐助。' }
      ]
    }
  ]
  const scene = scenes[Math.floor(Math.random() * scenes.length)]
  return { ...scene, id: `random_event_${turn}_${Math.random().toString(36).slice(2, 6)}` }
}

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

// 生成玩家周边弱怪（战斗力为玩家的 50%-70%，即比玩家低 30%-50%）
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

  // 生成 10 个弱怪营地，目标战力为玩家的 50%-70%
  const campCount = 10
  for (let i = 0; i < campCount; i++) {
    const pos = findNearbyPos(6, 18)
    if (!pos) continue

    // 目标战力：玩家的 50%-70%（即比玩家低 30%-50%）
    const targetRatio = 0.5 + Math.random() * 0.2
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

// 生成地图实体（实体只会放在可通行地形上，且不重叠）
export const generateMapEntities = (
  terrain: string[][],
  playerPos?: Position,
  playerPower?: number,
  reservedPositions: Position[] = []
): MapEntity[] => {
  const entities: MapEntity[] = []
  const size = terrain.length
  // 地图物体生成前先预留英雄和城堡位置，避免不同渲染层之间发生重叠。
  const occupied = new Set<string>(reservedPositions.map(pos => `${pos.x}-${pos.y}`))
  const passKey = (x: number, y: number) => `${x}-${y}`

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

  // 添加怪物（增加到 50 个，散布全图，多级别不同战斗力）
  // T1 弱小 / T2 中等 / T3 强力 / T4 精英 / T5 传说
  const monsterTiers: { types: string[]; countRange: [number, number]; weight: number }[] = [
    { types: ['Goblin', 'Wolf', 'Skeleton', 'Spider', 'Bandit', 'Zombie'], countRange: [8, 25], weight: 40 },
    { types: ['Orc', 'Bear', 'Ghost', 'Vampire', 'Werewolf'], countRange: [6, 18], weight: 30 },
    { types: ['Witch', 'Troll', 'Basilisk', 'Medusa'], countRange: [4, 12], weight: 18 },
    { types: ['Demon', 'Minotaur', 'Golem', 'Chimera', 'Cyclops'], countRange: [3, 8], weight: 10 },
    { types: ['Hydra', 'Phoenix', 'Dragon'], countRange: [1, 3], weight: 2 }
  ]
  const totalTierWeight = monsterTiers.reduce((s, t) => s + t.weight, 0)
  const pickMonsterTier = () => {
    let r = Math.random() * totalTierWeight
    for (const t of monsterTiers) {
      if (r < t.weight) return t
      r -= t.weight
    }
    return monsterTiers[0]
  }
  for (let i = 0; i < 50; i++) {
    const pos = randomPassablePos()
    if (!pos) continue
    const tier = pickMonsterTier()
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

  // 添加三大终极 Boss（分布在地图角落区域，放在可通行格）
  const boss1 = nearPassablePos(72, 8)
  if (boss1) entities.push({ id: 'boss_red_dragon', type: 'monster', position: boss1, data: { unitType: 'BossRedDragon', count: 1, isBoss: true, army: [{ unitType: 'BossRedDragon', count: 1 }, { unitType: 'Cerberus', count: 10 }, { unitType: 'Demon', count: 6 }, { unitType: 'Witch', count: 7 }] } })
  const boss2 = nearPassablePos(8, 72)
  if (boss2) entities.push({ id: 'boss_lich_king', type: 'monster', position: boss2, data: { unitType: 'BossLichKing', count: 1, isBoss: true, army: [{ unitType: 'BossLichKing', count: 1 }, { unitType: 'Skeleton', count: 24 }, { unitType: 'Ghost', count: 8 }, { unitType: 'Witch', count: 7 }] } })
  const boss3 = nearPassablePos(72, 72)
  if (boss3) entities.push({ id: 'boss_demon_lord', type: 'monster', position: boss3, data: { unitType: 'BossDemonLord', count: 1, isBoss: true, army: [{ unitType: 'BossDemonLord', count: 1 }, { unitType: 'Minotaur', count: 10 }, { unitType: 'Demon', count: 6 }, { unitType: 'Witch', count: 7 }] } })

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

  // 添加宝箱
  for (let i = 0; i < 20; i++) {
    const pos = randomPassablePos()
    if (!pos) continue
    entities.push({
      id: `chest_${i}`,
      type: 'chest',
      position: pos,
      data: { loot: generateRandomLoot() }
    })
  }

  // 添加传送点（通往地下城），放在可通行格
  const tp1 = nearPassablePos(40, 30)
  if (tp1) entities.push({ id: 'teleport_dungeon_1', type: 'teleport', position: tp1, data: { dungeonId: 'dungeon_1', name: '幽暗矿坑入口' } })
  const tp2 = nearPassablePos(30, 50)
  if (tp2) entities.push({ id: 'teleport_dungeon_2', type: 'teleport', position: tp2, data: { dungeonId: 'dungeon_2', name: '古墓密道入口' } })

  // 添加玩家周边弱怪（战斗力为玩家的 50%-70%）
  if (playerPos && playerPower) {
    const weakMonsters = generateNearbyWeakMonsters(terrain, playerPos, playerPower, occupied)
    entities.push(...weakMonsters)
  }

  return entities
}

// 生成地下城列表：地形和实体同时生成，保证怪物、宝箱、出口不重叠且都位于可通行格。
export const generateDungeons = (): DungeonMap[] => {
  const createDungeon = (
    id: string,
    name: string,
    returnPosition: Position,
    unitPool: string[],
    chestGold: number
  ): DungeonMap => {
    const size = 30
    const entryPosition = { x: 15, y: 15 }
    const chestPosition = { x: 25, y: 25 }
    const terrain = generateTerrain(size, true, id) as unknown as string[][]
    terrain[entryPosition.y][entryPosition.x] = 'cave'
    terrain[chestPosition.y][chestPosition.x] = 'stone'
    const occupied = new Set<string>([
      `${entryPosition.x}-${entryPosition.y}`,
      `${chestPosition.x}-${chestPosition.y}`
    ])
    const entities: MapEntity[] = []

    for (let i = 0; i < 8; i++) {
      let position: Position | null = null
      for (let tries = 0; tries < 250; tries++) {
        const candidate = {
          x: Math.floor(Math.random() * (size - 4)) + 2,
          y: Math.floor(Math.random() * (size - 4)) + 2
        }
        const key = `${candidate.x}-${candidate.y}`
        if (!isPassable(terrain[candidate.y]?.[candidate.x] as any) || occupied.has(key)) continue
        occupied.add(key)
        position = candidate
        break
      }
      if (!position) continue
      const unitType = unitPool[i % unitPool.length]
      const baseCount = Math.floor(Math.random() * 15) + 10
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
      position: entryPosition,
      data: { isExit: true, name: '返回主地图' }
    })

    return { id, name, size, entryPosition, returnPosition, cleared: false, terrain, entities }
  }

  return [
    createDungeon('dungeon_1', '幽暗矿坑', { x: 40, y: 30 }, ['Goblin', 'Spider', 'Bear', 'Werewolf', 'Golem'], 5000),
    createDungeon('dungeon_2', '古墓密道', { x: 30, y: 50 }, ['Skeleton', 'Zombie', 'Vampire', 'Ghost', 'Witch'], 6000)
  ]
}

// 生成随机战利品
export const generateRandomLoot = () => {
  const lootTypes = ['gold', 'equipment', 'potion', 'resource']
  const type = lootTypes[Math.floor(Math.random() * lootTypes.length)]
  
  switch (type) {
    case 'gold':
      return { type: 'gold', amount: Math.floor(Math.random() * 2000) + 500 }
    case 'equipment':
      return { type: 'equipment', item: 'random_weapon' }
    case 'potion':
      return { type: 'potion', effect: 'heal', value: 50 }
    case 'resource':
      return { 
        type: 'resource',
        resourceType: ['wood', 'ore', 'gems'][Math.floor(Math.random() * 3)],
        amount: Math.floor(Math.random() * 5) + 2
      }
    default:
      return { type: 'gold', amount: 1000 }
  }
}
