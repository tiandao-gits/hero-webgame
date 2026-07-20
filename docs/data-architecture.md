# 剧情数据架构与单一事实源设计

> 状态：已实施（2026-07-20）
> 适用范围：`src/assets/data/` 下 narrative / random-events / tasks / dialog_voice 系列数据
> 关联脚本：`scripts/verify-data-dedup.mjs`、`scripts/validate-playback-sequences.mjs`
> 关联代码：`src/game/story/assetQueries.ts`、`src/game/story/storyData.ts`

## 0. 设计目标

旧的数据布局中，`narrative-scenes.json` 的 `scene.text` / `choice.description`
与 `random-events.json` 的 `event.text` 是**与 `dialog_voice.json` 完全重复**
的对白文本：开发者每改一句台词都需要同步修改 2~3 个文件，长期存在口径漂移
（一句话在 `dialog_voice.json` 改了，但 `narrative-scenes.json` 没跟上）。

本次重构的核心目标：

1. **去重**：去掉 `narrative-scenes.json` 与 `random-events.json` 中的对白文本，
   所有对白文本由 `dialog_voice.json` 唯一存储。
2. **运行时重建**：游戏加载剧情时，由 `dialog_voice.json` 的 `playbackSequences`
   + `voices[].text` 反查出场景字幕、分支选项文案，避免冗余。
3. **合并**：把 `side-quests.json` 合并到 `tasks.json`，使任务树只有单一入口。

## 1. 单一事实源：dialog_voice.json

### 1.1 角色与定位

`dialog_voice.json` 从「语音生成产物」升级为「对白文本 + 语音播放的统一事实源」：

| 字段 | 角色 |
|---|---|
| `voices[]` | 对白文本唯一来源（`voiceId` → `text` / `characterId` / TTS 参数）|
| `playbackSequences` | 场景/分支到 `voiceId` 序列的映射（`<sceneId>.<segmentId>` 键）|
| `index` | `voiceId` → 音频文件路径（运行时 `getVoiceUrl` 使用）|

### 1.2 三向 ID 映射

`voices[]` 中每条记录包含 3 个可选 ID 字段，均映射到同一份文本：

- `voiceId`：canonical ID（如 `scenes/sc0_d1_s1`）
- `legacyVoiceId`：旧版 ID（用于向后兼容旧数据/存档引用）
- `compatAlias`：兼容别名（如 `scenes/sc2_soul_enter` 是
  `scenes/sc2_soul_enter_s1` 的别名，对应同一 mp3 文件）

`assetQueries.ts` 启动时预构建三向倒排索引 `voiceTextById` / `voiceCharacterById`，
让任意 ID 形式都能 O(1) 反查到文本与说话人。

### 1.3 playbackSequences 键约定

| 键格式 | 用途 | 示例 |
|---|---|---|
| `<sceneId>.dialogs-1` | 场景开场对白（多段拼接为字幕）| `story_prologue.dialogs-1` |
| `<sceneId>.<choiceId>` | 分支选项的玩家开口台词（取 `[0]`）| `story_prologue.prologue_ready` |
| `gameOver.<endingId>` | 结局开场对白（注意：**无 `.dialogs-1` 后缀**）| `gameOver.end_monarch` |
| `<eventCode>.dialogs-1` | 随机事件开场对白 | `event_caravan.dialogs-1` |

> ⚠️ 结局场景的 playbackSequence key 不带 `.dialogs-1`，这是历史约定，
> `storyData.ts::getEndingScene` 中专门用 `getPlaybackSequence('gameOver', endingId)`
> 而非 `getSceneSubtitle` 处理。

## 2. narrative-scenes.json v2.0.0

### 2.1 字段变更

| 字段 | 旧版（v1） | 新版（v2.0.0） |
|---|---|---|
| `scene.text` | 必填，对白全文 | **可选**；缺省时由 `playbackSequences[<id>.dialogs-1]` 重建 |
| `choice.description` | 必填，玩家台词 | **可选**；缺省时由 `playbackSequences[<sceneId>.<choiceId>][0]` 或 `choice.voice` 重建 |
| `endingScenes[].text` | 必填 | 已移除；由 `playbackSequences[gameOver.<id>]` 重建 |
| `scene.characterId` | 可选 | 同左（语音生成用）|

### 2.2 实际数据

