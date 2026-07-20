import { useMemo } from 'react'
import type {
  NarrativeChoiceEdge,
  NarrativeDialogueNode,
  NarrativeNode,
  NarrativeScene
} from '../../types/game'
import { getVoiceText } from '../../game/story/assetQueries'

/**
 * 节点图派生 hook：从 scene.nodes + scene.currentNodeId 计算当前节点和派生数据。
 *
 * 节点图模式下：
 * - dialogue 节点：返回 voices（语音序列）+ subtitle（字幕）
 * - choice 节点：返回 voices=[]（不播语音）+ subtitle=prompt + edges（选项）
 *
 * 节点图全量迁移后（v3.0.0+）：所有 scene（主线/random events/side quests/endings）
 * 都通过显式 nodes 或 expandSceneToNodes 转为节点图。若 scene.nodes 不存在（理论
 * 上不应触发），返回兜底空上下文，NarrativeDialog 显示空场景并 5 秒后自动关闭。
 */
export interface NarrativeNodeContext {
  /** 当前节点（null 表示兜底空上下文） */
  node: NarrativeNode | null
  /** 当前节点应播放的语音序列 */
  voices: string[]
  /** 当前节点应显示的字幕文本 */
  subtitle: string
  /** 是否为 choice 弹出框模式 */
  isChoicePopup: boolean
  /** choice 节点的 edges（dialogue 节点为 null） */
  edges: NarrativeChoiceEdge[] | null
  /** 说话人显示名（dialogue 节点可覆盖 scene.speaker） */
  speaker: string | null
  /** 立绘 characterId（dialogue 节点可覆盖 scene.characterId） */
  characterId: string | null
}

/** 重建 dialogue 节点的字幕：优先 text，否则用 voices 反查 getVoiceText 拼接 */
function reconstructSubtitle(node: NarrativeDialogueNode): string {
  if (node.text !== undefined && node.text !== '') return node.text
  if (!node.voices || node.voices.length === 0) return ''
  return node.voices
    .map(vid => getVoiceText(vid))
    .filter((t): t is string => Boolean(t))
    .join('\n')
}

/** 兜底空上下文：scene.nodes 缺失或 currentNodeId 无效时返回，NarrativeDialog 5 秒自动关闭 */
const FALLBACK_CONTEXT: NarrativeNodeContext = {
  node: null,
  voices: [],
  subtitle: '',
  isChoicePopup: false,
  edges: null,
  speaker: null,
  characterId: null
}

export function useNarrativeNode(scene: NarrativeScene | null): NarrativeNodeContext {
  return useMemo(() => {
    if (!scene) return FALLBACK_CONTEXT

    // 节点图模式：所有 scene 都应有 nodes 字段
    if (scene.nodes && scene.nodes.length > 0) {
      const currentNodeId = scene.currentNodeId ?? scene.startNodeId ?? scene.nodes[0].id
      const node = scene.nodes.find(n => n.id === currentNodeId) ?? null

      if (node?.type === 'dialogue') {
        return {
          node,
          voices: node.voices ?? [],
          subtitle: reconstructSubtitle(node),
          isChoicePopup: false,
          edges: null,
          speaker: node.speaker ?? null,
          characterId: node.characterId ?? null
        }
      }

      if (node?.type === 'choice') {
        return {
          node,
          voices: [],  // choice 节点不播语音
          subtitle: node.prompt ?? '',
          isChoicePopup: true,
          edges: node.choices,
          speaker: null,
          characterId: null
        }
      }
    }

    // 兜底：scene.nodes 缺失或 currentNodeId 无效（理论上不应触发）
    return FALLBACK_CONTEXT
  }, [scene?.id, scene?.currentNodeId, scene?.nodes])
}
