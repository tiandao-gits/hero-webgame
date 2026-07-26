// 游戏核心类型定义

export interface Position {
  x: number
  y: number
}

export interface Resources {
  gold: number
  wood: number
  ore: number
  gems: number
  sulfur: number
  mercury: number
  food: number
}

export interface HeroAttributes {
  attack: number
  defense: number
  mana: number
  knowledge: number
}

export interface HeroSkill {
  id: string
  level: number // 0=未学习, 1=基础, 2=高级, 3=专家
}

export type ItemRarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary'

export interface Item {
  id: string
  name: string
  type: 'weapon' | 'armor' | 'accessory'
  attack?: number
  defense?: number
  hp?: number          // 生命值加成
  speed?: number       // 速度加成
  mana?: number        // 法力值加成
  critRate?: number    // 暴击率（0-100）
  critDamage?: number  // 暴击伤害倍率（1.5=150%伤害）
  lifeSteal?: number   // 普通攻击吸血比例（10=造成实际伤害的10%）
  rarity?: ItemRarity  // 品质
  special?: string
  levelRequired: number
  strengthRequired?: number
}

// 药水类型
export type PotionType = 'heal_hp' | 'heal_mana' | 'buff_attack' | 'buff_defense' | 'weaken_enemy' | 'town_portal' | 'temp_action'

export interface Potion {
  id: string
  name: string
  type: PotionType
  value: number
  duration?: number // 持续回合数（buff类）
  icon: string
  description: string
}

// 临时buff
export interface Buff {
  id: string
  type: 'attack' | 'defense' | 'action'
  value: number
  remainingTurns: number
}

export interface Hero {
  id: string
  name: string
  factionId: string
  level: number
  exp: number
  hp: number
  maxHp: number
  mana: number
  maxMana: number
  attributes: HeroAttributes
  skills: HeroSkill[]
  // 技能点：升级时获得，学习/升级技能时消耗
  skillPoints: number
  equipment: {
    weapon: Item | null
    armor: Item | null
    accessory: Item | null
  }
  potions: Potion[]
  buffs: Buff[]
  actionPoints: number
  maxActionPoints: number
  position: Position
  army: Army
  // 背包：存放未装备的武器/防具/饰品
  inventory?: Item[]
  /** 剧情或任务授予的特定兵种系永久攻击加成。 */
  troopAttackBonuses?: Record<string, number>
}

export interface ArmySlot {
  unitType: string
  count: number
  followingHero: boolean
  /** 战后持久化的整支堆栈剩余生命；旧存档缺失时按满血处理。 */
  currentHp?: number
}

export interface Army {
  slots: ArmySlot[]
}

export type BuildingType = 'farm' | 'mine' | 'sawmill' | 'tavern' | 'barracks' | 'smithy' | 'market' | 'shop' | 'wall' | 'workshop' | 'training_ground' | 'chamber_of_commerce' | 'tax_office'

export interface Building {
  id: string
  type: BuildingType
  level: number
}

export interface Construction {
  type: BuildingType
  targetLevel: number
  remainingTurns: number
}
export interface SiegeEquipment {
  id: string
  type: 'catapult' | 'ballista' | 'siegeTower'
  name: string
  attack: number
  count: number
  icon: string
}

export interface Castle {
id: string
name: string
owner: 'player' | 'enemy' | 'neutral' | null
factionId?: string
position: Position
buildings: Building[]
garrison: Army
wallHp: number
maxWallHp: number
siegeEquipment: SiegeEquipment[]
/** 正在建造/升级中的建筑 */
construction?: Construction | null
/** 城堡金库（累积税收，英雄靠近可收取） */
gold: number
/** 当前人口 */
population: number
/** 人口上限（由城墙等级派生：floor(maxWallHp/500)*100） */
maxPopulation: number
/** 税率 0~0.5（0%~50%），默认 0.1 */
taxRate: number
/** 最近执行城墙修复/升级的回合；用于每座城堡每回合各限一次。 */
lastWallRepairTurn?: number
lastWallUpgradeTurn?: number
}

export interface MapEntity {
  id: string
  type: 'resource' | 'monster' | 'neutral_city' | 'neutral_tribe' | 'artifact' | 'chest' | 'teleport'
  position: Position
  data: any
}

