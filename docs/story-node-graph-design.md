# 剧情节点图设计文档

> 创建日期：2026-07-20
> 范围：主线剧情（19 个 scene）的节点图数据模型与运行时机制
> 关联：`docs/story-script.md` §5、`docs/multi-round-dialogue-diagnostic.md`、`.trae/documents/story-node-graph-full-migration.md`

---

## 1. 设计动机

### 1.1 旧模型的问题

旧 `NarrativeScene` 模型存在以下设计缺陷：

1. **`introVoice` 字段语义错误**：字段名暗示"单一开场旁白语音"，但实际 `playbackSequences[sceneId.dialogs-1]` 中的多段语音可能是旁白也可能是其他角色台词。字段命名与语义不符，且默认了"剧情一开始是旁白"的错误假设。

2. **`mode: 'choice' | 'dialogue'` 二元分类过于简陋**：无法表达"多轮对话 → 选择 → 再对话 → 再选择"的复杂剧本结构。设计文档 `story-script.md` §5 声明支持 `dialogs-y` 多轮，但实际数据中 19 个 scene 全部只用 `dialogs-1`。

3. **`_playerchoice/_response` 两阶段补丁**：`storyEffects.ts` 旧实现把多轮分支对话压缩为"玩家一句 + NPC 一句"，丢失中间的旁白和额外对话轮次。

4. **数据冗余**：`scene.text` 和 `choices[].description` 与 `dialog_voice.json` 中的文本重复，难以维护一致性。

### 1.2 新模型：有向节点图

节点图模型把每个场景视为一个有向图：

- 每个场景 = 节点图（`nodes: NarrativeNode[]`）
- 节点类型：
  - `dialogue`：播语音序列 + 字幕，`next` 跳转到下一节点或 `end: true` 结束场景
  - `choice`：弹出选项框，`choices[].next` 跳转到玩家选择的目标节点
- 节点图本身是有向图，理论上支持任意拓扑（多 dialogue + 多 choice 穿插）
- 字幕、语音、说话人都在节点上声明，不再有 scene 级 `introVoice/text/mode/choices`

---

## 2. 数据模型

### 2.1 NarrativeScene（最终 schema）

```typescript
export interface NarrativeScene {
  // ===== 元数据 =====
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
  // ===== 节点图（唯一运行时结构） =====
  nodes?: NarrativeNode[]
  startNodeId?: string
  currentNodeId?: string  // 运行时字段，不持久化
  // ===== 已废弃的旧字段（@deprecated，仅向后兼容） =====
  /** @deprecated 节点图模式下开场语音由 intro dialogue 节点的 voices 提供 */
  introVoice?: string | string[] | null
  /** @deprecated 节点图模式下字幕由 dialogue 节点的 text 提供 */
  text?: string
  /** @deprecated 节点图模式下节点类型决定行为 */
  mode?: 'choice' | 'dialogue'
  /** @deprecated 节点图模式下选项由 choice 节点的 choices 提供 */
  choices?: NarrativeChoice[]
}
```

### 2.2 节点类型

