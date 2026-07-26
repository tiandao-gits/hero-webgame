import type { ArmySlot, Castle, Faction, Hero, MapEntity, Resources, Task } from '../../types/game'
import type { GameStore } from '../../stores/gameStore'
import { getHeroArmyCapacity, getHeroArmyCount } from '../utils/gameRules'
import { appendForeignInvasionWave, appendRetaliationRaid, appendWeakRaid } from './storyWorldRules'
import { findTaskRecord } from './storyData'
import storyEffectsData from '../../assets/data/story-effects.json'

/**
 * 剧情奖罚效果执行引擎。
 *
 * 数据来源：src/assets/data/story-effects.json（由 scripts/generate-story-data.mjs 生成，
 * 事实源为 docs/story-script.md）。每个 choiceId 对应一组 effects（可机器执行的 DSL）。
 *
 * 本模块负责：
 * 1. 查询 choiceId 对应的 effects（getChoiceEffects）
 * 2. 执行非 special 类型的 effect（applyEffects）
 * 3. 执行 special 类型的 effect（applySpecialEffect，回退到代码中的复杂逻辑）
 *
 * storyEffects.ts 的 applyRegisteredEvent / applyNarrativeChoice / applySideQuestChoice
 * 通过本模块实现数据驱动的奖罚执行，原 switch-case 仅作为无数据时的 fallback。
 */

// ── Draft 类型（从 storyEffects.ts 迁出，供两个模块共享） ──
export interface MutableStoryDraft {
  resources: Resources
  heroes: Hero[]
  castles: Castle[]
  factions: Faction[]
  storyFlags: GameStore['storyFlags']
  reputation: number
  oathBroken: number
  pendingStoryEvents: Record<string, number>
  mapEntities: MapEntity[]
  hasEmperorSword: boolean
  gamePhase: GameStore['gamePhase']
  currentBattleEntityId: string | null
  tasks: Task[]
  narrativeScene: NarrativeScene | null
}

// NarrativeScene 仅用于 draft 类型，这里用泛型占位避免循环导入
type NarrativeScene = GameStore['narrativeScene']

const RESOURCE_KEYS = new Set<keyof Resources>(['gold', 'wood', 'ore', 'gems', 'sulfur', 'mercury', 'food'])

// ── 辅助函数（从 storyEffects.ts 迁出） ──
export function changeResource(draft: MutableStoryDraft, key: keyof Resources, amount: number): void {
  draft.resources[key] = Math.max(0, draft.resources[key] + amount)
}

export function updateMainHero(draft: MutableStoryDraft, updater: (hero: Hero) => Hero): void {
  const hero = draft.heroes.find(candidate => candidate.factionId === 'player')
  if (!hero) return
  draft.heroes = draft.heroes.map(candidate => candidate.id === hero.id ? updater(candidate) : candidate)
}

export function updatePlayerCastles(draft: MutableStoryDraft, updater: (castle: Castle) => Castle): void {
  draft.castles = draft.castles.map(castle => (
    castle.owner === 'player' || castle.factionId === 'player' ? updater(castle) : castle
  ))
}

export function updateTargetFaction(draft: MutableStoryDraft, amount: number): string | undefined {
  const target = draft.factions.find(faction => !faction.isPlayer && faction.diplomacyStatus.player !== 'war')
    || draft.factions.find(faction => !faction.isPlayer)
  if (!target) return undefined
  draft.factions = draft.factions.map(faction => faction.id === target.id
    ? { ...faction, relation: Math.max(-100, Math.min(100, faction.relation + amount)) }
    : faction)
  return target.id
}

export function updateAllNonWarFactions(draft: MutableStoryDraft, amount: number): void {
  draft.factions = draft.factions.map(faction => !faction.isPlayer && faction.diplomacyStatus.player !== 'war'
    ? { ...faction, relation: Math.max(-100, Math.min(100, faction.relation + amount)) }
    : faction)
}