export interface NarrativeChoice {
  id: string
  label: string
  description: string
  voice?: string
  handler?: string
  storyFlag?: string | null
  storyDirection?: string
  /** 玩家选择该选项后的回应文本；若设置，选择后不关闭剧情背景，继续在对话框中显示该回应（可含 \n 分段） */
  response?: string
  /** 回应文本对应的语音 voice_id（可选） */
  responseVoice?: string
  /** 回应的说话人显示名（默认沿用 scene.speaker） */
  responseSpeaker?: string
}

export interface NarrativeScene {
  id: string
  title: string
  speaker: string
  /** @deprecated 节点图模式下字幕由 dialogue 节点的 text 提供；保留仅为兼容 random events/side quests/endings 的自动展开路径 */
  text?: string
  portrait: string
  /** @deprecated 节点图模式下选项由 choice 节点的 choices 提供；保留仅为兼容自动展开路径 */
  choices?: NarrativeChoice[]
  mandatory?: boolean
  /** @deprecated 节点图模式下节点类型决定行为；保留仅为兼容自动展开路径 */
  mode?: 'choice' | 'dialogue'
  continueLabel?: string
  characterId?: string
  bgImage?: string | null
  bgm?: string | null
  /** @deprecated 节点图模式下开场语音由 intro dialogue 节点的 voices 提供；保留仅为兼容自动展开路径 */
  introVoice?: string | string[] | null
  act?: string
  trigger?: string
  triggerCondition?: string
  /** 节点图（唯一运行时结构）。19 个主线 scene 全部使用显式 nodes；random events/side quests/endings 通过 expandSceneToNodes 自动生成 */
  nodes?: NarrativeNode[]
  /** 起始节点 ID（节点图模式）。省略时默认为 nodes[0].id */
  startNodeId?: string
  /** 运行时字段：当前所在节点 ID。不持久化，由 resolveNarrativeChoice 更新 */
  currentNodeId?: string
}

/** 对话节点：播放一段或多段语音 + 字幕，播完后按 next 跳转或 end=true 结束场景 */
export interface NarrativeDialogueNode {
  id: string                       // 节点 ID，scene 内唯一
  type: 'dialogue'
  /** 语音 voice_id 列表（按顺序播放）；可省略，仅显示字幕 */
  voices?: string[]
  /** 字幕文本；省略时由 voices 反查 getVoiceText 重建 */
  text?: string
  /** 说话人显示名；省略时沿用 scene.speaker */
  speaker?: string
  /** 说话人 characterId（用于立绘）；省略时沿用 scene.characterId */
  characterId?: string
  /** 跳转目标：播完后跳到的下一节点 ID */
  next?: string
  /** 若 next 未设置且 end=true，标记场景结束 */
  end?: boolean
}

/** 选择节点的边（选项）。与 NarrativeChoice 字段大部分重叠，差异：必填 next，无 response/responseVoice/responseSpeaker */
export interface NarrativeChoiceEdge {
  id: string                       // 选项 ID（与 story-effects.json 的 choiceId 一致）
  label: string
  description?: string             // 省略时由 voices[0]/edge.voice 重建
  voice?: string                   // 兼容旧 choice.voice
  /** 选择后跳转的节点 ID（必填） */
  next: string
  handler?: string
  storyFlag?: string | null
  storyDirection?: string
}

/** 选择节点：弹出选项框 */
export interface NarrativeChoiceNode {
  id: string
  type: 'choice'
  /** 选项前的提示文本（可选） */
  prompt?: string
  choices: NarrativeChoiceEdge[]
}

export type NarrativeNode = NarrativeDialogueNode | NarrativeChoiceNode

// 中立部落数据结构（MapEntity.data，当 type === 'neutral_tribe' 时使用）
export interface NeutralTribeData {
  name: string
  level: number                                            // 部落等级 1-5（影响原始部队规模、朝贡、升级消耗）
  originalArmy: { unitType: string; count: number }[]      // 原始部队，每回合按级别增加；消灭后即可成为附属地
  ownerFactionId: string | null                            // null=中立 / 'player' / 'enemy_1' / 'enemy_2' = 已附属
  favor: number                                            // 好感度 0-100，贿赂提升，≥100 自动归顺玩家
  tributeLevel: number                                     // 朝贡等级 1-3，升级后增加朝贡
  lastBribeTurn?: number                                   // 最近一次贿赂回合
  lastAttackTurn?: number                                  // 最近一次攻打回合
  lastTributeUpgradeTurn?: number                          // 最近一次升级朝贡回合
}

