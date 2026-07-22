import { Hero, Item, Potion } from '../../types/game'
import { X, Sword, Shield, Sparkles, BookOpen, Backpack, ArrowUp, Users, FlaskRound, Heart, Zap } from 'lucide-react'
import { useState, useEffect } from 'react'
import { SKILL_CONFIGS } from '../../game/config/skills'
import { UNIT_CONFIGS, getUnitUpgradeLevel } from '../../game/config/units'
import { RARITY_COLORS, RARITY_LABELS, calculateEquipmentBonuses } from '../../game/config/items'
import { useGameStore, EXP_FOR_LEVEL } from '../../stores/gameStore'
import { getHeroArmyCapacity, getHeroArmyCount } from '../../game/utils/gameRules'
import { ui } from '../../stores/uiStore'

interface HeroDetailPanelProps {
  hero: Hero
  onClose: () => void
}

const ITEM_TYPE_LABEL: Record<string, string> = {
  weapon: '武器',
  armor: '护甲',
  accessory: '饰品'
}

const ITEM_ICON: Record<string, string> = {
  weapon: '⚔️',
  armor: '🛡️',
  accessory: '💍'
}

type PotionStack = { key: string; sample: Potion; items: Potion[] }
type ItemStack = { key: string; sample: Item; items: Item[] }

function groupPotions(potions: Potion[]): PotionStack[] {
  const stacks = new Map<string, PotionStack>()
  potions.forEach(potion => {
    const key = [potion.type, potion.name, potion.value, potion.duration || 0].join('|')
    const stack = stacks.get(key)
    if (stack) stack.items.push(potion)
    else stacks.set(key, { key, sample: potion, items: [potion] })
  })
  return [...stacks.values()]
}

function groupItems(items: Item[]): ItemStack[] {
  const stacks = new Map<string, ItemStack>()
  items.forEach(item => {
    const key = [
      item.name, item.type, item.rarity, item.levelRequired,
      item.attack || 0, item.defense || 0, item.hp || 0,
      item.speed || 0, item.mana || 0, item.critRate || 0,
      item.critDamage || 0, item.lifeSteal || 0, item.special || ''
    ].join('|')
    const stack = stacks.get(key)
    if (stack) stack.items.push(item)
    else stacks.set(key, { key, sample: item, items: [item] })
  })
  return [...stacks.values()]
}

