import type { StoreApi } from 'zustand'
import type { Resources } from '../../types/game'
import { AudioManager } from '../../game/audio/AudioManager'
import { upgradeArmySlots } from './trainingRules'
import { UNIT_CONFIGS } from '../../game/config/units'
import { getHeroArmyCapacity, getHeroArmyCount } from '../../game/utils/gameRules'
import { ui } from '../uiStore'
import { spendWorldAttackActionPoint } from './worldActionRules'
import type { GameStore } from '../gameStore'
import {
  WALL_MAX_LIMIT,
  WALL_HP_PER_POPULATION_LEVEL,
  WALL_REPAIR_COST,
  WALL_UPGRADE_HP,
  WALL_UPGRADE_COST,
  hasEnoughResources,
  subtractResources
} from './castleMaintenanceRules'

type CastleActionKeys =
  | 'isHeroNearCastle'
  | 'collectCastleGold'
  | 'setTaxRate'
  | 'repairCastleWall'
  | 'upgradeCastleWall'
  | 'addPendingActivity'
  | 'setCastleBattlePrompt'
  | 'resolveCastleBattle'
  | 'transferUnits'
  | 'upgradeUnit'

type SetGameState = StoreApi<GameStore>['setState']
type GetGameState = StoreApi<GameStore>['getState']

