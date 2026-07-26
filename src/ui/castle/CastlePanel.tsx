import { useState } from 'react'
import { useGameStore } from '../../stores/gameStore'
import { ui } from '../../stores/uiStore'
import { BUILDING_CONFIGS, BuildingCategory } from '../../game/config/buildings'
import { UNIT_CONFIGS, getUpgradeTarget, getUnitUpgradeLevel } from '../../game/config/units'
import { getCraftableWeapons, getCraftableArmors, getCraftableAccessories, createItemFromTemplate, RARITY_COLORS, RARITY_LABELS, RARITY_BORDER_COLORS } from '../../game/config/items'
import { X, Hammer, UserPlus, Shield, Sword, ArrowLeftRight, Users, ArrowUp, Clock, Dumbbell } from 'lucide-react'
import { BuildingType, Hero } from '../../types/game'
import { CostDisplay, canAfford } from '../feedback/CostDisplay'
import { RESOURCE_ICONS } from '../../game/config/resources'
import { describeMissingRecruitResources, getMaxRecruitable, getRecruitCost } from '../../game/utils/recruitmentRules'
import { getUnitRecycleRefund } from '../../game/utils/unitRecyclingRules'
import {
  WALL_MAX_LIMIT,
  WALL_HP_PER_POPULATION_LEVEL,
  WALL_REPAIR_COST,
  WALL_REPAIR_HP,
  WALL_UPGRADE_COST
} from '../../stores/game/castleMaintenanceRules'

interface CastlePanelProps {
  onClose: () => void
  onOpenTransfer?: (heroId: string, castleId: string) => void
  castleId?: string | null
}

type BuildingFilter = 'all' | BuildingCategory

const BUILDING_FILTERS: { id: BuildingFilter; label: string; icon: string }[] = [
  { id: 'all', label: '全部', icon: '▦' },
  { id: 'economy', label: '资源生产', icon: '🌾' },
  { id: 'military', label: '军事训练', icon: '⚔️' },
  { id: 'commerce', label: '商业财政', icon: '💰' },
  { id: 'service', label: '英雄服务', icon: '🛠️' }
]

interface QuantitySelectorProps {
  value: number
  max: number
  onChange: (value: number) => void
  compact?: boolean
}

function QuantitySelector({ value, max, onChange, compact = false }: QuantitySelectorProps) {
  const safeMax = Math.max(1, max)
  const setValue = (next: number) => onChange(Math.max(1, Math.min(safeMax, Math.floor(next || 1))))
  return (
    <div className={`flex items-center overflow-hidden rounded border border-medieval-gold/35 bg-stone-950/70 ${compact ? 'h-7' : 'h-8'}`}>
      <button type="button" onClick={() => setValue(value - 1)} className="h-full px-2 text-medieval-gold hover:bg-medieval-gold/10">−</button>
      <input
        type="number"
        min={1}
        max={safeMax}
        value={Math.min(value, safeMax)}
        onChange={event => setValue(Number(event.target.value))}
        className="h-full w-14 border-x border-medieval-gold/25 bg-transparent text-center text-xs text-medieval-parchment outline-none [appearance:textfield]"
      />
      <button type="button" onClick={() => setValue(value + 1)} className="h-full px-2 text-medieval-gold hover:bg-medieval-gold/10">＋</button>
      <button type="button" onClick={() => setValue(safeMax)} className="h-full border-l border-medieval-gold/25 px-2 text-[10px] text-amber-200 hover:bg-medieval-gold/10">最大</button>
    </div>
  )
}

function RecycleRefundDisplay({ unitType, count }: { unitType: string; count: number }) {
  const config = UNIT_CONFIGS[unitType]
  if (!config) return null
  const refund = getUnitRecycleRefund(config, count)

  return (
    <div className="min-w-[130px] text-[10px] text-medieval-parchment/60">
      预计返还
      <span className="ml-1 text-yellow-300">💰{refund.gold}</span>
      {refund.ore > 0 && <span className="ml-1 text-slate-300">⛏️{refund.ore}</span>}
      {refund.gems > 0 && <span className="ml-1 font-bold text-cyan-300">💎{refund.gems}</span>}
    </div>
  )
}

