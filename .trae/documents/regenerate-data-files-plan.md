# 重新生成 src/assets/data/ 全部数据文件 + 把生成逻辑写入 story-script.md

## Summary（任务摘要）

用户要求：重新生成 `src/assets/data/` 下的全部 8 个数据文件一次，并把生成逻辑（脚本依赖顺序、节点图自动转换规则）补充写入 `docs/story-script.md`。

**核心挑战**：现有 `scripts/generate-story-data.mjs` 的 `generateNarrativeScenes()` 直接读取 `.dbg/git-ns.json`（旧字段格式：`text/mode/choices`，无 `nodes/startNodeId`）并原样输出，**若直接重跑会覆盖上一会话手工迁移完成的 19 个 scene 节点图**。

**解决方案**：新增独立转换模块 `scripts/lib/convert-to-node-graph.mjs`，把旧格式 + `dialog_voice.json.playbackSequences` 自动转换为节点图格式；同时修改 `generate-story-data.mjs` 调用此模块，并移除已废弃的 `generateSideQuests()`（side-quests 已合并进 tasks.json）。

## Current State Analysis（现状分析）

### src/assets/data/ 当前 8 个文件

| 文件 | 大小 | 生成脚本 |
| --- | --- | --- |
| `characters.json` | 10.8 KB | `generate-resource-manifest.mjs` |
| `dialog_voice.json` | 196 KB | `generate-dialog-voice.mjs` |
| `image_prompt.txt` | 90.7 KB | `generate-pic-prompt.mjs` |
| `narrative-scenes.json` | 52.6 KB | `generate-story-data.mjs` |
| `random-events.json` | 25.9 KB | `generate-story-data.mjs` |
| `resource-manifest.json` | 9.8 KB | `generate-resource-manifest.mjs` |
| `story-effects.json` | 35.5 KB | `generate-story-data.mjs` |
| `tasks.json` | 19.3 KB | `generate-story-data.mjs` |

### 关键事实源 / 输入文件

- `.dbg/git-ns.json`：git HEAD 导出的旧格式 narrative-scenes（19 个 scene，含 `text/mode/choices`，无 `nodes/startNodeId`，`choices[].voice` 字段为单段 voice_id）
- `.dbg/git-re.json`：旧格式 random-events（21 个事件）
- `.dbg/git-tasks.json`：已合并的 tasks（19 个任务：8 main + 1 boss + 10 side-quest）
- `.dbg/git-sq.json`：旧 side-quests.json 数据（**已废弃**，side-quests 已合并进 tasks.json，本次不再生成 `side-quests.json`）
- `src/assets/data/dialog_voice.json`：含 `playbackSequences`（148 个 key），格式 `<sceneId>.dialogs-1` / `<sceneId>.<choiceId>` / `gameOver.<endingId>`，值为 `voice_id[]`

### narrative-scenes.json 当前节点图结构（手工迁移成果，必须保留）

- 19 个 scene 全部已迁移为节点图：含 `startNodeId` + `nodes[]`
- 节点类型：`dialogue`（`voices` + `next` 或 `end: true`）/ `choice`（`choices[].next`）
- 多段开场白按段拆分到多个 `dialogue` 节点：`intro_1 → intro_2 → ... → choose → resp_<choiceId>(end=true)`
- `story_soul_abyss.end_soul_direct`：特殊节点，`voices: []` + 有意义 `text`（无对应 `playbackSequences.story_soul_abyss.soul_direct` key，因 `soul_direct` 是 noOp 选项无回应语音）

### 关键问题：旧→新格式转换需要覆盖的语义

1. **拆分开场白**：`playbackSequences[sceneId + '.dialogs-1']` 是 `voice_id[]`，每段对应一个 `dialogue` 节点（`intro_1` / `intro_2` / ...），按顺序用 `next` 串接，最后一段 `next: 'choose'`
2. **choice 节点**：从旧 `scene.choices[]` 提取 `{ id, label, description }`，每个 choice 的 `next` 指向 `resp_<choiceId>` 或 `end_<choiceId>`（无回应语音时）
3. **resp 节点**：从 `playbackSequences[sceneId + '.' + choiceId]` 取 `voice_id[]`，构造 `dialogue` 节点，`end: true`
4. **无回应语音的 choice**：构造 `dialogue` 节点 `end_<choiceId>`，`voices: []`，`text` 使用 fallback（仅 `soul_direct` 一个 case）
5. **endingScenes 精简**：移除 `text/mode/choices` 旧字段，保留 `id/triggerCondition/title/portrait/bgImage/bgm` 6 个字段
6. **scene 级旧字段清理**：移除 `scene.text/mode/choices/introVoice`，新增 `startNodeId/nodes`

