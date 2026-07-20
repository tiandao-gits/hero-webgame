/**
 * 节点图引擎：把旧格式 scene（speaker + choices[] + introVoice）自动展开为节点图。
 *
 * 节点图模型：
 * - dialogue 节点：播一段 voices 序列 + 字幕，播完后按 next 跳转或 end=true 结束场景
 * - choice 节点：弹出选项框，用户选某条 edge 后跳到 edge.next 节点
 *
 * 旧 scene 自动转换规则：
 *   intro(dialogue) → choose(choice) → resp_<choiceId>(dialogue, end=true)
 *
 * 特殊场景：
 * - side quest（playbackSceneId=null）：无 dialogs-1 序列，intro 仅显示 text；无 resp 节点（选完即关闭）
 * - ending（playbackSceneId='gameOver'）：用 getPlaybackSequence('gameOver', endingId) 而非 .dialogs-1
 * - 无 choices 的 scene：仅 intro 节点，end=true
 */
import type {
  NarrativeChoice,
  NarrativeChoiceEdge,
  NarrativeDialogueNode,
  NarrativeNode,
  NarrativeScene
} from '../../types/game'
import { getChoiceLine, getPlaybackSequence, getSceneSubtitle, getVoiceText } from './assetQueries'

/** 把 introVoice 标量化为字符串数组 */
function toArray(introVoice: NarrativeScene['introVoice']): string[] | null {
  if (introVoice == null) return null
  return Array.isArray(introVoice) ? introVoice : [introVoice]
}

/**
 * 把旧格式 scene 自动展开为节点图。
 *
 * @param scene 旧格式 scene（无 nodes 字段）；调用方负责先重建 text/choices/introVoice
 * @param playbackSceneId playbackSequences 的 sceneId；null 表示无对应序列（side quest）；'gameOver' 表示 ending
 * @returns 补全 nodes + startNodeId + currentNodeId 的 scene（不可变更新）
 */
export function expandSceneToNodes(
  scene: NarrativeScene,
  playbackSceneId: string | null
): NarrativeScene {
  // 已有 nodes 字段（显式节点图）：仅补全 startNodeId/currentNodeId
  if (scene.nodes && scene.nodes.length > 0) {
    const startNodeId = scene.startNodeId ?? scene.nodes[0].id
    return {
      ...scene,
      startNodeId,
      currentNodeId: startNodeId
    }
  }

  const nodes: NarrativeNode[] = []

  // ===== 1. intro dialogue 节点 =====
  let introVoices: string[] = []
  let introText = scene.text ?? ''
  if (playbackSceneId === 'gameOver') {
    // ending scene：playbackSequences key 形如 gameOver.<endingId>，无 .dialogs-1 后缀
    const seq = getPlaybackSequence('gameOver', scene.id)
    if (seq && seq.length > 0) {
      introVoices = seq
      if (!introText) {
        introText = seq
          .map(vid => getVoiceText(vid))
          .filter((t): t is string => Boolean(t))
          .join('\n')
      }
    }
  } else if (playbackSceneId !== null) {
    // 常规 scene/random event：playbackSequences[<sceneId>.dialogs-1]
    const fromIntro = toArray(scene.introVoice)
    if (fromIntro && fromIntro.length > 0) {
      introVoices = fromIntro
    } else {
      const seq = getPlaybackSequence(playbackSceneId, 'dialogs-1')
      if (seq && seq.length > 0) introVoices = seq
    }
    if (!introText) introText = getSceneSubtitle(playbackSceneId)
  }
  // playbackSceneId === null（side quest）：introVoices=[], introText=scene.text（quest.description）

  const hasChoices = (scene.choices?.length ?? 0) > 0
  const introNode: NarrativeDialogueNode = {
    id: 'intro',
    type: 'dialogue',
    voices: introVoices,
    text: introText
  }
  if (hasChoices) {
    introNode.next = 'choose'
  } else {
    introNode.end = true
  }
  nodes.push(introNode)

  // ===== 2. choose + resp 节点（仅有 choices 时） =====
  if (hasChoices) {
    const edges: NarrativeChoiceEdge[] = []
    for (const choice of (scene.choices ?? [])) {
      const respVoices: string[] = []
      if (playbackSceneId === 'gameOver') {
        // ending 通常无分支，但保留兼容
        const seq = getPlaybackSequence('gameOver', choice.id)
        if (seq && seq.length > 0) respVoices.push(...seq)
      } else if (playbackSceneId !== null) {
        const seq = getPlaybackSequence(playbackSceneId, choice.id)
        if (seq && seq.length > 0) {
          respVoices.push(...seq)
        } else if (choice.voice) {
          // 回退到 choice.voice 单段（与旧 choose() 行为一致）
          respVoices.push(choice.voice)
        }
      }

      const respNodeId = `resp_${choice.id}`
      if (respVoices.length > 0) {
        // 生成 resp dialogue 节点
        nodes.push({
          id: respNodeId,
          type: 'dialogue',
          voices: respVoices,
          end: true
        })
        edges.push({
          id: choice.id,
          label: choice.label,
          description: choice.description,
          voice: choice.voice,
          next: respNodeId,
          handler: choice.handler,
          storyFlag: choice.storyFlag,
          storyDirection: choice.storyDirection
        })
      } else {
        // 无回应语音（side quest）：选完直接结束场景
        // 用一个虚拟 end 节点 'end' 作为跳转目标；不生成实际 dialogue 节点
        // 但节点图引擎要求 next 必须存在，故此处生成一个空 dialogue 节点
        const endNodeId = `end_${choice.id}`
        nodes.push({
          id: endNodeId,
          type: 'dialogue',
          voices: [],
          text: '',
          end: true
        })
        edges.push({
          id: choice.id,
          label: choice.label,
          description: choice.description,
          voice: choice.voice,
          next: endNodeId,
          handler: choice.handler,
          storyFlag: choice.storyFlag,
          storyDirection: choice.storyDirection
        })
      }
    }

    nodes.push({
      id: 'choose',
      type: 'choice',
      choices: edges
    })
  }

  return {
    ...scene,
    nodes,
    startNodeId: 'intro',
    currentNodeId: 'intro'
  }
}

/**
 * 在节点图模式下，把 choice edge 转回 NarrativeChoice 传给 resolveStoryChoice。
 * 显式 response: undefined 跳过旧 _playerchoice/_response 两阶段补丁。
 */
export function edgeToChoice(edge: NarrativeChoiceEdge): NarrativeChoice {
  return {
    id: edge.id,
    label: edge.label,
    description: edge.description ?? '',
    voice: edge.voice,
    handler: edge.handler,
    storyFlag: edge.storyFlag,
    storyDirection: edge.storyDirection,
    response: undefined
  }
}

/**
 * 重建 choice edge 的 description（若数据中未显式提供）。
 * 与 getNarrativeScene 中的逻辑一致：优先用 playbackSequences[sceneId.choiceId][0]，
 * 否则回退到 choice.voice。
 */
export function reconstructEdgeDescription(
  playbackSceneId: string | null,
  edge: NarrativeChoiceEdge
): string {
  if (edge.description) return edge.description
  if (playbackSceneId && playbackSceneId !== 'gameOver') {
    const line = getChoiceLine(playbackSceneId, edge.id, edge.voice ?? null)
    if (line) return line
  }
  return edge.label
}
