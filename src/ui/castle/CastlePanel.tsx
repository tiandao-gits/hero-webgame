import { useState } from 'react'
import { useGameStore } from '../../stores/gameStore'
import { ui } from '../../stores/uiStore'
import { BUILDING_CONFIGS } from '../../game/config/buildings'
import { UNIT_CONFIGS } from '../../game/config/units'
import { X, Hammer, UserPlus, Shield, Sword, ArrowLeftRight, Users, ArrowUp } from 'lucide-react'
import { BuildingType, Hero } from '../../types/game'
import { CostDisplay, canAfford } from '../feedback/CostDisplay'

interface CastlePanelProps {
  onClose: () => void
  onOpenTransfer?: (heroId: string, castleId: string) => void
}

export function CastlePanel({ onClose, onOpenTransfer }: CastlePanelProps) {
  const { castles, resources, spendResources, updateCastle, addHero, heroes, addItemToInventory, selectedHero, isHeroNearCastle } = useGameStore()
  const [selectedTab, setSelectedTab] = useState<'buildings' | 'recruit' | 'craft' | 'garrison'>('buildings')

  const playerCastle = castles.find(c => c.owner === 'player')
  if (!playerCastle) return null

  const hasBuilding = (type: BuildingType) => playerCastle.buildings.some(b => b.type === type)
  const getBuildingLevel = (type: BuildingType) => playerCastle.buildings.find(b => b.type === type)?.level || 0

  const handleBuild = (buildingType: BuildingType) => {
    const config = BUILDING_CONFIGS[buildingType]
    const existingBuilding = playerCastle.buildings.find(b => b.type === buildingType)
    const level = existingBuilding ? existingBuilding.level + 1 : 1
    if (level > config.maxLevel) return

    const cost = config.cost(level)
    if (!canAfford(cost, resources)) {
      ui.toast.error('资源不足，无法建造/升级')
      return
    }
    if (spendResources(cost)) {
      if (existingBuilding) {
        updateCastle(playerCastle.id, {
          buildings: playerCastle.buildings.map(b =>
            b.type === buildingType ? { ...b, level: b.level + 1 } : b
          )
        })
        ui.toast.success(`${config.name} 升级到 Lv.${level}`)
      } else {
        updateCastle(playerCastle.id, {
          buildings: [...playerCastle.buildings, { id: `building_${Date.now()}`, type: buildingType, level: 1 }]
        })
        ui.toast.success(`已建造 ${config.name}`)
      }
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
      skills: [{ id: 'logistics', level: 1 }],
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

  const handleRecruitUnit = (unitType: string) => {
    if (!hasBuilding('barracks')) return
    const barracksLevel = getBuildingLevel('barracks')
    const unitConfig = UNIT_CONFIGS[unitType]
    if (!unitConfig) return

    const recruitCount = barracksLevel * 5
    // 招募消耗：金币 + 食物（每个士兵消耗2食物）
    const cost = { gold: unitConfig.cost.gold * barracksLevel * 5, wood: 0, ore: 0, gems: 0, sulfur: 0, mercury: 0, food: recruitCount * 2 }
    if (!canAfford(cost, resources)) {
      ui.toast.error('资源不足（金币或食物），无法招募士兵')
      return
    }
    if (!spendResources(cost)) return

    const count = barracksLevel * 5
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

  const handleCraftWeapon = () => {
    if (!hasBuilding('smithy')) return
    const smithyLevel = getBuildingLevel('smithy')
    const cost = { gold: 1000 * smithyLevel, wood: 5, ore: 10 * smithyLevel, gems: 0, sulfur: 0, mercury: 0, food: 0 }
    if (!canAfford(cost, resources)) {
      ui.toast.error('资源不足，无法制造武器')
      return
    }
    if (!spendResources(cost)) return

    const targetHero = heroes.find(h => h.id === selectedHero) || heroes[0]
    if (!targetHero) {
      ui.toast.error('没有可用英雄来接收装备')
      return
    }
    const weaponNames = ['铁剑', '钢剑', '秘银剑', '圣剑']
    const weaponName = weaponNames[Math.min(smithyLevel - 1, weaponNames.length - 1)]
    const newItem = {
      id: `weapon_${Date.now()}`,
      name: weaponName,
      type: 'weapon' as const,
      attack: smithyLevel * 3,
      levelRequired: smithyLevel,
      strengthRequired: smithyLevel * 2
    }
    addItemToInventory(targetHero.id, newItem)
    ui.toast.success(`${weaponName} 已制造，存入 ${targetHero.name} 的背包`)
  }

  const handleCraftArmor = () => {
    if (!hasBuilding('smithy')) return
    const smithyLevel = getBuildingLevel('smithy')
    const cost = { gold: 1200 * smithyLevel, wood: 3, ore: 12 * smithyLevel, gems: 0, sulfur: 0, mercury: 0, food: 0 }
    if (!canAfford(cost, resources)) {
      ui.toast.error('资源不足，无法制造护甲')
      return
    }
    if (!spendResources(cost)) return

    const targetHero = heroes.find(h => h.id === selectedHero) || heroes[0]
    if (!targetHero) {
      ui.toast.error('没有可用英雄来接收装备')
      return
    }
    const armorNames = ['皮甲', '锁子甲', '板甲', '圣铠']
    const armorName = armorNames[Math.min(smithyLevel - 1, armorNames.length - 1)]
    const newItem = {
      id: `armor_${Date.now()}`,
      name: armorName,
      type: 'armor' as const,
      defense: smithyLevel * 3,
      levelRequired: smithyLevel,
      strengthRequired: smithyLevel * 2
    }
    addItemToInventory(targetHero.id, newItem)
    ui.toast.success(`${armorName} 已制造，存入 ${targetHero.name} 的背包`)
  }

  // 调度部队：判断当前选中英雄是否在本城堡附近
  const selectedHeroData = heroes.find(h => h.id === selectedHero)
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
  // 修复：每次恢复 30 HP，消耗 300 金币 + 5 矿石
  const REPAIR_HP = 30
  const repairCost = { gold: 300, wood: 0, ore: 5, gems: 0, sulfur: 0, mercury: 0, food: 0 }
  const wallDamaged = playerCastle.wallHp < playerCastle.maxWallHp
  const canRepair = wallDamaged && canAfford(repairCost, resources)

  // 升级：maxWallHp +50，同时回满 wallHp
  const wallUpgradeCost = { gold: 1500, wood: 10, ore: 30, gems: 0, sulfur: 0, mercury: 0, food: 0 }
  const WALL_MAX_LIMIT = 500
  const canUpgradeWall = playerCastle.maxWallHp < WALL_MAX_LIMIT && canAfford(wallUpgradeCost, resources)

  // 城墙防御值 = floor(maxWallHp / 50)，代表城墙等级带来的防御加成（攻城时减少敌方伤害）
  // 当前耐久度（wallHp）影响实际能承受的伤害量；防御值代表墙厚
  const wallDefense = Math.max(1, Math.floor(playerCastle.maxWallHp / 50))
  // 当前防御效率 = wallHp / maxWallHp（满血 100%，破损时按比例衰减）
  const wallDefenseEfficiency = playerCastle.maxWallHp > 0
    ? Math.round((playerCastle.wallHp / playerCastle.maxWallHp) * 100)
    : 0

  const handleRepairWall = () => {
    if (!canRepair) {
      if (!wallDamaged) {
        ui.toast.info('城墙已满，无需修复')
      } else {
        ui.toast.error('资源不足，无法修复城墙')
      }
      return
    }
    if (!spendResources(repairCost)) {
      ui.toast.error('资源不足')
      return
    }
    const newHp = Math.min(playerCastle.maxWallHp, playerCastle.wallHp + REPAIR_HP)
    updateCastle(playerCastle.id, { wallHp: newHp })
    ui.toast.success(`城墙修复 +${newHp - playerCastle.wallHp} HP`)
  }

  const handleUpgradeWall = () => {
    if (playerCastle.maxWallHp >= WALL_MAX_LIMIT) {
      ui.toast.info('城墙已达最高等级')
      return
    }
    if (!canAfford(wallUpgradeCost, resources)) {
      ui.toast.error('资源不足，无法升级城墙')
      return
    }
    if (!spendResources(wallUpgradeCost)) {
      ui.toast.error('资源不足')
      return
    }
    const newMax = playerCastle.maxWallHp + 50
    updateCastle(playerCastle.id, { maxWallHp: newMax, wallHp: newMax })
    ui.toast.success(`城墙升级！最大 HP ${newMax}`)
  }

  return (
    <div className="absolute inset-0 bg-black/70 flex items-center justify-center z-50">
      <div className="bg-gradient-to-b from-stone-800 to-medieval-dark medieval-border rounded-lg w-[640px] h-[560px] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between p-3 border-b-2 border-medieval-gold">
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
        <div className="flex border-b border-medieval-gold/30">
          {(['buildings', 'recruit', 'craft', 'garrison'] as const).map(tab => (
            <button
              key={tab}
              onClick={() => setSelectedTab(tab)}
              className={`px-4 py-1.5 font-medieval text-sm transition-colors ${
                selectedTab === tab
                  ? 'text-medieval-gold border-b-2 border-medieval-gold'
                  : 'text-medieval-parchment/70 hover:text-medieval-parchment'
              }`}
            >
              {tab === 'buildings' && '建筑'}
              {tab === 'recruit' && '招募'}
              {tab === 'craft' && '制造'}
              {tab === 'garrison' && '驻军'}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-3">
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
                      修复 +{REPAIR_HP} HP
                    </div>
                    <div className="mb-1.5">
                      <CostDisplay cost={repairCost} resources={resources} />
                    </div>
                    <button
                      onClick={handleRepairWall}
                      disabled={!canRepair}
                      className="medieval-button w-full text-[11px] py-1 flex items-center justify-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Hammer className="w-3 h-3" />
                      {wallDamaged ? '修复城墙' : '已满血'}
                    </button>
                  </div>
                  {/* 升级 */}
                  <div className="bg-stone-800/50 rounded p-2 border border-medieval-gold/20">
                    <div className="text-[10px] text-medieval-parchment/70 mb-1">
                      升级 +50 最大 HP（回满）
                    </div>
                    <div className="mb-1.5">
                      <CostDisplay cost={wallUpgradeCost} resources={resources} />
                    </div>
                    <button
                      onClick={handleUpgradeWall}
                      disabled={!canUpgradeWall}
                      className="medieval-button w-full text-[11px] py-1 flex items-center justify-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <ArrowUp className="w-3 h-3" />
                      {playerCastle.maxWallHp >= WALL_MAX_LIMIT ? '已满级' : '升级城墙'}
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
              {Object.values(BUILDING_CONFIGS).map(config => {
                const existingBuilding = playerCastle.buildings.find(b => b.type === config.id)
                const currentLevel = existingBuilding?.level || 0
                const nextLevel = currentLevel + 1
                const canBuild = nextLevel <= config.maxLevel
                const cost = canBuild ? config.cost(nextLevel) : null
                const affordable = cost ? canAfford(cost, resources) : false

                return (
                  <div key={config.id} className="bg-stone-900/50 rounded-lg border border-medieval-gold/30 p-2.5">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-lg">{config.icon}</span>
                      <div className="flex-1">
                        <div className="text-medieval-parchment font-bold text-sm">{config.name}</div>
                        <div className="text-xs text-medieval-parchment/70">等级 {currentLevel}/{config.maxLevel}</div>
                      </div>
                    </div>
                    <p className="text-xs text-medieval-parchment/60 mb-2">{config.description}</p>
                    {canBuild && cost && (
                      <button
                        onClick={() => handleBuild(config.id as BuildingType)}
                        disabled={!affordable}
                        className="medieval-button w-full text-xs py-1.5 flex items-center justify-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        <Hammer className="w-3.5 h-3.5" />
                        {currentLevel === 0 ? '建造' : '升级'}
                      </button>
                    )}
                    {!canBuild && (
                      <div className="text-center text-xs text-medieval-parchment/40 py-1.5">
                        已满级
                      </div>
                    )}
                    {cost && (
                      <div className="mt-1.5">
                        <CostDisplay cost={cost} resources={resources} />
                      </div>
                    )}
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
                      ? `校场 Lv.${getBuildingLevel('barracks')} · 每次 ${getBuildingLevel('barracks') * 5} 个`
                      : '需建造校场'}
                  </span>
                </div>
                {hasBuilding('barracks') ? (
                  <div className="grid grid-cols-2 gap-2">
                    {Object.entries(UNIT_CONFIGS)
                      .filter(([unitType]) => {
                        const config = UNIT_CONFIGS[unitType]
                        if (config.category !== 'faction') return false
                        return config.basic || config.faction === playerCastle.factionId
                      })
                      .map(([unitType, config]) => {
                        const requiredLevel = config.barracksLevel || 1
                        const barracksLevel = getBuildingLevel('barracks')
                        const unlocked = barracksLevel >= requiredLevel
                        const cost = { gold: config.cost.gold * barracksLevel * 5 }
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
                            <button
                              onClick={() => handleRecruitUnit(unitType)}
                              disabled={!unlocked || !affordable}
                              className="medieval-button w-full text-[11px] py-1 disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              {unlocked ? '招募' : `需校场 Lv.${requiredLevel}`}
                            </button>
                          </div>
                        )
                      })}
                  </div>
                ) : (
                  <div className="text-xs text-medieval-parchment/50 py-2 text-center">先建造校场🏛️才能招募士兵</div>
                )}
              </div>

              {!hasBuilding('tavern') && !hasBuilding('barracks') && (
                <div className="text-center text-medieval-parchment/70 py-2 text-xs">
                  请先在「建筑」tab 中建造酒馆或校场
                </div>
              )}
            </div>
          )}

          {selectedTab === 'craft' && (
            <div className="space-y-3">
              <div className="bg-stone-900/50 rounded-lg border border-medieval-gold/30 p-2.5">
                <div className="flex items-center gap-2 mb-2">
                  <Sword className="w-4 h-4 text-medieval-gold" />
                  <h3 className="text-medieval-gold font-medieval text-sm">制造装备</h3>
                  <span className="text-xs text-medieval-parchment/60 ml-auto">
                    {hasBuilding('smithy') ? `铁匠铺 Lv.${getBuildingLevel('smithy')}` : '需建造铁匠铺'}
                  </span>
                </div>
                {hasBuilding('smithy') ? (
                  <div className="grid grid-cols-2 gap-2">
                    {(() => {
                      const sl = getBuildingLevel('smithy')
                      const wCost = { gold: 1000 * sl, wood: 5, ore: 10 * sl }
                      const aCost = { gold: 1200 * sl, wood: 3, ore: 12 * sl }
                      return (
                        <>
                          <div className="bg-stone-800/50 rounded p-2 border border-medieval-gold/20">
                            <div className="mb-1">
                              <CostDisplay cost={wCost} resources={resources} />
                            </div>
                            <button
                              onClick={handleCraftWeapon}
                              disabled={!canAfford(wCost, resources)}
                              className="medieval-button w-full text-[11px] py-1 flex items-center justify-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              <Sword className="w-3 h-3" />
                              制造武器
                            </button>
                          </div>
                          <div className="bg-stone-800/50 rounded p-2 border border-medieval-gold/20">
                            <div className="mb-1">
                              <CostDisplay cost={aCost} resources={resources} />
                            </div>
                            <button
                              onClick={handleCraftArmor}
                              disabled={!canAfford(aCost, resources)}
                              className="medieval-button w-full text-[11px] py-1 flex items-center justify-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              <Shield className="w-3 h-3" />
                              制造护甲
                            </button>
                          </div>
                        </>
                      )
                    })()}
                  </div>
                ) : (
                  <div className="text-xs text-medieval-parchment/50 py-2 text-center">先建造铁匠铺🔨才能制造装备</div>
                )}
              </div>

              <div className="bg-stone-900/30 rounded-lg border border-medieval-gold/20 p-2.5 text-xs text-medieval-parchment/60 leading-relaxed">
                <div className="font-bold text-medieval-gold/80 mb-1">说明</div>
                制造的装备会自动存入当前选中英雄的背包（若无选中则给第一位英雄）。
                在英雄详情面板的「背包」tab 可装备/卸下。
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
                      return (
                        <div key={index} className="bg-stone-900/50 rounded-lg border border-medieval-gold/30 p-2 flex items-center gap-2">
                          <span className="text-lg">{config?.icon || '⚔️'}</span>
                          <div className="flex-1 min-w-0">
                            <div className="text-medieval-parchment font-bold text-xs truncate">{config?.name || slot.unitType}</div>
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
        </div>
      </div>
    </div>
  )
}
