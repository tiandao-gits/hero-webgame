#!/usr/bin/env node
/**
 * 资源加载完整性审计脚本
 *
 * 模拟游戏运行时加载剧情/任务/随机事件的全部链路，检查：
 *   1. 4 个核心 JSON 文件能否被 import.meta.glob 解析
 *   2. dialog_voice.json 内部一致性（voices / playbackSequences / index 三向）
 *   3. narrative-scenes.json 所有引用（characterId / bgImage / bgm / voice / playbackSequences）
 *   4. endingScenes 所有引用（含 gameOver.<id> playbackSequence 约定）
 *   5. random-events.json 所有引用（event code 与 playbackSequences 匹配 / 分支 voice）
 *   6. tasks.json 合并后的 branches.voice 引用
 *   7. 所有 voiceId 能否解析到磁盘 mp3 文件
 *   8. 所有图片/BGM/SFX 引用能否解析到磁盘文件
 *   9. 运行时重建（getNarrativeScene / getEndingScene / pickRandomEvent）能否成功
 *
 * 用法：node scripts/audit-story-loading.mjs
 */
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(__dirname, '..')
const ASSETS = join(ROOT, 'src', 'assets')

// ===== 1. 加载所有 JSON =====
console.log('════════════════════════════════════════════════════════════')
console.log('  资源加载完整性审计 - 剧情/任务/随机事件')
console.log('════════════════════════════════════════════════════════════\n')

const issues = []
const stats = {}

function issue(category, severity, message, detail) {
  issues.push({ category, severity, message, detail })
}

// 加载 JSON
const dialogVoice = JSON.parse(readFileSync(join(ASSETS, 'data', 'dialog_voice.json'), 'utf8'))
const narrative = JSON.parse(readFileSync(join(ASSETS, 'data', 'narrative-scenes.json'), 'utf8'))
const randomEvents = JSON.parse(readFileSync(join(ASSETS, 'data', 'random-events.json'), 'utf8'))
const tasks = JSON.parse(readFileSync(join(ASSETS, 'data', 'tasks.json'), 'utf8'))
const resourceManifest = JSON.parse(readFileSync(join(ASSETS, 'data', 'resource-manifest.json'), 'utf8'))
const characters = JSON.parse(readFileSync(join(ASSETS, 'data', 'characters.json'), 'utf8'))

console.log(`[1] JSON 加载`)
console.log(`    dialog_voice.json: v${dialogVoice.version}, voices=${dialogVoice.voices.length}, playbackSeqs=${Object.keys(dialogVoice.playbackSequences).length}, index=${Object.keys(dialogVoice.index).length}`)
console.log(`    narrative-scenes.json: v${narrative.version}, scenes=${narrative.scenes.length}, endingScenes=${narrative.endingScenes.length}`)
console.log(`    random-events.json: v${randomEvents.version}, events=${randomEvents.events.length}`)
console.log(`    tasks.json: v${tasks.version}, tasks=${tasks.tasks.length} (main=${tasks.tasks.filter(t=>t.type==='main').length} side=${tasks.tasks.filter(t=>t.type==='side').length} boss=${tasks.tasks.filter(t=>t.type==='boss').length})`)
console.log(`    resource-manifest.json: v${resourceManifest.version}`)

stats.jsonLoad = { ok: true, dialogVoice, narrative, randomEvents, tasks }

// ===== 2. 预构建三向索引（模拟 assetQueries.ts） =====
console.log(`\n[2] 预构建 voiceId 三向索引`)

const voiceTextById = {}
const voiceCharacterById = {}
const voiceOutputPathById = {}

for (const v of dialogVoice.voices) {
  voiceTextById[v.voiceId] = v.text
  voiceCharacterById[v.voiceId] = v.characterId
  voiceOutputPathById[v.voiceId] = v.outputPath
  if (v.legacyVoiceId) {
    voiceTextById[v.legacyVoiceId] = v.text
    voiceCharacterById[v.legacyVoiceId] = v.characterId
    voiceOutputPathById[v.legacyVoiceId] = v.outputPath
  }
  if (v.compatAlias) {
    voiceTextById[v.compatAlias] = v.text
    voiceCharacterById[v.compatAlias] = v.characterId
    voiceOutputPathById[v.compatAlias] = v.outputPath
  }
}

console.log(`    三向索引条目数: ${Object.keys(voiceTextById).length}（含 canonical + legacy + alias）`)

