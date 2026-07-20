/**
 * 旧格式 narrative-scenes → 节点图格式转换模块（纯函数）。
 *
 * 输入：
 *   - src: 从 .dbg/git-ns.json 读取的旧格式对象
 *       scenes[]: { id, act, trigger, ..., text, mode, choices[]: { id, label, description, voice, reward, handler, storyFlag, storyDirection } }
 *       endingScenes[]: { id, triggerCondition, title, portrait, bgImage, bgm, text }
 *   - dialogVoice: 从 src/assets/data/dialog_voice.json 读取的对象
 *       playbackSequences: { "<sceneId>.dialogs-1": voiceId[], "<sceneId>.<choiceId>": voiceId[], "gameOver.<endingId>": voiceId[] }
 *       voices[]: { voiceId, characterId, source: { speaker, ... } }
 *
 * 输出：节点图格式对象，scenes[] 含 startNodeId + nodes[]，nodes[] 是 dialogue / choice 节点有向图。
 *
 * 转换规则（详见 docs/story-script.md §5.1.5.F）：
 *   1. 开场白：playbackSequences[sceneId + '.dialogs-1'] 的每段 voiceId 拆分为独立 dialogue 节点 intro_1 → intro_2 → ... → choose
 *      每段节点从 voice.source.speaker / voice.characterId 派生 speaker / characterId 字段，
 *      让 UI 显示正确说话人（覆盖 scene.speaker 回退）。
 *   2. 选择节点：从旧 scene.choices[] 构造 choice 节点，choices[].next 指向 resp_<choiceId>_1（有回应语音，按段拆分）或 end_<choiceId>（无回应语音）
 *   3. 回应节点：从 playbackSequences[sceneId + '.' + choiceId] 取 voiceId 数组，
 *      按段拆分为 resp_<choiceId>_1 → resp_<choiceId>_2 → ... → end。每段节点从 voice 派生 speaker / characterId。
 *      不同说话人的台词拆分到独立节点，避免同对话框混合多人语音。
 *   4. 无回应语音 fallback：仅 story_soul_abyss.soul_direct 一个 case，使用 RESP_TEXT_FALLBACK 中的过渡字幕
 *   5. 结局场景：仅保留 6 个核心字段，移除 text/mode/choices/introVoice
 *   6. scene 级旧字段清理：移除 text/mode/choices/introVoice，新增 startNodeId/nodes
 *
 * 节点 ID 命名规范：intro_<n> / choose / resp_<choiceId>_<n> / end_<choiceId>
 */

// 无回应语音的 choice → 过渡字幕 fallback（仅 soul_direct 一个 case）
const RESP_TEXT_FALLBACK = {
  'story_soul_abyss.soul_direct':
    '你不再言语，提剑直入魂渊深处。剑光所至，寒霜尽散，魂魄的回响在裂隙间震荡开来。',
}

// 旧 choices[].voice 的覆盖表（处理 noOp 选项等特殊情况）
// soul_direct 是 noOp 选项，无对应语音；复用 soul_enter 作为入场语音（与手工迁移结果一致）
const CHOICE_VOICE_OVERRIDE = {
  'story_soul_abyss.soul_direct': 'scenes/sc2_soul_enter',
}

/**
 * 把旧格式 narrative-scenes 转换为节点图格式。
 * 不读文件、不写文件，纯函数。
 *
 * @param {object} src 旧格式 narrative-scenes
 * @param {object} dialogVoice dialog_voice.json 对象，提供 playbackSequences 和 voices 元数据
 */
export function convertNarrativeScenesToNodeGraph(src, dialogVoice) {
  if (!src || typeof src !== 'object') return src
  const ps = (dialogVoice && dialogVoice.playbackSequences) || {}
  // 构建 voiceId → { characterId, speaker } 映射，用于为每个 dialogue 节点派生说话人。
  // voice.source.speaker 是 story-script.md 中精确的说话人字段（如"旁白"、"摄政官阿德里安"、"罗兰"），
  // 比 characterId → characters.json 的 name 映射更准确（保留"摄政官"等前缀）。
  const voiceMetaMap = {}
  if (dialogVoice && Array.isArray(dialogVoice.voices)) {
    for (const v of dialogVoice.voices) {
      if (v && v.voiceId) {
        voiceMetaMap[v.voiceId] = {
          characterId: v.characterId || null,
          speaker: (v.source && v.source.speaker) || null,
        }
      }
    }
  }
  const out = { ...src }
  if (Array.isArray(src.scenes)) {
    out.scenes = src.scenes.map(scene => convertScene(scene, ps, voiceMetaMap))
  }
  if (Array.isArray(src.endingScenes)) {
    out.endingScenes = src.endingScenes.map(stripEndingLegacyFields)
  }
  return out
}

/**
 * 从 voiceId 派生 speaker / characterId 元数据。
 * 用第一个 voice 的元数据作为节点说话人（一段 dialogue 节点通常只装一段 voice）。
 */
function deriveSpeaker(voices, voiceMetaMap) {
  if (!Array.isArray(voices) || voices.length === 0) return {}
  const meta = voiceMetaMap[voices[0]]
  if (!meta) return {}
  const result = {}
  if (meta.speaker) result.speaker = meta.speaker
  if (meta.characterId) result.characterId = meta.characterId
  return result
}

