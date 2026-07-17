/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        medieval: {
          dark: '#2D1B0E',
          gold: '#C4973B',
          parchment: '#E8D5B7',
          red: '#8B2500',
          green: '#2E5A3C',
        }
      },
      fontFamily: {
        // 统一字体栈：中世纪标题用 Cinzel + Ma Shan Zheng；正文用 Noto Serif SC
        // 所有 UI 元素默认走 body 字体栈，font-medieval 用于强调标题
        medieval: ['Cinzel', 'Ma Shan Zheng', 'Noto Serif SC', 'serif'],
        body: ['Noto Serif SC', 'Cinzel', 'serif'],
      }
    },
  },
  plugins: [],
}