- 19 个场景中：18 个移除 `text`（由 dialog_voice 重建），1 个保留
  （`story_epilogue`，无对应 playbackSequence，作为无语音兜底）
- 46 个 choices：全部移除 `description`（由 dialog_voice 重建）
- 9 个 endingScenes：全部移除 `text`（由 `gameOver.<id>` 重建）

### 2.3 字段保留原则

`narrative-scenes.json` 只保留「不能从 dialog_voice 推导」的字段：

| 保留 | 移除 |
|---|---|
| `id` / `act` / `trigger` / `triggerCondition` | ~~`text`~~（可重建）|
| `speaker`（显示名） / `characterId` | ~~`choice.description`~~（可重建）|
| `title` / `portrait` / `bgImage` / `bgm` | |
| `mode` / `mandatory` / `continueLabel` | |
| `choices[].id` / `label` / `voice` / `reward` / `handler` / `storyFlag` / `storyDirection` | |
| `introVoice`（部分场景显式声明）| |

## 3. random-events.json v2.0.0

### 3.1 字段变更

| 字段 | 旧版（v1） | 新版（v2.0.0） |
|---|---|---|
| `event.text` | 必填 | 已移除；由 `playbackSequences[<code>.dialogs-1]` 重建 |
| `event.code` | 部分 E4/E5/E6 与 playbackSequences 不一致 | **已修正**：`event_militia→event_volunteers`、`event_blacksmith→event_smith`、`event_prophecy→event_oracle` |
| `branches[].description` | UI 短提示 | **保留**（见下）|

### 3.2 为什么 `branches[].description` 不是冗余？

经详细比对，`branches[].description`（如「亏钱换物资」「赚快钱失物资」）
是 **UI 层的简短后果提示**，与 `voice` 朗读的完整玩家台词文本是不同语义：

- `voice` 朗读的是：「我出兵护送你们过境，路费从我这出。」
- `description` 显示的是：「亏钱换物资」

两者用途不同，因此 `description` 保留。

### 3.3 实际数据

- 21 个事件：全部移除 `text`，由 `playbackSequences[<code>.dialogs-1]` 重建
- 53 个 branches：全部保留 `description`（UI 短提示，非冗余）

## 4. tasks.json v3.0.0：合并 side-quests

### 4.1 合并原因

- `side-quests.json` 与 `tasks.json` 字段结构高度相似：都有 `id` / `title` /
  `description` / `type` / `prerequisites` / `objectives` / `reward`。
- `side-quests.json` 独有的 `branches` 字段是「支线任务的多分支抉择」，
  与 `tasks.json` 的「任务目标」是互补关系，可统一到 `Task` 类型上。
- 拆分两个文件没有领域边界收益，反而使「任务树」概念割裂。

### 4.2 合并方案

`tasks.json` v3.0.0：

- 旧 9 个 task（8 main + 1 boss）+ 10 个 side-quest = **19 个任务**
- 类型分布：8 main / 10 side / 1 boss
- 7 个 side 任务带 `branches` 字段（共 17 个分支）

`Task` 类型（`src/types/game.ts`）新增可选字段：

```typescript
export interface Task {
  // ... 原有字段
  /** 支线抉择分支（可选；合并自原 side-quests.json 的 branches）。
   *  仅 side 类型且涉及剧情选择时存在。每个分支引用 NarrativeChoice 字段，
   *  voice/responseVoice 字段指向 dialog_voice.json 中的 voiceId。
   *  description 字段为 UI 短提示（如 "亏钱换物资"），与 voice 朗读文本非冗余。 */
  branches?: NarrativeChoice[]
}
```

`storyData.ts::getSideQuestScene` 直接从 `tasks[]` 中读取带 `branches` 的
side 任务，构造 `story_sidequest_<taskId>` 场景，无需另开 side-quests 文件。

### 4.3 兼容性

- `tasks.json` 数组扩展是**纯增量**：原 9 个 task 字段未变。
- `Task.branches` 是可选字段：不读取它的代码无任何影响。
- 旧存档中的 `state.tasks` 数组仍然兼容（不依赖 branches 字段）。

## 5. 运行时数据流

