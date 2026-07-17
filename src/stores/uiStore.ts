import { create } from 'zustand'

// 全局 UI 反馈类型
export type ToastType = 'info' | 'success' | 'warning' | 'error'

export interface ToastItem {
  id: string
  type: ToastType
  message: string
}

// 确认对话框状态
export interface ConfirmState {
  open: boolean
  title: string
  message: string
  confirmText?: string
  cancelText?: string
  onConfirm?: () => void
  onCancel?: () => void
}

interface UIState {
  toasts: ToastItem[]
  confirm: ConfirmState
  // 添加 toast（自动消失）
  showToast: (type: ToastType, message: string, duration?: number) => void
  removeToast: (id: string) => void
  // 弹出确认框，返回基于回调
  showConfirm: (opts: {
    title: string
    message: string
    confirmText?: string
    cancelText?: string
    onConfirm?: () => void
    onCancel?: () => void
  }) => void
  closeConfirm: () => void
}

let toastSeq = 0

export const useUIStore = create<UIState>((set, get) => ({
  toasts: [],
  confirm: { open: false, title: '', message: '' },

  showToast: (type, message, duration = 2000) => {
    const id = `toast_${Date.now()}_${toastSeq++}`
    set(state => ({ toasts: [...state.toasts, { id, type, message }] }))
    // 自动消失
    setTimeout(() => {
      get().removeToast(id)
    }, duration)
  },

  removeToast: (id) => {
    set(state => ({ toasts: state.toasts.filter(t => t.id !== id) }))
  },

  showConfirm: (opts) => {
    set({
      confirm: {
        open: true,
        title: opts.title,
        message: opts.message,
        confirmText: opts.confirmText,
        cancelText: opts.cancelText,
        onConfirm: opts.onConfirm,
        onCancel: opts.onCancel
      }
    })
  },

  closeConfirm: () => {
    set({ confirm: { open: false, title: '', message: '' } })
  }
}))

// 便捷工具方法：可在外部非组件代码中调用
export const ui = {
  toast: {
    info: (msg: string) => useUIStore.getState().showToast('info', msg),
    success: (msg: string) => useUIStore.getState().showToast('success', msg),
    warning: (msg: string) => useUIStore.getState().showToast('warning', msg),
    error: (msg: string) => useUIStore.getState().showToast('error', msg)
  },
  confirm: (title: string, message: string, onConfirm: () => void, opts?: {
    confirmText?: string
    cancelText?: string
    onCancel?: () => void
  }) => {
    useUIStore.getState().showConfirm({
      title,
      message,
      onConfirm,
      confirmText: opts?.confirmText,
      cancelText: opts?.cancelText,
      onCancel: opts?.onCancel
    })
  }
}
