import narrativeSource from '../../assets/data/narrative-scenes.json'
import randomEventSource from '../../assets/data/random-events.json'
import taskSource from '../../assets/data/tasks.json'
import type { GameState, NarrativeChoice, NarrativeScene, Task } from '../../types/game'
import { getChoiceLine, getPlaybackSequence, getVoiceText } from './assetQueries'
import { expandSceneToNodes } from './nodeGraph'

type TaskRecord = Omit<Task, 'completed' | 'available'>
type SideQuestRecord = TaskRecord & { branches?: NarrativeChoice[] }
type EndingRecord = Omit<NarrativeScene, 'speaker' | 'choices'> & { triggerCondition: string; text?: string }

// tasks.json v3 已合并原 side-quests.json，单一 tasks 数组即所有主线/支线任务。
const taskRecords = taskSource.tasks as unknown as TaskRecord[]
const sideQuestRecords = taskRecords as SideQuestRecord[]
const scenes = narrativeSource.scenes as unknown as Array<
  Omit<NarrativeScene, 'text' | 'choices'> & {
    text?: string
    choices: Array<Omit<NarrativeChoice, 'description'> & { description?: string }>
  }
>
const endingScenes = narrativeSource.endingScenes as unknown as EndingRecord[]
const endingPriority = narrativeSource.endingPriority as string[]
const randomEvents = randomEventSource.events as unknown as Array<{
  id: string
  code: string
  title: string
  speaker: string
  portrait: string
  text?: string
  characterId?: string
  branches: NarrativeScene['choices']
}>

export function createStoryTasks(): Task[] {
  return taskRecords.map(record => {
    const prerequisites = record.prerequisites || []
    return {
      ...record,
      completed: false,
      available: prerequisites.length === 0
    }
  })
}

/**
 * 按 ID 查找 tasks.json 中的任务记录（不含运行时字段 completed/available）。
 * 供 storyEffectEngine 的 addTask effect 在任务尚未加入 draft.tasks 时做安全兜底。
 */
export function findTaskRecord(taskId: string): TaskRecord | undefined {
  return taskRecords.find(record => record.id === taskId)
}

/**
 * 把 narrative-scenes.json 中的场景记录还原为运行时 NarrativeScene。
 *
 * 节点图全量迁移后（v3.0.0+）：所有 19 个主线 scene 在 JSON 中已显式声明
 * `nodes` + `startNodeId` 字段，本函数仅做轻量补全：
 * - 不再设置 `introVoice`/`text`/`mode`/`choices` 旧字段（已废弃）
 * - 不再调用 `expandSceneToNodes`（仅 random events/side quests/endings 使用）
 * - 仅补 `currentNodeId = startNodeId`，让运行时从起始节点开始推进
 *
 * `choices[].description` 的重建逻辑保留：JSON 中 choices 已迁移到 choice 节点的
 * `choices` edges，但 `getChoiceLine` 仍可用于在运行时按需重建 edge.description
 * （如 random events 的 UI 短提示）。主线 scene 的 edge.description 已在 JSON 中
 * 显式提供或留空，由 `useNarrativeNode` 在运行时按需重建。
 */
export function getNarrativeScene(sceneId: string): NarrativeScene | null {
  const scene = scenes.find(candidate => candidate.id === sceneId)
  if (!scene) return null
  // 节点图全量迁移：直接返回显式 nodes + startNodeId，补 currentNodeId
  // 旧字段（introVoice/text/mode/choices）不再设置，运行时仅消费 nodes
  const startNodeId = scene.startNodeId ?? (scene.nodes && scene.nodes.length > 0 ? scene.nodes[0].id : 'intro_1')
  return {
    ...scene,
    startNodeId,
    currentNodeId: startNodeId
  } as NarrativeScene
}

