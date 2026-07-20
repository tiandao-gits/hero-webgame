import { useEffect, useRef, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useGameStore } from '../../stores/gameStore'

// 与 GameMap 的格子像素尺寸保持一致（GameMap.tsx 内 TILE_SIZE = 40）
const TILE_SIZE = 40

export function HeroDeathAnimation() {
  // 动画所需数据全部来自 store 快照：英雄死亡时已被移出 heroes 数组，
  // 不能在此反查（此前 heroes.find(h => h.hp <= 0) 永远找不到，动画从未播放）
  const showHeroDeathAnimation = useGameStore(s => s.showHeroDeathAnimation)
  const deathAnimation = useGameStore(s => s.deathAnimation)
  const setShowHeroDeathAnimation = useGameStore(s => s.setShowHeroDeathAnimation)
  const [animationPhase, setAnimationPhase] = useState<'death' | 'return' | 'complete'>('death')
  const timersRef = useRef<number[]>([])

  useEffect(() => {
    if (!showHeroDeathAnimation || !deathAnimation) return
    setAnimationPhase('death')

    // 1.5秒后开始返回动画
    timersRef.current.push(window.setTimeout(() => {
      setAnimationPhase('return')
    }, 1500))

    // 3秒后完成动画，再停留 0.5 秒关闭
    timersRef.current.push(window.setTimeout(() => {
      setAnimationPhase('complete')
      timersRef.current.push(window.setTimeout(() => {
        setShowHeroDeathAnimation(false)
      }, 500))
    }, 3000))

    // 卸载或动画重开时清理所有定时器，避免卸载后 setState / 多组定时器交错
    return () => {
      timersRef.current.forEach(id => window.clearTimeout(id))
      timersRef.current = []
    }
  }, [showHeroDeathAnimation, deathAnimation, setShowHeroDeathAnimation])

  if (!showHeroDeathAnimation || !deathAnimation) return null
  const { hero: deathHero, castle: targetCastle } = deathAnimation

  return (
    <AnimatePresence>
      <motion.div
        className="absolute inset-0 z-50 pointer-events-none"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
      >
        {/* 死亡特效 */}
        {animationPhase === 'death' && (
          <motion.div
            className="absolute"
            style={{
              left: `${deathHero.position.x * TILE_SIZE}px`,
              top: `${deathHero.position.y * TILE_SIZE}px`,
            }}
            initial={{ scale: 1, opacity: 1 }}
            animate={{
              scale: [1, 1.5, 0],
              opacity: [1, 1, 0],
              rotate: [0, 180, 360]
            }}
            transition={{ duration: 1.5, ease: 'easeOut' }}
          >
            <div className="text-6xl">💀</div>
            <motion.div
              className="absolute inset-0 flex items-center justify-center"
              initial={{ scale: 0, opacity: 1 }}
              animate={{ scale: 3, opacity: 0 }}
              transition={{ duration: 1.5 }}
            >
              <div className="w-32 h-32 rounded-full bg-red-500/50 blur-xl" />
            </motion.div>
          </motion.div>
        )}

        {/* 部队返回动画 */}
        {animationPhase === 'return' && (
          <>
            {deathHero.army.slots.map((slot: any, index: number) => (
              <motion.div
                key={index}
                className="absolute"
                style={{
                  left: `${deathHero.position.x * TILE_SIZE}px`,
                  top: `${deathHero.position.y * TILE_SIZE}px`,
                }}
                initial={{ scale: 0.5, opacity: 1 }}
                animate={{
                  left: `${targetCastle.position.x * TILE_SIZE}px`,
                  top: `${targetCastle.position.y * TILE_SIZE}px`,
                  scale: [0.5, 1, 0.5],
                  opacity: [1, 1, 0]
                }}
                transition={{
                  duration: 1.5,
                  delay: index * 0.2,
                  ease: 'easeInOut'
                }}
              >
                <div className="text-4xl">{getUnitIcon(slot.unitType)}</div>
              </motion.div>
            ))}

            {/* 城堡接收特效 */}
            <motion.div
              className="absolute"
              style={{
                left: `${targetCastle.position.x * TILE_SIZE}px`,
                top: `${targetCastle.position.y * TILE_SIZE}px`,
              }}
              initial={{ scale: 0, opacity: 0 }}
              animate={{
                scale: [0, 1.5, 1],
                opacity: [0, 1, 0.8]
              }}
              transition={{ duration: 1, delay: 0.5 }}
            >
              <div className="w-20 h-20 rounded-full bg-blue-500/30 blur-xl" />
            </motion.div>
          </>
        )}

        {/* 完成提示 */}
        {animationPhase === 'complete' && (
          <motion.div
            className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2"
            initial={{ opacity: 0, scale: 0.5 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 1.5 }}
            transition={{ duration: 0.5 }}
          >
            <div className="bg-black/80 border-2 border-medieval-gold rounded-lg px-8 py-4 text-center">
              <div className="text-2xl font-medieval text-medieval-gold mb-2">
                英雄阵亡
              </div>
              <div className="text-medieval-parchment">
                部队已返回 {targetCastle.name}
              </div>
            </div>
          </motion.div>
        )}
      </motion.div>
    </AnimatePresence>
  )
}

function getUnitIcon(unitType: string): string {
  const icons: Record<string, string> = {
    pikeman: '🗡️',
    archer: '🏹',
    Griffin: '🦅',
    Swordsman: '⚔️',
    Monk: '📿',
    Cavalier: '🐴',
    Angel: '👼'
  }
  return icons[unitType] || '⚔️'
}