## Proposed Changes（具体改动）

### 1. 新建 `scripts/lib/convert-to-node-graph.mjs`（独立转换模块，~150 行）

**职责**：导出 `convertNarrativeScenesToNodeGraph(src, dialogVoice)` 纯函数，把旧格式 narrative-scenes 转换为节点图格式。

**核心算法**：

```javascript
export function convertNarrativeScenesToNodeGraph(src, dialogVoice) {
  const ps = dialogVoice.playbackSequences || {}
  const out = { ...src }
  out.scenes = (src.scenes || []).map(scene => convertScene(scene, ps))
  if (Array.isArray(src.endingScenes)) {
    out.endingScenes = src.endingScenes.map(stripLegacyFields)
  }
  return out
}

function convertScene(scene, ps) {
  const sceneId = scene.id
  const introVoices = ps[`${sceneId}.dialogs-1`] || []
  const introNodes = introVoices.map((vid, i) => ({
    id: `intro_${i + 1}`,
    type: 'dialogue',
    voices: [vid],
    next: i < introVoices.length - 1 ? `intro_${i + 2}` : 'choose',
  }))

  const choices = (scene.choices || []).map(c => ({
    id: c.id,
    label: c.label,
    description: c.description,
    next: hasRespVoice(sceneId, c.id, ps) ? `resp_${c.id}` : `end_${c.id}`,
  }))
  const chooseNode = { id: 'choose', type: 'choice', choices }

  const respNodes = (scene.choices || []).map(c => {
    const respVoices = ps[`${sceneId}.${c.id}`] || []
    if (respVoices.length > 0) {
      return { id: `resp_${c.id}`, type: 'dialogue', voices: respVoices, end: true }
    }
    // 无回应语音 fallback（仅 soul_direct）
    return {
      id: `end_${c.id}`,
      type: 'dialogue',
      voices: [],
      text: RESP_TEXT_FALLBACK[`${sceneId}.${c.id}`] || '',
      end: true,
    }
  })

  const nodes = [...introNodes, chooseNode, ...respNodes]
  const startNodeId = introNodes.length > 0 ? 'intro_1' : 'choose'

  // 移除旧字段，保留元数据字段
  const { text, mode, choices: _drop, introVoice, ...rest } = scene
  return { ...rest, startNodeId, nodes }
}

function hasRespVoice(sceneId, choiceId, ps) {
  const v = ps[`${sceneId}.${choiceId}`]
  return Array.isArray(v) && v.length > 0
}

function stripLegacyFields(ending) {
  const { text, mode, choices, introVoice, ...rest } = ending
  return rest
}

const RESP_TEXT_FALLBACK = {
  'story_soul_abyss.soul_direct':
    '你不再言语，提剑直入魂渊深处。剑光所至，寒霜尽散，魂魄的回响在裂隙间震荡开来。',
}
```

**说明**：
- 不读文件、不写文件，纯函数；输入是旧 JSON 对象 + dialogVoice 对象，输出是节点图 JSON 对象
- `RESP_TEXT_FALLBACK` 字典保留扩展余地，目前仅 `soul_direct` 一条
- 输出保留 `scenes[]` 顺序与所有元数据字段（id/act/trigger/triggerCondition/speaker/characterId/title/portrait/bgImage/bgm/mandatory）
- `endingScenes[]` 仅去旧字段，保留 6 个核心字段（id/triggerCondition/title/portrait/bgImage/bgm）

### 2. 修改 `scripts/generate-story-data.mjs`

**改动点**：

a. **顶部新增 import**：
```javascript
import { convertNarrativeScenesToNodeGraph } from './lib/convert-to-node-graph.mjs'
```

b. **重写 `generateNarrativeScenes()`**：
```javascript
function generateNarrativeScenes() {
  const src = readDbg('git-ns.json')
  if (!src) return
  const dialogVoice = readData('dialog_voice.json')  // 新增：依赖 dialog_voice.json
  const converted = convertNarrativeScenesToNodeGraph(src, dialogVoice)
  const out = fixPngToJpg(converted)
  out.$schema = 'narrative-scenes.v2'
  out.version = '2.0.0'
  out.source = 'docs/story-script.md §5 + §5.1.5.F 节点图自动生成'
  out.description = '主线剧情场景数据 - 节点图格式（dialogue/choice 节点有向图）。由 scripts/lib/convert-to-node-graph.mjs 从 .dbg/git-ns.json + dialog_voice.json.playbackSequences 自动生成。'
  writeData('narrative-scenes.json', out)
}
```