```
游戏启动
  ├─ import dialog_voice.json
  │    └─ assetQueries.ts 预构建 voiceTextById / voiceCharacterById 三向索引
  ├─ import narrative-scenes.json（仅结构 + 旗标 + 奖励，无对白文本）
  ├─ import random-events.json（仅结构 + UI 提示，无对白文本）
  └─ import tasks.json（含 main + side + branches）

进入剧情场景（如 story_prologue）
  └─ storyData.getNarrativeScene(sceneId)
       ├─ 从 narrative-scenes.json 读结构
       ├─ text: 若 JSON 有 text → 直接用；否则 getSceneSubtitle(sceneId)
       │    └─ playbackSequences[story_prologue.dialogs-1]
       │         → [scenes/sc0_d1_s1, scenes/sc0_d1_s2]
       │         → 各 voiceId 查 voiceTextById → 拼接为字幕
       └─ choices[].description: 若 JSON 有 → 直接用；否则
            getChoiceLine(sceneId, choiceId, choice.voice)
            └─ playbackSequences[story_prologue.prologue_ready][0]
                 → scenes/sc0_prologue_ready → "给我军费，剑锋自会开路。"

播放语音
  └─ assetQueries.getVoiceUrl(voiceId) → 实际 mp3 URL
       └─ dialog_voice.index[voiceId].path → bundledAssets 解析
```

## 6. 关键 API

`src/game/story/assetQueries.ts`：

| 函数 | 用途 |
|---|---|
| `getVoiceText(voiceId)` | 按 voiceId（支持三种 ID 形式）反查对白文本 |
| `getVoiceCharacter(voiceId)` | 按 voiceId 反查说话人 characterId |
| `getPlaybackSequence(sceneId, segmentId)` | 取场景某段落的 voiceId 序列 |
| `getSceneSubtitle(sceneId)` | 重建场景开场字幕（dialogs-1 拼接）|
| `getChoiceLine(sceneId, choiceId, fallbackVoiceId)` | 重建分支选项的玩家台词 |
| `getVoiceUrl(voiceId)` | voiceId → mp3 URL（运行时播放）|

`src/game/story/storyData.ts`：

| 函数 | 变更 |
|---|---|
| `getNarrativeScene(sceneId)` | 重写：从 dialog_voice 重建 text / choice.description |
| `getEndingScene(state, outcome)` | 重写：从 `gameOver.<id>` 重建结局字幕 |
| `pickRandomEvent(turn, state)` | 重写：从 `<eventCode>.dialogs-1` 重建事件字幕 |
| `getSideQuestScene(taskId)` | 重写：从 tasks[] 中 branches 字段构造（替代 side-quests.json）|
| `createStoryTasks()` | 不变：tasks.json v3 schema 兼容 |
| `getRandomEventCode` / `chooseEndingId` | 不变 |

## 7. 验证

### 7.1 自动化验证脚本

`scripts/verify-data-dedup.mjs`：枚举所有 scene / choice / ending / event，
模拟运行时重建流程并断言重建结果非空。当前全绿：

```
=== narrative-scenes.json 重建验证 ===
scenes.text: 18 重建成功, 1 显式保留, 0 失败
choices.description: 46 重建成功, 0 显式保留, 0 失败

=== endingScenes 重建验证 ===
endings: 9 重建成功, 0 失败

=== random-events.json 重建验证 ===
events: 21 重建成功, 0 失败

=== tasks.json 合并验证 ===
总任务数: 19
重复 ID: 无
带 branches 的任务: 7

=== 总结 ===
✅ 所有运行时重建路径都有效，无空文本
✅ tasks.json 任务 ID 无重复
```

`scripts/validate-playback-sequences.mjs`：检查 dialog_voice.json 中
playbackSequences 引用的 voiceId 是否都存在 voices[] 中（避免孤儿引用）。

### 7.2 手动验证场景

| 场景 | 验证点 |
|---|---|
| 新游戏 → 序章 | `story_prologue` 字幕与 3 个选项文案正确显示 |
| Act I 完成 → 幕间 | `story_transition_1` 字幕与 3 个分支文案正确 |
| 任意随机事件 | 事件字幕与分支 UI 提示同时正确（证明 description 与 text 互不干扰）|
| 结局 | 9 种结局字幕均正确（注意 gameOver.<id> key 约定）|
| 支线任务（如 Q_tribe_feud）| `story_sidequest_Q_tribe_feud` 场景构造与 4 个分支文案正确 |

## 8. 已知限制与后续工作

### 8.1 story_epilogue 仍保留 text 字段