export function createCastleActions(
  set: SetGameState,
  get: GetGameState
): Pick<GameStore, CastleActionKeys> {
  return {
    // 判断英雄是否在城堡附近（同格或相邻一格）
    isHeroNearCastle: (heroId) => {
      const state = get()
      const hero = state.heroes.find(h => h.id === heroId)
      if (!hero) return false
      return state.castles.some(c => {
        const dx = Math.abs(c.position.x - hero.position.x)
        const dy = Math.abs(c.position.y - hero.position.y)
        return (c.owner === 'player' || c.factionId === 'player') && dx <= 1 && dy <= 1
      })
    },
  
    // 收取城堡金库（英雄到达城堡周围时自动/手动触发）
    collectCastleGold: (heroId) => {
      const state = get()
      const hero = state.heroes.find(h => h.id === heroId)
      if (!hero || hero.factionId !== 'player') return
      // 查找英雄相邻或同格的玩家城堡
      const adjacentCastles = state.castles.filter(c =>
        (c.owner === 'player' || c.factionId === 'player') &&
        c.buildings.some(building => building.type === 'tax_office') &&
        Math.abs(c.position.x - hero.position.x) <= 1 &&
        Math.abs(c.position.y - hero.position.y) <= 1
      )
      let totalCollected = 0
      const updatedCastles = state.castles.map(c => {
        if (adjacentCastles.find(ac => ac.id === c.id) && c.gold > 0) {
          totalCollected += c.gold
          return { ...c, gold: 0 }
        }
        return c
      })
      if (totalCollected > 0) {
        set({
          castles: updatedCastles,
          resources: { ...state.resources, gold: state.resources.gold + totalCollected }
        })
        ui.toast.success(`收取税收 +${totalCollected} 金币`)
      }
    },
  
    // 设置城堡税率（0~0.5）
    setTaxRate: (castleId, rate) => {
      const clampedRate = Math.max(0, Math.min(0.5, rate))
      const state = get()
      // ★ 必须建造税收所才能调整税率（无税收所则无税收体系可言）
      const castle = state.castles.find(c => c.id === castleId)
      if (castle && !castle.buildings.find(b => b.type === 'tax_office')) {
        ui.toast.error('需先建造税收所才能调整税率')
        return
      }
      set({
        castles: state.castles.map(c =>
          c.id === castleId ? { ...c, taxRate: clampedRate } : c
        )
      })
    },

    repairCastleWall: (castleId, amount) => {
      const state = get()
      const castle = state.castles.find(candidate => candidate.id === castleId)
      if (!castle || (castle.owner !== 'player' && castle.factionId !== 'player')) return
      if (castle.lastWallRepairTurn === state.turn) {
        ui.toast.warning('该城堡本回合已经修复过城墙')
        return
      }
      if (castle.wallHp >= castle.maxWallHp) {
        ui.toast.info('城墙已满，无需修复')
        return
      }
      if (!hasEnoughResources(state.resources, WALL_REPAIR_COST)) {
        ui.toast.error('资源不足，无法修复城墙')
        return
      }
      const repairedHp = Math.min(castle.maxWallHp, castle.wallHp + Math.max(1, Math.floor(amount)))
      set({
        resources: subtractResources(state.resources, WALL_REPAIR_COST),
        castles: state.castles.map(candidate => candidate.id === castleId
          ? { ...candidate, wallHp: repairedHp, lastWallRepairTurn: state.turn }
          : candidate)
      })
      ui.toast.success(`城墙修复 +${repairedHp - castle.wallHp} HP`)
    },

    upgradeCastleWall: (castleId) => {
      const state = get()
      const castle = state.castles.find(candidate => candidate.id === castleId)
      if (!castle || (castle.owner !== 'player' && castle.factionId !== 'player')) return
      if (castle.lastWallUpgradeTurn === state.turn) {
        ui.toast.warning('该城堡本回合已经升级过城墙')
        return
      }
      if (castle.maxWallHp >= WALL_MAX_LIMIT) {
        ui.toast.info('城墙已达最高等级')
        return
      }
      if (!hasEnoughResources(state.resources, WALL_UPGRADE_COST)) {
        ui.toast.error('资源不足，无法升级城墙')
        return
      }
      const maxWallHp = Math.min(WALL_MAX_LIMIT, castle.maxWallHp + WALL_UPGRADE_HP)
      const maxPopulation = Math.floor(maxWallHp / WALL_HP_PER_POPULATION_LEVEL) * 100
      set({
        resources: subtractResources(state.resources, WALL_UPGRADE_COST),
        castles: state.castles.map(candidate => candidate.id === castleId
          ? {
              ...candidate,
              maxWallHp,
              wallHp: maxWallHp,
              maxPopulation,
              lastWallUpgradeTurn: state.turn
            }
          : candidate)
      })
      ui.toast.success(`城墙升级！最大 HP ${maxWallHp}，人口上限 ${maxPopulation}`)
    },
  
    // 添加待报告活动日志
    addPendingActivity: (msg) => {
      const state = get()
      set({ pendingActivityLog: [...state.pendingActivityLog, msg] })
    },
  
    // 设置城堡战斗选择提示
    setCastleBattlePrompt: (prompt) => {
      // 取消选择时同时清除 currentBattleCastleId，避免残留导致下次打怪物错误进入攻城战
      if (prompt === null) {
        set({ castleBattlePrompt: null, currentBattleCastleId: null })
      } else {
        set({ castleBattlePrompt: prompt })
      }
    },
  
    // 确定城堡战斗模式（抢夺/攻城），进入战斗
    resolveCastleBattle: (mode) => {
      const state = get()
      const prompt = state.castleBattlePrompt
      if (!prompt) return
      const castle = state.castles.find(c => c.id === prompt.castleId)
      if (!castle) return

      const heroes = spendWorldAttackActionPoint(state.heroes, prompt.heroId)
      if (!heroes) {
        ui.toast.warning('行动力不足，无法攻打城堡')
        return
      }
      // 在玩家确认抢夺/攻城后扣除；关闭选择框不消耗行动力。
      set({ heroes })
  
      // ★ 驻军为空时直接结算，不进入战斗（避免打无意义的空战斗）
      const hasGarrison = castle.garrison.slots.some(s => s.count > 0)
      if (!hasGarrison) {
        if (mode === 'raid') {
          // 抢夺空驻军城堡：直接获得金库金币
          const raidedGold = castle.gold
          set({
            castles: state.castles.map(c => c.id === castle.id ? { ...c, garrison: { slots: [] } } : c),
            resources: { ...state.resources, gold: state.resources.gold + raidedGold },
            castleBattlePrompt: null,
            castleBattleMode: null,
            currentBattleCastleId: null
          })
          ui.toast.success(`城堡已无驻军，抢夺成功！获得 ${raidedGold} 金币`)
        } else {
          // 攻城空驻军城堡：直接占领
          get().occupyCastle(castle.id, 'player')
          set({
            castleBattlePrompt: null,
            castleBattleMode: null,
            currentBattleCastleId: null
          })
          ui.toast.success(`城堡已无驻军，你直接占领了「${castle.name}」！`)
        }
        return
      }
  
      set({
        castleBattleMode: mode,
        castleBattlePrompt: null,
        currentBattleCastleId: prompt.castleId,
        currentBattleEntityId: null,
        gamePhase: 'battle'
      })
    },
  
    // 部队调度：在英雄与城堡之间转移兵力
    transferUnits: (heroId, castleId, unitType, count, direction) => {
      if (count <= 0) return
      const state = get()
      const hero = state.heroes.find(h => h.id === heroId)
      const castle = state.castles.find(c => c.id === castleId)
      if (!hero || !castle) return
  
      if (direction === 'toCastle') {
        // 英雄 -> 城堡
        const heroSlot = hero.army.slots.find(s => s.unitType === unitType)
        if (!heroSlot || heroSlot.count < count) return
  
        const newHeroSlots = hero.army.slots
          .map(s => s.unitType === unitType ? { ...s, count: s.count - count } : s)
          .filter(s => s.count > 0)
  
        const castleSlot = castle.garrison.slots.find(s => s.unitType === unitType)
        const newCastleSlots = castleSlot
          ? castle.garrison.slots.map(s => s.unitType === unitType ? { ...s, count: s.count + count } : s)
          : [...castle.garrison.slots, { unitType, count, followingHero: false }]
  
        set({
          heroes: state.heroes.map(h => h.id === heroId ? { ...h, army: { slots: newHeroSlots } } : h),
          castles: state.castles.map(c => c.id === castleId ? { ...c, garrison: { slots: newCastleSlots } } : c)
        })
      } else {
        // 城堡 -> 英雄
        const capacity = getHeroArmyCapacity(hero)
        const currentCount = getHeroArmyCount(hero)
        if (currentCount + count > capacity) {
          ui.toast.error(`超过英雄带兵上限：${currentCount}/${capacity}（领导术可使容量翻倍）`)
          return
        }
        const castleSlot = castle.garrison.slots.find(s => s.unitType === unitType)
        if (!castleSlot || castleSlot.count < count) return
  
        const newCastleSlots = castle.garrison.slots
          .map(s => s.unitType === unitType ? { ...s, count: s.count - count } : s)
          .filter(s => s.count > 0)
  
        const heroSlot = hero.army.slots.find(s => s.unitType === unitType)
        const newHeroSlots = heroSlot
          ? hero.army.slots.map(s => s.unitType === unitType ? { ...s, count: s.count + count } : s)
          : [...hero.army.slots, { unitType, count, followingHero: true }]
  
        set({
          heroes: state.heroes.map(h => h.id === heroId ? { ...h, army: { slots: newHeroSlots } } : h),
          castles: state.castles.map(c => c.id === castleId ? { ...c, garrison: { slots: newCastleSlots } } : c)
        })
      }
    },
  
    // 训练场：升级城堡驻军或附近英雄部队中的士兵
    // fromUnitType → toUnitType，消耗资源，不同级别兵种自动分槽（unitType 不同）
    upgradeUnit: (castleId, fromUnitType, toUnitType, count, heroId) => {
      if (count <= 0) return
      const state = get()
      const castle = state.castles.find(c => c.id === castleId)
      if (!castle || castle.owner !== 'player') return
  
      // 检查训练场等级
      const trainingGround = castle.buildings.find(b => b.type === 'training_ground')
      if (!trainingGround) {
        ui.toast.error('需要建造训练场才能升级士兵')
        return
      }
  
      // 检查目标兵种配置
      const targetConfig = UNIT_CONFIGS[toUnitType]
      if (!targetConfig || !targetConfig.upgradeFrom || targetConfig.upgradeFrom !== fromUnitType) {
        ui.toast.error('无效的升级路径')
        return
      }
  
      // 检查训练场等级是否足够
      if (targetConfig.trainingGroundLevel && trainingGround.level < targetConfig.trainingGroundLevel) {
        ui.toast.error(`训练场等级不足，需要 Lv.${targetConfig.trainingGroundLevel}`)
        return
      }
  
      const sourceHero = heroId ? state.heroes.find(hero => hero.id === heroId) : null
      if (heroId && (
        !sourceHero
        || sourceHero.factionId !== 'player'
        || Math.abs(sourceHero.position.x - castle.position.x) > 1
        || Math.abs(sourceHero.position.y - castle.position.y) > 1
      )) {
        ui.toast.error('只有城堡附近的己方英雄可以使用训练场')
        return
      }
      const sourceSlots = sourceHero ? sourceHero.army.slots : castle.garrison.slots
      const sourceSlot = sourceSlots.find(s => s.unitType === fromUnitType)
      if (!sourceSlot || sourceSlot.count < count) {
        ui.toast.error(`${sourceHero ? sourceHero.name : '驻军'}的 ${UNIT_CONFIGS[fromUnitType]?.name || fromUnitType} 数量不足`)
        return
      }
  
      // 计算升级消耗
      const upgradeCost = targetConfig.upgradeCost
      if (!upgradeCost) {
        ui.toast.error('该兵种无法升级')
        return
      }
      const totalCost: Partial<Resources> = {
        gold: (upgradeCost.gold || 0) * count,
        ore: (upgradeCost.ore || 0) * count,
        gems: (upgradeCost.gems || 0) * count,
      }
      // 训练场 Lv3 减少消耗 20%（已达到 maxLevel=2，此处保留扩展）
      if (trainingGround.level >= 3) {
        totalCost.gold = Math.floor((totalCost.gold || 0) * 0.8)
        totalCost.ore = Math.floor((totalCost.ore || 0) * 0.8)
        totalCost.gems = Math.floor((totalCost.gems || 0) * 0.8)
      }
  
      // 检查资源
      const fullCost: Resources = {
        gold: totalCost.gold || 0, wood: 0, ore: totalCost.ore || 0,
        gems: totalCost.gems || 0, sulfur: 0, mercury: 0, food: 0
      }
      if (state.resources.gold < fullCost.gold || state.resources.ore < fullCost.ore || state.resources.gems < fullCost.gems) {
        ui.toast.error('资源不足，无法升级士兵')
        return
      }
  
      // 扣除资源
      const newResources: Resources = {
        ...state.resources,
        gold: state.resources.gold - fullCost.gold,
        ore: state.resources.ore - fullCost.ore,
        gems: state.resources.gems - fullCost.gems,
      }
  
      const upgradedSlots = upgradeArmySlots(sourceSlots, fromUnitType, toUnitType, count)
      if (!upgradedSlots) return
  
      set({
        resources: newResources,
        castles: sourceHero
          ? state.castles
          : state.castles.map(c => c.id === castleId ? { ...c, garrison: { slots: upgradedSlots } } : c),
        heroes: sourceHero
          ? state.heroes.map(hero => hero.id === sourceHero.id ? { ...hero, army: { slots: upgradedSlots } } : hero)
          : state.heroes
      })
  
      AudioManager.play('recruit')
      ui.toast.success(`${sourceHero ? `${sourceHero.name}的` : ''}${UNIT_CONFIGS[fromUnitType]?.name || fromUnitType} ×${count} 升级为 ${targetConfig.name}！`)
      // 写入待报告活动日志，下一回合报告中通告
      get().addPendingActivity(`🏫 训练完成：${count} 个 ${UNIT_CONFIGS[fromUnitType]?.name || fromUnitType} 升级为 ${targetConfig.name}`)
    },
  }
}
