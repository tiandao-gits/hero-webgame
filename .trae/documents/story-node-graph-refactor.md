# 剧情节点图重构

## Context

用户反馈 `introVoice` 字段逻辑有问题：当前 `getNarrativeScene` 默认把 `playbackSequences[sceneId.dialogs-1]` 作为开场语音，假设"剧情一开始是旁白"，但实际 dialogs-1 已经是多角色多轮对话。更严重的是，用户的需求是"多轮对话后才进入分支选择，分支选择也不止一个，中间穿插剧情对话"——当前架构完全无法表达链式剧情。

**真正的设计局限**：
1. `NarrativeDialog.choose()` 只播 `choice.voice` 单段语音，然后调用 `resolveChoice(choiceId)` 直接关闭场景
2. `dialog_voice.json` 已有 99 个 `playbackSequences[sceneId.choiceId]` 多段对话（玩家台词 + NPC 回应），但 NarrativeDialog 完全没用上
3. `storyEffects.ts` 第 144-231 行有一个"穷人版节点图"补丁（`_playerchoice`/`_response` 两阶段），但只能表达 2 跳且数据流丑陋

**本次重构目标**：把剧情系统从"扁平 scene + 单段 choice.voice"重构为节点图模型，把 `_playerchoice/_response` 补丁泛化为任意拓扑的节点图引擎。修复用户痛点：选择后的 NPC 回应语音（playbackSequences 的 s2 段）能完整播放。

**用户已确认的设计决策**：
1. 节点图数据存储在 `narrative-scenes.json` 中新增 `nodes` 字段（同文件，向后兼容）
2. 现有 19 个 scene 用数据迁移方式过渡到节点图
3. `playbackSequences[sceneId.choiceId]` 作为新 dialogue 节点的 voices
4. 本次必做：迁移 4 个 transition 场景（`story_act1` / `story_transition_1` / `story_transition_2` / `story_transition_3`）到显式节点图格式；其他 15 个 scene 暂用运行时自动转换兼容，后续可逐步迁移

## 数据模型设计

### 新增类型（src/types/game.ts）

```typescript
/** 对话节点：播放一段或多段语音 + 字幕 */
export interface NarrativeDialogueNode {
  id: string                       // 节点 ID，scene 内唯一
  type: 'dialogue'
  voices?: string[]                // 语音 voice_id 列表（按顺序播放）；可省略
  text?: string                    // 字幕文本；省略时由 voices 反查 getVoiceText 重建
  speaker?: string                 // 说话人显示名；省略时沿用 scene.speaker
  characterId?: string             // 立绘 characterId；省略时沿用 scene.characterId
  next?: string                    // 跳转目标：播完后跳到的下一节点 ID
  end?: boolean                    // 若 next 未设置且 end=true，标记场景结束
}

/** 选择节点的边（选项） */
export interface NarrativeChoiceEdge {
  id: string                       // 选项 ID（与 story-effects.json 的 choiceId 一致）
  label: string
  description?: string             // 省略时由 voices[0]/edge.voice 重建
  voice?: string                   // 兼容旧 choice.voice
  next: string                     // 选择后跳转的节点 ID（必填）
  handler?: string
  storyFlag?: string | null
  storyDirection?: string
}

/** 选择节点：弹出选项框 */
export interface NarrativeChoiceNode {
  id: string
  type: 'choice'
  prompt?: string                  // 选项前的提示文本（可选）
  choices: NarrativeChoiceEdge[]
}

export type NarrativeNode = NarrativeDialogueNode | NarrativeChoiceNode
```

### 扩展 NarrativeScene（向后兼容）

```typescript
export interface NarrativeScene {
  // ... 旧字段全部保留（id/title/speaker/text/portrait/choices/mode/introVoice/...）

  /** 节点图（新格式）。若设置，运行时按节点图推进；否则用旧 choices/introVoice 流程 */
  nodes?: NarrativeNode[]
  /** 起始节点 ID（节点图模式）。省略时默认为 nodes[0].id */
  startNodeId?: string
  /** 运行时字段：当前所在节点 ID。不持久化，由 resolveNarrativeChoice 更新 */
  currentNodeId?: string
}
```

### 与现有 NarrativeChoice 的兼容

