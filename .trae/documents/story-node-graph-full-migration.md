# 剧情节点图全量迁移与多轮对话支持 · 实施计划

> 创建日期：2026-07-20
> 范围：`src/assets/data/narrative-scenes.json`、`src/game/story/*`、`src/ui/story/*`、`src/stores/game/diplomacyActions.ts`、`src/stores/saveStore.ts`、`src/types/game.ts`、`docs/story-script.md`、`docs/story-node-graph-design.md`、`scripts/audit-story-loading.mjs`
> 前置工作：上一会话已完成节点图引擎骨架（`nodeGraph.ts`、`useNarrativeNode.ts`、`story_act1` 单场迁移、`storyEffects.ts` 守卫、`saveStore.ts` 旧字段清理、`NarrativeDialog.tsx` 适配）

---

## 1. 背景与用户决策

### 1.1 用户反馈的核心问题

> 「应该是 introVoice 字段本身具备问题，不应该这个逻辑，这是默认了剧情一开始是旁白，但是实际不一定有，而且可能是其他人物的语音，应该按照剧本的顺序，调用 dialog_voice.json。可能是有多轮的对话后才进入分支选择，而且分支选择也不止一个，中间可能穿插很多剧情对话。这些你要分析下 narrative-scenes.json 设计是否合理」

### 1.2 探索结论

| 探索项 | 结论 |
|---|---|
| `introVoice` 字段语义 | 类型 `string\|string[]`，从 `playbackSequences[sceneId.dialogs-1]` 重建。字段名暗示"单一开场语音"，但 dialogs-1 实际包含旁白+多角色对话，**字段命名与语义不符** |
| story-script.md 剧本结构 | §5 开头声明"dialogs-x 后面还可以出现多个 dialogs-y 和 dialogs-y-分支，用于多轮对话与选择"，但**实际 19 个 scene 全部只用 dialogs-1**，无 dialogs-2/3/N |
| dialog_voice.json playbackSequences | 40 组 dialogs 全部是 `dialogs-1`，0 组 `dialogs-2/3/N`。诊断报告中"已将多轮拆分"的说法与实际数据不符 |
| `expandSceneToNodes` 自动展开 | 把旧 scene 展开为 `intro → choose → resp_<choiceId>` 三段式。**节点图本身是有向图，理论上支持任意拓扑**（多 dialogue + 多 choice 穿插），但当前数据只有单轮 |
| narrative-scenes.json schema 冗余 | 节点图模式下 `introVoice`/`text`/`mode`/`choices` 都被 `nodes` 替代。19 个 scene 中仅 `story_act1` 完成显式节点图迁移，其余 18 个仍走 `expandSceneToNodes` 自动展开回退 |
| 旧 `_playerchoice/_response` 补丁 | storyEffects.ts L144-237 实现"玩家台词→NPC 回应"两阶段流程，把多轮对话压缩为"玩家一句+NPC 一句"。节点图模式下已有 `isNodeGraphMode` 守卫跳过，但代码仍残留 |

### 1.3 用户确认的 6 项设计决策

| # | 问题 | 用户决策 |
|---|---|---|
| 1 | 节点图迁移路线 | **全部显式迁移+清理旧字段** |
| 2 | 多轮对话支持范围 | **全面改写剧本为多轮** |
| 3 | introVoice 字段处理 | **立即停止使用** |
| 4 | 多轮拆分策略 | **重新撰写开场+扩展** |
| 5 | 实施阶段 | **一次性全部完成** |
| 6 | 语音处理 | **不生成新语音**（仅运用现有 195 个） |

### 1.4 决策间的兼容性处理

决策 4（重新撰写开场）与决策 6（不生成新语音）表面冲突，实际可调和：

- **重新撰写开场**：把现有 `dialogs-1` 的多段 voice（如 `sc0_d1_s1, sc0_d1_s2`）按角色/旁白边界拆分到多个 dialogue 节点，**复用现有语音文件**，仅重新组织节点拓扑
- **扩展**：在 resp 节点后增加可选的 `dialogue → choice` 链路（"选择后再对话→再选择"），新增 dialogue 节点的 voices 为空数组（仅字幕，无语音）
- 副作用：新创作字幕文本由 `dialogue.text` 字段直接写入 JSON（与 `story_epilogue` 现有做法一致）

