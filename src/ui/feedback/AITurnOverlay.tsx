import { motion, AnimatePresence } from 'framer-motion'
import { useGameStore } from '../../stores/gameStore'

export function AITurnOverlay() {
  const aiTurnActive = useGameStore(s => s.aiTurnActive)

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
            其他势力正在部署他们的军队...
          </div>

          {/* 加载点动画 */}
          <div className="flex gap-2 mt-6">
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