export function getSideQuestScene(taskId: string): NarrativeScene | null {
  const quest = sideQuestRecords.find(candidate => candidate.id === taskId)
  if (!quest?.branches?.length) return null
  // tasks.json 的 branch.description 是设计文档式注释（如"走访两部落、置 flag.tribe_feud_mediate"），
  // 不适合直接展示给玩家。优先用 getChoiceLine 重建（若该分支有对应 playbackSequence 或 voice），
  // 否则回退到 branch.label（短 UI 文本，如"调停斡旋"），与 getNarrativeScene 行为一致。
  const sceneId = `story_sidequest_${quest.id}`
  const choices: NarrativeChoice[] = quest.branches.map(branch => {
    const reconstructed = getChoiceLine(sceneId, branch.id, branch.voice ?? null)
    return { ...branch, description: reconstructed || branch.label }
  })
  const reconstructed: NarrativeScene = {
    id: sceneId,
    title: quest.title,
    speaker: '王国书记官',
    portrait: '📜',
    text: quest.description,
    mandatory: true,
    mode: 'choice',
    choices
  }
  // side quest 无 playbackSequences：playbackSceneId=null，跳过 resp 节点（选完即关闭）
  return expandSceneToNodes(reconstructed, null)
}

function hasAlliance(state: GameState): boolean {
  return state.factions.some(faction => !faction.isPlayer && faction.diplomacyStatus.player === 'alliance')
}

export function chooseEndingId(state: GameState, outcome: 'win' | 'lose'): string {
  if (outcome === 'lose') return 'end_defeat'
  const flags = state.storyFlags
  const allies = state.factions.filter(faction => !faction.isPlayer && faction.diplomacyStatus.player === 'alliance').length
  const tributaryCount = state.mapEntities.filter(entity => entity.type === 'neutral_tribe' && (
    entity.data.ownerFactionId === 'player'
    || ((entity.data.favor || 0) >= 60 && (entity.data.tributeLevel || 0) >= 1)
  )).length
  const candidates: Record<string, boolean> = {
    end_refusal: Boolean(flags.refusedSword),
    end_regent: Boolean(flags.regentRevealed && flags.swordReforged && allies >= 2
      && (flags.unify_solo || flags.unify_allied)),
    end_uprising_republic: Boolean(flags.uprising_allied && allies > 0),
    end_uprising_monarch: Boolean(flags.uprising_solo),
    end_republic: Boolean((flags.unify_allied || flags.federation_signed) && hasAlliance(state)),
    end_monarch: Boolean(flags.unify_solo || flags.unify_completed),
    end_lonely: Boolean(tributaryCount === 0 && allies === 0),
    end_defeat: false
  }
  return endingPriority.find(id => candidates[id]) || (hasAlliance(state) ? 'end_republic' : 'end_monarch')
}

/**
 * 获取结局场景。结局开场对白文本由 dialog_voice.json 的
 * playbackSequences[gameOver.<endingId>] 重建；若失败（数据缺失）回退到
 * endingScenes[].text（数据中已不再写入，保留回退仅为容错）。
 *
 * 注意：结局的 playbackSequence key 形如 `gameOver.end_monarch`（无 .dialogs-1
 * 后缀，与场景的 `<sceneId>.dialogs-1` 不同），因此这里直接用 getPlaybackSequence
 * 而非 getSceneSubtitle，后者只处理 `.dialogs-1` 约定。
 *
 * 节点图展开：playbackSceneId='gameOver'，由 expandSceneToNodes 特殊处理 key 格式。
 * 结局场景仍走自动展开路径（动态构造，非 19 个主线 scene 之一）。
 */
export function getEndingScene(state: GameState, outcome: 'win' | 'lose'): NarrativeScene {
  const endingId = chooseEndingId(state, outcome)
  const ending = endingScenes.find(candidate => candidate.id === endingId)
  // 优先用 dialog_voice 重建文本；找不到时回退到 ending.text 或空串
  const endingSeq = getPlaybackSequence('gameOver', endingId)
  const subtitle = endingSeq && endingSeq.length > 0
    ? endingSeq.map(vid => getVoiceText(vid)).filter((t): t is string => Boolean(t)).join('\n')
    : (ending?.text ?? '') // 兼容旧数据
    || ''
  const reconstructed: NarrativeScene = {
    id: endingId,
    title: ending?.title || (outcome === 'win' ? '帝王归来' : '王国陷落'),
    speaker: '王国史官',
    portrait: ending?.portrait || (outcome === 'win' ? '🏆' : '🔥'),
    text: subtitle,
    characterId: ending?.characterId,
    bgImage: ending?.bgImage,
    bgm: ending?.bgm,
    mandatory: true,
    mode: 'dialogue',
    continueLabel: '继续观看尾声',
    choices: []
  }
  // 节点图展开：playbackSceneId='gameOver'，expandSceneToNodes 会用
  // getPlaybackSequence('gameOver', endingId) 而非 .dialogs-1
  return expandSceneToNodes(reconstructed, 'gameOver')
}

