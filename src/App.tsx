import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import MenuPage from './pages/MenuPage'
import GamePage from './pages/GamePage'
import BattlePage from './pages/BattlePage'
import { GlobalFeedback } from './ui/feedback/GlobalFeedback'

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<MenuPage />} />
        <Route path="/game" element={<GamePage />} />
        <Route path="/battle" element={<BattlePage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      {/* 全局 UI 反馈：toast 提示 + 确认对话框（替代浏览器自带 alert/confirm） */}
      <GlobalFeedback />
    </BrowserRouter>
  )
}

export default App
