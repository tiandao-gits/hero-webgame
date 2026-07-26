import type { GameState, QuestObjective, Task } from '../../types/game'

export interface ObjectiveProgress {
  current: number
  required: number
  complete: boolean
}

/**
 * 任务进度计算所需的 GameState 子集。
 * getObjectiveProgress / isTaskComplete / getTaskProgressText / areTaskPrerequisitesMet
 * 只访问这些字段，允许调用方传入 useShallow 选择器的部分状态（如 TaskPanel），
 * 也兼容完整 GameState（gameStore 内部调用）。
 */
export type TaskProgressState = Pick<GameState,
  | 'tasks'
  | 'factions'
  | 'storyFlags'
  | 'resourcesCollected'
  | 'monstersKilled'
  | 'killedBosses'
  | 'mapEntities'
  | 'currentDungeonId'
  | 'heroes'
  | 'castles'
  | 'hasEmperorSword'
>

function bossTargetMatches(killedBosses: string[], targetId?: string): number {
  if (!targetId || targetId === 'any_boss') return killedBosses.length
  const aliases: Record<string, string> = {
    boss_lich: 'bosslichking',
    boss_dragon: 'bossreddragon',
    boss_demon: 'bossdemonlord',
    BossEmperorSoul: 'bossemperorsoul'
  }
  return killedBosses.includes(aliases[targetId] || targetId.toLowerCase()) ? 1 : 0
}

export function getObjectiveProgress(objective: QuestObjective, state: TaskProgressState): ObjectiveProgress {
  const required = objective.required === 'all'
    ? Math.max(1, state.factions.filter(faction => !faction.isPlayer).length)
    : objective.required
  let current = 0

  const resolvedTaskId = state.tasks.find(task => task.objectives?.includes(objective))?.id
  if (resolvedTaskId && state.storyFlags[`sideQuestResolved_${resolvedTaskId}`]) {
    return { current: required, required, complete: true }
  }

  switch (objective.type) {
    case 'collect':
      current = objective.targetId === 'resource_point' ? state.resourcesCollected : 0
      if (objective.targetId && objective.targetId !== 'resource_point') {
        current = state.storyFlags[objective.targetId] ? 1 : 0
      }
      break
    case 'kill':
      current = objective.targetId === 'monster_camp'
        ? state.monstersKilled
        : bossTargetMatches(state.killedBosses, objective.targetId)
      break
    case 'alliance':
      current = state.factions.filter(faction => !faction.isPlayer && faction.diplomacyStatus.player === 'alliance').length
      break
    case 'tributary':
      current = state.mapEntities.filter(entity => entity.type === 'neutral_tribe' && (
        entity.data.ownerFactionId === 'player'
        || ((entity.data.favor || 0) >= 60 && (entity.data.tributeLevel || 0) >= 1)
      )).length
      break
    case 'reforge':
      current = state.storyFlags.swordReforged || state.hasEmperorSword ? 1 : 0
      break
    case 'reach':
      current = state.currentDungeonId === objective.targetId || Boolean(state.storyFlags[`reached_${objective.targetId}`]) ? 1 : 0
      break
    case 'defeat':
      current = state.storyFlags[`${objective.targetId}_defeated`] ? 1 : 0
      break
    case 'defeatOrAlliance':
      current = state.factions.filter(faction => !faction.isPlayer && (
        faction.diplomacyStatus.player === 'alliance' || (
          !state.castles.some(castle => castle.factionId === faction.id)
          && !state.heroes.some(hero => hero.factionId === faction.id)
        )
      )).length
      break
    case 'sign':
      current = state.storyFlags.federation_signed ? required : 0
      break
    case 'recruit':
      current = state.storyFlags[`${objective.targetId}_recruited`] ? 1 : 0
      break
  }

  return { current, required, complete: current >= required }
}

function prerequisiteMet(prerequisite: string, tasks: Task[], state: TaskProgressState): boolean {
  const task = tasks.find(candidate => candidate.id === prerequisite)
  if (task) return task.completed
  if (prerequisite.startsWith('flag.')) return Boolean(state.storyFlags[prerequisite.slice(5)])
  if (prerequisite === 'first_contact_with_neutral_tribe') {
    return state.mapEntities.some(entity => entity.type === 'neutral_tribe' && (
      entity.data.ownerFactionId === 'player' || (entity.data.favor || 0) > 0
    ))
  }
  if (prerequisite === 'defeated_any_enemy_3_hero') {
    return Boolean(state.storyFlags.abyssShard || state.storyFlags.enemy_3_hero_defeated)
  }
  if (prerequisite === 'hero.level >= 5') {
    return state.heroes.some(hero => hero.factionId === 'player' && hero.level >= 5)
  }
  if (prerequisite === 'any_non_player_relation_below_50') {
    return state.factions.some(faction => !faction.isPlayer && faction.relation < 50)
  }
  if (prerequisite === 'act2_unlocked') {
    return tasks.some(candidate => candidate.id === 'task_4' && candidate.available)
  }
  return false
}

export function areTaskPrerequisitesMet(task: Task, tasks: Task[], state: TaskProgressState): boolean {
  if (task.id === 'unify_conquest' && !state.storyFlags.unify_solo) return false
  if (task.id === 'unify_federation' && !state.storyFlags.unify_allied) return false
  if (task.id === 'uprising_defense' && !state.storyFlags.foreign_invasion_started) return false
  return (task.prerequisites || []).every(id => prerequisiteMet(id, tasks, state))
}

export function isTaskComplete(task: Task, state: TaskProgressState): boolean {
  return (task.objectives || []).length > 0
    && (task.objectives || []).every(objective => getObjectiveProgress(objective, state).complete)
}

const OBJECTIVE_PREFIX: Partial<Record<QuestObjective['type'], string>> = {
  tributary: '朝贡 ',
  alliance: '同盟 ',
  defeatOrAlliance: '臣服/同盟 ',
  sign: '签署 ',
}

export function getTaskProgressText(task: Task, state: TaskProgressState): string {
  if (!task.available) return '尚未解锁'
  const progress = (task.objectives || []).map(objective => {
    const item = getObjectiveProgress(objective, state)
    const prefix = OBJECTIVE_PREFIX[objective.type] || ''
    return `${prefix}${Math.min(item.current, item.required)}/${item.required}`
  })
  if (progress.length === 0) return task.completed ? '已完成' : '进行中'
  return progress.join(' · ')
}
