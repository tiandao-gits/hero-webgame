import { useGameStore, calculateHeroPower, calculateMonsterPower } from '../../stores/gameStore'
import { UNIT_CONFIGS } from '../../game/config/units'
import { X, Swords, Coins, TrendingUp, MapPin } from 'lucide-react'
import type { MapEntity } from '../../types/game'

interface NeutralTribePanelProps {
  entity: MapEntity
  heroId: string
  onAttack: () => void
  onClose: () => void
}

export function NeutralTribePanel({ entity, heroId, onAttack, onClose }: NeutralTribePanelProps) {
  // 中危 #11：细粒度 selector 替代全量订阅，避免任意状态变化都触发部落面板重渲染。
  const heroes = useGameStore(s => s.heroes)
  const bribeTribe = useGameStore(s => s.bribeTribe)
  const upgradeVassal = useGameStore(s => s.upgradeVassal)
  const turn = useGameStore(s => s.turn)
  const liveEntity = useGameStore(s => s.mapEntities.find(candidate => candidate.id === entity.id))
  const hero = heroes.find(h => h.id === heroId)

  if (!hero) return null

  const data = (liveEntity || entity).data
  const myPower = calculateHeroPower(hero)

  // 计算部落原始部队总战力
  const tribePower = (data.originalArmy || []).reduce(
    (sum: number, slot: { unitType: string; count: number }) =>
      sum + calculateMonsterPower(slot.unitType, slot.count),
    0
  )

  const ownerFactionId: string | null = data.ownerFactionId
  const isPlayerOwned = ownerFactionId === 'player'
  const isOtherOwned = ownerFactionId !== null && ownerFactionId !== 'player'
  const favor: number = data.favor || 0
  const tributeLevel: number = data.tributeLevel || 1
  const bribedThisTurn = data.lastBribeTurn === turn
  const attackedThisTurn = data.lastAttackTurn === turn
  const upgradedTributeThisTurn = data.lastTributeUpgradeTurn === turn
  const tribeLevel: number = data.level || 1

// 贿赂消耗 = 300 * 部落等级
const bribeCost = 300 * tribeLevel
  // 升级消耗 = 1000*新等级金币 + 20*新等级木材 + 10*新等级矿石
  const upgradeNewLevel = tributeLevel + 1
  const upgradeCost = {
    gold: 1000 * upgradeNewLevel,
    wood: 20 * upgradeNewLevel,
    ore: 10 * upgradeNewLevel
  }

  // 战力对比
  const ratio = tribePower > 0 ? myPower / tribePower : 0
  let powerLabel = ''
  let powerColor = ''
  if (ratio >= 2) { powerLabel = '碾压'; powerColor = 'text-green-400' }
  else if (ratio >= 1.3) { powerLabel = '优势'; powerColor = 'text-emerald-300' }
  else if (ratio >= 0.9) { powerLabel = '势均力敌'; powerColor = 'text-yellow-300' }
  else if (ratio >= 0.6) { powerLabel = '劣势'; powerColor = 'text-orange-300' }
  else { powerLabel = '悬殊'; powerColor = 'text-red-400' }

  // 部落原始部队列表
  const armyList = (data.originalArmy || [])
    .map((slot: { unitType: string; count: number }) => {
      const cfg = UNIT_CONFIGS[slot.unitType]
      return `${cfg?.name || slot.unitType}×${slot.count}`
    })
    .join('、') || '已被消灭（可安全接管）'

  // 所属势力名称
  const ownerName = ownerFactionId === 'player'
    ? '玩家（你的附属）'
    : ownerFactionId === 'enemy_1'
      ? '暗影王国'
      : ownerFactionId === 'enemy_2'
        ? '亡灵军团'
        : '中立（未被附属）'

// 朝贡预估
const tributeGold = 100 * tribeLevel * tributeLevel
const tributeFood = 8 * tribeLevel * tributeLevel

  // 距离检查（英雄需相邻或同格）
  const dist = Math.abs(hero.position.x - entity.position.x) + Math.abs(hero.position.y - entity.position.y)
  const isAdjacent = dist <= 1

  const handleBribe = () => {
    bribeTribe(entity.id, heroId)
  }

  const handleUpgrade = () => {
    upgradeVassal(entity.id)
  }

  return (
    <div className="absolute inset-0 bg-black/40 flex items-center justify-center z-40" onClick={onClose}>
      <div
        className="bg-gradient-to-b from-stone-800 to-medieval-dark medieval-border rounded-lg w-[420px] max-w-[92vw] shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-3 py-2 border-b border-medieval-gold/40">
          <div className="flex items-center gap-2">
            <span className="text-2xl">{isPlayerOwned ? '🏕️' : isOtherOwned ? '🛖' : '⛺'}</span>
            <div>
              <div className="text-medieval-gold font-medieval text-sm leading-tight">
                {data.name} (Lv.{tribeLevel})
              </div>
              <div className="text-[10px] text-medieval-parchment/60 flex items-center gap-1">
                <MapPin className="w-2.5 h-2.5" />
                ({entity.position.x}, {entity.position.y}) · {ownerName}
              </div>
            </div>
          </div>
          <button onClick={onClose} className="text-medieval-parchment/60 hover:text-medieval-gold">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-3 space-y-2.5">
          {/* 部落信息 */}
          <div className="bg-stone-900/50 rounded p-2 text-xs text-medieval-parchment/90 space-y-1">
            <div>部落等级：<span className="text-yellow-300 font-bold">{tribeLevel}</span></div>
            <div>原始部队：{armyList}</div>
            <div>朝贡等级：<span className="text-amber-300 font-bold">{tributeLevel}/3</span>
              {isPlayerOwned && `（每回合产出 ${tributeGold} 金币 + ${tributeFood} 食物）`}
            </div>
            {!isPlayerOwned && !isOtherOwned && (
              <div>好感度：
                <span className="text-emerald-300 font-bold">{favor}/100</span>
                <div className="w-full h-2 bg-stone-700 rounded mt-1">
                  <div className="h-full bg-gradient-to-r from-emerald-500 to-green-400 rounded transition-all"
                    style={{ width: `${favor}%` }} />
                </div>
                {/* ★ 始终显示成为附属国所需的好感阈值（100），让玩家明确目标 */}
                <div className="text-stone-400 text-[10px] mt-0.5">
                  好感度达到 <span className="text-emerald-300 font-bold">100</span> 可成为附属国
                  {favor < 100 && <span className="text-stone-500">（还差 {100 - favor} 点）</span>}
                </div>
                {favor >= 100 && <div className="text-emerald-400 text-[10px] mt-0.5 font-bold">✦ 好感度已满，可点击贿赂使其归顺</div>}
              </div>
            )}
            {/* ★ 已被其他势力附属时也提示玩家可攻打夺占 */}
            {isOtherOwned && (
              <div className="text-[10px] text-orange-300 bg-orange-900/30 rounded py-1 px-2">
                该部落已被其他势力纳为附属国，攻打并获胜可夺占
              </div>
            )}
          </div>

          {/* 战力对比（仅未归顺玩家时显示） */}
          {!isPlayerOwned && tribePower > 0 && (
            <div className="bg-stone-900/50 rounded p-2">
              <div className="text-[10px] text-medieval-gold mb-1">战力对比</div>
              <div className="flex items-center gap-2 text-xs">
                <div className="flex-1 text-center">
                  <div className="text-blue-300">我方</div>
                  <div className="text-medieval-parchment font-bold">{myPower}</div>
                </div>
                <div className="text-medieval-gold font-bold text-lg">VS</div>
                <div className="flex-1 text-center">
                  <div className="text-red-300">部落守军</div>
                  <div className="text-medieval-parchment font-bold">{tribePower}</div>
                </div>
              </div>
              <div className={`text-center text-xs font-bold mt-1 ${powerColor}`}>
                {powerLabel}
              </div>
            </div>
          )}

          {/* 距离提示 */}
          {!isAdjacent && (
            <div className="text-[10px] text-orange-300 text-center bg-orange-900/30 rounded py-1">
              英雄需移动到部落相邻位置才能交互
            </div>
          )}
        </div>

        {/* Footer: 按行动类型展示按钮 */}
        <div className="px-3 py-2 border-t border-medieval-gold/30 space-y-1.5">
          {/* 攻打按钮：非玩家附属时可攻打 */}
          {!isPlayerOwned && (
            <button
              onClick={onAttack}
              disabled={!isAdjacent || attackedThisTurn}
              className="w-full medieval-button flex items-center justify-center gap-1.5 py-1.5 text-xs disabled:opacity-40"
              title={attackedThisTurn ? '该部落本回合已经攻打过了' : '攻打部落，胜利后成为你的附属地'}
            >
              <Swords className="w-4 h-4" />
              {attackedThisTurn ? '本回合已攻打' : isOtherOwned ? `攻打（从 ${ownerName} 夺占）` : '攻打部落'}
            </button>
          )}

          {/* 贿赂按钮：仅中立部落可贿赂 */}
          {!isPlayerOwned && !isOtherOwned && (
            <button
              onClick={handleBribe}
              disabled={!isAdjacent || bribedThisTurn}
              className="w-full bg-gradient-to-b from-yellow-600 to-yellow-900 text-yellow-100 rounded border-2 border-yellow-500 py-1.5 text-xs flex items-center justify-center gap-1.5 hover:from-yellow-500 hover:to-yellow-800 transition-all disabled:opacity-40"
              title={bribedThisTurn ? '该部落本回合已经贿赂过了' : `花 ${bribeCost} 金币提升 20 好感度，好感度≥100时部落归顺`}
            >
              <Coins className="w-4 h-4" />
              {bribedThisTurn ? '本回合已贿赂' : `贿赂（${bribeCost} 金币，+20 好感）`}
            </button>
          )}

          {/* 升级附属地按钮：仅玩家附属可升级 */}
          {isPlayerOwned && tributeLevel < 3 && (
            <button
              onClick={handleUpgrade}
              disabled={upgradedTributeThisTurn}
              className="w-full bg-gradient-to-b from-amber-600 to-amber-900 text-amber-100 rounded border-2 border-amber-500 py-1.5 text-xs flex items-center justify-center gap-1.5 hover:from-amber-500 hover:to-amber-800 transition-all disabled:cursor-not-allowed disabled:opacity-40"
              title={`升级到 ${upgradeNewLevel} 级朝贡，每回合产出更多资源`}
            >
              <TrendingUp className="w-4 h-4" />
              {upgradedTributeThisTurn
                ? '本回合已升级朝贡'
                : `升级朝贡到 Lv.${upgradeNewLevel}（${upgradeCost.gold}金 + ${upgradeCost.wood}木 + ${upgradeCost.ore}矿）`}
            </button>
          )}
          {isPlayerOwned && tributeLevel >= 3 && (
            <div className="text-[10px] text-amber-300 text-center bg-amber-900/30 rounded py-1">
              附属地已达最高朝贡等级
            </div>
          )}

          <button
            onClick={onClose}
            className="w-full px-3 py-1.5 text-xs text-medieval-parchment/70 hover:text-medieval-parchment border border-medieval-gold/30 rounded"
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  )
}