// ===== 3. 检查 dialog_voice.json 内部一致性 =====
console.log(`\n[3] dialog_voice.json 内部一致性检查`)

// 3a. playbackSequences 引用的 voiceId 是否都存在
let seqOk = 0, seqBroken = 0
const brokenSeqRefs = []
for (const [key, vids] of Object.entries(dialogVoice.playbackSequences)) {
  for (const vid of vids) {
    if (voiceTextById[vid] === undefined) {
      seqBroken++
      brokenSeqRefs.push({ key, vid })
    } else {
      seqOk++
    }
  }
}
console.log(`    playbackSequences 引用 voiceId: ${seqOk} OK, ${seqBroken} broken`)
if (seqBroken > 0) {
  issue('dialog_voice', 'high', `playbackSequences 中 ${seqBroken} 个 voiceId 引用不存在`,
    brokenSeqRefs.slice(0, 10))
}

// 3b. index 中的 voiceId 是否都在 voices[] 中
let idxOk = 0, idxBroken = 0
const brokenIdxRefs = []
for (const vid of Object.keys(dialogVoice.index)) {
  if (voiceOutputPathById[vid] === undefined) {
    idxBroken++
    brokenIdxRefs.push(vid)
  } else {
    idxOk++
  }
}
console.log(`    index 引用 voiceId: ${idxOk} OK, ${idxBroken} broken`)
if (idxBroken > 0) {
  issue('dialog_voice', 'high', `index 中 ${idxBroken} 个 voiceId 在 voices[] 中找不到`,
    brokenIdxRefs.slice(0, 10))
}

// ===== 4. 检查磁盘文件存在性 =====
console.log(`\n[4] 磁盘文件存在性检查`)

// 4a. 所有 voice outputPath 文件
let voiceFileOk = 0, voiceFileMissing = 0
const missingVoiceFiles = []
for (const v of dialogVoice.voices) {
  const fullPath = join(ASSETS, v.outputPath)
  if (existsSync(fullPath)) {
    voiceFileOk++
  } else {
    voiceFileMissing++
    missingVoiceFiles.push({ voiceId: v.voiceId, path: v.outputPath })
  }
}
console.log(`    语音文件: ${voiceFileOk} 存在, ${voiceFileMissing} 缺失（共 ${dialogVoice.voices.length}）`)
if (voiceFileMissing > 0) {
  issue('voice-files', 'high', `${voiceFileMissing} 个语音 mp3 文件缺失`,
    missingVoiceFiles.slice(0, 20))
}

// 4b. 图片文件
let imgOk = 0, imgMissing = 0
const missingImgs = []
for (const [group, entries] of Object.entries(resourceManifest.imageManifest)) {
  for (const [id, entry] of Object.entries(entries)) {
    if (entry.status === 'pending') continue // 已知 pending，不算 broken
    const fullPath = join(ASSETS, entry.path)
    if (existsSync(fullPath)) {
      imgOk++
    } else {
      imgMissing++
      missingImgs.push({ group, id, path: entry.path })
    }
  }
}
console.log(`    图片文件: ${imgOk} 存在, ${imgMissing} 缺失`)
if (imgMissing > 0) {
  issue('image-files', 'high', `${imgMissing} 个图片文件缺失`, missingImgs)
}

// 4c. BGM 文件
let bgmOk = 0, bgmMissing = 0
const missingBgms = []
for (const [id, entry] of Object.entries(resourceManifest.bgmManifest)) {
  const fullPath = join(ASSETS, entry.path)
  if (existsSync(fullPath)) {
    bgmOk++
  } else {
    bgmMissing++
    missingBgms.push({ id, path: entry.path })
  }
}
console.log(`    BGM 文件: ${bgmOk} 存在, ${bgmMissing} 缺失`)
if (bgmMissing > 0) {
  issue('bgm-files', 'high', `${bgmMissing} 个 BGM 文件缺失`, missingBgms)
}

// 4d. SFX 文件
let sfxOk = 0, sfxMissing = 0
const missingSfxs = []
for (const [id, entry] of Object.entries(resourceManifest.sfxManifest)) {
  const fullPath = join(ASSETS, entry.path)
  if (existsSync(fullPath)) {
    sfxOk++
  } else {
    sfxMissing++
    missingSfxs.push({ id, path: entry.path })
  }
}
console.log(`    SFX 文件: ${sfxOk} 存在, ${sfxMissing} 缺失`)
if (sfxMissing > 0) {
  issue('sfx-files', 'high', `${sfxMissing} 个 SFX 文件缺失`, missingSfxs)
}

