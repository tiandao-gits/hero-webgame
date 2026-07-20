import { useEffect, useState } from 'react'
import { X, Save, FolderOpen, Trash2, Crown, Coins, Users, Castle as CastleIcon, RefreshCw } from 'lucide-react'
import { useSaveStore, SAVE_SLOT_COUNT, TOTAL_SLOT_COUNT } from '../../stores/saveStore'
import { ui } from '../../stores/uiStore'

interface SaveLoadPanelProps {
  // mode: 'save' 仅保存 / 'load' 仅读取 / 'both' 同时显示保存和读档 tab
  mode: 'save' | 'load' | 'both'
  onClose: () => void
  // 读档成功后的回调（如导航到游戏页面）
  onLoaded?: () => void
  // 'both' 模式默认显示的 tab
  initialTab?: 'save' | 'load'
}

export function SaveLoadPanel({ mode, onClose, onLoaded, initialTab }: SaveLoadPanelProps) {
  const { slots, saveToSlot, loadFromSlot, deleteSlot, refreshSlots, isAutoSaveSlot } = useSaveStore()
  const [activeTab, setActiveTab] = useState<'save' | 'load'>(
    mode === 'both' ? (initialTab || 'save') : (mode as 'save' | 'load')
  )

  // 打开时刷新槽位
  useEffect(() => {
    refreshSlots()
  }, [refreshSlots])

  const handleSave = (slotIndex: number) => {
    if (isAutoSaveSlot(slotIndex)) {
      ui.toast.warning('自动存档槽位不可手动保存')
      return
    }
    // 低危 #5：覆盖已有存档前必须二次确认，避免误点覆盖丢失重要进度。
    if (slots[slotIndex]?.occupied) {
      ui.confirm(
        '覆盖存档',
        `存档槽位 ${slotIndex + 1} 已有存档（回合 ${slots[slotIndex].turn}，${slots[slotIndex].heroCount} 英雄）。\n覆盖后原存档将永久丢失，确定继续吗？`,
        () => {
          const ok = saveToSlot(slotIndex)
          if (ok) {
            ui.toast.success(`已保存到存档槽位 ${slotIndex + 1}`)
          } else {
            ui.toast.error('保存失败，请重试')
          }
        },
        { confirmText: '覆盖', cancelText: '取消' }
      )
      return
    }
    const ok = saveToSlot(slotIndex)
    if (ok) {
      ui.toast.success(`已保存到存档槽位 ${slotIndex + 1}`)
    } else {
      ui.toast.error('保存失败，请重试')
    }
  }

  const handleLoad = (slotIndex: number) => {
    if (!slots[slotIndex]?.occupied) {
      ui.toast.warning('该槽位没有存档')
      return
    }
    const ok = loadFromSlot(slotIndex)
    if (ok) {
      ui.toast.success(isAutoSaveSlot(slotIndex) ? '已读取自动存档' : `已读取存档槽位 ${slotIndex + 1}`)
      onLoaded?.()
      onClose()
    } else {
      ui.toast.error('读档失败，请重试')
    }
  }

  const handleDelete = (slotIndex: number) => {
    if (isAutoSaveSlot(slotIndex)) {
      ui.toast.warning('自动存档槽位不可删除')
      return
    }
    if (!slots[slotIndex]?.occupied) return
    ui.confirm(
      '删除存档',
      `确定要删除存档槽位 ${slotIndex + 1} 吗？此操作不可恢复。`,
      () => {
        deleteSlot(slotIndex)
        ui.toast.success(`已删除存档槽位 ${slotIndex + 1}`)
      },
      { confirmText: '删除', cancelText: '取消' }
    )
  }

  const showTabs = mode === 'both'
  // 当前生效的模式（both 模式下随 tab 切换）
  const effectiveMode: 'save' | 'load' = showTabs ? activeTab : (mode as 'save' | 'load')

  return (
    <div className="absolute inset-0 bg-black/70 flex items-center justify-center z-[150]">
      <div className="bg-gradient-to-b from-stone-800 to-medieval-dark medieval-border rounded-lg w-[620px] h-[560px] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between p-3 border-b-2 border-medieval-gold">
          <div className="flex items-center gap-3">
            {effectiveMode === 'save'
              ? <Save className="w-5 h-5 text-medieval-gold" />
              : <FolderOpen className="w-5 h-5 text-medieval-gold" />}
            <h2 className="text-lg font-medieval text-medieval-gold">
              {effectiveMode === 'save' ? '保存游戏' : '读取存档'}
            </h2>
            <span className="text-xs text-medieval-parchment/50">
              共 {SAVE_SLOT_COUNT} 个存档槽位 + 1 个自动存档
            </span>
          </div>
          <button onClick={onClose} className="text-medieval-parchment hover:text-medieval-gold">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs（仅 both 模式） */}
        {showTabs && (
          <div className="flex border-b border-medieval-gold/30">
            <button
              onClick={() => setActiveTab('save')}
              className={`px-4 py-1.5 font-medieval text-sm transition-colors flex items-center gap-1.5 ${
                activeTab === 'save'
                  ? 'text-medieval-gold border-b-2 border-medieval-gold'
                  : 'text-medieval-parchment/70 hover:text-medieval-parchment'
              }`}
            >
              <Save className="w-3.5 h-3.5" />
              保存
            </button>
            <button
              onClick={() => setActiveTab('load')}
              className={`px-4 py-1.5 font-medieval text-sm transition-colors flex items-center gap-1.5 ${
                activeTab === 'load'
                  ? 'text-medieval-gold border-b-2 border-medieval-gold'
                  : 'text-medieval-parchment/70 hover:text-medieval-parchment'
              }`}
            >
              <FolderOpen className="w-3.5 h-3.5" />
              读档
            </button>
          </div>
        )}

        {/* Slots list */}
        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {Array.from({ length: TOTAL_SLOT_COUNT }).map((_, idx) => {
            const slot = slots[idx]
            const occupied = slot?.occupied
            const isAuto = isAutoSaveSlot(idx)
            return (
              <div
                key={idx}
                className={`rounded-lg border p-3 flex items-center gap-3 ${
                  isAuto
                    ? 'bg-amber-900/30 border-amber-500/50'
                    : occupied
                      ? 'bg-stone-900/50 border-medieval-gold/40'
                      : 'bg-stone-900/50 border-stone-700/40'
                }`}
              >
                {/* 槽位编号 / 自动存档图标 */}
                {isAuto ? (
                  <div className="w-10 h-10 rounded-full bg-amber-800 border-2 border-amber-400 flex items-center justify-center text-amber-200" title="自动存档">
                    <RefreshCw className="w-4 h-4" />
                  </div>
                ) : (
                  <div className="w-10 h-10 rounded-full bg-stone-800 border border-medieval-gold/40 flex items-center justify-center text-medieval-gold font-bold text-sm">
                    {idx + 1}
                  </div>
                )}

                {/* 信息区 */}
                <div className="flex-1 min-w-0">
                  {isAuto && (
                    <div className="flex items-center gap-1.5 text-xs text-amber-300 font-medieval mb-0.5">
                      <RefreshCw className="w-3 h-3" />
                      自动存档（每回合自动保存，只读）
                    </div>
                  )}
                  {occupied ? (
                    <div>
                      <div className="flex items-center gap-3 text-xs text-medieval-parchment mb-1 flex-wrap">
                        <span className="flex items-center gap-1">
                          <Coins className="w-3 h-3 text-yellow-400" />
                          回合 {slot.turn}
                        </span>
                        <span className="flex items-center gap-1">
                          <Coins className="w-3 h-3 text-yellow-400" />
                          {slot.gold} 金币
                        </span>
                        <span className="flex items-center gap-1">
                          <Users className="w-3 h-3 text-blue-400" />
                          {slot.heroCount} 英雄
                        </span>
                        <span className="flex items-center gap-1">
                          <CastleIcon className="w-3 h-3 text-amber-400" />
                          {slot.castleCount} 城堡
                        </span>
                        {slot.hasEmperorSword && (
                          <span className="flex items-center gap-1 text-yellow-300">
                            <Crown className="w-3 h-3" />
                            帝王之剑
                          </span>
                        )}
                        {slot.killedBossCount > 0 && (
                          <span className="text-red-300">已斩 Boss {slot.killedBossCount}/3</span>
                        )}
                      </div>
                      <div className="text-[10px] text-medieval-parchment/50">
                        {new Date(slot.savedAt).toLocaleString('zh-CN')}
                      </div>
                    </div>
                  ) : (
                    <div className="text-medieval-parchment/40 text-sm">
                      {isAuto ? '暂无自动存档' : '空槽位'}
                    </div>
                  )}
                </div>

                {/* 操作按钮 */}
                <div className="flex gap-1.5">
                  {isAuto ? (
                    // 自动存档槽位：仅显示读取按钮（玩家只能读不能存/删）
                    <button
                      onClick={() => handleLoad(idx)}
                      disabled={!occupied}
                      className="medieval-button px-3 py-1.5 text-xs flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      读取
                    </button>
                  ) : effectiveMode === 'save' ? (
                    <button
                      onClick={() => handleSave(idx)}
                      className="medieval-button px-3 py-1.5 text-xs flex items-center gap-1"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {occupied ? '覆盖' : '保存'}
                    </button>
                  ) : (
                    <button
                      onClick={() => handleLoad(idx)}
                      disabled={!occupied}
                      className="medieval-button px-3 py-1.5 text-xs flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      读取
                    </button>
                  )}
                  {occupied && !isAuto && (
                    <button
                      onClick={() => handleDelete(idx)}
                      className="bg-gradient-to-b from-red-700 to-red-900 text-red-100 rounded border-2 border-red-600 px-2 py-1.5 text-xs hover:from-red-600 hover:to-red-800"
                      title="删除存档"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-medieval-gold/30 text-center text-xs text-medieval-parchment/50">
          {effectiveMode === 'save'
            ? '提示：覆盖已有存档将丢失原存档数据；自动存档槽位由系统每回合自动写入'
            : '提示：读档会覆盖当前未保存的游戏进度；自动存档记录每回合开始时的状态'}
        </div>
      </div>
    </div>
  )
}