export function updateFaction(draft: MutableStoryDraft, factionId: string, amount: number): void {
  draft.factions = draft.factions.map(faction => faction.id === factionId
    ? { ...faction, relation: Math.max(-100, Math.min(100, faction.relation + amount)) }
    : faction)
}

export function updateAllAllianceFactions(draft: MutableStoryDraft, amount: number): void {
  draft.factions = draft.factions.map(faction => faction.diplomacyStatus.player === 'alliance'
    ? { ...faction, relation: Math.max(-100, Math.min(100, faction.relation + amount)) }
    : faction)
}

export function updateNeutralTribes(draft: MutableStoryDraft, amount: number): void {
  draft.mapEntities = draft.mapEntities.map(entity => entity.type === 'neutral_tribe'
    ? { ...entity, data: { ...entity.data, favor: Math.max(0, Math.min(100, (entity.data.favor || 0) + amount)) } }
    : entity)
}

export function addPlayerGarrison(draft: MutableStoryDraft, unitType: string, count: number): void {
  let granted = false
  updatePlayerCastles(draft, castle => {
    if (granted) return castle
    granted = true
    const existing = castle.garrison.slots.find(slot => slot.unitType === unitType)
    const slots = existing
      ? castle.garrison.slots.map(slot => slot.unitType === unitType ? { ...slot, count: slot.count + count } : slot)
      : [...castle.garrison.slots, { unitType, count, followingHero: false }]
    return { ...castle, garrison: { slots } }
  })
}

export function addArmyUnit(hero: Hero, unitType: string, requested: number): Hero {
  const room = Math.max(0, getHeroArmyCapacity(hero) - getHeroArmyCount(hero))
  const count = Math.min(requested, room)
  if (count <= 0) return hero
  const existing = hero.army.slots.find(slot => slot.unitType === unitType)
  const slots: ArmySlot[] = existing
    ? hero.army.slots.map(slot => slot.unitType === unitType ? { ...slot, count: slot.count + count } : slot)
    : [...hero.army.slots, { unitType, count, followingHero: true }]
  return { ...hero, army: { slots } }
}

export function removeArmyUnit(hero: Hero, unitType: string, requested: number): Hero {
  let remaining = requested
  const slots = hero.army.slots.map(slot => {
    if (slot.unitType !== unitType || remaining <= 0) return slot
    const removed = Math.min(slot.count, remaining)
    remaining -= removed
    return { ...slot, count: slot.count - removed }
  }).filter(slot => slot.count > 0)
  return { ...hero, army: { slots } }
}

export function startPendingBossBattle(draft: MutableStoryDraft): void {
  const entityId = draft.storyFlags.pendingBattleEntityId
  if (typeof entityId !== 'string') return
  draft.currentBattleEntityId = entityId
  draft.gamePhase = 'battle'
  delete draft.storyFlags.pendingBattleEntityId
}

// ── Effect DSL 类型定义 ──
export type Effect =
  | { type: 'resource'; key: string; amount: number }
  | { type: 'flag'; key: string; value?: unknown }
  | { type: 'reputation'; amount: number }
  | { type: 'oathBroken'; amount: number }
  | { type: 'heroMaxHp'; amount: number }
  | { type: 'heroAttack'; amount: number }
  | { type: 'heroHp'; amount: number }
  | { type: 'heroActionPoints'; amount: number }
  | { type: 'heroTroopBonus'; unit: string; amount: number }
  | { type: 'heroAddUnit'; unit: string; count: number }
  | { type: 'heroRemoveUnit'; unit: string; count: number }
  | { type: 'heroArmyScale'; factor: number }
  | { type: 'castlePopulation'; amount: number }
  | { type: 'castleMaxWallHp'; factor: number }
  | { type: 'castleWallHp'; amount: number }
  | { type: 'castleGarrison'; unit: string; count: number }
  | { type: 'factionRelation'; target: string; amount: number }
  | { type: 'neutralTribesFavor'; amount: number }
  | { type: 'declareWarTarget'; relationDelta: number; noWarProb?: number }
  | { type: 'startPendingBossBattle' }
  | { type: 'pendingStoryEvent'; key: string; turnsLater: number; jitter?: number }
  | { type: 'appendRetaliationRaid'; id: string; strength: number; prob?: number }
  | { type: 'appendForeignInvasionWave'; wave: number }
  | { type: 'addTask'; taskId: string }
  | { type: 'special'; handler: string }

