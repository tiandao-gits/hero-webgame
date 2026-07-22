import type { StoreApi } from 'zustand'
import { synchronizeFactionMembers } from '../../game/ai/world/factionState'
import { AudioManager } from '../../game/audio/AudioManager'
import { rollRandomDrop } from '../../game/config/items'
import { UNIT_CONFIGS } from '../../game/config/units'
import { applyLuck, getHeroArmyCapacity, getHeroArmyCount } from '../../game/utils/gameRules'
import { isPassable } from '../../game/utils/terrainUtils'
import { useBattleStore } from '../battleStore'
import type { GameStore } from '../gameStore'
import { ui } from '../uiStore'
import { calculateHeroPower, calculateMapEntityPower, calculateMonsterPower } from './power'
import { applyHeroExperience, EXP_FOR_LEVEL } from './progression'
import type { Hero, Item, MapEntity } from '../../types/game'
import { appendForeignInvasionWave } from '../../game/story/storyWorldRules'

type GameStoreGet = StoreApi<GameStore>['getState']
type GameStoreSet = StoreApi<GameStore>['setState']

/** 将战斗中的真实剩余生命写回地图，避免装备生命加成造成满血或超上限。 */
function persistedHeroHp(hero: Hero, battleHp: number | undefined): number {
  if (battleHp === undefined || battleHp <= 0) return hero.hp
  return Math.max(1, Math.min(hero.maxHp, Math.floor(battleHp)))
}

// 罗兰（大主角）阵亡 → 游戏失败结局
// hero_1 是 createInitialHero 中固定的罗兰 ID
function isRoland(heroId: string | null | undefined): boolean {
  return heroId === 'hero_1'
}

// 检查当前战斗是否为 Boss 战（用于禁止撤退 + 失败=游戏结束）
function isBossBattle(): boolean {
  return useBattleStore.getState().units.some(u => u.side === 'enemy' && u.isBoss)
}

// 英雄阵亡后检查是否触发游戏失败结局
// 条件1: 阵亡英雄是罗兰（大主角）
// 条件2: 在 Boss 战中失败（任何英雄）
function shouldTriggerGameOver(heroId: string | null | undefined): boolean {
  return isRoland(heroId) || isBossBattle()
}

// 触发游戏失败结局：设置 gameOver 并由 checkTasks 推进到失败结局场景
// 注意：Zustand 的 get() 返回状态快照，没有 set 方法；必须用传入的 set 写回。
function triggerGameOver(set: GameStoreSet, get: GameStoreGet): void {
  set({ gameOver: 'lose' })
  get().checkTasks()
}

function appendRegentHero(state: GameStore, heroes: Hero[]): Hero[] {
  if (!state.storyFlags.regentJoinAfterBattle || heroes.some(hero => hero.id === 'regent_adrian')) return heroes
  const leader = heroes.find(hero => hero.factionId === 'player')
  if (!leader) return heroes
  const occupied = new Set(heroes.map(hero => `${hero.position.x}-${hero.position.y}`))
  state.castles.forEach(castle => occupied.add(`${castle.position.x}-${castle.position.y}`))
  state.mapEntities.forEach(entity => occupied.add(`${entity.position.x}-${entity.position.y}`))
  let position: Hero['position'] | null = null
  for (let radius = 1; radius <= 5; radius++) {
    const candidate = { x: leader.position.x + radius, y: leader.position.y }
    if (!occupied.has(`${candidate.x}-${candidate.y}`) && isPassable(state.terrain[candidate.y]?.[candidate.x] as any)) {
      position = candidate
      break
    }
  }
  if (!position) return heroes
  return [...heroes, {
    id: 'regent_adrian', name: '摄政官阿德里安', factionId: 'player', level: 8, exp: 0,
    hp: 180, maxHp: 180, mana: 120, maxMana: 120,
    attributes: { attack: 22, defense: 20, mana: 18, knowledge: 20 },
    skills: [], skillPoints: 4,
    equipment: { weapon: null, armor: null, accessory: null }, potions: [], buffs: [],
    actionPoints: 10, maxActionPoints: 10, position,
    army: { slots: [{ unitType: 'Cavalier', count: 8, followingHero: true }] }
  }]
}

