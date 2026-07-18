# 游戏资源目录（assets）

本目录集中管理《英雄无敌》式战棋网页游戏的所有剧情、图片、语音、BGM、音效资源。
所有数据来源于 `docs/quest-design-report.md` 三次修订版（2026-07-19）。

## 目录结构

```
src/assets/
├── README.md                          # 本文件
├── data/                              # 剧情数据 JSON（游戏运行时读取）
│   ├── resource-manifest.json         # 资源总清单（图片/语音/BGM/SFX 路径映射）
│   ├── characters.json                # 角色配置（肖像 + Edge TTS 语音参数）
│   ├── narrative-scenes.json          # 主线剧情场景（SC-0~SC-9 + SC-T/P/R + 9 类结局）
│   ├── side-quests.json               # 支线任务（Q_tribute + 8 条支线含分支脚本）
│   ├── random-events.json             # 随机事件（E1-E20 + E20b 连锁）
│   └── tasks.json                     # 任务树（§4 任务系统架构）
├── images/                            # 图片资源（用户手工补入）
│   ├── scenes/                        # 剧情背景图（17 张）
│   │   ├── prologue.png               # SC-0 序章
│   │   ├── act1.png                   # SC-1 Act I 开启
│   │   ├── transition_1.png           # SC-T1 剑选之夜
│   │   ├── transition_2.png          # SC-T2 焰中往事
│   │   ├── transition_3.png           # SC-T3 剑坯将成
│   │   ├── pre_lich.png              # SC-P1 沙下智者
│   │   ├── pre_dragon.png            # SC-P2 焰主守火
│   │   ├── pre_demon.png             # SC-P3 辉光下的暗影
│   │   ├── boss_lich.png             # SC-B1 巫妖战前
│   │   ├── boss_dragon.png           # SC-B2 龙皇战前
│   │   ├── boss_demon.png            # SC-B3 魔王战前
│   │   ├── soul_abyss.png            # SC-2 魂渊之门
│   │   ├── boss_emperor.png          # SC-3 帝王魂魄战
│   │   ├── regent_truth.png          # SC-3.5 侍从千年
│   │   ├── sword_reforge.png         # SC-5 重铸仪式
│   │   ├── unify.png                 # SC-7a 统一大陆
│   │   └── uprising.png              # SC-7b 异军突起
│   ├── portraits/                     # 角色肖像（15 张）
│   │   ├── roland.png                 # 罗兰
│   │   ├── adrian.png                 # 阿德里安
│   │   ├── ezl.png                    # 伊泽尔
│   │   ├── lich_king.png              # 巫妖之王
│   │   ├── karthus.png                # 卡尔萨斯
│   │   ├── dragon_emperor.png         # 赤焰龙皇
│   │   ├── vera.png                   # 薇拉
│   │   ├── seraphim.png               # 赛拉菲姆
│   │   ├── abyss_demon.png            # 深渊魔王
│   │   ├── ignis.png                  # 伊格尼斯
│   │   ├── grim.png                   # 格瑞姆
│   │   ├── emperor_soul.png           # 帝王魂魄
│   │   ├── foreign_commander.png      # 异界统帅
│   │   ├── blind_prophet.png          # 盲眼先知
│   │   └── caravan_leader.png         # 沙下商队领队
│   └── endings/                       # 结局图（9 张）
│       ├── end_monarch.png            # 君主专权
│       ├── end_republic.png          # 共和国联邦
│       ├── end_uprising_monarch.png  # 异军·君主
│       ├── end_uprising_republic.png # 异军·共和国
│       ├── end_purify_mercy.png       # 慈悲净化者
│       ├── end_refusal.png            # 放剑者
│       ├── end_regent.png            # 千年侍从
│       ├── end_lonely.png            # 孤王
│       └── end_defeat.png            # 王国陷落
├── voice/                             # 语音（脚本生成后写入）
│   ├── scenes/                        # 剧情对白语音（按场景 ID 命名）
│   ├── events/                        # 随机事件语音（按事件 ID 命名）
│   ├── endings/                       # 结局语音
│   └── narration/                     # 旁白语音
├── bgm/                               # 背景音乐（10 首，用户手工补入）
│   ├── menu.mp3
│   ├── map.mp3
│   ├── battle_normal.mp3
│   ├── battle_boss.mp3
│   ├── battle_emperor.mp3
│   ├── story_emotional.mp3
│   ├── story_tense.mp3
│   ├── ending_glory.mp3
│   ├── ending_mercy.mp3
│   └── ending_lonely.mp3
└── sfx/                               # 音效（15 个，用户手工补入）
    ├── click.wav
    ├── hover.wav
    ├── battle_hit.wav
    ├── battle_miss.wav
    ├── battle_critical.wav
    ├── level_up.wav
    ├── quest_complete.wav
    ├── quest_new.wav
    ├── gold_gain.wav
    ├── hero_recruit.wav
    ├── castle_build.wav
    ├── diplomacy_success.wav
    ├── war_declare.wav
    ├── sword_reforge.wav
    └── shard_collect.wav
```

