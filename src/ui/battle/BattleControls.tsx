import { useBattleStore } from '../../stores/battleStore'
import { UNIT_CONFIGS, getAttackRange, getUnitUpgradeLevel } from '../../game/config/units'
import { Clock, Shield, SkipForward, Sparkles, Flag, Bot, Hand } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { ui } from '../../stores/uiStore'

export function BattleControls() {
  // 细粒度 selector
  const selectedUnit = useBattleStore(s => s.selectedUnit)
  const units = useBattleStore(s => s.units)
  const logs = useBattleStore(s => s.logs)
  const aiThinking = useBattleStore(s => s.aiThinking)
  const battlePhase = useBattleStore(s => s.battlePhase)
  const waitUnit = useBattleStore(s => s.waitUnit)
  const defendUnit = useBattleStore(s => s.defendUnit)
  const endPlayerTurn = useBattleStore(s => s.endPlayerTurn)
  const castHeroSkill = useBattleStore(s => s.castHeroSkill)
  const autoBattle = useBattleStore(s => s.autoBattle)
  const toggleAutoBattle = useBattleStore(s => s.toggleAutoBattle)

  const currentUnit = units.find(u => u.id === selectedUnit)
  const config = currentUnit ? UNIT_CONFIGS[currentUnit.unitType] : null
  const isPlayerTurn = currentUnit?.side === 'player' && battlePhase === 'combat' && !aiThinking
  const canWait = isPlayerTurn && currentUnit && !currentUnit.hasMoved && !currentUnit.hasAttacked
  const canDefend = isPlayerTurn && currentUnit && !currentUnit.hasAttacked

  // 英雄单位特殊处理
  const isHero = !!currentUnit?.isHero
  const isPlayerHero = isPlayerTurn && isHero
  const upgradeLevel = !isHero && currentUnit ? getUnitUpgradeLevel(currentUnit.unitType) : 0
  const levelColor = upgradeLevel >= 3 ? 'text-orange-400' : upgradeLevel >= 2 ? 'text-purple-400' : 'text-medieval-parchment'
  // 英雄技能：玩家英雄 + 未攻击 + 法力≥5
  const canCastHeroSkill = isPlayerHero && !currentUnit?.hasAttacked && (currentUnit?.mana || 0) >= 5
  // 找到英雄技能可达的敌方目标（范围4格内）
  const heroSkillTargets = isPlayerHero && currentUnit
    ? units.filter(u =>
        u.side === 'enemy' &&
        Math.abs(u.position.x - currentUnit.position.x) +
        Math.abs(u.position.y - currentUnit.position.y) <= 4
      )
    : []
  const hasHeroSkillTarget = heroSkillTargets.length > 0

  // 施放英雄技能：选择距离最近且血量最高的敌方目标
  const handleCastHeroSkill = () => {
    if (!currentUnit || !canCastHeroSkill || heroSkillTargets.length === 0) return
    // 优先攻击血量最高的目标，最大化 AoE 伤害
    const target = [...heroSkillTargets].sort((a, b) => b.currentHp - a.currentHp)[0]
    castHeroSkill(currentUnit.id, target.id)
  }

  // 战斗日志：正序显示（最新在底部），新日志自动滚到底部
  const logRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight
    }
  }, [logs])

  return (
    <div className="h-40 bg-gradient-to-b from-stone-900 to-medieval-dark border-t-2 border-medieval-gold flex">
      {/* 左：当前单位信息栏 */}
      <div className="w-64 flex-shrink-0 p-2 border-r border-medieval-gold/30 flex flex-col">
        <div className="text-medieval-gold font-medieval text-xs mb-1">当前单位</div>
        {currentUnit ? (
          <div className="flex-1 flex flex-col justify-center">
            <div className="flex items-center gap-2">
              <span className="text-2xl">{isHero ? '🦸' : (config?.icon || '⚔️')}</span>
              <div className="flex-1 min-w-0">
                <div className={`text-xs font-bold truncate ${levelColor}`}>
                  {isHero ? '英雄' : (config?.name || currentUnit.unitType)}
                </div>
                <div className="text-[10px] text-medieval-parchment/60">
                  {isHero
                    ? `英雄 · 法力 ${currentUnit.mana || 0}/${currentUnit.maxMana || 0}`
                    : `数量 ${currentUnit.count} · 速度 ${currentUnit.speed}`}
                </div>
              </div>
              <span className={`text-[10px] px-1.5 py-0.5 rounded ${
                currentUnit.side === 'player'
                  ? 'bg-blue-900/60 text-blue-200'
                  : 'bg-red-900/60 text-red-200'
              }`}>
                {currentUnit.side === 'player' ? '我方' : '敌方'}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1 mt-1.5 text-[10px] text-center">
              <div className="bg-stone-900/60 rounded py-0.5">
                <div className="text-red-300">攻</div>
                <div className="text-medieval-parchment font-bold">{currentUnit.attack}</div>
              </div>
              <div className="bg-stone-900/60 rounded py-0.5">
                <div className="text-blue-300">防</div>
                <div className="text-medieval-parchment font-bold">{currentUnit.defense}</div>
              </div>
              <div className="bg-stone-900/60 rounded py-0.5">
                <div className="text-yellow-300">射</div>
                <div className="text-medieval-parchment font-bold">
                  {isHero ? '2格' : `${getAttackRange(currentUnit.unitType)}格`}
                </div>
              </div>
              <div className="bg-stone-900/60 rounded py-0.5">
                <div className="text-green-300">{isHero ? '血' : '血'}</div>
                <div className="text-medieval-parchment font-bold">{currentUnit.currentHp}</div>
              </div>
            </div>
            <div className="mt-1.5 flex gap-1 text-[10px]">
              <span className={`flex-1 text-center py-0.5 rounded ${
                currentUnit.hasMoved ? 'bg-stone-700/50 text-medieval-parchment/40' : 'bg-green-900/40 text-green-300'
              }`}>
                {currentUnit.hasMoved ? '已移动' : '可移动'}
              </span>
              <span className={`flex-1 text-center py-0.5 rounded ${
                currentUnit.hasAttacked ? 'bg-stone-700/50 text-medieval-parchment/40' : 'bg-red-900/40 text-red-300'
              }`}>
                {currentUnit.hasAttacked ? '已攻击' : '可攻击'}
              </span>
            </div>
            {isPlayerHero && canCastHeroSkill && (
              <button
                onClick={handleCastHeroSkill}
                disabled={!hasHeroSkillTarget}
                className="mt-2 w-full bg-gradient-to-b from-purple-600 to-purple-900 text-purple-100 rounded border-2 border-purple-500 py-1.5 text-xs flex items-center justify-center gap-1 hover:from-purple-500 hover:to-purple-800 transition-all disabled:opacity-40"
                title={`英雄技能：消耗5法力，对目标及相邻敌人造成AoE伤害（剩余法力 ${currentUnit?.mana || 0}）`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                技能
              </button>
            )}
          </div>
        ) : (
          <div className="flex-1 flex items-center justify-center text-xs text-medieval-parchment/50">无当前单位</div>
        )}
      </div>

      {/* 中：战斗日志（正序显示，最新在底部，自动滚动到底） */}
      <div className="flex-1 min-w-0 p-2 border-r border-medieval-gold/30 flex flex-col">
        <div className="text-medieval-gold font-medieval text-xs mb-1 flex-shrink-0">战斗日志</div>
        <div ref={logRef} className="flex-1 overflow-y-auto pr-1">
          <div className="space-y-0.5">
            {logs.length === 0 ? (
              <div className="text-[10px] text-medieval-parchment/50 text-center py-2">暂无</div>
            ) : (
              logs.slice(-30).map(log => (
                <div
                  key={log.id}
                  className={`text-[10px] leading-relaxed ${
                    log.side === 'player' ? 'text-blue-200'
                    : log.side === 'enemy' ? 'text-red-200'
                    : 'text-medieval-gold'
                  }`}
                >
                  · {log.message}
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* 右：操作按钮（纵向排列，固定宽度） */}
      <div className="w-44 flex-shrink-0 p-2 flex flex-col gap-1.5 justify-center">
        {/* 自动/手动切换开关 */}
        <button
          onClick={toggleAutoBattle}
          className={`w-full flex items-center justify-center gap-1.5 py-1.5 text-xs rounded border-2 transition-all ${
            autoBattle
              ? 'bg-gradient-to-b from-green-600 to-green-900 border-green-500 text-green-100'
              : 'bg-gradient-to-b from-stone-600 to-stone-800 border-stone-500 text-stone-200'
          }`}
          title={autoBattle ? '当前：自动战斗（点击切回手动）' : '当前：手动战斗（点击切自动）'}
        >
          {autoBattle ? <Bot className="w-3.5 h-3.5" /> : <Hand className="w-3.5 h-3.5" />}
          {autoBattle ? '自动' : '手动'}
        </button>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            onClick={waitUnit}
            disabled={!canWait}
            className="medieval-button flex items-center justify-center gap-1 py-1.5 text-xs !px-1 whitespace-nowrap disabled:opacity-40"
            title="推迟到本轮最后行动"
          >
            <Clock className="w-3.5 h-3.5" />
            等待
          </button>
          <button
            onClick={defendUnit}
            disabled={!canDefend}
            className="medieval-button flex items-center justify-center gap-1 py-1.5 text-xs !px-1 whitespace-nowrap disabled:opacity-40"
            title="本回合不再行动"
          >
            <Shield className="w-3.5 h-3.5" />
            防御
          </button>
        </div>
        <button
          onClick={endPlayerTurn}
          disabled={!isPlayerTurn}
          className="w-full bg-gradient-to-b from-amber-600 to-amber-900 text-amber-100 rounded border-2 border-amber-500 py-1.5 text-xs flex items-center justify-center gap-1 hover:from-amber-500 hover:to-amber-800 transition-all disabled:opacity-40"
          title="所有我方单位保持原状，直接轮到敌方行动"
        >
          <SkipForward className="w-3.5 h-3.5" />
          结束回合
        </button>
        <button
          onClick={() => ui.confirm(
            '确认撤退？',
            '撤退后英雄保留，但会随机损失一部分士兵和生命值。确定要撤退吗？',
            () => useBattleStore.getState().endBattle('retreat'),
            { confirmText: '撤退', cancelText: '取消' }
          )}
          className="w-full bg-gradient-to-b from-red-700 to-red-900 text-red-100 rounded border-2 border-red-600 py-1.5 text-xs flex items-center justify-center gap-1 hover:from-red-600 hover:to-red-800 transition-all"
        >
          <Flag className="w-3.5 h-3.5" />
          撤退
        </button>
      </div>
    </div>
  )
}
