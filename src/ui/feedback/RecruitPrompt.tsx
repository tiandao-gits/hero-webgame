import { useGameStore } from '../../stores/gameStore'
import { UNIT_CONFIGS } from '../../game/config/units'
import { Check, X } from 'lucide-react'

export function RecruitPrompt() {
  const { recruitPrompt, acceptRecruit, rejectRecruit } = useGameStore()

  if (!recruitPrompt) return null

  const army = recruitPrompt.army
  const totalCount = army.reduce((sum, slot) => sum + slot.count, 0)
  const primarySlot = army[0]
  const primaryConfig = UNIT_CONFIGS[primarySlot?.unitType]
  const primaryName = primaryConfig?.name || primarySlot?.unitType || '未知兵种'
  const armyDesc = army.map(slot => `${UNIT_CONFIGS[slot.unitType]?.name || slot.unitType}×${slot.count}`).join('、')

  return (
    <div className="absolute inset-0 bg-black/70 flex items-center justify-center z-[60]">
      <div className="bg-gradient-to-b from-stone-800 to-medieval-dark medieval-border rounded-lg w-[420px] max-w-[90vw] p-5">
        {/* Header */}
        <div className="flex items-center gap-3 mb-4">
          <div className="w-14 h-14 rounded-full bg-gradient-to-br from-medieval-gold to-amber-700 flex items-center justify-center">
            <span className="text-3xl">{primaryConfig?.icon || '⚔️'}</span>
          </div>
          <div>
            <h2 className="text-lg font-medieval text-medieval-gold">部队归顺</h2>
            <div className="text-xs text-medieval-parchment/70">敌方部队被你的实力折服</div>
          </div>
        </div>

        {/* Content */}
        <div className="bg-stone-900/50 rounded-lg border border-medieval-gold/30 p-3 mb-4">
          <p className="text-sm text-medieval-parchment leading-relaxed">
            <span className="text-medieval-gold font-bold">{primaryName}</span>
            <span className="text-medieval-parchment/80"> ×{totalCount}</span>
            <span className="text-medieval-parchment/70"> 见你军威浩荡，愿归顺麾下效力。</span>
          </p>
          {/* 完整军队编成（混编队伍展示所有兵种） */}
          <div className="mt-2 pt-2 border-t border-medieval-gold/20 text-xs text-medieval-parchment/80">
            <span className="text-medieval-gold/80">编队：</span>
            {armyDesc}
          </div>
        </div>

        {/* Stats（仅展示主兵种属性，避免面板过长） */}
        {primaryConfig && (
          <div className="grid grid-cols-3 gap-2 mb-4 text-xs">
            <div className="bg-stone-900/50 rounded p-2 text-center">
              <div className="text-red-400 font-bold">{primaryConfig.attack}</div>
              <div className="text-medieval-parchment/60">攻击</div>
            </div>
            <div className="bg-stone-900/50 rounded p-2 text-center">
              <div className="text-blue-400 font-bold">{primaryConfig.defense}</div>
              <div className="text-medieval-parchment/60">防御</div>
            </div>
            <div className="bg-stone-900/50 rounded p-2 text-center">
              <div className="text-green-400 font-bold">{primaryConfig.hp}</div>
              <div className="text-medieval-parchment/60">生命</div>
            </div>
          </div>
        )}

        {/* Actions */}
        <div className="flex gap-3">
          <button
            onClick={acceptRecruit}
            className="medieval-button flex-1 py-2 text-sm flex items-center justify-center gap-2"
          >
            <Check className="w-4 h-4" />
            接纳归顺
          </button>
          <button
            onClick={rejectRecruit}
            className="bg-gradient-to-b from-red-700 to-red-900 text-red-100 rounded border-2 border-red-600 flex-1 py-2 text-sm flex items-center justify-center gap-2 hover:from-red-600 hover:to-red-800"
          >
            <X className="w-4 h-4" />
            拒绝并战斗
          </button>
        </div>
      </div>
    </div>
  )
}
