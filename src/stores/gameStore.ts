import { create } from 'zustand'
import { GameState, Hero, Castle, Resources, GamePhase, Position, MapEntity, Task, Faction, Potion, AllianceWarRequest, DungeonMap, Item, Building } from '../types/game'
import { AIManager } from '../game/ai/AIManager'
import { UNIT_CONFIGS } from '../game/config/units'
import { BUILDING_CONFIGS } from '../game/config/buildings'
import { RESOURCE_NAMES } from '../game/config/resources'
import { rollRandomDrop } from '../game/config/items'
import { SKILL_CONFIGS } from '../game/config/skills'
import { AudioManager } from '../game/audio/AudioManager'
import { generateTerrain, findPath, findNearestPassable, isPassable, reachableCount } from '../game/utils/terrainUtils'
import { ui } from './uiStore'
import { useBattleStore } from './battleStore'
import { useSaveStore } from './saveStore'

// 计算英雄带领部队的整体战力
export function calculateHeroPower(hero: Hero): number {
  const base = hero.attributes.attack * 2 + hero.attributes.defense * 2 + hero.level * 50
  const army = hero.army.slots.reduce((sum, slot) => {
    const config = UNIT_CONFIGS[slot.unitType]
    if (!config) return sum
    const unitPower = config.hp + config.attack * 2 + config.defense * 2 + config.speed
    return sum + unitPower * slot.count
  }, 0)
  return base + army
}

// 计算怪物战力
export function calculateMonsterPower(unitType: string, count: number): number {
  const config = UNIT_CONFIGS[unitType]
  if (!config) return count * 10
  const unitPower = config.hp + config.attack * 2 + config.defense * 2 + config.speed
  return unitPower * count
}

// 计算敌方英雄战力（复用 calculateHeroPower）
export function calculateEnemyHeroPower(hero: Hero): number {
  return calculateHeroPower(hero)
}

// 计算单个城堡驻军战力
export function calculateGarrisonPower(castle: Castle): number {
  return castle.garrison.slots.reduce((s, slot) => s + calculateMonsterPower(slot.unitType, slot.count), 0)
}

// 计算某个势力的整体战力 = 所有英雄战力 + 所有城堡驻军战力
export function calculateFactionPower(state: GameState, factionId: string): number {
  const heroesPower = state.heroes
    .filter(h => h.factionId === factionId)
    .reduce((sum, h) => sum + calculateHeroPower(h), 0)
  const castlesPower = state.castles
    .filter(c => c.factionId === factionId || c.owner === factionId || (factionId === 'player' && c.owner === 'player'))
    .reduce((sum, c) => sum + calculateGarrisonPower(c), 0)
  return heroesPower + castlesPower
}

// 视野范围
const VIEW_RANGE = 8
const VIEW_RANGE_SQ = VIEW_RANGE * VIEW_RANGE

// 计算玩家方英雄视野内的格子 key（用于战争迷雾）
function computeVisibleTiles(heroes: Hero[], mapSize: number): string[] {
  const visible: string[] = []
  const seen = new Set<string>()
  // 只用玩家方英雄的视野揭示地图
  heroes.filter(h => h.factionId === 'player').forEach(hero => {
    for (let dy = -VIEW_RANGE; dy <= VIEW_RANGE; dy++) {
      for (let dx = -VIEW_RANGE; dx <= VIEW_RANGE; dx++) {
        // 用平方距离比较，避免调用 Math.sqrt
        const distSq = dx * dx + dy * dy
        if (distSq <= VIEW_RANGE_SQ) {
          const nx = hero.position.x + dx
          const ny = hero.position.y + dy
          if (nx >= 0 && nx < mapSize && ny >= 0 && ny < mapSize) {
            const key = `${nx}-${ny}`
            if (!seen.has(key)) {
              seen.add(key)
              visible.push(key)
            }
          }
        }
      }
    }
  })
  return visible
}

// 获取当前层的 key（主地图为 'main'，地下城为 dungeonId）
function getCurrentLayerKey(state: GameState): string {
  return state.currentLayer === 'dungeon' ? (state.currentDungeonId || 'dungeon') : 'main'
}

// 获取当前层的地图尺寸
function getCurrentMapSize(state: GameState): number {
  if (state.currentLayer === 'dungeon' && state.currentDungeonId) {
    const dung = state.dungeons.find(d => d.id === state.currentDungeonId)
    if (dung) return dung.size
  }
  return state.mapSize || 80
}

// 合并已探索格子：把新可见格子加入当前层已探索集合
function mergeExplored(exploredTiles: Record<string, string[]>, layerKey: string, newVisible: string[]): Record<string, string[]> {
  const prev = new Set(exploredTiles[layerKey] || [])
  newVisible.forEach(k => prev.add(k))
  return { ...exploredTiles, [layerKey]: Array.from(prev) }
}

// 增量合并：仅当确有新格子时才创建新引用。
// 已探索区域很大时（数千格），每步动画全量 Set 重建开销显著；
// 多数情况下英雄在已探索区域内移动，无新格子 → 返回原引用，
// 配合细粒度 selector 可让 GameMap 的 fogOfWar useMemo 跳过重算。
function mergeExploredIncremental(
  exploredTiles: Record<string, string[]>,
  layerKey: string,
  newVisible: string[]
): Record<string, string[]> {
  const prevArr = exploredTiles[layerKey] || []
  const prevSet = new Set(prevArr)
  const additions: string[] = []
  for (let i = 0; i < newVisible.length; i++) {
    const k = newVisible[i]
    if (!prevSet.has(k)) additions.push(k)
  }
  if (additions.length === 0) return exploredTiles // 无新格子，保持引用不变
  return { ...exploredTiles, [layerKey]: prevArr.concat(additions) }
}

interface GameStore extends GameState {
  // Actions
  startNewGame: () => void
  setGamePhase: (phase: GamePhase) => void
  selectHero: (heroId: string | null) => void
  moveHero: (heroId: string, position: Position) => void
  endTurn: () => void
  addResources: (resources: Partial<Resources>) => void
  spendResources: (resources: Partial<Resources>) => boolean
  addHero: (hero: Hero) => void
  addCastle: (castle: Castle) => void
  addMapEntity: (entity: MapEntity) => void
  removeMapEntity: (entityId: string) => void
  updateHero: (heroId: string, updates: Partial<Hero>) => void
  updateCastle: (castleId: string, updates: Partial<Castle>) => void
  // 加速建造：消耗宝石立即完成当前建造中的建筑
  rushConstruction: (castleId: string) => void
  addTask: (task: Task) => void
  completeTask: (taskId: string) => void
  updateFactionRelation: (factionId: string, change: number) => void
  advanceMissionProgress: (targetFactionId: string) => void
  checkGameOver: () => 'win' | 'lose' | null
  // 新增功能
  usePotion: (heroId: string, potionId: string) => void
  // 背包：把物品加入英雄背包
  addItemToInventory: (heroId: string, item: Item) => void
  // 装备物品（从背包取下装备到对应槽位，原装备放回背包）
  equipItem: (heroId: string, itemId: string) => void
  // 卸下装备（从装备槽放回背包）
  unequipItem: (heroId: string, slot: 'weapon' | 'armor' | 'accessory') => void
  levelUpHero: (heroId: string, attributeChoice: 'attack' | 'defense' | 'mana' | 'knowledge') => void
  learnSkill: (heroId: string, skillId: string) => void
  requestAllianceWar: (fromFactionId: string, targetFactionId: string, targetType: 'hero' | 'castle', targetId: string) => void
  respondAllianceWar: (requestId: string, accept: boolean) => void
  occupyCastle: (castleId: string, newOwnerId: string) => void
  repairCastleWall: (castleId: string, amount: number) => void
  produceSiegeEquipment: (castleId: string, equipmentType: 'catapult' | 'ballista' | 'siegeTower') => void
  declareWar: (factionId1: string, factionId2: string) => void
  makePeace: (factionId1: string, factionId2: string) => void
  formAlliance: (factionId1: string, factionId2: string) => void
  checkHeroDeath: (heroId: string) => void
  handleBattleResult: (heroId: string, damage: number) => void
  // 动画状态
  showHeroDeathAnimation: boolean
  setShowHeroDeathAnimation: (show: boolean) => void
  // 当前战斗目标（用于战斗结束后清理地图实体）
  currentBattleEntityId: string | null
  setCurrentBattleEntityId: (id: string | null) => void
  // 当前攻城战目标城堡 id（野战时为 null）
  currentBattleCastleId: string | null
  setCurrentBattleCastleId: (id: string | null) => void
  // 结束战斗并处理后续（移除怪物/给经验/英雄死亡/返回地图）
  finishBattle: (result: 'victory' | 'defeat' | 'draw' | 'retreat') => void
  // 部队调度：在英雄与城堡之间转移兵力（direction: 'toCastle' 英雄->城堡, 'toHero' 城堡->英雄）
  transferUnits: (heroId: string, castleId: string, unitType: string, count: number, direction: 'toCastle' | 'toHero') => void
  // 训练场：升级城堡驻军中的士兵（将 fromType 升级为 toType）
  upgradeUnit: (castleId: string, fromUnitType: string, toUnitType: string, count: number) => void
  // 判断英雄是否在城堡附近（相邻或同格）
  isHeroNearCastle: (heroId: string) => boolean
  // 收取城堡金库（英雄到达城堡周围时自动/手动触发）
  collectCastleGold: (heroId: string) => void
  // 设置城堡税率（0~0.5）
  setTaxRate: (castleId: string, rate: number) => void
  // 回合通知系统（资源获取 / AI 行动 / 建筑/生产完成）
  turnNotifications: { id: string; type: 'resource' | 'ai_action' | 'diplomacy' | 'construction'; message: string }[]
  addTurnNotification: (type: 'resource' | 'ai_action' | 'diplomacy' | 'construction', message: string) => void
  clearTurnNotifications: () => void
  // 待报告活动日志（本回合累积，下回合开始时刷新到 turnNotifications）
  pendingActivityLog: string[]
  addPendingActivity: (msg: string) => void
  // 城堡战斗模式：'raid' 抢夺 / 'siege' 攻城 / null（未选择）
  castleBattleMode: 'raid' | 'siege' | null
  // 城堡战斗选择提示（玩家攻击敌方城堡时弹出抢夺/攻城选择）
  castleBattlePrompt: { castleId: string; heroId: string } | null
  setCastleBattlePrompt: (prompt: { castleId: string; heroId: string } | null) => void
  resolveCastleBattle: (mode: 'raid' | 'siege') => void
  // AI 回合进行中（控制全屏遮罩显示）
  aiTurnActive: boolean
  // 战斗奖励（胜利后展示在结算弹窗）
  battleRewards: {
    exp: number
    gold: number
    items: { name: string; icon: string }[]
    bossKilled: boolean
    levelUp: boolean
    newLevel: number
  } | null
  clearBattleRewards: () => void
  // 中立部队招募提示（战斗力碾压时怪物想加入我方）
  recruitPrompt: { entityId: string; unitType: string; count: number; heroId: string } | null
  acceptRecruit: () => void
  rejectRecruit: () => void
  // 中立部落系统：贿赂（花金币提升好感，≥100归顺）
  bribeTribe: (entityId: string, heroId: string) => void
  // 中立部落系统：升级附属地（消耗资源，提升朝贡等级）
  upgradeVassal: (entityId: string) => void
  // 中立部落系统：AI 攻打中立部落胜利后接管附属
  transferTribeOwnership: (entityId: string, newOwnerFactionId: string) => void
  // 已击杀的 Boss 列表
  killedBosses: string[]
  // 神器：帝王之剑（集齐三大Boss获得）
  hasEmperorSword: boolean
  // 怪物定期刷新：上次刷新回合（每 10 回合刷新一波新怪物）
  lastMonsterRefreshTurn: number
  refreshMonsters: () => void
  // 地下城相关
  enterDungeon: (dungeonId: string, heroId: string) => void
  exitDungeon: (heroId: string) => void
  // 检查并完成任务
  checkTasks: () => void
  // 领取任务奖励
  claimTaskReward: (taskId: string) => void
  claimedTaskIds: string[]
}

// 初始资源（增加初始资源量，让前期发展更顺畅）
const initialResources: Resources = {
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
  temp_action: { name: '疾行药水', type: 'temp_action', value: 3, icon: '💨', description: '本回合行动力+3' }
}

// 技能配置统一从 game/config/skills.ts 导入（SKILL_CONFIGS）
// 升级所需经验（降低前期升级所需经验，加速英雄成长）
export const EXP_FOR_LEVEL = (level: number) => level * 600