## 三个核心产物文件位置

| 产物 | 路径 | 用途 |
| --- | --- | --- |
| **图片提示词** | `scripts/voice/pic_prompt.txt` | 所有剧情场景/角色肖像/结局图的 SDXL 生成提示词，用户手工补入对应路径 |
| **语音生成参数** | `scripts/voice/dialog_voice.txt` | 所有对白的 Edge TTS 生成参数（角色/文本/速率/音调），含调用示例 |
| **语音执行脚本** | `scripts/voice/generate-voice.py` | Python 脚本，调用 edge-tts 库批量生成语音，按角色 voice 参数写入 `src/assets/voice/` 对应路径 |

## 数据 JSON 字段约定

### NarrativeScene（与 `src/types/game.ts:167` 现有接口兼容 + 扩展）

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 场景唯一 ID（对应代码 `narrativeScene.id`） |
| `title` | string | 场景标题 |
| `speaker` | string | 说话人显示名 |
| `characterId` | string | 指向 `characters.json` 角色 id（用于查 TTS 参数） |
| `text` | string | 完整台词文本（含 \n 换行） |
| `portrait` | string | 表情符号（兼容现有 portrait 字段） |
| `choices` | NarrativeChoice[] | 分支数组（与现有接口一致） |
| `mode` | 'choice' \| 'dialogue' | 模式 |
| `mandatory` | boolean | 是否强制观看 |
| `continueLabel` | string | dialogue 模式下继续按钮文本 |
| **`bgImage`** | string \| null | 背景图 key（对应 resource-manifest.imageManifest） |
| **`bgm`** | string \| null | BGM key |
| **`act`** | string | 章节归属 |
| **`trigger`** | string | 触发条件描述 |
| **`triggerCondition`** | string | 可机器判定的触发条件 |
| **`choices[].voice`** | string | 分支台词的语音文件路径（不含扩展名） |
| **`choices[].handler`** | string | 处理逻辑表达式（字符串形式，运行时解析执行） |
| **`choices[].storyFlag`** | string \| null | 选择后置位的旗标 |
| **`choices[].storyDirection`** | string | 剧情走向说明 |

### 字符串 Handler 表达式语法

handler 字段是字符串形式的伪代码，游戏运行时由 `parseHandler` 解析执行：

```text
gold += 500                       # 数值加减
flag.name = true                  # 置旗标
hero.atk += 5                     # 英雄属性
hero.maxHp += 10
targetFaction.relation -= 5       # 势力关系
addTask('Q_royal_tomb')           # 添加任务
triggerBattle('boss_lich')        # 触发战斗
enterBattle()                     # 进入战斗
revealDungeon('dungeon_3')        # 揭示地下城
noOp                              # 无操作
```

## 游戏代码中如何调用 assets 资源

本节给出在 React 组件、Zustand store 和纯规则模块中读取本目录资源的标准方式。
所有示例与现有代码风格一致：`useGameStore` 选择器模式（参见 `src/ui/story/NarrativeDialog.tsx`）、
不破坏 `NarrativeScene`（`src/types/game.ts:167`）和 `Task`（`src/types/game.ts:264`）现有字段。

### 1. 资源调用总览

```
src/assets/data/*.json     ──┐
                             ├─→ import 直读（编译期打包进 bundle，类型安全）
src/assets/data/manifest   ──┘

src/assets/images/*.png    ──→ new URL('./path', import.meta.url).href（Vite 处理）
src/assets/voice/*.mp3     ──→ 同上，或 fetch + URL.createObjectURL
src/assets/bgm/*.mp3       ──→ HTMLAudioElement 流式播放
src/assets/sfx/*.wav       ──→ AudioBuffer 短音效（与现有 AudioManager 配合）
```