---

## 2. 数据模型设计

### 2.1 NarrativeScene 最终 schema（清理旧字段后）

```typescript
export interface NarrativeScene {
  // ===== 元数据（保留）=====
  id: string
  act?: string
  trigger?: string
  triggerCondition?: string
  speaker: string
  characterId?: string
  title: string
  portrait?: string
  bgImage?: string | null
  bgm?: string | null
  mandatory?: boolean
  continueLabel?: string
  // ===== 节点图（唯一运行时结构）=====
  nodes: NarrativeNode[]
  startNodeId: string
  currentNodeId?: string  // 运行时字段，不持久化
  // ===== 已删除的旧字段 =====
  // introVoice?: string | string[]    ← 删除
  // text?: string                     ← 删除（节点图模式下由 dialogue.text 提供）
  // mode?: 'choice' | 'dialogue'      ← 删除（节点类型决定行为）
  // choices?: NarrativeChoice[]       ← 删除（由 choice 节点的 choices 提供）
}

export interface NarrativeDialogueNode {
  id: string
  type: 'dialogue'
  voices?: string[]          // 可空：仅字幕，无语音
  text?: string              // 可空：由 voices 反查 getVoiceText 重建
  speaker?: string           // 可覆盖 scene.speaker
  characterId?: string       // 可覆盖 scene.characterId
  next?: string              // 跳转到下一节点
  end?: boolean              // true 表示场景结束
}

export interface NarrativeChoiceEdge {
  id: string
  label: string
  description?: string
  voice?: string
  next: string               // 必填：跳转到下一节点
  handler?: string
  storyFlag?: string | null
  storyDirection?: string
}

export interface NarrativeChoiceNode {
  id: string
  type: 'choice'
  prompt?: string
  choices: NarrativeChoiceEdge[]
}

export type NarrativeNode = NarrativeDialogueNode | NarrativeChoiceNode
```

### 2.2 19 个 scene 的多轮节点图设计

每个 scene 把 `dialogs-1` 的 voice 段按"角色/旁白边界"拆分到多个 dialogue 节点，串成 `intro_1 → intro_2 → ... → choose → resp_<choiceId>` 链。无 dialogs-1 段的 scene（如 story_epilogue）使用单个 dialogue 节点（仅 text）。

| Scene | dialogs-1 段数 | 节点图拓扑 |
|---|---|---|
| story_prologue | 2 | intro_1(s1) → intro_2(s2) → choose → resp_* |
| story_act1 | 3 | intro_1(s1) → intro_2(s2) → intro_3(s3) → choose → resp_*（已迁移，需重命名为 intro_1/2/3）|
| story_transition_1 | 5 | intro_1..5(s1..s5) → choose → resp_* |
| story_pre_lich | 5 | intro_1..5(s1..s5) → choose → resp_* |
| story_pre_dragon | 4 | intro_1..4(s1..s4) → choose → resp_* |
| story_pre_demon | 5 | intro_1..5(s1..s5) → choose → resp_* |
| story_boss_lich | 1 | intro_1(s1) → choose → resp_* |
| story_boss_dragon | 1 | intro_1(s1) → choose → resp_* |
| story_boss_demon | 1 | intro_1(s1) → choose → resp_* |
| story_transition_2 | 4 | intro_1..4(s1..s4) → choose → resp_* |
| story_soul_abyss | 1 | intro_1(s1) → choose → resp_* |
| story_boss_emperor | 6 | intro_1..6(s1..s6) → choose → resp_* |
| story_regent_truth | 2 | intro_1(s1) → intro_2(s2, end=true)（dialogue 模式）|
| story_soul_decision | 1 | intro_1(s1) → choose → resp_* |
| story_transition_3 | 4 | intro_1..4(s1..s4) → choose → resp_* |
| story_sword_reforge | 2 | intro_1(s1) → intro_2(s2) → choose → resp_* |
| story_unify | 1 | intro_1(s1) → choose → resp_* |
| story_uprising | 1 | intro_1(s1) → choose → resp_* |
| story_epilogue | 0 | intro_1(text, end=true)（无 voice） |

