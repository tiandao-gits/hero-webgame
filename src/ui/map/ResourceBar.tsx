import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useGameStore } from '../../stores/gameStore'
import { RESOURCE_ICONS } from '../../game/config/resources'
import { Save, LogOut } from 'lucide-react'
import { SaveLoadPanel } from '../feedback/SaveLoadPanel'

const VISIBLE_RESOURCES = [
  { key: 'gold', label: '金币' },
  { key: 'food', label: '食物' },
  { key: 'wood', label: '木材' },
  { key: 'ore', label: '矿石' },
  { key: 'gems', label: '钻石' }
] as const

export function ResourceBar() {
  // 细粒度 selector：只订阅 turn/resources，避免英雄移动时重渲染
  const turn = useGameStore(s => s.turn)
  const resources = useGameStore(s => s.resources)
  const [showPanel, setShowPanel] = useState(false)
  const navigate = useNavigate()

  return (
    <>
      <div className="h-12 bg-gradient-to-b from-medieval-dark to-stone-900 border-b-2 border-medieval-gold flex items-center px-3 gap-4">
        {/* Turn counter */}
        <div className="flex items-center gap-1.5 flex-shrink-0">
          <span className="text-medieval-gold font-medieval text-sm">回合</span>
          <span className="text-medieval-parchment font-bold text-base">{turn}</span>
        </div>

        {/* Divider */}
        <div className="h-6 w-px bg-medieval-gold/30 flex-shrink-0" />

        {/* Resources - 紧凑，只显示图标+数值，防止换行 */}
        <div className="flex items-center gap-3 flex-1 min-w-0 overflow-hidden">
          {VISIBLE_RESOURCES.map(({ key, label }) => (
            <div
              key={key}
              className="flex items-center gap-1 flex-shrink-0 whitespace-nowrap"
              title={label}
            >
              <span className="text-base leading-none">{RESOURCE_ICONS[key]}</span>
              <span className="hidden text-[10px] text-medieval-parchment/55 xl:inline">{label}</span>
              <span className="text-medieval-parchment font-bold text-sm leading-none">{resources[key]}</span>
            </div>
          ))}
        </div>

        {/* 右上角图标组：存档 + 退出，圆角框风格一致 */}
        <div className="flex items-center gap-2 flex-shrink-0">
          <button
            onClick={() => setShowPanel(true)}
            title="保存 / 读取游戏"
            className="rounded-lg border border-medieval-gold/40 bg-stone-800/60 hover:bg-stone-700/60 transition-colors w-8 h-8 flex items-center justify-center"
          >
            <Save className="w-4 h-4 text-medieval-gold" />
          </button>
          <button
            onClick={() => navigate('/')}
            title="退出到主菜单"
            className="rounded-lg border border-medieval-gold/40 bg-stone-800/60 hover:bg-stone-700/60 transition-colors w-8 h-8 flex items-center justify-center"
          >
            <LogOut className="w-4 h-4 text-medieval-gold" />
          </button>
        </div>
      </div>

      {/* 存档/读档面板（both 模式，可切换保存和读档） */}
      {showPanel && (
        <SaveLoadPanel
          mode="both"
          onClose={() => setShowPanel(false)}
        />
      )}
    </>
  )
}