// 创建初始英雄
const createInitialHero = (): Hero => ({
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
  skills: [
    { id: 'offense', level: 1 },
    { id: 'logistics', level: 0 }
  ],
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
const createInitialCastle = (): Castle => ({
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
const createEnemyCastle = (id: string, factionId: string, x: number, y: number): Castle => ({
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
const createInitialFactions = (): Faction[] => [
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
    peaceTurns: {}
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
    peaceTurns: {}
  }
]

// 创建初始任务
const createInitialTasks = (): Task[] => [
  {
    id: 'task_1',
    title: '探索未知领域',
    description: '移动英雄探索地图，收集至少3个资源点',
    type: 'main',
    completed: false,
    reward: '1000金币，5宝石',
    rewardData: { gold: 1000, gems: 5 }
  },
  {
    id: 'task_2',
    title: '击败怪物',
    description: '击败地图上的5个怪物营地',
    type: 'main',
    completed: false,
    reward: '经验值+500，500金币',
    rewardData: { gold: 500, exp: 500 }
  },
  {
    id: 'task_3',
    title: '建立外交关系',
    description: '与一个敌对势力达成停战协议',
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

    // 随机选一个弱怪类型
    const monster = weakMonsterPool[Math.floor(Math.random() * weakMonsterPool.length)]
    // 计算数量：目标战力 / 单个战力，至少 5 个
    const count = Math.max(5, Math.floor(targetPower / monster.powerPerUnit))

    entities.push({
      id: `weak_monster_${i}`,
      type: 'monster',
      position: pos,
      data: { unitType: monster.unitType, count }
    })
  }

  return entities
}

// 生成地图实体（实体只会放在可通行地形上，且不重叠）
const generateMapEntities = (terrain: string[][], playerPos?: Position, playerPower?: number): MapEntity[] => {
  const entities: MapEntity[] = []
  const size = terrain.length
  const occupied = new Set<string>()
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
    const p = findNearestPassable(terrain as any, { x: cx, y: cy }, 12)
    if (!p) return null
    if (occupied.has(passKey(p.x, p.y))) {
      // 已占用就再随机
      return randomPassablePos()
    }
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
    entities.push({
      id: `monster_${i}`,
      type: 'monster',
      position: pos,
      data: { unitType, count }
    })
  }

  // 添加三大终极 Boss（分布在地图角落区域，放在可通行格）
  const boss1 = nearPassablePos(72, 8)
  if (boss1) entities.push({ id: 'boss_red_dragon', type: 'monster', position: boss1, data: { unitType: 'BossRedDragon', count: 1, isBoss: true } })
  const boss2 = nearPassablePos(8, 72)
  if (boss2) entities.push({ id: 'boss_lich_king', type: 'monster', position: boss2, data: { unitType: 'BossLichKing', count: 1, isBoss: true } })
  const boss3 = nearPassablePos(72, 72)
  if (boss3) entities.push({ id: 'boss_demon_lord', type: 'monster', position: boss3, data: { unitType: 'BossDemonLord', count: 1, isBoss: true } })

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
    const level = Math.floor(Math.random() * 5) + 1  // 1-5 级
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

// 生成地下城列表
const generateDungeons = (): DungeonMap[] => [
  {
    id: 'dungeon_1',
    name: '幽暗矿坑',
    size: 30,
    entryPosition: { x: 15, y: 15 },
    returnPosition: { x: 40, y: 30 }, // 对应主地图传送点位置
    cleared: false,
    entities: [
      // 地下城内怪物
      ...Array.from({ length: 8 }).map((_, i) => ({
        id: `d1_monster_${i}`,
        type: 'monster' as const,
        position: {
          x: Math.floor(Math.random() * 26) + 2,
          y: Math.floor(Math.random() * 26) + 2
        },
        data: {
          unitType: ['Goblin', 'Spider', 'Bear', 'Werewolf', 'Golem'][i % 5],
          count: Math.floor(Math.random() * 15) + 10
        }
      })),
      // 地下城宝箱
      {
        id: 'd1_chest_1',
        type: 'chest' as const,
        position: { x: 25, y: 25 },
        data: { loot: { type: 'gold', amount: 5000 } }
      },
      // 地下城出口传送点（返回主地图）
      {
        id: 'd1_exit',
        type: 'teleport' as const,
        position: { x: 15, y: 15 },
        data: { isExit: true, name: '返回主地图' }
      }
    ]
  },
  {
    id: 'dungeon_2',
    name: '古墓密道',
    size: 30,
    entryPosition: { x: 15, y: 15 },
    returnPosition: { x: 30, y: 50 },
    cleared: false,
    entities: [
      ...Array.from({ length: 8 }).map((_, i) => ({
        id: `d2_monster_${i}`,
        type: 'monster' as const,
        position: {
          x: Math.floor(Math.random() * 26) + 2,
          y: Math.floor(Math.random() * 26) + 2
        },
        data: {
          unitType: ['Skeleton', 'Zombie', 'Vampire', 'Ghost', 'Witch'][i % 5],
          count: Math.floor(Math.random() * 15) + 10
        }
      })),
      {
        id: 'd2_chest_1',
        type: 'chest' as const,
        position: { x: 25, y: 25 },
        data: { loot: { type: 'gold', amount: 6000 } }
      },
      {
        id: 'd2_exit',
        type: 'teleport' as const,
        position: { x: 15, y: 15 },
        data: { isExit: true, name: '返回主地图' }
      }
    ]
  }
]

// 生成随机战利品
const generateRandomLoot = () => {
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

export const useGameStore = create<GameStore>((set, get) => ({
  // Initial state
  turn: 1,
  phase: 'player',
  resources: initialResources,
  heroes: [],
  castles: [],
  mapEntities: [],
  selectedHero: null,
  gamePhase: 'menu',
  tasks: [],
  factions: [],
  gameOver: null,
  allianceRequests: [],
showHeroDeathAnimation: false,
currentBattleEntityId: null,
currentBattleCastleId: null,
turnNotifications: [],
aiTurnActive: false,
recruitPrompt: null,
pendingActivityLog: [],
castleBattleMode: null,
castleBattlePrompt: null,
  killedBosses: [],
  hasEmperorSword: false,
  lastMonsterRefreshTurn: 0,
  battleRewards: null,
  mapSize: 80,
  terrain: [],
  currentLayer: 'main',
  dungeons: [],
  currentDungeonId: null,
  claimedTaskIds: [],
  monstersKilled: 0,
  resourcesCollected: 0,
  exploredTiles: {},

  // Actions
  startNewGame: () => {
    const MAP_SIZE = 80
    // 生成主地图地形（含森林/沙漠/山脉/水域/雪地/道路，更复杂真实）
    const terrain = generateTerrain(MAP_SIZE, false) as string[][]

    // 强制关键位置可通行：玩家城堡/英雄、敌方城堡/英雄
    const forcePassable = (x: number, y: number) => {
      if (terrain[y] && terrain[y][x]) terrain[y][x] = 'grass'
    }
    // 玩家城堡 (8,8)、英雄 (10,10) 周围一格保证可通行
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        forcePassable(8 + dx, 8 + dy)
        forcePassable(10 + dx, 10 + dy)
      }
    }
    // 敌方城堡位置保证可通行
    forcePassable(65, 12)
    forcePassable(64, 12)
    forcePassable(66, 12)
    forcePassable(12, 65)
    forcePassable(12, 64)
    forcePassable(12, 66)

    // 连通性检查：若玩家起点可达格子太少，则沿边缘再清理一圈保证通行
    if (reachableCount(terrain as any, { x: 10, y: 10 }) < MAP_SIZE * MAP_SIZE * 0.5) {
      for (let i = 0; i < MAP_SIZE; i += 1) {
        forcePassable(i, 10)
        forcePassable(10, i)
      }
    }

    const hero = createInitialHero()
    const castle = createInitialCastle()
    const enemyCastle1 = createEnemyCastle('castle_enemy_1', 'enemy_1', 65, 12)
    const enemyCastle2 = createEnemyCastle('castle_enemy_2', 'enemy_2', 12, 65)
    // 生成地图实体，并传入玩家位置和战力以生成周边弱怪
    const playerPower = calculateHeroPower(hero)
    const entities = generateMapEntities(terrain, hero.position, playerPower)
    const factions = createInitialFactions()
    const tasks = createInitialTasks()
    const dungeons = generateDungeons()

    // 创建两个敌方英雄（之前缺失，导致 AI 回合无英雄可行动、无行动通知）
    // 敌方英雄放在其城堡附近的可通行格上
    const eh1Pos = findNearestPassable(terrain as any, { x: 65, y: 12 }, 6) || { x: 65, y: 12 }
    const eh2Pos = findNearestPassable(terrain as any, { x: 12, y: 65 }, 6) || { x: 12, y: 65 }
    const enemyHero1: Hero = {
      id: 'hero_enemy_1',
      name: '莫甘娜',
      factionId: 'enemy_1',
      level: 2,
      exp: 0,
      hp: 120,
      maxHp: 120,
      mana: 15,
      maxMana: 15,
      attributes: { attack: 3, defense: 3, mana: 15, knowledge: 6 },
      skills: [{ id: 'offense', level: 1 }],
      skillPoints: 0,
      equipment: { weapon: null, armor: null, accessory: null },
      potions: [],
      buffs: [],
      actionPoints: 5,
      maxActionPoints: 5,
      position: eh1Pos,
      army: { slots: [
        { unitType: 'Goblin', count: 25, followingHero: true },
        { unitType: 'Orc', count: 12, followingHero: true }
      ] },
      inventory: []
    }
    const enemyHero2: Hero = {
      id: 'hero_enemy_2',
      name: '死亡领主',
      factionId: 'enemy_2',
      level: 2,
      exp: 0,
      hp: 130,
      maxHp: 130,
      mana: 12,
      maxMana: 12,
      attributes: { attack: 4, defense: 2, mana: 12, knowledge: 5 },
      skills: [{ id: 'defense_skill', level: 1 }],
      skillPoints: 0,
      equipment: { weapon: null, armor: null, accessory: null },
      potions: [],
      buffs: [],
      actionPoints: 5,
      maxActionPoints: 5,
      position: eh2Pos,
      army: { slots: [
        { unitType: 'Skeleton', count: 30, followingHero: true },
        { unitType: 'Zombie', count: 15, followingHero: true }
      ] },
      inventory: []
    }

    // ★ 重新计算所有势力的真实战力（替代 createInitialFactions 中硬编码的 100/150/120）
    // 此前硬编码值远低于实际战力（英雄+驻军），导致外交面板开局就显示过低
    const allHeroes = [hero, enemyHero1, enemyHero2]
    const allCastles = [castle, enemyCastle1, enemyCastle2]
    const factionsWithRealPower = factions.map(faction => ({
      ...faction,
      power: calculateFactionPower(
        { heroes: allHeroes, castles: allCastles } as GameState,
        faction.id
      )
    }))

    set({
      turn: 1,
      phase: 'player',
      resources: initialResources,
      heroes: [hero, enemyHero1, enemyHero2],
      castles: [castle, enemyCastle1, enemyCastle2],
      mapEntities: entities,
      selectedHero: hero.id,
      gamePhase: 'map',
      tasks,
      factions: factionsWithRealPower,
      gameOver: null,
      allianceRequests: [],
      mapSize: MAP_SIZE,
      terrain,
      currentLayer: 'main',
      dungeons,
      currentDungeonId: null,
      killedBosses: [],
      hasEmperorSword: false,
      lastMonsterRefreshTurn: 0,
claimedTaskIds: [],
turnNotifications: [],
aiTurnActive: false,
recruitPrompt: null,
battleRewards: null,
      monstersKilled: 0,
      resourcesCollected: 0,
      pendingActivityLog: [],
      castleBattleMode: null,
      castleBattlePrompt: null,
      // 初始化战争迷雾：基于玩家英雄初始视野
      exploredTiles: { main: computeVisibleTiles([hero], MAP_SIZE) }
    })
  },

  setGamePhase: (phase) => set({ gamePhase: phase }),

  selectHero: (heroId) => set({ selectedHero: heroId }),

  moveHero: (heroId, position) => {
    const state = get()
    const hero = state.heroes.find(h => h.id === heroId)
    if (!hero) return
    if (hero.position.x === position.x && hero.position.y === position.y) return

    // 获取当前层地形（主地图 / 地下城）
    const getActiveTerrain = (): string[][] => {
      if (state.currentLayer === 'dungeon' && state.currentDungeonId) {
        const dung = state.dungeons.find(d => d.id === state.currentDungeonId)
        if (dung?.terrain && dung.terrain.length) return dung.terrain
        // 兜底：现场生成一份（不持久化，仅用于本次寻路）
        return generateTerrain(dung?.size || 30, true, state.currentDungeonId) as unknown as string[][]
      }
      return state.terrain && state.terrain.length ? state.terrain : generateTerrain(state.mapSize || 80, false) as unknown as string[][]
    }
    const terrain = getActiveTerrain()

    // BFS 寻路（绕开山脉/水域等障碍）
    let path = findPath(terrain as any, hero.position, position)
    if (!path || path.length === 0) {
      // 找不到路径：原地不动（仅玩家英雄提示，AI静默）
      if (hero.factionId === 'player') {
        ui.toast.warning(`${hero.name} 无法到达该位置（路径被阻挡）`)
      }
      return
    }

    // 受行动力限制：截断路径
    if (path.length > hero.actionPoints) {
      path = path.slice(0, hero.actionPoints)
    }
    if (path.length === 0) return

    const layerKey = getCurrentLayerKey(state)
    const mapSize = getCurrentMapSize(state)

    // 处理某个格子上的实体（自动吃资源/宝箱；遇敌开战；传送）
    // 返回 true 表示应中断后续移动
    const handleEntityAt = (pos: Position): boolean => {
      const cur = get()
      const curHero = cur.heroes.find(h => h.id === heroId)
      if (!curHero) return true

      const inDungeon = cur.currentLayer === 'dungeon' && cur.currentDungeonId

      // ★ 攻城战检测：玩家英雄踩到敌方城堡 → 弹出抢夺/攻城选择（中断移动）
      // 注意：仅在主地图层检测（地下城无城堡）；AI 英雄攻城由 AIManager 自动结算，不走战斗界面
      if (!inDungeon) {
        const castle = cur.castles.find(c => c.position.x === pos.x && c.position.y === pos.y)
        if (castle && castle.owner === 'enemy' && curHero.factionId === 'player') {
          // 驻军为空且城墙已破 → 直接占领（避免空战斗）
          if (castle.garrison.slots.length === 0 && castle.wallHp <= castle.maxWallHp * 0.1) {
            get().occupyCastle(castle.id, 'player')
            return true
          }
          // 弹出抢夺/攻城选择（不直接进入战斗，等待玩家选择）
          set({
            castleBattlePrompt: { castleId: castle.id, heroId: curHero.id },
            currentBattleCastleId: castle.id,
            currentBattleEntityId: null
          })
          return true // 中断移动，等待玩家选择抢夺或攻城
        }
      }

      const activeEntities = inDungeon
        ? (cur.dungeons.find(d => d.id === cur.currentDungeonId)?.entities || [])
        : cur.mapEntities
      const entity = activeEntities.find(e => e.position.x === pos.x && e.position.y === pos.y)
      if (!entity) return false

      const removeEntityFromCurrentLayer = (entityId: string) => {
        if (inDungeon) {
          return {
            dungeons: cur.dungeons.map(d =>
              d.id === cur.currentDungeonId
                ? { ...d, entities: d.entities.filter(e => e.id !== entityId) }
                : d
            )
          }
        }
        return { mapEntities: cur.mapEntities.filter(e => e.id !== entityId) }
      }

      if (entity.type === 'resource') {
        // 自动拾取资源，继续移动
        const resourceType = entity.data.resourceType as keyof Resources
        const amount = entity.data.amount
        const newResources = { ...cur.resources }
        newResources[resourceType] += amount
        set({
          resources: newResources,
          ...removeEntityFromCurrentLayer(entity.id),
          resourcesCollected: cur.resourcesCollected + 1
        })
        get().checkTasks()
        ui.toast.success(`拾取 ${amount} ${RESOURCE_NAMES[resourceType] || '资源'}`)
        return false // 继续移动
      } else if (entity.type === 'chest') {
        // 自动开宝箱，继续移动
        const loot = entity.data.loot
        const newResources = { ...cur.resources }
        let lootMsg = '获得宝箱'
        if (loot.type === 'gold') {
          // 宝箱金币按商会等级加成：+10% × 商会等级
          const nearestPlayerCastle = cur.castles
            .filter(c => c.owner === 'player')
            .sort((a, b) =>
              (Math.abs(a.position.x - curHero.position.x) + Math.abs(a.position.y - curHero.position.y)) -
              (Math.abs(b.position.x - curHero.position.x) + Math.abs(b.position.y - curHero.position.y))
            )[0]
          const chamberLevel = nearestPlayerCastle?.buildings.find(b => b.type === 'chamber_of_commerce')?.level || 0
          const boostedAmount = Math.floor(loot.amount * (1 + chamberLevel * 0.1))
          newResources.gold += boostedAmount
          lootMsg = `宝箱：获得 ${boostedAmount} 金币${chamberLevel > 0 ? `（商会加成 +${chamberLevel * 10}%）` : ''}`
        } else if (loot.type === 'resource') {
          newResources[loot.resourceType as keyof Resources] += loot.amount
          lootMsg = `宝箱：获得 ${loot.amount} ${RESOURCE_NAMES[loot.resourceType] || '资源'}`
        } else if (loot.type === 'equipment') {
          // 装备加入英雄背包
          const newItem: Item = {
            id: `item_${Date.now()}`,
            name: loot.itemName || '神秘装备',
            type: 'weapon',
            attack: 3,
            levelRequired: 1,
            special: '从宝箱中获得的装备'
          }
          get().addItemToInventory(curHero.id, newItem)
          lootMsg = `宝箱：获得装备 ${newItem.name}`
        } else if (loot.type === 'potion') {
          // 药水加入英雄背包
          const newPotion: Potion = {
            id: `potion_${Date.now()}`,
            name: loot.name || '治疗药水',
            type: 'heal_hp',
            value: loot.value || 50,
            icon: '🧪',
            description: '从宝箱中获得的药水'
          }
          get().updateHero(curHero.id, {
            potions: [...curHero.potions, newPotion]
          })
          lootMsg = `宝箱：获得 ${newPotion.name}`
        }
        set({
          resources: newResources,
          ...removeEntityFromCurrentLayer(entity.id)
        })
        ui.toast.success(lootMsg)
        return false // 继续移动
      } else if (entity.type === 'monster') {
        // 遇敌开战，中断移动
        const unitConfig = UNIT_CONFIGS[entity.data.unitType]
        const isBoss = unitConfig?.isBoss === true
        const heroPower = calculateHeroPower(curHero)
        const monsterPower = calculateMonsterPower(entity.data.unitType, entity.data.count)

        // ★ AI 英雄遇怪物：自动结算，不进入战斗界面
        // 修复 bug：AI 回合时 AI 英雄踩到怪物会错误触发战斗界面，且无玩家英雄时战斗地图为空
        if (curHero.factionId !== 'player') {
          if (heroPower >= monsterPower * 1.2) {
            // AI 英雄击败怪物：移除怪物实体
            set({ ...removeEntityFromCurrentLayer(entity.id) })
          } else {
            // AI 英雄不敌怪物：受到伤害（HP 损失 30%），怪物保留
            const damage = Math.floor(curHero.maxHp * 0.3)
            set({
              heroes: cur.heroes.map(h =>
                h.id === curHero.id ? { ...h, hp: Math.max(1, h.hp - damage) } : h
              )
            })
          }
          return true // 中断移动
        }

        // 玩家英雄：正常触发战斗界面或招募提示
        if (!isBoss && heroPower >= monsterPower * 3 && Math.random() < 0.8) {
          set({
            recruitPrompt: {
              entityId: entity.id,
              unitType: entity.data.unitType,
              count: entity.data.count,
              heroId: curHero.id
            }
          })
        } else {
          // 防御性清除 currentBattleCastleId，避免上次取消城堡战斗残留导致错误进入攻城战
          set({ gamePhase: 'battle', currentBattleEntityId: entity.id, currentBattleCastleId: null })
        }
        return true // 中断
      } else if (entity.type === 'teleport') {
        // 传送，中断移动
        if (entity.data.isExit) {
          get().exitDungeon(curHero.id)
        } else if (entity.data.dungeonId) {
          get().enterDungeon(entity.data.dungeonId, curHero.id)
        }
        return true // 中断
      }
      // neutral_city / artifact / neutral_tribe：到达即停（不再继续移动）
      // 中立部落通过 MapEntityInfo 弹窗交互（攻打/贿赂/升级），不自动开战
      return true
    }

    // 玩家方英雄：逐格动画移动，每步重绘地图、更新战争迷雾，并自动处理途中实体
    if (hero.factionId === 'player') {
      let idx = 0
      const STEP_MS = 90
      const step = () => {
        const cur = get()
        if (idx >= path!.length) {
          AudioManager.play('move')
          // 玩家英雄移动结束后自动收取相邻城堡金库税收
          get().collectCastleGold(heroId)
          return
        }
        const next = path![idx]
        // 先检查目标格实体：遇敌/传送则原地中断（不走进去，保持当前格）
        // 这里采用“走进该格再触发”的方式：更新位置后处理实体
        const heroes = cur.heroes.map(h =>
          h.id === heroId
            ? { ...h, position: next, actionPoints: Math.max(0, h.actionPoints - 1) }
            : h
        )
        // 性能优化：只有移动的英雄视野会变化，无需重算所有玩家英雄；
        // 增量合并在无新揭示格子时返回原引用，避免 GameMap fogOfWar 无谓重算
        const movedHero = heroes.find(h => h.id === heroId)!
        const exploredTiles = mergeExploredIncremental(
          cur.exploredTiles,
          layerKey,
          computeVisibleTiles([movedHero], mapSize)
        )
        set({ heroes, exploredTiles })
        if (idx === 0) AudioManager.play('move')

        // 处理该格实体
        const stop = handleEntityAt(next)
        idx++
        if (stop) return // 中断后续移动
        setTimeout(step, STEP_MS)
      }
      step()
      return
    }

    // AI 英雄：直接跳到路径终点（不逐格动画），扣行动力，处理终点实体
    const finalPos = path[path.length - 1]
    const updatedHeroes = state.heroes.map(h =>
      h.id === heroId
        ? { ...h, position: finalPos, actionPoints: Math.max(0, h.actionPoints - path.length) }
        : h
    )
    // AI 英雄移动不影响玩家视野（computeVisibleTiles 只用 player 英雄），无需更新 exploredTiles
    set({ heroes: updatedHeroes })
    handleEntityAt(finalPos)
  },

  endTurn: () => {
    const state = get()

    // 计算资源产出
    let production: Resources = { gold: 0, wood: 0, ore: 0, gems: 0, sulfur: 0, mercury: 0, food: 0 }

    state.castles.forEach(castle => {
      if (castle.owner === 'player') {
        // 商会加成：市场金币收益 +10% × 商会等级 + 商会自身额外 100 金币 × 商会等级
        const marketBuilding = castle.buildings.find(b => b.type === 'market')
        const chamberBuilding = castle.buildings.find(b => b.type === 'chamber_of_commerce')
        // 市场基础产出（单独处理以便商会加成）
        if (marketBuilding) {
          const marketConfig = BUILDING_CONFIGS.market
          const baseProd = marketConfig.production!(marketBuilding.level)
          const baseGold = baseProd.gold || 0
          production.gold += baseGold
          // 商会百分比加成
          if (chamberBuilding) {
            const chamberBoost = Math.floor(baseGold * 0.1 * chamberBuilding.level)
            production.gold += chamberBoost
          }
        }
        // 其他建筑（含商会自身的 production = 100×等级）
        castle.buildings.forEach(building => {
          if (building.type === 'market') return  // 已单独处理
          const config = BUILDING_CONFIGS[building.type]
          if (config?.production) {
            const prod = config.production(building.level)
            Object.entries(prod).forEach(([key, val]) => {
              if (val) {
                production[key as keyof Resources] += val
              }
            })
          }
        })
      }
    })

    // 重置英雄行动力，更新buff持续回合
    let updatedHeroes = state.heroes.map(hero => {
      const updatedBuffs = hero.buffs
        .map(buff => ({ ...buff, remainingTurns: buff.remainingTurns - 1 }))
        .filter(buff => buff.remainingTurns > 0)

      return {
        ...hero,
        actionPoints: hero.maxActionPoints,
        buffs: updatedBuffs
      }
    })

    // 食物消耗：每个英雄 2 食物，每个士兵 1 食物
    let foodConsumption = 0
    updatedHeroes.forEach(hero => {
      if (hero.factionId === 'player' && hero.hp > 0) {
        foodConsumption += 2
        hero.army.slots.forEach(slot => {
          foodConsumption += slot.count
        })
      }
    })

    let currentFood = state.resources.food + production.food - foodConsumption
    let desertionMessage = ''

    // 食物不足 → 士兵逃亡
    if (currentFood < 0) {
      currentFood = 0
      // 每个玩家英雄的部队逃亡 10%（少于1则固定逃亡1个）
      updatedHeroes = updatedHeroes.map(hero => {
        if (hero.factionId !== 'player' || hero.hp <= 0) return hero
        const newSlots = hero.army.slots.map(slot => {
          const desertion = Math.max(1, Math.floor(slot.count * 0.1))
          const newCount = Math.max(0, slot.count - desertion)
          return { ...slot, count: newCount }
        }).filter(s => s.count > 0)
        return { ...hero, army: { slots: newSlots } }
      })
      desertionMessage = '⚠️ 食物耗尽！部队发生逃亡（每支部队损失10%兵力）'
    }

    // ========== 中立部落系统：每回合处理 ==========
    // 1) 中立部落（未被附属）：原始部队每回合按级别增加
    // 2) 玩家附属地：按朝贡等级朝贡资源给玩家
    // 3) AI 附属地：朝贡资源给对应 AI 势力（直接加到 AI 资源池，AIManager 内部处理；这里只显示通知）
    let tribeGrowthMessage = ''
    let playerTributeMessage = ''
    const updatedMapEntities = state.mapEntities.map(entity => {
      if (entity.type !== 'neutral_tribe') return entity
      const data = entity.data
      if (data.ownerFactionId === null) {
        // 中立：原始部队每回合按级别增加
        const growthPerSlot = data.level * 2  // 每个部队每回合 +level*2 个
        const newArmy = data.originalArmy.map((slot: { unitType: string; count: number }) => ({
          unitType: slot.unitType,
          count: slot.count + growthPerSlot
        }))
        return { ...entity, data: { ...data, originalArmy: newArmy } }
      } else if (data.ownerFactionId === 'player') {
// 玩家附属地朝贡：金币 100*level*tributeLevel，食物 8*level*tributeLevel
const tributeGold = 100 * data.level * (data.tributeLevel || 1)
const tributeFood = 8 * data.level * (data.tributeLevel || 1)
        production.gold += tributeGold
        production.food += tributeFood
        if (!playerTributeMessage) {
          playerTributeMessage = `🏛️ 附属地朝贡：${data.name} +${tributeGold}金币 +${tributeFood}食物`
        } else {
          playerTributeMessage += `；${data.name} +${tributeGold}金币 +${tributeFood}食物`
        }
        return entity
      } else {
        // AI 势力附属地：朝贡通知（实际资源由 AIManager 处理，这里仅记录）
        return entity
      }
    })

    // 收集本回合新中立部队出现的信息（仅记录新部落增长通知，太频繁则不通知）
    void tribeGrowthMessage

    // 更新派系关系（停战后友好值慢慢提升，停战回合减少）
    // 同时重算每个势力的整体战力 = 所有英雄战力 + 所有城堡驻军战力
    const updatedFactions = state.factions.map(faction => {
      let newRelation = faction.relation
      if (!faction.isPlayer && faction.relation < 0) {
        newRelation = Math.min(0, faction.relation + 1)
      }

      // 减少停战回合
      const newPeaceTurns: Record<string, number> = {}
      Object.entries(faction.peaceTurns).forEach(([targetId, turns]) => {
        if (turns > 0) {
          newPeaceTurns[targetId] = turns - 1
        }
      })

      return {
        ...faction,
        relation: newRelation,
        peaceTurns: newPeaceTurns,
        power: calculateFactionPower(state, faction.id)
      }
    })

    // 检查游戏结束条件
    const gameOver = get().checkGameOver()

    // 建筑建造进度推进 + 人口增长 + 税收累积
    const constructionMessages: string[] = []
    const updatedCastles = state.castles.map(castle => {
      if (castle.owner !== 'player') return castle
      // ===== 人口增长（受税率影响）=====
      // 人口上限由城墙等级派生：floor(maxWallHp/50)*100
      // 增长率公式：growthRate = 0.08 - taxRate × 0.32（转折点 25%）
      //   税率 0%  → +8%/回合（低税吸引移民，快速增长）
      //   税率 10% → +4.8%/回合（默认平衡点）
      //   税率 25% → 0%（零增长转折点）
      //   税率 30% → -1.6%/回合（开始流失）
      //   税率 50% → -8%/回合（高税导致人口严重流失）
      const newMaxPop = Math.floor(castle.maxWallHp / 50) * 100
      const growthRate = 0.08 - castle.taxRate * 0.32
      const growth = Math.floor(newMaxPop * growthRate)
      // 人口流失时不能低于 0；增长时不能超过上限
      const newPop = Math.max(0, Math.min(newMaxPop, castle.population + growth))
      let updated: Castle = { ...castle, maxPopulation: newMaxPop, population: newPop }

      // ===== 税收累积：taxGold = floor(population * taxRate * taxOfficeLevel) =====
      // 仅当城堡建有税收所时产出，金币累积在城堡金库（不自动计入总账）
      const taxOffice = updated.buildings.find(b => b.type === 'tax_office')
      if (taxOffice) {
        const taxGold = Math.floor(updated.population * updated.taxRate * taxOffice.level)
        if (taxGold > 0) {
          updated = { ...updated, gold: updated.gold + taxGold }
        }
      }

      // ===== 建造进度推进 =====
      if (!updated.construction) return updated
      const con = updated.construction
      const newRemaining = con.remainingTurns - 1
      if (newRemaining <= 0) {
        // 建造完成
        const buildingConfig = BUILDING_CONFIGS[con.type]
        const existingBuilding = updated.buildings.find(b => b.type === con.type)
        let newBuildings: Building[]
        if (existingBuilding) {
          newBuildings = updated.buildings.map(b =>
            b.type === con.type ? { ...b, level: con.targetLevel } : b
          )
        } else {
          newBuildings = [...updated.buildings, { id: `building_${Date.now()}_${con.type}`, type: con.type, level: con.targetLevel }]
        }
        constructionMessages.push(`🏗️ ${buildingConfig.name} 升级到 Lv.${con.targetLevel}！`)
        return { ...updated, buildings: newBuildings, construction: null }
      }
      return { ...updated, construction: { ...con, remainingTurns: newRemaining } }
    })

    set({
      turn: state.turn + 1,
      phase: 'ai',
      resources: {
        gold: state.resources.gold + production.gold,
        wood: state.resources.wood + production.wood,
        ore: state.resources.ore + production.ore,
        gems: state.resources.gems + production.gems,
        sulfur: state.resources.sulfur + production.sulfur,
        mercury: state.resources.mercury + production.mercury,
        food: currentFood
      },
      heroes: updatedHeroes,
      factions: updatedFactions,
      mapEntities: updatedMapEntities,
      castles: updatedCastles,
      gameOver
    })

    // 建造完成提示（写入待报告活动日志，下一回合开始时在回合报告中显示）
    constructionMessages.forEach(msg => get().addPendingActivity(msg))

    // 食物耗尽逃亡提示
    if (desertionMessage) {
      ui.toast.error(desertionMessage)
    }
    // 附属地朝贡提示
    if (playerTributeMessage) {
      ui.toast.success(playerTributeMessage)
    }

    // ===== AI 回合：显示全屏遮罩，执行 AI 行动，完成后关闭 =====
    // 开启全屏遮罩（先渲染，AI 行动放到下一帧执行）
    set({ aiTurnActive: true })

    setTimeout(() => {
      const currentState = get()
      const aiFactions = currentState.factions.filter(f => !f.isPlayer)

      // 清空上一回合通知，准备收集本回合 AI 行动
      get().clearTurnNotifications()

      // 同步执行所有 AI 势力行动
      aiFactions.forEach(faction => {
        // AI外交决策
        AIManager.executeAIDiplomacy(faction.id)
        // AI行动决策
        AIManager.executeAITurn(faction.id)
      })

      // ★ 重新计算所有势力战力（AI 招兵/升级后战力已变化，需用最新状态更新 faction.power）
      // 此前 endTurn 开头用旧 state 计算的 power 不含本回合 AI 成长，导致外交面板显示偏低
      const updatedState = get()
      const refreshedFactions = updatedState.factions.map(faction => ({
        ...faction,
        power: calculateFactionPower(updatedState, faction.id)
      }))

      // 添加资源获取通知（玩家本回合产出）
      const resourceParts: string[] = []
      if (production.gold > 0) resourceParts.push(`金币 +${production.gold}`)
      if (production.wood > 0) resourceParts.push(`木材 +${production.wood}`)
      if (production.ore > 0) resourceParts.push(`矿石 +${production.ore}`)
      if (production.gems > 0) resourceParts.push(`宝石 +${production.gems}`)
      if (production.sulfur > 0) resourceParts.push(`硫磺 +${production.sulfur}`)
      if (production.mercury > 0) resourceParts.push(`水晶 +${production.mercury}`)
      if (production.food > 0) resourceParts.push(`食物 +${production.food}`)
      if (foodConsumption > 0) resourceParts.push(`食物消耗 -${foodConsumption}`)
      if (resourceParts.length > 0) {
        get().addTurnNotification('resource', `第 ${state.turn + 1} 回合收支：${resourceParts.join('，')}`)
      }

      // 刷新待报告活动日志到回合报告（建筑/训练/生产/制造完成等）
      const pendingLog = get().pendingActivityLog
      if (pendingLog.length > 0) {
        pendingLog.forEach(msg => {
          get().addTurnNotification('construction', msg)
        })
        set({ pendingActivityLog: [] })
      }

      // 检查任务（停战/外交任务可能因 AI 行动而完成）
      get().checkTasks()

      // 怪物定期刷新：每 10 回合在地图上刷新一批新怪物（不同级别不同战力）
      const newTurn = state.turn + 1
      if (newTurn - (get().lastMonsterRefreshTurn || 0) >= 10) {
        get().refreshMonsters()
      }

      // AI 行动完成，关闭遮罩并切回玩家回合
      // ★ 防御性修复：强制重置 gamePhase 为 'map'
      // 防止 AI 回合期间因任何原因（如 AI 英雄踩到怪物）错误设置了 gamePhase: 'battle'
      // 导致 AI 回合结束后战斗界面被触发
      // ★ 同步刷新所有势力 power（含本回合 AI 招兵/升级后的真实战力，避免外交面板显示偏低）
      set({ aiTurnActive: false, phase: 'player', gamePhase: 'map', factions: refreshedFactions })

      // ★ 自动存档：在新玩家回合开始时写入自动存档槽位（每回合一次）
      // 此时状态已更新为新回合（turn 已 +1，资源/英雄已结算，AI 行动已完成）
      try {
        useSaveStore.getState().autoSave()
      } catch (e) {
        console.error('自动存档失败（不影响游戏继续）', e)
      }
    }, 400)
  },

  addResources: (resources) => {
    const state = get()
    const newResources = { ...state.resources }
    Object.entries(resources).forEach(([key, value]) => {
      if (value) {
        newResources[key as keyof Resources] += value
      }
    })
    set({ resources: newResources })
  },

  spendResources: (resources) => {
    const state = get()
    const newResources = { ...state.resources }
    
    // 检查是否有足够资源
    for (const [key, value] of Object.entries(resources)) {
      if (value && newResources[key as keyof Resources] < value) {
        return false
      }
    }
    
    // 扣除资源
    for (const [key, value] of Object.entries(resources)) {
      if (value) {
        newResources[key as keyof Resources] -= value
      }
    }
    
    set({ resources: newResources })
    return true
  },

  addHero: (hero) => {
    const state = get()
    set({ heroes: [...state.heroes, hero] })
  },

  addCastle: (castle) => {
    const state = get()
    set({ castles: [...state.castles, castle] })
  },

  addMapEntity: (entity) => {
    const state = get()
    set({ mapEntities: [...state.mapEntities, entity] })
  },

  removeMapEntity: (entityId) => {
    const state = get()
    set({ mapEntities: state.mapEntities.filter(e => e.id !== entityId) })
  },

  updateHero: (heroId, updates) => {
    const state = get()
    set({
      heroes: state.heroes.map(h => h.id === heroId ? { ...h, ...updates } : h)
    })
  },

  updateCastle: (castleId, updates) => {
    const state = get()
    set({
      castles: state.castles.map(c => c.id === castleId ? { ...c, ...updates } : c)
    })
  },

  // 加速建造：消耗宝石立即完成当前建造中的建筑
  // 每剩余 1 回合需要 3 颗宝石，让玩家能更快解锁高级兵种
  rushConstruction: (castleId) => {
    const state = get()
    const castle = state.castles.find(c => c.id === castleId)
    if (!castle || !castle.construction) {
      ui.toast.error('当前没有正在建造的建筑')
      return
    }
    const con = castle.construction
    const gemCost = con.remainingTurns * 3
    if (state.resources.gems < gemCost) {
      ui.toast.error(`宝石不足，需要 ${gemCost} 颗宝石加速建造`)
      return
    }

    // 完成建造
    const buildingConfig = BUILDING_CONFIGS[con.type]
    const existingBuilding = castle.buildings.find(b => b.type === con.type)
    let newBuildings: Building[]
    if (existingBuilding) {
      newBuildings = castle.buildings.map(b =>
        b.type === con.type ? { ...b, level: con.targetLevel } : b
      )
    } else {
      newBuildings = [...castle.buildings, { id: `building_${Date.now()}_${con.type}`, type: con.type, level: con.targetLevel }]
    }

    set({
      resources: { ...state.resources, gems: state.resources.gems - gemCost },
      castles: state.castles.map(c =>
        c.id === castleId ? { ...c, buildings: newBuildings, construction: null } : c
      )
    })
    ui.toast.success(`🏗️ ${buildingConfig.name} 加速完成，升级到 Lv.${con.targetLevel}！消耗 ${gemCost} 颗宝石`)
  },

  addTask: (task) => {
    const state = get()
    set({ tasks: [...state.tasks, task] })
  },

  completeTask: (taskId) => {
    const state = get()
    set({
      tasks: state.tasks.map(t => t.id === taskId ? { ...t, completed: true } : t)
    })
  },

  updateFactionRelation: (factionId, change) => {
    const state = get()
    set({
      factions: state.factions.map(f =>
        f.id === factionId ? { ...f, relation: f.relation + change } : f
      )
    })
  },

  // 推进玩家对某势力的外交任务进度（完成当前任务后调用）
  advanceMissionProgress: (targetFactionId) => {
    const state = get()
    set({
      factions: state.factions.map(f => {
        if (f.id !== 'player') return f
        const current = f.missionProgress?.[targetFactionId] ?? 0
        return {
          ...f,
          missionProgress: { ...(f.missionProgress || {}), [targetFactionId]: current + 1 }
        }
      })
    })
  },

  checkGameOver: () => {
    const state = get()

    // 检查玩家是否失败（所有城堡被占领且所有英雄阵亡）
    const playerCastles = state.castles.filter(c => c.owner === 'player')
    const playerHeroes = state.heroes.filter(h => h.factionId === 'player')

    if (playerCastles.length === 0 && playerHeroes.length === 0) {
      return 'lose'
    }

    // 检查其他派系是否失败
    const enemyFactions = state.factions.filter(f => !f.isPlayer)
    const allEnemiesDefeated = enemyFactions.every(faction => {
      const factionCastles = state.castles.filter(c => faction.castles.includes(c.id))
      const factionHeroes = state.heroes.filter(h => faction.heroes.includes(h.id))
      return factionCastles.length === 0 && factionHeroes.length === 0
    })

    if (allEnemiesDefeated) {
      return 'win'
    }

    return null
  },

  // 使用药水
  usePotion: (heroId, potionId) => {
    const state = get()
    const hero = state.heroes.find(h => h.id === heroId)
    if (!hero) return

    const potion = hero.potions.find(p => p.id === potionId)
    if (!potion) return

    let updatedHero = { ...hero }
    let updatedResources = { ...state.resources }

    // 根据药水类型应用效果
    switch (potion.type) {
      case 'heal_hp':
        updatedHero.hp = Math.min(hero.maxHp, hero.hp + potion.value)
        break
      case 'heal_mana':
        updatedHero.mana = Math.min(hero.maxMana, hero.mana + potion.value)
        break
      case 'buff_attack':
        updatedHero.buffs = [...hero.buffs, {
          id: `buff_${Date.now()}`,
          type: 'attack',
          value: potion.value,
          remainingTurns: potion.duration || 10
        }]
        break
      case 'buff_defense':
        updatedHero.buffs = [...hero.buffs, {
          id: `buff_${Date.now()}`,
          type: 'defense',
          value: potion.value,
          remainingTurns: potion.duration || 10
        }]
        break
      case 'temp_action':
        updatedHero.actionPoints += potion.value
        break
    }

    // 移除使用的药水
    updatedHero.potions = hero.potions.filter(p => p.id !== potionId)

    set({
      heroes: state.heroes.map(h => h.id === heroId ? updatedHero : h),
      resources: updatedResources
    })
  },

  // 把物品加入英雄背包
  addItemToInventory: (heroId, item) => {
    const state = get()
    const hero = state.heroes.find(h => h.id === heroId)
    if (!hero) return
    const inventory = hero.inventory || []
    set({
      heroes: state.heroes.map(h =>
        h.id === heroId
          ? { ...h, inventory: [...inventory, item] }
          : h
      )
    })
  },

  // 装备物品：从背包取出装备到对应槽位，原装备放回背包
  equipItem: (heroId, itemId) => {
    const state = get()
    const hero = state.heroes.find(h => h.id === heroId)
    if (!hero) return
    const inventory = hero.inventory || []
    const item = inventory.find(i => i.id === itemId)
    if (!item) return

    const slotKey = item.type as 'weapon' | 'armor' | 'accessory'
    const previousEquipped = hero.equipment[slotKey]
    const newInventory = inventory.filter(i => i.id !== itemId)
    if (previousEquipped) {
      newInventory.push(previousEquipped)
    }

    set({
      heroes: state.heroes.map(h =>
        h.id === heroId
          ? {
              ...h,
              equipment: { ...h.equipment, [slotKey]: item },
              inventory: newInventory
            }
          : h
      )
    })
  },

  // 卸下装备：从装备槽放回背包
  unequipItem: (heroId, slot) => {
    const state = get()
    const hero = state.heroes.find(h => h.id === heroId)
    if (!hero) return
    const equipped = hero.equipment[slot]
    if (!equipped) return

    const inventory = hero.inventory || []
    set({
      heroes: state.heroes.map(h =>
        h.id === heroId
          ? {
              ...h,
              equipment: { ...h.equipment, [slot]: null },
              inventory: [...inventory, equipped]
            }
          : h
      )
    })
  },

  // 英雄死亡机制
  checkHeroDeath: (heroId: string) => {
    const state = get()
    const hero = state.heroes.find(h => h.id === heroId)
    if (!hero || hero.hp > 0) return

    // 播放阵亡音效
    AudioManager.play('heroDeath')

    // 英雄死亡，部队返回最近的城堡
    const nearestCastle = state.castles
      .filter(c => c.owner === 'player')
      .sort((a, b) => {
        const distA = Math.abs(a.position.x - hero.position.x) + Math.abs(a.position.y - hero.position.y)
        const distB = Math.abs(b.position.x - hero.position.x) + Math.abs(b.position.y - hero.position.y)
        return distA - distB
      })[0]

    if (nearestCastle) {
      // 将英雄部队转移到城堡驻军（不可变更新：重建 slots 数组，避免污染原 state）
      const mergedSlots = [...nearestCastle.garrison.slots]
      hero.army.slots.forEach(slot => {
        const existingIdx = mergedSlots.findIndex(s => s.unitType === slot.unitType)
        if (existingIdx >= 0) {
          mergedSlots[existingIdx] = {
            ...mergedSlots[existingIdx],
            count: mergedSlots[existingIdx].count + slot.count
          }
        } else {
          mergedSlots.push({ ...slot, followingHero: false })
        }
      })
      const updatedGarrison = { ...nearestCastle.garrison, slots: mergedSlots }

      // 触发死亡动画
      set({ showHeroDeathAnimation: true })

      // 移除英雄，并自动选择下一个玩家英雄（如果没有则清空）
      const remainingHeroes = state.heroes.filter(h => h.id !== heroId)
      const nextHero = remainingHeroes.find(h => h.factionId === 'player' && h.hp > 0)
      set({
        castles: state.castles.map(c =>
          c.id === nearestCastle.id
            ? { ...c, garrison: updatedGarrison }
            : c
        ),
        heroes: remainingHeroes,
        selectedHero: nextHero ? nextHero.id : null
      })
    } else {
      // 没有城堡，直接移除英雄
      const remainingHeroes = state.heroes.filter(h => h.id !== heroId)
      const nextHero = remainingHeroes.find(h => h.factionId === 'player' && h.hp > 0)
      set({
        heroes: remainingHeroes,
        selectedHero: nextHero ? nextHero.id : null
      })
    }
  },

  // 设置英雄死亡动画显示状态
  setShowHeroDeathAnimation: (show: boolean) => {
    set({ showHeroDeathAnimation: show })
  },

  // 设置当前战斗目标实体 ID
  setCurrentBattleEntityId: (id: string | null) => {
    set({ currentBattleEntityId: id })
  },

  setCurrentBattleCastleId: (id: string | null) => {
    set({ currentBattleCastleId: id })
  },

  // 结束战斗并处理后续：移除怪物/给经验/英雄死亡/返回地图
  finishBattle: (result: 'victory' | 'defeat' | 'draw' | 'retreat') => {
    const state = get()
    // 清空回合通知，防止返回地图时弹出回合报告
    get().clearTurnNotifications()

    // ===== 攻城战结算分支 =====
    const castleId = state.currentBattleCastleId
    if (castleId) {
      const castle = state.castles.find(c => c.id === castleId)
      if (!castle) {
        set({ gamePhase: 'map', currentBattleCastleId: null })
        return
      }
      // 从 battleStore 读取攻城结构体与存活单位
      const battleState = useBattleStore.getState()
      // 存活守军（写回城堡驻军）
      const survivingDefenders = battleState.units.filter(u => u.side === 'enemy' && !u.isHero && u.count > 0)
      // 城门平均 HP 比例（同步到 castle.wallHp）
      const gateStructures = battleState.siegeStructures.filter(s => s.type === 'gate')
      const avgGateHpRatio = gateStructures.length > 0
        ? gateStructures.reduce((sum, s) => sum + (s.hp / s.maxHp), 0) / gateStructures.length
        : 0
      const newWallHp = Math.floor(castle.maxWallHp * avgGateHpRatio)

      // 玩家英雄存活部队回写（复用野战逻辑）
      const battleUnits = battleState.units
      const survivingSlots = battleUnits
        .filter(u => u.side === 'player' && !u.isHero && u.count > 0)
        .reduce<Record<string, number>>((acc, u) => {
          acc[u.unitType] = (acc[u.unitType] || 0) + u.count
          return acc
        }, {})
      const battleHeroUnit = battleUnits.find(u => u.side === 'player' && u.isHero)
      const heroSurvivedHp = battleHeroUnit ? battleHeroUnit.currentHp : 0

      const baseHeroUpdate = (h: typeof state.heroes[number]) => {
        if (h.id !== state.selectedHero) return h
        const newSlots = h.army.slots.map(slot => {
          if (!slot.followingHero) return slot
          const remaining = survivingSlots[slot.unitType] || 0
          if (remaining > 0) { delete survivingSlots[slot.unitType]; return { ...slot, count: remaining } }
          return null
        }).filter((s): s is NonNullable<typeof s> => s !== null)
        Object.entries(survivingSlots).forEach(([unitType, count]) => {
          if (count > 0) newSlots.push({ unitType, count, followingHero: true })
        })
        return { ...h, hp: heroSurvivedHp > 0 ? heroSurvivedHp : h.hp, army: { slots: newSlots } }
      }

      if (result === 'victory') {
        // ===== 抢夺模式：获得城堡金库，不占领城堡 =====
        if (state.castleBattleMode === 'raid') {
          const raidedGold = castle.gold
          const updatedCastle = {
            ...castle,
            garrison: { slots: [] }
            // owner / factionId / wallHp 保持不变（抢夺不占领、不破坏城墙）
          }
          let updatedHeroes = state.heroes.map(baseHeroUpdate)

          // ★ 抢夺后英雄移到相邻可通过格子，避免停在敌方城堡格子上导致重复触发选择弹窗
          const heroId = state.selectedHero
          const hero = updatedHeroes.find(h => h.id === heroId)
          if (hero && state.terrain) {
            const candidates = [
              { x: hero.position.x, y: hero.position.y - 1 },
              { x: hero.position.x + 1, y: hero.position.y },
              { x: hero.position.x, y: hero.position.y + 1 },
              { x: hero.position.x - 1, y: hero.position.y },
              { x: hero.position.x + 1, y: hero.position.y - 1 },
              { x: hero.position.x - 1, y: hero.position.y - 1 },
              { x: hero.position.x + 1, y: hero.position.y + 1 },
              { x: hero.position.x - 1, y: hero.position.y + 1 }
            ]
            const mapSize = state.mapSize || 80
            for (const c of candidates) {
              if (c.x < 0 || c.y < 0 || c.x >= mapSize || c.y >= mapSize) continue
              if (!isPassable(state.terrain[c.y]?.[c.x] as any)) continue
              // 排除被其他英雄占据的格子
              const occupied = updatedHeroes.some(h => h.id !== heroId && h.position.x === c.x && h.position.y === c.y)
              if (occupied) continue
              // 排除敌方城堡格子（避免又踩到敌方城堡）
              const isEnemyCastle = state.castles.some(c2 => c2.owner === 'enemy' && c2.position.x === c.x && c2.position.y === c.y)
              if (isEnemyCastle) continue
              updatedHeroes = updatedHeroes.map(h => h.id === heroId ? { ...h, position: c } : h)
              break
            }
          }

          AudioManager.play('castleCapture')
          set({
            castles: state.castles.map(c => c.id === castleId ? updatedCastle : c),
            heroes: updatedHeroes,
            resources: { ...state.resources, gold: state.resources.gold + raidedGold },
            gamePhase: 'map',
            currentBattleCastleId: null,
            castleBattleMode: null,
            battleRewards: { exp: 0, gold: raidedGold, items: [], bossKilled: false, levelUp: false, newLevel: 0 }
          })
          ui.toast.success(`抢夺成功！获得 ${raidedGold} 金币`)
          return
        }
        // ===== 攻城模式：占领城堡 =====
        const updatedCastle = {
          ...castle,
          garrison: { slots: [] },
          wallHp: newWallHp,
          owner: 'player' as const,
          factionId: 'player'
        }
        const updatedHeroes = state.heroes.map(baseHeroUpdate)
        AudioManager.play('castleCapture')
        set({
          castles: state.castles.map(c => c.id === castleId ? updatedCastle : c),
          heroes: updatedHeroes,
          gamePhase: 'map',
          currentBattleCastleId: null,
          castleBattleMode: null,
          battleRewards: null
        })
        ui.toast.success(`你成功占领了城堡「${castle.name}」！`)
        get().checkTasks()
        return
      } else if (result === 'defeat') {
        // 攻城失败：英雄阵亡流程（同野战 defeat 分支：幸存部队转移至最近城堡）
        const heroId = state.selectedHero
        AudioManager.play('defeat')
        const hero = state.heroes.find(h => h.id === heroId)
        const px = hero?.position.x ?? 0
        const py = hero?.position.y ?? 0
        const nearestCastle = state.castles
          .filter(c => c.owner === 'player')
          .sort((a, b) =>
            (Math.abs(a.position.x - px) + Math.abs(a.position.y - py)) -
            (Math.abs(b.position.x - px) + Math.abs(b.position.y - py))
          )[0]
        const surviving = battleUnits.filter(u => u.side === 'player' && !u.isHero && u.count > 0)
        let updatedCastles = state.castles.map(c =>
          c.id === castleId
            ? { ...c, garrison: { slots: survivingDefenders.map(u => ({ unitType: u.unitType, count: u.count, followingHero: false })) }, wallHp: newWallHp }
            : c
        )
        if (nearestCastle) {
          const merged = [...nearestCastle.garrison.slots]
          surviving.forEach(u => {
            const idx = merged.findIndex(s => s.unitType === u.unitType)
            if (idx >= 0) merged[idx] = { ...merged[idx], count: merged[idx].count + u.count }
            else merged.push({ unitType: u.unitType, count: u.count, followingHero: false })
          })
          updatedCastles = updatedCastles.map(c =>
            c.id === nearestCastle.id ? { ...c, garrison: { ...c.garrison, slots: merged } } : c
          )
        }
        if (hero && nearestCastle) set({ showHeroDeathAnimation: true })
        const remainingHeroes = state.heroes.filter(h => h.id !== heroId)
        const nextHero = remainingHeroes.find(h => h.factionId === 'player' && h.hp > 0)
        set({
          gamePhase: 'map',
          currentBattleCastleId: null,
          castleBattleMode: null,
          battleRewards: null,
          castles: updatedCastles,
          heroes: remainingHeroes,
          selectedHero: nextHero ? nextHero.id : null,
        })
        return
      } else if (result === 'retreat') {
        // 撤退：英雄存活但受损，部队随机损失 20%-50%，城堡保留守军与城墙 HP
        const heroId = state.selectedHero
        AudioManager.play('defeat')
        const retreatSurvivingSlots = battleUnits
          .filter(u => u.side === 'player' && !u.isHero && u.count > 0)
          .reduce<Record<string, number>>((acc, u) => {
            const lossRate = 0.2 + Math.random() * 0.3
            const remaining = Math.floor(u.count * (1 - lossRate))
            acc[u.unitType] = (acc[u.unitType] || 0) + remaining
            return acc
          }, {})
        const retreatHeroUnit = battleUnits.find(u => u.side === 'player' && u.isHero)
        const updatedHeroes = state.heroes.map(h => {
          if (h.id !== heroId) return h
          const newSlots = h.army.slots
            .map(slot => {
              if (!slot.followingHero) return slot
              const remaining = retreatSurvivingSlots[slot.unitType] || 0
              if (remaining > 0) { delete retreatSurvivingSlots[slot.unitType]; return { ...slot, count: remaining } }
              return null
            })
            .filter((s): s is NonNullable<typeof s> => s !== null)
          let newHp = h.hp
          if (retreatHeroUnit) {
            const hpLossRate = 0.2 + Math.random() * 0.2
            newHp = Math.max(1, Math.floor(h.hp * (1 - hpLossRate)))
          }
          return { ...h, hp: newHp, army: { slots: newSlots } }
        })
        const updatedCastle = {
          ...castle,
          garrison: { slots: survivingDefenders.map(u => ({ unitType: u.unitType, count: u.count, followingHero: false })) },
          wallHp: newWallHp
        }
        set({
          castles: state.castles.map(c => c.id === castleId ? updatedCastle : c),
          heroes: updatedHeroes,
          gamePhase: 'map',
          currentBattleCastleId: null,
          castleBattleMode: null,
          battleRewards: null
        })
        return
      } else {
        // 和局：城堡守军/城墙 HP 同步，英雄部队回写
        const updatedHeroes = state.heroes.map(baseHeroUpdate)
        const updatedCastle = {
          ...castle,
          garrison: { slots: survivingDefenders.map(u => ({ unitType: u.unitType, count: u.count, followingHero: false })) },
          wallHp: newWallHp
        }
        set({
          castles: state.castles.map(c => c.id === castleId ? updatedCastle : c),
          heroes: updatedHeroes,
          gamePhase: 'map',
          currentBattleCastleId: null,
          castleBattleMode: null,
          battleRewards: null
        })
        return
      }
    }
    // ===== 以下保留原有野战结算逻辑（entityId 分支） =====

    const entityId = state.currentBattleEntityId
    const inDungeon = state.currentLayer === 'dungeon' && state.currentDungeonId

    if (result === 'victory' && entityId) {
      // 胜利：移除怪物实体，给英雄加经验 + 金币 + 可能掉落装备
      let entity: MapEntity | undefined
      if (inDungeon) {
        const dung = state.dungeons.find(d => d.id === state.currentDungeonId)
        entity = dung?.entities.find(e => e.id === entityId)
      } else {
        entity = state.mapEntities.find(e => e.id === entityId)
      }
      const monsterCount = entity
        ? (entity.type === 'neutral_tribe'
            ? (entity.data.originalArmy || []).reduce((s: number, slot: { count: number }) => s + slot.count, 0)
            : (entity.data.count || 10))
        : 10

      // ===== 战力对比（用于金币/掉落/经验的碾压判定） =====
      const playerHero = state.heroes.find(h => h.id === state.selectedHero)
      const playerPower = playerHero ? calculateHeroPower(playerHero) : 1000
      const monsterPowerVal = entity ? calculateMonsterPower(entity.data.unitType, monsterCount) : 100
      const powerRatio = monsterPowerVal / Math.max(1, playerPower)
      // 碾压判定：玩家战力 >= 怪物战力 × 5
      const isCrush = playerPower >= monsterPowerVal * 5

      // ===== 经验奖励 =====
      // 碾压时经验减半（用户要求"金币为 0，其他奖励也减半"）
      const baseExp = entity ? Math.max(100, monsterCount * 10) : 100
      const expGain = isCrush ? Math.floor(baseExp / 2) : baseExp

      // ===== 金币奖励 =====
      // 碾压时金币为 0；否则金币 = 怪物战力/10 + 怪物数量 × 随机(5~15)（战力越高的怪金币越多）
      let goldGain: number
      if (isCrush) {
        goldGain = 0
      } else {
        goldGain = entity ? Math.floor(monsterPowerVal / 10 + monsterCount * (5 + Math.random() * 10)) : 50
      }

      // 检查是否击杀 Boss（中立部落不算 Boss）
      const unitConfig = entity && entity.type === 'monster' ? UNIT_CONFIGS[entity.data.unitType] : null
      const isBossKill = unitConfig?.isBoss === true && !state.killedBosses.includes(unitConfig.id)
      let newKilledBosses = state.killedBosses
      let newHasEmperorSword = state.hasEmperorSword
      if (isBossKill) {
        newKilledBosses = [...state.killedBosses, unitConfig.id]
        AudioManager.play('victory')
if (newKilledBosses.length >= 3 && !newHasEmperorSword) {
newHasEmperorSword = true
ui.toast.success(`恭喜！你击败了所有终极Boss，获得地图唯一神器「帝王之剑」！`)
}
      } else {
        AudioManager.play('victory')
      }

      // ===== 掉落装备 =====
      // 碾压时掉率减半（30% → 15%），其他奖励减半；非碾压时正常掉落
      const droppedItems: { name: string; icon: string }[] = []
      let droppedItem: Item | null = null
      if (isCrush) {
        // 碾压：掉率减半，且不掉落 Boss 装备
        if (!isBossKill && Math.random() < 0.15) {
          droppedItem = rollRandomDrop(false, powerRatio)
        }
      } else {
        droppedItem = rollRandomDrop(isBossKill, powerRatio)
      }
      let newInventoryItem: Item | null = null
      if (droppedItem) {
        newInventoryItem = droppedItem
        const itemIcon = droppedItem.type === 'weapon' ? '⚔️' : droppedItem.type === 'armor' ? '🛡️' : '💍'
        droppedItems.push({ name: droppedItem.name, icon: itemIcon })
      }

      // 计算升级
      const currentHero = state.heroes.find(h => h.id === state.selectedHero)
      const oldLevel = currentHero?.level || 1
      const oldExp = currentHero?.exp || 0
      const newExp = oldExp + expGain
      let newLevel = oldLevel
      while (newExp >= EXP_FOR_LEVEL(newLevel)) {
        newLevel++
      }
      const levelUp = newLevel > oldLevel

      const rewards = {
        exp: expGain,
        gold: goldGain,
        items: droppedItems,
        bossKilled: isBossKill,
        levelUp,
        newLevel
      }

      // 从 battleStore 读取玩家方存活单位，按 unitType 合并 count 写回英雄军队
      // 战斗中损失的兵力真实损失，不会自动恢复
      // 注意：排除 isHero 英雄单位，英雄作为独立单位参战，不写回军队 slots
      const battleUnits = useBattleStore.getState().units
      const survivingSlots = battleUnits
        .filter(u => u.side === 'player' && !u.isHero && u.count > 0)
        .reduce<Record<string, number>>((acc, u) => {
          acc[u.unitType] = (acc[u.unitType] || 0) + u.count
          return acc
        }, {})

      // 同步英雄战斗剩余血量到地图（英雄在战斗中受到的真实伤害）
      const battleHeroUnit = battleUnits.find(u => u.side === 'player' && u.isHero)
      const heroSurvivedHp = battleHeroUnit ? battleHeroUnit.currentHp : 0

      const updatedHeroes = state.heroes.map(h => {
        if (h.id === state.selectedHero) {
          // 只回写跟随英雄参战的 slot；非参战 slot（如驻军）保持原样
          const newSlots = h.army.slots.map(slot => {
            if (!slot.followingHero) return slot
            const remaining = survivingSlots[slot.unitType] || 0
            if (remaining > 0) {
              delete survivingSlots[slot.unitType]
              return { ...slot, count: remaining }
            }
            // 该类型在战斗中已全灭 → 从军队移除
            return null
          }).filter((s): s is NonNullable<typeof s> => s !== null)

          // battleStore 中残留的、原 hero.army 没有的 unitType（理论上不会出现，兜底处理）
          Object.entries(survivingSlots).forEach(([unitType, count]) => {
            if (count > 0) {
              newSlots.push({ unitType, count, followingHero: true })
            }
          })

          const updated = {
            ...h,
            exp: newExp,
            level: newLevel,
            maxHp: levelUp ? h.maxHp + (newLevel - oldLevel) * 20 : h.maxHp,
            hp: levelUp
              ? Math.min(h.maxHp + (newLevel - oldLevel) * 20, heroSurvivedHp > 0 ? heroSurvivedHp + (newLevel - oldLevel) * 20 : h.hp)
              : (heroSurvivedHp > 0 ? heroSurvivedHp : h.hp),
            army: { slots: newSlots }
          }
          if (newInventoryItem) {
            updated.inventory = [...(updated.inventory || []), newInventoryItem]
          }
          return updated
        }
        return h
      })

      const newResources = { ...state.resources, gold: state.resources.gold + goldGain }

      // 中立部落战斗胜利：部落成为玩家附属地（不删除实体，转交所有权）
      const isNeutralTribe = entity?.type === 'neutral_tribe'
      if (isNeutralTribe && !inDungeon) {
        const newMapEntities = state.mapEntities.map(e => {
          if (e.id !== entityId) return e
          return {
            ...e,
            data: {
              ...e.data,
              ownerFactionId: 'player',
              originalArmy: [],          // 原始部队被消灭
              favor: 100                 // 归顺
            }
          }
        })
        set({
          mapEntities: newMapEntities,
          heroes: updatedHeroes,
          resources: newResources,
          gamePhase: 'map',
          currentBattleEntityId: null,
          killedBosses: newKilledBosses,
          hasEmperorSword: newHasEmperorSword,
          battleRewards: {
            ...rewards,
            bossKilled: false  // 部落归顺不算 Boss 击杀
          }
        })
        ui.toast.success(`🎉 ${entity?.data.name} 已被攻陷，归顺成为你的附属地！每回合将朝贡资源。`)
        get().checkTasks()
        return
      }

      if (inDungeon) {
        const newDungeons = state.dungeons.map(d =>
          d.id === state.currentDungeonId
            ? { ...d, entities: d.entities.filter(e => e.id !== entityId) }
            : d
        )
        set({
          dungeons: newDungeons,
          heroes: updatedHeroes,
          resources: newResources,
          gamePhase: 'map',
          currentBattleEntityId: null,
          killedBosses: newKilledBosses,
          hasEmperorSword: newHasEmperorSword,
          monstersKilled: state.monstersKilled + 1,
          battleRewards: rewards
        })
      } else {
        set({
          mapEntities: state.mapEntities.filter(e => e.id !== entityId),
          heroes: updatedHeroes,
          resources: newResources,
          gamePhase: 'map',
          currentBattleEntityId: null,
          killedBosses: newKilledBosses,
          hasEmperorSword: newHasEmperorSword,
          monstersKilled: state.monstersKilled + 1,
          battleRewards: rewards
        })
      }
      get().checkTasks()
    } else if (result === 'defeat') {
      // 英雄阵亡导致失败：移除英雄，幸存部队转移至最近城堡（同 checkHeroDeath 逻辑）
      const heroId = state.selectedHero
      AudioManager.play('defeat')
      const hero = state.heroes.find(h => h.id === heroId)
      const px = hero?.position.x ?? 0
      const py = hero?.position.y ?? 0
      const nearestCastle = state.castles
        .filter(c => c.owner === 'player')
        .sort((a, b) =>
          (Math.abs(a.position.x - px) + Math.abs(a.position.y - py)) -
          (Math.abs(b.position.x - px) + Math.abs(b.position.y - py))
        )[0]
      // 战斗中幸存的玩家非英雄单位全部转移至最近城堡驻军
      const battleUnits = useBattleStore.getState().units
      const surviving = battleUnits.filter(u => u.side === 'player' && !u.isHero && u.count > 0)
      let updatedCastles = state.castles
      if (nearestCastle) {
        const merged = [...nearestCastle.garrison.slots]
        surviving.forEach(u => {
          const idx = merged.findIndex(s => s.unitType === u.unitType)
          if (idx >= 0) merged[idx] = { ...merged[idx], count: merged[idx].count + u.count }
          else merged.push({ unitType: u.unitType, count: u.count, followingHero: false })
        })
        updatedCastles = state.castles.map(c =>
          c.id === nearestCastle.id ? { ...c, garrison: { ...c.garrison, slots: merged } } : c
        )
      }
      // 触发英雄阵亡动画
      if (hero && nearestCastle) {
        set({ showHeroDeathAnimation: true })
      }
      // 从地图移除英雄，自动选择下一个玩家英雄
      const remainingHeroes = state.heroes.filter(h => h.id !== heroId)
      const nextHero = remainingHeroes.find(h => h.factionId === 'player' && h.hp > 0)
      // 从地图移除英雄
      set({
        gamePhase: 'map',
        currentBattleEntityId: null,
        battleRewards: null,
        castles: updatedCastles,
        heroes: remainingHeroes,
        selectedHero: nextHero ? nextHero.id : null,
      })
    } else if (result === 'retreat') {
      // 撤退：英雄存活但受损，随机损失一部分士兵和英雄血量，不溃退城堡
      const heroId = state.selectedHero
      AudioManager.play('defeat')
      const battleUnits = useBattleStore.getState().units
      // 战斗中幸存的玩家非英雄单位（撤退时随机损失 20%-50%）
      const survivingSlots = battleUnits
        .filter(u => u.side === 'player' && !u.isHero && u.count > 0)
        .reduce<Record<string, number>>((acc, u) => {
          // 每种兵种随机损失 20%-50%
          const lossRate = 0.2 + Math.random() * 0.3
          const remaining = Math.floor(u.count * (1 - lossRate))
          acc[u.unitType] = (acc[u.unitType] || 0) + remaining
          return acc
        }, {})
      // 英雄血量随机损失 20%-40%（不低于 1）
      const retreatHeroUnit = battleUnits.find(u => u.side === 'player' && u.isHero)
      const updatedHeroes = state.heroes.map(h => {
        if (h.id !== heroId) return h
        const newSlots = h.army.slots
          .map(slot => {
            if (!slot.followingHero) return slot
            const remaining = survivingSlots[slot.unitType] || 0
            if (remaining > 0) {
              delete survivingSlots[slot.unitType]
              return { ...slot, count: remaining }
            }
            return null
          })
          .filter((s): s is NonNullable<typeof s> => s !== null)
        // 英雄血量受损
        let newHp = h.hp
        if (retreatHeroUnit) {
          const hpLossRate = 0.2 + Math.random() * 0.2
          newHp = Math.max(1, Math.floor(h.hp * (1 - hpLossRate)))
        }
        return { ...h, hp: newHp, army: { slots: newSlots } }
      })
      set({ gamePhase: 'map', currentBattleEntityId: null, battleRewards: null, heroes: updatedHeroes })
    } else if (result === 'victory' && !entityId) {
      // 胜利但 entityId 已为 null（重复调用/无目标实体）：仅切回地图，不重复处理
      set({ gamePhase: 'map', currentBattleEntityId: null })
    } else {
      // 和局：怪物保留，英雄返回；部队按战斗剩余兵力回写
      const heroIdDraw = state.selectedHero
      const battleUnitsDraw = useBattleStore.getState().units
      // 排除 isHero 英雄单位，避免英雄被写回军队 slots
      const survivingSlotsDraw = battleUnitsDraw
        .filter(u => u.side === 'player' && !u.isHero && u.count > 0)
        .reduce<Record<string, number>>((acc, u) => {
          acc[u.unitType] = (acc[u.unitType] || 0) + u.count
          return acc
        }, {})
      // 同步英雄战斗剩余血量
      const drawHeroUnit = battleUnitsDraw.find(u => u.side === 'player' && u.isHero)
      const drawHeroHp = drawHeroUnit ? drawHeroUnit.currentHp : 0
      const updatedHeroesDraw = state.heroes.map(h => {
        if (h.id !== heroIdDraw) return h
        const newSlots = h.army.slots
          .map(slot => {
            if (!slot.followingHero) return slot
            const remaining = survivingSlotsDraw[slot.unitType] || 0
            if (remaining > 0) {
              delete survivingSlotsDraw[slot.unitType]
              return { ...slot, count: remaining }
            }
            return null
          })
          .filter((s): s is NonNullable<typeof s> => s !== null)
        return { ...h, hp: drawHeroHp > 0 ? drawHeroHp : h.hp, army: { slots: newSlots } }
      })
      set({ gamePhase: 'map', currentBattleEntityId: null, battleRewards: null, heroes: updatedHeroesDraw })
    }
  },

  // 清除战斗奖励（关闭结算弹窗时调用）
  clearBattleRewards: () => set({ battleRewards: null }),

  // 判断英雄是否在城堡附近（同格或相邻一格）
  isHeroNearCastle: (heroId) => {
    const state = get()
    const hero = state.heroes.find(h => h.id === heroId)
    if (!hero) return false
    return state.castles.some(c => {
      const dx = Math.abs(c.position.x - hero.position.x)
      const dy = Math.abs(c.position.y - hero.position.y)
      return (c.owner === 'player' || c.factionId === 'player') && dx <= 1 && dy <= 1
    })
  },

  // 收取城堡金库（英雄到达城堡周围时自动/手动触发）
  collectCastleGold: (heroId) => {
    const state = get()
    const hero = state.heroes.find(h => h.id === heroId)
    if (!hero || hero.factionId !== 'player') return
    // 查找英雄相邻或同格的玩家城堡
    const adjacentCastles = state.castles.filter(c =>
      (c.owner === 'player' || c.factionId === 'player') &&
      Math.abs(c.position.x - hero.position.x) <= 1 &&
      Math.abs(c.position.y - hero.position.y) <= 1
    )
    let totalCollected = 0
    const updatedCastles = state.castles.map(c => {
      if (adjacentCastles.find(ac => ac.id === c.id) && c.gold > 0) {
        totalCollected += c.gold
        return { ...c, gold: 0 }
      }
      return c
    })
    if (totalCollected > 0) {
      set({
        castles: updatedCastles,
        resources: { ...state.resources, gold: state.resources.gold + totalCollected }
      })
      ui.toast.success(`收取税收 +${totalCollected} 金币`)
    }
  },

  // 设置城堡税率（0~0.5）
  setTaxRate: (castleId, rate) => {
    const clampedRate = Math.max(0, Math.min(0.5, rate))
    const state = get()
    // ★ 必须建造税收所才能调整税率（无税收所则无税收体系可言）
    const castle = state.castles.find(c => c.id === castleId)
    if (castle && !castle.buildings.find(b => b.type === 'tax_office')) {
      ui.toast.error('需先建造税收所才能调整税率')
      return
    }
    set({
      castles: state.castles.map(c =>
        c.id === castleId ? { ...c, taxRate: clampedRate } : c
      )
    })
  },

  // 添加待报告活动日志
  addPendingActivity: (msg) => {
    const state = get()
    set({ pendingActivityLog: [...state.pendingActivityLog, msg] })
  },

  // 设置城堡战斗选择提示
  setCastleBattlePrompt: (prompt) => {
    // 取消选择时同时清除 currentBattleCastleId，避免残留导致下次打怪物错误进入攻城战
    if (prompt === null) {
      set({ castleBattlePrompt: null, currentBattleCastleId: null })
    } else {
      set({ castleBattlePrompt: prompt })
    }
  },

  // 确定城堡战斗模式（抢夺/攻城），进入战斗
  resolveCastleBattle: (mode) => {
    const state = get()
    const prompt = state.castleBattlePrompt
    if (!prompt) return
    const castle = state.castles.find(c => c.id === prompt.castleId)

    // ★ 驻军为空时直接结算，不进入战斗（避免打无意义的空战斗）
    const hasGarrison = castle && castle.garrison.slots.some(s => s.count > 0)
    if (castle && !hasGarrison) {
      if (mode === 'raid') {
        // 抢夺空驻军城堡：直接获得金库金币
        const raidedGold = castle.gold
        set({
          castles: state.castles.map(c => c.id === castle.id ? { ...c, garrison: { slots: [] } } : c),
          resources: { ...state.resources, gold: state.resources.gold + raidedGold },
          castleBattlePrompt: null,
          castleBattleMode: null,
          currentBattleCastleId: null
        })
        ui.toast.success(`城堡已无驻军，抢夺成功！获得 ${raidedGold} 金币`)
      } else {
        // 攻城空驻军城堡：直接占领
        get().occupyCastle(castle.id, 'player')
        set({
          castleBattlePrompt: null,
          castleBattleMode: null,
          currentBattleCastleId: null
        })
        ui.toast.success(`城堡已无驻军，你直接占领了「${castle.name}」！`)
      }
      return
    }

    set({
      castleBattleMode: mode,
      castleBattlePrompt: null,
      currentBattleCastleId: prompt.castleId,
      currentBattleEntityId: null,
      gamePhase: 'battle'
    })
  },

  // 部队调度：在英雄与城堡之间转移兵力
  transferUnits: (heroId, castleId, unitType, count, direction) => {
    if (count <= 0) return
    const state = get()
    const hero = state.heroes.find(h => h.id === heroId)
    const castle = state.castles.find(c => c.id === castleId)
    if (!hero || !castle) return

    if (direction === 'toCastle') {
      // 英雄 -> 城堡
      const heroSlot = hero.army.slots.find(s => s.unitType === unitType)
      if (!heroSlot || heroSlot.count < count) return

      const newHeroSlots = hero.army.slots
        .map(s => s.unitType === unitType ? { ...s, count: s.count - count } : s)
        .filter(s => s.count > 0)

      const castleSlot = castle.garrison.slots.find(s => s.unitType === unitType)
      const newCastleSlots = castleSlot
        ? castle.garrison.slots.map(s => s.unitType === unitType ? { ...s, count: s.count + count } : s)
        : [...castle.garrison.slots, { unitType, count, followingHero: false }]

      set({
        heroes: state.heroes.map(h => h.id === heroId ? { ...h, army: { slots: newHeroSlots } } : h),
        castles: state.castles.map(c => c.id === castleId ? { ...c, garrison: { slots: newCastleSlots } } : c)
      })
    } else {
      // 城堡 -> 英雄
      const castleSlot = castle.garrison.slots.find(s => s.unitType === unitType)
      if (!castleSlot || castleSlot.count < count) return

      const newCastleSlots = castle.garrison.slots
        .map(s => s.unitType === unitType ? { ...s, count: s.count - count } : s)
        .filter(s => s.count > 0)

      const heroSlot = hero.army.slots.find(s => s.unitType === unitType)
      const newHeroSlots = heroSlot
        ? hero.army.slots.map(s => s.unitType === unitType ? { ...s, count: s.count + count } : s)
        : [...hero.army.slots, { unitType, count, followingHero: true }]

      set({
        heroes: state.heroes.map(h => h.id === heroId ? { ...h, army: { slots: newHeroSlots } } : h),
        castles: state.castles.map(c => c.id === castleId ? { ...c, garrison: { slots: newCastleSlots } } : c)
      })
    }
  },

  // 训练场：升级城堡驻军中的士兵
  // fromUnitType → toUnitType，消耗资源，不同级别兵种自动分槽（unitType 不同）
  upgradeUnit: (castleId, fromUnitType, toUnitType, count) => {
    if (count <= 0) return
    const state = get()
    const castle = state.castles.find(c => c.id === castleId)
    if (!castle || castle.owner !== 'player') return

    // 检查训练场等级
    const trainingGround = castle.buildings.find(b => b.type === 'training_ground')
    if (!trainingGround) {
      ui.toast.error('需要建造训练场才能升级士兵')
      return
    }

    // 检查目标兵种配置
    const targetConfig = UNIT_CONFIGS[toUnitType]
    if (!targetConfig || !targetConfig.upgradeFrom || targetConfig.upgradeFrom !== fromUnitType) {
      ui.toast.error('无效的升级路径')
      return
    }

    // 检查训练场等级是否足够
    if (targetConfig.trainingGroundLevel && trainingGround.level < targetConfig.trainingGroundLevel) {
      ui.toast.error(`训练场等级不足，需要 Lv.${targetConfig.trainingGroundLevel}`)
      return
    }

    // 检查驻军中是否有足够的源兵种
    const sourceSlot = castle.garrison.slots.find(s => s.unitType === fromUnitType)
    if (!sourceSlot || sourceSlot.count < count) {
      ui.toast.error(`驻军中 ${UNIT_CONFIGS[fromUnitType]?.name || fromUnitType} 数量不足`)
      return
    }

    // 计算升级消耗
    const upgradeCost = targetConfig.upgradeCost
    if (!upgradeCost) {
      ui.toast.error('该兵种无法升级')
      return
    }
    const totalCost: Partial<Resources> = {
      gold: (upgradeCost.gold || 0) * count,
      ore: (upgradeCost.ore || 0) * count,
      gems: (upgradeCost.gems || 0) * count,
    }
    // 训练场 Lv3 减少消耗 20%（已达到 maxLevel=2，此处保留扩展）
    if (trainingGround.level >= 3) {
      totalCost.gold = Math.floor((totalCost.gold || 0) * 0.8)
      totalCost.ore = Math.floor((totalCost.ore || 0) * 0.8)
      totalCost.gems = Math.floor((totalCost.gems || 0) * 0.8)
    }

    // 检查资源
    const fullCost: Resources = {
      gold: totalCost.gold || 0, wood: 0, ore: totalCost.ore || 0,
      gems: totalCost.gems || 0, sulfur: 0, mercury: 0, food: 0
    }
    if (state.resources.gold < fullCost.gold || state.resources.ore < fullCost.ore || state.resources.gems < fullCost.gems) {
      ui.toast.error('资源不足，无法升级士兵')
      return
    }

    // 扣除资源
    const newResources: Resources = {
      ...state.resources,
      gold: state.resources.gold - fullCost.gold,
      ore: state.resources.ore - fullCost.ore,
      gems: state.resources.gems - fullCost.gems,
    }

    // 更新驻军：减少源兵种，增加目标兵种（不同 unitType 自动分槽）
    const newGarrisonSlots = castle.garrison.slots
      .map(s => {
        if (s.unitType === fromUnitType) {
          return { ...s, count: s.count - count }
        }
        return s
      })
      .filter(s => s.count > 0)

    // 添加升级后的兵种
    const existingTargetSlot = newGarrisonSlots.find(s => s.unitType === toUnitType)
    if (existingTargetSlot) {
      const idx = newGarrisonSlots.findIndex(s => s.unitType === toUnitType)
      newGarrisonSlots[idx] = { ...newGarrisonSlots[idx], count: newGarrisonSlots[idx].count + count }
    } else {
      newGarrisonSlots.push({ unitType: toUnitType, count, followingHero: false })
    }

    set({
      resources: newResources,
      castles: state.castles.map(c =>
        c.id === castleId ? { ...c, garrison: { slots: newGarrisonSlots } } : c
      )
    })

    AudioManager.play('recruit')
    ui.toast.success(`${UNIT_CONFIGS[fromUnitType]?.name || fromUnitType} ×${count} 升级为 ${targetConfig.name}！`)
    // 写入待报告活动日志，下一回合报告中通告
    get().addPendingActivity(`🏫 训练完成：${count} 个 ${UNIT_CONFIGS[fromUnitType]?.name || fromUnitType} 升级为 ${targetConfig.name}`)
  },

  // 添加回合通知
  addTurnNotification: (type, message) => {
    const state = get()
    set({
      turnNotifications: [
        ...state.turnNotifications,
        { id: `notify_${Date.now()}_${Math.random()}`, type, message }
      ]
    })
  },

  // 清空回合通知
  clearTurnNotifications: () => {
    set({ turnNotifications: [] })
  },

  // 同意中立部队加入我方
  acceptRecruit: () => {
    const state = get()
    const prompt = state.recruitPrompt
    if (!prompt) return

    const hero = state.heroes.find(h => h.id === prompt.heroId)
    if (!hero) {
      set({ recruitPrompt: null })
      return
    }

    // 把怪物部队加入英雄军队
    const existingSlot = hero.army.slots.find(s => s.unitType === prompt.unitType)
    const newSlots = existingSlot
      ? hero.army.slots.map(s => s.unitType === prompt.unitType ? { ...s, count: s.count + prompt.count } : s)
      : [...hero.army.slots, { unitType: prompt.unitType, count: prompt.count, followingHero: true }]

    // 根据当前所在层移除对应实体
    const inDungeon = state.currentLayer === 'dungeon' && state.currentDungeonId
    const layerUpdate = inDungeon
      ? {
          dungeons: state.dungeons.map(d =>
            d.id === state.currentDungeonId
              ? { ...d, entities: d.entities.filter(e => e.id !== prompt.entityId) }
              : d
          )
        }
      : { mapEntities: state.mapEntities.filter(e => e.id !== prompt.entityId) }

    set({
      heroes: state.heroes.map(h => h.id === prompt.heroId ? { ...h, army: { slots: newSlots } } : h),
      ...layerUpdate,
      recruitPrompt: null
    })

    AudioManager.play('recruit')
    ui.toast.success(`中立部队 ${UNIT_CONFIGS[prompt.unitType]?.name || prompt.unitType} x${prompt.count} 加入了你的军队！`)
  },

  // 拒绝招募，进入战斗
  rejectRecruit: () => {
    const state = get()
    const prompt = state.recruitPrompt
    if (!prompt) return

    set({
      recruitPrompt: null,
      currentBattleEntityId: prompt.entityId,
      gamePhase: 'battle'
    })
  },

  // 贿赂中立部落：花金币提升好感度（+15），好感≥100则归顺玩家
  // 消耗 = 500 * 部落等级
  bribeTribe: (entityId, heroId) => {
    const state = get()
    const hero = state.heroes.find(h => h.id === heroId)
    if (!hero) {
      ui.toast.error('未选择英雄')
      return
    }
    // 必须相邻或同格才能贿赂
    const entity = state.mapEntities.find(e => e.id === entityId)
    if (!entity) {
      ui.toast.error('未找到该部落')
      return
    }
    const dist = Math.abs(hero.position.x - entity.position.x) + Math.abs(hero.position.y - entity.position.y)
    if (dist > 1) {
      ui.toast.warning('英雄需移动到部落相邻位置才能贿赂')
      return
    }
    // 只有中立部落可贿赂（已被别人附属的不能贿赂，必须攻打）
    if (entity.data.ownerFactionId !== null) {
      ui.toast.warning('该部落已是其他势力附属，必须攻打才能夺占')
      return
    }
    const cost = 300 * (entity.data.level || 1)
    if (state.resources.gold < cost) {
      ui.toast.error(`金币不足，需要 ${cost} 金币`)
      return
    }

    const newFavor = Math.min(100, (entity.data.favor || 0) + 20)
    const becomeVassal = newFavor >= 100

    const newEntities = state.mapEntities.map(e => {
      if (e.id !== entityId) return e
      return {
        ...e,
        data: {
          ...e.data,
          favor: newFavor,
          ownerFactionId: becomeVassal ? 'player' : e.data.ownerFactionId
        }
      }
    })

    set({
      resources: { ...state.resources, gold: state.resources.gold - cost },
      mapEntities: newEntities
    })

    if (becomeVassal) {
      AudioManager.play('victory')
      ui.toast.success(`🎉 ${entity.data.name} 好感度达到 100，已归顺成为你的附属地！每回合将朝贡。`)
    } else {
      ui.toast.success(`贿赂 ${entity.data.name} 成功，好感度 +20（当前 ${newFavor}/100）`)
    }
  },

  // 升级附属地：消耗资源提升朝贡等级（1→2→3，最高3级）
  // 消耗 = 金币 1000*新等级 + 木材 20*新等级 + 矿石 10*新等级
  upgradeVassal: (entityId) => {
    const state = get()
    const entity = state.mapEntities.find(e => e.id === entityId)
    if (!entity) return
    if (entity.data.ownerFactionId !== 'player') {
      ui.toast.warning('只能升级自己的附属地')
      return
    }
    const currentLevel = entity.data.tributeLevel || 1
    if (currentLevel >= 3) {
      ui.toast.warning('附属地已达最高朝贡等级')
      return
    }
    const newLevel = currentLevel + 1
    const cost = {
      gold: 1000 * newLevel,
      wood: 20 * newLevel,
      ore: 10 * newLevel
    }
    if (state.resources.gold < cost.gold || state.resources.wood < cost.wood || state.resources.ore < cost.ore) {
      ui.toast.error(`资源不足：需要 ${cost.gold} 金币、${cost.wood} 木材、${cost.ore} 矿石`)
      return
    }

    const newEntities = state.mapEntities.map(e => {
      if (e.id !== entityId) return e
      return {
        ...e,
        data: { ...e.data, tributeLevel: newLevel }
      }
    })

    set({
      resources: {
        ...state.resources,
        gold: state.resources.gold - cost.gold,
        wood: state.resources.wood - cost.wood,
        ore: state.resources.ore - cost.ore
      },
      mapEntities: newEntities
    })

    AudioManager.play('click')
    ui.toast.success(`附属地 ${entity.data.name} 升级到 ${newLevel} 级朝贡！每回合将产出更多资源`)
  },

  // AI 攻打中立部落胜利后接管附属（同时增加朝贡等级 1，最多3级）
  transferTribeOwnership: (entityId, newOwnerFactionId) => {
    const state = get()
    const entity = state.mapEntities.find(e => e.id === entityId)
    if (!entity) return
    const newEntities = state.mapEntities.map(e => {
      if (e.id !== entityId) return e
      return {
        ...e,
        data: {
          ...e.data,
          ownerFactionId: newOwnerFactionId,
          // 接管后原始部队被消灭，但作为附属地每回合产出，需保留少量驻军
          originalArmy: e.data.originalArmy || [],
          favor: 0
        }
      }
    })
    set({ mapEntities: newEntities })
  },

  // 怪物定期刷新：每 10 回合在地图上随机生成一批新怪物（不同级别不同战力）
  refreshMonsters: () => {
    const state = get()
    const terrain = state.terrain && state.terrain.length ? state.terrain : null
    if (!terrain) return

    // 怪物按战力分档
    // T1 弱小：Goblin/Wolf/Skeleton/Spider/Bandit/Zombie
    // T2 中等：Orc/Bear/Ghost/Vampire/Werewolf
    // T3 强力：Witch/Troll/Basilisk/Medusa
    // T4 精英：Demon/Minotaur/Golem/Chimera/Cyclops
    // T5 传说：Hydra/Phoenix/Dragon（罕见刷新）
    const tierPool: { tier: number; types: string[]; countRange: [number, number]; weight: number }[] = [
      { tier: 1, types: ['Goblin', 'Wolf', 'Skeleton', 'Spider', 'Bandit', 'Zombie'], countRange: [8, 20], weight: 40 },
      { tier: 2, types: ['Orc', 'Bear', 'Ghost', 'Vampire', 'Werewolf'], countRange: [6, 15], weight: 30 },
      { tier: 3, types: ['Witch', 'Troll', 'Basilisk', 'Medusa'], countRange: [4, 10], weight: 18 },
      { tier: 4, types: ['Demon', 'Minotaur', 'Golem', 'Chimera', 'Cyclops'], countRange: [3, 8], weight: 10 },
      { tier: 5, types: ['Hydra', 'Phoenix', 'Dragon'], countRange: [1, 3], weight: 2 }
    ]
    // 加权随机抽取一档
    const totalWeight = tierPool.reduce((s, t) => s + t.weight, 0)
    const pickTier = (): typeof tierPool[0] => {
      let r = Math.random() * totalWeight
      for (const t of tierPool) {
        if (r < t.weight) return t
        r -= t.weight
      }
      return tierPool[0]
    }

    // 在地图上随机找可通行且无实体的格子
    const mapSize = state.mapSize || 80
    const occupiedKeys = new Set(state.mapEntities.map(e => `${e.position.x},${e.position.y}`))
    state.castles.forEach(c => occupiedKeys.add(`${c.position.x},${c.position.y}`))
    state.heroes.forEach(h => occupiedKeys.add(`${h.position.x},${h.position.y}`))

    const findEmptyPos = (): Position | null => {
      for (let i = 0; i < 30; i++) {
        const x = Math.floor(Math.random() * mapSize)
        const y = Math.floor(Math.random() * mapSize)
        if (!isPassable(terrain[y]?.[x] as any)) continue
        if (occupiedKeys.has(`${x},${y}`)) continue
        return { x, y }
      }
      return null
    }

    // 新刷新的怪物数量：基础 10 个 + 当前回合数 / 10
    const refreshCount = 10 + Math.floor(state.turn / 10)
    const newEntities: MapEntity[] = []
    for (let i = 0; i < refreshCount; i++) {
      const pos = findEmptyPos()
      if (!pos) continue
      const tier = pickTier()
      const unitType = tier.types[Math.floor(Math.random() * tier.types.length)]
      const count = tier.countRange[0] + Math.floor(Math.random() * (tier.countRange[1] - tier.countRange[0] + 1))
      newEntities.push({
        id: `monster_refresh_${state.turn}_${i}_${Math.random().toString(36).slice(2, 6)}`,
        type: 'monster',
        position: pos,
        data: { unitType, count }
      })
      occupiedKeys.add(`${pos.x},${pos.y}`)
    }

    if (newEntities.length > 0) {
      set({
        mapEntities: [...state.mapEntities, ...newEntities],
        lastMonsterRefreshTurn: state.turn
      })
      ui.toast.success(`🌀 怪物潮汐！地图上刷新了 ${newEntities.length} 个新怪物！`)
    }
  },

  // 战斗后处理
  handleBattleResult: (heroId: string, damage: number) => {
    const state = get()
    const hero = state.heroes.find(h => h.id === heroId)
    if (!hero) return

    const newHp = Math.max(0, hero.hp - damage)
    set({
      heroes: state.heroes.map(h => 
        h.id === heroId ? { ...h, hp: newHp } : h
      )
    })

    // 检查英雄是否死亡
    if (newHp <= 0) {
      get().checkHeroDeath(heroId)
    }
  },

  // 升级英雄
  levelUpHero: (heroId, attributeChoice) => {
    const state = get()
    const hero = state.heroes.find(h => h.id === heroId)
    if (!hero) return

    const expNeeded = EXP_FOR_LEVEL(hero.level)
    if (hero.exp < expNeeded) return

    const updatedHero = { ...hero }
    updatedHero.level += 1
    updatedHero.exp -= expNeeded

    // 根据选择提升属性
    switch (attributeChoice) {
      case 'attack':
        updatedHero.attributes.attack += 1
        break
      case 'defense':
        updatedHero.attributes.defense += 1
        break
      case 'mana':
        updatedHero.attributes.mana += 1
        updatedHero.maxMana += 5
        updatedHero.mana = updatedHero.maxMana
        break
      case 'knowledge':
        updatedHero.attributes.knowledge += 1
        break
    }

    // 提升生命值和行动力
    updatedHero.maxHp += 10
    updatedHero.hp = updatedHero.maxHp
    updatedHero.maxActionPoints += 1
    updatedHero.actionPoints = updatedHero.maxActionPoints
    // 每次升级获得 1 技能点（用于学习/升级技能）
    updatedHero.skillPoints = (updatedHero.skillPoints || 0) + 1

    set({
      heroes: state.heroes.map(h => h.id === heroId ? updatedHero : h)
    })
  },

  // 学习技能（消耗 1 技能点）
  learnSkill: (heroId, skillId) => {
    const state = get()
    const hero = state.heroes.find(h => h.id === heroId)
    if (!hero) return

    const skillConfig = SKILL_CONFIGS[skillId]
    if (!skillConfig) return

    // ★ 技能点检查：学习/升级技能均需消耗 1 技能点，不足则拒绝
    if ((hero.skillPoints || 0) <= 0) {
      ui.toast.error('技能点不足，升级后可获得新的技能点')
      return
    }

    const existingSkill = hero.skills.find(s => s.id === skillId)

    // 如果技能已存在，检查是否可以升级
    if (existingSkill) {
      if (existingSkill.level >= skillConfig.maxLevel) return
      const updatedHero = {
        ...hero,
        skillPoints: hero.skillPoints - 1,
        skills: hero.skills.map(s =>
          s.id === skillId ? { ...s, level: s.level + 1 } : s
        )
      }
      set({ heroes: state.heroes.map(h => h.id === heroId ? updatedHero : h) })
      ui.toast.success(`${skillConfig.name} 升级至 ${existingSkill.level + 1} 级`)
    } else {
      // 学习新技能
      const updatedHero = {
        ...hero,
        skillPoints: hero.skillPoints - 1,
        skills: [...hero.skills, { id: skillId, level: 1 }]
      }
      set({ heroes: state.heroes.map(h => h.id === heroId ? updatedHero : h) })
      ui.toast.success(`学习了新技能：${skillConfig.name}`)
    }
  },

  // 请求同盟协战
  requestAllianceWar: (fromFactionId, targetFactionId, targetType, targetId) => {
    const state = get()
    const fromFaction = state.factions.find(f => f.id === fromFactionId)
    const targetFaction = state.factions.find(f => f.id === targetFactionId)
    if (!fromFaction || !targetFaction) return

    // 检查是否是同盟关系
    if (fromFaction.diplomacyStatus[targetFactionId] !== 'alliance') return

    const request: AllianceWarRequest = {
      id: `req_${Date.now()}`,
      fromFactionId,
      toFactionId: targetFactionId,
      targetFactionId,
      targetType,
      targetId,
      accepted: null,
      turn: state.turn
    }

    set({
      allianceRequests: [...state.allianceRequests, request]
    })
  },

  // 响应同盟协战请求
  respondAllianceWar: (requestId, accept) => {
    const state = get()
    const request = state.allianceRequests.find(r => r.id === requestId)
    if (!request) return

    const updatedRequests = state.allianceRequests.map(r =>
      r.id === requestId ? { ...r, accepted: accept } : r
    )

    let updatedFactions = state.factions

    if (!accept) {
      // 拒绝协战，降低友好度
      updatedFactions = state.factions.map(f => {
        if (f.id === request.toFactionId) {
          return {
            ...f,
            relation: f.relation - 20,
            diplomacyStatus: {
              ...f.diplomacyStatus,
              [request.fromFactionId]: 'peace'
            }
          }
        }
        return f
      })
    } else {
      // 接受协战，派遣军队攻击目标
      // 这里简化处理：直接对目标造成伤害
      const targetFaction = state.factions.find(f => f.id === request.targetFactionId)
      if (targetFaction) {
        if (request.targetType === 'hero') {
          const targetHero = state.heroes.find(h => h.id === request.targetId)
          if (targetHero) {
            const damage = 30
            const updatedHeroes = state.heroes.map(h =>
              h.id === request.targetId
                ? { ...h, hp: Math.max(0, h.hp - damage) }
                : h
            )
            set({ heroes: updatedHeroes })
          }
        } else if (request.targetType === 'castle') {
          const targetCastle = state.castles.find(c => c.id === request.targetId)
          if (targetCastle) {
            const damage = 50
            const updatedCastles = state.castles.map(c =>
              c.id === request.targetId
                ? { ...c, wallHp: Math.max(0, c.wallHp - damage) }
                : c
            )
            set({ castles: updatedCastles })
          }
        }
      }
    }

    set({
      allianceRequests: updatedRequests,
      factions: updatedFactions
    })
  },

  // 占领城堡
  occupyCastle: (castleId, newOwnerId) => {
    const state = get()
    const castle = state.castles.find(c => c.id === castleId)
    if (!castle) return

    // 检查占领条件：驻军消灭且城墙血量低于10%
    if (castle.garrison.slots.length > 0) return
    if (castle.wallHp > castle.maxWallHp * 0.1) return

    const updatedCastle = {
      ...castle,
      owner: newOwnerId as 'player' | 'enemy' | 'neutral',
      factionId: newOwnerId
    }

    AudioManager.play('castleCapture')
    set({
      castles: state.castles.map(c => c.id === castleId ? updatedCastle : c)
    })

    if (newOwnerId === 'player') {
      ui.toast.success(`你成功占领了城堡「${castle.name}」！`)
    } else {
      ui.toast.warning(`${castle.name} 被敌方势力占领！`)
    }
  },

  // 修复城墙
  repairCastleWall: (castleId, amount) => {
    const state = get()
    const castle = state.castles.find(c => c.id === castleId)
    if (!castle) return

    const repairCost = Math.ceil(amount * 10)
    if (state.resources.gold < repairCost) return

    const updatedCastle = {
      ...castle,
      wallHp: Math.min(castle.maxWallHp, castle.wallHp + amount)
    }

    set({
      castles: state.castles.map(c => c.id === castleId ? updatedCastle : c),
      resources: { ...state.resources, gold: state.resources.gold - repairCost }
    })
  },

  // 生产攻城装备
  produceSiegeEquipment: (castleId, equipmentType) => {
    const state = get()
    const castle = state.castles.find(c => c.id === castleId)
    if (!castle) return

    const hasWorkshop = castle.buildings.some(b => b.type === 'workshop')
    if (!hasWorkshop) return

    const costs: Record<string, { gold: number; wood: number; ore: number }> = {
      catapult: { gold: 1000, wood: 10, ore: 5 },
      ballista: { gold: 1500, wood: 8, ore: 8 },
      siegeTower: { gold: 2000, wood: 15, ore: 3 }
    }

    const cost = costs[equipmentType]
    if (!cost) return

    if (state.resources.gold < cost.gold ||
        state.resources.wood < cost.wood ||
        state.resources.ore < cost.ore) return

    // 映射 equipmentType → 单位 unitType（与 units.ts 配置一致）
    const unitTypeMap: Record<string, string> = {
      catapult: 'siege_catapult',
      ballista: 'siege_ballista',
      siegeTower: 'siege_siegeTower'
    }
    const unitType = unitTypeMap[equipmentType]
    if (!unitType) return

    // 添加到驻军 slot（同 unitType 叠加 count），便于通过 transferUnits 编入英雄队伍参战
    const existingSlot = castle.garrison.slots.find(s => s.unitType === unitType)
    let newSlots
    if (existingSlot) {
      newSlots = castle.garrison.slots.map(s =>
        s.unitType === unitType ? { ...s, count: s.count + 1 } : s
      )
    } else {
      newSlots = [...castle.garrison.slots, { unitType, count: 1, followingHero: false }]
    }

    const updatedCastle = {
      ...castle,
      garrison: { ...castle.garrison, slots: newSlots }
    }

    set({
      castles: state.castles.map(c => c.id === castleId ? updatedCastle : c),
      resources: {
        gold: state.resources.gold - cost.gold,
        wood: state.resources.wood - cost.wood,
        ore: state.resources.ore - cost.ore,
        gems: state.resources.gems,
        sulfur: state.resources.sulfur,
        mercury: state.resources.mercury,
        food: state.resources.food
      }
    })

    // 写入待报告活动日志，下一回合报告中通告
    const equipNameMap: Record<string, string> = {
      catapult: '投石机',
      ballista: '弩炮',
      siegeTower: '攻城塔'
    }
    const equipName = equipNameMap[equipmentType] || equipmentType
    get().addPendingActivity(`⚙️ 生产完成：1 台 ${equipName} 已加入驻军`)
  },

  // 宣战
  declareWar: (factionId1, factionId2) => {
    const state = get()
    const faction1 = state.factions.find(f => f.id === factionId1)
    const faction2 = state.factions.find(f => f.id === factionId2)
    if (!faction1 || !faction2) return

    // 检查是否在停战期
    if (faction1.peaceTurns[factionId2] && faction1.peaceTurns[factionId2] > 0) return

    const updatedFactions = state.factions.map(f => {
      if (f.id === factionId1) {
        return {
          ...f,
          diplomacyStatus: { ...f.diplomacyStatus, [factionId2]: 'war' as const },
          relation: -100
        }
      }
      if (f.id === factionId2) {
        return {
          ...f,
          diplomacyStatus: { ...f.diplomacyStatus, [factionId1]: 'war' as const },
          relation: -100
        }
      }
      return f
    })

    set({ factions: updatedFactions })
  },

  // 求和
  makePeace: (factionId1, factionId2) => {
    const state = get()
    const faction1 = state.factions.find(f => f.id === factionId1)
    const faction2 = state.factions.find(f => f.id === factionId2)
    if (!faction1 || !faction2) return

    // 战力差异越大，求和成功率越高
    const powerDiff = faction1.power - faction2.power
    const successRate = Math.min(0.9, Math.max(0.1, powerDiff / 200 + 0.5))

    if (Math.random() < successRate) {
      const updatedFactions = state.factions.map(f => {
        if (f.id === factionId1) {
          return {
            ...f,
            diplomacyStatus: { ...f.diplomacyStatus, [factionId2]: 'peace' as const },
            peaceTurns: { ...f.peaceTurns, [factionId2]: 30 },
            relation: Math.min(0, f.relation + 30)
          }
        }
        if (f.id === factionId2) {
          return {
            ...f,
            diplomacyStatus: { ...f.diplomacyStatus, [factionId1]: 'peace' as const },
            peaceTurns: { ...f.peaceTurns, [factionId1]: 30 },
            relation: Math.min(0, f.relation + 30)
          }
        }
        return f
      })

      set({ factions: updatedFactions })
      get().checkTasks()
      return true
    }

    return false
  },

  // 结盟
  formAlliance: (factionId1, factionId2) => {
    const state = get()
    const faction1 = state.factions.find(f => f.id === factionId1)
    const faction2 = state.factions.find(f => f.id === factionId2)
    if (!faction1 || !faction2) return

    // 结盟条件：战力达到一定条件且友好值达到
    const powerCondition = faction1.power >= faction2.power * 0.8
    const relationCondition = faction2.relation >= 50

    if (!powerCondition || !relationCondition) return

    const updatedFactions = state.factions.map(f => {
      if (f.id === factionId1) {
        return {
          ...f,
          diplomacyStatus: { ...f.diplomacyStatus, [factionId2]: 'alliance' as const },
          relation: 100
        }
      }
      if (f.id === factionId2) {
        return {
          ...f,
          diplomacyStatus: { ...f.diplomacyStatus, [factionId1]: 'alliance' as const },
          relation: 100
        }
      }
      return f
    })

    set({ factions: updatedFactions })
  },

  // 进入地下城：将英雄传送到地下城入口，切换地图层
  enterDungeon: (dungeonId, heroId) => {
    const state = get()
    const dungeon = state.dungeons.find(d => d.id === dungeonId)
    if (!dungeon) return

    const hero = state.heroes.find(h => h.id === heroId)
    if (!hero) return

    AudioManager.play('click')

    // 生成地下城地形（洞穴风格），并保证入口可通行
    const dungTerrain = generateTerrain(dungeon.size, true, dungeonId) as unknown as string[][]
    if (dungTerrain[dungeon.entryPosition.y]?.[dungeon.entryPosition.x]) {
      dungTerrain[dungeon.entryPosition.y][dungeon.entryPosition.x] = 'cave'
    }

    const updatedHeroes = state.heroes.map(h =>
      h.id === heroId
        ? { ...h, position: { ...dungeon.entryPosition } }
        : h
    )
    // 更新地下城层的战争迷雾，并持久化地下城地形
    const exploredTiles = mergeExplored(
      state.exploredTiles,
      dungeonId,
      computeVisibleTiles(updatedHeroes, dungeon.size)
    )

    set({
      currentLayer: 'dungeon',
      currentDungeonId: dungeonId,
      heroes: updatedHeroes,
      exploredTiles,
      dungeons: state.dungeons.map(d =>
        d.id === dungeonId ? { ...d, terrain: dungTerrain } : d
      )
    })

    ui.toast.info(`你进入了地下城「${dungeon.name}」`)
  },

  // 退出地下城：返回主地图的传送点位置
  exitDungeon: (heroId) => {
    const state = get()
    const dungeon = state.dungeons.find(d => d.id === state.currentDungeonId)
    if (!dungeon) return

    const hero = state.heroes.find(h => h.id === heroId)
    if (!hero) return

    AudioManager.play('click')

    // 检查地下城是否已清空（无怪物）
    const hasMonsters = dungeon.entities.some(e => e.type === 'monster')
    const cleared = !hasMonsters

    const updatedHeroes = state.heroes.map(h =>
      h.id === heroId
        ? { ...h, position: { ...dungeon.returnPosition } }
        : h
    )
    // 更新主地图层的战争迷雾
    const exploredTiles = mergeExplored(
      state.exploredTiles,
      'main',
      computeVisibleTiles(updatedHeroes, state.mapSize || 80)
    )

    set({
      currentLayer: 'main',
      currentDungeonId: null,
      dungeons: state.dungeons.map(d =>
        d.id === dungeon.id ? { ...d, cleared } : d
      ),
      heroes: updatedHeroes,
      exploredTiles
    })

    if (cleared) {
      ui.toast.success(`你完成了地下城「${dungeon.name}」的探索，返回主地图`)
    } else {
      ui.toast.info(`你从地下城「${dungeon.name}」撤回主地图`)
    }
  },

  // 检查任务完成情况（不发放奖励，玩家可在任务面板手动领取）
  checkTasks: () => {
    const state = get()
    const updatedTasks = state.tasks.map(task => {
      if (task.completed) return task

      let done = false
      switch (task.id) {
        case 'task_1': // 收集3个资源点
          done = state.resourcesCollected >= 3
          break
        case 'task_2': // 击败5个怪物
          done = state.monstersKilled >= 5
          break
        case 'task_3': // 与敌对势力停战（任一非玩家派系与玩家处于 peace 且有 peaceTurns）
          done = state.factions.some(f =>
            !f.isPlayer &&
            f.diplomacyStatus.player === 'peace' &&
            (f.peaceTurns.player || 0) > 0
          )
          break
        case 'task_4': // 击败任意一个 Boss
          done = state.killedBosses.length >= 1
          break
        case 'task_5': // 击败三大 Boss，获得帝王之剑
          done = state.killedBosses.length >= 3
          break
      }

      if (done && !task.completed) {
        ui.toast.success(`任务完成：「${task.title}」可前往任务面板领取奖励`)
      }

      return done ? { ...task, completed: true } : task
    })

    set({ tasks: updatedTasks })
  },

  // 领取任务奖励
  claimTaskReward: (taskId) => {
    const state = get()
    if (state.claimedTaskIds.includes(taskId)) return
    const task = state.tasks.find(t => t.id === taskId)
    if (!task || !task.completed) return

    const reward = task.rewardData || {}
    const newResources = { ...state.resources }
    if (reward.gold) newResources.gold += reward.gold
    if (reward.wood) newResources.wood += reward.wood
    if (reward.ore) newResources.ore += reward.ore
    if (reward.gems) newResources.gems += reward.gems
    if (reward.sulfur) newResources.sulfur += reward.sulfur
    if (reward.mercury) newResources.mercury += reward.mercury
    if (reward.food) newResources.food += reward.food

    const expGain = reward.exp || 0

    set({
      resources: newResources,
      claimedTaskIds: [...state.claimedTaskIds, taskId],
      heroes: state.heroes.map(h =>
        h.id === state.selectedHero && expGain > 0
          ? { ...h, exp: h.exp + expGain }
          : h
      )
    })

    AudioManager.play('levelUp')
    ui.toast.success(`领取任务奖励：「${task.title}」${task.reward || ''}`)
  }
}))
