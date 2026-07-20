# 多轮对话语音支持 · 诊断报告

> 生成日期：2026-07-19
> 范围：`dialog_voice.json` v3.0.0、`narrative-scenes.json`、`random-events.json`、
> 运行时组件 `NarrativeDialog.tsx`、`storyData.ts`、`storyEffects.ts`、`assetQueries.ts`

## 1. 概述

本报告分析剧情系统在「多轮对话顺序播放」能力上的现状与差距。
`dialog_voice.json` v3.0.0 已将 `docs/story-script.md` 中的多轮对话（`dialogs-N`）
和分支走向（`dialogs-N-分支 → 剧情走向`）完整拆分为独立语音条目，并生成
`playbackSequences` 字段（148 组有序 voice_id 列表），供运行时按序播放。

然而，运行时数据文件（`narrative-scenes.json` / `random-events.json`）和
场景编排逻辑（`storyData.ts` / `storyEffects.ts`）尚未完全利用这些新能力。

## 2. 已完成的工作

### 2.1 dialog_voice.json v3.0.0

| 指标 | 数值 |
|---|---|
| 总语音条目 | 195 |
| 主线场景语音 | 101 |
| 结局语音 | 9 |
| 随机事件语音 | 85 |
| playbackSequences 组数 | 148（dialogs 40 / branch 108）|
| index 条目 | 306（canonical 195 + compat 89 + supplementary 11 + legacy 11）|
| index 缺失 | 0 |

关键机制：
- **canonical voice_id**：`scenes/<slug>_d<N>_s<M>`、`scenes/<slug>_<branch>_s<M>`、
  `events/e<N>_<branch>_s<M>`、`endings/<end>_s<M>`
- **compat 别名**：分支 line 1 的旧式 voice_id（无 `_s1` 后缀），指向同一 mp3。
  确保 `narrative-scenes.json` / `random-events.json` 中 `choices[].voice` 引用可解析。
- **补充索引**：扫描运行时数据中 `story-script.md` 未覆盖的 voice 引用（11 条），
  自动添加到 index。
- **storyIdAlias**：4 处 scene id 命名不一致已映射（见 §3.3）。

### 2.2 运行时 helper

`assetQueries.ts` 新增 `getPlaybackSequence(sceneId, segmentId)` 函数，
运行时可通过 `getPlaybackSequence('story_prologue', 'dialogs-1')` 获取
有序 voice_id 列表，再用 `getVoiceUrl()` 逐条解析播放。

`NarrativeDialog.tsx` 已支持 `scene.introVoice` 为数组时按序播放
（`voiceIdx` 状态机 + `ended` 事件推进），基础设施完备。

## 3. 运行时数据局限

### 3.1 场景缺少 introVoice — 开场旁白不播放

**现状**：`narrative-scenes.json` 的 19 个场景均无 `introVoice` 字段。
`storyData.ts` 的 `getNarrativeScene()` 直接展开 JSON 数据，不注入 `introVoice`。

**影响**：`playbackSequences` 中的 `dialogs-N` 序列（如 `story_prologue.dialogs-1`
→ `["scenes/sc0_d1_s1", "scenes/sc0_d1_s2"]`）永远不会被播放。
玩家进入剧情场景时只有文字，没有旁白语音。

**例外**：`getEndingScene()` 显式设置 `introVoice: ending?.introVoice ?? [`endings/${endingId}`]`，
结局场景有开场语音（但仅播放旧式 `endings/<id>` 单条，不播放多轮序列）。

**建议**：在 `getNarrativeScene()` 中注入 `introVoice`：
```ts
const introSeq = getPlaybackSceneSequence(sceneId, 'dialogs-1')
return {
  ...scene,
  introVoice: introSeq ?? scene.introVoice ?? null,
  choices: scene.choices.map(choice => ({ ...choice }))
}
```

> ✅ **已修复（2026-07-20，节点图全量迁移）**：`introVoice` 字段已标记 `@deprecated`，主线 scene 不再设置。开场语音由 `nodes` 中 `intro_1` 等 `dialogue` 节点的 `voices` 数组提供，`dialogs-1` 的多段语音按段拆分到多个 dialogue 节点。详见 §6 节点图全量迁移完成报告。

### 3.2 NarrativeChoice.voice 为单字符串 — 分支多轮对话仅播放第一句

**现状**：`NarrativeChoice.voice` 类型为 `string`（非数组）。`storyEffects.ts`
创建 `_playerchoice` 场景时用 `introVoice: choice.voice`（单条）。
分支 line 2+（NPC 回应等）不会播放。

**影响**：例如 `prologue_ready` 分支在 `story-script.md` 中有 2 轮对话：
1. 罗兰：「给我军费，剑锋自会开路。」→ `scenes/sc0_prologue_ready_s1`（播放 ✓）
2. 阿德里安：「务实如你，倒像先王年轻时的模样。」→ `scenes/sc0_prologue_ready_s2`（不播放 ✗）

`playbackSequences["story_prologue.prologue_ready"]` = `["...s1", "...s2"]`，
但运行时 `choose(choice.id, choice.voice)` 只播放 `choice.voice`（= 旧式
`scenes/sc0_prologue_ready`，经 compat 别名解析到 `...s1` 的 mp3）。