interface ChoiceEffectEntry {
  reward?: string
  penalty?: string
  effects?: Effect[]
}

const choicesMap = (storyEffectsData as { choices: Record<string, ChoiceEffectEntry> }).choices || {}

/** 查询 choiceId 对应的奖罚 effects。返回 null 表示无数据，调用方应回退到 switch-case。 */
export function getChoiceEffects(choiceId: string): Effect[] | null {
  const entry = choicesMap[choiceId]
  return entry?.effects?.length ? entry.effects : null
}

/** 检查 effects 中是否含 special 类型。 */
export function hasSpecialEffect(effects: Effect[]): boolean {
  return effects.some(e => e.type === 'special')
}

/**
 * 执行一组 effects。返回宣战目标 ID（若有 declareWarTarget effect 且未触发 noWarProb）。
 * 非 special effects 直接执行；special effects 调用 applySpecialEffect。
 */
export function applyEffects(draft: MutableStoryDraft, effects: Effect[], state: GameStore, turn: number): string | undefined {
  let warTarget: string | undefined
  for (const effect of effects) {
    switch (effect.type) {
      case 'resource':
        if (RESOURCE_KEYS.has(effect.key as keyof Resources)) {
          changeResource(draft, effect.key as keyof Resources, effect.amount)
        }
        break
      case 'flag':
        draft.storyFlags[effect.key] = (effect.value ?? true) as boolean
        break
      case 'reputation':
        draft.reputation += effect.amount
        break
      case 'oathBroken':
        draft.oathBroken += effect.amount
        break
      case 'heroMaxHp':
        updateMainHero(draft, hero => ({ ...hero, maxHp: hero.maxHp + effect.amount, hp: hero.hp + effect.amount }))
        break
      case 'heroAttack':
        updateMainHero(draft, hero => ({ ...hero, attributes: { ...hero.attributes, attack: hero.attributes.attack + effect.amount } }))
        break
      case 'heroHp':
        updateMainHero(draft, hero => ({ ...hero, hp: Math.max(1, hero.hp + effect.amount) }))
        break
      case 'heroActionPoints':
        updateMainHero(draft, hero => ({ ...hero, actionPoints: Math.max(0, hero.actionPoints + effect.amount) }))
        break
      case 'heroTroopBonus':
        updateMainHero(draft, hero => ({ ...hero, troopAttackBonuses: { ...hero.troopAttackBonuses, [effect.unit]: (hero.troopAttackBonuses?.[effect.unit] || 0) + effect.amount } }))
        break
      case 'heroAddUnit':
        updateMainHero(draft, hero => addArmyUnit(hero, effect.unit, effect.count))
        break
      case 'heroRemoveUnit':
        updateMainHero(draft, hero => removeArmyUnit(hero, effect.unit, effect.count))
        break
      case 'heroArmyScale':
        updateMainHero(draft, hero => ({ ...hero, army: { slots: hero.army.slots.map(slot => ({ ...slot, count: Math.max(1, Math.floor(slot.count * effect.factor)) })) } }))
        break
      case 'castlePopulation':
        updatePlayerCastles(draft, castle => ({ ...castle, population: Math.max(0, Math.min(castle.maxPopulation, castle.population + effect.amount)) }))
        break
      case 'castleMaxWallHp':
        updatePlayerCastles(draft, castle => ({ ...castle, maxWallHp: Math.floor(castle.maxWallHp * effect.factor), wallHp: Math.floor(castle.wallHp * effect.factor) }))
        break
      case 'castleWallHp':
        updatePlayerCastles(draft, castle => ({ ...castle, wallHp: castle.wallHp + effect.amount, maxWallHp: castle.maxWallHp + effect.amount }))
        break
      case 'castleGarrison': {
        let granted = false
        updatePlayerCastles(draft, castle => {
          if (granted) return castle
          granted = true
          const existing = castle.garrison.slots.find(slot => slot.unitType === effect.unit)
          const slots = existing
            ? castle.garrison.slots.map(slot => slot.unitType === effect.unit ? { ...slot, count: slot.count + effect.count } : slot)
            : [...castle.garrison.slots, { unitType: effect.unit, count: effect.count, followingHero: false }]
          return { ...castle, garrison: { slots } }
        })
        break
      }
      case 'factionRelation':
        if (effect.target === 'target') {
          warTarget = updateTargetFaction(draft, effect.amount) || warTarget
        } else if (effect.target === 'allNonWar') {
          updateAllNonWarFactions(draft, effect.amount)
        } else if (effect.target === 'allAlliance') {
          updateAllAllianceFactions(draft, effect.amount)
        } else {
          updateFaction(draft, effect.target, effect.amount)
        }
        break
      case 'neutralTribesFavor':
        updateNeutralTribes(draft, effect.amount)
        break
      case 'declareWarTarget': {
        const target = updateTargetFaction(draft, effect.relationDelta)
        const noWar = effect.noWarProb !== undefined && Math.random() < effect.noWarProb
        if (target && !noWar) warTarget = target
        break
      }
      case 'startPendingBossBattle':
        startPendingBossBattle(draft)
        break
      case 'pendingStoryEvent':
        draft.pendingStoryEvents[effect.key] = turn + effect.turnsLater + (effect.jitter ? Math.floor(Math.random() * effect.jitter) : 0)
        break
      case 'appendRetaliationRaid':
        if (effect.prob === undefined || Math.random() < effect.prob) {
          draft.mapEntities = appendRetaliationRaid({ ...state, mapEntities: draft.mapEntities }, effect.id, effect.strength)
        }
        break
      case 'appendForeignInvasionWave':
        draft.mapEntities = appendForeignInvasionWave({ ...state, mapEntities: draft.mapEntities }, effect.wave)
        break
      case 'addTask': {
        const existing = draft.tasks.find(task => task.id === effect.taskId)
        if (existing) {
          // 幂等：任务已存在则标记为 available（显式激活，覆盖前置条件检查）
          draft.tasks = draft.tasks.map(task =>
            task.id === effect.taskId ? { ...task, available: true } : task
          )
        } else {
          // 安全兜底：任务不在列表中则从 tasks.json 查找并添加
          const record = findTaskRecord(effect.taskId)
          if (record) {
            draft.tasks = [...draft.tasks, { ...record, completed: false, available: true }]
          }
        }
        break
      }
      case 'special': {
        const specialWar = applySpecialEffect(draft, effect.handler, state)
        if (specialWar) warTarget = specialWar
        break
      }
    }
  }
  return warTarget
}

