import type { GameState, NarrativeScene, Task } from '../../types/game'
import { getEndingScene, getNarrativeScene, getSideQuestScene } from './storyData'

export interface StoryBeat {
  scene: NarrativeScene
  marker: string
  outcome?: 'win' | 'lose'
}

function completed(tasks: Task[], id: string): boolean {
  return tasks.some(task => task.id === id && task.completed)
}

function sceneBeat(state: GameState, sceneId: string): StoryBeat | null {
  const marker = `scene_${sceneId}`
  if (state.storyFlags[marker]) return null
  const scene = getNarrativeScene(sceneId)
  return scene ? { scene, marker } : null
}

function nextSideQuestBeat(state: GameState, tasks: Task[]): StoryBeat | null {
  if (state.storyFlags.lastSideQuestTurn === state.turn) return null
  for (const task of tasks) {
    if (!task.available || task.completed || task.id === 'Q_tribute') continue
    const marker = `scene_sidequest_${task.id}`
    if (state.storyFlags[marker]) continue
    if (task.id === 'Q_lich_origin') {
      const scene = getNarrativeScene('story_pre_lich')
      if (scene) return { scene, marker }
    }
    if (task.id === 'Q_dragon_origin') {
      const scene = getNarrativeScene('story_pre_dragon')
      if (scene) return { scene, marker }
    }
    const scene = getSideQuestScene(task.id)
    if (scene) return { scene, marker }
  }
  return null
}

export function getNextStoryBeat(state: GameState, tasks: Task[]): StoryBeat | null {
  const flags = state.storyFlags
  if ((flags.ending_requested || state.gameOver) && !flags.endingQueued && !flags.endingResolved) {
    const outcome = state.gameOver === 'lose' ? 'lose' : 'win'
    return { scene: getEndingScene({ ...state, tasks }, outcome), marker: 'endingQueued', outcome }
  }

  const actOneReady = completed(tasks, 'task_1') && completed(tasks, 'task_2')
  if (actOneReady) {
    const beat = sceneBeat({ ...state, tasks }, 'story_act1')
    if (beat) return beat
  }
  if (completed(tasks, 'Q_tribute') && completed(tasks, 'task_3')) {
    const beat = sceneBeat({ ...state, tasks }, 'story_transition_1')
    if (beat) return beat
  }

  const shardCount = ['iceShard', 'fireShard', 'abyssShard'].filter(id => flags[id]).length
  if (shardCount >= 1) {
    const beat = sceneBeat({ ...state, tasks }, 'story_transition_2')
    if (beat) return beat
  }

  if (flags.abyssShard || flags.knowsForeignEarly) {
    const beat = sceneBeat({ ...state, tasks }, 'story_pre_demon')
    if (beat) return beat
  }
  if (shardCount === 3) {
    const beat = sceneBeat({ ...state, tasks }, 'story_soul_abyss')
    if (beat) return beat
  }
  if (flags.emperorSoulDefeated) {
    const beat = sceneBeat({ ...state, tasks }, 'story_soul_decision')
    if (beat) return beat
  }
  if (flags.regentRevealed && state.currentLayer === 'main') {
    const beat = sceneBeat({ ...state, tasks }, 'story_regent_truth')
    if (beat) return beat
  }
  if (flags.soulDecisionMade) {
    const transition = sceneBeat({ ...state, tasks }, 'story_transition_3')
    if (transition) return transition
    const reforge = sceneBeat({ ...state, tasks }, 'story_sword_reforge')
    if (reforge) return reforge
  }

  const sideQuestBeat = nextSideQuestBeat({ ...state, tasks }, tasks)
  if (sideQuestBeat) return sideQuestBeat

  if (completed(tasks, 'task_5')) {
    const activeOpposition = state.factions.some(faction => !faction.isPlayer
      && faction.diplomacyStatus.player !== 'alliance'
      && (state.castles.some(castle => castle.factionId === faction.id)
        || state.heroes.some(hero => hero.factionId === faction.id)))
    const beat = sceneBeat({ ...state, tasks }, activeOpposition ? 'story_unify' : 'story_uprising')
    if (beat) return beat
  }

  const terminalComplete = completed(tasks, 'unify_conquest')
    || completed(tasks, 'unify_federation')
    || completed(tasks, 'uprising_defense')
  if (terminalComplete && !flags.endingQueued && !flags.endingResolved) {
    return { scene: getEndingScene({ ...state, tasks }, 'win'), marker: 'endingQueued', outcome: 'win' }
  }
  return null
}
