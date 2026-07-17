import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useGameStore } from '../stores/gameStore'
import { useSaveStore } from '../stores/saveStore'
import { Sword, Shield, Crown, FolderOpen } from 'lucide-react'
import { SaveLoadPanel } from '../ui/feedback/SaveLoadPanel'

export default function MenuPage() {
  const navigate = useNavigate()
  const startNewGame = useGameStore(s => s.startNewGame)
  const slots = useSaveStore(s => s.slots)
  const [showLoad, setShowLoad] = useState(false)

  // 是否有任意存档可读
  const hasAnySave = slots.some(s => s.occupied)

  const handleStart = () => {
    startNewGame()
    navigate('/game', { state: { fromMenu: true } })
  }

  const handleLoaded = () => {
    navigate('/game', { state: { fromMenu: true } })
  }

  return (
    <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-b from-medieval-dark via-stone-900 to-black relative overflow-hidden">
      {/* Background texture */}
      <div className="absolute inset-0 opacity-10" style={{
        backgroundImage: `url("data:image/svg+xml,%3Csvg width='60' height='60' viewBox='0 0 60 60' xmlns='http://www.w3.org/2000/svg'%3E%3Cg fill='none' fill-rule='evenodd'%3E%3Cg fill='%23C4973B' fill-opacity='0.4'%3E%3Cpath d='M36 34v-4h-2v4h-4v2h4v4h2v-4h4v-2h-4zm0-30V0h-2v4h-4v2h4v4h2V6h4V4h-4zM6 34v-4H4v4H0v2h4v4h2v-4h4v-2H6zM6 4V0H4v4H0v2h4v4h2V6h4V4H6z'/%3E%3C/g%3E%3C/g%3E%3C/svg%3E")`,
      }} />

      {/* Title */}
      <div className="relative z-10 text-center mb-12">
        <div className="flex items-center justify-center gap-4 mb-4">
          <Sword className="w-12 h-12 text-medieval-gold" />
          <h1 className="text-7xl font-medieval font-bold text-medieval-gold tracking-wider"
            style={{ textShadow: '0 0 20px rgba(196, 151, 59, 0.5), 2px 2px 4px rgba(0,0,0,0.8)' }}>
            英雄无敌
          </h1>
          <Shield className="w-12 h-12 text-medieval-gold" />
        </div>
        <p className="text-2xl text-medieval-parchment font-medieval opacity-80">
          网页版 · 回合制策略
        </p>
        <div className="mt-2 h-1 w-64 mx-auto bg-gradient-to-r from-transparent via-medieval-gold to-transparent" />
      </div>

      {/* Menu buttons */}
      <div className="relative z-10 flex flex-col gap-4 w-80">
        <button
          onClick={handleStart}
          className="medieval-button text-xl font-medieval py-4 flex items-center justify-center gap-3"
        >
          <Crown className="w-6 h-6" />
          开始新游戏
        </button>
        <button
          onClick={() => setShowLoad(true)}
          disabled={!hasAnySave}
          className={`medieval-button text-xl font-medieval py-4 flex items-center justify-center gap-3 ${
            !hasAnySave ? 'opacity-50 cursor-not-allowed' : ''
          }`}
        >
          <FolderOpen className="w-6 h-6" />
          读取存档
          {!hasAnySave && <span className="text-xs opacity-70">(无存档)</span>}
        </button>
        <button
          className="medieval-button text-xl font-medieval py-4 opacity-50 cursor-not-allowed"
          disabled
        >
          设置
        </button>
      </div>

      {/* Footer */}
      <div className="absolute bottom-4 text-medieval-parchment opacity-40 text-sm">
        参考《英雄无敌III》设计
      </div>

      {/* 读档面板 */}
      {showLoad && (
        <SaveLoadPanel
          mode="load"
          onClose={() => setShowLoad(false)}
          onLoaded={handleLoaded}
        />
      )}
    </div>
  )
}
