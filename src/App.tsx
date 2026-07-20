import { lazy, Suspense } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { GlobalFeedback } from './ui/feedback/GlobalFeedback'
import { GameAudio } from './ui/audio/GameAudio'

// 工程化修复：路由级代码分割，三个页面分别打成独立 chunk，
// 避免首屏加载战斗与游戏逻辑（原 JS 单 chunk 808 kB / gzip 256 kB）。
const MenuPage = lazy(() => import('./pages/MenuPage'))
const GamePage = lazy(() => import('./pages/GamePage'))
const BattlePage = lazy(() => import('./pages/BattlePage'))

function App() {
  return (
    <BrowserRouter>
      <GameAudio />
      <Suspense
        fallback={
          <div className="min-h-screen flex items-center justify-center bg-medieval-dark text-medieval-gold text-lg font-medieval">
            加载中...
          </div>
        }
      >
        <Routes>
          <Route path="/" element={<MenuPage />} />
          <Route path="/game" element={<GamePage />} />
          <Route path="/battle" element={<BattlePage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
      {/* 全局 UI 反馈：toast 提示 + 确认对话框（替代浏览器自带 alert/confirm） */}
      <GlobalFeedback />
    </BrowserRouter>
  )
}

export default App
