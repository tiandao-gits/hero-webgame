# 剧情节点图迁移 · 收尾验证与文档同步计划

> 创建日期：2026-07-20
> 范围：`scripts/audit-story-loading.mjs`、`docs/story-node-graph-design.md`（新建）、`docs/story-script.md` §5、`docs/multi-round-dialogue-diagnostic.md`
> 前置工作：上一会话已完成节点图全量迁移（19 个 scene 全部显式 nodes + 5 个核心代码文件改造）
> 关联计划：`.trae/documents/story-node-graph-full-migration.md`（已批准并已实施 1-8 步）

---

## 1. 当前状态分析

### 1.1 已完成（上一会话）

| 文件 | 状态 | 关键变化 |
|---|---|---|
| `src/types/game.ts` | ✅ | `introVoice`/`text`/`mode`/`choices` 标记 `@deprecated` 并改为可选 |
| `src/assets/data/narrative-scenes.json` | ✅ | 19 个 scene 全部显式 `nodes` + `startNodeId`，无 scene 级旧字段 |
| `src/game/story/storyData.ts` | ✅ | `getNarrativeScene` 直接返回节点图；`getEndingScene`/`pickRandomEvent` 删除 `introVoice` 设置 |
| `src/game/story/storyEffects.ts` | ✅ | 删除 `_playerchoice/_response` 两阶段补丁（L144-237） |
| `src/ui/story/useNarrativeNode.ts` | ✅ | 删除旧格式回退分支，改为节点图 + FALLBACK_CONTEXT |
| `src/ui/story/NarrativeDialog.tsx` | ✅ | 删除 `legacyVoices` 派生与旧格式回退，`choose()` 简化 |

### 1.2 已验证的事实（探索阶段）

```
所有 19 个 scene 全部满足：hasNodes=true, hasLegacy=false, startNodeId="intro_1"
story_epilogue.nodes[0] 节点级 text 兜底（不是 scene 级 text，符合预期）
story_soul_abyss.end_soul_direct 空 voices + 空 text 节点（处理 soul_direct 分支无 resp 语音）
story_regent_truth 2 个 intro 节点串联，intro_2.end=true（dialogue 模式无 choice）
```

### 1.3 待完成（4 项）

| # | 任务 | 当前状态 |
|---|---|---|
| 1 | `scripts/audit-story-loading.mjs` 新增 9 项节点图审计 | 未完成。现有 [5] section 仍检查 `scene.choices[].voice`（旧路径），[9] section 仍模拟 text/choices 重建 |
| 2 | 运行验证（build + audit + validate-ai-p0 + git diff --check） | 未运行 |
| 3 | 创建 `docs/story-node-graph-design.md` | 未创建 |
| 4 | 更新 `docs/story-script.md` §5 + `docs/multi-round-dialogue-diagnostic.md` | 未更新 |

---

## 2. 实施步骤

### 2.1 任务 1：扩展 `scripts/audit-story-loading.mjs`

**目标**：把审计脚本从"旧字段模式"切换到"节点图模式"，新增节点图结构校验。

**修改点**：

#### 2.1.1 重写 [5] section（narrative-scenes.json 引用检查）

**当前逻辑（已过时）**：
- 检查 `scene.characterId/bgImage/bgm` 引用（保留）
- 检查 `scene.choices[].voice` 引用（删除：choices 已迁移到 nodes[].choices[]）
- 检查 `playbackSequences[sceneId.dialogs-1]` 用于 subtitle 重建（删除：节点图模式下 subtitle 来自节点 voices 反查或节点 text）

**新逻辑**：
- 保留 `scene.characterId/bgImage/bgm` 检查
- 删除 `scene.choices[]` 相关检查（19 个 scene 都无此字段）
- 新增：遍历 `scene.nodes[]` 检查 `dialogue.voices` 中的每个 voiceId 能否解析（用 `checkVoiceRef`）
- 新增：遍历 `scene.nodes[]` 中 `choice.choices[].voice` 检查引用

