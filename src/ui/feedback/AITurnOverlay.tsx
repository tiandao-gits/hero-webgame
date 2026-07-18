import { motion, AnimatePresence } from 'framer-motion'
import { useGameStore } from '../../stores/gameStore'

export function AITurnOverlay() {
  const aiTurnActive = useGameStore(s => s.aiTurnActive)
  const notifications = useGameStore(s => s.turnNotifications)
  const factions = useGameStore(s => s.factions)
  const activeOperations = factions
    .filter(faction => !faction.isPlayer)
    .flatMap(faction => (faction.ai?.operations || [])
      .filter(operation => operation.stage !== 'complete')
      .map(operation => ({ faction, operation })))
  const latestIntel = factions
    .filter(faction => !faction.isPlayer)
    .flatMap(faction => (faction.ai?.intelReports || [])
      .filter(report => report.lastSeenTurn > 0)
      .map(report => ({ faction, report })))
    .sort((a, b) => b.report.lastSeenTurn - a.report.lastSeenTurn)
    .slice(0, 3)
  const stageNames = {
    assemble: '集结', march: '行军', attack: '进攻', resupply: '补给', retreat: '撤退', complete: '完成'
  } as const

  return (
    <AnimatePresence>
      {aiTurnActive && (
        <motion.div
          className="absolute inset-0 z-[250] flex flex-col items-center justify-center bg-gradient-to-b from-stone-950/95 via-stone-900/95 to-black/95"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.3, ease: 'easeOut' }}
        >
          {/* 旋转的剑盾图标 */}
          <motion.div
            className="mb-6 flex items-center gap-4"
            animate={{ rotate: [0, 10, -10, 0] }}
            transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
          >
            <span className="text-5xl">⚔️</span>
            <span className="text-5xl">🛡️</span>
          </motion.div>

          {/* 主标题 */}
          <motion.div
            className="text-3xl font-medieval font-bold text-red-400 tracking-wider mb-2"
            style={{ textShadow: '0 0 20px rgba(239, 68, 68, 0.4)' }}
            animate={{ opacity: [0.5, 1, 0.5] }}
            transition={{ duration: 1.2, repeat: Infinity, ease: 'easeInOut' }}
          >
            敌方行动中
          </motion.div>

          {/* 副标题 */}
          <div className="text-medieval-parchment/60 text-sm font-medieval">
            正在计算经济、侦察、守备与远征任务
          </div>

          <div className="mt-5 grid w-[min(760px,88vw)] grid-cols-1 gap-3 text-xs text-stone-200 md:grid-cols-2">
            <section className="rounded-lg border border-red-900/50 bg-black/35 p-3">
              <div className="mb-2 font-semibold text-amber-300">AI 行动报告</div>
              {notifications.length === 0 ? (
                <div className="text-stone-500">正在制定本回合计划…</div>
              ) : notifications.slice(-4).map(item => (
                <div key={item.id} className="mb-1.5 leading-5 text-stone-300">• {item.message}</div>
              ))}
            </section>

            <section className="rounded-lg border border-red-900/50 bg-black/35 p-3">
              <div className="mb-2 font-semibold text-amber-300">远征与侦察</div>
              {activeOperations.slice(0, 2).map(({ faction, operation }) => (
                <div key={operation.id} className="mb-1.5 leading-5 text-stone-300">
                  {faction.name} · {stageNames[operation.stage]} → {operation.targetId}
                  <span className="ml-2 text-stone-500">轨迹 {Math.max(0, (operation.path?.length || 1) - 1)} 格</span>
                </div>
              ))}
              {latestIntel.map(({ faction, report }) => (
                <div key={`${faction.id}-${report.id}`} className="mb-1 leading-5 text-sky-300/80">
                  {faction.name} 侦察：{report.targetId} 战力约 {report.powerMin}–{report.powerMax}
                </div>
              ))}
              {activeOperations.length === 0 && latestIntel.length === 0 && (
                <div className="text-stone-500">暂无有效战争情报</div>
              )}
            </section>
          </div>

          {/* 加载点动画 */}
          <div className="flex gap-2 mt-5">
            {[0, 1, 2].map(i => (
              <motion.div
                key={i}
                className="w-2.5 h-2.5 rounded-full bg-red-500/70"
                animate={{ opacity: [0.2, 1, 0.2], scale: [0.8, 1.2, 0.8] }}
                transition={{
                  duration: 1,
                  repeat: Infinity,
                  delay: i * 0.2,
                  ease: 'easeInOut'
                }}
              />
            ))}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
