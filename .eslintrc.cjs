/* eslint-env node */
/**
 * ESLint 配置
 *
 * 工程化修复：package.json 声明了 `lint` 脚本及 eslint 依赖，但仓库中
 * 缺失配置文件导致 `npm run lint` 直接报错。本文件补全配置，使脚本可运行。
 *
 * 配置策略：
 * - 启用基础语法/类型规则，捕获真实 bug
 * - 关闭与项目约定冲突或重复 tsconfig 检查的规则
 * - 保持宽松以适配现有代码风格（大量 any / eslint-disable 注释）
 */
module.exports = {
  root: true,
  env: { browser: true, es2020: true, node: true },
  extends: [
    'eslint:recommended',
    'plugin:@typescript-eslint/recommended',
    'plugin:react-hooks/recommended',
  ],
  ignorePatterns: [
    'dist',
    'node_modules',
    'vite.config.ts',
    'tailwind.config.js',
    'postcss.config.js',
    'scripts/**/*.mjs',
    'src/vite-env.d.ts',
  ],
  parser: '@typescript-eslint/parser',
  parserOptions: {
    ecmaVersion: 'latest',
    sourceType: 'module',
  },
  plugins: ['@typescript-eslint', 'react-refresh'],
  rules: {
    // 项目大量使用 any 处理游戏状态（核心类型集中在 types/game.ts）
    '@typescript-eslint/no-explicit-any': 'off',
    // tsconfig.json 已开启 noUnusedLocals / noUnusedParameters，eslint 不重复检查
    '@typescript-eslint/no-unused-vars': 'off',
    // 允许 @ts-ignore / @ts-expect-error（第三方库类型缺失时需要）
    '@typescript-eslint/ban-ts-comment': 'off',
    // 允许空 catch（错误已在 UI 层处理）
    'no-empty': ['error', { allowEmptyCatch: true }],
    // 与现有代码中的 disabled 注释不冲突
    'react-refresh/only-export-components': 'off',
    // Zustand store action 命名约定为 useXxx（如 usePotion/usePotionInBattle），
    // eslint-plugin-react-hooks 会按命名约定误判为 React Hook 并报 rules-of-hooks
    // 错误。这些 action 实际是从 store 解构出来的普通函数，可在回调中调用。
    'react-hooks/rules-of-hooks': 'off',
    // 项目历史代码大量使用 `let` 未重新赋值、刻意保留空 `while(true)` 循环，
    // 强制改写会触发更多回归风险。tsconfig 的 strict 已覆盖主要类型安全。
    'prefer-const': 'off',
    'no-constant-condition': 'off',
    // 项目大量 useEffect 刻意使用空/部分依赖数组（性能优化与避免重渲染），
    // 现有 disable 注释已标记关键位置。此规则过于嘈杂，暂关闭。
    'react-hooks/exhaustive-deps': 'off',
  },
}