#### 2.1.2 在 [5] 之后新增 [5b] section（节点图结构审计 9 项）

按计划 §3.6 实现 9 项校验：

```javascript
// [5b] 节点图结构审计
console.log(`\n[5b] 节点图结构审计（19 个主线 scene）`)

let nNodesOk = 0, nNodesMissing = 0
let nStartOk = 0, nStartMissing = 0
let nIdUniqueOk = 0, nIdUniqueDup = 0
let nDialogueNextOk = 0, nDialogueNextBroken = 0
let nChoiceNextOk = 0, nChoiceNextBroken = 0
let nAcyclicOk = 0, nAcyclicCycle = 0
let nEndExistsOk = 0, nEndExistsMissing = 0
let nVoiceRefOk = 0, nVoiceRefMissing = 0
let nLegacyFieldOk = 0, nLegacyFieldFound = 0
const nodeGraphIssues = []

for (const scene of narrative.scenes) {
  // (1) nodes 数组非空
  if (!scene.nodes || scene.nodes.length === 0) {
    nNodesMissing++
    nodeGraphIssues.push({ scene: scene.id, type: 'nodes-empty' })
    continue
  }
  nNodesOk++

  // (2) startNodeId 指向存在的节点
  const nodeIds = new Set(scene.nodes.map(n => n.id))
  if (!scene.startNodeId || !nodeIds.has(scene.startNodeId)) {
    nStartMissing++
    nodeGraphIssues.push({ scene: scene.id, type: 'startNodeId-invalid', value: scene.startNodeId })
  } else nStartOk++

  // (3) nodes[].id 唯一
  const seenIds = new Set()
  let dupFound = false
  for (const n of scene.nodes) {
    if (seenIds.has(n.id)) { dupFound = true; nodeGraphIssues.push({ scene: scene.id, type: 'node-id-dup', value: n.id }) }
    seenIds.add(n.id)
  }
  if (dupFound) nIdUniqueDup++; else nIdUniqueOk++

  // (4) dialogue.next 指向存在的节点（end=true 节点跳过）
  for (const n of scene.nodes) {
    if (n.type !== 'dialogue') continue
    if (n.end === true) continue
    if (!n.next || !nodeIds.has(n.next)) {
      nDialogueNextBroken++
      nodeGraphIssues.push({ scene: scene.id, nodeId: n.id, type: 'dialogue-next-broken', value: n.next })
    } else nDialogueNextOk++
  }

  // (5) choice.choices[].next 指向存在的节点
  for (const n of scene.nodes) {
    if (n.type !== 'choice') continue
    for (const c of (n.choices || [])) {
      if (!c.next || !nodeIds.has(c.next)) {
        nChoiceNextBroken++
        nodeGraphIssues.push({ scene: scene.id, nodeId: n.id, choiceId: c.id, type: 'choice-next-broken', value: c.next })
      } else nChoiceNextOk++
    }
  }

  // (6) 无环检测（DFS，从 startNodeId 出发，end=true 节点为终点）
  const visiting = new Set()
  const visited = new Set()
  let hasCycle = false
  function dfs(nodeId) {
    if (hasCycle) return
    if (visited.has(nodeId)) return
    if (visiting.has(nodeId)) { hasCycle = true; return }
    visiting.add(nodeId)
    const node = scene.nodes.find(n => n.id === nodeId)
    if (!node) { visiting.delete(nodeId); return }
    if (node.type === 'dialogue') {
      if (!node.end && node.next) dfs(node.next)
    } else if (node.type === 'choice') {
      for (const c of (node.choices || [])) dfs(c.next)
    }
    visiting.delete(nodeId)
    visited.add(nodeId)
  }
  dfs(scene.startNodeId)
  if (hasCycle) { nAcyclicCycle++; nodeGraphIssues.push({ scene: scene.id, type: 'cycle' }) }
  else nAcyclicOk++

  // (7) 至少一个 end=true 节点（dialogue 模式也要有，避免无限循环）
  const hasEnd = scene.nodes.some(n => n.type === 'dialogue' && n.end === true)
  if (!hasEnd) { nEndExistsMissing++; nodeGraphIssues.push({ scene: scene.id, type: 'no-end-node' }) }
  else nEndExistsOk++

  // (8) dialogue.voices 中的 voiceId 必须可解析
  for (const n of scene.nodes) {
    if (n.type !== 'dialogue') continue
    for (const vid of (n.voices || [])) {
      const r = checkVoiceRef(vid, `${scene.id}.${n.id}`)
      if (r === 'ok') nVoiceRefOk++
      else { nVoiceRefMissing++; nodeGraphIssues.push({ scene: scene.id, nodeId: n.id, type: 'voice-ref-missing', value: vid }) }
    }
  }

  // (9) 不应有 scene 级旧字段（introVoice/text/mode/choices）
  if (scene.introVoice !== undefined || scene.text !== undefined || scene.mode !== undefined || scene.choices !== undefined) {
    nLegacyFieldFound++
    const legacy = []
    if (scene.introVoice !== undefined) legacy.push('introVoice')
    if (scene.text !== undefined) legacy.push('text')
    if (scene.mode !== undefined) legacy.push('mode')
    if (scene.choices !== undefined) legacy.push('choices')
    nodeGraphIssues.push({ scene: scene.id, type: 'legacy-fields', value: legacy })
  } else nLegacyFieldOk++
}

console.log(`    nodes 数组非空: ${nNodesOk} OK, ${nNodesMissing} 缺失`)
console.log(`    startNodeId 指向存在: ${nStartOk} OK, ${nStartMissing} 缺失`)
console.log(`    nodes[].id 唯一: ${nIdUniqueOk} OK, ${nIdUniqueDup} 重复`)
console.log(`    dialogue.next 指向存在: ${nDialogueNextOk} OK, ${nDialogueNextBroken} 断裂`)
console.log(`    choice.choices[].next 指向存在: ${nChoiceNextOk} OK, ${nChoiceNextBroken} 断裂`)
console.log(`    无环检测: ${nAcyclicOk} OK, ${nAcyclicCycle} 有环`)
console.log(`    至少一个 end=true 节点: ${nEndExistsOk} OK, ${nEndExistsMissing} 缺失`)
console.log(`    dialogue.voices 引用: ${nVoiceRefOk} OK, ${nVoiceRefMissing} 缺失`)
console.log(`    scene 级旧字段清理: ${nLegacyFieldOk} OK, ${nLegacyFieldFound} 残留`)
if (nodeGraphIssues.length > 0) {
  issue('node-graph', 'high', `节点图结构 ${nodeGraphIssues.length} 处问题`, nodeGraphIssues.slice(0, 30))
}
```