/**
 * 执行 special 类型的 effect。每个 handler 对应原 storyEffects.ts switch-case 中的复杂逻辑
 * （概率性变更、条件性旗标、连锁事件等）。简单数值变更已由 applyEffects 执行，此处只处理复杂逻辑。
 */
function applySpecialEffect(draft: MutableStoryDraft, handler: string, state: GameStore): string | undefined {
  let warTarget: string | undefined
  switch (handler) {
    // E5 流亡铸剑师：70% 概率 +1 攻击
    case 'event_blacksmith_commission':
      if (Math.random() < 0.7) updateMainHero(draft, hero => ({ ...hero, attributes: { ...hero.attributes, attack: hero.attributes.attack + 1 } }))
      break
    // E10 流浪商人：80% 概率 +40 木材+40 矿石 / 20% 概率 +10 木材
    case 'event_merchant_buy': {
      const success = Math.random() < 0.8
      changeResource(draft, 'wood', success ? 40 : 10)
      if (success) changeResource(draft, 'ore', 40)
      break
    }
    // E12 海雾之歌：60% 概率揭示异界之歌
    case 'mist_explore':
      draft.storyFlags.knowsForeignSong = Math.random() < 0.6
      break
    // E13 沙下古墓：50% 概率 -30 生命
    case 'tomb_explore':
      if (Math.random() < 0.5) updateMainHero(draft, hero => ({ ...hero, hp: Math.max(1, hero.hp - 30) }))
      break
    // E13 沙下古墓盗墓：50% 概率 +200~500 金币 / 50% 概率 -20 生命
    case 'tomb_rob':
      if (Math.random() < 0.5) changeResource(draft, 'gold', 200 + Math.floor(Math.random() * 301))
      else updateMainHero(draft, hero => ({ ...hero, hp: Math.max(1, hero.hp - 20) }))
      break
    // E20b 借机拉拢：若有同盟势力则置 secret_alliance 旗标
    case 'reveal_alliance':
      if (draft.factions.some(faction => !faction.isPlayer && faction.relation >= 50)) draft.storyFlags.secret_alliance = true
      break
    // SC-1 act1_raid：追加弱劫掠队
    case 'appendWeakRaid':
      draft.mapEntities = appendWeakRaid({ ...state, mapEntities: draft.mapEntities })
      break
    // SC-B1 boss_lich_parley：巫妖 Boss HP 倍率取较小值
    case 'boss_lich_parley':
      draft.storyFlags.lichBossHpMultiplier = Math.min(Number(draft.storyFlags.lichBossHpMultiplier || 1), 0.85)
      break
    // SC-5 reforge_castle/reforge_field：设置 hasEmperorSword
    case 'set_hasEmperorSword':
      draft.hasEmperorSword = true
      break
    // 支线 feud_side_a：强收部落 B 归顺玩家
    case 'feud_side_a': {
      const tribes = draft.mapEntities.filter(entity => entity.type === 'neutral_tribe').slice(0, 2)
      const chosen = tribes[1]
      if (chosen) draft.mapEntities = draft.mapEntities.map(entity => entity.id === chosen.id ? { ...entity, data: { ...entity.data, favor: 100, ownerFactionId: 'player' } } : entity)
      break
    }
    // 支线 feud_side_b：强收部落 A 归顺玩家
    case 'feud_side_b': {
      const tribes = draft.mapEntities.filter(entity => entity.type === 'neutral_tribe').slice(0, 2)
      const chosen = tribes[0]
      if (chosen) draft.mapEntities = draft.mapEntities.map(entity => entity.id === chosen.id ? { ...entity, data: { ...entity.data, favor: 100, ownerFactionId: 'player' } } : entity)
      break
    }
    // 支线 exile_trial：60% 概率 +4 深渊战士 / 40% 概率 -35 生命
    case 'exile_trial':
      if (Math.random() < 0.6) {
        updateMainHero(draft, hero => addArmyUnit(hero, 'AbyssWarrior', 4))
        draft.storyFlags.grim_recruited = true
      } else {
        updateMainHero(draft, hero => ({ ...hero, hp: Math.max(1, hero.hp - 35) }))
        draft.storyFlags.grim_revolt_defeated = true
      }
      break
    // 支线 relic_diplomacy：有盟友则获得遗物 / 无盟友则 -300 金币
    case 'relic_diplomacy':
      if (!draft.factions.some(faction => !faction.isPlayer && faction.relation >= 50)) {
        changeResource(draft, 'gold', -300)
      }
      break
    default:
      break
  }
  return warTarget
}
