import { useGameStore, calculateHeroPower, calculateMonsterPower, calculateMapEntityPower } from '../../stores/gameStore'
import { UNIT_CONFIGS } from '../../game/config/units'
import { RESOURCE_ICONS, RESOURCE_NAMES } from '../../game/config/resources'
import { X, Swords, Package, MapPin } from 'lucide-react'
import type { MapEntity, Hero } from '../../types/game'
import {
  canAttackWorldCastle,
  canAttackWorldHero,
  getDiplomacyStatus,
  getFactionName
} from '../../game/utils/diplomacyRules'

interface MapEntityInfoProps {
  entity: MapEntity | Hero
  entityType: 'resource' | 'chest' | 'monster' | 'enemyHero' | 'enemyCastle' | 'teleport'
  heroId: string
  inRange: boolean
  onConfirm: () => void
  onClose: () => void
}

export function MapEntityInfo({ entity, entityType, heroId, inRange, onConfirm, onClose }: MapEntityInfoProps) {
  // 中危 #11：细粒度 selector 替代全量订阅，避免任意状态变化都触发弹窗重渲染。
  const heroes = useGameStore(s => s.heroes)
  const castles = useGameStore(s => s.castles)
  const killedBosses = useGameStore(s => s.killedBosses)
  const factions = useGameStore(s => s.factions)
  const hero = heroes.find(h => h.id === heroId)

  if (!hero) return null

  // 低危 #4：地图实体信息弹窗存快照（props.entity 是父组件 state 的引用），
  // 但父组件 GameMap 在 entity 消失后才会关闭弹窗；这里多一层保险——
  // 若是 enemyCastle 类型但 castles 里已不存在该城堡，禁用"前去攻击"按钮。
  const castleStillExists = entityType !== 'enemyCastle' || castles.some(c => c.id === (entity as any).id)

  const myPower = calculateHeroPower(hero)
  let title = ''
  let icon = ''
  let description = ''
  let enemyPower = 0
  let confirmText = ''
  let confirmIcon = <Package className="w-4 h-4" />
  let isCombat = false
  let diplomacyBlocked = false

  // 位置提取（MapEntity 和 Hero 都有 position）
  const position = (entity as any).position as { x: number; y: number }

  if (entityType === 'resource') {
    const e = entity as MapEntity
    title = '资源点'
    icon = RESOURCE_ICONS[e.data.resourceType] || '💰'
    description = `可获得 ${e.data.amount || 5} ${RESOURCE_NAMES[e.data.resourceType] || '资源'}`
    confirmText = '前去拾取'
  } else if (entityType === 'chest') {
    const e = entity as MapEntity
    const isFatherLegacy = e.data.specialEvent === 'father_legacy'
    title = isFatherLegacy ? '隐秘的王室宝箱' : '宝箱'
    icon = isFatherLegacy ? '🎁' : '📦'
    // 实际数据结构：e.data.loot = { type: 'gold'|'resource'|'equipment'|'potion', ... }
    const loot = e.data.loot || {}
    if (loot.type === 'royal_legacy') {
      description = '箱盖刻着失落的狮鹫王徽，似乎封存着与罗兰父亲有关的遗物。'
    } else if (loot.type === 'gold') {
      description = `内含 ${loot.amount || 0} 金币`
    } else if (loot.type === 'resource') {
      description = `内含 ${loot.amount || 0} ${RESOURCE_NAMES[loot.resourceType] || '资源'}`
    } else if (loot.type === 'equipment') {
      description = '内含一件装备（拾取后获得）'
    } else if (loot.type === 'potion') {
      description = '内含一瓶药水（拾取后获得）'
    } else {
      description = '内含未知宝物'
    }
    confirmText = '前去拾取'
  } else if (entityType === 'monster') {
    const e = entity as MapEntity
    const cfg = UNIT_CONFIGS[e.data.unitType]
    title = cfg?.name || '怪物'
    icon = cfg?.icon || '👹'
    enemyPower = calculateMapEntityPower(e)
    const army = e.data.army || [{ unitType: e.data.unitType, count: e.data.count }]
    description = `${cfg?.description || ''}\n编队: ${army.map((slot: { unitType: string; count: number }) => `${UNIT_CONFIGS[slot.unitType]?.name || slot.unitType}×${slot.count}`).join('、')}`
    confirmText = '前去攻击'
    confirmIcon = <Swords className="w-4 h-4" />
    isCombat = true
  } else if (entityType === 'enemyHero') {
    const e = entity as Hero
    const factionName = getFactionName(factions, e.factionId)
    const diplomacyStatus = getDiplomacyStatus(factions, hero.factionId, e.factionId)
    diplomacyBlocked = !canAttackWorldHero(factions, hero, e)
    title = `${factionName}英雄: ${e.name}`
    icon = '👤'
    enemyPower = calculateHeroPower(e)
    const diplomacyLabel = diplomacyStatus === 'war' ? '战争' : diplomacyStatus === 'alliance' ? '同盟' : '和平'
    description = `所属势力：${factionName}\n外交状态：${diplomacyLabel}\n等级 ${e.level}  血量 ${e.hp}/${e.maxHp}\n部队: ${e.army.slots.map(s => `${UNIT_CONFIGS[s.unitType]?.name || s.unitType}×${s.count}`).join('、') || '无'}`
    confirmText = '前去攻击'
    confirmIcon = <Swords className="w-4 h-4" />
    isCombat = true
  } else if (entityType === 'enemyCastle') {
    const e = entity as any
    const castle = castles.find(c => c.id === e.id)
    const isNeutral = castle?.owner === 'neutral'
    const factionId = castle?.factionId || ''
    const factionName = isNeutral ? '中立势力' : getFactionName(factions, factionId)
    diplomacyBlocked = !!castle && !canAttackWorldCastle(factions, hero, castle)
    title = isNeutral ? `中立城堡: ${castle?.name || ''}` : `${factionName}城堡: ${castle?.name || ''}`
    icon = '🏰'
    // 城堡战力 = 驻军战力 + 城墙
    let garrisonPower = 0
    castle?.garrison.slots.forEach(slot => {
      garrisonPower += calculateMonsterPower(slot.unitType, slot.count)
    })
    enemyPower = garrisonPower + (castle?.wallHp || 0)
    const diplomacyStatus = isNeutral ? null : getDiplomacyStatus(factions, hero.factionId, factionId)
    const diplomacyLabel = diplomacyStatus === 'war' ? '战争' : diplomacyStatus === 'alliance' ? '同盟' : diplomacyStatus === 'peace' ? '和平' : '中立'
    description = `所属势力：${factionName}\n外交状态：${diplomacyLabel}\n城墙 HP ${castle?.wallHp}/${castle?.maxWallHp}\n驻军: ${castle?.garrison.slots.map(s => `${UNIT_CONFIGS[s.unitType]?.name || s.unitType}×${s.count}`).join('、') || '无'}${castle?.gold ? `\n金库: ${castle.gold} 金币` : ''}`
    confirmText = isNeutral ? '前去占领' : '前去攻城'
    confirmIcon = <Swords className="w-4 h-4" />
    isCombat = true
  } else if (entityType === 'teleport') {
    const e = entity as MapEntity
    const isExit = !!e.data.isExit
    title = e.data.name || (isExit ? '出口传送门' : '传送门')
    icon = '🌀'
    if (isExit) {
      description = '通过此传送门返回主地图'
      confirmText = '返回主地图'
    } else {
      // dungeon_3 锁：未集齐三大 Boss 碎片则禁用进入
      const locked = e.data.dungeonId === 'dungeon_3'
        && !['bossreddragon', 'bosslichking', 'bossdemonlord'].every(id => killedBosses.includes(id))
      description = locked
        ? '魂渊封印需要寒霜、炎核与深渊三道本源碎片（击败三大 Boss）才能开启'
        : `进入地下城「${e.data.name || ''}」`
      confirmText = locked ? '封印未解' : '进入地下城'
    }
    confirmIcon = <MapPin className="w-4 h-4" />
  }

  // 战力对比
  const ratio = enemyPower > 0 ? myPower / enemyPower : 0
  let powerLabel = ''
  let powerColor = ''
  if (isCombat) {
    if (ratio >= 2) { powerLabel = '碾压'; powerColor = 'text-green-400' }
    else if (ratio >= 1.3) { powerLabel = '优势'; powerColor = 'text-emerald-300' }
    else if (ratio >= 0.9) { powerLabel = '势均力敌'; powerColor = 'text-yellow-300' }
    else if (ratio >= 0.6) { powerLabel = '劣势'; powerColor = 'text-orange-300' }
    else { powerLabel = '悬殊'; powerColor = 'text-red-400' }
  }

  // 传送门：英雄相邻（inRange）或已站在传送门格上时才可进入；
  // dungeon_3 未集齐三大 Boss 碎片时禁用。
  const isTeleport = entityType === 'teleport'
  const teleportLocked = isTeleport
    && !(entity as MapEntity).data.isExit
    && (entity as MapEntity).data.dungeonId === 'dungeon_3'
    && !['bossreddragon', 'bosslichking', 'bossdemonlord'].every(id => killedBosses.includes(id))
  const heroOnTeleport = isTeleport && hero.position.x === position.x && hero.position.y === position.y
  const teleportReachable = inRange || heroOnTeleport

  return (
    <div className="absolute inset-0 bg-black/40 flex items-center justify-center z-40" onClick={onClose}>
      <div
        className="bg-gradient-to-b from-stone-800 to-medieval-dark medieval-border rounded-lg w-[360px] max-w-[90vw] shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-3 py-2 border-b border-medieval-gold/40">
          <div className="flex items-center gap-2">
            <span className="text-2xl">{icon}</span>
            <div>
              <div className="text-medieval-gold font-medieval text-sm leading-tight">{title}</div>
              <div className="text-[10px] text-medieval-parchment/60 flex items-center gap-1">
                <MapPin className="w-2.5 h-2.5" />
                ({position.x}, {position.y})
              </div>
            </div>
          </div>
          <button onClick={onClose} className="text-medieval-parchment/60 hover:text-medieval-gold">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-3 space-y-2.5">
          {/* 说明 */}
          <div className="bg-stone-900/50 rounded p-2 text-xs text-medieval-parchment/90 whitespace-pre-line leading-relaxed">
            {description}
          </div>

          {/* 战力对比（仅战斗类） */}
          {isCombat && (
            <div className="bg-stone-900/50 rounded p-2">
              <div className="text-[10px] text-medieval-gold mb-1">战力对比</div>
              <div className="flex items-center gap-2 text-xs">
                <div className="flex-1 text-center">
                  <div className="text-blue-300">我方</div>
                  <div className="text-medieval-parchment font-bold">{myPower}</div>
                </div>
                <div className="text-medieval-gold font-bold text-lg">VS</div>
                <div className="flex-1 text-center">
                  <div className="text-red-300">敌方</div>
                  <div className="text-medieval-parchment font-bold">{enemyPower}</div>
                </div>
              </div>
              <div className={`text-center text-xs font-bold mt-1 ${powerColor}`}>
                {powerLabel}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-3 py-2 border-t border-medieval-gold/30 flex gap-2">
          <button
            onClick={onConfirm}
            // 低危 #4：城堡已被攻陷/移除时禁用"前去攻击"，避免基于过期快照发起到不存在的目标的战斗。
            // ★ 修复：不在可移动范围内时禁用确认按钮，但仍显示实体信息
            // 传送门：需相邻或站在传送门格上（teleportReachable），且 dungeon_3 封印未解时禁用
            disabled={!castleStillExists || diplomacyBlocked || (isTeleport
              ? (!teleportReachable || teleportLocked)
              : !inRange)}
            className="medieval-button flex-1 flex items-center justify-center gap-1.5 py-1.5 text-xs disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {confirmIcon}
            {isTeleport
              ? (teleportLocked ? '封印未解' : (teleportReachable ? confirmText : '超出移动范围'))
              : diplomacyBlocked
                ? '尚未宣战'
                : (inRange ? confirmText : '超出移动范围')}
          </button>
          <button
            onClick={onClose}
            className="px-3 py-1.5 text-xs text-medieval-parchment/70 hover:text-medieval-parchment border border-medieval-gold/30 rounded"
          >
            取消
          </button>
        </div>
      </div>
    </div>
  )
}