export function finishBattleAction(
  get: GameStoreGet,
  set: GameStoreSet,
  result: 'victory' | 'defeat' | 'draw' | 'retreat'
): void {
  const state = get()
  // 清空回合通知，防止返回地图时弹出回合报告
  get().clearTurnNotifications()

  // ===== 攻城战结算分支 =====
  const castleId = state.currentBattleCastleId
  if (castleId) {
    const castle = state.castles.find(c => c.id === castleId)
    if (!castle) {
      set({ gamePhase: 'map', currentBattleCastleId: null })
      return
    }
    // 从 battleStore 读取攻城结构体与存活单位
    const battleState = useBattleStore.getState()
    // 存活守军（写回城堡驻军）
    const survivingDefenders = battleState.units.filter(u => u.side === 'enemy' && !u.isHero && u.count > 0)
    // 城门平均 HP 比例（同步到 castle.wallHp）
    const gateStructures = battleState.siegeStructures.filter(s => s.type === 'gate')
    const avgGateHpRatio = gateStructures.length > 0
      ? gateStructures.reduce((sum, s) => sum + (s.hp / s.maxHp), 0) / gateStructures.length
      : 0
    const newWallHp = Math.floor(castle.maxWallHp * avgGateHpRatio)

    // 玩家英雄存活部队回写（复用野战逻辑）
    const battleUnits = battleState.units
    const survivingSlots = battleUnits
      .filter(u => u.side === 'player' && !u.isHero && u.count > 0)
      .reduce<Record<string, number>>((acc, u) => {
        acc[u.unitType] = (acc[u.unitType] || 0) + u.count
        return acc
      }, {})
    const battleHeroUnit = battleUnits.find(u => u.side === 'player' && u.isHero && u.heroId === state.selectedHero)
    const heroSurvivedHp = battleHeroUnit ? battleHeroUnit.currentHp : 0

    const baseHeroUpdate = (h: typeof state.heroes[number]) => {
      if (h.id !== state.selectedHero) return h
      const newSlots = h.army.slots.map(slot => {
        if (!slot.followingHero) return slot
        const remaining = survivingSlots[slot.unitType] || 0
        if (remaining > 0) { delete survivingSlots[slot.unitType]; return { ...slot, count: remaining } }
        return null
      }).filter((s): s is NonNullable<typeof s> => s !== null)
      Object.entries(survivingSlots).forEach(([unitType, count]) => {
        if (count > 0) newSlots.push({ unitType, count, followingHero: true })
      })
      return { ...h, hp: persistedHeroHp(h, heroSurvivedHp), army: { slots: newSlots } }
    }

    if (result === 'victory') {
      // ===== 抢夺模式：获得城堡金库，不占领城堡 =====
      if (state.castleBattleMode === 'raid') {
        const raidedGold = castle.gold
        const updatedCastle = {
          ...castle,
          garrison: { slots: [] }
          // owner / factionId / wallHp 保持不变（抢夺不占领、不破坏城墙）
        }
        let updatedHeroes = state.heroes.map(baseHeroUpdate)

        // ★ 抢夺后英雄移到相邻可通过格子，避免停在敌方城堡格子上导致重复触发选择弹窗
        const heroId = state.selectedHero
        const hero = updatedHeroes.find(h => h.id === heroId)
        if (hero && state.terrain) {
          const candidates = [
            { x: hero.position.x, y: hero.position.y - 1 },
            { x: hero.position.x + 1, y: hero.position.y },
            { x: hero.position.x, y: hero.position.y + 1 },
            { x: hero.position.x - 1, y: hero.position.y },
            { x: hero.position.x + 1, y: hero.position.y - 1 },
            { x: hero.position.x - 1, y: hero.position.y - 1 },
            { x: hero.position.x + 1, y: hero.position.y + 1 },
            { x: hero.position.x - 1, y: hero.position.y + 1 }
          ]
          const mapSize = state.mapSize || 80
          for (const c of candidates) {
            if (c.x < 0 || c.y < 0 || c.x >= mapSize || c.y >= mapSize) continue
            if (!isPassable(state.terrain[c.y]?.[c.x] as any)) continue
            // 排除被其他英雄占据的格子
            const occupied = updatedHeroes.some(h => h.id !== heroId && h.position.x === c.x && h.position.y === c.y)
            if (occupied) continue
            // 排除敌方/中立城堡格子（避免又踩到敌方或中立城堡）
            const isEnemyCastle = state.castles.some(c2 => (c2.owner === 'enemy' || c2.owner === 'neutral') && c2.position.x === c.x && c2.position.y === c.y)
            if (isEnemyCastle) continue
            updatedHeroes = updatedHeroes.map(h => h.id === heroId ? { ...h, position: c } : h)
            break
          }
        }

        AudioManager.play('castleCapture')
        set({
          castles: state.castles.map(c => c.id === castleId ? updatedCastle : c),
          heroes: updatedHeroes,
          resources: { ...state.resources, gold: state.resources.gold + raidedGold },
          gamePhase: 'map',
          currentBattleCastleId: null,
          castleBattleMode: null,
          battleRewards: { exp: 0, gold: raidedGold, items: [], bossKilled: false, levelUp: false, newLevel: 0 }
        })
        ui.toast.success(`抢夺成功！获得 ${raidedGold} 金币`)
        return
      }
      // ===== 攻城模式：占领城堡 =====
      const updatedCastle = {
        ...castle,
        garrison: { slots: [] },
        wallHp: newWallHp,
        owner: 'player' as const,
        factionId: 'player'
      }
      const updatedHeroes = state.heroes.map(baseHeroUpdate)
      const updatedCastles = state.castles.map(c => c.id === castleId ? updatedCastle : c)
      AudioManager.play('castleCapture')
      set({
        castles: updatedCastles,
        heroes: updatedHeroes,
        factions: synchronizeFactionMembers(state.factions, updatedHeroes, updatedCastles),
        gamePhase: 'map',
        currentBattleCastleId: null,
        castleBattleMode: null,
        battleRewards: null
      })
      ui.toast.success(`你成功占领了城堡「${castle.name}」！`)
      get().checkTasks()
      return
    } else if (result === 'defeat') {
      // 攻城失败：英雄阵亡流程（同野战 defeat 分支：幸存部队转移至最近城堡）
      const heroId = state.selectedHero
      AudioManager.play('defeat')
      const hero = state.heroes.find(h => h.id === heroId)
      const px = hero?.position.x ?? 0
      const py = hero?.position.y ?? 0
      const nearestCastle = state.castles
        .filter(c => c.owner === 'player')
        .sort((a, b) =>
          (Math.abs(a.position.x - px) + Math.abs(a.position.y - py)) -
          (Math.abs(b.position.x - px) + Math.abs(b.position.y - py))
        )[0]
      const surviving = battleUnits.filter(u => u.side === 'player' && !u.isHero && u.count > 0)
      let updatedCastles = state.castles.map(c =>
        c.id === castleId
          ? { ...c, garrison: { slots: survivingDefenders.map(u => ({ unitType: u.unitType, count: u.count, followingHero: false })) }, wallHp: newWallHp }
          : c
      )
      if (nearestCastle) {
        const merged = [...nearestCastle.garrison.slots]
        surviving.forEach(u => {
          const idx = merged.findIndex(s => s.unitType === u.unitType)
          if (idx >= 0) merged[idx] = { ...merged[idx], count: merged[idx].count + u.count }
          else merged.push({ unitType: u.unitType, count: u.count, followingHero: false })
        })
        updatedCastles = updatedCastles.map(c =>
          c.id === nearestCastle.id ? { ...c, garrison: { ...c.garrison, slots: merged } } : c
        )
      }
      if (hero && nearestCastle) set({ showHeroDeathAnimation: true, deathAnimation: { hero, castle: nearestCastle } })
      const remainingHeroes = state.heroes.filter(h => h.id !== heroId)
      const nextHero = remainingHeroes.find(h => h.factionId === 'player' && h.hp > 0)
      set({
        gamePhase: 'map',
        currentBattleCastleId: null,
        castleBattleMode: null,
        battleRewards: null,
        castles: updatedCastles,
        heroes: remainingHeroes,
        factions: synchronizeFactionMembers(state.factions, remainingHeroes, updatedCastles),
        selectedHero: nextHero ? nextHero.id : null,
      })
      // ★ 罗兰阵亡 → 游戏失败结局
      if (shouldTriggerGameOver(heroId)) {
        triggerGameOver(set, get)
      }
      return
    } else if (result === 'retreat') {
      // 撤退：英雄存活但受损，部队随机损失 20%-50%，城堡保留守军与城墙 HP
      const heroId = state.selectedHero
      AudioManager.play('defeat')
      const retreatSurvivingSlots = battleUnits
        .filter(u => u.side === 'player' && !u.isHero && u.count > 0)
        .reduce<Record<string, number>>((acc, u) => {
          const lossRate = 0.2 + Math.random() * 0.3
          const remaining = Math.floor(u.count * (1 - lossRate))
          acc[u.unitType] = (acc[u.unitType] || 0) + remaining
          return acc
        }, {})
      const retreatHeroUnit = battleUnits.find(u => u.side === 'player' && u.isHero && u.heroId === heroId)
      const updatedHeroes = state.heroes.map(h => {
        if (h.id !== heroId) return h
        const newSlots = h.army.slots
          .map(slot => {
            if (!slot.followingHero) return slot
            const remaining = retreatSurvivingSlots[slot.unitType] || 0
            if (remaining > 0) { delete retreatSurvivingSlots[slot.unitType]; return { ...slot, count: remaining } }
            return null
          })
          .filter((s): s is NonNullable<typeof s> => s !== null)
        let newHp = h.hp
        if (retreatHeroUnit) {
          const hpLossRate = 0.2 + Math.random() * 0.2
          newHp = Math.max(1, Math.floor(persistedHeroHp(h, retreatHeroUnit.currentHp) * (1 - hpLossRate)))
        }
        return { ...h, hp: newHp, army: { slots: newSlots } }
      })
      const updatedCastle = {
        ...castle,
        garrison: { slots: survivingDefenders.map(u => ({ unitType: u.unitType, count: u.count, followingHero: false })) },
        wallHp: newWallHp
      }
      set({
        castles: state.castles.map(c => c.id === castleId ? updatedCastle : c),
        heroes: updatedHeroes,
        gamePhase: 'map',
        currentBattleCastleId: null,
        castleBattleMode: null,
        battleRewards: null
      })
      return
    } else {
      // 和局：城堡守军/城墙 HP 同步，英雄部队回写
      const updatedHeroes = state.heroes.map(baseHeroUpdate)
      const updatedCastle = {
        ...castle,
        garrison: { slots: survivingDefenders.map(u => ({ unitType: u.unitType, count: u.count, followingHero: false })) },
        wallHp: newWallHp
      }
      set({
        castles: state.castles.map(c => c.id === castleId ? updatedCastle : c),
        heroes: updatedHeroes,
        gamePhase: 'map',
        currentBattleCastleId: null,
        castleBattleMode: null,
        battleRewards: null
      })
      return
    }
  }
  // ===== 以下保留原有野战结算逻辑（entityId 分支） =====

  const entityId = state.currentBattleEntityId
  const inDungeon = state.currentLayer === 'dungeon' && state.currentDungeonId

  // ===== 敌方英雄野战结算分支 =====
  // 玩家攻击大地图上的非己方英雄时设置 currentBattleEnemyHeroId，此分支负责：
  // - 胜利：移除敌方英雄、给玩家经验、同步势力成员
  // - 失败：玩家英雄阵亡（复用 defeat 流程）
  // - 撤退/和局：双方都保留
  const enemyHeroId = state.currentBattleEnemyHeroId
  if (enemyHeroId) {
    const enemyHero = state.heroes.find(h => h.id === enemyHeroId)
    const battleUnits = useBattleStore.getState().units
    const survivingPlayerSlots = battleUnits
      .filter(u => u.side === 'player' && !u.isHero && u.count > 0)
      .reduce<Record<string, number>>((acc, u) => {
        acc[u.unitType] = (acc[u.unitType] || 0) + u.count
        return acc
      }, {})
    const battleHeroUnit = battleUnits.find(u => u.side === 'player' && u.isHero && u.heroId === state.selectedHero)
    const heroSurvivedHp = battleHeroUnit ? battleHeroUnit.currentHp : 0

    const writePlayerSurvivors = (heroes: typeof state.heroes): typeof state.heroes =>
      heroes.map(h => {
        if (h.id !== state.selectedHero) return h
        const newSlots = h.army.slots.map(slot => {
          if (!slot.followingHero) return slot
          const remaining = survivingPlayerSlots[slot.unitType] || 0
          if (remaining > 0) { delete survivingPlayerSlots[slot.unitType]; return { ...slot, count: remaining } }
          return null
        }).filter((s): s is NonNullable<typeof s> => s !== null)
        Object.entries(survivingPlayerSlots).forEach(([unitType, count]) => {
          if (count > 0) newSlots.push({ unitType, count, followingHero: true })
        })
        return { ...h, hp: persistedHeroHp(h, heroSurvivedHp), army: { slots: newSlots } }
      })

    if (result === 'victory' && enemyHero) {
      // 经验奖励：按敌方英雄等级计算（每级 200 基础经验）
      const expGain = 200 + (enemyHero.level || 1) * 100
      const currentHero = state.heroes.find(h => h.id === state.selectedHero)
      const oldLevel = currentHero?.level || 1
      const oldExp = currentHero?.exp || 0
      const newExp = oldExp + expGain
      const levelUp = newExp >= EXP_FOR_LEVEL(oldLevel)
      const newLevel = levelUp ? oldLevel + 1 : oldLevel

      let updatedHeroes = writePlayerSurvivors(state.heroes)
      updatedHeroes = updatedHeroes.map(h =>
        h.id === state.selectedHero ? applyHeroExperience(h, expGain) : h
      )

      // 移除被击败的敌方英雄
      updatedHeroes = updatedHeroes.filter(h => h.id !== enemyHeroId)

      AudioManager.play('victory')
      set({
        heroes: updatedHeroes,
        factions: synchronizeFactionMembers(state.factions, updatedHeroes, state.castles),
        gamePhase: 'map',
        currentBattleEnemyHeroId: null,
        battleRewards: {
          exp: expGain,
          gold: 0,
          items: [],
          bossKilled: false,
          levelUp,
          newLevel
        }
      })
      ui.toast.success(`击败了敌方英雄 ${enemyHero.name}！获得 ${expGain} 经验`)
      get().checkTasks()
      return
    }

    if (result === 'defeat') {
      // 玩家英雄阵亡（复用 entityId defeat 分支逻辑：移除英雄，幸存部队转最近城堡）
      const heroId = state.selectedHero
      AudioManager.play('defeat')
      const hero = state.heroes.find(h => h.id === heroId)
      const px = hero?.position.x ?? 0
      const py = hero?.position.y ?? 0
      const nearestCastle = state.castles
        .filter(c => c.owner === 'player')
        .sort((a, b) =>
          (Math.abs(a.position.x - px) + Math.abs(a.position.y - py)) -
          (Math.abs(b.position.x - px) + Math.abs(b.position.y - py))
        )[0]
      const surviving = battleUnits.filter(u => u.side === 'player' && !u.isHero && u.count > 0)
      let updatedCastles = state.castles
      if (nearestCastle) {
        const merged = [...nearestCastle.garrison.slots]
        surviving.forEach(u => {
          const idx = merged.findIndex(s => s.unitType === u.unitType)
          if (idx >= 0) merged[idx] = { ...merged[idx], count: merged[idx].count + u.count }
          else merged.push({ unitType: u.unitType, count: u.count, followingHero: false })
        })
        updatedCastles = state.castles.map(c =>
          c.id === nearestCastle.id ? { ...c, garrison: { ...c.garrison, slots: merged } } : c
        )
      }
      if (hero && nearestCastle) set({ showHeroDeathAnimation: true, deathAnimation: { hero, castle: nearestCastle } })
      const remainingHeroes = state.heroes.filter(h => h.id !== heroId)
      const nextHero = remainingHeroes.find(h => h.factionId === 'player' && h.hp > 0)
      set({
        gamePhase: 'map',
        currentBattleEnemyHeroId: null,
        battleRewards: null,
        castles: updatedCastles,
        heroes: remainingHeroes,
        factions: synchronizeFactionMembers(state.factions, remainingHeroes, updatedCastles),
        selectedHero: nextHero ? nextHero.id : null,
      })
      // ★ 罗兰阵亡 → 游戏失败结局
      if (shouldTriggerGameOver(heroId)) {
        triggerGameOver(set, get)
      }
      return
    }

    if (result === 'retreat') {
      // 撤退：玩家英雄与部队受损，敌方英雄保留
      const heroId = state.selectedHero
      AudioManager.play('defeat')
      const retreatSurvivingSlots = battleUnits
        .filter(u => u.side === 'player' && !u.isHero && u.count > 0)
        .reduce<Record<string, number>>((acc, u) => {
          const lossRate = 0.2 + Math.random() * 0.3
          const remaining = Math.floor(u.count * (1 - lossRate))
          acc[u.unitType] = (acc[u.unitType] || 0) + remaining
          return acc
        }, {})
      const retreatHeroUnit = battleUnits.find(u => u.side === 'player' && u.isHero && u.heroId === heroId)
      const updatedHeroes = state.heroes.map(h => {
        if (h.id !== heroId) return h
        const newSlots = h.army.slots
          .map(slot => {
            if (!slot.followingHero) return slot
            const remaining = retreatSurvivingSlots[slot.unitType] || 0
            if (remaining > 0) { delete retreatSurvivingSlots[slot.unitType]; return { ...slot, count: remaining } }
            return null
          })
          .filter((s): s is NonNullable<typeof s> => s !== null)
        let newHp = h.hp
        if (retreatHeroUnit) {
          const hpLossRate = 0.2 + Math.random() * 0.2
          newHp = Math.max(1, Math.floor(persistedHeroHp(h, retreatHeroUnit.currentHp) * (1 - hpLossRate)))
        }
        return { ...h, hp: newHp, army: { slots: newSlots } }
      })
      set({
        heroes: updatedHeroes,
        gamePhase: 'map',
        currentBattleEnemyHeroId: null,
        battleRewards: null
      })
      return
    }

    // 和局：双方都保留，玩家部队按战斗剩余兵力回写
    const updatedHeroesDraw = writePlayerSurvivors(state.heroes)
    set({
      heroes: updatedHeroesDraw,
      gamePhase: 'map',
      currentBattleEnemyHeroId: null,
      battleRewards: null
    })
    return
  }

  if (result === 'victory' && entityId) {
    // 胜利：移除怪物实体，给英雄加经验 + 金币 + 可能掉落装备
    let entity: MapEntity | undefined
    if (inDungeon) {
      const dung = state.dungeons.find(d => d.id === state.currentDungeonId)
      entity = dung?.entities.find(e => e.id === entityId)
    } else {
      entity = state.mapEntities.find(e => e.id === entityId)
    }
    const monsterCount = entity
      ? (entity.type === 'neutral_tribe'
          ? (entity.data.originalArmy || []).reduce((s: number, slot: { count: number }) => s + slot.count, 0)
          : ((entity.data.army || [{ count: entity.data.count || 10 }]).reduce((s: number, slot: { count: number }) => s + slot.count, 0)))
      : 10

    // ===== 战力对比（用于金币/掉落/经验的碾压判定） =====
    const playerHero = state.heroes.find(h => h.id === state.selectedHero)
    const playerPower = playerHero ? calculateHeroPower(playerHero) : 1000
    const monsterPowerVal = entity
      ? (entity.type === 'monster' ? calculateMapEntityPower(entity) : (entity.data.originalArmy || []).reduce((sum: number, slot: { unitType: string; count: number }) => sum + calculateMonsterPower(slot.unitType, slot.count), 0))
      : 100
    const powerRatio = monsterPowerVal / Math.max(1, playerPower)
    // 碾压判定：玩家战力 >= 怪物战力 × 5
    const isCrush = playerPower >= monsterPowerVal * 5

    // ===== 经验奖励 =====
    // 碾压时经验减半（用户要求"金币为 0，其他奖励也减半"）
    const baseExp = entity ? Math.max(100, monsterCount * 10) : 100
    const expGain = playerHero ? applyLuck(playerHero, isCrush ? Math.floor(baseExp / 2) : baseExp) : baseExp

    // ===== 金币奖励 =====
    // 碾压时金币为 0；否则金币 = 怪物战力/10 + 怪物数量 × 随机(5~15)（战力越高的怪金币越多）
    let goldGain: number
    if (isCrush) {
      goldGain = 0
    } else {
      const baseGoldGain = entity ? Math.floor(monsterPowerVal / 10 + monsterCount * (5 + Math.random() * 10)) : 50
      goldGain = playerHero ? applyLuck(playerHero, baseGoldGain) : baseGoldGain
    }

    // 检查是否击杀 Boss（中立部落不算 Boss）
    const unitConfig = entity && entity.type === 'monster' ? UNIT_CONFIGS[entity.data.unitType] : null
    const isBossKill = unitConfig?.isBoss === true && !state.killedBosses.includes(unitConfig.id)
    let newKilledBosses = state.killedBosses
    let newHasEmperorSword = state.hasEmperorSword
    let newStoryFlags = { ...state.storyFlags }
    if (isBossKill) {
      newKilledBosses = [...state.killedBosses, unitConfig.id]
      AudioManager.play('victory')
      const shardByBoss: Record<string, string> = {
        bosslichking: 'iceShard',
        bossreddragon: 'fireShard',
        bossdemonlord: 'abyssShard'
      }
      const shard = shardByBoss[unitConfig.id]
      if (shard) {
        newStoryFlags = { ...newStoryFlags, [shard]: true }
        AudioManager.play('shardCollect')
        ui.toast.success('本源碎片已归入王国秘库，三片集齐后可开启魂渊')
      }
      if (unitConfig.id === 'bossemperorsoul' && !newHasEmperorSword) {
        newStoryFlags = { ...newStoryFlags, emperorSoulDefeated: true }
        ui.toast.success('帝王魂魄已经战败，先完成魂魄抉择，再决定帝王之剑的重铸方式。')
      }
    } else {
      AudioManager.play('victory')
    }

    // ===== 掉落装备 =====
    // 碾压时掉率减半（30% → 15%），其他奖励减半；非碾压时正常掉落
    const droppedItems: { name: string; icon: string }[] = []
    let droppedItem: Item | null = null
    if (isCrush) {
      // 碾压：掉率减半，且不掉落 Boss 装备
      if (!isBossKill && Math.random() < 0.15) {
        droppedItem = rollRandomDrop(false, powerRatio)
      }
    } else {
      droppedItem = rollRandomDrop(isBossKill, powerRatio)
    }
    let newInventoryItem: Item | null = null
    if (droppedItem) {
      newInventoryItem = droppedItem
      const itemIcon = droppedItem.type === 'weapon' ? '⚔️' : droppedItem.type === 'armor' ? '🛡️' : '💍'
      droppedItems.push({ name: droppedItem.name, icon: itemIcon })
    }

    // 计算升级
    const currentHero = state.heroes.find(h => h.id === state.selectedHero)
    const oldLevel = currentHero?.level || 1
    const oldExp = currentHero?.exp || 0
    const newExp = oldExp + expGain
    const levelUp = newExp >= EXP_FOR_LEVEL(oldLevel)
    const newLevel = levelUp ? oldLevel + 1 : oldLevel

    const rewards = {
      exp: expGain,
      gold: goldGain,
      items: droppedItems,
      bossKilled: isBossKill,
      levelUp,
      newLevel
    }

    // 从 battleStore 读取玩家方存活单位，按 unitType 合并 count 写回英雄军队
    // 战斗中损失的兵力真实损失，不会自动恢复
    // 注意：排除 isHero 英雄单位，英雄作为独立单位参战，不写回军队 slots
    const battleUnits = useBattleStore.getState().units
    const survivingSlots = battleUnits
      .filter(u => u.side === 'player' && !u.isHero && u.count > 0)
      .reduce<Record<string, number>>((acc, u) => {
        acc[u.unitType] = (acc[u.unitType] || 0) + u.count
        return acc
      }, {})

    // 同步英雄战斗剩余血量到地图（英雄在战斗中受到的真实伤害）
    const battleHeroUnit = battleUnits.find(u => u.side === 'player' && u.isHero && u.heroId === state.selectedHero)
    const heroSurvivedHp = battleHeroUnit ? battleHeroUnit.currentHp : 0

    let updatedHeroes = state.heroes.map(h => {
      if (h.id === state.selectedHero) {
        // 只回写跟随英雄参战的 slot；非参战 slot（如驻军）保持原样
        const newSlots = h.army.slots.map(slot => {
          if (!slot.followingHero) return slot
          const remaining = survivingSlots[slot.unitType] || 0
          if (remaining > 0) {
            delete survivingSlots[slot.unitType]
            return { ...slot, count: remaining }
          }
          // 该类型在战斗中已全灭 → 从军队移除
          return null
        }).filter((s): s is NonNullable<typeof s> => s !== null)

        // battleStore 中残留的、原 hero.army 没有的 unitType（理论上不会出现，兜底处理）
        Object.entries(survivingSlots).forEach(([unitType, count]) => {
          if (count > 0) {
            newSlots.push({ unitType, count, followingHero: true })
          }
        })

        const updated = {
          ...applyHeroExperience(h, expGain),
          hp: persistedHeroHp(h, heroSurvivedHp),
          army: { slots: newSlots }
        }
        if (newInventoryItem) {
          updated.inventory = [...(updated.inventory || []), newInventoryItem]
        }
        return updated
      }
      return h
    })

    if (state.hasEmperorSword && state.storyFlags.soulPurified) {
      updatedHeroes = updatedHeroes.map(hero => hero.factionId === 'player'
        ? { ...hero, hp: Math.min(hero.maxHp, hero.hp + Math.max(10, Math.floor(hero.maxHp * 0.15))) }
        : hero)
    }
    if (unitConfig?.id === 'bossreddragon' && state.storyFlags.enemy_1_recruitable) {
      updatedHeroes = updatedHeroes.map(hero => {
        if (hero.id !== state.selectedHero) return hero
        const count = Math.min(3, Math.max(0, getHeroArmyCapacity(hero) - getHeroArmyCount(hero)))
        if (count <= 0) return hero
        const existing = hero.army.slots.find(slot => slot.unitType === 'ShadowKnight')
        const slots = existing
          ? hero.army.slots.map(slot => slot.unitType === 'ShadowKnight' ? { ...slot, count: slot.count + count } : slot)
          : [...hero.army.slots, { unitType: 'ShadowKnight', count, followingHero: true }]
        return { ...hero, army: { slots } }
      })
    }
    if (unitConfig?.id === 'bosslichking' && state.storyFlags.p1_freePromise) newStoryFlags.lichFreed = true
    if (unitConfig?.id === 'bossemperorsoul') updatedHeroes = appendRegentHero(state, updatedHeroes)

    const newResources = { ...state.resources, gold: state.resources.gold + goldGain }
    let newMainMapEntities = state.mapEntities.filter(mapEntity => mapEntity.id !== entityId)
    if (entity?.data.storyEncounter === 'foreign_invasion') {
      const wave = Number(entity.data.foreignWave || 1)
      if (wave < 3) {
        newStoryFlags.foreign_invasion_wave = wave + 1
        newMainMapEntities = appendForeignInvasionWave({ ...state, mapEntities: newMainMapEntities }, wave + 1)
        ui.toast.success(`异界远征军第 ${wave} 波已被击退，第 ${wave + 1} 波正在南方登陆！`)
      } else {
        newStoryFlags.foreign_faction_defeated = true
        ui.toast.success('异界远征军三波攻势全部瓦解！大陆守住了最后一道海岸。')
      }
    }

    // 中立部落战斗胜利：部落成为玩家附属地（不删除实体，转交所有权）
    const isNeutralTribe = entity?.type === 'neutral_tribe'
    if (isNeutralTribe && !inDungeon) {
      const newMapEntities = state.mapEntities.map(e => {
        if (e.id !== entityId) return e
        return {
          ...e,
          data: {
            ...e.data,
            ownerFactionId: 'player',
            originalArmy: [],          // 原始部队被消灭
            favor: 100                 // 归顺
          }
        }
      })
      set({
        mapEntities: newMapEntities,
        heroes: updatedHeroes,
        resources: newResources,
        gamePhase: 'map',
        currentBattleEntityId: null,
        killedBosses: newKilledBosses,
        hasEmperorSword: newHasEmperorSword,
        storyFlags: newStoryFlags,
        battleRewards: {
          ...rewards,
          bossKilled: false  // 部落归顺不算 Boss 击杀
        }
      })
      ui.toast.success(`🎉 ${entity?.data.name} 已被攻陷，归顺成为你的附属地！每回合将朝贡资源。`)
      get().checkTasks()
      return
    }

    if (inDungeon) {
      const newDungeons = state.dungeons.map(d =>
        d.id === state.currentDungeonId
          ? { ...d, entities: d.entities.filter(e => e.id !== entityId) }
          : d
      )
      set({
        dungeons: newDungeons,
        heroes: updatedHeroes,
        factions: synchronizeFactionMembers(state.factions, updatedHeroes, state.castles),
        resources: newResources,
        gamePhase: 'map',
        currentBattleEntityId: null,
        killedBosses: newKilledBosses,
        hasEmperorSword: newHasEmperorSword,
        storyFlags: newStoryFlags,
        monstersKilled: state.monstersKilled + 1,
        battleRewards: rewards
      })
    } else {
      set({
        mapEntities: newMainMapEntities,
        heroes: updatedHeroes,
        factions: synchronizeFactionMembers(state.factions, updatedHeroes, state.castles),
        resources: newResources,
        gamePhase: 'map',
        currentBattleEntityId: null,
        killedBosses: newKilledBosses,
        hasEmperorSword: newHasEmperorSword,
        storyFlags: newStoryFlags,
        monstersKilled: state.monstersKilled + 1,
        battleRewards: rewards
      })
    }
    get().checkTasks()
  } else if (result === 'defeat') {
    // 英雄阵亡导致失败：移除英雄，幸存部队转移至最近城堡（同 checkHeroDeath 逻辑）
    const heroId = state.selectedHero
    AudioManager.play('defeat')
    const hero = state.heroes.find(h => h.id === heroId)
    const px = hero?.position.x ?? 0
    const py = hero?.position.y ?? 0
    const nearestCastle = state.castles
      .filter(c => c.owner === 'player')
      .sort((a, b) =>
        (Math.abs(a.position.x - px) + Math.abs(a.position.y - py)) -
        (Math.abs(b.position.x - px) + Math.abs(b.position.y - py))
      )[0]
    // 战斗中幸存的玩家非英雄单位全部转移至最近城堡驻军
    const battleUnits = useBattleStore.getState().units
    const surviving = battleUnits.filter(u => u.side === 'player' && !u.isHero && u.count > 0)
    let updatedCastles = state.castles
    if (nearestCastle) {
      const merged = [...nearestCastle.garrison.slots]
      surviving.forEach(u => {
        const idx = merged.findIndex(s => s.unitType === u.unitType)
        if (idx >= 0) merged[idx] = { ...merged[idx], count: merged[idx].count + u.count }
        else merged.push({ unitType: u.unitType, count: u.count, followingHero: false })
      })
      updatedCastles = state.castles.map(c =>
        c.id === nearestCastle.id ? { ...c, garrison: { ...c.garrison, slots: merged } } : c
      )
    }
    // 触发英雄阵亡动画（保存快照：英雄即将从 heroes 移除，组件无法反查）
    if (hero && nearestCastle) {
      set({ showHeroDeathAnimation: true, deathAnimation: { hero, castle: nearestCastle } })
    }
    // 从地图移除英雄，自动选择下一个玩家英雄
    const remainingHeroes = state.heroes.filter(h => h.id !== heroId)
    const nextHero = remainingHeroes.find(h => h.factionId === 'player' && h.hp > 0)
    // 从地图移除英雄
    set({
      gamePhase: 'map',
      currentBattleEntityId: null,
      battleRewards: null,
      castles: updatedCastles,
      heroes: remainingHeroes,
      factions: synchronizeFactionMembers(state.factions, remainingHeroes, updatedCastles),
      selectedHero: nextHero ? nextHero.id : null,
    })
    // ★ 罗兰阵亡 或 Boss 战失败 → 游戏失败结局
    if (shouldTriggerGameOver(heroId)) {
      triggerGameOver(set, get)
    }
  } else if (result === 'retreat') {
    // 撤退：英雄存活但受损，随机损失一部分士兵和英雄血量，不溃退城堡
    const heroId = state.selectedHero
    AudioManager.play('defeat')
    const battleUnits = useBattleStore.getState().units
    // 战斗中幸存的玩家非英雄单位（撤退时随机损失 20%-50%）
    const survivingSlots = battleUnits
      .filter(u => u.side === 'player' && !u.isHero && u.count > 0)
      .reduce<Record<string, number>>((acc, u) => {
        // 每种兵种随机损失 20%-50%
        const lossRate = 0.2 + Math.random() * 0.3
        const remaining = Math.floor(u.count * (1 - lossRate))
        acc[u.unitType] = (acc[u.unitType] || 0) + remaining
        return acc
      }, {})
    // 英雄血量随机损失 20%-40%（不低于 1）
    const retreatHeroUnit = battleUnits.find(u => u.side === 'player' && u.isHero && u.heroId === heroId)
    const updatedHeroes = state.heroes.map(h => {
      if (h.id !== heroId) return h
      const newSlots = h.army.slots
        .map(slot => {
          if (!slot.followingHero) return slot
          const remaining = survivingSlots[slot.unitType] || 0
          if (remaining > 0) {
            delete survivingSlots[slot.unitType]
            return { ...slot, count: remaining }
          }
          return null
        })
        .filter((s): s is NonNullable<typeof s> => s !== null)
      // 英雄血量受损
      let newHp = h.hp
      if (retreatHeroUnit) {
        const hpLossRate = 0.2 + Math.random() * 0.2
        newHp = Math.max(1, Math.floor(persistedHeroHp(h, retreatHeroUnit.currentHp) * (1 - hpLossRate)))
      }
      return { ...h, hp: newHp, army: { slots: newSlots } }
    })
    set({ gamePhase: 'map', currentBattleEntityId: null, battleRewards: null, heroes: updatedHeroes })
  } else if (result === 'victory' && !entityId) {
    // 胜利但 entityId 已为 null（重复调用/无目标实体）：仅切回地图，不重复处理
    set({ gamePhase: 'map', currentBattleEntityId: null })
  } else {
    // 和局：怪物保留，英雄返回；部队按战斗剩余兵力回写
    const heroIdDraw = state.selectedHero
    const battleUnitsDraw = useBattleStore.getState().units
    // 排除 isHero 英雄单位，避免英雄被写回军队 slots
    const survivingSlotsDraw = battleUnitsDraw
      .filter(u => u.side === 'player' && !u.isHero && u.count > 0)
      .reduce<Record<string, number>>((acc, u) => {
        acc[u.unitType] = (acc[u.unitType] || 0) + u.count
        return acc
      }, {})
    // 同步英雄战斗剩余血量
    const drawHeroUnit = battleUnitsDraw.find(u => u.side === 'player' && u.isHero && u.heroId === heroIdDraw)
    const drawHeroHp = drawHeroUnit ? drawHeroUnit.currentHp : 0
    const updatedHeroesDraw = state.heroes.map(h => {
      if (h.id !== heroIdDraw) return h
      const newSlots = h.army.slots
        .map(slot => {
          if (!slot.followingHero) return slot
          const remaining = survivingSlotsDraw[slot.unitType] || 0
          if (remaining > 0) {
            delete survivingSlotsDraw[slot.unitType]
            return { ...slot, count: remaining }
          }
          return null
        })
        .filter((s): s is NonNullable<typeof s> => s !== null)
      return { ...h, hp: persistedHeroHp(h, drawHeroHp), army: { slots: newSlots } }
    })
    set({ gamePhase: 'map', currentBattleEntityId: null, battleRewards: null, heroes: updatedHeroesDraw })
  }
}