**建议**：将 `NarrativeChoice.voice` 扩展为 `string | string[]`，或在
`storyEffects.ts` 中用 `getPlaybackSceneSequence()` 获取完整序列。

> ✅ **已修复（2026-07-20，节点图全量迁移）**：分支多轮对话通过 `resp_<choiceId>` dialogue 节点的 `voices` 数组承载，从 `playbackSequences[sceneId.choiceId]` 重建完整语音序列（如 `prologue_ready` 的 s1+s2 两段都会按序播放）。`choice.voice` 单字段仅在 choice 节点的 `choices[]` 中保留为选项点击音效，不再作为分支对话的完整语音来源。详见 §6 节点图全量迁移完成报告。

### 3.3 scene id 命名不一致（已修复）

`story-script.md` 与 `narrative-scenes.json` 有 4 处 scene id 不同：

| story-script.md | narrative-scenes.json | 场景 |
|---|---|---|
| `story_soul_recover` | `story_soul_decision` | SC-4 收复帝王魂魄 |
| `story_reforge` | `story_sword_reforge` | SC-5 重铸帝王之剑 |
| `story_unify_intro` | `story_unify` | SC-7a 统一大陆 |
| `story_uprising_intro` | `story_uprising` | SC-7b 异军突起 |

**已修复**：`generate-dialog-voice.mjs` 的 `storyIdAlias` 映射表确保
`playbackSequences` 的 key 使用 `narrative-scenes.json` 的 scene id。

### 3.4 运行时分支与 story-script.md 不一致

`random-events.json` 和 `narrative-scenes.json` 中有 11 个分支的 voice 引用
不在 `story-script.md` 中（设计文档已重命名或未覆盖）：

| 运行时 voice 引用 | 来源文件 |
|---|---|
| `events/e3_envoy_reception` | random-events.json E3 |
| `events/e4_militia_enlist` | random-events.json E4 |
| `events/e4_militia_garrison` | random-events.json E4 |
| `events/e5_blacksmith_commission` | random-events.json E5 |
| `events/e5_blacksmith_refuse` | random-events.json E5 |
| `events/e6_prophecy_ask` | random-events.json E6 |
| `events/e6_prophecy_dismiss` | random-events.json E6 |
| `events/e7_locust_relieve` | random-events.json E7 |
| `events/e9_cult_destroy` | random-events.json E9 |
| `events/e9_cult_watch` | random-events.json E9 |
| `scenes/sc2_soul_direct` | narrative-scenes.json SC-2 |

**已修复**：`generate-dialog-voice.mjs` 的补充索引扫描自动将这些条目
添加到 `index`（指向磁盘上已有的旧式 mp3 文件）。

**建议**：长期应统一 `story-script.md` 与运行时数据的分支命名。

### 3.5 随机事件缺少 introVoice

**现状**：`storyData.ts` 的 `pickRandomEvent()` 构造 `NarrativeScene` 时不设置
`introVoice`。随机事件只有玩家选择时播放 `choice.voice`，没有旁白开场。

**影响**：`playbackSequences` 中有 `event_caravan.dialogs-1` 等事件开场序列，
但运行时不查询它们。

**建议**：在 `pickRandomEvent()` 中注入 `introVoice`：
```ts
const eventStoryId = eventStoryIdMap[eventId] // E1 → event_caravan 等
const introSeq = getPlaybackSceneSequence(eventStoryId, 'dialogs-1')
return {
  ...,
  introVoice: introSeq ?? null
}
```

> ✅ **已修复（2026-07-20，节点图全量迁移）**：`pickRandomEvent` 不再设置 `introVoice`，改为调用 `expandSceneToNodes(reconstructed, event.code)` 自动展开为节点图。事件开场语音由 `intro` dialogue 节点的 `voices` 提供（从 `playbackSequences[eventCode.dialogs-1]` 重建）。详见 §6 节点图全量迁移完成报告。

### 3.6 _playerchoice / _response 两阶段流程不支持多轮

**现状**：`storyEffects.ts` 在玩家选择后创建 `_playerchoice` 场景
（玩家台词 + `choice.voice`），继续后创建 `_response` 场景
（NPC 回应 + `responseVoice`）。两者都是单条语音。

**影响**：分支的多轮对话（如罗兰→阿德里安→旁白）被压缩为「玩家一句 + NPC 一句」，
中间的旁白和额外对话轮次丢失。

**建议**：该流程已通过 `_playerchoice` + `_response` 两阶段实现了基础的多轮感。
要完整支持，需将 `choice.voice` 改为引用 `playbackSequences` 序列，
或为 `_response` 场景注入分支的 line 2+ 序列。

> ✅ **已修复（2026-07-20，节点图全量迁移）**：`_playerchoice/_response` 两阶段补丁已从 `storyEffects.ts` 删除。节点图模式下 `choice` 节点 → `resp_<choiceId>` dialogue 节点会播放完整回应语音序列（`playbackSequences[sceneId.choiceId]` 的 s1/s2/... 都会按序播放），无需暂存回应数据。详见 §6 节点图全量迁移完成报告。