- `NarrativeChoiceEdge` 与 `NarrativeChoice` 字段大部分重叠（id/label/description/voice/handler/storyFlag/storyDirection）
- 关键差异：`NarrativeChoiceEdge` 必填 `next`；`NarrativeChoice` 有 `response/responseVoice/responseSpeaker`（旧补丁用）
- 转换规则：运行时把 choice 节点的 edge 转成 `NarrativeChoice` 传给 `resolveStoryChoice`，丢掉 `next`（跳转由节点图引擎处理），并显式 `response: undefined` 以跳过旧两阶段补丁

## 数据迁移策略

### 自动转换规则（用于 15 个未迁移 scene + side quest + random event + ending）

新增 `expandSceneToNodes(scene, playbackSceneId?)` 纯函数，输入旧格式 scene，输出补全 nodes + startNodeId 的 scene：

1. **起始 dialogue 节点 `intro`**：
   - `voices = scene.introVoice 数组化 ?? getPlaybackSequence(playbackSceneId, 'dialogs-1') ?? []`
   - `text = scene.text ?? getSceneSubtitle(playbackSceneId)`
   - `next = 'choose'`（choices 非空）或 `end = true`（choices 空）

2. **choice 节点 `choose`**（仅当 choices 非空）：
   - `choices`: 每个 choice 转 edge，`next = 'resp_${choice.id}'`
   - `description` 用 `getChoiceLine` 重建（与现有 `getNarrativeScene` 一致）

3. **回应 dialogue 节点 `resp_${choice.id}`**（每个 choice 一个）：
   - `voices = getPlaybackSequence(playbackSceneId, choice.id) ?? (choice.voice ? [choice.voice] : [])`
   - 若 voices 为空 AND side quest（无 playbackSceneId 对应序列）→ 不生成 resp 节点，`edge.next` 改为 `end`（即直接关闭）
   - 否则 `end = true`

### 4 个 transition scene 显式迁移

以 `story_transition_1` 为例（5 段开场 + 3 个选项各 1 段回应）：

```json
{
  "id": "story_transition_1",
  "act": "transition",
  "speaker": "罗兰（独白）+ 摄政官",
  "characterId": "roland",
  "title": "剑选之夜",
  "portrait": "🌙",
  "bgImage": "scenes/transition_1",
  "bgm": "story_emotional",
  "mode": "choice",
  "mandatory": false,
  "choices": [ /* 旧 choices 保留，旧客户端回退用 */ ],
  "startNodeId": "intro",
  "nodes": [
    {
      "id": "intro",
      "type": "dialogue",
      "voices": ["scenes/sct1_d1_s1", "scenes/sct1_d1_s2", "scenes/sct1_d1_s3", "scenes/sct1_d1_s4", "scenes/sct1_d1_s5"],
      "next": "choose"
    },
    {
      "id": "choose",
      "type": "choice",
      "prompt": "罗兰该如何表态？",
      "choices": [
        { "id": "t1_resolve", "label": "立誓出征，先走巫妖", "voice": "scenes/sct1_t1_resolve", "next": "resp_t1_resolve", "handler": "hero.atk += 5", "storyFlag": "t1_resolve" },
        { "id": "t1_doubt", "label": "自问是否够格", "voice": "scenes/sct1_t1_doubt", "next": "resp_t1_doubt", "handler": "addTask('Q_royal_tomb')", "storyFlag": "t1_doubt" },
        { "id": "t1_pray", "label": "默祷先王", "voice": "scenes/sct1_t1_pray", "next": "resp_t1_pray", "handler": "hero.maxHp += 10", "storyFlag": "t1_pray" }
      ]
    },
    { "id": "resp_t1_resolve", "type": "dialogue", "voices": ["scenes/sct1_t1_resolve_s1"], "end": true },
    { "id": "resp_t1_doubt", "type": "dialogue", "voices": ["scenes/sct1_t1_doubt_s1"], "end": true },
    { "id": "resp_t1_pray", "type": "dialogue", "voices": ["scenes/sct1_t1_pray_s1"], "end": true }
  ]
}
```

其他 3 个 transition scene 同结构：
- `story_act1`：3 段开场 + 3 选项（`act1_raid` 有 2 段回应）
- `story_transition_2`：4 段开场 + 4 选项（`t2_regent` 有 2 段回应，其他 1 段）
- `story_transition_3`：4 段开场 + 3 选项各 1 段回应

### playbackSequences 映射