**resp 节点语音**：从 `playbackSequences[sceneId.choiceId]` 重建（与现有 expandSceneToNodes 行为一致），保留 `end=true`。

### 2.3 random-events 与 side quests 的处理

- **random-events.json**：22 个事件保留 `branches` 字段不变，`pickRandomEvent` 继续调用 `expandSceneToNodes` 自动展开（这些是动态生成的轻量场景，工作量与价值不匹配）
- **tasks.json side quests**：保留 `branches` 字段不变，`getSideQuestScene` 继续调用 `expandSceneToNodes` 自动展开
- **endingScenes**：`getEndingScene` 继续调用 `expandSceneToNodes(reconstructed, 'gameOver')` 自动展开

→ `expandSceneToNodes` 函数**保留**，仅用于 random events / side quests / endings 的自动展开。19 个主线 scene 全部用显式 nodes，不再走自动展开。

---

## 3. 实施步骤与文件修改清单

### 3.1 类型层（src/types/game.ts）

**修改**：
- `NarrativeScene.introVoice`、`text`、`mode`、`choices` 标记为 `@deprecated` 注释，类型保留为可选（向后兼容旧存档/旧代码路径，但主线 scene 不再使用）
- 新增 `NarrativeChoiceEdge.next` 必填字段（已存在）
- `NarrativeDialogueNode` 已存在，无需新增

**不破坏兼容性**：旧字段保留可选，避免随机事件/side quest 代码路径报错。

### 3.2 引擎层

#### 3.2.1 src/game/story/nodeGraph.ts

**修改**：
- 保留 `expandSceneToNodes`（用于 random events / side quests / endings）
- 保留 `edgeToChoice`、`reconstructEdgeDescription`
- 新增 `getDialogsSegments(sceneId): string[][]`：返回 `[[s1], [s2], ...]` 把 `dialogs-1` 的多段 voice 按段拆分为多个 dialogue 节点的 voices 数组
- 新增 `buildLinearIntroNodes(sceneId, nextTarget): NarrativeDialogueNode[]`：根据 `dialogs-1` 段数构造线性 dialogue 节点链，最后一节点的 next 指向 nextTarget

#### 3.2.2 src/game/story/storyData.ts

**修改**：
- `getNarrativeScene`：不再调用 `expandSceneToNodes`，直接返回 JSON 中的显式 nodes（仅补 `startNodeId`/`currentNodeId`）
- `getNarrativeScene`：**不再设置 `introVoice`**（决策 3：立即停止使用）
- `getEndingScene`：不再设置 `introVoice`，由 `expandSceneToNodes(reconstructed, 'gameOver')` 在 ending 场景下从 `playbackSequences['gameOver.<endingId>']` 重建到 intro dialogue 节点
- `pickRandomEvent`：不再设置 `introVoice`，由 `expandSceneToNodes(reconstructed, event.code)` 重建
- `getSideQuestScene`：无变化（已通过 expandSceneToNodes 处理）

#### 3.2.3 src/game/story/storyEffects.ts

**修改**：
- **删除** L144-237 的 `_playerchoice/_response` 两阶段补丁（决策 1+3：全部显式迁移后无需回退）
- 保留 `dialogue_continue` 处理 ending → epilogue 切换的逻辑（L118-125）
- 删除 `isNodeGraphMode` 守卫（已无回退路径）

### 3.3 UI 层

#### 3.3.1 src/ui/story/NarrativeDialog.tsx

**修改**：
- **删除** `legacyVoices` 派生（旧格式回退路径）
- `voices` 直接来自 `nodeCtx.voices`
- `isChoicePopup` 直接来自 `nodeCtx.isChoicePopup`
- `isDialogue` 直接来自 `nodeCtx.node?.type === 'dialogue'`
- `subtitleText` 直接来自 `nodeCtx.subtitle`
- `speakerText` 直接来自 `nodeCtx.speaker ?? scene.speaker`
- `choiceList` 直接来自 `nodeCtx.edges`
- `choose()` 删除旧格式回退分支（不查 `scene.choices`，不播 `choice.voice` 单段）
- 删除"节点图模式 voices 为空时立即 setAllVoicesPlayed(true)"的旧格式回退分支
- 保留 60 秒 fallback、5 秒 auto-close、空格/回车键、autoplay resume 等核心机制