// 地下城地图配置
export interface DungeonMap {
  id: string
  name: string
  size: number
  // 传送点：主地图 <-> 地下城
  entryPosition: Position       // 地下城入口（在地下城地图中的位置）
  returnPosition: Position      // 从地下城返回后，主地图传送点的位置
  entities: MapEntity[]
  cleared: boolean
  // 地下城地形（二维数组），首次进入时生成
  terrain?: string[][]
}

export interface BattleUnit {
  id: string
  unitType: string
  count: number
  currentHp: number
  maxHp: number
  attack: number
  defense: number
  speed: number
  position: Position
  side: 'player' | 'enemy'
  hasMoved: boolean
  hasAttacked: boolean
  // 英雄单位标识（英雄作为独立战斗单位参战）
  isHero?: boolean
  heroId?: string
  // 英雄可用法力值（仅英雄单位）
  mana?: number
  maxMana?: number
  // 暴击属性（来自装备）
  critRate?: number
  critDamage?: number
  lifeSteal?: number
  // Boss 单位标识（Boss 有阶段机制：50%HP 狂暴、召唤小怪、AOE 吐息）
  isBoss?: boolean
  // Boss 狂暴状态（HP < 50% 时触发，攻击 +50%，速度 +2）
  enraged?: boolean
  /** 剧情效果：在指定战斗回合及以前跳过行动。 */
  skipTurnUntil?: number
  /** 裂隙法师已使用的召唤次数，单场战斗最多 2 次。 */
  summonsUsed?: number
  /** 残血撤退标记（#1：标记后触发敌方全队追击） */
  isRetreating?: boolean
  /** 主动技能冷却：{ [skillId]: 剩余回合数 }（仅英雄单位，战斗中维护） */
  skillCooldowns?: Record<string, number>
  /** 英雄已学技能快照（仅英雄单位，战斗初始化时从 HeroBattleData 拷贝） */
  heroSkills?: HeroSkill[]
}

// 战斗类型：野战 / 攻城战
export type BattleType = 'field' | 'siege'

// 野战区域配色（基于地图地形）
export type BattleRegion = 'forest' | 'desert' | 'mountain' | 'snow' | 'cave' | 'crypt' | 'grass'

// 攻城战城墙/城门结构
export interface SiegeStructure {
  id: string
  type: 'wall' | 'gate'
  position: Position
  hp: number
  maxHp: number
  // hp <= maxHp * 0.1 时为 true（视为攻破，全员可通行）
  destroyed: boolean
  /** 结构体防御值（减少攻击方伤害） */
  defense: number
}

// 野战障碍物（占据一个战斗格，单位必须绕行）
export interface BattleObstacle {
  position: Position
  kind: 'rock' | 'tree' | 'bush' | 'stump' | 'log' | 'stalagmite' | 'crystal' | 'bones' | 'pillar' | 'web'
}

export type GamePhase = 'menu' | 'map' | 'battle' | 'castle' | 'hero'

export interface QuestObjective {
  type: 'collect' | 'kill' | 'reach' | 'alliance' | 'tributary' | 'reforge' | 'defeat' | 'defeatOrAlliance' | 'sign' | 'recruit'
  targetId?: string
  required: number | 'all'
}

export interface Task {
  id: string
  title: string
  description: string
  type: 'main' | 'side' | 'boss' | 'transition'
  completed: boolean
  /** 未满足前置条件时不展示为可执行任务。 */
  available?: boolean
  act?: string
  prerequisites?: string[]
  objectives?: QuestObjective[]
  unlocks?: string[]
  storyFlags?: { setOnComplete?: string } | Record<string, unknown>
  failable?: boolean
  reward?: string
  // 实际奖励数据，领取时发放
  rewardData?: {
    gold?: number
    wood?: number
    ore?: number
    gems?: number
    sulfur?: number
    mercury?: number
    food?: number
    exp?: number
  }
  /** 支线抉择分支（可选；合并自原 side-quests.json 的 branches）。
   *  仅 side 类型且涉及剧情选择时存在。每个分支引用 NarrativeChoice 字段，
   *  voice/responseVoice 字段指向 dialog_voice.json 中的 voiceId。
   *  description 字段为 UI 短提示（如 "亏钱换物资"），与 voice 朗读文本非冗余。 */
  branches?: NarrativeChoice[]
}

// 外交状态
export type DiplomacyStatus = 'war' | 'peace' | 'alliance'

