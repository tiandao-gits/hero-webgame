import type { NarrativeChoice } from '../../types/game'
import type { GameStore } from '../../stores/gameStore'
import { getRandomEventCode } from './storyData'
import { getNarrativeScene } from './storyData'
import {
  type MutableStoryDraft,
  applyEffects,
  getChoiceEffects,
} from './storyEffectEngine'

export interface StoryEffectResult {
  patch: Partial<GameStore>
  declareWarTargetId?: string
}

export type { MutableStoryDraft }

/**
 * 只接受有限的赋值语句，不执行任意 JavaScript。复杂事件由下方动作注册表处理。
 * 保留用于数据文件中无 effects 时的 fallback（如 prologue_ready 等序章选项）。
 */
function applyWhitelistedStatements(draft: MutableStoryDraft, handler?: string): void {
  if (!handler) return
  handler.split(';').map(statement => statement.trim()).forEach(statement => {
    let match = statement.match(/^(?:resources\.)?(gold|wood|ore|gems|sulfur|mercury|food) \+= (-?\d+)$/)
    if (match) {
      changeResourceFromStatement(draft, match[1], Number(match[2]))
      return
    }
    match = statement.match(/^(?:resources\.)?(gold|wood|ore|gems|sulfur|mercury|food) -= (\d+)$/)
    if (match) {
      changeResourceFromStatement(draft, match[1], -Number(match[2]))
      return
    }
    match = statement.match(/^flag\.([A-Za-z0-9_]+) = true$/)
    if (match) {
      draft.storyFlags[match[1]] = true
      return
    }
    match = statement.match(/^hero\.maxHp \+= (\d+)$/)
    if (match) {
      const amount = Number(match[1])
      draft.heroes = draft.heroes.map(hero => hero.factionId === 'player'
        ? { ...hero, maxHp: hero.maxHp + amount, hp: hero.hp + amount }
        : hero)
      return
    }
    match = statement.match(/^castle\.population \+= (\d+)$/)
    if (match) {
      const amount = Number(match[1])
      draft.castles = draft.castles.map(castle => (castle.owner === 'player' || castle.factionId === 'player')
        ? { ...castle, population: Math.min(castle.maxPopulation, castle.population + amount) }
        : castle)
    }
  })
}

// 局部辅助：从 handler 字符串解析的资源变更（避免与 storyEffectEngine 循环导入）
function changeResourceFromStatement(draft: MutableStoryDraft, key: string, amount: number): void {
  const k = key as keyof typeof draft.resources
  draft.resources[k] = Math.max(0, draft.resources[k] + amount)
}

function applyRegisteredEvent(draft: MutableStoryDraft, choiceId: string, turn: number, state: GameStore): string | undefined {
  // 优先从 story-effects.json 数据驱动执行
  const effects = getChoiceEffects(choiceId)
  if (effects) return applyEffects(draft, effects, state, turn)

  // Fallback：原 switch-case（数据文件缺失时使用，不应被正常触发）
  return undefined
}

function applyNarrativeChoice(draft: MutableStoryDraft, choiceId: string, state: GameStore): boolean {
  // 优先从 story-effects.json 数据驱动执行
  const effects = getChoiceEffects(choiceId)
  if (effects) {
    applyEffects(draft, effects, state, state.turn)
    return true
  }
  return false
}

function applySideQuestChoice(draft: MutableStoryDraft, choiceId: string, state: GameStore): boolean {
  // 优先从 story-effects.json 数据驱动执行
  const effects = getChoiceEffects(choiceId)
  if (effects) {
    applyEffects(draft, effects, state, state.turn)
    return true
  }
  return false
}

const REGISTERED_PREFIXES = ['event_', 'glow_', 'mist_', 'rift_', 'tomb_', 'letter_', 'dream_', 'oath_', 'solstice_', 'flood_', 'missing_', 'reveal_']

