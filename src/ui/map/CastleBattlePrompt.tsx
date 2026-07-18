import { useGameStore } from '../../stores/gameStore'

/**
 * 城堡战斗选择弹窗
 * 玩家英雄攻击敌方城堡时弹出，让玩家选择抢夺（raid）或攻城（siege）
 * - 抢夺：野战模式，全灭驻军即可获得城堡金库，不占领城堡
 * - 攻城：攻城模式，破坏城门 + 全灭守军占领城堡，无金币奖励
 */
export function CastleBattlePrompt() {
  const castleBattlePrompt = useGameStore(s => s.castleBattlePrompt)
  const resolveCastleBattle = useGameStore(s => s.resolveCastleBattle)
  const setCastleBattlePrompt = useGameStore(s => s.setCastleBattlePrompt)
  const castles = useGameStore(s => s.castles)

  if (!castleBattlePrompt) return null
  const castle = castles.find(c => c.id === castleBattlePrompt.castleId)
  if (!castle) return null

  // 驻军总兵力
  const garrisonCount = castle.garrison.slots.reduce((s, slot) => s + slot.count, 0)

  return (
    <div className="absolute inset-0 bg-black/70 flex items-center justify-center z-50">
      <div className="bg-gradient-to-b from-stone-800 to-medieval-dark medieval-border rounded-lg p-6 w-[480px] shadow-2xl">
        {/* Header */}
        <div className="flex items-center gap-3 mb-4">
          <span className="text-3xl">🏰</span>
          <div>
            <h2 className="text-lg font-medieval text-medieval-gold">进攻 {castle.name}</h2>
            <div className="text-xs text-medieval-parchment/70">
              驻军 {garrisonCount} 人 · 城墙 {castle.wallHp}/{castle.maxWallHp} HP · 金库 {castle.gold} 金币
            </div>
          </div>
        </div>

        <p className="text-sm text-medieval-parchment/80 mb-4">选择进攻方式：</p>

        {/* 两个选项 */}
        <div className="grid grid-cols-2 gap-3 mb-3">
          {/* 抢夺 */}
          <button
            onClick={() => resolveCastleBattle('raid')}
            className="bg-yellow-900/30 hover:bg-yellow-900/50 border border-yellow-500/40 rounded-lg p-3 text-left transition-colors group"
          >
            <div className="flex items-center gap-2 mb-2">
              <span className="text-2xl">💰</span>
              <div className="font-bold text-yellow-300">抢夺</div>
            </div>
            <div className="text-[11px] text-medieval-parchment/70 leading-relaxed">
              野战模式，全灭对方驻军即可获得城堡金库（{castle.gold} 金币），不占领城堡、不破坏城墙
            </div>
          </button>

          {/* 攻城 */}
          <button
            onClick={() => resolveCastleBattle('siege')}
            className="bg-red-900/30 hover:bg-red-900/50 border border-red-500/40 rounded-lg p-3 text-left transition-colors group"
          >
            <div className="flex items-center gap-2 mb-2">
              <span className="text-2xl">⚔️</span>
              <div className="font-bold text-red-300">攻城</div>
            </div>
            <div className="text-[11px] text-medieval-parchment/70 leading-relaxed">
              攻城模式，破坏城门 + 全灭守军占领城堡，无金币奖励但永久获得城堡
            </div>
          </button>
        </div>

        {/* 取消按钮 */}
        <button
          onClick={() => setCastleBattlePrompt(null)}
          className="w-full py-1.5 text-xs text-medieval-parchment/60 hover:text-medieval-parchment border border-medieval-gold/20 rounded hover:border-medieval-gold/40 transition-colors"
        >
          取消进攻
        </button>
      </div>
    </div>
  )
}