// ===== 5. narrative-scenes.json 引用检查（节点图模式） =====
console.log(`\n[5] narrative-scenes.json 引用检查（节点图模式）`)

const portraitsMap = resourceManifest.imageManifest.portraits
const scenesMap = resourceManifest.imageManifest.scenes
const endingsMap = resourceManifest.imageManifest.endings
const bgmMap = resourceManifest.bgmManifest
// 角色定义事实源：characters.json。portraitsMap 仅是立绘资源清单，
// 不应作为 characterId 引用合法性判断依据（如 narrator 旁白角色无立绘但角色定义存在）。
const characterIds = new Set(characters.characters.map(c => c.id))

function checkVoiceRef(voiceId, context) {
  if (!voiceId) return null
  // 检查是否能解析到 voiceId（含三向）
  if (voiceTextById[voiceId] !== undefined) return 'ok'
  // 检查 index
  if (dialogVoice.index[voiceId]) return 'ok'
  return 'missing'
}

// 节点图模式下，scene 级只检查 characterId/bgImage/bgm 三个引用；
// voices/choices.voice 引用迁移到 nodes[] 中检查（见下方节点遍历）。
let nSceneCharOk = 0, nSceneCharMissing = 0
let nSceneBgOk = 0, nSceneBgMissing = 0
let nSceneBgmOk = 0, nSceneBgmMissing = 0
// 节点级 voices 引用统计（dialogue 节点的 voices + choice 节点的 choices[].voice）
let nNodeVoiceOk = 0, nNodeVoiceMissing = 0
const sceneIssues = []

for (const scene of narrative.scenes) {
  // characterId → characters.json 角色定义（portraits 缺失不算 broken，如 narrator 旁白无立绘）
  if (scene.characterId) {
    if (characterIds.has(scene.characterId)) nSceneCharOk++
    else { nSceneCharMissing++; sceneIssues.push({ scene: scene.id, type: 'characterId', value: scene.characterId }) }
  }
  // bgImage → scenes
  if (scene.bgImage) {
    const [group, id] = scene.bgImage.split('/')
    const map = group === 'scenes' ? scenesMap : group === 'endings' ? endingsMap : portraitsMap
    if (map && map[id]) nSceneBgOk++
    else { nSceneBgMissing++; sceneIssues.push({ scene: scene.id, type: 'bgImage', value: scene.bgImage }) }
  }
  // bgm → bgmManifest
  if (scene.bgm) {
    if (bgmMap[scene.bgm]) nSceneBgmOk++
    else { nSceneBgmMissing++; sceneIssues.push({ scene: scene.id, type: 'bgm', value: scene.bgm }) }
  }
  // 节点图模式：遍历 nodes[].voices（dialogue 节点）和 nodes[].choices[].voice（choice 节点）
  for (const node of (scene.nodes || [])) {
    if (node.type === 'dialogue') {
      for (const vid of (node.voices || [])) {
        const r = checkVoiceRef(vid, `${scene.id}.${node.id}.voices`)
        if (r === 'ok') nNodeVoiceOk++
        else { nNodeVoiceMissing++; sceneIssues.push({ scene: scene.id, nodeId: node.id, type: 'dialogue.voices', value: vid }) }
      }
    } else if (node.type === 'choice') {
      for (const choice of (node.choices || [])) {
        if (choice.voice) {
          const r = checkVoiceRef(choice.voice, `${scene.id}.${node.id}.${choice.id}.voice`)
          if (r === 'ok') nNodeVoiceOk++
          else { nNodeVoiceMissing++; sceneIssues.push({ scene: scene.id, nodeId: node.id, choiceId: choice.id, type: 'choice.voice', value: choice.voice }) }
        }
      }
    }
  }
}

console.log(`    场景 characterId 引用: ${nSceneCharOk} OK, ${nSceneCharMissing} 缺失`)
console.log(`    场景 bgImage 引用: ${nSceneBgOk} OK, ${nSceneBgMissing} 缺失`)
console.log(`    场景 bgm 引用: ${nSceneBgmOk} OK, ${nSceneBgmMissing} 缺失`)
console.log(`    节点级 voices 引用（dialogue.voices + choice.voice）: ${nNodeVoiceOk} OK, ${nNodeVoiceMissing} 缺失`)
if (sceneIssues.length > 0) {
  issue('narrative-scenes', 'high', `narrative-scenes.json 中 ${sceneIssues.length} 处引用问题`, sceneIssues.slice(0, 30))
}