export function resolveStoryChoice(state: GameStore, choice: NarrativeChoice | undefined): StoryEffectResult {
  const draft: MutableStoryDraft = {
    resources: { ...state.resources },
    heroes: state.heroes,
    castles: state.castles,
    factions: state.factions,
    storyFlags: { ...state.storyFlags },
    reputation: state.reputation,
    oathBroken: state.oathBroken,
    pendingStoryEvents: { ...state.pendingStoryEvents },
    mapEntities: state.mapEntities,
    hasEmperorSword: state.hasEmperorSword,
    gamePhase: state.gamePhase,
    currentBattleEntityId: state.currentBattleEntityId,
    tasks: state.tasks,
    narrativeScene: null
  }
  const choiceId = choice?.id || ''
  const sceneId = state.narrativeScene?.id || ''
  const eventCode = getRandomEventCode(state.narrativeScene)
  if (eventCode) draft.storyFlags[`event_seen_${eventCode}`] = true
  if (choice?.storyFlag) draft.storyFlags[choice.storyFlag] = true

  if (choiceId === 'dialogue_continue') {
    if (sceneId.startsWith('end_')) {
      draft.storyFlags.endingShown = sceneId
      if (sceneId === 'end_defeat') {
        // 失败结局本身就是终点，不再串接胜利线的终章尾声。
        draft.storyFlags.endingResolved = true
      } else {
        draft.narrativeScene = getNarrativeScene('story_epilogue')
      }
    } else if (sceneId === 'story_epilogue') {
      draft.storyFlags.endingResolved = true
    }
  }

  const sideQuestId = sceneId.startsWith('story_sidequest_') ? sceneId.replace('story_sidequest_', '') : null
  const sideQuestApplied = sideQuestId ? applySideQuestChoice(draft, choiceId, state) : false
  if (sideQuestId && sideQuestApplied) {
    draft.storyFlags[`sideQuestResolved_${sideQuestId}`] = true
    draft.storyFlags.lastSideQuestTurn = state.turn
  }

  const narrativeApplied = !sideQuestApplied && applyNarrativeChoice(draft, choiceId, state)
  const isRegistered = !sideQuestApplied && !narrativeApplied && REGISTERED_PREFIXES.some(prefix => choiceId.startsWith(prefix))
  const declareWarTargetId = isRegistered ? applyRegisteredEvent(draft, choiceId, state.turn, state) : undefined
  if (!sideQuestApplied && !narrativeApplied && !isRegistered) applyWhitelistedStatements(draft, choice?.handler)

  if (['story_pre_lich', 'story_pre_dragon'].includes(sceneId)) {
    const questId = sceneId === 'story_pre_lich' ? 'Q_lich_origin' : 'Q_dragon_origin'
    draft.storyFlags[`sideQuestResolved_${questId}`] = true
  }

  // 节点图全量迁移后（v3.0.0+）：所有主线 scene / random events / side quests /
  // endings 都通过 expandSceneToNodes 或显式 nodes 转为节点图，运行时由
  // diplomacyActions.resolveNarrativeChoice 负责按节点图推进。
  //
  // 旧的 _playerchoice/_response 两阶段补丁（把多轮对话压缩为"玩家一句+NPC 一句"）
  // 已删除：节点图模式下 choice 节点 → resp_<choiceId> dialogue 节点会播放完整
  // 回应语音序列（playbackSequences[sceneId.choiceId]），无需暂存回应数据。
  //
  // 保留：dialogue_continue 处理 ending → epilogue 切换（见上方 if 块）。

  return {
    patch: {
      narrativeScene: draft.narrativeScene,
      resources: draft.resources,
      heroes: draft.heroes,
      castles: draft.castles,
      factions: draft.factions,
      mapEntities: draft.mapEntities,
      hasEmperorSword: draft.hasEmperorSword,
      gamePhase: draft.gamePhase,
      currentBattleEntityId: draft.currentBattleEntityId,
      storyFlags: draft.storyFlags,
      reputation: draft.reputation,
      oathBroken: draft.oathBroken,
      pendingStoryEvents: draft.pendingStoryEvents,
      tasks: draft.tasks
    },
    declareWarTargetId
  }
}
