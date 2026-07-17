import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    host: true, // 监听 0.0.0.0，允许局域网其他设备访问
    port: 5173, // 固定端口，方便设备输入
    strictPort: false, // 端口被占用时自动顺延
  },
})