// ===== 5b. 节点图结构审计（9 项） =====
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
    if (seenIds.has(n.id)) {
      dupFound = true
      nodeGraphIssues.push({ scene: scene.id, type: 'node-id-dup', value: n.id })
    }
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
      for (const c of (node.choices || [])) if (c.next) dfs(c.next)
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

  // (8) dialogue.voices 中的 voiceId 必须可解析（与 [5] 中的 nNodeVoiceOk 重复但独立统计，
  //     因为 [5] 把 dialogue.voices 和 choice.voice 合并统计，这里仅 dialogue.voices）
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

console.log(`    (1) nodes 数组非空: ${nNodesOk} OK, ${nNodesMissing} 缺失`)
console.log(`    (2) startNodeId 指向存在: ${nStartOk} OK, ${nStartMissing} 缺失`)
console.log(`    (3) nodes[].id 唯一: ${nIdUniqueOk} OK, ${nIdUniqueDup} 重复`)
console.log(`    (4) dialogue.next 指向存在: ${nDialogueNextOk} OK, ${nDialogueNextBroken} 断裂`)
console.log(`    (5) choice.choices[].next 指向存在: ${nChoiceNextOk} OK, ${nChoiceNextBroken} 断裂`)
console.log(`    (6) 无环检测: ${nAcyclicOk} OK, ${nAcyclicCycle} 有环`)
console.log(`    (7) 至少一个 end=true 节点: ${nEndExistsOk} OK, ${nEndExistsMissing} 缺失`)
console.log(`    (8) dialogue.voices 引用: ${nVoiceRefOk} OK, ${nVoiceRefMissing} 缺失`)
console.log(`    (9) scene 级旧字段清理: ${nLegacyFieldOk} OK, ${nLegacyFieldFound} 残留`)
if (nodeGraphIssues.length > 0) {
  issue('node-graph', 'high', `节点图结构 ${nodeGraphIssues.length} 处问题`, nodeGraphIssues.slice(0, 30))
}

// ===== 6. endingScenes 引用检查 =====
console.log(`\n[6] endingScenes 引用检查（gameOver.<id> 约定）`)

let nEndingOk = 0, nEndingMissing = 0
let nEndingImgOk = 0, nEndingImgMissing = 0
let nEndingVoiceOk = 0, nEndingVoiceMissing = 0
const endingIssues = []

for (const ending of narrative.endingScenes) {
  // 字幕：playbackSequences[gameOver.<id>]
  const seq = dialogVoice.playbackSequences[`gameOver.${ending.id}`]
  if (seq && seq.length > 0) nEndingOk++
  else { nEndingMissing++; endingIssues.push({ ending: ending.id, type: 'subtitle', value: `gameOver.${ending.id}` }) }
  // bgImage → endings
  if (ending.bgImage) {
    const id = ending.bgImage.includes('/') ? ending.bgImage.split('/').pop() : ending.bgImage
    if (endingsMap[id]) nEndingImgOk++
    else { nEndingImgMissing++; endingIssues.push({ ending: ending.id, type: 'bgImage', value: ending.bgImage }) }
  }
  // introVoice（endings/<id>）
  const introVoiceId = ending.introVoice ?? `endings/${ending.id}`
  const r = checkVoiceRef(Array.isArray(introVoiceId) ? introVoiceId[0] : introVoiceId, `ending.${ending.id}`)
  if (r === 'ok') nEndingVoiceOk++
  else { nEndingVoiceMissing++; endingIssues.push({ ending: ending.id, type: 'introVoice', value: introVoiceId }) }
}

console.log(`    结局字幕重建（gameOver.<id>）: ${nEndingOk} OK, ${nEndingMissing} 缺失`)
console.log(`    结局 bgImage 引用: ${nEndingImgOk} OK, ${nEndingImgMissing} 缺失`)
console.log(`    结局 introVoice 引用: ${nEndingVoiceOk} OK, ${nEndingVoiceMissing} 缺失`)
if (endingIssues.length > 0) {
  issue('endings', 'high', `endingScenes 中 ${endingIssues.length} 处引用问题`, endingIssues)
}

// ===== 7. random-events.json 引用检查 =====
console.log(`\n[7] random-events.json 引用检查`)

let nEventSubtitleOk = 0, nEventSubtitleMissing = 0
let nEventVoiceOk = 0, nEventVoiceMissing = 0
const eventIssues = []

