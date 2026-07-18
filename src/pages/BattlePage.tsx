import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { useBattleStore } from '../stores/battleStore'
import { useGameStore } from '../stores/gameStore'
import { calculateEquipmentBonuses } from '../game/config/items'
import { UNIT_CONFIGS } from '../game/config/units'
import { BattleRegion, Position } from '../types/game'
import { BattleGrid } from '../ui/battle/BattleGrid'
import { BattleInfoBar } from '../ui/battle/BattleInfoBar'
import { BattleControls } from '../ui/battle/BattleControls'

// 根据英雄当前地形推导野战区域配色
function deriveBattleRegion(pos: Position): BattleRegion {
  const terrain = useGameStore.getState().terrain
  const t = terrain?.[pos.y]?.[pos.x] || 'grass'
  const map: Record<string, BattleRegion> = {
    grass: 'grass', forest: 'forest', valley: 'grass',
    desert: 'desert', snow: 'snow',
    mountain: 'mountain', stone: 'mountain',
    cave: 'cave', crypt: 'crypt'
  }
  return map[t] || 'grass'
}

export default function BattlePage() {
  const navigate = useNavigate()
  // 细粒度 selector
  const battlePhase = useBattleStore(s => s.battlePhase)
  const result = useBattleStore(s => s.result)
  const initBattle = useBattleStore(s => s.initBattle)
  const currentTurn = useBattleStore(s => s.currentTurn)
  const maxTurns = useBattleStore(s => s.maxTurns)
  const heroes = useGameStore(s => s.heroes)
  const selectedHero = useGameStore(s => s.selectedHero)
  const mapEntities = useGameStore(s => s.mapEntities)
  const dungeons = useGameStore(s => s.dungeons)
  const currentLayer = useGameStore(s => s.currentLayer)
  const currentDungeonId = useGameStore(s => s.currentDungeonId)
  const currentBattleEntityId = useGameStore(s => s.currentBattleEntityId)
  const currentBattleCastleId = useGameStore(s => s.currentBattleCastleId)
  const castleBattleMode = useGameStore(s => s.castleBattleMode)
  const castles = useGameStore(s => s.castles)
  const finishBattle = useGameStore(s => s.finishBattle)
  const battleRewards = useGameStore(s => s.battleRewards)
  const clearBattleRewards = useGameStore(s => s.clearBattleRewards)

  // 敌方回合提示状态
  const units = useBattleStore(s => s.units)
  const selectedUnit = useBattleStore(s => s.selectedUnit)
  const aiThinking = useBattleStore(s => s.aiThinking)
  const currentUnit = units.find(u => u.id === selectedUnit)
  const isEnemyTurn = currentUnit?.side === 'enemy' && battlePhase === 'combat'

  useEffect(() => {
    const hero = heroes.find(h => h.id === selectedHero)
    if (hero) {
      const playerArmy = hero.army.slots.filter(s => s.followingHero)
      // 玩家英雄作为战斗单位参战
      // 计算装备加成（武器攻击+暴击, 护甲防御+HP, 饰品多种属性）
      const equipBonus = calculateEquipmentBonuses(hero.equipment)
      const playerHeroData = {
        id: hero.id,
        name: hero.name,
        level: hero.level,
        hp: hero.hp + equipBonus.hp,
        maxHp: hero.maxHp + equipBonus.hp,
        attack: hero.attributes.attack + equipBonus.attack,
        defense: hero.attributes.defense + equipBonus.defense,
        speed: 8 + equipBonus.speed,
        mana: hero.mana + equipBonus.mana,
        maxMana: hero.maxMana + equipBonus.mana,
        critRate: equipBonus.critRate,
        critDamage: equipBonus.critDamage,
        skills: hero.skills
      }

      // ★ 检测攻城战 vs 野战
      const battleCastle = currentBattleCastleId
        ? castles.find(c => c.id === currentBattleCastleId)
        : null

      if (battleCastle) {
        // ===== 城堡战斗：区分抢夺（野战）vs 攻城（siege） =====
        const enemyArmy = battleCastle.garrison.slots
          .filter(s => s.count > 0)
          .map(s => ({ unitType: s.unitType, count: s.count }))
        if (castleBattleMode === 'raid') {
          // 抢夺：野战模式，无城墙，全灭驻军即胜
          const region = deriveBattleRegion(hero.position)
          initBattle({
            playerArmy,
            enemyArmy: enemyArmy.length > 0 ? enemyArmy : [{ unitType: 'pikeman', count: 5 }],
            playerHero: playerHeroData,
            enemyHero: null,
            battleType: 'field',
            region
          })
        } else {
          // 攻城：siege 模式，含城墙/城门
          initBattle({
            playerArmy,
            enemyArmy: enemyArmy.length > 0 ? enemyArmy : [{ unitType: 'pikeman', count: 5 }],
            playerHero: playerHeroData,
            enemyHero: null,
            battleType: 'siege',
            defenderSide: 'enemy',
            castle: battleCastle
          })
        }
      } else {
        // ===== 野战（原逻辑） =====
        const activeEntities = currentLayer === 'dungeon' && currentDungeonId
          ? (dungeons.find(d => d.id === currentDungeonId)?.entities || [])
          : mapEntities
        const monsterEntity = activeEntities.find(e => e.id === currentBattleEntityId)
        // 中立部落：从 originalArmy 构建敌方部队
        // 普通怪物：保持原 [{ unitType, count }] 结构
        let enemyArmy: { unitType: string; count: number }[]
        if (monsterEntity && monsterEntity.type === 'neutral_tribe') {
          enemyArmy = (monsterEntity.data.originalArmy || []).filter(
            (s: { unitType: string; count: number }) => s.count > 0
          )
          if (enemyArmy.length === 0) {
            // 部落已被攻克（无原始部队），不应进入战斗；兜底给少量守军
            enemyArmy = [{ unitType: 'pikeman', count: 5 }]
          }
        } else if (monsterEntity) {
          enemyArmy = [{ unitType: monsterEntity.data.unitType, count: monsterEntity.data.count }]
        } else {
          enemyArmy = [
            { unitType: 'Goblin', count: 15 },
            { unitType: 'Orc', count: 8 },
            { unitType: 'Wolf', count: 10 }
          ]
        }
        // 检测敌方军队中是否包含 Boss 单位
        const bossUnitTypes = enemyArmy.filter(s => {
          const config = UNIT_CONFIGS[s.unitType]
          return config?.isBoss
        }).map(s => s.unitType)
        const region = deriveBattleRegion(hero.position)
        initBattle({
          playerArmy,
          enemyArmy,
          playerHero: playerHeroData,
          enemyHero: null,
          bossUnitTypes: bossUnitTypes.length > 0 ? bossUnitTypes : undefined,
          battleType: 'field',
          region
        })
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 战斗结束时立即结算（写入 battleRewards / 经验 / 金币 / 装备 / 升级）
  // 这样结算弹窗可以读取 rewards 展示
  const hasFinishedRef = useRef(false)
  useEffect(() => {
    if (battlePhase === 'result' && result && !hasFinishedRef.current) {
      hasFinishedRef.current = true
      finishBattle(result)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [battlePhase, result])

  const handleExitBattle = () => {
    // ★ 同步清理战斗状态，再导航到大地图
    // 修复 bug：原代码用 setTimeout(0) 延迟清理，导致导航过程中出现"空战斗界面"闪烁数秒
    // React 18 会批处理同步状态更新和导航，确保 GamePage 直接渲染而非先闪过空 BattlePage
    clearBattleRewards()
    // 重置 battleStore，避免下次进入时残留 'result' 状态
    useBattleStore.setState({
      battlePhase: 'deploy',
      result: null,
      units: [],
      turnOrder: [],
      selectedUnit: null,
      logs: [],
      aiThinking: false,
      pendingActiveSkill: null,
      playerStalemateRounds: 0,
      showBattleBackpack: false,
    })
    navigate('/game')
  }

  const isVictory = result === 'victory'
  const rewards = isVictory ? battleRewards : null

  return (
    <div className="w-full h-full flex flex-col bg-gradient-to-b from-stone-900 to-stone-950 overflow-hidden">
      {/* 顶部：回合信息（紧凑一行）+ 双方部队血量/状态面板 */}
      <div className="flex-shrink-0 bg-medieval-dark border-b-2 border-medieval-gold flex items-center px-4 h-9">
        <h2 className="text-medieval-gold font-medieval text-base">战斗</h2>
        <div className="ml-4 text-medieval-parchment text-sm">
          回合: <span className="text-yellow-400 font-bold">{currentTurn}</span> / {maxTurns}
        </div>
      </div>

      {/* 血量与状态面板（移到地图最上方） */}
      <div className="flex-shrink-0">
        <BattleInfoBar />
      </div>

      {/* 战斗地图（占据中间全部空间，可拖动） */}
      <div className="flex-1 relative overflow-hidden">
        <BattleGrid />

        {/* 敌方回合提示框（地图上方居中悬浮） */}
        <AnimatePresence>
          {isEnemyTurn && (
            <motion.div
              className="absolute top-3 left-1/2 -translate-x-1/2 z-30"
              initial={{ opacity: 0, y: -15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              transition={{ duration: 0.3, ease: 'easeOut' }}
            >
              <div className="flex items-center gap-2 px-4 py-2 rounded-lg bg-red-950/80 border-2 border-red-600/60 shadow-lg backdrop-blur-sm">
                <span className="text-base">⚔️</span>
                <span className="text-red-200 font-medieval text-sm font-bold tracking-wider">
                  {aiThinking ? '敌方思考中...' : '敌方回合'}
                </span>
                <motion.span
                  className="w-2 h-2 rounded-full bg-red-400"
                  animate={{ opacity: [0.3, 1, 0.3] }}
                  transition={{ duration: 1, repeat: Infinity, ease: 'easeInOut' }}
                />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* 底部：操作面板（固定高度，信息栏 / 战斗日志 / 操作按钮 同行横排） */}
      <div className="flex-shrink-0">
        <BattleControls />
      </div>

      {/* 结果遮罩 + 奖励展示 */}
      {battlePhase === 'result' && (
        <div className="absolute inset-0 bg-black/70 flex items-center justify-center z-50">
          <div className="bg-gradient-to-b from-stone-800 to-medieval-dark medieval-border rounded-lg p-6 text-center w-[380px]">
            <h2 className={`text-4xl font-medieval font-bold mb-2 ${
              result === 'victory' ? 'text-green-400' : result === 'draw' ? 'text-yellow-400' : result === 'retreat' ? 'text-orange-400' : 'text-red-400'
            }`}>
              {result === 'victory' ? '胜利！' : result === 'draw' ? '和局' : result === 'retreat' ? '已撤退' : '失败...'}
            </h2>
            <p className="text-medieval-parchment/80 mb-4 text-sm">
              {result === 'victory'
                ? '你击败了敌人，获得以下战利品：'
                : result === 'draw'
                ? '战斗持续100回合，双方不分胜负，撤退休整。'
                : result === 'retreat'
                ? '你已从战斗中撤退，部分士兵和生命值在撤退中损失。'
                : '英雄阵亡，部队已转移至最近的城堡...'}
            </p>

            {/* 奖励详情（仅胜利且有 rewards 时显示） */}
            {rewards && (
              <div className="bg-stone-900/60 rounded-lg border border-medieval-gold/40 p-3 mb-4 space-y-2 text-left">
                {/* 升级提示（醒目置顶） */}
                {rewards.levelUp && (
                  <div className="bg-gradient-to-r from-yellow-900/60 to-amber-900/60 rounded p-2 border border-yellow-500/60 text-center">
                    <div className="text-yellow-300 font-bold text-sm flex items-center justify-center gap-1">
                      ⭐ 英雄升级！达到 Lv.{rewards.newLevel}
                    </div>
                  </div>
                )}

                {/* Boss 击杀提示 */}
                {rewards.bossKilled && (
                  <div className="bg-gradient-to-r from-red-900/60 to-purple-900/60 rounded p-2 border border-red-500/60 text-center">
                    <div className="text-red-300 font-bold text-sm">
                      🏆 击杀了终极 Boss！
                    </div>
                  </div>
                )}

                {/* 经验 & 金币 */}
                <div className="grid grid-cols-2 gap-2">
                  <div className="bg-stone-800/60 rounded p-2 flex items-center gap-2">
                    <span className="text-xl">✨</span>
                    <div>
                      <div className="text-[10px] text-medieval-parchment/60">经验</div>
                      <div className="text-yellow-400 font-bold text-sm">+{rewards.exp}</div>
                    </div>
                  </div>
                  <div className="bg-stone-800/60 rounded p-2 flex items-center gap-2">
                    <span className="text-xl">💰</span>
                    <div>
                      <div className="text-[10px] text-medieval-parchment/60">金币</div>
                      <div className="text-yellow-400 font-bold text-sm">+{rewards.gold}</div>
                    </div>
                  </div>
                </div>

                {/* 装备掉落 */}
                {rewards.items.length > 0 && (
                  <div className="bg-stone-800/60 rounded p-2">
                    <div className="text-[10px] text-medieval-parchment/60 mb-1">战利品装备</div>
                    <div className="space-y-1">
                      {rewards.items.map((item, idx) => (
                        <div key={idx} className="flex items-center gap-2 text-sm text-medieval-parchment">
                          <span className="text-base">{item.icon}</span>
                          <span>{item.name}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {rewards.items.length === 0 && !rewards.levelUp && !rewards.bossKilled && (
                  <div className="text-center text-medieval-parchment/50 text-xs py-1">
                    本次战斗未掉落物品
                  </div>
                )}
              </div>
            )}

            <button
              onClick={handleExitBattle}
              className="medieval-button text-lg px-8 py-3 w-full"
            >
              返回地图
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