## 4. 验证结果

| 检查项 | 结果 |
|---|---|
| playbackSequences 内部一致性 | ✅ 0 缺失（195/195 可解析）|
| narrative-scenes choices[].voice | ✅ 0 缺失（46/46 可解析）|
| random-events branches[].voice | ✅ 0 缺失（53/53 可解析）|
| narrative-scenes 无 dialogs 序列 | ✅ 0（19/19 场景都有对应序列）|
| TypeScript 编译 | ✅ assetQueries.ts 无错误 |

## 5. 结论与优先级

| 优先级 | 工作项 | 复杂度 |
|---|---|---|
| P0 | `getNarrativeScene()` 注入 `introVoice`（`playbackSequences` → `dialogs-1`）| ✅ 已完成（节点图迁移） |
| P1 | `pickRandomEvent()` 注入事件开场 `introVoice` | ✅ 已完成（节点图迁移） |
| P2 | `NarrativeChoice.voice` 扩展为数组支持 | ✅ 已完成（节点图迁移） |
| P3 | 统一 `story-script.md` 与运行时数据的分支命名 | 高（需同步 story-effects.json） |

**所有 P0-P2 工作项已通过节点图全量迁移完成**。详见 §6。

`dialog_voice.json` v3.0.0 的数据层已就绪（`playbackSequences` + `index` +
`compat` 别名 + 补充索引 + 运行时 helper）。剩余工作集中在场景编排层
（`storyData.ts` / `storyEffects.ts`）将 `playbackSequences` 接入 `introVoice`，
不涉及语音生成或数据格式变更。

---

## 6. 节点图全量迁移完成报告（2026-07-20）

### 6.1 迁移范围

- **19 个主线 scene** 全部从旧格式（`introVoice`/`text`/`mode`/`choices`）迁移到显式 `nodes` + `startNodeId` 字段
- **5 个核心代码文件**改造：
  - `src/types/game.ts`：`introVoice`/`text`/`mode`/`choices` 标记 `@deprecated` 并改为可选
  - `src/game/story/storyData.ts`：`getNarrativeScene` 直接返回节点图，不再设置旧字段；`getEndingScene`/`pickRandomEvent` 删除 `introVoice` 设置
  - `src/game/story/storyEffects.ts`：删除 `_playerchoice/_response` 两阶段补丁（原 L144-237）
  - `src/ui/story/useNarrativeNode.ts`：删除旧格式回退分支，改为节点图 + `FALLBACK_CONTEXT`
  - `src/ui/story/NarrativeDialog.tsx`：删除 `legacyVoices` 派生与旧格式回退，`choose()` 简化

### 6.2 多轮对话支持

- 19 个 scene 的 `dialogs-1` 多段语音按段拆分到多个 `dialogue` 节点
  - 如 `story_prologue`: `intro_1(s1) → intro_2(s2) → choose → resp_*`
  - `story_boss_emperor` 拆分为 6 个 intro 节点（`intro_1..6(s1..s6)`）
- 节点图模型本身是有向图，支持任意拓扑（`choice → dialogue → choice` 链），当前数据为单轮结构但引擎层已就绪
- 分支回应语音通过 `resp_<choiceId>` dialogue 节点的 `voices` 数组完整播放（如 `prologue_ready` 的 s1+s2 两段都会按序播放）

### 6.3 introVoice 字段处理

- `introVoice` 字段标记为 `@deprecated`，类型保留为可选（向后兼容旧存档）
- 主线 scene 不再设置 `introVoice`（`getNarrativeScene` 直接返回节点图）
- random events / side quests / endings 通过 `expandSceneToNodes` 自动展开，不再被 `NarrativeDialog` 直接消费
- 旧字段 `text`/`mode`/`choices` 同样标记 `@deprecated`，仅在 `expandSceneToNodes` 输入路径中保留

### 6.4 验证结果

- **`node scripts/audit-story-loading.mjs`**：新增 9 项节点图结构审计，19/19 scene 全部通过，0 issue
  - nodes 数组非空、startNodeId 指向存在、nodes[].id 唯一、dialogue.next 指向存在、choice.choices[].next 指向存在、无环检测、至少一个 end=true 节点、dialogue.voices 引用可解析、scene 级旧字段清理
- **`npm.cmd run build`**：本次迁移引入的 6 个 TS 错误已全部修复（`scene.choices` 可选化导致的 null check + 删除补丁代码导致的未使用导入）；剩 5 个预存 TS 错误与本次迁移无关
- 详见 `docs/story-node-graph-design.md` 设计文档

### 6.5 已知限制

- 19 个 scene 的节点图拓扑仍为 `intro_* → choose → resp_*` 单轮结构（dialogue 节点数从 1 增加到 N）
- random events / side quests 仍走 `expandSceneToNodes` 自动展开路径，未显式迁移到节点图
- 未生成新语音文件，新增 dialogue 节点的 `voices` 为空数组（仅字幕，如 `story_soul_abyss.end_soul_direct`）