c. **新增 `readData()` 辅助函数**（读取已生成的 `src/assets/data/` 文件）：
```javascript
function readData(name) {
  const p = join(DATA_DIR, name)
  if (!existsSync(p)) {
    console.warn(`⚠️  src/assets/data/${name} 不存在，请先运行 generate-dialog-voice.mjs`)
    return null
  }
  return JSON.parse(readFileSync(p, 'utf8'))
}
```

d. **删除 `generateSideQuests()` 函数及其调用**（side-quests 已并入 tasks.json）：
- 删除第 82-92 行 `generateSideQuests()` 函数
- 删除主流程中 `generateSideQuests()` 调用行
- 在文件头注释中移除 `side-quests.json` 引用

e. **更新文件头注释**：移除 `side-quests.json`、新增节点图自动生成的说明

### 3. 修改 `docs/story-script.md` §5.1.5

**改动点**：

a. **修订 E 小节"生成脚本"列表**（约 65-68 行）：
- 移除 `side-quests.json` 引用
- 修订 `generate-story-data.mjs` 输出列表为 `narrative-scenes.json / random-events.json / tasks.json / story-effects.json`（不再输出 side-quests.json）
- 同步修订 §5.1.5 顶部"运行时数据文件"清单（约 55-62 行）

b. **新增 F 小节：节点图自动生成逻辑**（紧跟 E 小节之后）：

内容要点：
- **数据流**：`.dbg/git-ns.json`（旧格式）+ `dialog_voice.json.playbackSequences` → `convertNarrativeScenesToNodeGraph()` → `narrative-scenes.json`（节点图格式）
- **转换规则**：
  1. 开场白：`playbackSequences[sceneId + '.dialogs-1']` 的每段 voice_id 拆分为独立的 `dialogue` 节点 `intro_1 → intro_2 → ... → choose`
  2. 选择节点：从旧 `scene.choices[]` 构造 `choice` 节点，`choices[].next` 指向 `resp_<choiceId>`（有回应语音）或 `end_<choiceId>`（无回应语音）
  3. 回应节点：从 `playbackSequences[sceneId + '.' + choiceId]` 取 voice_id 数组构造 `dialogue` 节点，`end: true`
  4. 无回应语音 fallback：仅 `story_soul_abyss.soul_direct` 一个 case，使用 `RESP_TEXT_FALLBACK` 字典中的过渡字幕
  5. 结局场景：仅保留 `id/triggerCondition/title/portrait/bgImage/bgm` 6 个字段，移除 `text/mode/choices`
  6. 旧字段清理：scene 级 `text/mode/choices/introVoice` 全部移除
- **节点 ID 命名规范**：`intro_<n>` / `choose` / `resp_<choiceId>` / `end_<choiceId>`
- **依赖关系**：必须先运行 `generate-dialog-voice.mjs` 生成 `dialog_voice.json`，再运行 `generate-story-data.mjs` 才能完成节点图转换
- **后续扩展**：当剧本需要多轮穿插分支（如 `intro → choose → resp → choose_2 → resp_2`）时，需手工编辑 `narrative-scenes.json` 或扩展转换函数；当前 19 个 scene 拓扑为单轮结构

c. **新增 G 小节：脚本依赖图与调用顺序**：

内容要点：
- **依赖图**（ASCII）：
  ```
  generate-dialog-voice.mjs ──► dialog_voice.json ───┐
                                                       ▼
  generate-pic-prompt.mjs ───► image_prompt.txt ──► (无下游)
                                                      
  generate-resource-manifest.mjs ──► characters.json + resource-manifest.json (无下游)
  
  .dbg/git-ns.json + dialog_voice.json ──► generate-story-data.mjs ──► narrative-scenes.json
  .dbg/git-re.json ─────────────────────────────────► random-events.json
  .dbg/git-tasks.json ───────────────────────────────► tasks.json
  storyEffects 静态映射 ─────────────────────────────► story-effects.json
  ```
- **调用顺序**：
  ```powershell
  # 1. 先生成 dialog_voice.json（其他脚本依赖）
  node scripts/generate-dialog-voice.mjs
  
  # 2. 并行生成图片提示词 + 资源清单（无相互依赖）
  node scripts/generate-pic-prompt.mjs
  node scripts/generate-resource-manifest.mjs
  
  # 3. 最后生成剧情数据文件（依赖 dialog_voice.json）
  node scripts/generate-story-data.mjs
  ```
