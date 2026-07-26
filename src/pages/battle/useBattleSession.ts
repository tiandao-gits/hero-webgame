import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { calculateEquipmentBonuses } from '../../game/config/items'
import { UNIT_CONFIGS } from '../../game/config/units'
import { useBattleStore } from '../../stores/battleStore'
import { useGameStore } from '../../stores/gameStore'
import { BattleRegion, Position } from '../../types/game'
import { deriveBattleRegion as deriveRegionFromWorld } from '../../game/utils/battleEnvironmentRules'

function deriveBattleRegion(position: Position): BattleRegion {
  const state = useGameStore.getState()
  return deriveRegionFromWorld(state.currentLayer, state.currentDungeonId, state.terrain, position)
}

export function useBattleSession() {
  const navigate = useNavigate()
  const [returningToMap, setReturningToMap] = useState(false)
  const battlePhase = useBattleStore(state => state.battlePhase)
  const result = useBattleStore(state => state.result)
  const initBattle = useBattleStore(state => state.initBattle)
  const finishBattle = useGameStore(state => state.finishBattle)
  const clearBattleRewards = useGameStore(state => state.clearBattleRewards)

  useEffect(() => {
    const state = useGameStore.getState()
    const hero = state.heroes.find(candidate => candidate.id === state.selectedHero)
    // 路由守卫：无有效战斗上下文时不初始化战斗。
    // 覆盖：刷新页面（store 无持久化，heroes 为空）、直接输入 /battle、
    // 战斗结算后浏览器前进/后退残留。否则玩家会被困在空战斗页（无任何出口），
    // 或被初始化一场无来源的幻影战斗。
    const hasBattleContext = Boolean(state.currentBattleEntityId || state.currentBattleCastleId || state.currentBattleEnemyHeroId)
    if (!hero || state.gamePhase !== 'battle' || !hasBattleContext) {
      if (state.gamePhase === 'battle') {
        // gamePhase 卡在 battle 会让 GamePage 把用户弹回本路由，先解开死循环
        useGameStore.setState({ gamePhase: 'map' })
      }
      navigate(state.heroes.length > 0 ? '/game' : '/', { replace: true })
      return
    }
    // 清理上一场战斗的残留（浏览器后退绕过 exitBattle 时会留下 battlePhase:'result'），
    // 防止下方 finish effect 在挂载首轮用旧 result 对新战斗重复结算。
    useBattleStore.setState({ battlePhase: 'deploy', result: null })

    const playerArmy = hero.army.slots.filter(slot => slot.followingHero)
    const equipment = calculateEquipmentBonuses(hero.equipment)
    const playerHero = {
      id: hero.id,
      name: hero.name,
      level: hero.level,
      // 装备只提高战斗生命上限，不能在每次开战时免费恢复当前血量。
      hp: Math.min(hero.hp, hero.maxHp + equipment.hp),
      maxHp: hero.maxHp + equipment.hp,
      attack: hero.attributes.attack + equipment.attack,
      defense: hero.attributes.defense + equipment.defense,
      speed: 8 + equipment.speed,
      mana: hero.mana + equipment.mana,
      maxMana: hero.maxMana + equipment.mana,
      critRate: equipment.critRate,
      critDamage: equipment.critDamage,
      lifeSteal: equipment.lifeSteal,
      skills: hero.skills,
      troopAttackBonuses: hero.troopAttackBonuses
    }

    const castle = state.currentBattleCastleId
      ? state.castles.find(candidate => candidate.id === state.currentBattleCastleId)
      : null
    if (castle) {
      const enemyArmy = castle.garrison.slots
        .filter(slot => slot.count > 0)
        .map(slot => ({ unitType: slot.unitType, count: slot.count }))
      const fallbackArmy = enemyArmy.length ? enemyArmy : [{ unitType: 'pikeman', count: 5 }]
      initBattle(state.castleBattleMode === 'raid'
        ? {
            playerArmy, enemyArmy: fallbackArmy, playerHero, enemyHero: null,
            battleType: 'field', region: deriveBattleRegion(hero.position)
          }
        : {
            playerArmy, enemyArmy: fallbackArmy, playerHero, enemyHero: null,
            battleType: 'siege', defenderSide: 'enemy', castle
          })
      return
    }

    // ===== 敌方英雄野战：从 currentBattleEnemyHeroId 派生敌方英雄 + 军队 =====
    if (state.currentBattleEnemyHeroId) {
      const enemyHeroData = state.heroes.find(h => h.id === state.currentBattleEnemyHeroId)
      if (!enemyHeroData) {
        // 敌方英雄已不存在：回退到地图（可能已被其它流程清理）
        useGameStore.setState({ gamePhase: 'map', currentBattleEnemyHeroId: null })
        navigate('/game', { replace: true })
        return
      }
      const enemyArmy = enemyHeroData.army.slots
        .filter(slot => slot.followingHero && slot.count > 0)
        .map(slot => ({ unitType: slot.unitType, count: slot.count }))
      const enemyHero = {
        id: enemyHeroData.id,
        name: enemyHeroData.name,
        level: enemyHeroData.level,
        hp: enemyHeroData.hp,
        maxHp: enemyHeroData.maxHp,
        attack: enemyHeroData.attributes.attack,
        defense: enemyHeroData.attributes.defense,
        speed: 8,
        mana: enemyHeroData.mana,
        maxMana: enemyHeroData.maxMana,
        critRate: 0,
        critDamage: 1.5,
        skills: enemyHeroData.skills || [],
        troopAttackBonuses: enemyHeroData.troopAttackBonuses
      }
      initBattle({
        playerArmy,
        enemyArmy: enemyArmy.length ? enemyArmy : [{ unitType: 'pikeman', count: 3 }],
        playerHero,
        enemyHero,
        battleType: 'field',
        region: deriveBattleRegion(hero.position)
      })
      return
    }

    const activeEntities = state.currentLayer === 'dungeon' && state.currentDungeonId
      ? state.dungeons.find(dungeon => dungeon.id === state.currentDungeonId)?.entities || []
      : state.mapEntities
    const entity = activeEntities.find(candidate => candidate.id === state.currentBattleEntityId)
    if (!entity) {
      // 战斗目标实体不存在（可能已在前置流程中被移除）：不初始化幻影战斗，回退到地图
      useGameStore.setState({ gamePhase: 'map', currentBattleEntityId: null })
      navigate('/game', { replace: true })
      return
    }
    let enemyArmy: { unitType: string; count: number; currentHp?: number }[]
    if (entity.type === 'neutral_tribe') {
      enemyArmy = (entity.data.originalArmy || []).filter((slot: { count: number }) => slot.count > 0)
      if (!enemyArmy.length) enemyArmy = [{ unitType: 'pikeman', count: 5 }]
    } else {
      enemyArmy = (entity.data.army || [{ unitType: entity.data.unitType, count: entity.data.count }])
        .filter((slot: { count: number }) => slot.count > 0)
    }
    const bossUnitTypes = enemyArmy
      .filter(slot => UNIT_CONFIGS[slot.unitType]?.isBoss)
      .map(slot => slot.unitType)
    const bossId = bossUnitTypes.length ? UNIT_CONFIGS[bossUnitTypes[0]]?.id : undefined
    const narrativeMultiplier = bossId === 'bosslichking'
      ? Number(state.storyFlags.lichBossHpMultiplier || 1)
      : bossId === 'bossreddragon'
        ? Number(state.storyFlags.dragonBossHpMultiplier || 1)
        : bossId === 'bossdemonlord'
          ? Number(state.storyFlags.demonBossHpMultiplier || 1)
          : bossId === 'bossemperorsoul'
            ? Number(state.storyFlags.emperorBossHpMultiplier || 1)
            : 1
    const weaknessMultiplier = state.storyFlags.knowsBossWeakness ? 0.95 : 1
    const sealMultiplier = bossId === 'bossreddragon' && state.storyFlags.sealBookFound ? 0.9 : 1
    const bossHpMultiplier = narrativeMultiplier * weaknessMultiplier * sealMultiplier
    initBattle({
      playerArmy,
      enemyArmy,
      playerHero,
      enemyHero: null,
      bossUnitTypes: bossUnitTypes.length ? bossUnitTypes : undefined,
      bossHpMultiplier,
      skipBossFirstTurn: bossId === 'bossemperorsoul' && Boolean(state.storyFlags.emperorSkipFirstTurn),
      battleType: 'field',
      region: deriveBattleRegion(hero.position)
    })
  }, [initBattle, navigate])

  const hasFinished = useRef(false)
  useEffect(() => {
    // 读取实时状态而非渲染闭包值：挂载首轮 init effect 可能刚清掉上一场残留的
    // result/battlePhase，但本 effect 的闭包仍持旧值，直接信闭包会重复结算。
    const live = useBattleStore.getState()
    if (live.battlePhase === 'result' && live.result && !hasFinished.current) {
      hasFinished.current = true
      finishBattle(live.result)
    }
  }, [battlePhase, finishBattle, result])

  const exitBattle = () => {
    if (returningToMap) return
    setReturningToMap(true)
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        clearBattleRewards()
        useBattleStore.setState({
          battlePhase: 'deploy', result: null, units: [], turnOrder: [], selectedUnit: null,
          logs: [], aiThinking: false, pendingActiveSkill: null, playerStalemateRounds: 0,
          showBattleBackpack: false
        })
        navigate('/game', { replace: true, state: { fromBattle: true } })
      })
    })
  }

  return { returningToMap, exitBattle }
}