#### 3.3.2 src/ui/story/useNarrativeNode.ts

**修改**：
- 删除"旧格式回退"分支（`scene.nodes` 不存在时返回 null）
- 改为：`scene.nodes` 不存在时返回兜底空上下文（理论上不应触发，因所有 scene 都有 nodes）
- 保留 dialogue/choice 节点派生逻辑

### 3.4 数据层

#### 3.4.1 src/assets/data/narrative-scenes.json

**修改**：19 个 scene 全部改写为显式 `nodes` 字段，删除 `introVoice`、`text`、`mode`、`choices` 旧字段。

每个 scene 的 nodes 结构示例（以 `story_prologue` 为例）：

```json
{
  "id": "story_prologue",
  "act": "act1",
  "trigger": "新游戏开始",
  "triggerCondition": "newGame",
  "speaker": "王国摄政官阿德里安",
  "characterId": "adrian",
  "title": "狮鹫的黎明",
  "portrait": "👑",
  "bgImage": "scenes/prologue",
  "bgm": "story_emotional",
  "mandatory": true,
  "startNodeId": "intro_1",
  "nodes": [
    { "id": "intro_1", "type": "dialogue", "voices": ["scenes/sc0_d1_s1"], "next": "intro_2" },
    { "id": "intro_2", "type": "dialogue", "voices": ["scenes/sc0_d1_s2"], "next": "choose" },
    {
      "id": "choose",
      "type": "choice",
      "prompt": "出征前，王国有两件事想听你的意思。",
      "choices": [
        { "id": "prologue_ready", "label": "接受使命，领兵出征", "voice": "scenes/sc0_prologue_ready", "next": "resp_prologue_ready", "handler": "resources.gold += 500", "storyFlag": "pragmatic", "storyDirection": "务实路线；摄政官台词改\"务实如你，倒像先王年轻时的模样\"" },
        { "id": "prologue_people", "label": "先安顿百姓", "voice": "scenes/sc0_prologue_people", "next": "resp_prologue_people", "handler": "resources.food += 100; castle.population += 20", "storyFlag": "benevolent", "storyDirection": "仁政路线；Act I 朝贡任务初始好感 +10" },
        { "id": "prologue_lore", "label": "追问古剑传说", "voice": "scenes/sc0_prologue_lore", "next": "resp_prologue_lore", "handler": "resources.gold += 50; flag.seekSword = true", "storyFlag": "seekSword", "storyDirection": "Act III 魂渊演出额外揭示\"剑魂往事\"" }
      ]
    },
    { "id": "resp_prologue_ready", "type": "dialogue", "voices": ["scenes/sc0_prologue_ready_s1", "scenes/sc0_prologue_ready_s2"], "end": true },
    { "id": "resp_prologue_people", "type": "dialogue", "voices": ["scenes/sc0_prologue_people_s1", "scenes/sc0_prologue_people_s2"], "end": true },
    { "id": "resp_prologue_lore", "type": "dialogue", "voices": ["scenes/sc0_prologue_lore_s1"], "end": true }
  ]
}
```

**resp 节点 voices 来源**：从 `playbackSequences[sceneId.choiceId]` 重建（与现有 `expandSceneToNodes` 行为一致）。查询结果：

| Scene | choiceId | resp voices 段数 |
|---|---|---|
| story_prologue | prologue_ready | 2 段（s1+s2）|
| story_prologue | prologue_people | 2 段（s1+s2）|
| story_prologue | prologue_lore | 1 段（s1）|
| story_act1 | act1_raid | 2 段（s1+s2），其他 1 段 |
| story_transition_2 | t2_regent | 2 段（s1+s2），其他 1 段 |
| 其他 scene | 所有 choice | 1 段（s1）|

**dialogue 节点 voices 来源**：从 `playbackSequences[sceneId.dialogs-1]` 按段拆分，每段一个 dialogue 节点。

**`story_epilogue`** 特殊处理：无 dialogs-1 段，使用单个 dialogue 节点（仅 text），保留 JSON 中现有的 `text` 字段内容。

#### 3.4.2 schemaFields 文档（narrative-scenes.json 头部）

