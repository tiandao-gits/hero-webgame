# 剧情 UX 重设计 + 主菜单音效 + BGM 修复方案

> 用户原始需求：
> 1. 去掉 menu 音效 太不舒服了
> 2. 旁白还没结束，背景就关了，剧情出现时候不能播放 bgm
> 3. 有剧情背景图时候，应该重新设计交互 UI，做成行业标准的界面下面透明对话框的方式展示台词，台词或者对白有多个时候，需要分多段展示。台词或者旁白输出完了，才能点击剧情选择框
> 4. 剧情背景图片需要考虑横屏和竖屏情况，都要兼容

## 用户已澄清的决策

- **「去掉 menu 音效」具体范围**：主菜单的 BGM 和 hover 音效都去掉（选项 B「BGM + hover 都去掉」），进入游戏后恢复全部音效。click 音效保留（用户主动触发，不属于"不舒服"反馈）。
- **多段台词切换方式**：点击对话框或按空格继续（行业标准）。最后一段播完后才显示选项按钮。

## 一、当前状态分析

### 1.1 主菜单音效现状

- **主菜单 BGM**：[GameAudio.tsx](file:///e:/workspaces/games/hero-webgame/src/ui/audio/GameAudio.tsx#L14-L18) 中 `location.pathname === '/' ? 'menu'` 返回 menu BGM key，useEffect 创建 `<audio loop>` 元素循环播放。
- **主菜单 hover 音效**：[main.tsx](file:///e:/workspaces/games/hero-webgame/src/main.tsx#L12-L24) 注册全局 `pointerover` 监听，无路径判断，主菜单所有按钮 hover 都触发 `AudioManager.play('hover')`。
- **主菜单 click 音效**：MenuPage 按钮通过 `medieval-button` class，会被全局 pointerover 监听忽略（仅 hover 触发），但 click 由按钮自身 onClick 触发，目前 MenuPage 按钮未直接调用 AudioManager.play('click')，所以实际上 click 在主菜单不响。

### 1.2 BGM bug 现状

[GameAudio.tsx](file:///e:/workspaces/games/hero-webgame/src/ui/audio/GameAudio.tsx#L21-L42) 的 useEffect：

```typescript
useEffect(() => {
  const previous = audioRef.current
  if (previous) { previous.pause(); previous.currentTime = 0 }
  if (!url) { audioRef.current = null; return }
  const audio = new Audio(url)
  audio.loop = true
  audio.volume = 0.32
  audioRef.current = audio
  const play = () => audio.play().catch(() => undefined)
  audio.play().catch(() => window.addEventListener('pointerdown', play, { once: true }))
  return () => {
    window.removeEventListener('pointerdown', play)
    audio.pause()
    audio.currentTime = 0
  }
}, [url])
```

**根因分析**：

1. **每次 url 变化都销毁重建 audio 元素**：从主菜单进入剧情时，旧 menu audio cleanup 调用 `pause()`，新 story_emotional audio 创建后调用 `play()`。如果用户点击触发 navigate 后 React 异步更新状态，新 audio.play() 可能落在用户手势上下文之外，被浏览器 autoplay policy 拒绝。
2. **依赖 `[url]` 而非 `[bgmKey]`**：相同 bgmKey 在不同 scene 之间本应不重启 BGM，但因为 url 是相同字符串（Vite 给同一资源返回同一 URL），useEffect 不会重跑——这部分是对的。但从 menu→story 切换时 url 必变，重建 audio 导致播放中断。
3. **pointerdown fallback 是 once: true**：如果用户进入剧情后没再点击，BGM 永远不响——这是用户报告"剧情出现时候不能播放 bgm"的直接原因。
4. **旁白期间 BGM 被打断**：scene 切换时如果 bgm 不同，useEffect cleanup 立即 pause 旧 BGM，新 BGM 因 autoplay policy 无法立即播放，造成"旁白还没结束背景就关了"。

### 1.3 剧情 UI 现状

[NarrativeDialog.tsx](file:///e:/workspaces/games/hero-webgame/src/ui/story/NarrativeDialog.tsx) 当前结构：

- L62：`absolute inset-0 z-[260] bg-black/80 backdrop-blur-sm flex items-center justify-center` —— 全屏黑色 80% 蒙层，居中布局
- L63：背景图 `absolute inset-0 h-full w-full object-cover opacity-35` —— 透明度 35%，被 80% 黑色蒙层压暗
- L64-99：中央对话框 `w-[680px] max-w-[92vw] max-h-[88vh]` —— 固定宽度居中，单段文本 `whitespace-pre-line`
- 选项按钮立即可见，没有"等台词播完"逻辑

**问题**：
- 不是行业标准布局（应底部对话框，背景图全屏可见）
- 单段渲染整个 text，没有多段分页
- 选项按钮立即可见，用户可在台词/introVoice 播完前点击
- 背景图 opacity 35% + 全屏 80% 黑色蒙层，背景图几乎看不见
- 没有横竖屏响应式适配

### 1.4 narrative-scenes.json 数据结构

[narrative-scenes.json](file:///e:/workspaces/games/hero-webgame/src/assets/data/narrative-scenes.json) 中 scene.text 已用 `\n` 分段：

```
"风自狮鹫崖的海面吹上城墙...\n先完成资源探索与边境清剿...\n摄政官垂下眼..."
```

可直接按 `\n` 切分为多段台词，无需修改数据。

### 1.5 响应式断点

[tailwind.config.js](file:///e:/workspaces/games/hero-webgame/tailwind.config.js) 使用默认断点 sm=640px、md=768px、lg=1024px，没有 orientation 断点。Tailwind v3 支持任意 variant，可用 `[@media(orientation:portrait)]:` 语法实现横竖屏区分，无需修改配置文件。

## 二、修改方案

### 修改 1：去掉主菜单 BGM 和 hover 音效

**文件**：[src/ui/audio/GameAudio.tsx](file:///e:/workspaces/games/hero-webgame/src/ui/audio/GameAudio.tsx)

**修改内容**：
- L14-18 的 bgmKey 逻辑：将 `location.pathname === '/' ? 'menu'` 改为 `location.pathname === '/' ? null : ...`，主菜单不再返回 menu BGM key。
- 同时修复 BGM bug（见修改 2）。

**文件**：[src/main.tsx](file:///e:/workspaces/games/hero-webgame/src/main.tsx#L12-L24)

**修改内容**：
- 在 pointerover 监听器开头添加路径判断：`if (window.location.pathname === '/') return`，主菜单路径下不触发 hover 音效。
- 不影响游戏内其他页面的 hover 反馈。

### 修改 2：修复 BGM bug（剧情出现时正常播放 + 旁白期间不打断）

**文件**：[src/ui/audio/GameAudio.tsx](file:///e:/workspaces/games/hero-webgame/src/ui/audio/GameAudio.tsx)

**核心策略**：复用 audio 元素，不重建；依赖改为 `[bgmKey]`；增强 autoplay fallback。

**新实现**（伪代码）：

```typescript
export function GameAudio() {
  const location = useLocation()
  const sceneBgm = useGameStore(state => state.narrativeScene?.bgm)
  const battleUnits = useBattleStore(state => state.units)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const emperorBattle = battleUnits.some(unit => unit.isBoss && unit.unitType === 'BossEmperorSoul')
  const bossBattle = battleUnits.some(unit => unit.isBoss)
  const bgmKey = sceneBgm || (location.pathname === '/'
    ? null  // 主菜单不播放 BGM
    : location.pathname === '/battle'
      ? emperorBattle ? 'battle_emperor' : bossBattle ? 'battle_boss' : 'battle_normal'
      : 'map')
  const url = bgmKey ? getBgmUrl(bgmKey) : null

  useEffect(() => {
    // 复用 audio 元素：首次创建，后续只改 src
    if (!audioRef.current) {
      const audio = new Audio()
      audio.loop = true
      audio.volume = 0.32
      audioRef.current = audio
    }
    const audio = audioRef.current

    if (!url) {
      // 无 BGM：暂停但不重置 currentTime，避免恢复时跳音
      audio.pause()
      return
    }

    // 仅当 src 变化时才切换（相同 bgmKey 不重启 BGM，保护旁白期间连续播放）
    const currentSrc = audio.src
    const newSrc = url
    if (currentSrc !== newSrc) {
      audio.src = newSrc
      audio.load()
    }

    // 如果已经在播放（相同 bgmKey），不打断
    if (!audio.paused) return

    // 尝试播放，提供 pointerdown/keydown 多重 fallback
    const tryPlay = () => {
      audio.play().catch(() => undefined)
    }
    tryPlay()

    // autoplay policy 失败时，监听下一次任意用户交互
    const resumeOnInteraction = () => {
      tryPlay()
      window.removeEventListener('pointerdown', resumeOnInteraction)
      window.removeEventListener('keydown', resumeOnInteraction)
    }
    if (audio.paused) {
      window.addEventListener('pointerdown', resumeOnInteraction, { passive: true })
      window.addEventListener('keydown', resumeOnInteraction, { passive: true })
    }

    return () => {
      window.removeEventListener('pointerdown', resumeOnInteraction)
      window.removeEventListener('keydown', resumeOnInteraction)
    }
  }, [bgmKey, url])

  // 组件卸载时清理
  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause()
        audioRef.current = null
      }
    }
  }, [])

  return null
}
```

**关键改进**：
1. **复用 audio 元素**：不每次重建，避免 autoplay policy 重新检查。
2. **依赖 `[bgmKey, url]`**：相同 bgmKey 不触发 cleanup，旁白期间 BGM 连续播放。
3. **多重 fallback**：autoplay 失败时同时监听 pointerdown 和 keydown，确保用户任意交互都能恢复 BGM。
4. **src 变化才切换**：相同 BGM key 跨 scene 不打断，旁白期间 BGM 持续。

### 修改 3：重写 NarrativeDialog 为行业标准剧情 UI

**文件**：[src/ui/story/NarrativeDialog.tsx](file:///e:/workspaces/games/hero-webgame/src/ui/story/NarrativeDialog.tsx)（完整重写）

**核心设计**：

#### 3.1 布局结构

```
┌──────────────────────────────────────────────────────────┐
│                                                            │
│              [全屏背景图 object-cover]                      │
│                                                            │
│                            ┌────────────────┐            │
│                            │  角色立绘       │            │
│                            │  (右侧浮窗)     │            │
│                            └────────────────┘            │
│                                                            │
├──────────────────────────────────────────────────────────┤
│  [说话人头像] [说话人名字]                                  │  ← 底部对话框
│                                                            │
│  当前段台词文本...                                          │
│  多段台词时显示"点击继续 ▼"                                 │
│                                                            │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐                  │
│  │ 选项 1    │ │ 选项 2    │ │ 选项 3    │                  │  ← 最后一段播完后才显示
│  └──────────┘ └──────────┘ └──────────┘                  │
└──────────────────────────────────────────────────────────┘
```

#### 3.2 状态机

```typescript
interface NarrativeDialogState {
  segments: string[]           // scene.text 按 \n 切分
  currentSegment: number       // 当前显示的段索引
  introVoiceFinished: boolean  // introVoice 是否播完
  canShowChoices: boolean      // 是否可以显示选项
}
```

**判定逻辑**：
- `canShowChoices = currentSegment >= segments.length - 1 && (introVoiceFinished || !scene.introVoice)`
- 用户点击/空格：
  - 如果 `currentSegment < segments.length - 1`：切下一段
  - 如果 `currentSegment === segments.length - 1 && !canShowChoices`：等待 introVoice 播完（显示"语音播放中..."提示）
  - 如果 `canShowChoices`：选项按钮已显示，点击选项触发 resolveChoice

#### 3.3 多段台词实现

```typescript
const segments = useMemo(() => {
  if (!scene?.text) return []
  return scene.text.split('\n').map(s => s.trim()).filter(Boolean)
}, [scene?.id, scene?.text])

const [currentSegment, setCurrentSegment] = useState(0)
const [introVoiceFinished, setIntroVoiceFinished] = useState(false)

// scene 切换时重置
useEffect(() => {
  setCurrentSegment(0)
  setIntroVoiceFinished(!scene?.introVoice?.length)
}, [scene?.id])

// introVoice 播放逻辑（沿用现有队列，添加 ended 回调）
useEffect(() => {
  if (!scene?.introVoice) {
    setIntroVoiceFinished(true)
    return
  }
  // ...创建 audio 队列...
  // 最后一个 audio 的 ended 事件触发 setIntroVoiceFinished(true)
}, [scene?.id, scene?.introVoice])

// 空格键继续
useEffect(() => {
  const handler = (e: KeyboardEvent) => {
    if (e.code !== 'Space' && e.code !== 'Enter') return
    e.preventDefault()
    advanceSegment()
  }
  window.addEventListener('keydown', handler)
  return () => window.removeEventListener('keydown', handler)
}, [currentSegment, segments.length, introVoiceFinished])
```

#### 3.4 容器样式（横竖屏兼容）

```tsx
return (
  <div className="fixed inset-0 z-[260] bg-black overflow-hidden">
    {/* 全屏背景图，不透明 */}
    {backgroundUrl && (
      <img
        src={backgroundUrl}
        alt=""
        className="absolute inset-0 h-full w-full object-cover object-center"
      />
    )}
    {/* 暗角蒙层，凸显底部对话框 */}
    <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-black/40 pointer-events-none" />

    {/* 角色立绘浮窗：横屏右侧，竖屏左侧，小屏隐藏 */}
    {portraitUrl && (
      <img
        src={portraitUrl}
        alt={scene.speaker}
        className="absolute bottom-[35vh] right-4 h-[55vh] w-auto object-contain
                   [@media(orientation:portrait)]:left-4 [@media(orientation:portrait)]:right-auto
                   [@media(orientation:portrait)]:h-[40vh]
                   [@media(max-width:640px)]:hidden drop-shadow-2xl"
      />
    )}

    {/* 底部对话框：全宽，高度响应式 */}
    <div className="absolute bottom-0 left-0 right-0
                    h-[35vh] min-h-56 max-h-96
                    [@media(orientation:portrait)]:h-[42vh]
                    [@media(orientation:portrait)]:min-h-64
                    bg-black/70 backdrop-blur-md
                    border-t-2 border-medieval-gold/60
                    px-6 py-4 flex flex-col">
      {/* 说话人栏 */}
      <div className="flex items-center gap-3 mb-3">
        <div className="w-12 h-12 rounded-full bg-stone-950 border border-medieval-gold/50 flex items-center justify-center overflow-hidden">
          {portraitUrl ? <img src={portraitUrl} alt={scene.speaker} className="h-full w-full object-cover" /> : scene.portrait}
        </div>
        <div className="text-medieval-gold font-medieval text-lg">{scene.speaker}</div>
        <div className="text-medieval-parchment/50 text-sm">{scene.title}</div>
        {scene.mandatory && <span className="ml-auto text-[10px] text-red-300/70">剧情 · 不可跳过</span>}
      </div>

      {/* 台词文本区 */}
      <div
        className="flex-1 text-medieval-parchment leading-8 text-lg overflow-y-auto
                   [@media(orientation:portrait)]:text-base
                   [@media(max-width:640px)]:text-base"
        onClick={advanceSegment}
      >
        {segments[currentSegment]}
      </div>

      {/* 提示/选项区 */}
      <div className="mt-3">
        {!canShowChoices ? (
          <div className="flex items-center justify-end gap-2 text-medieval-gold/70 text-sm">
            {currentSegment < segments.length - 1 ? '点击继续' : '语音播放中...'}
            <span className="animate-pulse">▼</span>
          </div>
        ) : isDialogue ? (
          <button onClick={() => choose('dialogue_continue')} className="...">
            {scene.continueLabel || '确认'}
          </button>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {scene.choices.map(choice => (
              <button key={choice.id} onClick={() => choose(choice.id, choice.voice)} className="...">
                <div className="text-medieval-gold font-bold">{choice.label}</div>
                <div className="text-xs text-medieval-parchment/65">{choice.description}</div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  </div>
)
```

#### 3.5 横竖屏兼容关键点

1. **背景图**：`object-cover object-center` 自动填充屏幕，无论横竖屏都不会变形或留白。
2. **对话框高度**：横屏 35vh，竖屏 42vh（竖屏字号略小，需要更多空间）。
3. **角色立绘位置**：横屏右侧 bottom-0，竖屏左侧 bottom-0；小屏（<640px）隐藏立绘，只保留头像。
4. **选项布局**：单列（窄屏）/ 双列（sm+）/ 三列（lg+），横竖屏自适应。
5. **字号**：横屏 text-lg，竖屏 text-base。
6. **任意 variant 语法**：`[@media(orientation:portrait)]:h-[42vh]` 是 Tailwind v3 支持的写法，无需修改 tailwind.config.js。

### 修改 4：NarrativeDialog 内的 introVoice 与选项互斥逻辑

**文件**：[src/ui/story/NarrativeDialog.tsx](file:///e:/workspaces/games/hero-webgame/src/ui/story/NarrativeDialog.tsx)

**核心约束**：用户报告"台词或者旁白输出完了，才能点击剧情选择框"——确保选项按钮在所有台词段显示完且 introVoice 播完后才出现。

**实现要点**：
- 维护 `introVoiceFinished` 状态，由 introVoice 队列最后一个 audio 的 `ended` 事件触发。
- 如果 scene 没有 introVoice，`introVoiceFinished` 初始为 true。
- `canShowChoices = currentSegment >= segments.length - 1 && introVoiceFinished`。
- 当用户在最后一段但 introVoice 未播完时，显示"语音播放中..."提示，不显示选项按钮。
- 用户点击选项时，照旧打断 introVoice 队列（保留现有行为）。

**特殊情况处理**：
- introVoice 加载失败（网络/资源缺失）：3 秒超时后强制 `setIntroVoiceFinished(true)`，避免卡死。
- scene 切换时立即重置 `introVoiceFinished` 为 `!scene.introVoice?.length`。

## 三、文件改动清单

| 文件 | 改动类型 | 说明 |
|------|---------|------|
| [src/ui/audio/GameAudio.tsx](file:///e:/workspaces/games/hero-webgame/src/ui/audio/GameAudio.tsx) | 修改 | 去掉 menu BGM、复用 audio 元素、依赖改为 bgmKey、多重 autoplay fallback |
| [src/main.tsx](file:///e:/workspaces/games/hero-webgame/src/main.tsx) | 修改 | 全局 pointerover 监听器添加 `pathname === '/'` 跳过 |
| [src/ui/story/NarrativeDialog.tsx](file:///e:/workspaces/games/hero-webgame/src/ui/story/NarrativeDialog.tsx) | 重写 | 底部透明对话框、多段台词、横竖屏响应式、选项延迟显示 |

**不修改的文件**：
- `src/types/game.ts`（NarrativeScene 类型已支持 introVoice，无需扩展）
- `src/assets/data/narrative-scenes.json`（text 已用 \n 分段，直接切分）
- `src/game/story/storyData.ts`（introVoice 透传逻辑已就位）
- `tailwind.config.js`（用任意 variant，无需新增断点）

## 四、假设与决策

1. **click 音效在主菜单保留**：用户回答"BGM + hover 都去掉"未提及 click；MenuPage 按钮当前也未直接调用 click 音效，所以无影响。
2. **多段台词按 `\n` 切分**：narrative-scenes.json 已用 `\n` 分段，trim 后 filter Boolean 过滤空行。
3. **introVoice 不分段绑定**：introVoice 是 scene 维度的开场语音，多段台词共享同一 introVoice 队列；用户切段不打断 introVoice。
4. **选项按钮显示时机**：所有台词段显示完 + introVoice 播完（或无 introVoice）后才出现，期间显示"点击继续 ▼"或"语音播放中..."。
5. **角色立绘在窄屏隐藏**：小于 640px 屏幕只保留对话框内的圆形头像，避免立绘挤压对话框。
6. **保留 `mandatory` 标记和"不可跳过"提示**：UI 风格与游戏整体一致。
7. **空格/回车键继续**：除了点击对话框，支持 Space/Enter 键切换下一段，符合视觉小说行业标准。

## 五、验证步骤

### 5.1 构建验证

```powershell
npm.cmd run build
```

确认 TypeScript 编译通过，无 NarrativeDialog 重写导致的类型错误。

### 5.2 运行时验证（手动）

| 场景 | 期望行为 |
|------|---------|
| 主菜单打开 | 无 BGM 播放，按钮 hover 无音效 |
| 点击"开始新游戏" | 进入剧情，story_emotional BGM 应正常播放 |
| 剧情对话框显示 | 底部透明对话框，背景图全屏可见 |
| 多段台词 | 点击对话框或按空格切换下一段 |
| 旁白播放中 | 最后一段台词显示"语音播放中..."，选项按钮不出现 |
| 旁白播完 | 选项按钮从底部滑入，可点击 |
| 切换剧情场景 | 如果新 scene BGM 相同，BGM 不打断；如果不同，平滑切换 |
| 横屏（如 1920×1080） | 对话框 35vh，立绘右侧 55vh，选项三列 |
| 竖屏（如 1080×1920） | 对话框 42vh，立绘左侧 40vh，选项双列 |
| 窄屏（<640px） | 立绘隐藏，对话框字号略小，选项单列 |

### 5.3 回归验证

```powershell
node scripts/validate-ai-p0.mjs
node scripts/validate-world.mjs
```

确认未破坏战斗 AI、地图生成等不变量（本次修改不涉及游戏逻辑，预期通过）。

### 5.4 提交前格式检查

```powershell
git diff --check
```

## 六、风险与限制

1. **Tailwind 任意 variant 兼容性**：`[@media(orientation:portrait)]:` 语法需要 Tailwind v3.1+，需确认项目 Tailwind 版本。如果不可用，回退方案：在 tailwind.config.js 添加 `screens` 自定义 orientation 断点，或用 inline style + CSS media query。
2. **autoplay policy 仍可能拒绝**：即使有 pointerdown/keydown fallback，如果用户进入剧情后完全不交互，BGM 仍无法启动。但用户切换剧情段必然点击/按键，所以实际场景下能恢复。
3. **introVoice 加载失败超时**：3 秒超时强制完成是兜底，正常情况下不触发。
4. **角色立绘仅适用于 characterId 已配置的 scene**：无 characterId 的 scene（如部分随机事件）只显示 emoji portrait，立绘浮窗不出现。
5. **不影响战斗结算、地图生成等不变量**：本次修改仅涉及 UI 和音频管理，不触及游戏逻辑。
