import { useUIStore } from '../../stores/uiStore'
import { CheckCircle, AlertTriangle, Info, XCircle, X } from 'lucide-react'

// 全局浮层：toast 提示 + 确认对话框，替代浏览器自带 alert/confirm
export function GlobalFeedback() {
  const { toasts, confirm, removeToast, closeConfirm } = useUIStore()

  return (
    <>
      {/* Toast 列表（右上角堆叠） */}
      <div className="fixed top-16 right-4 z-[200] flex flex-col gap-2 pointer-events-none">
        {toasts.map(t => {
          const cfg = TOAST_STYLE[t.type]
          const Icon = cfg.icon
          return (
            <div
              key={t.id}
              className={`pointer-events-auto flex items-start gap-2 min-w-[260px] max-w-[380px] rounded-md border px-3 py-2 shadow-lg animate-[slideIn_0.2s_ease-out] ${cfg.className}`}
            >
              <Icon className={`w-4 h-4 mt-0.5 flex-shrink-0 ${cfg.iconColor}`} />
              <div className="flex-1 text-xs leading-relaxed text-medieval-parchment">
                {t.message}
              </div>
              <button
                onClick={() => removeToast(t.id)}
                className="text-medieval-parchment/60 hover:text-medieval-parchment"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )
        })}
      </div>

      {/* 确认对话框 */}
      {confirm.open && (
        // 低危 #5：z-index 提高到 300，高于 NarrativeDialog(260) 和 AITurnOverlay(250)，
        // 否则在剧情/AI 回合期间触发的 confirm 会被完全遮挡，玩家无法点击。
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-[300]">
          <div className="bg-gradient-to-b from-stone-800 to-medieval-dark medieval-border rounded-lg w-[400px] flex flex-col">
            <div className="flex items-center justify-between p-3 border-b-2 border-medieval-gold">
              <h3 className="text-medieval-gold font-medieval text-base">{confirm.title}</h3>
              <button onClick={closeConfirm} className="text-medieval-parchment hover:text-medieval-gold">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4">
              <p className="text-medieval-parchment text-sm leading-relaxed whitespace-pre-line">
                {confirm.message}
              </p>
            </div>
            <div className="flex gap-2 p-3 border-t border-medieval-gold/30">
              <button
                onClick={() => {
                  confirm.onCancel?.()
                  closeConfirm()
                }}
                className="flex-1 medieval-button py-2 text-sm"
              >
                {confirm.cancelText || '取消'}
              </button>
              <button
                onClick={() => {
                  confirm.onConfirm?.()
                  closeConfirm()
                }}
                className="flex-1 bg-gradient-to-b from-amber-600 to-amber-800 text-amber-50 rounded border-2 border-amber-500 py-2 text-sm hover:from-amber-500 hover:to-amber-700"
              >
                {confirm.confirmText || '确定'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

const TOAST_STYLE = {
  info: {
    icon: Info,
    className: 'bg-stone-900/95 border-blue-500/50',
    iconColor: 'text-blue-400'
  },
  success: {
    icon: CheckCircle,
    className: 'bg-stone-900/95 border-green-500/50',
    iconColor: 'text-green-400'
  },
  warning: {
    icon: AlertTriangle,
    className: 'bg-stone-900/95 border-yellow-500/50',
    iconColor: 'text-yellow-400'
  },
  error: {
    icon: XCircle,
    className: 'bg-stone-900/95 border-red-500/50',
    iconColor: 'text-red-400'
  }
} as const
