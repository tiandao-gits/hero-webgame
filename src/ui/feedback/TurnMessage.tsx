import { useEffect, useRef, useState } from 'react'
import { useGameStore } from '../../stores/gameStore'
import { Coins, Swords, Handshake, Hammer } from 'lucide-react'

const AUTO_DISMISS_MS = 5000

export function TurnMessage() {
  const { turnNotifications, clearTurnNotifications, aiTurnActive } = useGameStore()
  const [visible, setVisible] = useState(false)
  const timerRef = useRef<number | null>(null)
  // 用一个递增 key 来强制每次通知变化时重置 5 秒倒计时
  const [showKey, setShowKey] = useState(0)

  // AI 回合遮罩关闭后才显示回合报告
  useEffect(() => {
    if (aiTurnActive) {
      setVisible(false)
      return
    }
    if (turnNotifications.length > 0) {
      setVisible(true)
      setShowKey(k => k + 1)
    } else {
      setVisible(false)
    }
  }, [turnNotifications, aiTurnActive])

  // 3 秒后自动消失
  useEffect(() => {
    if (!visible) return
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
    }
    timerRef.current = window.setTimeout(() => {
      setVisible(false)
      clearTurnNotifications()
    }, AUTO_DISMISS_MS)
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
        timerRef.current = null
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showKey, visible])

  if (!visible || turnNotifications.length === 0) return null

  const getIcon = (type: string) => {
    switch (type) {
      case 'resource': return <Coins className="w-4 h-4 text-yellow-400" />
      case 'ai_action': return <Swords className="w-4 h-4 text-red-400" />
      case 'diplomacy': return <Handshake className="w-4 h-4 text-blue-400" />
      case 'construction': return <Hammer className="w-4 h-4 text-amber-400" />
      default: return null
    }
  }

  const getBgColor = (type: string) => {
    switch (type) {
      case 'resource': return 'border-yellow-500/50 bg-yellow-900/20'
      case 'ai_action': return 'border-red-500/50 bg-red-900/20'
      case 'diplomacy': return 'border-blue-500/50 bg-blue-900/20'
      case 'construction': return 'border-amber-500/50 bg-amber-900/20'
      default: return 'border-medieval-gold/50 bg-stone-900/50'
    }
  }

  return (
    <div className="absolute top-14 left-1/2 -translate-x-1/2 z-40 w-[420px] max-w-[90vw]">
      <div className="bg-gradient-to-b from-stone-800 to-medieval-dark medieval-border rounded-lg shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-3 py-2 border-b border-medieval-gold/30">
          <div className="flex items-center gap-2">
            <span className="text-medieval-gold font-medieval text-sm">回合报告</span>
            <span className="text-xs text-medieval-parchment/60">({turnNotifications.length} 条)</span>
          </div>
          <span className="text-[10px] text-medieval-parchment/40">5 秒后自动关闭</span>
        </div>

        {/* Messages */}
        <div className="max-h-[280px] overflow-y-auto p-2 space-y-1.5">
          {turnNotifications.map(notification => (
            <div
              key={notification.id}
              className={`flex items-start gap-2 rounded border p-2 text-xs ${getBgColor(notification.type)}`}
            >
              <div className="flex-shrink-0 mt-0.5">{getIcon(notification.type)}</div>
              <div className="flex-1 text-medieval-parchment leading-relaxed">
                {notification.message}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