export function HeroDetailPanel({ hero, onClose }: HeroDetailPanelProps) {
  const [selectedTab, setSelectedTab] = useState<'stats' | 'skills' | 'inventory'>('stats')
  const [transferTargetId, setTransferTargetId] = useState('')
  // 细粒度 selector（这些 action 引用稳定，不会触发重渲染）
  const usePotion = useGameStore(s => s.usePotion)
  const levelUpHero = useGameStore(s => s.levelUpHero)
  const learnSkill = useGameStore(s => s.learnSkill)
  const equipItem = useGameStore(s => s.equipItem)
  const unequipItem = useGameStore(s => s.unequipItem)
  const allHeroes = useGameStore(s => s.heroes)
  const transferPotion = useGameStore(s => s.transferPotion)

  // 计算英雄带领部队的整体战力值
  const armyPower = hero.army.slots.reduce((sum, slot) => {
    const config = UNIT_CONFIGS[slot.unitType]
    if (!config) return sum
    const unitPower = config.hp + config.attack * 2 + config.defense * 2 + config.speed
    return sum + unitPower * slot.count
  }, 0)
  const armyCount = getHeroArmyCount(hero)
  const armyCapacity = getHeroArmyCapacity(hero)

  const inventory = hero.inventory || []
  // 低危 #3：旧存档英雄可能缺 potions 字段，groupPotions 直接遍历 undefined 会崩溃。
  const potions = hero.potions || []
  const potionStacks = groupPotions(potions)
  const inventoryStacks = groupItems(inventory)
  const atkBuff = hero.buffs.filter(b => b.type === 'attack').reduce((s, b) => s + b.value, 0)
  const defBuff = hero.buffs.filter(b => b.type === 'defense').reduce((s, b) => s + b.value, 0)
  const actBuff = hero.buffs.filter(b => b.type === 'action').reduce((s, b) => s + b.value, 0)
  // ★ 装备加成（武器/防具/饰品提供的属性），用于属性卡片「基础 + N」展示
  const equipBonus = calculateEquipmentBonuses(hero.equipment)

  const handleEquip = (item: Item) => {
    if (hero.level < item.levelRequired) {
      ui.toast.error(`英雄等级不足，需 Lv.${item.levelRequired} 才能装备 ${item.name}`)
      return
    }
    equipItem(hero.id, item.id)
    ui.toast.success(`已装备 ${item.name}`)
  }

  const handleUnequip = (slot: 'weapon' | 'armor' | 'accessory') => {
    unequipItem(hero.id, slot)
    ui.toast.success(`已卸下装备`)
  }

  const handleUsePotion = (potionId: string) => {
    usePotion(hero.id, potionId)
  }
  const nearbyHeroes = allHeroes.filter(other => other.id !== hero.id && other.factionId === 'player' && Math.abs(other.position.x - hero.position.x) + Math.abs(other.position.y - hero.position.y) <= 1)

  // 中危 #10：药水转让目标过期清空。
  // 选中目标后任一方移动/死亡 → transferTargetId 仍指向已离开/已阵亡的英雄，
  // 玩家若再点击转让按钮，会调用 transferPotion 把药水转到不相邻/不存在的英雄身上。
  // 这里在 nearbyHeroes 变化时校验目标是否仍在相邻列表里。
  useEffect(() => {
    if (transferTargetId && !nearbyHeroes.some(h => h.id === transferTargetId)) {
      setTransferTargetId('')
    }
  }, [transferTargetId, nearbyHeroes])

  // 属性卡片配置（统一渲染）
  // ★ value=基础属性，equip=装备加成，buff=临时buff；展示为「基础 + 装备 (+buff)」
  const statCards = [
    { label: '攻击', icon: Sword, color: 'text-red-400', value: hero.attributes.attack, equip: equipBonus.attack || 0, buff: atkBuff },
    { label: '防御', icon: Shield, color: 'text-blue-400', value: hero.attributes.defense, equip: equipBonus.defense || 0, buff: defBuff },
    { label: '法力', icon: Sparkles, color: 'text-purple-400', value: hero.attributes.mana, equip: 0, buff: 0 },
    { label: '知识', icon: BookOpen, color: 'text-green-400', value: hero.attributes.knowledge, equip: 0, buff: 0 }
  ]

  return (
    <div className="absolute inset-0 bg-black/70 flex items-center justify-center z-50">
      <div className="bg-gradient-to-b from-stone-800 to-medieval-dark medieval-border rounded-lg w-[600px] h-[540px] flex flex-col">
        {/* Header - 紧凑 */}
        <div className="flex items-center justify-between px-3 py-2 border-b-2 border-medieval-gold">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-full bg-gradient-to-br from-medieval-gold to-amber-700 flex items-center justify-center hero-glow flex-shrink-0">
              <span className="text-base">👤</span>
            </div>
            <div>
              <h2 className="text-sm font-medieval text-medieval-gold leading-tight">{hero.name}</h2>
              <div className="text-[10px] text-medieval-parchment/70">
                等级 {hero.level} · 经验 {hero.exp}/{EXP_FOR_LEVEL(hero.level)}
              </div>
            </div>
          </div>
          <button onClick={onClose} className="text-medieval-parchment hover:text-medieval-gold">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs - 紧凑 */}
        <div className="flex border-b border-medieval-gold/30">
          {([
            { id: 'stats', label: '属性', icon: Sword },
            { id: 'skills', label: '技能', icon: BookOpen },
            { id: 'inventory', label: '背包', icon: Backpack }
          ] as const).map(tab => (
            <button
              key={tab.id}
              onClick={() => setSelectedTab(tab.id)}
              className={`px-3 py-1.5 font-medieval text-xs transition-colors flex items-center gap-1.5 ${
                selectedTab === tab.id
                  ? 'text-medieval-gold border-b-2 border-medieval-gold'
                  : 'text-medieval-parchment/70 hover:text-medieval-parchment'
              }`}
            >
              <tab.icon className="w-3.5 h-3.5" />
              {tab.label}
              {tab.id === 'inventory' && (inventoryStacks.length + potionStacks.length) > 0 && (
                <span className="ml-0.5 text-[10px] bg-medieval-gold/30 text-medieval-gold rounded-full px-1.5">
                  {inventoryStacks.length + potionStacks.length}
                </span>
              )}
              {/* ★ 技能 tab 右侧显示可分配技能点数（绿色，区别于背包 tab 的金色） */}
              {tab.id === 'skills' && (hero.skillPoints || 0) > 0 && (
                <span className="ml-0.5 text-[10px] bg-emerald-500/30 text-emerald-300 rounded-full px-1.5 font-bold animate-pulse">
                  {(hero.skillPoints || 0)}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Content - 紧凑对齐 */}
        <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
          {selectedTab === 'stats' && (
            <>
              {/* 部队信息与整体战力 */}
              <div className="bg-stone-900/50 rounded-lg border border-medieval-gold/30 p-2">
                <div className="flex items-center justify-between mb-1.5">
                  <div className="flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-medieval-gold" />
                    <h3 className="text-medieval-gold font-bold text-xs">带领部队</h3>
                  </div>
                  <div className="flex items-center gap-2 text-[10px] text-medieval-parchment/70">
                    <span>部队数量 <b className="text-blue-200 text-xs">{armyCount}/{armyCapacity}</b></span>
                    <span className="text-medieval-gold/35">|</span>
                    <span>总战力 <b className="text-yellow-400 text-xs">{armyPower}</b></span>
                  </div>
                </div>
                {hero.army.slots.length === 0 ? (
                  <div className="text-center text-medieval-parchment/60 py-1.5 text-[11px]">尚无部队</div>
                ) : (
                  <div className="grid grid-cols-2 gap-1">
                    {hero.army.slots.map((slot, index) => {
                      const config = UNIT_CONFIGS[slot.unitType]
                      const upgradeLevel = getUnitUpgradeLevel(slot.unitType)
                      const levelColor = upgradeLevel >= 3 ? 'text-orange-400' : upgradeLevel >= 2 ? 'text-purple-400' : 'text-medieval-parchment'
                      const unitPower = config
                        ? (config.hp + config.attack * 2 + config.defense * 2 + config.speed) * slot.count
                        : 0
                      return (
                        <div key={index} className="flex items-center gap-1.5 bg-stone-800/50 rounded px-1.5 py-1">
                          <span className="text-sm flex-shrink-0">{config?.icon || '⚔️'}</span>
                          <div className="flex-1 min-w-0">
                            <div className={`font-bold text-[11px] truncate ${levelColor}`}>
                              {config?.name || slot.unitType}
                            </div>
                            <div className="flex items-center gap-1.5 text-[9px] leading-tight text-medieval-parchment/65 whitespace-nowrap">
                              <span>HP <b className="text-emerald-300">{config?.hp ?? 0}</b></span>
                              <span>攻击 <b className="text-red-300">{config?.attack ?? 0}</b></span>
                              <span>防御 <b className="text-blue-300">{config?.defense ?? 0}</b></span>
                            </div>
                          </div>
                          <div className="text-[10px] text-medieval-parchment/60">×{slot.count}</div>
                          <div className="text-[10px] text-yellow-400 font-bold w-8 text-right">{unitPower}</div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>

              {/* 经验进度 + 升级（始终展示下一级所需经验） */}
              {(() => {
                const expNeeded = EXP_FOR_LEVEL(hero.level)
                const canLevelUp = hero.exp >= expNeeded
                const progress = Math.min(100, (hero.exp / expNeeded) * 100)
                const remaining = Math.max(0, expNeeded - hero.exp)
                return (
                  <div className={`rounded-lg border p-2 ${
                    canLevelUp
                      ? 'bg-gradient-to-r from-yellow-900/50 to-amber-900/50 border-2 border-yellow-500'
                      : 'bg-stone-900/50 border border-medieval-gold/30'
                  }`}>
                    <div className="flex items-center justify-between mb-1.5">
                      <div className="flex items-center gap-1.5">
                        <ArrowUp className={`w-4 h-4 ${canLevelUp ? 'text-yellow-400' : 'text-medieval-gold/60'}`} />
                        <h3 className={`text-xs font-bold ${canLevelUp ? 'text-yellow-400' : 'text-medieval-gold'}`}>
                          {canLevelUp ? '可以升级!' : '经验进度'}
                        </h3>
                      </div>
                      <span className={`text-[10px] ${canLevelUp ? 'text-yellow-300' : 'text-medieval-parchment/70'}`}>
                        {canLevelUp ? `经验已满: ${hero.exp}/${expNeeded}` : `升至下一级还需: ${remaining}`}
                      </span>
                    </div>

                    {/* 经验进度条 */}
                    <div className="bg-stone-800 rounded-full h-2 overflow-hidden mb-1.5">
                      <div
                        className={`h-full transition-all ${canLevelUp ? 'bg-gradient-to-r from-yellow-400 to-amber-500' : 'bg-gradient-to-r from-blue-500 to-purple-500'}`}
                        style={{ width: `${progress}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-medieval-parchment/60 mb-1.5">
                      <span>当前: {hero.exp}</span>
                      <span>下一级 Lv.{hero.level + 1}: {expNeeded}</span>
                    </div>

                    {/* 升级按钮（仅可升级时显示） */}
                    {canLevelUp && (
                      <div className="grid grid-cols-4 gap-1">
                        <button onClick={() => levelUpHero(hero.id, 'attack')} className="medieval-button py-1 text-[10px]">+1 攻击</button>
                        <button onClick={() => levelUpHero(hero.id, 'defense')} className="medieval-button py-1 text-[10px]">+1 防御</button>
                        <button onClick={() => levelUpHero(hero.id, 'mana')} className="medieval-button py-1 text-[10px]">+1 法力</button>
                        <button onClick={() => levelUpHero(hero.id, 'knowledge')} className="medieval-button py-1 text-[10px]">+1 知识</button>
                      </div>
                    )}
                  </div>
                )
              })()}

              {/* 四项属性卡片 - 统一格式 */}
              <div className="grid grid-cols-4 gap-1.5">
                {statCards.map(stat => (
                  <div key={stat.label} className="bg-stone-900/50 rounded-lg border border-medieval-gold/30 p-1.5 text-center">
                    <div className="flex items-center justify-center gap-1 mb-0.5">
                      <stat.icon className={`w-3 h-3 ${stat.color}`} />
                      <span className="text-[10px] text-medieval-parchment/80">{stat.label}</span>
                    </div>
                    {/* ★ 属性展示：基础点 + 装备加成 + 临时buff */}
                    <div className={`text-base font-bold ${stat.color}`}>
                      {stat.value}
                      {stat.equip > 0 && (
                        <span className="text-[11px] text-yellow-300 ml-0.5 font-bold">+{stat.equip}</span>
                      )}
                      {stat.buff > 0 && (
                        <span className="text-[10px] text-green-400 ml-0.5">+{stat.buff}</span>
                      )}
                    </div>
                    {/* 装备加成说明小字 */}
                    {stat.equip > 0 && (
                      <div className="text-[8px] text-yellow-300/60 mt-0.5">含装备 +{stat.equip}</div>
                    )}
                  </div>
                ))}
              </div>

              {/* HP / 行动力 / 装备 三栏对齐 */}
              <div className="grid grid-cols-3 gap-1.5">
                {/* HP */}
                <div className="bg-stone-900/50 rounded-lg border border-medieval-gold/30 p-1.5">
                  <div className="flex items-center gap-1 mb-1">
                    <Heart className="w-3 h-3 text-red-400" />
                    <span className="text-[10px] text-medieval-parchment/80">生命</span>
                  </div>
                  <div className="bg-stone-800 rounded-full h-2 overflow-hidden mb-0.5">
                    <div
                      className="bg-gradient-to-r from-red-600 to-red-500 h-full transition-all"
                      style={{ width: `${(hero.hp / hero.maxHp) * 100}%` }}
                    />
                  </div>
                  <div className="text-[10px] text-red-400 font-bold text-right">
                    {hero.hp}/{hero.maxHp}
                  </div>
                </div>
                {/* 行动力 */}
                <div className="bg-stone-900/50 rounded-lg border border-medieval-gold/30 p-1.5">
                  <div className="flex items-center gap-1 mb-1">
                    <Zap className="w-3 h-3 text-yellow-400" />
                    <span className="text-[10px] text-medieval-parchment/80">行动力</span>
                  </div>
                  <div className="text-base text-yellow-400 font-bold text-center leading-none mt-1">
                    {hero.actionPoints + actBuff}
                    <span className="text-[10px] text-medieval-parchment/60">/{hero.maxActionPoints}</span>
                  </div>
                  {actBuff > 0 && <div className="text-[9px] text-green-400 text-center mt-0.5">+{actBuff} buff</div>}
                </div>
                {/* 法力值 */}
                <div className="bg-stone-900/50 rounded-lg border border-medieval-gold/30 p-1.5">
                  <div className="flex items-center gap-1 mb-1">
                    <Sparkles className="w-3 h-3 text-purple-400" />
                    <span className="text-[10px] text-medieval-parchment/80">法力值</span>
                  </div>
                  <div className="text-base text-purple-400 font-bold text-center leading-none mt-1">
                    {hero.mana}
                    <span className="text-[10px] text-medieval-parchment/60">/{hero.maxMana}</span>
                  </div>
                </div>
              </div>

              {/* 装备 - 紧凑列表 */}
              <div className="bg-stone-900/50 rounded-lg border border-medieval-gold/30 p-2">
                <h3 className="text-medieval-gold font-bold mb-1.5 text-xs">装备</h3>
                <div className="space-y-1">
                  {(['weapon', 'armor', 'accessory'] as const).map(slot => {
                    const item = hero.equipment[slot]
                    const rarityColor = item?.rarity ? RARITY_COLORS[item.rarity] : ''
                    const rarityLabel = item?.rarity ? RARITY_LABELS[item.rarity] : ''
                    return (
                      <div key={slot} className="flex items-center justify-between text-[11px] bg-stone-800/40 rounded px-1.5 py-1">
                        <span className="text-medieval-parchment/70 w-10 flex-shrink-0">
                          {ITEM_TYPE_LABEL[slot]}:
                        </span>
                        <div className="flex-1 mx-1.5 min-w-0">
                          {item ? (
                            <span className={`truncate block ${rarityColor}`}>
                              {ITEM_ICON[slot]} {item.name}
                              {rarityLabel && <span className="text-medieval-parchment/40 ml-0.5">[{rarityLabel}]</span>}
                              {item.attack ? <span className="text-red-300 ml-1">+{item.attack}攻</span> : ''}
                              {item.defense ? <span className="text-blue-300 ml-1">+{item.defense}防</span> : ''}
                              {item.hp ? <span className="text-green-300 ml-1">+{item.hp}血</span> : ''}
                              {item.critRate ? <span className="text-orange-300 ml-1">+{item.critRate}%暴</span> : ''}
                              {item.lifeSteal ? <span className="text-rose-300 ml-1">+{item.lifeSteal}%吸血</span> : ''}
                              {item.speed ? <span className="text-yellow-300 ml-1">+{item.speed}速</span> : ''}
                            </span>
                          ) : (
                            <span className="text-medieval-parchment/40">无</span>
                          )}
                        </div>
                        {item && (
                          <button
                            onClick={() => handleUnequip(slot)}
                            className="text-[10px] text-yellow-400 hover:text-yellow-300 underline flex-shrink-0"
                          >
                            卸下
                          </button>
                        )}
                      </div>
                    )
                  })}
                </div>
                {/* 装备总加成 */}
                {(() => {
                  const bonus = calculateEquipmentBonuses(hero.equipment)
                  const hasBonus = bonus.attack || bonus.defense || bonus.hp || bonus.speed || bonus.critRate || bonus.lifeSteal
                  if (!hasBonus) return null
                  return (
                    <div className="mt-1.5 pt-1.5 border-t border-medieval-gold/20 text-[9px] text-medieval-parchment/60">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="text-medieval-gold/70">英雄加成:</span>
                        {bonus.attack ? <span className="text-red-300">攻+{bonus.attack}</span> : ''}
                        {bonus.defense ? <span className="text-blue-300">防+{bonus.defense}</span> : ''}
                        {bonus.hp ? <span className="text-green-300">血+{bonus.hp}</span> : ''}
                        {bonus.speed ? <span className="text-yellow-300">速+{bonus.speed}</span> : ''}
                        {bonus.critRate ? <span className="text-orange-300">暴击+{bonus.critRate}%</span> : ''}
                        {bonus.lifeSteal ? <span className="text-rose-300">吸血+{bonus.lifeSteal}%</span> : ''}
                      </div>
                      <div className="text-medieval-parchment/40 mt-0.5">※ 装备加成仅对英雄自身生效，不影响部队</div>
                    </div>
                  )
                })()}
              </div>

              {/* Buff列表 */}
              {hero.buffs.length > 0 && (
                <div className="bg-stone-900/50 rounded-lg border border-medieval-gold/30 p-2">
                  <h3 className="text-medieval-gold font-bold mb-1 text-xs">当前增益</h3>
                  <div className="grid grid-cols-2 gap-1">
                    {hero.buffs.map(buff => (
                      <div key={buff.id} className="flex items-center justify-between text-[11px] bg-stone-800/40 rounded px-1.5 py-0.5">
                        <span className="text-green-400">
                          {buff.type === 'attack' && '攻击+'}
                          {buff.type === 'defense' && '防御+'}
                          {buff.type === 'action' && '行动力+'}
                          {buff.value}
                        </span>
                        <span className="text-medieval-parchment/60 text-[10px]">剩 {buff.remainingTurns}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {selectedTab === 'skills' && (
            <>
              {/* 已学习技能（按 被动/主动 分组） */}
              <div className="bg-stone-900/50 rounded-lg border border-medieval-gold/30 p-2">
                <h3 className="text-medieval-gold font-bold mb-1.5 text-xs">已学习技能</h3>
                {hero.skills.filter(s => s.level > 0).length === 0 ? (
                  <div className="text-center text-medieval-parchment/70 py-2 text-[11px]">尚未学习任何技能</div>
                ) : (
                  <div className="space-y-1">
                    {hero.skills.filter(s => s.level > 0).map(skill => {
                      const config = SKILL_CONFIGS[skill.id]
                      if (!config) return null
                      const isActive = config.type === 'active'
                      return (
                        <div key={skill.id} className={`rounded px-2 py-1.5 ${
                          isActive ? 'bg-purple-900/30 border border-purple-500/30' : 'bg-stone-800/50'
                        }`}>
                          <div className="flex items-center gap-2">
                            <span className="text-sm flex-shrink-0">{config.icon}</span>
                            <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1">
                              <span className="text-medieval-parchment font-bold text-[11px]">{config.name}</span>
                              <span className={`text-[9px] px-1 rounded ${
                                isActive ? 'bg-purple-600/50 text-purple-200' : 'bg-stone-700/60 text-stone-300'
                              }`}>
                                {isActive ? '主动' : '被动'}
                              </span>
                            </div>
                            <div className="text-[10px] text-medieval-parchment/70">
                              {skill.level === 1 && '基础'}
                              {skill.level === 2 && '高级'}
                              {skill.level === 3 && '专家'}
                              {isActive && config.manaCost && config.cd && (
                                <span className="ml-1.5 text-blue-300">· 💧{config.manaCost} · CD{config.cd}</span>
                              )}
                            </div>
                            </div>
                            <span className="rounded bg-amber-950/50 px-1.5 py-0.5 text-[9px] text-amber-200">升级需 {config.skillPointCost} 点</span>
                          </div>
                          <div className="mt-1 grid gap-0.5 text-[10px] leading-4 text-medieval-parchment/65">
                            <div><span className="text-medieval-parchment/40">作用：</span>{config.description}</div>
                            <div><span className="text-medieval-parchment/40">当前效果：</span><span className="text-emerald-300">{config.effect(skill.level)}</span></div>
                            <div><span className="text-medieval-parchment/40">使用：</span>{isActive ? `战斗中选择${config.targetType === 'ally' ? '友方' : config.targetType === 'self' ? '自身' : '敌方'}目标施放，范围 ${config.castRange} 格` : '学习后持续自动生效，无需手动施放'}</div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>

              {/* 可学习技能：主动技能组 */}
              <div className="bg-stone-900/50 rounded-lg border border-purple-500/30 p-2">
                <div className="flex items-center justify-between mb-1.5">
                  <h3 className="text-purple-300 font-bold text-xs flex items-center gap-1.5">
                    <span className="text-sm">✦</span>主动技能（战斗中施放）
                  </h3>
                  <span className={`text-[11px] font-bold ${hero.skillPoints > 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                    技能点：{hero.skillPoints || 0}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1">
                  {Object.entries(SKILL_CONFIGS)
                    .filter(([, c]) => c.type === 'active' && c.implemented !== false)
                    .map(([skillId, config]) => {
                      const currentSkill = hero.skills.find(s => s.id === skillId)
                      const currentLevel = currentSkill?.level || 0
                      if (currentLevel >= 3) return null
                      const canLearn = (hero.skillPoints || 0) >= config.skillPointCost
                      return (
                        <button
                          key={skillId}
                          onClick={() => canLearn && learnSkill(hero.id, skillId)}
                          disabled={!canLearn}
                          className={`rounded border p-2 transition-colors text-left ${
                            canLearn
                              ? 'bg-purple-900/30 border-purple-500/40 hover:border-purple-400'
                              : 'bg-stone-900/40 border-stone-700/40 opacity-50 cursor-not-allowed'
                          }`}
                        >
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm flex-shrink-0">{config.icon}</span>
                            <div className="min-w-0 flex-1 text-purple-100 font-bold text-[11px] truncate">{config.name}</div>
                            <span className="rounded bg-amber-950/60 px-1 py-0.5 text-[9px] text-amber-200">{config.skillPointCost} 技能点</span>
                          </div>
                          <div className="mt-1 text-[10px] leading-4 text-purple-100/70">{config.description}</div>
                          <div className="text-[10px] leading-4 text-emerald-300/90">效果：{config.effect(currentLevel + 1)}</div>
                          <div className="text-[10px] leading-4 text-blue-300/80">使用：战斗中选择{config.targetType === 'ally' ? '友方' : config.targetType === 'self' ? '自身' : '敌方'}目标 · 范围{config.castRange}格 · 💧{config.manaCost} · CD{config.cd}</div>
                          <div className="mt-1 text-[10px] text-purple-300/70">
                              {currentLevel === 0 && '学习→基础'}
                              {currentLevel === 1 && '升级→高级'}
                              {currentLevel === 2 && '升级→专家'}
                          </div>
                        </button>
                      )
                    })}
                </div>
              </div>

              {/* 可学习技能：被动技能组 */}
              <div className="bg-stone-900/50 rounded-lg border border-medieval-gold/30 p-2">
                <h3 className="text-medieval-gold font-bold mb-1.5 text-xs flex items-center gap-1.5">
                  <span className="text-sm">◈</span>被动技能（自动生效）
                </h3>
                <div className="grid grid-cols-2 gap-1">
                  {Object.entries(SKILL_CONFIGS)
                    .filter(([, c]) => c.type !== 'active' && c.implemented !== false)
                    .map(([skillId, config]) => {
                      const currentSkill = hero.skills.find(s => s.id === skillId)
                      const currentLevel = currentSkill?.level || 0
                      if (currentLevel >= 3) return null
                      const canLearn = (hero.skillPoints || 0) >= config.skillPointCost
                      return (
                        <button
                          key={skillId}
                          onClick={() => canLearn && learnSkill(hero.id, skillId)}
                          disabled={!canLearn}
                          className={`rounded border p-2 transition-colors text-left ${
                            canLearn
                              ? 'bg-stone-800/50 border-medieval-gold/30 hover:border-medieval-gold'
                              : 'bg-stone-900/40 border-stone-700/40 opacity-50 cursor-not-allowed'
                          }`}
                        >
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm flex-shrink-0">{config.icon}</span>
                            <div className="min-w-0 flex-1 text-medieval-parchment font-bold text-[11px] truncate">{config.name}</div>
                            <span className="rounded bg-amber-950/60 px-1 py-0.5 text-[9px] text-amber-200">{config.skillPointCost} 技能点</span>
                          </div>
                          <div className="mt-1 text-[10px] leading-4 text-medieval-parchment/65">{config.description}</div>
                          <div className="text-[10px] leading-4 text-emerald-300/90">效果：{config.effect(currentLevel + 1)}</div>
                          <div className="text-[10px] leading-4 text-blue-200/65">使用：学习后持续自动生效，无需战斗中操作</div>
                          <div className="mt-1 text-[10px] text-medieval-parchment/60">
                              {currentLevel === 0 && '学习→基础'}
                              {currentLevel === 1 && '升级→高级'}
                              {currentLevel === 2 && '升级→专家'}
                          </div>
                        </button>
                      )
                    })}
                </div>
                {(hero.skillPoints || 0) === 0 && (
                  <div className="text-[10px] text-medieval-parchment/40 mt-1.5 text-center">
                    升级后获得技能点才能学习/升级技能
                  </div>
                )}
              </div>
            </>
          )}

          {selectedTab === 'inventory' && (
            <>
              {/* 药水区 */}
              <div className="bg-stone-900/50 rounded-lg border border-medieval-gold/30 p-2">
                <div className="flex items-center gap-1.5 mb-1.5">
                  <FlaskRound className="w-3.5 h-3.5 text-medieval-gold" />
                  <h3 className="text-medieval-gold font-bold text-xs">药水 ({potions.length}件 · {potionStacks.length}格)</h3>
                  {nearbyHeroes.length > 0 && (
                    <select value={transferTargetId} onChange={e => setTransferTargetId(e.target.value)} className="ml-auto bg-stone-950 border border-medieval-gold/30 rounded px-1 py-0.5 text-[10px] text-medieval-parchment">
                      <option value="">选择转让英雄</option>
                      {nearbyHeroes.map(other => <option key={other.id} value={other.id}>{other.name}</option>)}
                    </select>
                  )}
                </div>
                {potions.length === 0 ? (
                  <div className="text-center text-medieval-parchment/50 py-2 text-[11px]">没有药水</div>
                ) : (
                  <div className="grid grid-cols-2 gap-1">
                    {potionStacks.map(stack => {
                      const potion = stack.sample
                      return (
                        <div key={stack.key} className="relative bg-stone-800/50 rounded border border-medieval-gold/30 p-1.5">
                          {stack.items.length > 1 && (
                            <span className="absolute right-1.5 top-1.5 rounded-full bg-amber-500 px-1.5 py-0.5 text-[9px] font-bold leading-none text-stone-950">×{stack.items.length}</span>
                          )}
                          <div className="flex items-center gap-1.5 mb-1">
                            <span className="text-sm flex-shrink-0">{potion.icon}</span>
                            <div className="flex-1 min-w-0 pr-7">
                              <div className="text-medieval-parchment font-bold text-[11px] truncate">{potion.name}</div>
                              <div className="text-[9px] text-medieval-parchment/60 truncate">{potion.description}</div>
                            </div>
                          </div>
                          <div className="grid grid-cols-2 gap-1">
                            <button onClick={() => handleUsePotion(potion.id)} className="medieval-button py-0.5 text-[10px]">使用</button>
                            <button disabled={!transferTargetId} onClick={() => transferPotion(hero.id, transferTargetId, potion.id)} className="medieval-button py-0.5 text-[10px] disabled:opacity-35">转让</button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>

              {/* 装备区 */}
              <div className="bg-stone-900/50 rounded-lg border border-medieval-gold/30 p-2">
                <div className="flex items-center gap-1.5 mb-1.5">
                  <Backpack className="w-3.5 h-3.5 text-medieval-gold" />
                  <h3 className="text-medieval-gold font-bold text-xs">装备背包 ({inventory.length}件 · {inventoryStacks.length}格)</h3>
                </div>
                {inventory.length === 0 ? (
                  <div className="text-center text-medieval-parchment/50 py-2 text-[11px]">
                    背包是空的 · 可在城堡铁匠铺制造装备
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-1">
                    {inventoryStacks.map(stack => {
                      const item = stack.sample
                      const canEquip = hero.level >= item.levelRequired
                      return (
                        <div key={stack.key} className="relative bg-stone-800/50 rounded border border-medieval-gold/30 p-1.5">
                          {stack.items.length > 1 && (
                            <span className="absolute right-1.5 top-1.5 rounded-full bg-amber-500 px-1.5 py-0.5 text-[9px] font-bold leading-none text-stone-950">×{stack.items.length}</span>
                          )}
                          <div className="flex items-center gap-1.5 mb-1">
                            <span className="text-sm flex-shrink-0">{ITEM_ICON[item.type] || '📦'}</span>
                            <div className="flex-1 min-w-0 pr-7">
                              <div className="text-medieval-parchment font-bold text-[11px] truncate">{item.name}</div>
                              <div className="text-[9px] text-medieval-parchment/60">
                                {ITEM_TYPE_LABEL[item.type] || item.type}
                                {item.attack ? ` · +${item.attack}攻` : ''}
                                {item.defense ? ` · +${item.defense}防` : ''}
                                {item.lifeSteal ? ` · +${item.lifeSteal}%吸血` : ''}
                              </div>
                            </div>
                          </div>
                          <button
                            onClick={() => handleEquip(item)}
                            disabled={!canEquip}
                            className="medieval-button w-full py-0.5 text-[10px] disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            {canEquip ? '装备' : `需 Lv.${item.levelRequired}`}
                          </button>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