#### 2.1.3 重写 [9] section（运行时重建模拟）

**当前逻辑（已过时）**：`simulateGetNarrativeScene` 检查 `scene.text` 或 `playbackSequences[sceneId.dialogs-1]` 重建字幕 + `scene.choices[].description` 重建选项描述。

**新逻辑**：模拟节点图运行时行为
- 检查每个 scene 有 `nodes` + `startNodeId`
- 模拟从 `startNodeId` 开始的节点遍历：dialogue 节点的 voices/text 至少有一个非空（能显示字幕），choice 节点的 choices[].label 非空
- 不再检查 `playbackSequences[sceneId.dialogs-1]`（节点图模式下不依赖此 key）

```javascript
function simulateGetNarrativeScene(sceneId) {
  const scene = narrative.scenes.find(s => s.id === sceneId)
  if (!scene) return { ok: false, reason: 'scene not found' }
  if (!scene.nodes || scene.nodes.length === 0) return { ok: false, reason: 'no nodes' }
  if (!scene.startNodeId) return { ok: false, reason: 'no startNodeId' }
  const nodeIds = new Set(scene.nodes.map(n => n.id))
  if (!nodeIds.has(scene.startNodeId)) return { ok: false, reason: `startNodeId ${scene.startNodeId} not found` }
  // 遍历可达节点，检查 dialogue 字幕可重建、choice 选项有 label
  const visited = new Set()
  const queue = [scene.startNodeId]
  while (queue.length > 0) {
    const id = queue.shift()
    if (visited.has(id)) continue
    visited.add(id)
    const node = scene.nodes.find(n => n.id === id)
    if (!node) return { ok: false, reason: `node ${id} not found` }
    if (node.type === 'dialogue') {
      // 字幕可重建：有 voices 或有 text
      const hasSubtitle = (node.voices && node.voices.length > 0) || (node.text !== undefined && node.text !== '')
      if (!hasSubtitle) return { ok: false, reason: `dialogue node ${id} has no subtitle source` }
      if (!node.end && node.next) queue.push(node.next)
    } else if (node.type === 'choice') {
      if (!node.choices || node.choices.length === 0) return { ok: false, reason: `choice node ${id} has no choices` }
      for (const c of node.choices) {
        if (!c.label) return { ok: false, reason: `choice ${c.id} has no label` }
        if (c.next) queue.push(c.next)
      }
    }
  }
  return { ok: true }
}
```