**首选静态 import**（编译期打包、HMR 友好、类型推导自动可用）；只有当资源量很大或
需要懒加载时才用 `import.meta.glob`。fetch 仅用于运行时动态生成的资源。

### 2. 加载剧情 JSON 数据

Vite 默认支持 `import json from '...'`，会被打包进 bundle：

```typescript
// src/game/data/narrativeDataLoader.ts （建议新建文件）
import scenesJson from '../../assets/data/narrative-scenes.json'
import eventsJson from '../../assets/data/random-events.json'
import questsJson from '../../assets/data/side-quests.json'
import tasksJson from '../../assets/data/tasks.json'
import charactersJson from '../../assets/data/characters.json'
import manifestJson from '../../assets/data/resource-manifest.json'
import voiceIndexJson from '../../assets/data/voice-index.json'

export interface NarrativeSceneData extends NarrativeScene {
  characterId?: string
  bgImage?: string | null
  bgm?: string | null
  act?: string
  triggerCondition?: string
  choices?: Array<NarrativeChoice & {
    voice?: string
    handler?: string
    storyFlag?: string | null
    storyDirection?: string
  }>
}

export const narrativeScenes = scenesJson as unknown as Record<string, NarrativeSceneData>
export const randomEvents = eventsJson as unknown as {
  events: Array<{ id: string; weight: number; branches: any[] }>
  weightConfig: any
}
export const sideQuests = questsJson as unknown as { quests: any[] }
export const taskTree = tasksJson as unknown as { tasks: any[]; taskTree: any }
export const characters = charactersJson as unknown as { characters: any[] }
export const resourceManifest = manifestJson as unknown as {
  imageManifest: Record<string, Record<string, { path: string; status: string }>>
  voiceManifest: Record<string, any>
  bgmManifest: Record<string, any>
  sfxManifest: Record<string, any>
}
export const voiceIndex = (voiceIndexJson as any).index as Record<string, {
  path: string; character: string; durationEstimate: number
}>
```

> **注意路径**：从 `src/game/data/` 出发到 `src/assets/data/` 是 `../../assets/data/`；
> 若调用点在 `src/stores/game/` 或 `src/ui/`，路径需要相应调整。
> Vite `tsconfig.json` 中已配置 `resolveJsonModule: true`（确认见 `tsconfig.json`）。

### 3. 查询接口（推荐封装为纯函数）

放在 `src/game/data/assetQueries.ts`，UI 与 Store 共享：

```typescript
import { resourceManifest, voiceIndex, characters } from './narrativeDataLoader'

/** 查场景背景图 URL，缺图时返回 null 由 UI 降级到纯色/纹理 */
export function getSceneImageUrl(key: string | null | undefined): string | null {
  if (!key) return null
  const entry = resourceManifest.imageManifest.scenes[key]
  if (!entry || entry.status !== 'ready') return null
  // Vite 静态资源 URL：使用 new URL + import.meta.url 才能在生产构建中正确解析
  return new URL(`../../assets/images/${entry.path}`, import.meta.url).href
}

/** 查角色肖像 URL */
export function getPortraitUrl(characterId: string | null | undefined): string | null {
  if (!characterId) return null
  const entry = resourceManifest.imageManifest.portraits[characterId]
  if (!entry || entry.status !== 'ready') return null
  return new URL(`../../assets/images/${entry.path}`, import.meta.url).href
}

/** 查结局图 URL */
export function getEndingImageUrl(key: string): string | null {
  const entry = resourceManifest.imageManifest.endings[key]
  if (!entry || entry.status !== 'ready') return null
  return new URL(`../../assets/images/${entry.path}`, import.meta.url).href
}

/** 查语音文件 URL（运行时按 voice_id 索引） */
export function getVoiceUrl(voiceId: string): string | null {
  const entry = voiceIndex[voiceId]
  if (!entry) return null
  return new URL(`../../assets/${entry.path}`, import.meta.url).href
}

/** 查 BGM 文件 URL */
export function getBgmUrl(key: string): string | null {
  const entry = resourceManifest.bgmManifest[key]
  if (!entry) return null
  return new URL(`../../assets/${entry.path}`, import.meta.url).href
}

/** 查 SFX 文件 URL */
export function getSfxUrl(key: string): string | null {
  const entry = resourceManifest.sfxManifest[key]
  if (!entry) return null
  return new URL(`../../assets/${entry.path}`, import.meta.url).href
}

/** 查角色 Edge TTS 音色参数（生成语音脚本时使用，运行时无需） */
export function getCharacterVoice(characterId: string) {
  return characters.characters.find(c => c.id === characterId)?.voice
}
```

