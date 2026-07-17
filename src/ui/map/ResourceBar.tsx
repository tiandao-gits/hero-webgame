import { useState } from 'react'
import { useGameStore } from '../../stores/gameStore'
import { RESOURCE_ICONS } from '../../game/config/resources'
import { Save } from 'lucide-react'
import { SaveLoadPanel } from '../feedback/SaveLoadPanel'

export function ResourceBar() {
  // 细粒度 selector：只订阅 turn/resources，避免英雄移动时重渲染
  const turn = useGameStore(s => s.turn)
  const resources = useGameStore(s => s.resources)
  const [showPanel, setShowPanel] = useState(false)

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
          {Object.entries(resources).map(([key, value]) => (
            <div
              key={key}
              className="flex items-center gap-1 flex-shrink-0 whitespace-nowrap"
              title={key}
            >
              <span className="text-base leading-none">{RESOURCE_ICONS[key]}</span>
              <span className="text-medieval-parchment font-bold text-sm leading-none">{value}</span>
            </div>
          ))}
        </div>

        {/* 右上角单个存档图标（仅图标，无文字） */}
        <button
          onClick={() => setShowPanel(true)}
          title="保存 / 读取游戏"
          className="medieval-button px-2.5 py-1.5 flex items-center justify-center flex-shrink-0"
        >
          <Save className="w-4 h-4" />
        </button>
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