| playbackSequences key | 节点图位置 |
|---|---|
| `<sceneId>.dialogs-1` | intro 节点的 voices |
| `<sceneId>.<choiceId>` | `resp_<choiceId>` 节点的 voices |
| `gameOver.<endingId>` | ending scene intro 节点的 voices |
| `<eventCode>.dialogs-1` / `<eventCode>.<branchId>` | random event 的 intro / resp 节点 voices |

## 运行时引擎改造

### 新增 src/game/story/nodeGraph.ts（约 80 行）

实现 `expandSceneToNodes(scene, playbackSceneId?)` 纯函数。special case：
- `playbackSceneId = null`（side quest）：无 dialogs-1 序列，intro 节点仅显示 quest.description 文本；无 choice 回应序列 → 不生成 resp 节点
- `playbackSceneId = 'gameOver'`（ending）：用 `getPlaybackSequence('gameOver', endingId)` 而非 `getPlaybackSequence(sceneId, 'dialogs-1')`

### storyData.ts 改造（约 +20 行）

4 个 get*Scene 入口调用 `expandSceneToNodes`：
- `getNarrativeScene(sceneId)` → `expandSceneToNodes(scene, scene.id)`，并设置 `currentNodeId = startNodeId`
- `getSideQuestScene(taskId)` → `expandSceneToNodes(scene, null)`
- `pickRandomEvent(turn, state)` → `expandSceneToNodes(scene, event.code)`
- `getEndingScene(state, outcome)` → `expandSceneToNodes(scene, 'gameOver')`（特殊处理 key 格式）

### diplomacyActions.ts 改造（约 +50 行）

`resolveNarrativeChoice` 改造为三段式：

```typescript
resolveNarrativeChoice: (choiceId) => {
  const state = get()
  const scene = state.narrativeScene
  if (!scene) return

  // 节点图模式
  if (scene.nodes?.length) {
    const currentNode = scene.nodes.find(n => n.id === (scene.currentNodeId ?? scene.startNodeId))

    // case 1: choice 节点 + 用户选了某个 edge
    if (currentNode?.type === 'choice') {
      const edge = currentNode.choices.find(c => c.id === choiceId)
      if (!edge) return
      // 应用 effects：把 edge 转 NarrativeChoice 传给 resolveStoryChoice
      const choiceForEffects: NarrativeChoice = {
        id: edge.id, label: edge.label, description: edge.description,
        voice: edge.voice, handler: edge.handler,
        storyFlag: edge.storyFlag, storyDirection: edge.storyDirection,
        response: undefined  // 跳过旧 _playerchoice/_response 补丁
      }
      const result = resolveStoryChoice(state, choiceForEffects)
      // 跳转到 edge.next 节点（覆盖 result.patch.narrativeScene 防止被旧补丁覆盖）
      set({
        ...result.patch,
        narrativeScene: { ...scene, currentNodeId: edge.next }
      })
      if (choiceId === 'reforge_castle' || choiceId === 'reforge_field') AudioManager.play('swordReforge')
      if (result.declareWarTargetId) get().declareWar(result.declareWarTargetId, 'player')
      get().checkTasks()
      return
    }

    // case 2: dialogue 节点 + 用户点"继续"
    if (currentNode?.type === 'dialogue' && choiceId === 'dialogue_continue') {
      if (currentNode.next) {
        set({ narrativeScene: { ...scene, currentNodeId: currentNode.next } })
      } else {
        // end 节点 → 关闭场景；复用 storyEffects.ts 中 dialogue_continue 的特殊处理（ending → epilogue 切换）
        const result = resolveStoryChoice(state, undefined)
        set({
          ...result.patch,
          narrativeScene: result.patch.narrativeScene ?? null
        })
        get().checkTasks()
      }
      return
    }
  }

  // 旧格式回退（无 nodes 字段）：保留原 resolveNarrativeChoice 行为
  const choice = scene.choices.find(candidate => candidate.id === choiceId)
  const result = resolveStoryChoice(state, choice)
  set(result.patch)
  if (choiceId === 'reforge_castle' || choiceId === 'reforge_field') AudioManager.play('swordReforge')
  if (result.declareWarTargetId) get().declareWar(result.declareWarTargetId, 'player')
  get().checkTasks()
}
```

### NarrativeDialog.tsx 改造（约 +30 行）