#### 2.1.4 更新 [10] 总结输出

把节点图审计结果加入总结输出：
```javascript
console.log(`    节点图结构: ${nNodesOk}/${narrative.scenes.length} ${nodeGraphIssues.length === 0 ? '✅' : '❌'}`)
console.log(`    节点图运行时模拟: ${nRebuildOk}/${narrative.scenes.length} ${nRebuildFail === 0 ? '✅' : '❌'}`)
```

---

### 2.2 任务 2：运行验证

按依赖顺序执行：

```powershell
# 1. 生产构建（含 TypeScript 检查）
npm.cmd run build

# 2. 数据完整性审计（含新 9 项节点图审计）
node scripts/audit-story-loading.mjs

# 3. 游戏不变量验证
node scripts/validate-ai-p0.mjs

# 4. 格式检查
git diff --check
```

**预期结果**：
- `npm run build`：无新增 TypeScript 错误（已知 7 个预存 TS 错误与本次修改无关）
- `audit-story-loading.mjs`：节点图 9 项全部通过，0 issue
- `validate-ai-p0.mjs`：不受影响（剧情修改不触及战斗/世界 AI）
- `git diff --check`：无空白错误

**失败处理**：
- 若 audit 报告节点图问题：定位具体 scene/node，修正 JSON
- 若 build 报告类型错误：检查 `types/game.ts` 中 `@deprecated` 字段是否被其他代码引用
- 若 validate-ai-p0 失败：检查是否因剧情修改意外影响 AI 流程

---

### 2.3 任务 3：创建 `docs/story-node-graph-design.md`

**目标**：把上一会话的设计决策与实施结果固化为正式设计文档。

**结构**：

