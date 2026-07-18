import { useBattleStore } from '../../stores/battleStore'
import { useGameStore } from '../../stores/gameStore'
import { UNIT_CONFIGS, getAttackRange, getUnitUpgradeLevel } from '../../game/config/units'
import { SKILL_CONFIGS } from '../../game/config/skills'
import { Clock, Shield, SkipForward, Flag, Bot, Hand, Backpack as BackpackIcon } from 'lucide-react'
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
  const autoBattle = useBattleStore(s => s.autoBattle)
  const toggleAutoBattle = useBattleStore(s => s.toggleAutoBattle)
  const pendingActiveSkill = useBattleStore(s => s.pendingActiveSkill)
  const beginActiveSkillTargeting = useBattleStore(s => s.beginActiveSkillTargeting)
  const cancelActiveSkillTargeting = useBattleStore(s => s.cancelActiveSkillTargeting)
  const showBattleBackpack = useBattleStore(s => s.showBattleBackpack)
  const setShowBattleBackpack = useBattleStore(s => s.setShowBattleBackpack)
  const usePotionInBattle = useBattleStore(s => s.usePotionInBattle)
  const attemptRetreat = useBattleStore(s => s.attemptRetreat)
  const heroes = useGameStore(s => s.heroes)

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

  // 战斗日志：正序显示（最新在底部），新日志自动滚到底部
  const logRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight
    }
  }, [logs])

  // 主动技能列表：仅玩家英雄显示，从 gameStore 的英雄数据读取已学主动技能
  const heroData = isPlayerHero && currentUnit?.heroId
    ? heroes.find(h => h.id === currentUnit.heroId)
    : null
  const activeSkills = heroData
    ? (heroData.skills || []).filter(s => SKILL_CONFIGS[s.id]?.type === 'active' && s.level >= 1)
    : []
  // 当前玩家英雄身上的药水（用于战斗背包）
  const heroPotions = heroData ? (heroData.potions || []) : []

  return (
    <div className="h-40 bg-gradient-to-b from-stone-900 to-medieval-dark border-t-2 border-medieval-gold flex">
      {/* 左：当前单位信息栏（去掉旧"技能"按钮，缩窄到 w-56） */}
      <div className="w-56 flex-shrink-0 p-2 border-r border-medieval-gold/30 flex flex-col">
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

      {/* 主动技能 / 战斗背包面板：位于战斗日志与右侧操作按钮之间，同一行展示 */}
      <div className="w-52 flex-shrink-0 p-2 border-r border-medieval-gold/30 flex flex-col">
        <div className="flex items-center justify-between mb-1 flex-shrink-0">
          {/* 标签切换：技能 / 背包 */}
          <div className="flex items-center gap-1">
            <button
              onClick={() => setShowBattleBackpack(false)}
              className={`text-[10px] font-medieval px-1.5 py-0.5 rounded transition-colors ${
                !showBattleBackpack
                  ? 'bg-purple-900/60 text-purple-200 border border-purple-500/50'
                  : 'text-medieval-parchment/50 hover:text-medieval-parchment border border-transparent'
              }`}
            >
              主动技能
            </button>
            <button
              onClick={() => setShowBattleBackpack(true)}
              disabled={!isPlayerHero}
              className={`text-[10px] font-medieval px-1.5 py-0.5 rounded transition-colors flex items-center gap-0.5 ${
                showBattleBackpack
                  ? 'bg-amber-900/60 text-amber-200 border border-amber-500/50'
                  : 'text-medieval-parchment/50 hover:text-medieval-parchment border border-transparent disabled:opacity-30'
              }`}
              title={isPlayerHero ? '打开背包使用药水' : '仅玩家英雄可使用'}
            >
              <BackpackIcon className="w-2.5 h-2.5" />
              背包
              {isPlayerHero && heroPotions.length > 0 && (
                <span className="ml-0.5 text-[9px] bg-amber-500/40 text-amber-100 rounded-full px-1 leading-tight">
                  {heroPotions.length}
                </span>
              )}
            </button>
          </div>
          {pendingActiveSkill && (
            <button
              onClick={cancelActiveSkillTargeting}
              className="text-[10px] text-red-300 hover:text-red-200 border border-red-500/40 rounded px-1"
            >
              取消
            </button>
          )}
        </div>

        {/* 内容区：根据 showBattleBackpack 切换显示技能或药水 */}
        {showBattleBackpack ? (
          // ===== 战斗背包：药水列表（琥珀色配色，与技能紫色区分） =====
          !isPlayerHero ? (
            <div className="flex-1 flex items-center justify-center text-[10px] text-medieval-parchment/40 text-center px-2">
              {isHero ? '敌方英雄回合' : '非英雄单位'}
            </div>
          ) : heroPotions.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-[10px] text-medieval-parchment/40 text-center px-2">
              背包空空如也
            </div>
          ) : (
            <div className="flex-1 grid grid-cols-2 gap-1 overflow-y-auto">
              {heroPotions.map(potion => {
                // 判断药水是否对当前战斗有意义（temp_action 在战斗中无效但仍可使用消耗）
                const isTempAction = potion.type === 'temp_action'
                return (
                  <button
                    key={potion.id}
                    onClick={() => currentUnit && usePotionInBattle(currentUnit.id, potion.id)}
                    className={`relative rounded border-2 p-1 text-left transition-all ${
                      isTempAction
                        ? 'border-stone-500 bg-stone-800/50 opacity-60'
                        : 'border-amber-500 bg-gradient-to-b from-amber-700 to-amber-900 hover:from-amber-600'
                    }`}
                    title={`${potion.name}\n${potion.description || ''}${isTempAction ? '\n（战斗中无效）' : ''}`}
                  >
                    <div className="flex items-center gap-1">
                      <span className="text-base leading-none">{potion.icon || '🧪'}</span>
                      <div className="flex-1 min-w-0">
                        <div className="text-[10px] font-bold text-amber-100 truncate">{potion.name}</div>
                        <div className="text-[9px] text-amber-300/70">
                          {potion.type === 'heal_hp' ? `+${potion.value}血`
                            : potion.type === 'heal_mana' ? `+${potion.value}蓝`
                            : potion.type === 'buff_attack' ? `+${potion.value}攻`
                            : potion.type === 'buff_defense' ? `+${potion.value}防`
                            : `+${potion.value}行动`}
                        </div>
                      </div>
                    </div>
                  </button>
                )
              })}
            </div>
          )
        ) : (
          // ===== 主动技能列表（紫色配色） =====
          !isPlayerHero ? (
            <div className="flex-1 flex items-center justify-center text-[10px] text-medieval-parchment/40 text-center px-2">
              {isHero ? '敌方英雄回合' : '非英雄单位'}
            </div>
          ) : activeSkills.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-[10px] text-medieval-parchment/40 text-center px-2">
              尚未学习主动技能
            </div>
          ) : (
            <div className="flex-1 grid grid-cols-2 gap-1 overflow-y-auto">
              {activeSkills.map(skill => {
                const skillConfig = SKILL_CONFIGS[skill.id]
                if (!skillConfig) return null
                const cd = currentUnit?.skillCooldowns?.[skill.id] || 0
                const mana = currentUnit?.mana || 0
                const manaCost = skillConfig.manaCost || 0
                const canCast = !currentUnit?.hasAttacked && mana >= manaCost && cd === 0
                const isSelecting = pendingActiveSkill?.skillId === skill.id
                return (
                  <button
                    key={skill.id}
                    disabled={!canCast}
                    onClick={() => currentUnit && beginActiveSkillTargeting(currentUnit.id, skill.id)}
                    className={`relative rounded border-2 p-1 text-left transition-all ${
                      isSelecting
                        ? 'border-cyan-400 bg-cyan-900/60'
                        : canCast
                        ? 'border-purple-500 bg-gradient-to-b from-purple-700 to-purple-900 hover:from-purple-600'
                        : 'border-stone-600 bg-stone-800/50 opacity-50 cursor-not-allowed'
                    }`}
                    title={`${skillConfig.name} · 法力 ${manaCost} · CD ${skillConfig.cd}回合\n${skillConfig.effect(skill.level)}`}
                  >
                    <div className="flex items-center gap-1">
                      <span className="text-base leading-none">{skillConfig.icon}</span>
                      <div className="flex-1 min-w-0">
                        <div className="text-[10px] font-bold text-purple-100 truncate">{skillConfig.name}</div>
                        <div className="text-[9px] text-purple-300/70">Lv.{skill.level}</div>
                      </div>
                    </div>
                    <div className="flex items-center justify-between mt-0.5 text-[9px]">
                      <span className="text-blue-300">💧{manaCost}</span>
                      {cd > 0 ? (
                        <span className="text-red-300 font-bold">CD {cd}</span>
                      ) : (
                        <span className="text-stone-400">CD {skillConfig.cd}</span>
                      )}
                    </div>
                  </button>
                )
              })}
            </div>
          )
        )}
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
            '撤退有一定概率失败，敌人距离越近失败率越高（最高 80%）。\n撤退失败将立即结束我方回合，轮到敌人行动。\n撤退成功后英雄保留，但会随机损失一部分士兵和生命值。\n\n确定要尝试撤退吗？',
            () => attemptRetreat(),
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
