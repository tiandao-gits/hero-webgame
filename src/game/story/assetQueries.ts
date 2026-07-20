import resourceManifest from '../../assets/data/resource-manifest.json'
import dialogVoice from '../../assets/data/dialog_voice.json'

type AssetEntry = { path: string; status?: string }

// 预构建 voiceId → text/character 的三向映射（canonical / legacyVoiceId / compatAlias）。
// 让 narrative-scenes.json / random-events.json 中的 scene.text、choice.description 等
// 冗余字段可在运行时由 dialog_voice.json 唯一来源重建，避免数据冗余。
const voiceTextById: Record<string, string> = {}
const voiceCharacterById: Record<string, string> = {}
type VoiceRecord = {
  voiceId: string
  legacyVoiceId: string | null
  compatAlias: string | null
  characterId: string
  text: string
}
for (const voice of (dialogVoice.voices as VoiceRecord[])) {
  voiceTextById[voice.voiceId] = voice.text
  voiceCharacterById[voice.voiceId] = voice.characterId
  if (voice.legacyVoiceId) {
    voiceTextById[voice.legacyVoiceId] = voice.text
    voiceCharacterById[voice.legacyVoiceId] = voice.characterId
  }
  if (voice.compatAlias) {
    voiceTextById[voice.compatAlias] = voice.text
    voiceCharacterById[voice.compatAlias] = voice.characterId
  }
}

const bundledAssets = {
  ...import.meta.glob('../../assets/images/**/*.{png,jpg,jpeg,webp}', {
    eager: true, query: '?url', import: 'default'
  }),
  ...import.meta.glob('../../assets/{bgm,voice}/**/*.mp3', {
    eager: true, query: '?url', import: 'default'
  }),
  ...import.meta.glob('../../assets/sfx/*.{wav,mp3,ogg}', {
    eager: true, query: '?url', import: 'default'
  })
} as Record<string, string>

function resolveBundledAsset(path: string): string | null {
  return bundledAssets[`../../assets/${path.replace(/\\/g, '/')}`] || null
}

function manifestUrl(entry?: AssetEntry): string | null {
  return entry ? resolveBundledAsset(entry.path) : null
}

export function getSceneImageUrl(key?: string | null): string | null {
  if (!key) return null
  const [group, id] = key.split('/')
  const groups = resourceManifest.imageManifest as Record<string, Record<string, AssetEntry>>
  return manifestUrl(groups[group]?.[id])
}

export function getPortraitUrl(characterId?: string): string | null {
  if (!characterId) return null
  return manifestUrl((resourceManifest.imageManifest.portraits as Record<string, AssetEntry>)[characterId])
}

export function getEndingImageUrl(key?: string | null): string | null {
  if (!key) return null
  const id = key.includes('/') ? key.split('/').pop()! : key
  return manifestUrl((resourceManifest.imageManifest.endings as Record<string, AssetEntry>)[id])
}

export function getBgmUrl(key?: string | null): string | null {
  if (!key) return null
  return manifestUrl((resourceManifest.bgmManifest as Record<string, AssetEntry>)[key])
}

export function getVoiceUrl(voiceId?: string | null): string | null {
  if (!voiceId) return null
  const entry = (dialogVoice.index as Record<string, AssetEntry>)[voiceId]
  return manifestUrl(entry)
}

/**
 * 查询某个场景某段落的语音播放序列（多轮对话按序播放）。
 *
 * playbackSequences 的 key 格式为 `<sceneId>.<segmentId>`，其中：
 * - sceneId 对应 narrative-scenes.json 的 scene.id（story-script.md 中的 storyId 已做 alias 映射）
 * - segmentId 为 `dialogs-N`（开场旁白）或 branchId（分支选项 ID）
 *
 * 返回该段落的 canonical voice_id 有序列表，运行时可用 getVoiceUrl() 逐条解析播放。
 * 若不存在则返回 null。
 *
 * @example
 *   // 获取序章开场对白的语音序列
 *   const seq = getPlaybackSequence('story_prologue', 'dialogs-1')
 *   // 获取序章 "接受使命" 分支的语音序列
 *   const seq2 = getPlaybackSequence('story_prologue', 'prologue_ready')
 */
export function getPlaybackSequence(sceneId: string, segmentId: string): string[] | null {
  const seqs = (dialogVoice as unknown as { playbackSequences: Record<string, string[]> }).playbackSequences
  if (!seqs) return null
  const key = `${sceneId}.${segmentId}`
  return seqs[key] ?? null
}

/**
 * 按 voiceId 查询其朗读文本（用于运行时重建字幕 / 选项描述）。
 * 同时支持 canonical、legacyVoiceId、compatAlias 三种 ID 形式。
 * 找不到时返回 null。
 *
 * 数据来源：dialog_voice.json.voices[].text，是游戏内唯一的对白文本事实源。
 */
export function getVoiceText(voiceId?: string | null): string | null {
  if (!voiceId) return null
  return voiceTextById[voiceId] ?? null
}

/**
 * 按 voiceId 查询其说话人 characterId（对应 characters.json）。
 * 找不到时返回 null。
 */
export function getVoiceCharacter(voiceId?: string | null): string | null {
  if (!voiceId) return null
  return voiceCharacterById[voiceId] ?? null
}

/**
 * 重建场景/事件开场对白的字幕文本。
 *
 * 流程：playbackSequences[sceneId.dialogs-1] → voiceId 列表 →
 *   按 getVoiceText 取每段文本 → 用换行符拼接。
 *
 * 用于替代 narrative-scenes.json 的 scene.text 与
 * random-events.json 的 event.text，使对白文本不再冗余存储。
 *
 * 返回空字符串表示该场景没有开场对白（如 story_epilogue / 部分事件）。
 */
export function getSceneSubtitle(sceneId: string): string {
  const seq = getPlaybackSequence(sceneId, 'dialogs-1')
  if (!seq || seq.length === 0) return ''
  return seq
    .map(vid => getVoiceText(vid))
    .filter((t): t is string => Boolean(t))
    .join('\n')
}

/**
 * 重建分支选项的玩家台词文本。
 *
 * 优先用 playbackSequences[sceneId.choiceId] 的第一段（玩家开口），
 * 这样能精确取到"玩家说的那一句话"而非整段对话；
 * 若没有 playbackSequence，则回退到直接用 choice.voice 查 voiceText。
 *
 * 用于替代 narrative-scenes.json 中 choice.description 的冗余存储。
 */
export function getChoiceLine(sceneId: string, choiceId: string, fallbackVoiceId?: string | null): string {
  const seq = getPlaybackSequence(sceneId, choiceId)
  if (seq && seq.length > 0) {
    const first = getVoiceText(seq[0])
    if (first) return first
  }
  if (fallbackVoiceId) {
    const text = getVoiceText(fallbackVoiceId)
    if (text) return text
  }
  return ''
}

export function getSfxUrl(key?: string | null): string | null {
  if (!key) return null
  return manifestUrl((resourceManifest.sfxManifest as Record<string, AssetEntry>)[key])
}