```markdown
# 剧情节点图设计文档

> 创建日期：2026-07-20
> 范围：主线剧情（19 个 scene）的节点图数据模型与运行时机制
> 关联：`docs/story-script.md` §5、`docs/multi-round-dialogue-diagnostic.md`

## 1. 设计动机

### 1.1 旧模型的问题
- `introVoice` 字段语义错误：默认剧情开头是旁白，但实际可能是其他角色语音
- `mode: 'choice' | 'dialogue'` 二元分类无法表达"多轮对话→选择→再对话→再选择"
- `_playerchoice/_response` 两阶段补丁把多轮对话压缩为"玩家一句+NPC 一句"
- `text` 与 `choices[].description` 与 `dialog_voice.json` 文本重复，数据冗余

### 1.2 新模型：有向节点图
- 每个场景 = 节点图（`nodes: NarrativeNode[]`）
- 节点类型：`dialogue`（播语音+字幕，next 跳转或 end=true 结束）/ `choice`（弹选项框，choices[].next 跳转）
- 节点图本身是有向图，理论上支持任意拓扑（多 dialogue + 多 choice 穿插）
- 字幕/语音/说话人都在节点上声明，不再有 scene 级 `introVoice/text/mode/choices`

## 2. 数据模型

### 2.1 NarrativeScene（最终 schema）
（从 .trae/documents/story-node-graph-full-migration.md §2.1 复制）

### 2.2 NarrativeDialogueNode / NarrativeChoiceNode / NarrativeChoiceEdge
（同上）

## 3. 19 个 scene 的节点图拓扑

（从 §2.2 表格复制，含节点数统计）

## 4. 运行时机制

### 4.1 入口：`getNarrativeScene(sceneId)` (storyData.ts)
- 直接返回 JSON 中的 `nodes` + `startNodeId`，补 `currentNodeId = startNodeId`
- 不再设置 `introVoice/text/mode/choices` 旧字段

### 4.2 节点派生：`useNarrativeNode(scene)` (useNarrativeNode.ts)
- 从 `scene.currentNodeId` 查找当前节点
- dialogue 节点 → 返回 `{voices, subtitle, isChoicePopup: false, ...}`
- choice 节点 → 返回 `{voices: [], subtitle: prompt, isChoicePopup: true, edges, ...}`
- 兜底：`scene.nodes` 缺失或 `currentNodeId` 无效 → 返回 FALLBACK_CONTEXT

### 4.3 节点推进：`resolveNarrativeChoice(choiceId)` (diplomacyActions.ts)
- 接收 choiceId（dialogue 节点为 `'dialogue_continue'`，choice 节点为 edge.id）
- 更新 `narrativeScene.currentNodeId = edge.next`
- 触发 `storyEffects.resolveStoryChoice` 执行 handler/旗标/资源变更

### 4.4 播放与字幕：`NarrativeDialog.tsx`
- voices 数组按 voiceIdx 顺序播放，每段 `ended` 事件推进
- 所有语音播完后：dialogue 节点显示"继续"按钮（5 秒自动关闭）/ choice 节点弹出选项框
- 空格/回车键推进；点击字幕区域跳过当前语音

## 5. 兼容性方案

### 5.1 random events / side quests / endings
- 保留 `expandSceneToNodes` 函数（nodeGraph.ts），用于动态场景的自动展开
- `getEndingScene` / `pickRandomEvent` / `getSideQuestScene` 仍调用 `expandSceneToNodes`
- 这些场景的旧字段（introVoice/text/choices）作为自动展开的输入，不再被 NarrativeDialog 直接消费

### 5.2 旧存档兼容
- `loadFromSlot` 强制 `narrativeScene: null`，旧存档中残留的 introVoice/__pendingResponse 不影响新流程
- `migrateSaveState` 已清理 `__pendingResponse`

### 5.3 故障回退
- 节点图模式运行时出错（如 currentNodeId 指向不存在的节点）→ useNarrativeNode 兜底空上下文 → NarrativeDialog 5 秒自动关闭
- 不会卡死玩家

## 6. 验证

### 6.1 静态验证
- `npm.cmd run build` TypeScript 检查
- `node scripts/audit-story-loading.mjs` 9 项节点图审计

### 6.2 运行时不变量
- 节点图无环（除 end=true 终点）
- 每个 scene 至少一个 end=true 节点
- 所有 next 指针指向存在的节点
- 所有 voiceId 在 dialog_voice.json.index 中可解析

### 6.3 手动验证清单
（从计划 §6.5 复制）

## 7. 局限与后续工作

### 7.1 当前局限
- 19 个 scene 的节点图拓扑仍为 `intro_* → choose → resp_*` 单轮结构（dialogue 节点数从 1 增加到 N）
- random events / side quests 仍走自动展开路径，未显式迁移到节点图
- 未生成新语音文件，新增 dialogue 节点的 voices 为空数组（仅字幕）

### 7.2 后续工作
- 真正多分支穿插剧本创作（choice → dialogue → choice 链）
- 扩展 dialog_voice.json 增加 dialogs-2/3/N keys + 新增 voice 文件
- random events / side quests 显式迁移到节点图（工作量与价值评估后决定）
```

