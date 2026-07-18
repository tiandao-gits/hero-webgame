import { AnimatePresence, motion } from 'framer-motion'
import { useBattleStore } from '../stores/battleStore'
import { BattleControls } from '../ui/battle/BattleControls'
import { BattleGrid } from '../ui/battle/BattleGrid'
import { BattleInfoBar } from '../ui/battle/BattleInfoBar'
import { GameLoadingOverlay } from '../ui/feedback/GameLoadingOverlay'
import { BattleResultPanel } from './battle/BattleResultPanel'
import { useBattleSession } from './battle/useBattleSession'

export default function BattlePage() {
  const battlePhase = useBattleStore(state => state.battlePhase)
  const result = useBattleStore(state => state.result)
  const currentTurn = useBattleStore(state => state.currentTurn)
  const maxTurns = useBattleStore(state => state.maxTurns)
  const units = useBattleStore(state => state.units)
  const selectedUnit = useBattleStore(state => state.selectedUnit)
  const aiThinking = useBattleStore(state => state.aiThinking)
  const { returningToMap, exitBattle } = useBattleSession()
  const currentUnit = units.find(unit => unit.id === selectedUnit)
  const isEnemyTurn = currentUnit?.side === 'enemy' && battlePhase === 'combat'

  return (
    <div className="relative w-full h-full flex flex-col bg-gradient-to-b from-stone-900 to-stone-950 overflow-hidden">
      <div className="flex-shrink-0 bg-medieval-dark border-b-2 border-medieval-gold flex items-center px-4 h-9">
        <h2 className="text-medieval-gold font-medieval text-base">战斗</h2>
        <div className="ml-4 text-medieval-parchment text-sm">
          回合: <span className="text-yellow-400 font-bold">{currentTurn}</span> / {maxTurns}
        </div>
      </div>
      <div className="flex-shrink-0"><BattleInfoBar /></div>
      <div className="flex-1 relative overflow-hidden">
        <BattleGrid />
        <AnimatePresence>
          {isEnemyTurn && (
            <motion.div
              className="absolute top-3 left-1/2 -translate-x-1/2 z-30"
              initial={{ opacity: 0, y: -15 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -15 }}
            >
              <div className="flex items-center gap-2 px-4 py-2 rounded-lg bg-red-950/80 border-2 border-red-600/60 shadow-lg backdrop-blur-sm">
                <span>⚔️</span>
                <span className="text-red-200 font-medieval text-sm font-bold tracking-wider">{aiThinking ? '敌方思考中...' : '敌方回合'}</span>
                <motion.span className="w-2 h-2 rounded-full bg-red-400" animate={{ opacity: [0.3, 1, 0.3] }} transition={{ duration: 1, repeat: Infinity }} />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <div className="flex-shrink-0"><BattleControls /></div>
      {battlePhase === 'result' && <BattleResultPanel result={result} returningToMap={returningToMap} onExit={exitBattle} />}
      <GameLoadingOverlay visible={returningToMap} variant="returnMap" />
    </div>
  )
}