function eventPoolForState(turn: number, state: GameState): string[] {
  const dueChain = state.storyFlags.missing_investigated
    && turn >= (state.pendingStoryEvents.E20b || Number.POSITIVE_INFINITY)
  if (dueChain) return ['E20b']

  const pool = turn <= 25
    ? ['E1', 'E2', 'E4', 'E5', 'E10', 'E15', 'E17', 'E18', 'E19']
    : state.storyFlags.swordReforged
      ? ['E7', 'E8', 'E12', 'E20b']
      : ['E3', 'E6', 'E8', 'E9', 'E13', 'E14', 'E20']

  const heroLevel = Math.max(0, ...state.heroes.filter(hero => hero.factionId === 'player').map(hero => hero.level))
  if (heroLevel >= 5) pool.push('E11', 'E16')
  return pool
}

/**
 * 抽取一个随机事件并构造 NarrativeScene。
 *
 * - event.text 由 dialog_voice.json 的 playbackSequences[eventCode.dialogs-1] 重建；
 *   若数据缺失则回退到 event.text（保留字段时）或空串。
 * - 节点图展开：playbackSceneId=event.code，由 expandSceneToNodes 把
 *   playbackSequences[eventCode.dialogs-1] 重建到 intro dialogue 节点的 voices，
 *   使开场对白语音能被 NarrativeDialog 播放。
 * - branches[].description 与 branches[].voice 保留原样：
 *   description 是 UI 短提示（非对白冗余），voice 是 voiceId 引用（非文本复制）。
 */
export function pickRandomEvent(turn: number, state: GameState): NarrativeScene | null {
  const pool = eventPoolForState(turn, state)
  const unseen = pool.filter(id => !state.storyFlags[`event_seen_${id}`])
  const candidates = unseen.length > 0 ? unseen : pool.filter(id => id !== 'E20b')
  if (candidates.length === 0) return null
  const eventId = candidates[Math.floor(Math.random() * candidates.length)]
  const event = randomEvents.find(candidate => candidate.id === eventId)
  if (!event) return null
  // 开场对白 playbackSequence：用于字幕重建（节点图引擎会读取并注入到 intro 节点 voices）
  const introSeq = getPlaybackSequence(event.code, 'dialogs-1')
  const subtitle = introSeq && introSeq.length > 0
    ? introSeq.map(vid => getVoiceText(vid)).filter((t): t is string => Boolean(t)).join('\n')
    : (event.text ?? '') // 兼容旧数据
    || ''
  const reconstructed: NarrativeScene = {
    id: `random_event_${turn}_${event.id}`,
    title: event.title,
    speaker: event.speaker,
    portrait: event.portrait,
    text: subtitle,
    characterId: event.characterId,
    choices: (event.branches ?? []).map(branch => ({ ...branch })),
    mandatory: true,
    mode: 'choice',
    act: 'random'
  }
  // 节点图展开：playbackSceneId=event.code（对应 eventCode.dialogs-1 和 eventCode.<branchId>）
  // expandSceneToNodes 会从 playbackSequences 重建 intro 节点 voices 和 resp 节点 voices，
  // 不再依赖 introVoice 字段
  return expandSceneToNodes(reconstructed, event.code)
}

export function getRandomEventCode(scene: NarrativeScene | null): string | null {
  if (!scene?.id.startsWith('random_event_')) return null
  const parts = scene.id.split('_')
  return parts[parts.length - 1] || null
}

// 保留 getVoiceText 的可访问入口，供外部模块复用（如需要按 voiceId 反查文本）。
export { getVoiceText }