---

### 2.4 任务 4：更新 `docs/story-script.md` §5

**目标**：把 §5 开头的"剧本结构说明"从旧 dialogs-x 模型更新为节点图模型。

**修改点**：§5 开头的数据结构说明段（line 5-29）

**旧内容（删除）**：
```
- `dialogs-x`：对话列表（x 为段落序号，可有多段）。每行格式为 `说话人（可选表情/动作）：台词`...
- `dialogs-x-分支`：dialogs-x 结束后出现的分支选择表...
- `dialogs-x` 和 `dialogs-x-分支` 后面还可以出现多个 `dialogs-y` 和 `dialogs-y-分支`，用于多轮对话与选择。
- 触发约定：`mode:'dialogue'` 无分支（单一"确认"按钮，`choiceId='dialogue_continue'`）；`mode:'choice'` 为分支选择...
```

**新内容（替换为）**：
```
- `nodes`：节点图数组，定义场景的完整拓扑。每个节点是 `dialogue`（播语音+字幕，next 跳转或 end=true 结束）或 `choice`（弹选项框，choices[].next 跳转）类型。详见 `docs/story-node-graph-design.md`。
- `startNodeId`：起始节点 ID（默认为 nodes[0].id）。
- `dialogue` 节点：包含 `voices`（语音 voice_id 列表，按顺序播放）、`text`（字幕，可省略，由 voices 反查 dialog_voice.json 重建）、`speaker`/`characterId`（可覆盖 scene 级）、`next`（跳转目标）或 `end: true`（场景结束）。
- `choice` 节点：包含 `prompt`（选项前提示）、`choices[]`（选项数组，每项含 `id`/`label`/`voice`/`next`/`handler`/`storyFlag`/`storyDirection`）。
- 多轮对话支持：节点图是有向图，理论上支持任意拓扑（如 `intro_1 → intro_2 → choose → resp_A → choose_2 → resp_A2`）。当前 19 个 scene 的拓扑为 `intro_* → choose → resp_*` 单轮结构，但引擎层已支持多轮穿插。
- 触发约定：Boss 演出在英雄移动到 Boss 实体相邻格时 `queueNarrativeScene(...)`；幕间演出在上一幕 `unlocks` 任务完成、任务链解析器检测到 `storyFlags` 时触发。
- 语音生成：根据 `dialogue.voices` 中每个 voiceId 在 `dialog_voice.json` 中的 `characterId` 字段，使用 `characters.json` 中对应的音色参数**按人物分别生成**。旁白用 `narrator` 音色，角色用各自 `characterId` 对应音色。
- 图片生成：根据 `出场人员` 和场景描述，使用 `src/assets/data/image_prompt.txt` 中的提示词生成场景图；角色全身像与头像图须先生成作为视觉锚点。详见 §5.1.5 资源生成流程。
```

**保留**：`speaker`、`出场人员` 定义段（仍有效）

---

### 2.5 任务 5：更新 `docs/multi-round-dialogue-diagnostic.md`

**目标**：把诊断报告从"待修复"更新为"已修复"，新增节点图迁移完成报告。

**修改点**：

#### 2.5.1 §3 各小节标记"已修复"

在 §3.1（场景缺少 introVoice）、§3.2（choice.voice 单字符串）、§3.5（随机事件缺少 introVoice）、§3.6（_playerchoice/_response 不支持多轮）每节末尾添加：

```markdown
> ✅ **已修复（2026-07-20，节点图全量迁移）**：详见 §6 节点图全量迁移完成报告。
```

#### 2.5.2 §5 结论与优先级表标记完成

把表格中 P0/P1/P2 行的"复杂度"列改为"✅ 已完成"，并在表格下方添加：

```markdown
**所有 P0-P2 工作项已通过节点图全量迁移完成**。详见 §6。
```

#### 2.5.3 新增 §6 节点图全量迁移完成报告

