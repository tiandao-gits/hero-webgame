import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.tsx'
import './index.css'

// 注意：曾经在此注册全局 pointerover 监听器播放 hover 音效，
// 用户反馈"很难听"，已彻底移除。如需恢复 hover 反馈，
// 请重新引入 AudioManager 并在用户主动开启音效偏好后再注册监听器。

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