> **关键**：`new URL('../../assets/...', import.meta.url)` 是 Vite 官方推荐的静态资源引用方式，
> 会被构建工具正确解析为生产环境的资源 URL（带 hash），而不是字面字符串拼接。

### 4. Handler 表达式安全解析

`narrative-scenes.json` / `random-events.json` / `side-quests.json` 中的 `handler` 字段
是字符串形式的伪代码（如 `gold += 500; flag.pragmatic = true`）。**禁止使用 `eval`**，
必须用白名单 AST 解析。建议在 `src/game/utils/handlerParser.ts` 实现：

```typescript
// src/game/utils/handlerParser.ts
import { GameState } from '../../types/game'

type HandlerContext = {
  state: GameState
  heroId?: string
  castleId?: string
  targetFactionId?: string
}

const SUPPORTED_OPS = new Set(['+=', '-=', '='])

/**
 * 解析 handler 表达式并应用到 state（返回不可变副本）。
 * 仅支持以下语法：
 *   gold += 500
 *   gold -= 200
 *   gold = max(0, gold - 300)        （支持 max/min/abs）
 *   flag.name = true
 *   hero.atk += 5                    （需 heroId）
 *   hero.maxHp += 25
 *   targetFaction.relation -= 10     （需 targetFactionId）
 *
 * 不支持：函数调用、循环、条件、嵌套对象访问、任意属性写入。
 */
export function applyHandler(handler: string, ctx: HandlerContext): GameState {
  let state = ctx.state
  for (const line of handler.split(';').map(s => s.trim()).filter(Boolean)) {
    state = applyLine(line, state, ctx)
  }
  return state
}

function applyLine(line: string, state: GameState, ctx: HandlerContext): GameState {
  // 1. 词法分析：识别 lhs op rhs
  const match = line.match(/^(\w+(?:\.\w+)?)\s*(\+=|-=|=)\s*(.+)$/)
  if (!match) throw new Error(`handler 语法不支持: ${line}`)
  const [, lhs, op, rhsRaw] = match
  if (!SUPPORTED_OPS.has(op)) throw new Error(`不支持的运算符: ${op}`)

  const rhs = evalRhs(rhsRaw, state, ctx)

  // 2. 分派到对应字段
  if (lhs === 'gold') return { ...state, resources: { ...state.resources, gold: applyOp(state.resources.gold, op, rhs) } }
  if (lhs === 'wood') return { ...state, resources: { ...state.resources, wood: applyOp(state.resources.wood, op, rhs) } }
  if (lhs === 'ore')  return { ...state, resources: { ...state.resources, ore:  applyOp(state.resources.ore,  op, rhs) } }
  if (lhs === 'gems') return { ...state, resources: { ...state.resources, gems: applyOp(state.resources.gems, op, rhs) } }
  if (lhs === 'food') return { ...state, resources: { ...state.resources, food: applyOp(state.resources.food, op, rhs) } }
  if (lhs.startsWith('flag.')) {
    const flagName = lhs.slice(5)
    const storyFlags = { ...state.storyFlags, [flagName]: op === '=' ? rhs : true }
    return { ...state, storyFlags }
  }
  if (lhs.startsWith('hero.')) {
    if (!ctx.heroId) throw new Error('handler 引用 hero.* 但未传入 heroId')
    return updateHero(state, ctx.heroId, lhs.slice(5), op, rhs)
  }
  if (lhs.startsWith('targetFaction.')) {
    if (!ctx.targetFactionId) throw new Error('handler 引用 targetFaction.* 但未传入 targetFactionId')
    return updateFactionRelation(state, ctx.targetFactionId, op, rhs)
  }
  throw new Error(`handler 不支持的字段: ${lhs}`)
}

function applyOp(current: number, op: string, rhs: number): number {
  if (op === '+=') return current + rhs
  if (op === '-=') return Math.max(0, current - rhs)
  return rhs // '='
}

function evalRhs(expr: string, state: GameState, ctx: HandlerContext): any {
  expr = expr.trim()
  // max(0, gold - 300) 等内置函数
  const fnMatch = expr.match(/^(max|min|abs)\((.+)\)$/)
  if (fnMatch) {
    const [, fn, args] = fnMatch
    const parts = args.split(',').map(s => s.trim())
    const nums = parts.map(p => evalRhs(p, state, ctx))
    if (fn === 'max') return Math.max(...nums)
    if (fn === 'min') return Math.min(...nums)
    if (fn === 'abs') return Math.abs(nums[0])
  }
  // 布尔字面量
  if (expr === 'true') return true
  if (expr === 'false') return false
  // 数字字面量
  const num = Number(expr)
  if (!isNaN(num)) return num
  // 字段引用（如 gold、hero.atk）
  if (expr === 'gold') return state.resources.gold
  // ... 其他字段读取
  throw new Error(`handler 不支持的右值: ${expr}`)
}

// updateHero / updateFactionRelation 略，使用不可变更新
```