- **全量重新生成一键命令**：
  ```powershell
  node scripts/generate-dialog-voice.mjs; node scripts/generate-pic-prompt.mjs; node scripts/generate-resource-manifest.mjs; node scripts/generate-story-data.mjs
  ```
- **数据源说明**：`.dbg/` 下的 JSON 是 git HEAD 导出的旧格式 narrative-scenes/random-events/tasks 数据化产物参考；脚本以 `docs/story-script.md` 为唯一事实源，`.dbg/` JSON 仅作为 story-script.md 的数据化产物参考输入

## Assumptions & Decisions（假设与决策）

1. **决策**：保留 `.dbg/git-ns.json` 作为旧格式输入，不修改它（git HEAD 快照）
2. **决策**：转换函数为纯函数模块（`scripts/lib/convert-to-node-graph.mjs`），便于复用与单测
3. **决策**：`RESP_TEXT_FALLBACK` 字典硬编码 `soul_direct` 一条，未来如需新增可在转换模块中扩展
4. **假设**：`.dbg/git-tasks.json` 已包含合并后的 19 个任务（已验证：task ids 包含 8 main + 1 boss + 10 side-quest）
5. **假设**：`.dbg/git-re.json` 旧格式 random-events 不需要节点图转换（保持原样输出，random-events 没有节点图模型）
6. **决策**：不重新生成 `.dbg/` 文件（那是 git HEAD 快照，不在本任务范围）
7. **决策**：不重新生成实际 mp3/jpg 资源文件（本任务仅重新生成 `src/assets/data/` 下的 8 个数据文件；mp3/jpg 资源生成由外部工具完成，不在本任务范围）
8. **决策**：移除已废弃的 `generateSideQuests()` 函数（side-quests.json 不再单独存在）

## Verification（验证步骤）

1. **运行 4 个生成脚本**（按依赖顺序）：
   ```powershell
   node scripts/generate-dialog-voice.mjs
   node scripts/generate-pic-prompt.mjs
   node scripts/generate-resource-manifest.mjs
   node scripts/generate-story-data.mjs
   ```
   预期：8 个文件全部重新生成，时间戳更新

2. **运行节点图审计**（关键，确保不破坏节点图迁移成果）：
   ```powershell
   node scripts/audit-story-loading.mjs
   ```
   预期：19/19 scene 通过 9 项节点图结构审计，0 issue

3. **运行生产构建**（确保 TypeScript 无新增错误）：
   ```powershell
   npm.cmd run build
   ```
   预期：构建成功；可能残留 5 个预存 TS 错误（与本次改动无关）

4. **`git diff --check` 最终格式检查**：
   ```powershell
   git diff --check
   ```
   预期：无错误

5. **抽样人工核验 narrative-scenes.json**：
   - story_prologue：6 个节点（intro_1/intro_2/choose/resp_prologue_ready/resp_prologue_people/resp_prologue_lore），startNodeId=intro_1
   - story_soul_abyss：4 个节点（intro_1/choose/resp_soul_pray/end_soul_direct），end_soul_direct.voices=[] 且 text 为过渡字幕
   - endingScenes：仅含 6 个核心字段，无 text/mode/choices

## Files Modified（修改文件清单）

| 文件 | 操作 | 行数估算 |
| --- | --- | --- |
| `scripts/lib/convert-to-node-graph.mjs` | 新建 | ~150 行 |
| `scripts/generate-story-data.mjs` | 修改 | +30/-20 行 |
| `docs/story-script.md` | 修改 §5.1.5 | +120 行（新增 F/G 小节） |
| `src/assets/data/characters.json` | 重新生成 | (无内容变化) |
| `src/assets/data/dialog_voice.json` | 重新生成 | (无内容变化) |
| `src/assets/data/image_prompt.txt` | 重新生成 | (无内容变化) |
| `src/assets/data/narrative-scenes.json` | 重新生成 | (节点图格式，与手工迁移结果等价) |
| `src/assets/data/random-events.json` | 重新生成 | (无内容变化) |
| `src/assets/data/resource-manifest.json` | 重新生成 | (无内容变化) |
| `src/assets/data/story-effects.json` | 重新生成 | (无内容变化) |
| `src/assets/data/tasks.json` | 重新生成 | (无内容变化) |