派生 `currentNode` 由 `scene.nodes` + `scene.currentNodeId` 计算。无 nodes 时回退到旧逻辑（用 scene.introVoice）：

```typescript
const currentNode = useMemo(() => {
  if (!scene?.nodes?.length) return null
  const id = scene.currentNodeId ?? scene.startNodeId ?? scene.nodes[0].id
  return scene.nodes.find(n => n.id === id) ?? null
}, [scene?.id, scene?.currentNodeId, scene?.nodes])

const voices = useMemo(() => {
  if (currentNode?.type === 'dialogue') return currentNode.voices ?? []
  if (currentNode?.type === 'choice') return []  // choice 节点不播语音
  // 旧格式回退
  if (!scene?.introVoice) return []
  return Array.isArray(scene.introVoice) ? scene.introVoice : [scene.introVoice]
}, [currentNode, scene?.id, scene?.introVoice])

// isChoicePopup 改判
const isChoicePopup = currentNode?.type === 'choice'
  || (!scene?.nodes?.length && !!scene && scene.mode !== 'dialogue' && scene.choices.length > 0)

// 字幕显示
const subtitle = currentNode?.type === 'dialogue'
  ? (currentNode.text ?? currentNode.voices?.map(getVoiceText).filter(Boolean).join('\n') ?? '')
  : currentNode?.type === 'choice'
    ? (currentNode.prompt ?? '')
    : scene?.text ?? ''
```

为保持文件 ≤500 行（当前 405 行），把节点派生 hook 抽到 `src/ui/story/useNarrativeNode.ts`（约 40 行）。

### storyEffects.ts 改造（约 +8 行）

`resolveStoryChoice` 加节点图模式守卫，跳过旧 `_playerchoice/_response` 补丁：

```typescript
// 节点图模式：跳过旧两阶段补丁，由 diplomacyActions 负责节点跳转
const isNodeGraphMode = !!state.narrativeScene?.nodes?.length
if (!isNodeGraphMode && choice?.response && choiceId !== 'dialogue_continue'
    && !sceneId.endsWith('_response') && !sceneId.endsWith('_playerchoice')) {
  // ... 旧补丁逻辑保留
}
```

`dialogue_continue` 处理 ending → epilogue 切换的逻辑（行 118-125）保留不变。

### saveStore.ts 改造（约 +3 行）

`migrateSaveState` 清理 `storyFlags.__pendingResponse` 旧字段：

```typescript
delete s.storyFlags?.['__pendingResponse']
```

## 关键场景的行为说明

1. **旧 scene（自动转换，15 个 scene + random event + ending）**：
   - 进入场景：currentNodeId=intro，播 intro.voices
   - 播完 → 用户点"继续" → 跳到 choose 节点
   - choose 节点：showChoicePopup=true，等用户选
   - 用户选 → 应用 effects + 跳到 resp_<choiceId> 节点 → 播 resp.voices（**修复用户痛点：s2 回应语音能播放**）
   - resp 播完 → end=true → 用户点"继续" → 关闭场景

2. **新 scene（显式 nodes，4 个 transition scene）**：拓扑与自动转换结果一致，但数据显式写在 JSON 中，未来可扩展为多轮对话 + 多分支

3. **无 choices 的 dialogue scene（story_regent_truth / story_epilogue）**：单个 intro 节点 end=true，播完关闭

4. **ending scene**：单个 intro 节点 end=true，播完点"继续" → storyEffects.ts 把 narrativeScene 切到 story_epilogue

5. **side quest**：intro 节点仅显示 quest.description 文本（无语音）；无 resp 节点（选完即关闭，与现状一致）

6. **random event**：intro + resp_<branchId> 节点图模式自动播放分支回应（之前未被使用的语音现在会播）

## 兼容性方案

1. **旧存档**：`saveStore.ts` 第 283-285 行已强制 `narrativeScene: null`，`currentNodeId` 是运行时字段不持久化，无需迁移；`migrateSaveState` 中清理 `__pendingResponse` 旧 flag
2. **side quest 和 random event**：不修改 JSON 数据文件，仅 storyData.ts 入口加 `expandSceneToNodes` 调用，行为与现状一致或更好（resp 语音会播）
3. **story-effects.json**：`edge.id` 与原 `choice.id` 一致，无需修改；`applyRegisteredEvent`/`applyNarrativeChoice`/`applySideQuestChoice` 仍按 choiceId 查 effects
4. **公开 API**：`useGameStore.narrativeScene` 类型扩展（加可选字段），`resolveNarrativeChoice(choiceId)` 签名不变，`queueNarrativeScene(scene)` 签名不变；调用方（`gameStore.ts` 第 742 行 boss 场景、第 1146 行随机事件、第 2104 行任务领奖）无需修改