for (const event of randomEvents.events) {
  // text 重建：playbackSequences[<code>.dialogs-1]
  const seq = dialogVoice.playbackSequences[`${event.code}.dialogs-1`]
  if (seq && seq.length > 0) nEventSubtitleOk++
  else if (event.text !== undefined) nEventSubtitleOk++
  else { nEventSubtitleMissing++; eventIssues.push({ event: event.id, type: 'subtitle', code: event.code, value: `${event.code}.dialogs-1` }) }
  // branches[].voice
  for (const branch of (event.branches || [])) {
    if (branch.voice) {
      const r = checkVoiceRef(branch.voice, `event.${event.id}.${branch.id}`)
      if (r === 'ok') nEventVoiceOk++
      else { nEventVoiceMissing++; eventIssues.push({ event: event.id, type: 'branch.voice', branchId: branch.id, value: branch.voice }) }
    }
  }
}

console.log(`    事件字幕重建: ${nEventSubtitleOk} OK, ${nEventSubtitleMissing} 缺失`)
console.log(`    事件分支 voice 引用: ${nEventVoiceOk} OK, ${nEventVoiceMissing} 缺失`)
if (eventIssues.length > 0) {
  issue('random-events', 'high', `random-events.json 中 ${eventIssues.length} 处引用问题`, eventIssues.slice(0, 30))
}

// ===== 8. tasks.json branches.voice 引用检查 =====
console.log(`\n[8] tasks.json branches.voice 引用检查`)

let nTaskVoiceOk = 0, nTaskVoiceMissing = 0
const taskIssues = []

for (const task of tasks.tasks) {
  if (!task.branches) continue
  for (const branch of task.branches) {
    if (branch.voice) {
      const r = checkVoiceRef(branch.voice, `task.${task.id}.${branch.id}`)
      if (r === 'ok') nTaskVoiceOk++
      else { nTaskVoiceMissing++; taskIssues.push({ task: task.id, type: 'branch.voice', branchId: branch.id, value: branch.voice }) }
    }
  }
}

console.log(`    任务分支 voice 引用: ${nTaskVoiceOk} OK, ${nTaskVoiceMissing} 缺失`)
if (taskIssues.length > 0) {
  issue('tasks', 'medium', `tasks.json branches 中 ${nTaskVoiceMissing} 个 voice 引用无法解析（孤儿引用，UI 仍可用）`, taskIssues.slice(0, 20))
}

// ===== 9. 运行时重建模拟（节点图模式） =====
console.log(`\n[9] 运行时重建模拟（模拟 storyData.ts getNarrativeScene 行为）`)

// 节点图模式下，getNarrativeScene 直接返回 JSON 中的 nodes + startNodeId，
// 不再依赖 playbackSequences[sceneId.dialogs-1] 重建字幕，也不再设置 introVoice/text/mode/choices。
// 本模拟遍历从 startNodeId 出发的所有可达节点，校验：
//   - dialogue 节点必须有字幕来源（voices 非空 或 text 非空）
//   - choice 节点的 choices[] 必须有 label
//   - 所有 next 指针指向存在的节点（与 [5b] (4)(5) 一致，这里只校验可达节点）
function simulateGetNarrativeScene(sceneId) {
  const scene = narrative.scenes.find(s => s.id === sceneId)
  if (!scene) return { ok: false, reason: 'scene not found' }
  if (!scene.nodes || scene.nodes.length === 0) return { ok: false, reason: 'no nodes' }
  if (!scene.startNodeId) return { ok: false, reason: 'no startNodeId' }
  const nodeIds = new Set(scene.nodes.map(n => n.id))
  if (!nodeIds.has(scene.startNodeId)) return { ok: false, reason: `startNodeId ${scene.startNodeId} not found` }
  // BFS 遍历可达节点
  const visited = new Set()
  const queue = [scene.startNodeId]
  while (queue.length > 0) {
    const id = queue.shift()
    if (visited.has(id)) continue
    visited.add(id)
    const node = scene.nodes.find(n => n.id === id)
    if (!node) return { ok: false, reason: `node ${id} not found` }
    if (node.type === 'dialogue') {
      // 字幕可重建：有 voices 或有 text（voices 反查 dialog_voice.json 由运行时 getVoiceText 完成）
      const hasSubtitle = (node.voices && node.voices.length > 0) || (node.text !== undefined && node.text !== '')
      if (!hasSubtitle) return { ok: false, reason: `dialogue node ${id} has no subtitle source` }
      if (!node.end && node.next) queue.push(node.next)
    } else if (node.type === 'choice') {
      if (!node.choices || node.choices.length === 0) return { ok: false, reason: `choice node ${id} has no choices` }
      for (const c of node.choices) {
        if (!c.label) return { ok: false, reason: `choice ${c.id} in node ${id} has no label` }
        if (c.next) queue.push(c.next)
      }
    } else {
      return { ok: false, reason: `unknown node type ${node.type} for node ${id}` }
    }
  }
  return { ok: true, visitedCount: visited.size }
}