**使用约束**：
- 调用方必须传入完整 `ctx`（state + heroId + castleId + targetFactionId），不能在 parser 内读 Zustand。
- 未支持的语法直接抛错，由调用方记录到错误日志，不允许静默跳过。
- 复杂分支（如"在该势力未宣战时才扣关系"）由调用方在调用 `applyHandler` 前后用 if 判断，不要塞进 handler 字符串。

### 5. 与 Zustand gameStore 集成

现有 `useGameStore`（`src/stores/gameStore.ts`）已有 `queueNarrativeScene` /
`resolveNarrativeChoice` 接口。建议在 `stores/game/storyActions.ts` 新增剧情 action
切片，将 JSON 数据接入现有接口：

```typescript
// src/stores/game/storyActions.ts
import { narrativeScenes, randomEvents, sideQuests } from '../../game/data/narrativeDataLoader'
import { applyHandler } from '../../game/utils/handlerParser'
import type { GameState, NarrativeScene } from '../../types/game'

interface StorySlice {
  triggerSceneById: (sceneId: string, ctx?: { heroId?: string; targetFactionId?: string }) => void
  triggerRandomEvent: (turn: number) => void
  triggerSideQuestBranch: (questId: string, branchId: string) => void
  resolveNarrativeChoiceWithData: (choiceId: string) => void
}

export const createStorySlice = (set, get) => ({
  /** 按场景 id 触发剧情（替代写死的 if/else 分支） */
  triggerSceneById: (sceneId, ctx = {}) => {
    const scene = narrativeScenes[sceneId]
    if (!scene) {
      console.warn(`[story] 场景 ${sceneId} 未找到`)
      return
    }
    get().queueNarrativeScene(scene)
  },

  /** 触发随机事件（用 JSON 加权抽取替代 createRandomNarrative） */
  triggerRandomEvent: (turn) => {
    const state = get() as GameState & StorySlice
    if (state.narrativeScene) return // 已有场景时跳过

    const event = weightedPickEvent(randomEvents.events, state)
    if (!event) return
    // 把 JSON 事件转为 NarrativeScene 入队
    const scene: NarrativeScene = {
      id: `random_event_${turn}_${event.id}`,
      title: event.title,
      speaker: event.speaker,
      text: event.text,
      portrait: event.portrait,
      choices: event.branches.map(b => ({ id: b.id, label: b.label, description: b.description })),
      mandatory: true,
      mode: 'choice',
    }
    get().queueNarrativeScene(scene)
    // 把 handler 缓存到 state，resolveNarrativeChoiceWithData 时取出
    set((s) => ({ ...s, _pendingEventHandlers: Object.fromEntries(event.branches.map(b => [b.id, b.handler || ''])) }))
  },

  /** 解析选择：原 resolveNarrativeChoice 仅做外交等少量逻辑，
   *  本函数读取 _pendingEventHandlers，应用 handler 到 state */
  resolveNarrativeChoiceWithData: (choiceId) => {
    const state = get() as GameState & StorySlice & { _pendingEventHandlers: Record<string, string> }
    const handler = state._pendingEventHandlers?.[choiceId]
    if (handler) {
      const newState = applyHandler(handler, { state })
      set(newState as any)
    }
    // 清空待处理 handler 并关闭弹窗
    set((s) => ({ ...s, narrativeScene: null, _pendingEventHandlers: {} }))
  },
})

function weightedPickEvent(events: any[], state: GameState) {
  const candidates = events.filter(e => isEventAvailable(e, state))
  if (candidates.length === 0) return null
  const total = candidates.reduce((sum, e) => sum + (e.weight || 1), 0)
  let r = Math.random() * total
  for (const e of candidates) {
    r -= (e.weight || 1)
    if (r <= 0) return e
  }
  return candidates[candidates.length - 1]
}

function isEventAvailable(event: any, state: GameState): boolean {
  // 根据事件 prerequisites 字段过滤，如：
  // - E15 需要 hero.level >= 5
  // - E20b 需要 flag.missing_investigated
  // - 季节性事件需要特定回合范围
  return true // 简化版
}
```