```markdown
## 6. 节点图全量迁移完成报告（2026-07-20）

### 6.1 迁移范围
- 19 个主线 scene 全部从旧格式（introVoice/text/mode/choices）迁移到显式 `nodes` + `startNodeId` 字段
- 5 个核心代码文件改造：types/game.ts、storyData.ts、storyEffects.ts、useNarrativeNode.ts、NarrativeDialog.tsx
- 删除 `_playerchoice/_response` 两阶段补丁（storyEffects.ts L144-237）

### 6.2 多轮对话支持
- 19 个 scene 的 `dialogs-1` 多段语音按段拆分到多个 dialogue 节点（如 story_prologue: intro_1(s1) → intro_2(s2) → choose → resp_*）
- 节点图模型本身是有向图，支持任意拓扑（choice → dialogue → choice 链），当前数据为单轮结构但引擎层已就绪

### 6.3 introVoice 字段处理
- `introVoice` 字段标记为 `@deprecated`，类型保留为可选（向后兼容）
- 主线 scene 不再设置 `introVoice`
- random events / side quests / endings 通过 `expandSceneToNodes` 自动展开，不再被 NarrativeDialog 直接消费

### 6.4 验证结果
- `npm.cmd run build`：无新增 TypeScript 错误
- `node scripts/audit-story-loading.mjs`：9 项节点图审计全部通过
- 详见 `docs/story-node-graph-design.md` 设计文档
```

---

## 3. 实施顺序（TodoWrite 任务清单）

按依赖顺序执行：

| # | 任务 | 依赖 | 优先级 |
|---|---|---|---|
| 1 | 扩展 `scripts/audit-story-loading.mjs`：重写 [5]、新增 [5b]、重写 [9]、更新 [10] | 无 | high |
| 2 | 运行 `npm.cmd run build` 验证 | 已完成的代码改动 | high |
| 3 | 运行 `node scripts/audit-story-loading.mjs` 验证 | 1 | high |
| 4 | 运行 `node scripts/validate-ai-p0.mjs` 验证 | 已完成的代码改动 | medium |
| 5 | 运行 `git diff --check` 格式检查 | 1 | high |
| 6 | 创建 `docs/story-node-graph-design.md` | 无 | medium |
| 7 | 更新 `docs/story-script.md` §5 | 无 | medium |
| 8 | 更新 `docs/multi-round-dialogue-diagnostic.md` | 6 | low |

---

## 4. 兼容性与风险

### 4.1 兼容性
- `audit-story-loading.mjs` 修改是脚本层，不影响运行时
- `docs/` 下文档修改不影响代码
- 验证脚本的修改不影响游戏运行时行为

### 4.2 风险

| 风险 | 缓解措施 |
|---|---|
| audit 脚本新增节点图审计后报错（如发现某 scene 有环或断链） | 定位具体 scene/node，修正 JSON |
| `npm run build` 报告 TypeScript 错误 | 检查 `types/game.ts` 中 `@deprecated` 字段是否被其他代码引用，逐项修复 |
| `validate-ai-p0.mjs` 失败 | 剧情修改不应触及 AI 流程，若失败需排查是否有意外影响 |
| 文档行号失效 | 引用模块名和函数名而非行号（AGENTS.md §6 要求） |

---

## 5. 验证方案

### 5.1 静态验证
```powershell
npm.cmd run build
```

### 5.2 数据完整性验证
```powershell
node scripts/audit-story-loading.mjs
```
预期：9 项节点图审计全部通过，0 issue。

### 5.3 游戏不变量验证
```powershell
node scripts/validate-ai-p0.mjs
```

### 5.4 格式检查
```powershell
git diff --check
```

---

## 6. 限制说明

- 本次不修改 `narrative-scenes.json` 数据（已迁移完成）
- 本次不修改核心代码文件（已迁移完成）
- 本次仅扩展审计脚本、运行验证、同步文档
- random events / side quests / endings 仍走 `expandSceneToNodes` 自动展开路径（不在本次范围）