export function CastlePanel({ onClose, onOpenTransfer, castleId }: CastlePanelProps) {
  // 中危 #11：细粒度 selector 替代全量订阅。
  // 原写法 `const { ... } = useGameStore()` 会让 CastlePanel 在任何 store 字段
  // （包括 aiTurnActive / mapOffset 等 UI 状态）变化时都重渲染。
  const castles = useGameStore(s => s.castles)
  const resources = useGameStore(s => s.resources)
  const spendResources = useGameStore(s => s.spendResources)
  const updateCastle = useGameStore(s => s.updateCastle)
  const turn = useGameStore(s => s.turn)
  const addHero = useGameStore(s => s.addHero)
  const heroes = useGameStore(s => s.heroes)
  const addItemToInventory = useGameStore(s => s.addItemToInventory)
  const selectedHero = useGameStore(s => s.selectedHero)
  const isHeroNearCastle = useGameStore(s => s.isHeroNearCastle)
  const upgradeUnit = useGameStore(s => s.upgradeUnit)
  const rushConstruction = useGameStore(s => s.rushConstruction)
  const collectCastleGold = useGameStore(s => s.collectCastleGold)
  const setTaxRate = useGameStore(s => s.setTaxRate)
  const addPendingActivity = useGameStore(s => s.addPendingActivity)
  const purchasePotion = useGameStore(s => s.purchasePotion)
  const recycleUnits = useGameStore(s => s.recycleUnits)
  const upgradeEquipmentQuality = useGameStore(s => s.upgradeEquipmentQuality)
  const produceSiegeEquipment = useGameStore(s => s.produceSiegeEquipment)
  const repairCastleWall = useGameStore(s => s.repairCastleWall)
  const upgradeCastleWall = useGameStore(s => s.upgradeCastleWall)
  const [selectedTab, setSelectedTab] = useState<'buildings' | 'recruit' | 'train' | 'recycle' | 'craft' | 'shop' | 'garrison' | 'tax'>('buildings')
  const [shopHeroId, setShopHeroId] = useState<string>(selectedHero || '')
  const [craftView, setCraftView] = useState<'forge' | 'upgrade'>('forge')
  const [buildingFilter, setBuildingFilter] = useState<BuildingFilter>('all')
  const [recruitCounts, setRecruitCounts] = useState<Record<string, number>>({})
  const [recycleCounts, setRecycleCounts] = useState<Record<string, number>>({})

  // 低危 #1：城堡易主静默切换。
  // 原写法 `castles.find(c => c.id === castleId && player) ?? castles.find(c => player)`：
  // 若面板打开期间指定城堡被敌方攻陷（owner 变 enemy），fallback 会静默把面板切到
  // 另一座玩家城堡，后续操作（招募/制造/调度）会作用到错误目标上。
  // 改为：找不到指定玩家城堡时关闭面板，让玩家重新打开正确的城堡。
  const playerCastle = castleId
    ? castles.find(c => c.id === castleId && (c.owner === 'player' || c.factionId === 'player'))
    : castles.find(c => c.owner === 'player' || c.factionId === 'player')
  if (!playerCastle) {
    // 用 setTimeout 避免在 render 阶段调用父组件 onClose（React 警告）。
    setTimeout(() => onClose(), 0)
    return null
  }

  const hasBuilding = (type: BuildingType) => playerCastle.buildings.some(b => b.type === type)
  const getBuildingLevel = (type: BuildingType) => playerCastle.buildings.find(b => b.type === type)?.level || 0
  const taxOffice = playerCastle.buildings.find(building => building.type === 'tax_office')
  const effectiveTaxRate = taxOffice ? playerCastle.taxRate : 0

  const handleBuild = (buildingType: BuildingType) => {
    const config = BUILDING_CONFIGS[buildingType]
    const existingBuilding = playerCastle.buildings.find(b => b.type === buildingType)
    const level = existingBuilding ? existingBuilding.level + 1 : 1
    if (level > config.maxLevel) return

    // 正在建造中的建筑不能再次建造
    if (playerCastle.construction) {
      ui.toast.error('当前已有建筑正在建造中，请等待完成')
      return
    }

    const cost = config.cost(level)
    if (!canAfford(cost, resources)) {
      ui.toast.error('资源不足，无法建造/升级')
      return
    }
    if (spendResources(cost)) {
      const turns = config.buildTurns(level)
      updateCastle(playerCastle.id, {
        construction: { type: buildingType, targetLevel: level, remainingTurns: turns }
      })
      ui.toast.success(`开始建造 ${config.name} Lv.${level}，需要 ${turns} 回合`)
    }
  }

  const handleRecruitHero = () => {
    if (!hasBuilding('tavern')) return
    const tavernLevel = getBuildingLevel('tavern')
    const cost = { gold: 2000 * tavernLevel, wood: 0, ore: 0, gems: 0, sulfur: 0, mercury: 0, food: 0 }
    if (!canAfford(cost, resources)) {
      ui.toast.error('金币不足，无法招募英雄')
      return
    }
    if (!spendResources(cost)) return

    const heroNames = ['亚瑟', '兰斯洛特', '盖文', '崔斯坦', '珀西瓦尔', '加拉哈德']
    const name = heroNames[Math.floor(Math.random() * heroNames.length)]

    const newHero: Hero = {
      id: `hero_${Date.now()}`,
      name,
      factionId: 'player',
      level: 1,
      exp: 0,
      hp: 80 + tavernLevel * 20,
      maxHp: 80 + tavernLevel * 20,
      mana: 5 + tavernLevel * 5,
      maxMana: 5 + tavernLevel * 5,
      attributes: {
        attack: 1 + Math.floor(Math.random() * 3),
        defense: 1 + Math.floor(Math.random() * 3),
        mana: 5 + tavernLevel * 5,
        knowledge: 3 + Math.floor(Math.random() * 3)
      },
      skills: [],
      skillPoints: 1,
      equipment: { weapon: null, armor: null, accessory: null },
      potions: [],
      buffs: [],
      actionPoints: 5 + tavernLevel,
      maxActionPoints: 5 + tavernLevel,
      position: { ...playerCastle.position },
      army: { slots: [{ unitType: 'pikeman', count: 10 * tavernLevel, followingHero: true }] }
    }
    addHero(newHero)
    ui.toast.success(`成功招募英雄 ${name}`)
  }

  const handleRecruitUnit = (unitType: string, requestedCount: number) => {
    if (unitType.startsWith('siege_')) {
      ui.toast.error('攻城器械不能在校场招募，请先建造工坊并在「攻城工坊」中生产')
      return
    }
    if (!hasBuilding('barracks')) return
    const unitConfig = UNIT_CONFIGS[unitType]
    if (!unitConfig) return

    const recruitCount = Math.max(1, Math.floor(requestedCount))
    const cost = getRecruitCost(unitConfig, recruitCount)
    if (!canAfford(cost, resources)) {
      ui.toast.error(`无法招募：${describeMissingRecruitResources(cost, resources)}`)
      return
    }
    if (!spendResources(cost)) return

    const count = recruitCount
    const existingSlot = playerCastle.garrison.slots.find(s => s.unitType === unitType)

    if (existingSlot) {
      updateCastle(playerCastle.id, {
        garrison: {
          slots: playerCastle.garrison.slots.map(s =>
            s.unitType === unitType ? { ...s, count: s.count + count } : s
          )
        }
      })
    } else {
      updateCastle(playerCastle.id, {
        garrison: { slots: [...playerCastle.garrison.slots, { unitType, count, followingHero: false }] }
      })
    }
    ui.toast.success(`招募 ${unitConfig.name} x${count}`)
  }

  // 调度部队：判断当前选中英雄是否在本城堡附近
  const selectedHeroData = heroes.find(h => h.id === selectedHero)
  const nearbyPlayerHeroes = heroes.filter(hero =>
    hero.factionId === 'player' &&
    Math.abs(hero.position.x - playerCastle.position.x) <= 1 &&
    Math.abs(hero.position.y - playerCastle.position.y) <= 1
  )
  const canTransfer = !!(selectedHeroData && onOpenTransfer && isHeroNearCastle(selectedHeroData.id))

  const handleOpenTransfer = () => {
    if (!selectedHeroData) {
      ui.toast.error('请先在地图上选中一个英雄')
      return
    }
    if (!isHeroNearCastle(selectedHeroData.id)) {
      ui.toast.error('英雄需要靠近城堡才能调度部队')
      return
    }
    onOpenTransfer?.(selectedHeroData.id, playerCastle.id)
  }

  // 计算英雄与城堡驻军兵力对比
  const heroArmyCount = selectedHeroData?.army.slots.reduce((s, slot) => s + slot.count, 0) || 0
  const garrisonCount = playerCastle.garrison.slots.reduce((s, slot) => s + slot.count, 0)

  // ===== 城墙维护 =====
  // 修复：耐久扩大 10 倍后，每次恢复 300 HP，成本保持不变。
  const wallDamaged = playerCastle.wallHp < playerCastle.maxWallHp
  const repairedThisTurn = playerCastle.lastWallRepairTurn === turn
  const canRepair = wallDamaged && !repairedThisTurn && canAfford(WALL_REPAIR_COST, resources)

  // 升级：maxWallHp +500，同时回满 wallHp
  const upgradedThisTurn = playerCastle.lastWallUpgradeTurn === turn
  const canUpgradeWall = playerCastle.maxWallHp < WALL_MAX_LIMIT
    && !upgradedThisTurn
    && canAfford(WALL_UPGRADE_COST, resources)

  // 城墙防御等级不随耐久的 10 倍放大而额外增长。
  // 当前耐久度（wallHp）影响实际能承受的伤害量；防御值代表墙厚
  const wallDefense = Math.max(1, Math.floor(playerCastle.maxWallHp / WALL_HP_PER_POPULATION_LEVEL))
  // 当前防御效率 = wallHp / maxWallHp（满血 100%，破损时按比例衰减）
  const wallDefenseEfficiency = playerCastle.maxWallHp > 0
    ? Math.round((playerCastle.wallHp / playerCastle.maxWallHp) * 100)
    : 0
  const trainingGroundLevel = getBuildingLevel('training_ground')
  const trainingSources = [
    {
      id: 'castle',
      label: '城堡驻军',
      heroId: undefined as string | undefined,
      slots: playerCastle.garrison.slots
    },
    ...nearbyPlayerHeroes.map(hero => ({
      id: hero.id,
      label: `附近英雄 · ${hero.name}`,
      heroId: hero.id,
      slots: hero.army.slots
    }))
  ]
  const getUpgradeableSlots = (slots: typeof playerCastle.garrison.slots) => slots.filter(slot => {
    const target = getUpgradeTarget(slot.unitType)
    const targetConfig = target ? UNIT_CONFIGS[target] : null
    return Boolean(
      targetConfig
      && (!targetConfig.trainingGroundLevel || trainingGroundLevel >= targetConfig.trainingGroundLevel)
    )
  })

  const handleRepairWall = () => {
    if (repairedThisTurn) {
      ui.toast.warning('该城堡本回合已经修复过城墙')
      return
    }
    if (!canRepair) {
      if (!wallDamaged) {
        ui.toast.info('城墙已满，无需修复')
      } else {
        ui.toast.error('资源不足，无法修复城墙')
      }
      return
    }
    repairCastleWall(playerCastle.id, WALL_REPAIR_HP)
  }

  const handleUpgradeWall = () => {
    if (upgradedThisTurn) {
      ui.toast.warning('该城堡本回合已经升级过城墙')
      return
    }
    if (playerCastle.maxWallHp >= WALL_MAX_LIMIT) {
      ui.toast.info('城墙已达最高等级')
      return
    }
    if (!canAfford(WALL_UPGRADE_COST, resources)) {
      ui.toast.error('资源不足，无法升级城墙')
      return
    }
    upgradeCastleWall(playerCastle.id)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="medieval-border flex h-[560px] min-h-0 w-[640px] max-h-[calc(100dvh-2rem)] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-lg bg-gradient-to-b from-stone-800 to-medieval-dark">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b-2 border-medieval-gold p-3">
          <div className="flex items-center gap-3">
            <span className="text-2xl">🏰</span>
            <div>
              <h2 className="text-lg font-medieval text-medieval-gold">{playerCastle.name}</h2>
              <div className="text-xs text-medieval-parchment/70 flex items-center gap-2">
                <span>城墙耐久: <span className="text-medieval-parchment font-bold">{playerCastle.wallHp}/{playerCastle.maxWallHp}</span></span>
                <span className="text-medieval-gold/40">|</span>
                <span>防御值: <span className="text-blue-300 font-bold">{wallDefense}</span> <span className="text-medieval-parchment/50">({wallDefenseEfficiency}%)</span></span>
              </div>
            </div>
          </div>
          <button onClick={onClose} className="text-medieval-parchment hover:text-medieval-gold">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex shrink-0 overflow-x-auto border-b border-medieval-gold/30">
          {(['buildings', 'recruit', 'train', 'recycle', 'craft', 'shop', 'garrison', 'tax'] as const).map(tab => (
            <button
              key={tab}
              onClick={() => setSelectedTab(tab)}
              className={`px-3 py-1.5 font-medieval text-sm transition-colors ${
                selectedTab === tab
                  ? 'text-medieval-gold border-b-2 border-medieval-gold'
                  : 'text-medieval-parchment/70 hover:text-medieval-parchment'
              }`}
            >
              {tab === 'buildings' && '建筑'}
              {tab === 'recruit' && '招募'}
              {tab === 'train' && '训练'}
              {tab === 'recycle' && '回收'}
              {tab === 'craft' && '制造'}
              {tab === 'shop' && '商店'}
              {tab === 'garrison' && '驻军'}
              {tab === 'tax' && '税收'}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="min-h-0 flex-1 touch-pan-y overscroll-contain overflow-y-auto p-3">
          {selectedTab === 'buildings' && (
            <>
              {/* 城墙维护 */}
              <div className="bg-stone-900/50 rounded-lg border border-medieval-gold/30 p-2.5 mb-3">
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-lg">🛡️</span>
                  <div className="flex-1">
                    <div className="text-medieval-parchment font-bold text-sm">城墙维护</div>
                    <div className="text-xs text-medieval-parchment/70">
                      耐久 HP {playerCastle.wallHp}/{playerCastle.maxWallHp} · 上限 {WALL_MAX_LIMIT}
                    </div>
                  </div>
                  {/* 防御值徽章 */}
                  <div className="bg-blue-900/40 border border-blue-500/40 rounded px-2 py-1 text-center">
                    <div className="text-[9px] text-blue-300/70">防御值</div>
                    <div className="text-sm text-blue-300 font-bold leading-none">{wallDefense}</div>
                    <div className="text-[8px] text-blue-300/60 mt-0.5">效率 {wallDefenseEfficiency}%</div>
                  </div>
                  {/* 人口徽章 */}
                  <div className="bg-emerald-900/40 border border-emerald-500/40 rounded px-2 py-1 text-center">
                    <div className="text-[9px] text-emerald-300/70">人口</div>
                    <div className="text-sm text-emerald-300 font-bold leading-none">{playerCastle.population}</div>
                    <div className="text-[8px] text-emerald-300/60 mt-0.5">/{playerCastle.maxPopulation}</div>
                  </div>
                </div>
                {/* HP 进度条 */}
                <div className="h-2 bg-stone-800 rounded-full overflow-hidden mb-1">
                  <div
                    className={`h-full transition-all ${
                      playerCastle.wallHp / playerCastle.maxWallHp > 0.5
                        ? 'bg-green-500'
                        : playerCastle.wallHp / playerCastle.maxWallHp > 0.25
                        ? 'bg-yellow-500'
                        : 'bg-red-500'
                    }`}
                    style={{ width: `${(playerCastle.wallHp / playerCastle.maxWallHp) * 100}%` }}
                  />
                </div>
                <div className="text-[9px] text-medieval-parchment/50 mb-2">
                  防御值 = floor(最大 HP / 50)，城墙破损时防御效率按耐久比例衰减；攻城战中减少敌方伤害
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {/* 修复 */}
                  <div className="bg-stone-800/50 rounded p-2 border border-medieval-gold/20">
                    <div className="text-[10px] text-medieval-parchment/70 mb-1">
                      修复 +{WALL_REPAIR_HP} HP
                    </div>
                    <div className="mb-1.5">
                      <CostDisplay cost={WALL_REPAIR_COST} resources={resources} />
                    </div>
                    <button
                      onClick={handleRepairWall}
                      disabled={!canRepair}
                      className="medieval-button w-full text-[11px] py-1 flex items-center justify-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Hammer className="w-3 h-3" />
                      {repairedThisTurn ? '本回合已修复' : wallDamaged ? '修复城墙' : '已满血'}
                    </button>
                  </div>
                  {/* 升级 */}
                  <div className="bg-stone-800/50 rounded p-2 border border-medieval-gold/20">
                    <div className="text-[10px] text-medieval-parchment/70 mb-1">
                      升级 +50 最大 HP（回满）· 防御 +1 · 人口上限 +100
                    </div>
                    <div className="mb-1.5">
                      <CostDisplay cost={WALL_UPGRADE_COST} resources={resources} />
                    </div>
                    <button
                      onClick={handleUpgradeWall}
                      disabled={!canUpgradeWall}
                      className="medieval-button w-full text-[11px] py-1 flex items-center justify-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <ArrowUp className="w-3 h-3" />
                      {upgradedThisTurn ? '本回合已升级' : playerCastle.maxWallHp >= WALL_MAX_LIMIT ? '已满级' : '升级城墙'}
                    </button>
                  </div>
                </div>
              </div>

              {/* 建造中提示 */}
              {playerCastle.construction && (
                <div className="bg-amber-900/30 border border-amber-500/40 rounded-lg p-2.5 mb-3 flex items-center gap-2">
                  <Clock className="w-4 h-4 text-amber-400 animate-pulse" />
                  <div className="flex-1 text-xs">
                    <span className="text-amber-200 font-bold">
                      {BUILDING_CONFIGS[playerCastle.construction.type]?.name} Lv.{playerCastle.construction.targetLevel}
                    </span>
                    <span className="text-medieval-parchment/70"> 建造中，剩余 {playerCastle.construction.remainingTurns} 回合</span>
                  </div>
                  <button
                    onClick={() => rushConstruction(playerCastle.id)}
                    disabled={resources.gems < playerCastle.construction.remainingTurns * 3}
                    className="text-[10px] px-2 py-1 rounded bg-purple-600/50 hover:bg-purple-600/70 border border-purple-400/40 text-purple-100 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1 flex-shrink-0"
                  >
                    <span>💎</span>
                    <span>加速 ({playerCastle.construction.remainingTurns * 3})</span>
                  </button>
                </div>
              )}

              <div className="mb-3 flex flex-wrap gap-1.5 rounded-lg border border-medieval-gold/25 bg-stone-900/55 p-2">
                {BUILDING_FILTERS.map(filter => {
                  const count = Object.values(BUILDING_CONFIGS).filter(config => !config.hidden && (filter.id === 'all' || config.category === filter.id)).length
                  return (
                    <button
                      key={filter.id}
                      type="button"
                      onClick={() => setBuildingFilter(filter.id)}
                      className={`rounded-md border px-2.5 py-1.5 text-[11px] transition-colors ${
                        buildingFilter === filter.id
                          ? 'border-medieval-gold bg-medieval-gold/15 text-medieval-gold'
                          : 'border-stone-700 bg-stone-800/60 text-medieval-parchment/65 hover:border-medieval-gold/45 hover:text-medieval-parchment'
                      }`}
                    >
                      <span className="mr-1">{filter.icon}</span>{filter.label}
                      <span className="ml-1 text-[9px] opacity-60">{count}</span>
                    </button>
                  )
                })}
              </div>

              <div className="grid grid-cols-2 gap-3">
              {Object.values(BUILDING_CONFIGS).filter(config => !config.hidden && (buildingFilter === 'all' || config.category === buildingFilter)).map(config => {
                const existingBuilding = playerCastle.buildings.find(b => b.type === config.id)
                const currentLevel = existingBuilding?.level || 0
                const nextLevel = currentLevel + 1
                const canBuild = nextLevel <= config.maxLevel
                const cost = canBuild ? config.cost(nextLevel) : null
                const affordable = cost ? canAfford(cost, resources) : false
                const isConstructing = playerCastle.construction?.type === config.id
                const buildTurns = canBuild ? config.buildTurns(nextLevel) : 0
                // 当前产量
                const currentProd = currentLevel > 0 && config.production ? config.production(currentLevel) : null
                // 下一级产量
                const nextProd = canBuild && config.production ? config.production(nextLevel) : null

                return (
                  <div key={config.id} className={`bg-stone-900/50 rounded-lg border p-2.5 flex flex-col h-full ${
                    isConstructing ? 'border-amber-500/50' : 'border-medieval-gold/30'
                  }`}>
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-lg">{config.icon}</span>
                      <div className="flex-1">
                        <div className="text-medieval-parchment font-bold text-sm">{config.name}</div>
                        <div className="text-xs text-medieval-parchment/70">等级 {currentLevel}/{config.maxLevel}</div>
                      </div>
                    </div>
                    <p className="text-xs text-medieval-parchment/60 mb-2">{config.description}</p>

                    {/* 资源产量信息 */}
                    {config.production && (
                      <div className="bg-stone-800/40 rounded p-1.5 mb-2 text-[10px] space-y-0.5">
                        {currentProd && Object.entries(currentProd).map(([key, val]) => (
                          <div key={key} className="flex justify-between">
                            <span className="text-medieval-parchment/60">当前产量</span>
                            <span className="text-green-300 font-bold">
                              {RESOURCE_ICONS[key as string] || ''} +{val}
                              <span className="text-medieval-parchment/50">/回合</span>
                            </span>
                          </div>
                        ))}
                        {nextProd && Object.entries(nextProd).map(([key, val]) => {
                          const currentVal = currentProd?.[key as keyof typeof currentProd] || 0
                          const diff = (val as number) - (currentVal as number)
                          return (
                            <div key={key} className="flex justify-between">
                              <span className="text-medieval-parchment/60">下一级</span>
                              <span className="text-yellow-300 font-bold">
                                {RESOURCE_ICONS[key as string] || ''} +{val}
                                <span className="text-medieval-parchment/50">/回合</span>
                                {diff > 0 && <span className="text-green-400 ml-1">(+{diff})</span>}
                              </span>
                            </div>
                          )
                        })}
                      </div>
                    )}

                    {/* 升级所需回合 */}
                    {canBuild && (
                      <div className="flex items-center gap-1 text-[10px] text-amber-300/80 mb-1.5">
                        <Clock className="w-3 h-3" />
                        <span>升级需 {buildTurns} 回合</span>
                      </div>
                    )}

                    {/* 操作区：统一高度、贴底对齐，保证同行按钮整齐 */}
                    <div className="mt-auto">
                      {isConstructing ? (
                        <div className="w-full h-8 text-center text-xs text-amber-300 bg-amber-900/30 rounded border border-amber-500/40 flex items-center justify-center">
                          <Clock className="w-3 h-3 mr-1 animate-pulse" />
                          建造中... ({playerCastle.construction!.remainingTurns} 回合)
                        </div>
                      ) : canBuild && cost ? (
                        <button
                          onClick={() => handleBuild(config.id as BuildingType)}
                          disabled={!affordable || !!playerCastle.construction}
                          className="medieval-button w-full h-8 text-xs flex items-center justify-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <Hammer className="w-3.5 h-3.5" />
                          {currentLevel === 0 ? '建造' : '升级'}
                        </button>
                      ) : (
                        <div className="w-full h-8 text-center text-xs text-medieval-parchment/40 flex items-center justify-center">
                          已满级
                        </div>
                      )}
                      <div className="mt-1.5 min-h-[18px]">
                        {cost && !isConstructing && (
                          <CostDisplay cost={cost} resources={resources} />
                        )}
                      </div>
                    </div>
                  </div>
                )
              })}
              </div>
            </>
          )}

          {selectedTab === 'recruit' && (
            <div className="space-y-3">
              {/* 招募英雄 */}
              <div className="bg-stone-900/50 rounded-lg border border-medieval-gold/30 p-2.5">
                <div className="flex items-center gap-2 mb-1">
                  <UserPlus className="w-4 h-4 text-medieval-gold" />
                  <h3 className="text-medieval-gold font-medieval text-sm">招募英雄</h3>
                  <span className="text-xs text-medieval-parchment/60 ml-auto">
                    {hasBuilding('tavern') ? `酒馆 Lv.${getBuildingLevel('tavern')}` : '需建造酒馆'}
                  </span>
                </div>
                {hasBuilding('tavern') ? (
                  <>
                    <div className="mb-2">
                      <CostDisplay
                        cost={{ gold: 2000 * getBuildingLevel('tavern') }}
                        resources={resources}
                      />
                    </div>
                    <button
                      onClick={handleRecruitHero}
                      disabled={!canAfford({ gold: 2000 * getBuildingLevel('tavern') }, resources)}
                      className="medieval-button px-3 py-1.5 flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed text-xs"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      招募英雄
                    </button>
                  </>
                ) : (
                  <div className="text-xs text-medieval-parchment/50 py-2 text-center">先建造酒馆🍺才能招募英雄</div>
                )}
              </div>

              {/* 招募士兵 */}
              <div className="bg-stone-900/50 rounded-lg border border-medieval-gold/30 p-2.5">
                <div className="flex items-center gap-2 mb-2">
                  <Shield className="w-4 h-4 text-medieval-gold" />
                  <h3 className="text-medieval-gold font-medieval text-sm">招募士兵</h3>
                  <span className="text-xs text-medieval-parchment/60 ml-auto">
                    {hasBuilding('barracks')
                      ? `校场 Lv.${getBuildingLevel('barracks')} · 可自选招募数量`
                      : '需建造校场'}
                  </span>
                </div>
                {hasBuilding('barracks') ? (
                  <div className="grid grid-cols-2 gap-2">
                    {Object.entries(UNIT_CONFIGS)
                      .filter(([unitType]) => {
                        const config = UNIT_CONFIGS[unitType]
                        if (config.category !== 'faction') return false
                        // 攻城器械只能由工坊生产，禁止混入校场招募列表。
                        if (unitType.startsWith('siege_')) return false
                        // 升级兵种（有 upgradeFrom）不能直接招募，只能通过训练场升级获得
                        if (config.upgradeFrom) return false
                        return config.basic || config.faction === playerCastle.factionId
                      })
                      .map(([unitType, config]) => {
                        const requiredLevel = config.barracksLevel || 1
                        const barracksLevel = getBuildingLevel('barracks')
                        const unlocked = barracksLevel >= requiredLevel
                        const maxAffordable = getMaxRecruitable(config, resources)
                        const recruitCount = Math.min(recruitCounts[unitType] ?? Math.min(5, Math.max(1, maxAffordable)), Math.max(1, maxAffordable))
                        const cost = getRecruitCost(config, recruitCount)
                        const affordable = canAfford(cost, resources)
                        return (
                          <div
                            key={unitType}
                            className={`bg-stone-800/50 rounded p-2 border ${
                              unlocked ? 'border-medieval-gold/20' : 'border-stone-700/30 opacity-50'
                            }`}
                          >
                            <div className="flex items-center gap-2 mb-1">
                              <span className="text-base">{config.icon}</span>
                              <div className="flex-1 min-w-0">
                                <div className="text-medieval-parchment font-bold text-xs truncate">{config.name}</div>
                                <div className="text-[10px] text-medieval-parchment/60">
                                  攻 {config.attack} | 防 {config.defense}
                                </div>
                              </div>
                              <span className={`text-[10px] px-1.5 py-0.5 rounded ${
                                unlocked
                                  ? 'bg-green-900/50 text-green-300'
                                  : 'bg-red-900/50 text-red-300'
                              }`}>
                                Lv.{requiredLevel}
                              </span>
                            </div>
                            <div className="mb-1.5">
                              <CostDisplay cost={cost} resources={resources} />
                            </div>
                            <div className="mb-1.5">
                              <QuantitySelector
                                value={recruitCount}
                                max={maxAffordable}
                                compact
                                onChange={value => setRecruitCounts(current => ({ ...current, [unitType]: value }))}
                              />
                            </div>
                            <button
                              onClick={() => handleRecruitUnit(unitType, recruitCount)}
                              disabled={!unlocked || !affordable || maxAffordable < 1}
                              className="medieval-button w-full text-[11px] py-1 disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              {unlocked ? `招募 ${recruitCount} 名` : `需校场 Lv.${requiredLevel}`}
                            </button>
                          </div>
                        )
                      })}
                  </div>
                ) : (
                  <div className="text-xs text-medieval-parchment/50 py-2 text-center">先建造校场🏛️才能招募士兵</div>
                )}
              </div>

              {/* 攻城器械只能由工坊生产 */}
              <div className="bg-stone-900/50 rounded-lg border border-orange-500/35 p-2.5">
                <div className="flex items-center gap-2 mb-2">
                  <Hammer className="w-4 h-4 text-orange-300" />
                  <h3 className="text-orange-200 font-medieval text-sm">攻城工坊</h3>
                  <span className="ml-auto text-xs text-medieval-parchment/60">
                    {hasBuilding('workshop') ? `工坊 Lv.${getBuildingLevel('workshop')}` : '需建造工坊'}
                  </span>
                </div>
                {!hasBuilding('workshop') ? (
                  <div className="rounded border border-amber-500/25 bg-amber-950/20 py-3 text-center text-xs text-amber-200/75">
                    投石车、弩车和攻城塔不能在校场招募，请先在建筑页建造工坊。
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-2">
                    {([
                      { type: 'catapult', unitType: 'siege_catapult', level: 1, cost: { gold: 1000, wood: 10, ore: 5 } },
                      { type: 'ballista', unitType: 'siege_ballista', level: 2, cost: { gold: 1500, wood: 8, ore: 8 } },
                      { type: 'siegeTower', unitType: 'siege_siegeTower', level: 3, cost: { gold: 2000, wood: 15, ore: 3 } }
                    ] as const).map(entry => {
                      const config = UNIT_CONFIGS[entry.unitType]
                      const unlocked = getBuildingLevel('workshop') >= entry.level
                      const affordable = canAfford(entry.cost, resources)
                      return (
                        <div key={entry.type} className={`rounded border p-2 ${unlocked ? 'border-orange-500/30 bg-orange-950/15' : 'border-stone-700 bg-stone-900/50 opacity-55'}`}>
                          <div className="mb-1 flex items-center gap-2">
                            <span className="text-lg">{config.icon}</span>
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-xs font-bold text-medieval-parchment">{config.name}</div>
                              <div className="text-[9px] text-medieval-parchment/55">需要工坊 Lv.{entry.level}</div>
                            </div>
                          </div>
                          <CostDisplay cost={entry.cost} resources={resources} />
                          <button
                            onClick={() => produceSiegeEquipment(playerCastle.id, entry.type)}
                            disabled={!unlocked || !affordable}
                            className="medieval-button mt-1.5 w-full py-1 text-[10px] disabled:opacity-40"
                          >
                            {unlocked ? '生产 1 台' : `工坊 Lv.${entry.level} 解锁`}
                          </button>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>

              {!hasBuilding('tavern') && !hasBuilding('barracks') && (
                <div className="text-center text-medieval-parchment/70 py-2 text-xs">
                  请先在「建筑」tab 中建造酒馆或校场
                </div>
              )}
            </div>
          )}

          {selectedTab === 'train' && (
            <div className="space-y-3">
              <div className="bg-stone-900/50 rounded-lg border border-medieval-gold/30 p-2.5">
                <div className="flex items-center gap-2 mb-2">
                  <Dumbbell className="w-4 h-4 text-medieval-gold" />
                  <h3 className="text-medieval-gold font-medieval text-sm">训练场</h3>
                  <span className="text-xs text-medieval-parchment/60 ml-auto">
                    {hasBuilding('training_ground')
                      ? `训练场 Lv.${getBuildingLevel('training_ground')}`
                      : '需建造训练场'}
                  </span>
                </div>
                {hasBuilding('training_ground') ? (
                  <>
                    <div className="text-[10px] text-medieval-parchment/60 mb-2 leading-relaxed">
                      城堡驻军和相邻己方英雄的士兵都可升级。不同级别兵种自动分槽，不可混编。
                      <br />Lv1 解锁精锐兵种（II级），Lv3 解锁皇家兵种（III级），Lv5 训练费用最低。
                    </div>
                    {trainingSources.every(source => getUpgradeableSlots(source.slots).length === 0) ? (
                      <div className="text-center text-medieval-parchment/50 py-3 text-xs">
                        城堡驻军与附近英雄暂无可升级士兵（可能需要提升训练场等级）
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {trainingSources.map(source => {
                          const upgradeableSlots = getUpgradeableSlots(source.slots)
                          if (upgradeableSlots.length === 0) return null
                          return (
                            <div key={source.id} className="space-y-2">
                              <div className="border-b border-medieval-gold/20 pb-1 text-xs font-bold text-medieval-gold/80">
                                {source.label}
                              </div>
                              {upgradeableSlots.map(slot => {
                                const target = getUpgradeTarget(slot.unitType)!
                                const targetConfig = UNIT_CONFIGS[target]
                                const sourceConfig = UNIT_CONFIGS[slot.unitType]
                                const upgradeCost = targetConfig.upgradeCost
                                const costPerUnit = upgradeCost
                                  ? { gold: upgradeCost.gold || 0, wood: 0, ore: upgradeCost.ore || 0, gems: upgradeCost.gems || 0, sulfur: 0, mercury: 0, food: 0 }
                                  : null

                                return (
                                  <UpgradeRow
                                    key={`${source.id}-${slot.unitType}`}
                                    sourceName={sourceConfig?.name || slot.unitType}
                                    sourceIcon={sourceConfig?.icon || '⚔️'}
                                    targetName={targetConfig.name}
                                    targetIcon={targetConfig.icon}
                                    targetLevel={targetConfig.upgradeLevel || 2}
                                    availableCount={slot.count}
                                    costPerUnit={costPerUnit}
                                    resources={resources}
                                    onUpgrade={(count) => upgradeUnit(
                                      playerCastle.id,
                                      slot.unitType,
                                      target,
                                      count,
                                      source.heroId
                                    )}
                                  />
                                )
                              })}
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="text-xs text-medieval-parchment/50 py-2 text-center">先建造训练场🏫才能升级士兵</div>
                )}
              </div>
            </div>
          )}

          {selectedTab === 'recycle' && (
            <div className="space-y-3">
              <div className="rounded-lg border border-medieval-gold/35 bg-stone-900/60 p-3">
                <div className="flex items-center gap-2">
                  <ArrowLeftRight className="w-4 h-4 text-medieval-gold" />
                  <h3 className="text-medieval-gold font-medieval text-sm">兵种回收站</h3>
                  <span className="ml-auto text-[10px] text-medieval-parchment/55">训练场功能</span>
                </div>
                <p className="mt-1 text-[11px] leading-5 text-medieval-parchment/65">
                  回收后返还招募资源的一半；皇家与消耗钻石招募的高级单位至少返还 1 颗钻石，中立兵种同样可以回收。
                </p>
              </div>

              {!hasBuilding('training_ground') ? (
                <div className="rounded-lg border border-amber-500/35 bg-amber-950/20 px-4 py-8 text-center">
                  <Dumbbell className="w-8 h-8 text-amber-300/70 mx-auto mb-2" />
                  <div className="text-sm font-bold text-amber-200">需要先建造训练场</div>
                  <div className="mt-1 text-xs text-medieval-parchment/60">入口会一直保留；训练场建成后即可回收驻军和附近英雄的部队。</div>
                </div>
              ) : (
                <>
                  <div className="rounded-lg border border-stone-700 bg-stone-900/45 p-3">
                    <div className="mb-2 flex items-center gap-2 text-sm font-bold text-medieval-parchment">
                      <Shield className="w-4 h-4 text-amber-300" /> 城堡驻军
                    </div>
                    {playerCastle.garrison.slots.length === 0 ? (
                      <div className="rounded bg-stone-800/45 py-4 text-center text-xs text-medieval-parchment/50">当前城堡没有可回收的驻军</div>
                    ) : (
                      <div className="space-y-2">
                        {playerCastle.garrison.slots.map(slot => {
                          const key = `castle:${playerCastle.id}:${slot.unitType}`
                          const count = Math.min(recycleCounts[key] || 1, slot.count)
                          return (
                            <div key={slot.unitType} className="flex flex-wrap items-center gap-2 rounded bg-stone-800/60 border border-stone-700 p-2">
                              <span>{UNIT_CONFIGS[slot.unitType]?.icon || '⚔️'}</span>
                              <span className="min-w-[140px] flex-1 text-xs text-medieval-parchment">{UNIT_CONFIGS[slot.unitType]?.name || slot.unitType} ×{slot.count}</span>
                              <RecycleRefundDisplay unitType={slot.unitType} count={count} />
                              <QuantitySelector value={count} max={slot.count} compact onChange={value => setRecycleCounts(current => ({ ...current, [key]: value }))} />
                              <button onClick={() => recycleUnits('castle', playerCastle.id, slot.unitType, count)} className="rounded border border-red-500/40 px-2.5 py-1.5 text-[10px] text-red-200 hover:bg-red-950/40">回收所选</button>
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>

                  <div className="rounded-lg border border-blue-500/30 bg-blue-950/15 p-3">
                    <div className="mb-1 flex items-center gap-2 text-sm font-bold text-blue-100">
                      <Users className="w-4 h-4 text-blue-300" /> 附近英雄部队
                    </div>
                    <div className="mb-2 text-[10px] text-blue-100/55">英雄必须位于本城堡同格或相邻一格；所有符合条件的英雄都会列在这里。</div>
                    {nearbyPlayerHeroes.length === 0 ? (
                      <div className="rounded bg-blue-950/25 py-4 text-center text-xs text-blue-100/50">本城堡附近没有英雄，暂时无法回收英雄部队</div>
                    ) : nearbyPlayerHeroes.every(hero => hero.army.slots.length === 0) ? (
                      <div className="rounded bg-blue-950/25 py-4 text-center text-xs text-blue-100/50">附近英雄当前没有可回收部队</div>
                    ) : (
                      <div className="space-y-2">
                        {nearbyPlayerHeroes.flatMap(hero => hero.army.slots.map(slot => {
                          const key = `hero:${hero.id}:${slot.unitType}`
                          const count = Math.min(recycleCounts[key] || 1, slot.count)
                          return (
                            <div key={`${hero.id}-${slot.unitType}`} className="flex flex-wrap items-center gap-2 rounded bg-blue-950/25 border border-blue-500/30 p-2">
                              <span>{UNIT_CONFIGS[slot.unitType]?.icon || '⚔️'}</span>
                              <span className="min-w-[170px] flex-1 text-xs text-blue-100">{hero.name} · {UNIT_CONFIGS[slot.unitType]?.name || slot.unitType} ×{slot.count}</span>
                              <RecycleRefundDisplay unitType={slot.unitType} count={count} />
                              <QuantitySelector value={count} max={slot.count} compact onChange={value => setRecycleCounts(current => ({ ...current, [key]: value }))} />
                              <button onClick={() => recycleUnits('hero', hero.id, slot.unitType, count)} className="rounded border border-red-500/40 px-2.5 py-1.5 text-[10px] text-red-200 hover:bg-red-950/40">回收所选</button>
                            </div>
                          )
                        }))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {selectedTab === 'craft' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2 rounded-lg border border-medieval-gold/30 bg-stone-900/55 p-2">
                <button onClick={() => setCraftView('forge')} className={`rounded border py-2 text-xs font-medieval transition-colors ${craftView === 'forge' ? 'border-medieval-gold bg-medieval-gold/15 text-medieval-gold' : 'border-stone-700 text-medieval-parchment/55 hover:text-medieval-parchment'}`}>
                  🔨 装备制造
                </button>
                <button onClick={() => setCraftView('upgrade')} className={`rounded border py-2 text-xs font-medieval transition-colors ${craftView === 'upgrade' ? 'border-purple-400 bg-purple-900/35 text-purple-200' : 'border-stone-700 text-medieval-parchment/55 hover:text-medieval-parchment'}`}>
                  ✨ 品质强化
                </button>
              </div>

              <div className={`${craftView === 'forge' ? '' : 'hidden'} bg-stone-900/50 rounded-lg border border-medieval-gold/30 p-2.5`}>
                <div className="flex items-center gap-2 mb-2">
                  <Sword className="w-4 h-4 text-medieval-gold" />
                  <h3 className="text-medieval-gold font-medieval text-sm">制造装备</h3>
                  <span className="text-xs text-medieval-parchment/60 ml-auto">
                    {hasBuilding('smithy') ? `铁匠铺 Lv.${getBuildingLevel('smithy')}` : '需建造铁匠铺'}
                  </span>
                </div>
                {hasBuilding('smithy') ? (
                  (() => {
                    const sl = getBuildingLevel('smithy')
                    const weapons = getCraftableWeapons(sl)
                    const armors = getCraftableArmors(sl)
                    const accessories = getCraftableAccessories(sl)
                    const allCraftable = [...weapons, ...armors, ...accessories]

                    const handleCraft = (templateId: string) => {
                      const template = allCraftable.find(t => t.id === templateId)
                      if (!template || !template.craftCost) return
                      const cost: any = { gold: template.craftCost.gold, wood: template.craftCost.wood || 0, ore: template.craftCost.ore || 0, gems: template.craftCost.gems || 0, sulfur: 0, mercury: 0, food: 0 }
                      // P0 #5：先校验目标英雄存在 + 派系归属，再扣资源。
                      // 原写法 spendResources 在前、heroes.find 在后——无英雄时资源白扣；
                      // 且 heroes.find(...) || heroes[0] 无 factionId 过滤，
                      // heroes[0] 可能是 AI 英雄，装备直接资敌。
                      const targetHero = heroes.find(h => h.id === selectedHero && h.factionId === 'player')
                        || heroes.find(h => h.factionId === 'player')
                      if (!targetHero) {
                        ui.toast.error('没有可用英雄来接收装备')
                        return
                      }
                      if (!canAfford(cost, resources)) {
                        ui.toast.error('资源不足，无法制造')
                        return
                      }
                      if (!spendResources(cost)) return
                      const item = createItemFromTemplate(template)
                      addItemToInventory(targetHero.id, item)
                      ui.toast.success(`${template.name} 已制造，存入 ${targetHero.name} 的背包`)
                      // 写入待报告活动日志，下一回合报告中通告
                      addPendingActivity(`🔨 制造完成：${template.name}（存入 ${targetHero.name} 背包）`)
                    }

                    return (
                      <div className="grid grid-cols-2 gap-2">
                        {allCraftable.map(template => {
                          const cost: any = template.craftCost
                            ? { gold: template.craftCost.gold, wood: template.craftCost.wood || 0, ore: template.craftCost.ore || 0, gems: template.craftCost.gems || 0, sulfur: 0, mercury: 0, food: 0 }
                            : { gold: 0, wood: 0, ore: 0, gems: 0, sulfur: 0, mercury: 0, food: 0 }
                          const affordable = canAfford(cost, resources)
                          const rarityColor = RARITY_COLORS[template.rarity]
                          const borderColor = RARITY_BORDER_COLORS[template.rarity]
                          const itemIcon = template.type === 'weapon' ? '⚔️' : template.type === 'armor' ? '🛡️' : '💍'
                          return (
                            <div key={template.id} className={`bg-stone-800/50 rounded p-2 border ${borderColor}`}>
                              <div className="flex items-center gap-1.5 mb-1">
                                <span className="text-sm">{itemIcon}</span>
                                <div className="flex-1 min-w-0">
                                  <div className={`font-bold text-[11px] truncate ${rarityColor}`}>{template.name}</div>
                                  <div className="text-[9px] text-medieval-parchment/50">
                                    {RARITY_LABELS[template.rarity]} · {template.type === 'weapon' ? '武器' : template.type === 'armor' ? '护甲' : '饰品'}
                                  </div>
                                </div>
                              </div>
                              {/* 属性显示 */}
                              <div className="text-[9px] text-medieval-parchment/70 mb-1 space-y-0.5">
                                {template.attack ? <div className="text-red-300">攻击 +{template.attack}</div> : null}
                                {template.defense ? <div className="text-blue-300">防御 +{template.defense}</div> : null}
                                {template.hp ? <div className="text-green-300">生命 +{template.hp}</div> : null}
                                {template.speed ? <div className="text-yellow-300">速度 +{template.speed}</div> : null}
                                {template.critRate ? <div className="text-orange-300">暴击 +{template.critRate}%</div> : null}
                                {template.mana ? <div className="text-purple-300">法力 +{template.mana}</div> : null}
                              </div>
                              <div className="mb-1.5">
                                <CostDisplay cost={cost} resources={resources} />
                              </div>
                              <button
                                onClick={() => handleCraft(template.id)}
                                disabled={!affordable}
                                className="medieval-button w-full text-[11px] py-1 flex items-center justify-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed"
                              >
                                <Hammer className="w-3 h-3" />
                                制造
                              </button>
                            </div>
                          )
                        })}
                      </div>
                    )
                  })()
                ) : (
                  <div className="text-xs text-medieval-parchment/50 py-2 text-center">先建造铁匠铺🔨才能制造装备</div>
                )}
              </div>

              {craftView === 'upgrade' && (() => {
                if (!hasBuilding('smithy')) {
                  return (
                    <div className="rounded-lg border border-purple-500/30 bg-stone-900/50 p-5 text-center">
                      <div className="text-sm font-medieval text-purple-200">铁匠铺品质强化</div>
                      <div className="mt-2 text-xs text-medieval-parchment/55">请先在「建筑」页建造铁匠铺，建成后本入口即可使用。</div>
                    </div>
                  )
                }
                if (!selectedHeroData) {
                  return (
                    <div className="rounded-lg border border-purple-500/30 bg-stone-900/50 p-5 text-center">
                      <div className="text-sm font-medieval text-purple-200">铁匠铺品质强化</div>
                      <div className="mt-2 text-xs text-medieval-parchment/55">请先在大地图右侧选择一名英雄。</div>
                    </div>
                  )
                }
                const heroAtThisCastle = nearbyPlayerHeroes.some(hero => hero.id === selectedHeroData.id)
                if (!heroAtThisCastle) {
                  return (
                    <div className="rounded-lg border border-purple-500/30 bg-stone-900/50 p-5 text-center">
                      <div className="text-sm font-medieval text-purple-200">铁匠铺品质强化 · {selectedHeroData.name}</div>
                      <div className="mt-2 text-xs text-medieval-parchment/55">英雄必须移动到当前城堡同格或相邻一格，才能强化其武器和护甲。</div>
                    </div>
                  )
                }
                const items = [selectedHeroData.equipment.weapon, selectedHeroData.equipment.armor, ...(selectedHeroData.inventory || [])]
                  .filter((item): item is NonNullable<typeof item> => !!item && (item.type === 'weapon' || item.type === 'armor'))
                const qualityOrder = ['common', 'uncommon', 'rare', 'epic', 'legendary'] as const
                const costs = [500, 1000, 2500, 5000]
                const chances = [100, 82, 58, 32]
                return (
                  <div className="bg-stone-900/50 rounded-lg border border-purple-500/30 p-2.5">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-lg">✨</span>
                      <div className="text-purple-200 font-medieval text-sm">铁匠铺品质强化 · {selectedHeroData.name}</div>
                      <span className="ml-auto rounded border border-purple-400/30 bg-purple-950/30 px-2 py-0.5 text-[9px] text-purple-200">制造页 → 品质强化</span>
                    </div>
                    <div className="text-[10px] text-medieval-parchment/60 mb-2">五档品质：普通 → 优良 → 极品 → 圣器 → 神器。失败会回到普通；圣器以上获得额外属性。</div>
                    {items.length === 0 ? <div className="text-xs text-medieval-parchment/45">该英雄没有可强化的武器或护甲</div> : (
                      <div className="space-y-1.5">
                        {items.map(item => {
                          const index = qualityOrder.indexOf(item.rarity || 'common')
                          const maxed = index >= qualityOrder.length - 1
                          return (
                            <div key={item.id} className="flex items-center gap-2 rounded bg-stone-800/60 border border-stone-700 p-2">
                              <span>{item.type === 'weapon' ? '⚔️' : '🛡️'}</span>
                              <span className="text-xs text-medieval-parchment flex-1">{item.name} · {RARITY_LABELS[item.rarity || 'common']}</span>
                              <button disabled={maxed || resources.gold < costs[index]} onClick={() => upgradeEquipmentQuality(selectedHeroData.id, item.id)} className="medieval-button px-2 py-1 text-[10px] disabled:opacity-40">
                                {maxed ? '已达神器' : `${costs[index]}金 · ${chances[index]}%`}
                              </button>
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )
              })()}

              <div className={`${craftView === 'forge' ? '' : 'hidden'} bg-stone-900/30 rounded-lg border border-medieval-gold/20 p-2.5 text-xs text-medieval-parchment/60 leading-relaxed`}>
                <div className="font-bold text-medieval-gold/80 mb-1">说明</div>
                制造的装备会自动存入当前选中英雄的背包（若无选中则给第一位英雄）。
                武器提供攻击+暴击，护甲提供防御+生命，饰品提供多种属性。
                在英雄详情面板的「背包」tab 可装备/卸下。
                <div className="mt-1 text-amber-300/70">※ 装备加成仅对英雄自身生效，不影响其所带领的部队。</div>
              </div>
            </div>
          )}

          {selectedTab === 'shop' && (
            <div className="space-y-3">
              <div className="bg-stone-900/50 rounded-lg border border-medieval-gold/30 p-3">
                <div className="flex items-center gap-2 mb-3">
                  <span className="text-xl">🧪</span>
                  <div>
                    <h3 className="text-medieval-gold font-medieval text-sm">炼金商店</h3>
                    <div className="text-[10px] text-medieval-parchment/60">回城卷轴价格亲民；购买后归所选英雄携带</div>
                  </div>
                </div>
                {!hasBuilding('shop') ? (
                  <div className="text-xs text-medieval-parchment/50 text-center py-4">请先在建筑页建造商店</div>
                ) : (
                  <>
                    <label className="block text-xs text-medieval-parchment/70 mb-2">
                      接收英雄
                      <select value={shopHeroId} onChange={e => setShopHeroId(e.target.value)} className="ml-2 bg-stone-950 border border-medieval-gold/30 rounded px-2 py-1 text-medieval-parchment">
                        <option value="">请选择英雄</option>
                        {heroes.filter(hero => hero.factionId === 'player' && isHeroNearCastle(hero.id)).map(hero => <option key={hero.id} value={hero.id}>{hero.name}</option>)}
                      </select>
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {([
                        ['heal_hp', '治疗药水', '恢复生命', 120, '🧪'],
                        ['heal_mana', '魔法药水', '恢复法力', 140, '💧'],
                        ['buff_attack', '力量药水', '战斗中增加攻击', 260, '⚔️'],
                        ['buff_defense', '铁壁药水', '战斗中增加防御', 260, '🛡️'],
                        ['weaken_enemy', '虚弱药剂', '降低全体敌军攻防', 420, '☠️'],
                        ['town_portal', '回城卷轴', '仅大地图使用，立即回城', 180, '🌀']
                      ] as const).map(([type, name, desc, price, icon]) => (
                        <div key={type} className="rounded border border-medieval-gold/25 bg-stone-800/60 p-2 flex items-center gap-2">
                          <span className="text-xl">{icon}</span>
                          <div className="flex-1 min-w-0">
                            <div className="text-xs font-bold text-medieval-parchment">{name}</div>
                            <div className="text-[9px] text-medieval-parchment/55">{desc}</div>
                          </div>
                          <button disabled={!shopHeroId || resources.gold < price} onClick={() => purchasePotion(shopHeroId, type)} className="medieval-button text-[10px] px-2 py-1 disabled:opacity-40">{price}金</button>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {selectedTab === 'garrison' && (
            <div className="space-y-3">
              {/* 部队调度入口 */}
              <div className="bg-stone-900/50 rounded-lg border border-medieval-gold/30 p-2.5">
                <div className="flex items-center gap-2 mb-2">
                  <ArrowLeftRight className="w-4 h-4 text-medieval-gold" />
                  <h3 className="text-medieval-gold font-medieval text-sm">部队调度</h3>
                  <span className="text-xs text-medieval-parchment/60 ml-auto">
                    {selectedHeroData ? `当前英雄: ${selectedHeroData.name}` : '未选中英雄'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 mb-2 text-xs">
                  <div className="bg-stone-800/50 rounded p-1.5 flex items-center justify-between">
                    <span className="text-medieval-parchment/70">英雄部队</span>
                    <span className="text-blue-300 font-bold">{heroArmyCount} 人</span>
                  </div>
                  <div className="bg-stone-800/50 rounded p-1.5 flex items-center justify-between">
                    <span className="text-medieval-parchment/70">城堡驻军</span>
                    <span className="text-yellow-300 font-bold">{garrisonCount} 人</span>
                  </div>
                </div>
                <button
                  onClick={handleOpenTransfer}
                  disabled={!canTransfer || !onOpenTransfer}
                  className="medieval-button w-full py-1.5 flex items-center justify-center gap-2 text-xs disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <ArrowLeftRight className="w-4 h-4" />
                  {canTransfer ? '打开调度界面' : '英雄需靠近城堡'}
                </button>
                {!canTransfer && (
                  <div className="text-[10px] text-medieval-parchment/50 mt-1 text-center">
                    {!selectedHeroData ? '请先在地图选中英雄' : !isHeroNearCastle(selectedHeroData.id) ? '英雄需移动到城堡相邻格子' : '无法调度'}
                  </div>
                )}
              </div>

              {/* 驻守军队列表 */}
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <Users className="w-4 h-4 text-medieval-gold" />
                  <h3 className="text-medieval-gold font-medieval text-sm">驻守军队</h3>
                </div>
                {playerCastle.garrison.slots.length === 0 ? (
                  <div className="text-center text-medieval-parchment/50 py-4 text-xs bg-stone-900/30 rounded-lg border border-medieval-gold/20">
                    没有驻守军队
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    {playerCastle.garrison.slots.map((slot, index) => {
                      const config = UNIT_CONFIGS[slot.unitType]
                      const unitLevel = getUnitUpgradeLevel(slot.unitType)
                      const levelColor = unitLevel >= 3 ? 'text-orange-400' : unitLevel >= 2 ? 'text-purple-400' : 'text-medieval-parchment'
                      return (
                        <div key={index} className="bg-stone-900/50 rounded-lg border border-medieval-gold/30 p-2 flex items-center gap-2">
                          <span className="text-lg">{config?.icon || '⚔️'}</span>
                          <div className="flex-1 min-w-0">
                            <div className={`font-bold text-xs truncate ${levelColor}`}>{config?.name || slot.unitType}</div>
                            <div className="text-[10px] text-medieval-parchment/70">数量: {slot.count}</div>
                          </div>
                          <div className="text-[10px] text-yellow-400 font-bold">{slot.count}</div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ===== 税收 Tab ===== */}
          {selectedTab === 'tax' && (
            <div className="space-y-3">
              {/* 城堡金库 */}
              <div className="bg-stone-900/50 rounded-lg border border-medieval-gold/30 p-2.5">
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-lg">💰</span>
                  <h3 className="text-medieval-gold font-medieval text-sm">城堡金库</h3>
                </div>
                <div className="bg-stone-800/50 rounded p-2 flex items-center justify-between">
                  <span className="text-medieval-parchment/70 text-xs">累积税收</span>
                  <span className="text-yellow-300 font-bold text-lg">{playerCastle.gold} 金币</span>
                </div>
                <div className="text-[10px] text-medieval-parchment/50 mt-1.5">
                  {taxOffice
                    ? '英雄到达城堡周围（相邻格子）时自动收取，也可点击下方按钮手动收取'
                    : '未建造税收所，城堡不会产生税收，也不能收取金库金币'}
                </div>
                <button
                  onClick={() => selectedHeroData && collectCastleGold(selectedHeroData.id)}
                  disabled={!taxOffice || !selectedHeroData || !isHeroNearCastle(selectedHeroData.id) || playerCastle.gold <= 0}
                  className="medieval-button w-full py-1.5 mt-2 flex items-center justify-center gap-2 text-xs disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <span>💰</span>
                  {!taxOffice
                    ? '需先建造税收所'
                    : playerCastle.gold <= 0
                    ? '金库为空'
                    : !selectedHeroData
                    ? '请先选中英雄'
                    : !isHeroNearCastle(selectedHeroData.id)
                    ? '英雄需靠近城堡'
                    : `收取 ${playerCastle.gold} 金币`}
                </button>
              </div>

              {/* 人口信息 */}
              <div className="bg-stone-900/50 rounded-lg border border-medieval-gold/30 p-2.5">
                <div className="flex items-center gap-2 mb-2">
                  <Users className="w-4 h-4 text-medieval-gold" />
                  <h3 className="text-medieval-gold font-medieval text-sm">人口</h3>
                </div>
                <div className="bg-stone-800/50 rounded p-2">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-medieval-parchment/70 text-xs">当前 / 上限</span>
                    <span className="text-emerald-300 font-bold">{playerCastle.population} / {playerCastle.maxPopulation}</span>
                  </div>
                  <div className="h-2 bg-stone-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 transition-all"
                      style={{ width: `${playerCastle.maxPopulation > 0 ? (playerCastle.population / playerCastle.maxPopulation) * 100 : 0}%` }}
                    />
                  </div>
                  <div className="text-[10px] text-medieval-parchment/50 mt-1.5">
                    {(() => {
                      const gr = 0.08 - effectiveTaxRate * 0.32
                      const grText = gr > 0 ? `+${(gr * 100).toFixed(1)}%` : `${(gr * 100).toFixed(1)}%`
                      const grColor = gr > 0.001 ? 'text-emerald-400' : gr < -0.001 ? 'text-red-400' : 'text-yellow-400'
                      return (
                        <>
                          每回合增长率：<span className={`font-bold ${grColor}`}>{grText}</span>
                          <span className="text-medieval-parchment/40">（受税率影响，25% 为转折点）</span>
                        </>
                      )
                    })()}
                    <br />城墙等级越高人口上限越高（floor(maxWallHp/500)×100）
                  </div>
                </div>
              </div>

              {/* 税率调整 */}
              <div className="bg-stone-900/50 rounded-lg border border-medieval-gold/30 p-2.5">
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-lg">🏦</span>
                  <h3 className="text-medieval-gold font-medieval text-sm">税率调整</h3>
                  <span className="text-xs text-medieval-parchment/60 ml-auto">
                    当前: <span className="text-yellow-300 font-bold">{taxOffice ? `${Math.round(playerCastle.taxRate * 100)}%` : '无税收'}</span>
                  </span>
                </div>
                {(() => {
                  // ★ 必须建造税收所才能进行税率调整
                  if (!taxOffice) {
                    return (
                      <div className="text-center py-2">
                        <div className="text-red-400 text-xs font-bold mb-1">⚠️ 需先建造「税收所」才能调整税率</div>
                        <div className="text-[10px] text-medieval-parchment/50">
                          税收所是征税的基础设施，请先在建筑列表中建造税收所
                        </div>
                      </div>
                    )
                  }
                  return (
                    <>
                      <div className="text-[10px] text-medieval-parchment/50 mb-2">
                        税率影响税收与人口：低税人口增长快，高税（&gt;25%）人口流失
                      </div>
                      <div className="grid grid-cols-5 gap-1.5">
                        {[0, 0.1, 0.2, 0.3, 0.5].map(rate => {
                          const gr = 0.08 - rate * 0.32
                          const grText = gr > 0.001 ? `+${(gr * 100).toFixed(1)}%` : gr < -0.001 ? `${(gr * 100).toFixed(1)}%` : '±0%'
                          const grColor = gr > 0.001 ? 'text-emerald-400' : gr < -0.001 ? 'text-red-400' : 'text-yellow-400'
                          const isActive = Math.abs(playerCastle.taxRate - rate) < 0.001
                          return (
                            <button
                              key={rate}
                              onClick={() => setTaxRate(playerCastle.id, rate)}
                              className={`py-1.5 rounded text-xs font-bold transition-colors flex flex-col items-center gap-0.5 ${
                                isActive
                                  ? 'bg-medieval-gold text-stone-900'
                                  : 'bg-stone-800/70 text-medieval-parchment hover:bg-stone-700'
                              }`}
                            >
                              <span>{Math.round(rate * 100)}%</span>
                              <span className={`text-[9px] font-normal ${isActive ? 'text-stone-700' : grColor}`}>
                                人口{grText}
                              </span>
                            </button>
                          )
                        })}
                      </div>
                      {/* 预估每回合税收 + 人口变化 */}
                      {(() => {
                        const curGr = 0.08 - playerCastle.taxRate * 0.32
                        const popChange = Math.floor(playerCastle.maxPopulation * curGr)
                        const popText = popChange > 0 ? `+${popChange}` : `${popChange}`
                        const popColor = popChange > 0 ? 'text-emerald-400' : popChange < 0 ? 'text-red-400' : 'text-yellow-400'
                        const expected = Math.floor(playerCastle.population * playerCastle.taxRate * taxOffice.level)
                        return (
                          <div className="text-[10px] mt-2 text-center space-y-0.5">
                            <div className="text-emerald-400/70">
                              预估税收：+{expected} 金币/回合（税收所 Lv.{taxOffice.level}）
                            </div>
                            <div className="text-medieval-parchment/60">
                              人口变化：<span className={`font-bold ${popColor}`}>{popText}/回合</span>
                            </div>
                          </div>
                        )
                      })()}
                    </>
                  )
                })()}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// ===== 训练场升级行组件 =====
interface UpgradeRowProps {
  sourceName: string
  sourceIcon: string
  targetName: string
  targetIcon: string
  targetLevel: number
  availableCount: number
  costPerUnit: { gold: number; wood: number; ore: number; gems: number; sulfur: number; mercury: number; food: number } | null
  resources: any
  onUpgrade: (count: number) => void
}

function UpgradeRow({ sourceName, sourceIcon, targetName, targetIcon, targetLevel, availableCount, costPerUnit, resources, onUpgrade }: UpgradeRowProps) {
  const [count, setCount] = useState(1)
  const actualCount = Math.min(count, availableCount)
  const levelColor = targetLevel >= 3 ? 'text-orange-400' : 'text-purple-400'

  // 计算总消耗
  const totalCost = costPerUnit
    ? {
        gold: costPerUnit.gold * actualCount,
        wood: 0,
        ore: costPerUnit.ore * actualCount,
        gems: costPerUnit.gems * actualCount,
        sulfur: 0,
        mercury: 0,
        food: 0
      }
    : null

  const canAffordCost = totalCost
    ? resources.gold >= totalCost.gold && resources.ore >= totalCost.ore && resources.gems >= totalCost.gems
    : false

  return (
    <div className="bg-stone-800/50 rounded-lg border border-medieval-gold/20 p-2.5">
      <div className="flex items-center gap-2 mb-2">
        {/* 源兵种 */}
        <div className="flex items-center gap-1.5">
          <span className="text-base">{sourceIcon}</span>
          <span className="text-medieval-parchment text-xs font-bold">{sourceName}</span>
        </div>
        {/* 箭头 */}
        <span className="text-medieval-gold text-sm">→</span>
        {/* 目标兵种 */}
        <div className="flex items-center gap-1.5">
          <span className="text-base">{targetIcon}</span>
          <span className={`text-xs font-bold ${levelColor}`}>{targetName}</span>
        </div>
        <span className="ml-auto text-[10px] text-medieval-parchment/60">可用: {availableCount}</span>
      </div>

      {/* 属性提示 */}
      <div className="text-[9px] text-medieval-parchment/50 mb-2">
        升级后兵种将作为独立单位，不与原兵种混编
      </div>

      {/* 数量选择 + 升级按钮 */}
      <div className="flex items-center gap-2">
        <span className="text-[10px] text-medieval-parchment/70 flex-shrink-0">数量</span>
        <input
          type="range"
          min={1}
          max={availableCount}
          value={actualCount}
          onChange={e => setCount(parseInt(e.target.value))}
          className="flex-1"
        />
        <span className="text-xs text-medieval-gold font-bold w-8 text-center">{actualCount}</span>
        {totalCost && (
          <div className="text-[9px] text-medieval-parchment/60 flex-shrink-0">
            <span className={resources.gold >= totalCost.gold ? 'text-green-400' : 'text-red-400'}>💰{totalCost.gold}</span>
            {totalCost.ore > 0 && <span className={resources.ore >= totalCost.ore ? 'text-green-400' : 'text-red-400'}> ⛏️{totalCost.ore}</span>}
            {totalCost.gems > 0 && <span className={resources.gems >= totalCost.gems ? 'text-green-400' : 'text-red-400'}> 💎{totalCost.gems}</span>}
          </div>
        )}
        <button
          onClick={() => onUpgrade(actualCount)}
          disabled={!canAffordCost || actualCount <= 0}
          className="medieval-button px-3 py-1 text-xs flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <ArrowUp className="w-3 h-3" />
          升级
        </button>
      </div>
    </div>
  )
}