然后在 `gameStore.ts` 中合并切片：

```typescript
// src/stores/gameStore.ts（修改现有）
import { createStorySlice } from './game/storyActions'

export const useGameStore = create<GameState & StorySlice>((set, get) => ({
  ...createInitialState(),
  ...createStorySlice(set, get),   // 新增
  // 现有 action 不变
}))
```

**兼容性**：现有 `queueNarrativeScene` / `resolveNarrativeChoice` 不改动，
新增的 `triggerSceneById` / `resolveNarrativeChoiceWithData` 是可选的更高级 API。
旧代码可继续按原方式调用，新代码用新接口读取 JSON。

### 6. 在 React 组件中使用

`src/ui/story/NarrativeDialog.tsx` 当前只用 `scene.portrait` 表情符号。
要支持图片/语音/BGM，可扩展为：

```tsx
// src/ui/story/NarrativeDialog.tsx（增量改造）
import { motion } from 'framer-motion'
import { useEffect, useRef } from 'react'
import { useGameStore } from '../../stores/gameStore'
import { getSceneImageUrl, getPortraitUrl, getVoiceUrl, getBgmUrl } from '../../game/data/assetQueries'
import type { NarrativeSceneData } from '../../game/data/narrativeDataLoader'

export function NarrativeDialog() {
  const scene = useGameStore(s => s.narrativeScene) as NarrativeSceneData | null
  const resolveChoice = useGameStore(s => s.resolveNarrativeChoice)
  const audioRef = useRef<HTMLAudioElement | null>(null)

  // 场景切换时：播放 BGM 与角色对白语音
  useEffect(() => {
    if (!scene) return
    if (scene.bgm) {
      const url = getBgmUrl(scene.bgm)
      if (url && audioRef.current) {
        audioRef.current.src = url
        audioRef.current.loop = true
        audioRef.current.play().catch(() => {/* 用户未交互时静默失败 */})
      }
    }
    // 第一段对白的语音（scene 自带或第一个分支）
    const firstVoiceId = scene.choices?.[0]?.voice
    if (firstVoiceId) {
      const url = getVoiceUrl(firstVoiceId)
      if (url) new Audio(url).play().catch(() => {})
    }
    return () => { /* 退出时停止 BGM */ }
  }, [scene?.id])

  if (!scene) return null

  const bgUrl = getSceneImageUrl(scene.bgImage)
  const portraitUrl = getPortraitUrl(scene.characterId)

  return (
    <div className="absolute inset-0 z-[260] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      {/* 背景图（缺图降级到纯色） */}
      {bgUrl && (
        <img src={bgUrl} alt="" className="absolute inset-0 w-full h-full object-cover opacity-50" />
      )}
      <audio ref={audioRef} />
      <motion.div className="...">
        {/* 头像（缺图降级到 emoji） */}
        <div className="...">
          {portraitUrl ? <img src={portraitUrl} alt={scene.speaker} /> : <span>{scene.portrait}</span>}
        </div>
        {/* 对白文本、分支按钮 ... 现有逻辑不变 */}
      </motion.div>
    </div>
  )
}
```

**降级策略**：所有 `getXxxUrl` 返回 `null` 时，UI 必须有回退方案（emoji 替代肖像、纯色背景替代场景图、
无语音继续运行）。这保证资源未补全时游戏仍可玩。

### 7. 与现有 AudioManager 集成

`src/game/audio/AudioManager.ts` 当前用 Web Audio API 程序化生成音效。
引入外部 SFX 文件后，可在该类中扩展一个 `playSfxFile(key)` 方法：

