import { useEffect, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'

const NEW_GAME_STEPS = [
  '正在生成大陆地形…',
  '正在部署各方势力…',
  '正在探索战争迷雾…',
  '正在定位英雄位置…',
  '即将进入战场…'
]

const RETURN_MAP_STEPS = [
  '正在保存战斗结果…',
  '正在整理英雄与部队…',
  '正在恢复战略地图…',
  '正在定位英雄位置…',
  '即将返回大地图…'
]

interface GameLoadingOverlayProps {
  /** 是否显示 */
  visible: boolean
  variant?: 'newGame' | 'returnMap'
}

export function GameLoadingOverlay({ visible, variant = 'newGame' }: GameLoadingOverlayProps) {
  const [progress, setProgress] = useState(0)
  const [stepIndex, setStepIndex] = useState(0)
  const [fading, setFading] = useState(false)
  const loadingSteps = variant === 'returnMap' ? RETURN_MAP_STEPS : NEW_GAME_STEPS

  // 进度条动画：从 0 推进到 90%，留 10% 等待 onReady 信号
  useEffect(() => {
    if (!visible) return
    setProgress(0)
    setStepIndex(0)
    setFading(false)

    const stepTimer = setInterval(() => {
      setStepIndex(prev => {
        if (prev < loadingSteps.length - 1) return prev + 1
        return prev
      })
    }, 180)

    const progressTimer = setInterval(() => {
      setProgress(prev => {
        if (prev >= 90) return prev
        // 越接近 90 越慢
        const increment = prev < 40 ? 10 : prev < 70 ? 6 : 3
        return Math.min(90, prev + increment)
      })
    }, 80)

    return () => {
      clearInterval(stepTimer)
      clearInterval(progressTimer)
    }
  }, [loadingSteps, visible])

  // 当 visible 变为 false 时，先冲到 100% 再淡出
  useEffect(() => {
    if (!visible) {
      setProgress(100)
      setFading(true)
      const timer = setTimeout(() => setFading(false), 260)
      return () => clearTimeout(timer)
    }
  }, [visible])

  if (!visible && !fading) return null

  return (
    <AnimatePresence>
      <motion.div
        className="absolute inset-0 z-[300] flex flex-col items-center justify-center bg-gradient-to-b from-stone-950 via-medieval-dark to-black"
        initial={{ opacity: 1 }}
        animate={{ opacity: visible ? 1 : 0 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.24, ease: 'easeOut' }}
      >
        {/* 背景纹理 */}
        <div className="absolute inset-0 opacity-5" style={{
          backgroundImage: `url("data:image/svg+xml,%3Csvg width='60' height='60' viewBox='0 0 60 60' xmlns='http://www.w3.org/2000/svg'%3E%3Cg fill='none' fill-rule='evenodd'%3E%3Cg fill='%23C4973B' fill-opacity='0.4'%3E%3Cpath d='M36 34v-4h-2v4h-4v2h4v4h2v-4h4v-2h-4zm0-30V0h-2v4h-4v2h4v4h2V6h4V4h-4zM6 34v-4H4v4H0v2h4v4h2v-4h4v-2H6zM6 4V0H4v4H0v2h4v4h2V6h4V4H6z'/%3E%3C/g%3E%3C/g%3E%3C/svg%3E")`,
        }} />

        {/* 中心内容 */}
        <div className="relative z-10 flex flex-col items-center w-[420px] max-w-[90vw]">
          {/* 标题 */}
          <motion.div
            className="text-4xl font-medieval font-bold text-medieval-gold tracking-wider mb-1"
            style={{ textShadow: '0 0 20px rgba(196, 151, 59, 0.5)' }}
            animate={{ opacity: [0.6, 1, 0.6] }}
            transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}
          >
            英雄无敌
          </motion.div>
          <div className="h-0.5 w-32 mx-auto bg-gradient-to-r from-transparent via-medieval-gold to-transparent mb-8" />

          {/* 旋转的盾牌图标 */}
          <motion.div
            className="mb-6 text-6xl"
            animate={{ rotate: 360 }}
            transition={{ duration: 2, repeat: Infinity, ease: 'linear' }}
          >
            ⚔️
          </motion.div>

          {/* 进度条 */}
          <div className="w-full mb-4">
            <div className="w-full h-3 bg-stone-800 rounded-full border border-medieval-gold/30 overflow-hidden">
              <motion.div
                className="h-full bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-500 rounded-full"
                style={{ width: `${progress}%` }}
                transition={{ duration: 0.2, ease: 'easeOut' }}
              />
            </div>
            <div className="flex justify-between mt-1.5">
              <span className="text-[11px] text-medieval-parchment/70 font-medieval">
                {loadingSteps[stepIndex]}
              </span>
              <span className="text-[11px] text-medieval-gold font-bold">
                {progress}%
              </span>
            </div>
          </div>

          {/* 加载点动画 */}
          <div className="flex gap-1.5">
            {[0, 1, 2].map(i => (
              <motion.div
                key={i}
                className="w-2 h-2 rounded-full bg-medieval-gold/60"
                animate={{ opacity: [0.2, 1, 0.2], scale: [0.8, 1.1, 0.8] }}
                transition={{
                  duration: 1.2,
                  repeat: Infinity,
                  delay: i * 0.2,
                  ease: 'easeInOut'
                }}
              />
            ))}
          </div>
        </div>
      </motion.div>
    </AnimatePresence>
  )
}
