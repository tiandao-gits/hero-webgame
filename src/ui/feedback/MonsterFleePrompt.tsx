import { useGameStore } from '../../stores/gameStore'
import { Coins, Package, X } from 'lucide-react'

export function MonsterFleePrompt() {
  const { fleeLootPrompt, dismissFleeLoot } = useGameStore()

  if (!fleeLootPrompt) return null

  return (
    <div className="absolute inset-0 bg-black/70 flex items-center justify-center z-[60]">
      <div className="bg-gradient-to-b from-stone-800 to-medieval-dark medieval-border rounded-lg w-[400px] max-w-[90vw] p-5">
        {/* Header */}
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-3">
            <div className="w-14 h-14 rounded-full bg-gradient-to-br from-stone-500 to-stone-700 flex items-center justify-center">
              <span className="text-3xl">🏃</span>
            </div>
            <div>
              <h2 className="text-lg font-medieval text-medieval-gold">怪物逃窜</h2>
              <div className="text-xs text-medieval-parchment/70">敌军畏惧你的实力，落荒而逃</div>
            </div>
          </div>
          <button onClick={dismissFleeLoot} className="text-medieval-parchment/60 hover:text-medieval-gold">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="bg-stone-900/50 rounded-lg border border-medieval-gold/30 p-3 mb-4">
          <p className="text-sm text-medieval-parchment leading-relaxed">
            <span className="text-medieval-parchment/80">{fleeLootPrompt.armyDesc}</span>
            <span className="text-medieval-parchment/70"> 见你军威浩荡，不敢交锋，仓皇逃窜。逃跑时慌不择路，遗落了如下战利品：</span>
          </p>
        </div>

        {/* Loot */}
        <div className="space-y-2 mb-4">
          {/* Gold */}
          <div className="bg-stone-900/50 rounded-lg border border-yellow-600/30 p-3 flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-yellow-600/20 flex items-center justify-center">
              <Coins className="w-5 h-5 text-yellow-400" />
            </div>
            <div>
              <div className="text-sm text-medieval-parchment font-bold">{fleeLootPrompt.gold} 金币</div>
              <div className="text-xs text-medieval-parchment/60">已加入国库</div>
            </div>
          </div>

          {/* Item */}
          {fleeLootPrompt.item && (
            <div className="bg-stone-900/50 rounded-lg border border-medieval-gold/30 p-3 flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-medieval-gold/20 flex items-center justify-center">
                <span className="text-xl">{fleeLootPrompt.item.icon}</span>
              </div>
              <div>
                <div className="text-sm text-medieval-parchment font-bold">{fleeLootPrompt.item.name}</div>
                <div className="text-xs text-medieval-parchment/60">已放入背包</div>
              </div>
            </div>
          )}

          {/* No item fallback */}
          {!fleeLootPrompt.item && (
            <div className="bg-stone-900/30 rounded-lg border border-stone-700/30 p-3 flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-stone-700/30 flex items-center justify-center">
                <Package className="w-5 h-5 text-stone-500" />
              </div>
              <div>
                <div className="text-sm text-medieval-parchment/50">未遗落装备</div>
                <div className="text-xs text-medieval-parchment/40">逃得太快，只掉了金币</div>
              </div>
            </div>
          )}
        </div>

        {/* Action */}
        <button
          onClick={dismissFleeLoot}
          className="medieval-button w-full py-2 text-sm flex items-center justify-center gap-2"
        >
          收取战利品
        </button>
      </div>
    </div>
  )
}