/**
 * 构造 dialogue 节点，自动从 voice 元数据派生 speaker / characterId。
 * @param {string} id 节点 ID
 * @param {string[]} voices voiceId 数组
 * @param {object} voiceMetaMap voiceId → { characterId, speaker } 映射
 * @param {object} options { next?: string, end?: boolean, text?: string }
 */
function buildDialogueNode(id, voices, voiceMetaMap, options = {}) {
  const node = { id, type: 'dialogue', voices }
  Object.assign(node, deriveSpeaker(voices, voiceMetaMap))
  if (options.text !== undefined) node.text = options.text
  if (options.next) node.next = options.next
  if (options.end) node.end = true
  return node
}

function convertScene(scene, ps, voiceMetaMap) {
  const sceneId = scene.id
  const legacyChoices = Array.isArray(scene.choices) ? scene.choices : []
  const hasChoices = legacyChoices.length > 0
  const introVoices = ps[`${sceneId}.dialogs-1`] || []

  // (1) intro 节点：按 playbackSequences[sceneId.dialogs-1] 段数拆分
  //     - 有 choices：最后一段 next='choose'
  //     - 无 choices：最后一段 end=true（纯对话场景，如 story_regent_truth）
  //     每段节点从 voice 派生 speaker / characterId，让 UI 显示正确说话人。
  const introNodes = introVoices.map((vid, i) => {
    const isLast = i === introVoices.length - 1
    if (isLast && !hasChoices) {
      return buildDialogueNode(`intro_${i + 1}`, [vid], voiceMetaMap, { end: true })
    }
    return buildDialogueNode(
      `intro_${i + 1}`,
      [vid],
      voiceMetaMap,
      { next: isLast ? 'choose' : `intro_${i + 2}` }
    )
  })

  // (1b) 无 dialogs-1 语音且无 choices 的纯对话场景（如 story_epilogue）：
  //      构造 1 个 dialogue 节点 end=true，voices=[]，text=scene.text 作为字幕兜底。
  //      scene.text 在 (3) 旧字段清理时会被移除，所以这里要把字幕保存到 node.text。
  //      此节点无 voices，无法派生 speaker，UI 会回退到 scene.speaker（如有）。
  if (introNodes.length === 0 && !hasChoices) {
    const fallbackText = (typeof scene.text === 'string' ? scene.text : '') || ''
    introNodes.push({
      id: 'intro_1',
      type: 'dialogue',
      voices: [],
      text: fallbackText,
      end: true,
    })
  }

  // (2) choose 节点：从旧 choices 构造，next 指向 resp_<id>_1（拆分后第一段）或 end_<id>（无回应语音）
  const newChoices = legacyChoices.map(c => {
    const { description, reward, ...rest } = c // 移除 description / reward（选择框只用 label）
    const overrideKey = `${sceneId}.${c.id}`
    const voice = CHOICE_VOICE_OVERRIDE[overrideKey] ?? c.voice
    return {
      ...rest,
      voice,
      next: hasRespVoice(sceneId, c.id, ps) ? `resp_${c.id}_1` : `end_${c.id}`,
    }
  })
  const chooseNode = hasChoices
    ? { id: 'choose', type: 'choice', choices: newChoices }
    : null

  // (3) resp / end 节点
  //     - 有回应语音：按 voice 段数拆分为 resp_<choiceId>_1 → resp_<choiceId>_2 → ... → end
  //       不同说话人的台词拆分到独立节点，避免同对话框混合多人语音（修复用户报告的"罗兰和摄政官合并在同一对话框"问题）。
  //     - 无回应语音：构造 end_<choiceId> 兜底节点（仅 soul_direct 一个 case）
  const respNodes = []
  for (const c of legacyChoices) {
    const respVoices = ps[`${sceneId}.${c.id}`] || []
    if (respVoices.length === 0) {
      respNodes.push({
        id: `end_${c.id}`,
        type: 'dialogue',
        voices: [],
        text: RESP_TEXT_FALLBACK[`${sceneId}.${c.id}`] || '',
        end: true,
      })
      continue
    }
    respVoices.forEach((vid, i) => {
      const isLast = i === respVoices.length - 1
      const id = `resp_${c.id}_${i + 1}`
      if (isLast) {
        respNodes.push(buildDialogueNode(id, [vid], voiceMetaMap, { end: true }))
      } else {
        respNodes.push(buildDialogueNode(id, [vid], voiceMetaMap, { next: `resp_${c.id}_${i + 2}` }))
      }
    })
  }

  const nodes = []
  if (introNodes.length > 0) nodes.push(...introNodes)
  if (chooseNode) nodes.push(chooseNode)
  nodes.push(...respNodes)

  const startNodeId = introNodes.length > 0
    ? 'intro_1'
    : (chooseNode ? 'choose' : (respNodes[0]?.id || null))

  // 移除旧字段，保留元数据字段（id/act/trigger/triggerCondition/speaker/characterId/title/portrait/bgImage/bgm/mandatory/continueLabel 等）
  const { text, mode, choices: _dropChoices, introVoice, ...rest } = scene
  return { ...rest, startNodeId, nodes }
}

function hasRespVoice(sceneId, choiceId, ps) {
  const v = ps[`${sceneId}.${choiceId}`]
  return Array.isArray(v) && v.length > 0
}

function stripEndingLegacyFields(ending) {
  // 仅保留 6 个核心字段：id/triggerCondition/title/portrait/bgImage/bgm
  const { text, mode, choices, introVoice, ...rest } = ending
  return rest
}
