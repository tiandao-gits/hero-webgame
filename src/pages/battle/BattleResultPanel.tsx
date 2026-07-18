import { useGameStore } from '../../stores/gameStore'

interface BattleResultPanelProps {
  result: 'victory' | 'defeat' | 'draw' | 'retreat' | null
  returningToMap: boolean
  onExit: () => void
}

const resultText = {
  victory: { title: '胜利！', color: 'text-green-400', description: '你击败了敌人，获得以下战利品：' },
  draw: { title: '和局', color: 'text-yellow-400', description: '战斗达到回合上限，双方不分胜负，撤退休整。' },
  retreat: { title: '已撤退', color: 'text-orange-400', description: '你已从战斗中撤退，部分士兵和生命值在撤退中损失。' },
  defeat: { title: '失败...', color: 'text-red-400', description: '英雄阵亡，部队已转移至最近的城堡...' }
}

export function BattleResultPanel({ result, returningToMap, onExit }: BattleResultPanelProps) {
  const battleRewards = useGameStore(state => state.battleRewards)
  if (!result) return null
  const content = resultText[result]
  const rewards = result === 'victory' ? battleRewards : null

  return (
    <div className="absolute inset-0 bg-black/70 flex items-center justify-center z-50">
      <div className="bg-gradient-to-b from-stone-800 to-medieval-dark medieval-border rounded-lg p-6 text-center w-[380px]">
        <h2 className={`text-4xl font-medieval font-bold mb-2 ${content.color}`}>{content.title}</h2>
        <p className="text-medieval-parchment/80 mb-4 text-sm">{content.description}</p>
        {rewards && (
          <div className="bg-stone-900/60 rounded-lg border border-medieval-gold/40 p-3 mb-4 space-y-2 text-left">
            {rewards.levelUp && (
              <div className="bg-gradient-to-r from-yellow-900/60 to-amber-900/60 rounded p-2 border border-yellow-500/60 text-center text-yellow-300 font-bold text-sm">
                ⭐ 英雄升级！达到 Lv.{rewards.newLevel}
              </div>
            )}
            {rewards.bossKilled && (
              <div className="bg-gradient-to-r from-red-900/60 to-purple-900/60 rounded p-2 border border-red-500/60 text-center text-red-300 font-bold text-sm">
                🏆 击杀了终极 Boss！
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <RewardValue icon="✨" label="经验" value={rewards.exp} />
              <RewardValue icon="💰" label="金币" value={rewards.gold} />
            </div>
            {rewards.items.length > 0 ? (
              <div className="bg-stone-800/60 rounded p-2">
                <div className="text-[10px] text-medieval-parchment/60 mb-1">战利品装备</div>
                {rewards.items.map((item, index) => (
                  <div key={`${item.name}_${index}`} className="flex items-center gap-2 text-sm text-medieval-parchment">
                    <span>{item.icon}</span><span>{item.name}</span>
                  </div>
                ))}
              </div>
            ) : !rewards.levelUp && !rewards.bossKilled ? (
              <div className="text-center text-medieval-parchment/50 text-xs py-1">本次战斗未掉落物品</div>
            ) : null}
          </div>
        )}
        <button onClick={onExit} disabled={returningToMap} className="medieval-button text-lg px-8 py-3 w-full">
          {returningToMap ? '正在返回地图…' : '返回地图'}
        </button>
      </div>
    </div>
  )
}

function RewardValue({ icon, label, value }: { icon: string; label: string; value: number }) {
  return (
    <div className="bg-stone-800/60 rounded p-2 flex items-center gap-2">
      <span className="text-xl">{icon}</span>
      <div><div className="text-[10px] text-medieval-parchment/60">{label}</div><div className="text-yellow-400 font-bold text-sm">+{value}</div></div>
    </div>
  )
}