更新 `schemaFields` 注释，反映新 schema：
- 删除 `text`、`mode`、`choices`、`introVoice` 字段说明
- 新增 `nodes`、`startNodeId`、`currentNodeId`、`NarrativeDialogueNode`、`NarrativeChoiceNode`、`NarrativeChoiceEdge` 字段说明

### 3.5 存档兼容（src/stores/saveStore.ts）

**修改**：
- `migrateSaveState` 中 `delete migratedStoryFlags.__pendingResponse` 已存在，保留
- 新增：清理旧 `narrativeScene.introVoice/text/mode/choices` 残留（实际 `loadFromSlot` 强制 `narrativeScene: null`，已无需额外清理）

### 3.6 验证脚本（scripts/audit-story-loading.mjs）

**新增 9 项节点图审计**：
1. 所有 19 个 scene 必须有 `nodes` 数组且非空
2. 所有 19 个 scene 必须有 `startNodeId`，且指向存在的节点
3. 所有 `nodes[].id` 唯一
4. 所有 `dialogue.next` 指向存在的节点
5. 所有 `choice.choices[].next` 指向存在的节点
6. 节点图必须无环（除 `end=true` 节点外）
7. 必须存在至少一个 `end=true` 节点（除纯 dialogue 模式）
8. `dialogue.voices` 中的 voiceId 必须在 `dialog_voice.json.index` 中可解析
9. 不应再有 `introVoice`/`text`/`mode`/`choices` 旧字段（除 `story_epilogue.text` 兜底）

### 3.7 文档

#### 3.7.1 docs/story-node-graph-design.md（新建）

内容包括：
- 设计动机（用户反馈 + 探索结论）
- 数据模型（NarrativeScene/NarrativeNode/edge）
- 19 个 scene 的节点图拓扑表
- 多轮对话+多分支穿插的实现机制
- 与 dialog_voice.json 的关系
- 兼容性方案（random events / side quests / endings 仍用 expandSceneToNodes）
- 验证方案

#### 3.7.2 docs/story-script.md §5 更新

- §5 开头说明改为："每个 scene 的剧本结构由 `narrative-scenes.json.nodes` 字段定义，可包含任意拓扑的 dialogue 节点和 choice 节点。`dialogs-1` 的多段语音按角色/旁白边界拆分到多个 dialogue 节点。"
- 删除"dialogs-x 后面还可以出现多个 dialogs-y"的过时说明（实际数据未使用）
- 添加节点图示例

#### 3.7.3 docs/multi-round-dialogue-diagnostic.md 更新

- 标记 §3.1（introVoice 缺失）、§3.2（choice.voice 单字符串）、§3.6（_playerchoice/_response）为"已修复"
- 新增 §6 节点图全量迁移完成报告

---

## 4. 实施顺序（TodoWrite 任务清单）

按依赖顺序执行：

| # | 任务 | 依赖 | 优先级 |
|---|---|---|---|
| 1 | 类型层修改（types/game.ts）| 无 | high |
| 2 | 引擎层修改（nodeGraph.ts 新增 buildLinearIntroNodes）| 1 | high |
| 3 | 数据层修改（narrative-scenes.json 19 个 scene 全量迁移）| 2 | high |
| 4 | storyData.ts 修改（移除 introVoice 设置，移除主线 scene 的 expandSceneToNodes 调用）| 1, 3 | high |
| 5 | storyEffects.ts 修改（删除 _playerchoice/_response 补丁）| 1 | high |
| 6 | useNarrativeNode.ts 修改（删除旧格式回退）| 1 | high |
| 7 | NarrativeDialog.tsx 修改（删除旧格式回退）| 6 | high |
| 8 | saveStore.ts 检查（__pendingResponse 清理已存在，无需新改）| - | medium |
| 9 | audit-story-loading.mjs 新增 9 项节点图审计 | 3 | high |
| 10 | 运行验证：npm.cmd run build | 1-8 | high |
| 11 | 运行验证：node scripts/audit-story-loading.mjs | 9 | high |
| 12 | 运行验证：node scripts/validate-ai-p0.mjs | 1-8 | medium |
| 13 | 运行验证：git diff --check | 1-9 | high |
| 14 | 创建 docs/story-node-graph-design.md | 1-9 | medium |
| 15 | 更新 docs/story-script.md §5 | 3 | medium |
| 16 | 更新 docs/multi-round-dialogue-diagnostic.md | 1-13 | low |