```typescript
// src/game/audio/AudioManager.ts （增量扩展）
import { getSfxUrl } from '../../game/data/assetQueries'

class AudioManagerClass {
  private sfxCache: Map<string, AudioBuffer> = new Map()

  /** 播放外部 SFX 文件（缺资源时回退到现有 playTone 程序化生成） */
  async playSfxFile(key: string) {
    const ctx = this.getContext()
    if (!ctx) return
    const url = getSfxUrl(key)
    if (!url) {
      // 缺资源时降级到现有逻辑
      this.playTone(440, 0.1, 'sine', 0.2)
      return
    }
    let buffer = this.sfxCache.get(key)
    if (!buffer) {
      const resp = await fetch(url)
      const arr = await resp.arrayBuffer()
      buffer = await ctx.decodeAudioData(arr)
      this.sfxCache.set(key, buffer)
    }
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.connect(ctx.destination)
    source.start()
  }
}
```

BGM 推荐用 HTMLAudioElement 而非 Web Audio API（流式播放、节省内存），见上一节示例。

### 8. 资源预加载与加载状态

建议在 `gameStore` 初始化或主菜单页面预加载关键资源，避免首次进入剧情时延迟：

```typescript
// src/ui/pages/MainMenu.tsx （增量）
import { useEffect, useState } from 'react'
import { resourceManifest } from '../../game/data/narrativeDataLoader'

function preloadImage(url: string): Promise<void> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = img.onerror = () => resolve()
    img.src = url
  })
}

export function MainMenu() {
  const [loadingProgress, setLoadingProgress] = useState(0)

  useEffect(() => {
    const allImages = Object.values(resourceManifest.imageManifest).flatMap(group =>
      Object.values(group).filter(e => e.status === 'ready').map(e => e.path)
    )
    let loaded = 0
    allImages.forEach(async (path) => {
      await preloadImage(new URL(`../../assets/${path}`, import.meta.url).href)
      loaded++
      setLoadingProgress(Math.floor(loaded / allImages.length * 100))
    })
  }, [])

  return <div>... loading: {loadingProgress}% ...</div>
}
```

### 9. TypeScript 类型扩展

为了让编译器对 JSON 字段做类型检查，建议在 `src/types/game.ts` 扩展接口
（保留现有字段不动，只追加可选字段）：

```typescript
// src/types/game.ts （增量扩展，不修改现有字段）
export interface NarrativeChoice {
  id: string
  label: string
  description: string
  // 新增可选字段（来自 JSON 数据）
  voice?: string
  handler?: string
  storyFlag?: string | null
  storyDirection?: string
}

export interface NarrativeScene {
  // ... 现有字段不变
  characterId?: string
  bgImage?: string | null
  bgm?: string | null
  act?: string
  trigger?: string
  triggerCondition?: string
}

// 全局旗标系统
export interface GameState {
  // ... 现有字段不变
  storyFlags?: Record<string, boolean>
  oathBroken?: number  // 失誓计数器
}

// 任务系统扩展
export interface QuestObjective {
  id: string
  text: string
  type: 'collect' | 'kill' | 'reach' | 'diplomacy' | 'capture' | 'recruit' | 'tribute' | 'alliance' | 'reforge'
  targetId?: string
  required: number
  progress: number
}

export interface Task {
  // ... 现有字段不变
  act?: number
  prerequisites?: string[]
  unlocks?: string[]
  objectives?: QuestObjective[]
  storyFlags?: string[]
  mandatory?: boolean
  failable?: boolean
}
```

### 10. 调用示例速查

| 场景 | 代码 |
| --- | --- |
| 触发剧情场景 | `useGameStore.getState().triggerSceneById('story_prologue')` |
| 触发随机事件 | `useGameStore.getState().triggerRandomEvent(turn)` |
| 解析分支选择 | `useGameStore.getState().resolveNarrativeChoiceWithData(choiceId)` |
| 在 UI 显示场景背景 | `getSceneImageUrl(scene.bgImage)` |
| 在 UI 显示角色肖像 | `getPortraitUrl(scene.characterId)` |
| 播放对白语音 | `new Audio(getVoiceUrl(choice.voice)).play()` |
| 播放 BGM | `<audio src={getBgmUrl(scene.bgm)} loop />` |
| 播放音效 | `audioManager.playSfxFile('click')` |
| 解析 handler 表达式 | `applyHandler(handler, { state, heroId })` |

## 语音生成步骤（用户执行）