## 文件修改清单

| 文件 | 修改要点 | 预计行数 |
|------|---------|---------|
| `src/types/game.ts` | 新增 `NarrativeDialogueNode` / `NarrativeChoiceEdge` / `NarrativeChoiceNode` / `NarrativeNode` 类型；扩展 `NarrativeScene` 增加 `nodes?` / `startNodeId?` / `currentNodeId?` 字段 | +35 |
| `src/assets/data/narrative-scenes.json` | 4 个 transition scene 新增 `nodes` + `startNodeId` 字段（显式节点图）；旧 `choices` / `introVoice` 字段保留 | +130 |
| `src/game/story/nodeGraph.ts`（新文件） | 实现 `expandSceneToNodes(scene, playbackSceneId?)` 纯函数 | +80 |
| `src/game/story/storyData.ts` | 4 个 get*Scene 入口调用 `expandSceneToNodes` | +20 |
| `src/game/story/storyEffects.ts` | `resolveStoryChoice` 加节点图模式守卫，跳过旧 `_playerchoice/_response` 补丁 | +8 |
| `src/stores/game/diplomacyActions.ts` | `resolveNarrativeChoice` 改造为三段式（choice 跳转 / dialogue 继续 / 旧格式回退） | +50 |
| `src/ui/story/NarrativeDialog.tsx` | `voices` / `currentNode` / `isChoicePopup` 派生改为基于 `currentNode`；旧格式回退保留 | +30 |
| `src/ui/story/useNarrativeNode.ts`（新文件） | 抽离节点派生逻辑，避免 NarrativeDialog 超 500 行 | +40 |
| `src/stores/saveStore.ts` | `migrateSaveState` 清理 `storyFlags.__pendingResponse` 旧字段 | +3 |
| `scripts/audit-story-loading.mjs` | 新增节点图审计项：nodes 字段合法性、ID 唯一性、next 引用合法性、可达性、voices 引用、模拟 expandSceneToNodes | +100 |
| `docs/story-node-graph-design.md`（新文档） | 设计文档：数据模型、迁移策略、运行时引擎、向后兼容、渐进式路线 | +200 |

**总改动约 700 行**（含新文件和文档；不含新文件时修改现有文件约 +250 行）。

## 验证方案

### audit-story-loading.mjs 更新（新增节点图审计）

1. **节点图字段合法性**：nodes 字段存在时，每个 node 必须有 `id` + `type`；dialogue 节点有 `voices`（可空数组）+ `text`（可空）+ `next` 或 `end=true`（必须其一）；choice 节点有非空 `choices[]`
2. **节点 ID 唯一性**：同一 scene 内 nodes 的 id 不能重复
3. **next 引用合法性**：所有 `next` 必须指向 nodes 中存在的 id
4. **end 标记完整性**：dialogue 节点必须有 `next` 或 `end=true`；choice 节点的 edge 必须有 `next`
5. **voices 引用**：nodes 中 voices 的 voiceId 必须能在 `dialogVoice.voices` 中解析（含三向 alias）
6. **startNodeId**：若设置必须指向 nodes 中存在的 id；未设置时默认 nodes[0].id
7. **节点可达性**：从 startNodeId 出发 BFS，所有节点必须可达，且至少有一个 end 节点
8. **choice edge.id 与 story-effects.json 对应**（warning）：edge.id 应在 `story-effects.json.choices` 中有条目（side quest 例外）
9. **expandSceneToNodes 模拟**：对 19 个 scene + 21 个 event + 9 个 ending 调用模拟，断言生成的 nodes 数量、拓扑、voices 引用都合法

### 集成测试（手动）

按 storyProgression.ts 故事节拍顺序验证关键路径：