`story_epilogue` 是终章尾声场景，没有对应的 `playbackSequences` 条目
（设计上没有语音，只是纯文字尾声）。因此保留 `text` 字段作为兜底。

### 8.2 side-quest branches.voice 部分为孤儿引用

合并自原 side-quests.json 的部分 `branches[].voice`（如 `quests/q_xxx_yyy`）
在 dialog_voice.json 中没有对应记录。这是历史遗留：原本就未生成对应语音文件。
当前行为：`getVoiceUrl` 返回 `null` → 该分支不播放语音，UI 仍正常显示
（description 来自 fallback `choice.label`）。后续若补齐语音，需在
dialog_voice.json 中新增对应 voices[] 与 index 条目。

### 8.3 预存在的 TypeScript 错误

`npm run build` 仍报告 7 个错误，分布在 `storyEffectEngine.ts` /
`storyEffects.ts` / `saveStore.ts` / `CastlePanel.tsx` / `TaskPanel.tsx`。
经 git status 核对，这些文件均未被本次修改触及，错误属预存在问题
（项目记忆中提及「用户表示 P0 已修复，要求修复其他问题」即指此类剩余项）。
本次数据重构未引入新的 TypeScript 错误。

### 8.4 下游消费者无需修改

- `gameStore.ts` / `initialState.ts`：调用 `createStoryTasks()`，签名未变。
- `TaskPanel.tsx`：通过 `state.tasks` 消费任务列表，新 `branches` 字段为
  可选，不影响渲染。
- `NarrativeDialog.tsx`：通过 `scene.text` / `scene.choices[].description`
  消费场景数据，运行时已由 `storyData.ts` 重建，UI 层无感知。
- `storyProgression.ts` / `storyEffects.ts`：仅调用 storyData.ts 导出函数，
  签名未变。

## 9. 修改原则对照（AGENTS.md §4）

| 原则 | 本次实施 |
|---|---|
| 先定位事实来源和调用链 | 确认 dialog_voice.json 为对白唯一事实源；storyData.ts 为唯一加载入口 |
| 保持现有公开 API | storyData.ts 公开函数签名未变；Task 类型只增不减 |
| 使用不可变更新 | 重构为只读 JSON 导入 + 纯函数重建，无运行时写回 |
| 新增规则优先纯函数 | assetQueries.ts 全部为纯函数（预构建索引 + 查询），不读 Zustand |
| 避免运行时循环依赖 | assetQueries.ts 仅依赖 JSON 导入；storyData.ts 单向依赖 assetQueries |

## 10. 修改清单

### 数据文件

| 文件 | 类型 | 变更 |
|---|---|---|
| `src/assets/data/narrative-scenes.json` | 修改 | v1 → v2.0.0：移除 18/19 scene.text、46 choice.description、9 endingScenes.text；修复 soul_direct 孤儿 voice 引用 |
| `src/assets/data/random-events.json` | 修改 | v1 → v2.0.0：移除 21 event.text；修正 E4/E5/E6 code 字段 |
| `src/assets/data/tasks.json` | 修改 | v2 → v3.0.0：合并 10 个 side-quest，新增 branches 字段 |
| `src/assets/data/side-quests.json` | 删除 | 内容已并入 tasks.json |
| `src/assets/data/dialog_voice.json` | 未改 | 作为权威数据源 |

### 代码文件

| 文件 | 类型 | 变更 |
|---|---|---|
| `src/game/story/assetQueries.ts` | 新增 | 三向 ID 索引、getVoiceText、getSceneSubtitle、getChoiceLine |
| `src/game/story/storyData.ts` | 重写 | 全部场景/事件/结局/支线改为从 dialog_voice 重建文本 |
| `src/types/game.ts` | 修改 | Task 接口新增可选 `branches?: NarrativeChoice[]` |

### 脚本文件（一次性工具）

| 文件 | 用途 |
|---|---|
| `scripts/refactor-narrative-scenes.mjs` | 一次性数据重构脚本（narrative-scenes.json）|
| `scripts/refactor-random-events.mjs` | 一次性数据重构脚本（random-events.json）|
| `scripts/merge-tasks-sidequests.mjs` | 一次性合并脚本（tasks.json + side-quests.json）|
| `scripts/verify-data-dedup.mjs` | 运行时重建验证脚本（可重复运行）|
