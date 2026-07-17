import { useState } from 'react'
import { X, ArrowRight, ArrowLeft, Castle } from 'lucide-react'
import { useGameStore } from '../../stores/gameStore'
import { UNIT_CONFIGS } from '../../game/config/units'

interface ArmyTransferPanelProps {
  heroId: string
  castleId: string
  onClose: () => void
}

export function ArmyTransferPanel({ heroId, castleId, onClose }: ArmyTransferPanelProps) {
  const { heroes, castles, transferUnits } = useGameStore()
  const [selectedUnit, setSelectedUnit] = useState<string | null>(null)
  const [transferCount, setTransferCount] = useState(1)

  const hero = heroes.find(h => h.id === heroId)
  const castle = castles.find(c => c.id === castleId)
  if (!hero || !castle) return null

  const heroSlots = hero.army.slots
  const castleSlots = castle.garrison.slots

  // 合并所有出现过的兵种类型
  const allUnitTypes = Array.from(new Set([
    ...heroSlots.map(s => s.unitType),
    ...castleSlots.map(s => s.unitType)
  ]))

  const handleTransfer = (direction: 'toCastle' | 'toHero') => {
    if (!selectedUnit) return
    transferUnits(heroId, castleId, selectedUnit, transferCount, direction)
    // 转移后重置数量
    setTransferCount(1)
  }

  const getHeroCount = (unitType: string) =>
    heroSlots.find(s => s.unitType === unitType)?.count || 0
  const getCastleCount = (unitType: string) =>
    castleSlots.find(s => s.unitType === unitType)?.count || 0

  return (
    <div className="absolute inset-0 bg-black/70 flex items-center justify-center z-50">
      <div className="bg-gradient-to-b from-stone-800 to-medieval-dark medieval-border rounded-lg w-[600px] h-[460px] flex flex-col">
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

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-3">
          {allUnitTypes.length === 0 ? (
            <div className="text-center text-medieval-parchment/60 py-8 text-sm">
              暂无可调度的部队
            </div>
          ) : (
            <div className="space-y-2">
              {allUnitTypes.map(unitType => {
                const config = UNIT_CONFIGS[unitType]
                const heroCount = getHeroCount(unitType)
                const castleCount = getCastleCount(unitType)
                const isSelected = selectedUnit === unitType
                const maxTransfer = selectedUnit === unitType
                  ? (transferCount > 0 ? transferCount : 1)
                  : 1

                return (
                  <div
                    key={unitType}
                    className={`bg-stone-900/50 rounded-lg border p-3 transition-colors ${
                      isSelected ? 'border-medieval-gold' : 'border-medieval-gold/30'
                    }`}
                    onClick={() => {
                      setSelectedUnit(unitType)
                      setTransferCount(1)
                    }}
                  >
                    <div className="flex items-center gap-3">
                      {/* 英雄方数量 */}
                      <div className="flex items-center gap-2 flex-1">
                        <span className="text-2xl">{config?.icon || '⚔️'}</span>
                        <div>
                          <div className="text-medieval-parchment font-bold text-sm">
                            {config?.name || unitType}
                          </div>
                          <div className="flex items-center gap-1 text-xs text-blue-300">
                            <span>👤</span>
                            <span>{heroCount}</span>
                          </div>
                        </div>
                      </div>

                      {/* 转移控件 */}
                      <div className="flex items-center gap-2">
                        <button
                          onClick={(e) => {
                            e.stopPropagation()
                            setSelectedUnit(unitType)
                            transferUnits(heroId, castleId, unitType, Math.max(maxTransfer, 1), 'toCastle')
                          }}
                          disabled={heroCount === 0}
                          className="medieval-button px-2 py-1 text-xs disabled:opacity-40 flex items-center gap-1"
                          title="英雄 -> 城堡"
                        >
                          <ArrowRight className="w-3 h-3" />
                        </button>

                        {isSelected && (
                          <div className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
                            <input
                              type="number"
                              min={1}
                              value={transferCount}
                              onChange={e => setTransferCount(Math.max(1, parseInt(e.target.value) || 1))}
                              className="w-14 bg-stone-800 text-medieval-parchment text-xs px-1 py-1 rounded border border-medieval-gold/30"
                            />
                          </div>
                        )}

                        <button
                          onClick={(e) => {
                            e.stopPropagation()
                            setSelectedUnit(unitType)
                            transferUnits(heroId, castleId, unitType, Math.max(maxTransfer, 1), 'toHero')
                          }}
                          disabled={castleCount === 0}
                          className="medieval-button px-2 py-1 text-xs disabled:opacity-40 flex items-center gap-1"
                          title="城堡 -> 英雄"
                        >
                          <ArrowLeft className="w-3 h-3" />
                        </button>
                      </div>

                      {/* 城堡方数量 */}
                      <div className="flex items-center gap-2 flex-1 justify-end">
                        <div className="text-right">
                          <div className="text-medieval-parchment font-bold text-sm">驻军</div>
                          <div className="flex items-center justify-end gap-1 text-xs text-yellow-300">
                            <span>{castleCount}</span>
                            <span>🏰</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {isSelected && (
                      <div className="mt-2 pt-2 border-t border-medieval-gold/20 flex items-center gap-2">
                        <span className="text-xs text-medieval-parchment/70">转移数量:</span>
                        <input
                          type="range"
                          min={1}
                          max={Math.max(getHeroCount(unitType), getCastleCount(unitType), 1)}
                          value={transferCount}
                          onChange={e => setTransferCount(parseInt(e.target.value))}
                          className="flex-1"
                        />
                        <button
                          onClick={(e) => {
                            e.stopPropagation()
                            handleTransfer('toCastle')
                          }}
                          disabled={getHeroCount(unitType) < transferCount}
                          className="medieval-button px-2 py-1 text-xs disabled:opacity-40"
                        >
                          存入城堡
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation()
                            handleTransfer('toHero')
                          }}
                          disabled={getCastleCount(unitType) < transferCount}
                          className="medieval-button px-2 py-1 text-xs disabled:opacity-40"
                        >
                          带走
                        </button>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* Footer 提示 */}
        <div className="p-3 border-t border-medieval-gold/30 text-xs text-medieval-parchment/60 text-center">
          点击兵种选择后可设置转移数量；箭头按钮为快速转移1个
        </div>
      </div>
    </div>
  )
}