1. **新游戏 → story_prologue**：播 2 段开场（narrator + adrian）→ 弹 3 选项 → 选 prologue_ready → **播 2 段回应（roland + adrian）→ 关闭**。重点验证 s2 回应语音现在能播放
2. **完成 task_1+task_2 → story_act1**（显式迁移）：播 3 段开场 → 弹 3 选项 → 选 act1_raid → 播 2 段回应 → 关闭
3. **Q_tribute+task_3 → story_transition_1**（显式迁移）：播 5 段开场 → 弹 3 选项 → 选 t1_resolve → 播 1 段回应 → 关闭
4. **shardCount>=1 → story_transition_2**（显式迁移）：播 4 段开场 → 弹 4 选项 → 选 t2_regent → 播 2 段回应 → 关闭
5. **soulDecisionMade → story_transition_3**（显式迁移）：播 4 段开场 → 弹 3 选项 → 选 t3_king → 播 1 段回应 → 关闭
6. **flag.regentRevealed → story_regent_truth**：播 2 段开场 → 自动关闭（无选项）
7. **任一结局 → ending scene**：播 gameOver.<id> → 点"继续观看尾声" → story_epilogue → 自动关闭
8. **第 10 回合后随机事件**：例如 E1 event_caravan，播 2 段开场 → 弹 2 选项 → 选 event_caravan_guard → **播 1 段回应** → 关闭
9. **side quest**：Q_tribe_feud，显示描述文本（无语音）→ 弹 4 选项 → 选完即关闭（无 resp 节点）
10. **旧存档读档**：narrativeScene=null，进入新场景正常播放；`storyFlags.__pendingResponse` 被清理

### 回归验证（AGENTS.md 第 5 节）

```powershell
# TypeScript + 构建检查
npm.cmd run build

# 资源加载完整性（含新增节点图审计）
node scripts/audit-story-loading.mjs

# AI 不变量（diplomacyActions 改动可能影响）
node scripts/validate-ai-p0.mjs

# 格式检查
git diff --check
```

## 渐进式迁移路线

**阶段 1（本次实施）**：
- 实现数据模型和 `expandSceneToNodes` 自动转换
- 4 个 transition scene 显式迁移到 nodes 格式
- `NarrativeDialog` 和 `resolveNarrativeChoice` 改造支持节点图
- 旧 scene 自动转换兼容；旧 `_playerchoice/_response` 补丁保留作为回退
- 修复用户痛点：playbackSequences[sceneId.choiceId] 的 s2 回应语音能播放

**阶段 2（后续）**：
- 把剩余 15 个 scene 显式迁移到 nodes 格式（纯数据迁移，不改代码）
- 移除 `storyEffects.ts` 中旧 `_playerchoice/_response` 两阶段流程代码（行 144-231）
- 评估是否给 side quest 添加 playbackSequences（让 resp 节点也有语音）

**阶段 3（后续）**：
- 利用节点图支持更复杂的多轮对话 + 多分支选择（如 `story_boss_emperor` 的 5 选项 + 中间穿插对话）
- 节点图可视化编辑工具（可选）

## 风险与限制

1. **NarrativeDialog.tsx 行数**：当前 405 行接近 500 行上限，改造后可能超限。**应对**：把节点派生逻辑抽到 `src/ui/story/useNarrativeNode.ts` hook
2. **side quest resp 节点无语音**：side quest 没有 playbackSequences，自动转换会跳过 resp 节点（edge.next 直接 end）。**应对**：这是预期行为，与现状一致
3. **`__pendingResponse` 旧 flag 残留**：旧存档可能残留该 JSON 字符串。**应对**：`migrateSaveState` 中清理
4. **currentNodeId React state 时序**：`scene` 切换时 `currentNodeId` 需要重置为 `startNodeId`。**应对**：由 `queueNarrativeScene` 和 `getNarrativeScene` 在创建 scene 时直接设置 `currentNodeId = startNodeId`
5. **节点图模式下 `result.patch.narrativeScene` 覆盖**：`storyEffects.ts` 可能把 `narrativeScene` 改成 `_playerchoice`。**应对**：节点图守卫已跳过该分支；`resolveNarrativeChoice` 在 set 时显式覆盖 `narrativeScene` 保留 nodes + currentNodeId
6. **`story_boss_emperor` 等 boss scene 的特殊 effects**：如 `emperor_refuse` 触发 `triggerEnding('end_refusal')`。**应对**：effects 由 `resolveStoryChoice` 应用，节点图引擎只负责跳转；end 节点播完后由 `dialogue_continue` 走 storyEffects 现有的 ending 切换逻辑
