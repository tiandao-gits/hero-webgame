import { useState } from 'react'
import { X, ArrowRight, ArrowLeft, Castle, User, Minus, Plus, ChevronsRight, ChevronsLeft } from 'lucide-react'
import { useGameStore } from '../../stores/gameStore'
import { UNIT_CONFIGS, getUnitUpgradeLevel } from '../../game/config/units'

interface ArmyTransferPanelProps {
  heroId: string
  castleId: string
  onClose: () => void
}

export function ArmyTransferPanel({ heroId, castleId, onClose }: ArmyTransferPanelProps) {
  // 中危 #11：细粒度 selector 替代全量订阅，避免任意状态变化都触发调度面板重渲染。
  const heroes = useGameStore(s => s.heroes)
  const castles = useGameStore(s => s.castles)
  const transferUnits = useGameStore(s => s.transferUnits)
  // 当前选中的兵种 + 操作模式
  const [selectedUnit, setSelectedUnit] = useState<string | null>(null)
  // 操作方向：'toCastle' 或 'toHero'
  const [direction, setDirection] = useState<'toCastle' | 'toHero'>('toHero')
  const [transferCount, setTransferCount] = useState(1)

  const hero = heroes.find(h => h.id === heroId)
  const castle = castles.find(c => c.id === castleId)
  if (!hero || !castle) return null

  const heroSlots = hero.army.slots
  const castleSlots = castle.garrison.slots

  // 合并所有出现过的兵种类型（保持排序：按升级等级 → 按名称）
  const allUnitTypes = Array.from(new Set([
    ...heroSlots.map(s => s.unitType),
    ...castleSlots.map(s => s.unitType)
  ])).sort((a, b) => {
    const la = getUnitUpgradeLevel(a)
    const lb = getUnitUpgradeLevel(b)
    if (la !== lb) return la - lb
    return (UNIT_CONFIGS[a]?.name || a).localeCompare(UNIT_CONFIGS[b]?.name || b)
  })

  const getHeroCount = (unitType: string) =>
    heroSlots.find(s => s.unitType === unitType)?.count || 0
  const getCastleCount = (unitType: string) =>
    castleSlots.find(s => s.unitType === unitType)?.count || 0

  const getTotalCount = (unitType: string) => getHeroCount(unitType) + getCastleCount(unitType)

  // 选中兵种时初始化
  const handleSelectUnit = (unitType: string) => {
    if (selectedUnit === unitType) {
      // 再次点击取消选择
      setSelectedUnit(null)
      return
    }
    setSelectedUnit(unitType)
    // 默认方向：英雄有兵则存入城堡，否则从城堡取出
    const heroCount = getHeroCount(unitType)
    setDirection(heroCount > 0 ? 'toCastle' : 'toHero')
    setTransferCount(1)
  }

  // 执行转移
  const doTransfer = (count: number) => {
    if (!selectedUnit || count <= 0) return
    transferUnits(heroId, castleId, selectedUnit, count, direction)
  }

  // 当前选中兵种的可转移最大值
  const maxTransferable = selectedUnit
    ? (direction === 'toCastle' ? getHeroCount(selectedUnit) : getCastleCount(selectedUnit))
    : 0

  return (
    <div className="absolute inset-0 bg-black/70 flex items-center justify-center z-50">
      <div className="bg-gradient-to-b from-stone-800 to-medieval-dark medieval-border rounded-lg w-[640px] max-h-[80vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between p-3 border-b-2 border-medieval-gold">
          <div className="flex items-center gap-3">
            <Castle className="w-6 h-6 text-medieval-gold" />
            <div>
              <h2 className="text-lg font-medieval text-medieval-gold">部队调度</h2>
              <div className="text-xs text-medieval-parchment/70">
                {hero.name} ↔ {castle.name}
              </div>
            </div>
          </div>
          <button onClick={onClose} className="text-medieval-parchment hover:text-medieval-gold">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 双栏标题栏 */}
        <div className="flex items-center gap-2 px-3 py-2 border-b border-medieval-gold/20 bg-stone-900/40">
          <div className="flex-1 flex items-center gap-1.5 text-xs font-bold text-blue-300">
            <User className="w-3.5 h-3.5" />
            {hero.name}的部队
          </div>
          <div className="w-16 text-center text-[10px] text-medieval-parchment/50">调度</div>
          <div className="flex-1 flex items-center gap-1.5 text-xs font-bold text-yellow-300 justify-end">
            {castle.name}驻军
            <Castle className="w-3.5 h-3.5" />
          </div>
        </div>

        {/* Content - 兵种列表 */}
        <div className="flex-1 overflow-y-auto p-3">
          {allUnitTypes.length === 0 ? (
            <div className="text-center text-medieval-parchment/60 py-8 text-sm">
              暂无可调度的部队
            </div>
          ) : (
            <div className="space-y-1.5">
              {allUnitTypes.map(unitType => {
                const config = UNIT_CONFIGS[unitType]
                const heroCount = getHeroCount(unitType)
                const castleCount = getCastleCount(unitType)
                const isSelected = selectedUnit === unitType
                const upgradeLevel = getUnitUpgradeLevel(unitType)
                const levelColor = upgradeLevel >= 3 ? 'text-orange-400' : upgradeLevel >= 2 ? 'text-purple-400' : 'text-medieval-parchment'
                const levelBadge = upgradeLevel >= 2
                  ? <span className={`text-[8px] px-1 py-0.5 rounded ${upgradeLevel >= 3 ? 'bg-orange-900/50 text-orange-300' : 'bg-purple-900/50 text-purple-300'}`}>Lv{upgradeLevel}</span>
                  : null

                return (
                  <div key={unitType}>
                    {/* 兵种行 */}
                    <div
                      className={`bg-stone-900/50 rounded-lg border p-2.5 transition-colors cursor-pointer ${
                        isSelected ? 'border-medieval-gold bg-stone-800/70' : 'border-medieval-gold/20 hover:border-medieval-gold/40'
                      }`}
                      onClick={() => handleSelectUnit(unitType)}
                    >
                      <div className="flex items-center gap-2">
                        {/* 英雄方 */}
                        <div className="flex-1 flex items-center gap-2 min-w-0">
                          <span className="text-xl flex-shrink-0">{config?.icon || '⚔️'}</span>
                          <div className="min-w-0">
                            <div className={`font-bold text-sm flex items-center gap-1 ${levelColor}`}>
                              {config?.name || unitType}
                              {levelBadge}
                            </div>
                            <div className="text-[10px] text-medieval-parchment/50">
                              {config && `攻${config.attack} 防${config.defense} HP${config.hp}`}
                            </div>
                          </div>
                          <div className={`ml-auto text-lg font-bold ${heroCount > 0 ? 'text-blue-300' : 'text-stone-600'}`}>
                            {heroCount}
                          </div>
                        </div>

                        {/* 中间箭头区 */}
                        <div className="w-16 flex flex-col items-center gap-0.5">
                          {isSelected ? (
                            <>
                              <div className="flex items-center gap-0.5">
                                <button
                                  onClick={(e) => { e.stopPropagation(); setDirection('toCastle'); }}
                                  className={`p-1 rounded ${direction === 'toCastle' ? 'bg-blue-600/60 text-blue-200' : 'bg-stone-700/50 text-stone-400 hover:bg-stone-600/50'}`}
                                  title="英雄 → 城堡"
                                >
                                  <ArrowRight className="w-3 h-3" />
                                </button>
                                <button
                                  onClick={(e) => { e.stopPropagation(); setDirection('toHero'); }}
                                  className={`p-1 rounded ${direction === 'toHero' ? 'bg-yellow-600/60 text-yellow-200' : 'bg-stone-700/50 text-stone-400 hover:bg-stone-600/50'}`}
                                  title="城堡 → 英雄"
                                >
                                  <ArrowLeft className="w-3 h-3" />
                                </button>
                              </div>
                            </>
                          ) : (
                            <div className="text-medieval-gold/30 text-[10px]">───</div>
                          )}
                        </div>

                        {/* 城堡方 */}
                        <div className="flex-1 flex items-center gap-2 justify-end min-w-0">
                          <div className={`text-lg font-bold ${castleCount > 0 ? 'text-yellow-300' : 'text-stone-600'}`}>
                            {castleCount}
                          </div>
                          <span className="text-xl flex-shrink-0">🏰</span>
                        </div>
                      </div>
                    </div>

                    {/* 展开的转移操作面板 */}
                    {isSelected && (
                      <div className="bg-stone-800/60 rounded-b-lg border border-t-0 border-medieval-gold p-2.5 mb-1.5">
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-xs text-medieval-parchment/70">
                            {direction === 'toCastle' ? '📤 存入城堡' : '📥 带走'} · 最多 {maxTransferable}
                          </span>
                          <div className="flex items-center gap-1">
                            {/* 快捷按钮 */}
                            <button
                              onClick={(e) => { e.stopPropagation(); setTransferCount(1) }}
                              className="text-[10px] px-1.5 py-0.5 rounded bg-stone-700/60 text-medieval-parchment hover:bg-stone-600/60"
                            >1</button>
                            <button
                              onClick={(e) => { e.stopPropagation(); setTransferCount(Math.max(1, Math.floor(maxTransferable / 2))) }}
                              disabled={maxTransferable < 2}
                              className="text-[10px] px-1.5 py-0.5 rounded bg-stone-700/60 text-medieval-parchment hover:bg-stone-600/60 disabled:opacity-30"
                            >半数</button>
            <button
                              onClick={(e) => { e.stopPropagation(); setTransferCount(maxTransferable) }}
                              disabled={maxTransferable < 1}
                              className="text-[10px] px-1.5 py-0.5 rounded bg-stone-700/60 text-medieval-parchment hover:bg-stone-600/60 disabled:opacity-30"
                            >全部</button>
                          </div>
                        </div>

                        {/* 数量控制条 */}
                        <div className="flex items-center gap-2">
                          <button
                            onClick={(e) => { e.stopPropagation(); setTransferCount(Math.max(1, transferCount - 1)) }}
                            className="p-1 rounded bg-stone-700/60 text-medieval-parchment hover:bg-stone-600/60"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <input
                            type="range"
                            min={1}
                            max={Math.max(1, maxTransferable)}
                            value={Math.min(transferCount, maxTransferable)}
                            onChange={e => setTransferCount(parseInt(e.target.value))}
                            onClick={e => e.stopPropagation()}
                            className="flex-1 accent-medieval-gold"
                          />
                          <button
                            onClick={(e) => { e.stopPropagation(); setTransferCount(Math.min(maxTransferable, transferCount + 1)) }}
                            disabled={transferCount >= maxTransferable}
                            className="p-1 rounded bg-stone-700/60 text-medieval-parchment hover:bg-stone-600/60 disabled:opacity-30"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                          <input
                            type="number"
                            min={1}
                            max={maxTransferable}
                            value={Math.min(transferCount, maxTransferable)}
                            onChange={e => setTransferCount(Math.max(1, Math.min(maxTransferable, parseInt(e.target.value) || 1)))}
                            onClick={e => e.stopPropagation()}
                            className="w-14 bg-stone-900 text-medieval-parchment text-xs px-1.5 py-1 rounded border border-medieval-gold/30 text-center"
                          />
                          {/* 确认转移按钮 */}
                          <button
                            onClick={(e) => {
                              e.stopPropagation()
                              doTransfer(Math.min(transferCount, maxTransferable))
                              // 转移后如果当前方向无兵了，自动切换方向
                              const remaining = direction === 'toCastle'
                                ? getHeroCount(selectedUnit) - transferCount
                                : getCastleCount(selectedUnit) - transferCount
                              if (remaining <= 0) {
                                setDirection(direction === 'toCastle' ? 'toHero' : 'toCastle')
                              }
                              setTransferCount(1)
                            }}
                            disabled={maxTransferable < 1}
                            className={`medieval-button px-3 py-1.5 text-xs flex items-center gap-1 disabled:opacity-40 ${direction === 'toCastle' ? 'border-blue-500/50' : 'border-yellow-500/50'}`}
                          >
                            {direction === 'toCastle' ? <ChevronsRight className="w-3.5 h-3.5" /> : <ChevronsLeft className="w-3.5 h-3.5" />}
                            转移
                          </button>
                        </div>

                        {/* 总数提示 */}
                        <div className="mt-1.5 text-[10px] text-medieval-parchment/40 text-center">
                          该兵种总数: {getTotalCount(unitType)} · 不同等级兵种不可混编
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* Footer 提示 */}
        <div className="p-2.5 border-t border-medieval-gold/30 text-xs text-medieval-parchment/50 text-center">
          点击兵种展开调度面板 → 选择方向和数量 → 点击转移按钮 · 快捷: 1/半数/全部
        </div>
      </div>
    </div>
  )
}