export type FactionAIStrategy = 'aggressive' | 'defensive' | 'balanced' | 'economic'
export type FactionEconomyMode = 'normal' | 'saving'
export type WarOperationStage = 'assemble' | 'march' | 'attack' | 'resupply' | 'retreat' | 'complete'

export interface AIBuildOrder {
  castleId: string
  buildingType: BuildingType
  targetLevel: number
}

export interface AIRecruitOrder {
  castleId: string
  unitType: string
  count: number
}

export interface WarOperation {
  id: string
  factionId: string
  targetFactionId: string
  targetType: 'hero' | 'castle'
  targetId: string
  targetPosition: Position
  sourceCastleId: string
  assignedHeroId: string | null
  stage: WarOperationStage
  requiredPower: number
  createdTurn: number
  lastProgressTurn: number
  failedAttacks: number
  /** 远征军实际经过的地图格，用于玩家查看行军轨迹。 */
  path: Position[]
}

export interface AIIntelReport {
  id: string
  factionId: string
  targetFactionId: string
  targetType: 'hero' | 'castle'
  targetId: string
  position: Position
  powerMin: number
  powerMax: number
  lastSeenTurn: number
}

export interface FactionAIState {
  resources: Resources
  incomeForecast: number[]
  strategy: FactionAIStrategy
  economyMode: FactionEconomyMode
  knownTiles: string[]
  intelReports: AIIntelReport[]
  defenseReserve: Record<string, number>
  buildQueue: AIBuildOrder[]
  recruitQueue: AIRecruitOrder[]
  operations: WarOperation[]
  lastHeroRecruitTurn: number
}

// 协战请求
export interface AllianceWarRequest {
  id: string
  fromFactionId: string
  toFactionId: string
  targetFactionId: string
  targetType: 'hero' | 'castle'
  targetId: string
  accepted: boolean | null
  turn: number
}

export interface Faction {
  id: string
  name: string
  power: number
  relation: number
  isPlayer: boolean
  castles: string[]
  heroes: string[]
  diplomacyStatus: Record<string, DiplomacyStatus> // 与其他派系的关系
  peaceTurns: Record<string, number> // 停战剩余回合（求和后30回合不能宣战）
  // 玩家派对对外交任务的进度：key=目标势力id，value=已完成任务数（也即可进行的下一个任务索引）
  missionProgress?: Record<string, number>
  /** 非玩家势力的真实经济、建设、招募和持久战争状态。旧存档允许缺省并在 AI 回合补齐。 */
  ai?: FactionAIState
  /** 势力是否已被消灭（英雄与城堡全部丧失）。已消灭势力不参与 AI 行动、不显示在外交面板。 */
  eliminated?: boolean
}

export interface GameState {
  turn: number
  phase: 'player' | 'ai' | 'battle'
  resources: Resources
  heroes: Hero[]
  castles: Castle[]
  mapEntities: MapEntity[]
  selectedHero: string | null
  gamePhase: GamePhase
  tasks: Task[]
  factions: Faction[]
  gameOver: 'win' | 'lose' | null
  allianceRequests: AllianceWarRequest[]
  // 地图尺寸
  mapSize: number
  // 主地图地形（二维数组），用于寻路与渲染
  terrain: string[][]
  // 当前所在地图层：'main' 主地图 / 'dungeon' 地下城
  currentLayer: 'main' | 'dungeon'
  // 地下城列表
  dungeons: DungeonMap[]
  // 当前所在的地下城 id（currentLayer === 'dungeon' 时有效）
  currentDungeonId: string | null
  // 任务进度追踪：击杀怪物数 / 收集资源数
  monstersKilled: number
  resourcesCollected: number
  killedBosses: string[]
  hasEmperorSword: boolean
  /** 怪物定期刷新：上次刷新回合（每 10 回合刷新一波新怪物）。旧存档缺字段时由迁移逻辑补 0。 */
  lastMonsterRefreshTurn: number
  claimedTaskIds: string[]
  /** 数据驱动剧情旗标；旧存档加载时默认为空对象。 */
  storyFlags: Record<string, boolean | number | string>
  /** 剧情抉择使用的声望与失誓计数。 */
  reputation: number
  oathBroken: number
  /** 连锁随机事件的最早触发回合。 */
  pendingStoryEvents: Record<string, number>
  // 战争迷雾：已探索的格子（按层 key: 'main' 或 dungeonId），探索过永久可见
  exploredTiles: Record<string, string[]>
}