---

## 5. 兼容性方案

### 5.1 旧存档兼容
- `loadFromSlot` 强制 `narrativeScene: null`，旧存档中残留的 `introVoice/__pendingResponse` 不影响新流程
- `migrateSaveState` 已清理 `__pendingResponse`，保留

### 5.2 random events / side quests / endings 兼容
- 保留 `expandSceneToNodes` 函数，用于这三类动态场景的自动展开
- `getEndingScene`、`pickRandomEvent`、`getSideQuestScene` 仍调用 `expandSceneToNodes`
- 这些场景的 `introVoice` 字段在 `expandSceneToNodes` 内部消费（旧字段作为自动展开的输入），不再被 `NarrativeDialog` 直接读取

### 5.3 故障回退
- 若节点图模式运行时出错（如 `currentNodeId` 指向不存在的节点），`useNarrativeNode` 兜底返回空上下文，`NarrativeDialog` 显示空场景并 5 秒后自动关闭
- 不会卡死玩家

---

## 6. 验证方案

### 6.1 静态验证
```powershell
npm.cmd run build
```
TypeScript 检查 + Vite 构建。预期无新增类型错误。

### 6.2 数据完整性验证
```powershell
node scripts/audit-story-loading.mjs
```
新增 9 项节点图审计，预期全部通过。

### 6.3 游戏不变量验证
```powershell
node scripts/validate-ai-p0.mjs
```
确保战斗 AI / 世界 AI / 兵力转移不受影响。

### 6.4 格式检查
```powershell
git diff --check
```
确保无空白错误。

### 6.5 手动验证清单
- [ ] 新游戏开始 → story_prologue 节点图模式运行（intro_1 → intro_2 → choose → resp_*）
- [ ] task_1+task_2 完成 → story_act1 节点图模式运行
- [ ] Act I 全清 → story_transition_1 节点图模式运行
- [ ] 进入 boss_lich 相邻格 → story_boss_lich 节点图模式运行
- [ ] BossEmperorSoul 被击败 → story_soul_decision → ending → epilogue 全链路
- [ ] 读档后 narrativeScene 重置为 null，无残留

---

## 7. 风险与限制

| 风险 | 缓解措施 |
|---|---|
| 19 个 scene 的 nodes 数据手工编写易出错 | audit-story-loading.mjs 新增 9 项校验，构建前必跑 |
| 删除旧字段后旧代码路径报错 | TypeScript 编译时发现，逐项修复 |
| `expandSceneToNodes` 同时被主线（已迁移）和 random events（未迁移）使用，逻辑可能混淆 | 主线 scene 不再走 `expandSceneToNodes`，仅 random events/side quests/endings 使用，函数职责清晰 |
| `NarrativeDialog` 删除旧格式回退后，若某个 scene 遗漏 nodes 字段会崩溃 | useNarrativeNode 兜底返回空上下文 + 5 秒自动关闭；audit 脚本确保 19 个 scene 全部有 nodes |
| 多轮 dialogue 节点切换时 voiceIdx 未重置 | 已在上一会话修复：scene 切换 effect 依赖加 `scene?.currentNodeId` |
| `dialogue_continue` 在 ending → epilogue 切换时的特殊路径 | storyEffects.ts L118-125 保留不变 |

---

## 8. 限制说明

- 本次不迁移 random-events.json 和 tasks.json side quests 到显式节点图（决策 1 仅针对 19 个主线 scene）
- 本次不生成新语音文件（决策 6），新增 dialogue 节点的 voices 为空数组（仅字幕）
- 本次不实现"多分支穿插"的实际剧本创作（如 choice → dialogue → choice 链），仅保证引擎层支持。19 个 scene 的节点图拓扑仍为 `intro_* → choose → resp_*` 单轮结构，但 dialogue 节点数从 1 增加到 N（按 dialogs-1 段数拆分）
- 后续若需真正多分支穿插，需扩展 dialog_voice.json 增加 `dialogs-2/3/N` keys + 新增 voice 文件