1. **安装 edge-tts 库**（首次）：
   ```powershell
   pip install edge-tts
   ```

2. **查看语音任务清单**：打开 `scripts/voice/dialog_voice.txt`，确认所有待生成语音条目（约 100+ 条）。

3. **执行生成脚本**：
   ```powershell
   python scripts/voice/generate-voice.py
   ```
   脚本会自动读取 `characters.json` 与 `dialog_voice.txt`，调用 edge-tts 接口生成 mp3 文件，按路径写入 `src/assets/voice/` 对应子目录。

4. **检查生成结果**：脚本会输出每条语音的生成状态（成功/失败），失败的条目可手动重试。

## 图片补入步骤（用户手工）

1. **查看图片提示词**：打开 `scripts/voice/pic_prompt.txt`，找到目标图片对应的 SDXL prompt。

2. **使用任意 SDXL 工具生成图片**（如 Stable Diffusion、Midjourney、阿里通义万相、即梦等），将图片按 `resource-manifest.json` 中指定的路径保存到 `src/assets/images/` 对应子目录。

3. **更新清单状态**：生成完成后，将 `resource-manifest.json` 中对应条目的 `status` 从 `"pending"` 改为 `"ready"`。

## 与现有代码兼容性

- `narrative-scenes.json` 的核心字段（id/title/speaker/text/portrait/choices/mode/mandatory/continueLabel）**与现有 `NarrativeScene` 接口（`src/types/game.ts:167`）完全兼容**。
- 新增字段（characterId/bgImage/bgm/act/trigger/triggerCondition/handler/storyFlag/storyDirection）为可选扩展，不影响现有 `queueNarrativeScene` / `resolveNarrativeChoice` 调用。
- `tasks.json` 的核心字段（id/title/description/type/completed/reward/rewardData）**与现有 `Task` 接口（`src/types/game.ts:264`）完全兼容**，新增 `act/prerequisites/objectives/unlocks/storyFlags/failable` 为可选扩展。
- `createInitialTasks`（`src/stores/game/initialState.ts:175`）现有 5 个任务保留不变，新任务作为**追加项**写入 `tasks.json`，由代码后续按 `prerequisites` 链式解锁。

## 旗标系统

所有旗标集中在 `storyFlags` 字段管理，运行时存储于 `GameState.storyFlags: Record<string, boolean>`。
旗标命名约定：

| 前缀 | 含义 | 示例 |
| --- | --- | --- |
| `flag.pragmatic` / `flag.benevolent` 等 | 序章路线选择 | pragmatic / benevolent / seekSword |
| `flag.t1_*` / `flag.t2_*` / `flag.t3_*` | 幕间过渡选择 | t1_resolve / t2_lich / t3_king |
| `flag.p1_*` / `flag.p2_*` / `flag.p3_*` | Boss 前传选择 | p1_freePromise / p2_promise / p3_acknowledge |
| `flag.knows*` | 真相揭示旗标 | knowsRegent / knowsLichOrigin / knowsForeignOrigin |
| `flag.soul*` / `flag.emperor*` | 终章抉择旗标 | soulPurified / soulMerged / emperorResonance / refusedSword |
| `flag.unify_*` / `flag.uprising_*` | 终章主线选择 | unify_solo / uprising_allied |
| `oathBroken` | 失誓计数器（int） | oathBroken++ |
| `flag.*_violator` / `flag.*_betrayed` | 失誓标记 | tomb_violator / letter_burned / exile_betrayed |

## 后续扩展建议

1. **数据加载器**：在 `src/game/data/` 新建 `narrativeDataLoader.ts`，统一加载所有 JSON 并提供类型安全的查询接口。
2. **handler 解析器**：在 `src/game/utils/handlerParser.ts` 实现字符串 handler 的安全解析（白名单函数列表，禁止 eval）。
3. **资源预加载**：在 `gameStore` 初始化时按 `resource-manifest.json` 预加载图片与音频，避免运行时延迟。
4. **旗标管理器**：扩展 `GameState.storyFlags` 字段并提供 `setFlag / hasFlag / countBrokenOaths` 等 helper。
5. **分支覆盖**：根据 `storyFlags` 状态动态调整场景 `text`（如 `flag.knowsRegent` 时摄政官台词变更）—— 可在 `text` 中嵌入 `{{if flag.knowsRegent}}...{{else}}...{{end}}` 模板。