```typescript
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

---

## 3. 19 个 scene 的节点图拓扑

每个 scene 把 `dialogs-1` 的多段语音按段拆分到多个 dialogue 节点，串成 `intro_1 → intro_2 → ... → choose → resp_<choiceId>` 链。

| Scene | dialogs-1 段数 | 节点数 | 节点图拓扑 |
|---|---|---|---|
| story_prologue | 2 | 6 | intro_1(s1) → intro_2(s2) → choose → resp_* |
| story_act1 | 3 | 7 | intro_1..3(s1..s3) → choose → resp_* |
| story_transition_1 | 5 | 9 | intro_1..5(s1..s5) → choose → resp_* |
| story_pre_lich | 5 | 9 | intro_1..5(s1..s5) → choose → resp_* |
| story_pre_dragon | 4 | 8 | intro_1..4(s1..s4) → choose → resp_* |
| story_pre_demon | 5 | 9 | intro_1..5(s1..s5) → choose → resp_* |
| story_boss_lich | 1 | 4 | intro_1(s1) → choose → resp_* |
| story_boss_dragon | 1 | 4 | intro_1(s1) → choose → resp_* |
| story_boss_demon | 1 | 4 | intro_1(s1) → choose → resp_* |
| story_transition_2 | 4 | 9 | intro_1..4(s1..s4) → choose → resp_* |
| story_soul_abyss | 1 | 4 | intro_1(s1) → choose → resp_soul_pray / end_soul_direct |
| story_boss_emperor | 6 | 12 | intro_1..6(s1..s6) → choose → resp_* |
| story_regent_truth | 2 | 2 | intro_1(s1) → intro_2(s2, end=true)（dialogue 模式）|
| story_soul_decision | 1 | 4 | intro_1(s1) → choose → resp_* |
| story_transition_3 | 4 | 8 | intro_1..4(s1..s4) → choose → resp_* |
| story_sword_reforge | 2 | 5 | intro_1(s1) → intro_2(s2) → choose → resp_* |
| story_unify | 1 | 4 | intro_1(s1) → choose → resp_* |
| story_uprising | 1 | 4 | intro_1(s1) → choose → resp_* |
| story_epilogue | 0 | 1 | intro_1(text, end=true)（无 voice，按结局旗标动态选取字幕）|

**resp 节点语音来源**：从 `playbackSequences[sceneId.choiceId]` 重建（与 `expandSceneToNodes` 行为一致），保留 `end=true`。

**特殊节点**：
- `story_soul_abyss.end_soul_direct`：`voices=[]` + 显式 `text`（无 resp 语音，用过渡字幕兜底）
- `story_epilogue.nodes[0]`：`voices=[]` + 显式 `text`（按结局旗标动态选取的尾声字幕）
- `story_regent_truth`：dialogue 模式无 choice 节点，2 个 intro 节点串联，最后 `end=true`

---

## 4. 运行时机制

### 4.1 入口：`getNarrativeScene(sceneId)`（`src/game/story/storyData.ts`）

直接返回 JSON 中的 `nodes` + `startNodeId`，补 `currentNodeId = startNodeId`。不再设置 `introVoice/text/mode/choices` 旧字段。

```typescript
export function getNarrativeScene(sceneId: string): NarrativeScene | null {
  const scene = scenes.find(candidate => candidate.id === sceneId)
  if (!scene) return null
  const startNodeId = scene.startNodeId ?? (scene.nodes && scene.nodes.length > 0 ? scene.nodes[0].id : 'intro_1')
  return {
    ...scene,
    startNodeId,
    currentNodeId: startNodeId
  } as NarrativeScene
}
```

### 4.2 节点派生：`useNarrativeNode(scene)`（`src/ui/story/useNarrativeNode.ts`）

从 `scene.currentNodeId` 查找当前节点，根据节点类型返回派生上下文：

- `dialogue` 节点 → `{node, voices: node.voices ?? [], subtitle: reconstructSubtitle(node), isChoicePopup: false, edges: null, speaker, characterId}`
- `choice` 节点 → `{node, voices: [], subtitle: node.prompt ?? '', isChoicePopup: true, edges: node.choices, speaker: null, characterId: null}`
- 兜底（`scene.nodes` 缺失或 `currentNodeId` 无效）→ `FALLBACK_CONTEXT`（NarrativeDialog 显示空场景并 5 秒后自动关闭）

字幕重建逻辑（`reconstructSubtitle`）：优先 `node.text`，否则用 `node.voices` 反查 `getVoiceText(vid)` 拼接。

### 4.3 节点推进：`resolveNarrativeChoice(choiceId)`（`src/stores/game/diplomacyActions.ts`）

接收 choiceId：
- `dialogue` 节点：`choiceId === 'dialogue_continue'`，查找 `currentNode.next`，更新 `narrativeScene.currentNodeId`
- `choice` 节点：`choiceId === edge.id`，查找 `edge.next`，更新 `narrativeScene.currentNodeId`

同时触发 `storyEffects.resolveStoryChoice(state, choice)` 执行 `handler` / 旗标 / 资源变更。

### 4.4 播放与字幕：`NarrativeDialog.tsx`（`src/ui/story/NarrativeDialog.tsx`）

- `voices` 数组按 `voiceIdx` 顺序播放，每段 `ended` 事件推进到下一段
- 所有语音播完后：
  - `dialogue` 节点 → 显示"继续"按钮（5 秒后自动 `resolveChoice('dialogue_continue')`）
  - `choice` 节点 → 弹出选项框（必须用户选择，不能关闭）
- 空格/回车键推进；点击字幕区域跳过当前语音
- 60 秒 fallback 定时器：防止 `ended` 事件未触发导致卡死
- 无语音时（`voices=[]`）立即 `setAllVoicesPlayed(true)`，无需等待

---

## 5. 兼容性方案

### 5.1 random events / side quests / endings

保留 `expandSceneToNodes` 函数（`src/game/story/nodeGraph.ts`），用于动态场景的自动展开：

- `getEndingScene`：调用 `expandSceneToNodes(reconstructed, 'gameOver')`
- `pickRandomEvent`：调用 `expandSceneToNodes(reconstructed, event.code)`
- `getSideQuestScene`：调用 `expandSceneToNodes(reconstructed, null)`

这些场景的旧字段（`introVoice/text/choices`）作为自动展开的输入，不再被 `NarrativeDialog` 直接消费。

### 5.2 旧存档兼容

- `loadFromSlot` 强制 `narrativeScene: null`，旧存档中残留的 `introVoice/__pendingResponse` 不影响新流程
- `migrateSaveState` 已清理 `__pendingResponse` 旗标

### 5.3 故障回退

- 节点图模式运行时出错（如 `currentNodeId` 指向不存在的节点）→ `useNarrativeNode` 兜底返回 `FALLBACK_CONTEXT`
- `NarrativeDialog` 显示空场景并 5 秒后自动关闭，不会卡死玩家

---

## 6. 验证

### 6.1 静态验证

```powershell
npm.cmd run build
```

TypeScript 检查 + Vite 构建。本次迁移引入的 6 个 TS 错误已修复（`scene.choices` 可选化导致的 null check + 删除补丁代码导致的未使用导入）。

### 6.2 数据完整性验证

```powershell
node scripts/audit-story-loading.mjs
```

新增 9 项节点图结构审计（[5b] section）：
1. 所有 19 个 scene 必须有 `nodes` 数组且非空
2. 所有 19 个 scene 必须有 `startNodeId`，且指向存在的节点
3. 所有 `nodes[].id` 唯一
4. 所有 `dialogue.next` 指向存在的节点
5. 所有 `choice.choices[].next` 指向存在的节点
6. 节点图必须无环（DFS 遍历）
7. 必须存在至少一个 `end=true` 节点
8. `dialogue.voices` 中的 voiceId 必须在 `dialog_voice.json.index` 中可解析
9. 不应有 `introVoice`/`text`/`mode`/`choices` scene 级旧字段

**审计结果**：19/19 scene 全部通过 9 项检查，0 issue。

### 6.3 运行时不变量

- 节点图无环（除 `end=true` 终点）
- 每个 scene 至少一个 `end=true` 节点
- 所有 `next` 指针指向存在的节点
- 所有 `voiceId` 在 `dialog_voice.json.index` 中可解析

### 6.4 手动验证清单

- [ ] 新游戏开始 → `story_prologue` 节点图模式运行（intro_1 → intro_2 → choose → resp_*）
- [ ] task_1+task_2 完成 → `story_act1` 节点图模式运行
- [ ] Act I 全清 → `story_transition_1` 节点图模式运行
- [ ] 进入 boss_lich 相邻格 → `story_boss_lich` 节点图模式运行
- [ ] BossEmperorSoul 被击败 → `story_soul_decision` → ending → epilogue 全链路
- [ ] 读档后 `narrativeScene` 重置为 null，无残留

---

## 7. 局限与后续工作

### 7.1 当前局限

- 19 个 scene 的节点图拓扑仍为 `intro_* → choose → resp_*` 单轮结构（dialogue 节点数从 1 增加到 N，按 `dialogs-1` 段数拆分）
- random events / side quests / endings 仍走 `expandSceneToNodes` 自动展开路径，未显式迁移到节点图
- 未生成新语音文件，新增 dialogue 节点的 `voices` 为空数组（仅字幕，如 `end_soul_direct`）

### 7.2 后续工作

- **真正多分支穿插剧本创作**：节点图引擎已支持 `choice → dialogue → choice` 链，但当前数据未使用。后续可扩展 `dialog_voice.json` 增加 `dialogs-2/3/N` keys + 新增 voice 文件
- **random events / side quests 显式迁移到节点图**：当前工作量与价值不匹配（动态场景已通过 `expandSceneToNodes` 正常工作），可按需评估
- **删除 `@deprecated` 旧字段**：待确认所有调用方都迁移到节点图后，可彻底删除 `introVoice/text/mode/choices` 字段（当前保留可选以向后兼容）

---

## 8. 关键文件清单

| 文件 | 角色 |
|---|---|
| `src/types/game.ts` | `NarrativeScene` / `NarrativeNode` / `NarrativeChoiceEdge` 类型定义 |
| `src/assets/data/narrative-scenes.json` | 19 个主线 scene 的显式 nodes 数据 |
| `src/game/story/storyData.ts` | `getNarrativeScene` / `getEndingScene` / `pickRandomEvent` / `getSideQuestScene` 入口 |
| `src/game/story/nodeGraph.ts` | `expandSceneToNodes` 函数（用于 random events / side quests / endings） |
| `src/game/story/storyEffects.ts` | `resolveStoryChoice` 处理 choice handler / 旗标 / 资源变更 |
| `src/stores/game/diplomacyActions.ts` | `resolveNarrativeChoice` 更新 `currentNodeId` 并触发 `resolveStoryChoice` |
| `src/ui/story/useNarrativeNode.ts` | 节点派生 hook（dialogue / choice 节点上下文） |
| `src/ui/story/NarrativeDialog.tsx` | 剧情对话框组件（语音播放 + 字幕显示 + 选项弹出） |
| `scripts/audit-story-loading.mjs` | 资源加载完整性审计（含 9 项节点图结构审计） |