let nRebuildOk = 0, nRebuildFail = 0
const rebuildFails = []
for (const scene of narrative.scenes) {
  const r = simulateGetNarrativeScene(scene.id)
  if (r.ok) nRebuildOk++
  else { nRebuildFail++; rebuildFails.push({ scene: scene.id, reason: r.reason }) }
}

console.log(`    getNarrativeScene 节点图遍历: ${nRebuildOk} OK, ${nRebuildFail} 失败`)
if (nRebuildFail > 0) {
  issue('rebuild', 'high', `getNarrativeScene ${nRebuildFail} 个场景节点图遍历失败`, rebuildFails)
}

// ===== 10. 总结 =====
console.log(`\n${'═'.repeat(60)}`)
console.log(`  审计总结`)
console.log(`${'═'.repeat(60)}`)

const highCount = issues.filter(i => i.severity === 'high').length
const medCount = issues.filter(i => i.severity === 'medium').length
const lowCount = issues.filter(i => i.severity === 'low').length

console.log(`  高严重度问题: ${highCount}`)
console.log(`  中严重度问题: ${medCount}`)
console.log(`  低严重度问题: ${lowCount}`)

if (issues.length === 0) {
  console.log(`\n  ✅ 所有资源加载链路均通过验证，剧情/任务/随机事件可全部加载`)
} else {
  console.log(`\n  ⚠️  发现 ${issues.length} 类问题：\n`)
  for (const i of issues) {
    console.log(`  [${i.severity.toUpperCase()}] ${i.category}: ${i.message}`)
    if (i.detail && i.detail.length > 0) {
      console.log(`    示例：${JSON.stringify(i.detail[0])}`)
      if (i.detail.length > 1) console.log(`    ...还有 ${i.detail.length - 1} 个`)
    }
  }
}

// 输出总结统计
console.log(`\n  资源链路完整性:`)
console.log(`    4 个 JSON 文件: ✅ 全部加载`)
console.log(`    dialog_voice 三向索引: ${Object.keys(voiceTextById).length} 条`)
console.log(`    语音 mp3 文件: ${voiceFileOk}/${dialogVoice.voices.length} ${voiceFileMissing === 0 ? '✅' : '❌'}`)
console.log(`    图片文件: ${imgOk}/${imgOk + imgMissing} ${imgMissing === 0 ? '✅' : '❌'}`)
console.log(`    BGM 文件: ${bgmOk}/${bgmOk + bgmMissing} ${bgmMissing === 0 ? '✅' : '❌'}`)
console.log(`    SFX 文件: ${sfxOk}/${sfxOk + sfxMissing} ${sfxMissing === 0 ? '✅' : '❌'}`)
console.log(`    playbackSequences 引用: ${seqOk} OK / ${seqBroken} broken ${seqBroken === 0 ? '✅' : '❌'}`)
console.log(`    节点级 voices 引用: ${nNodeVoiceOk} OK / ${nNodeVoiceMissing} missing ${nNodeVoiceMissing === 0 ? '✅' : '❌'}`)
console.log(`    结局字幕重建: ${nEndingOk}/${narrative.endingScenes.length} ${nEndingMissing === 0 ? '✅' : '❌'}`)
console.log(`    事件字幕重建: ${nEventSubtitleOk}/${randomEvents.events.length} ${nEventSubtitleMissing === 0 ? '✅' : '❌'}`)
console.log(`    节点图结构审计 [5b]: ${nNodesOk}/${narrative.scenes.length} scenes, ${nodeGraphIssues.length} issues ${nodeGraphIssues.length === 0 ? '✅' : '❌'}`)
console.log(`    节点图运行时模拟 [9]: ${nRebuildOk}/${narrative.scenes.length} ${nRebuildFail === 0 ? '✅' : '❌'}`)

process.exit(issues.filter(i => i.severity === 'high').length > 0 ? 1 : 0)
