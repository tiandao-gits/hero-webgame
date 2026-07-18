import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { calculateEquipmentBonuses } from '../../game/config/items'
import { UNIT_CONFIGS } from '../../game/config/units'
import { useBattleStore } from '../../stores/battleStore'
import { useGameStore } from '../../stores/gameStore'
import { BattleRegion, Position } from '../../types/game'

function deriveBattleRegion(position: Position): BattleRegion {
  const terrain = useGameStore.getState().terrain
  const terrainType = terrain?.[position.y]?.[position.x] || 'grass'
  const regions: Record<string, BattleRegion> = {
    grass: 'grass', forest: 'forest', valley: 'grass', desert: 'desert', snow: 'snow',
    mountain: 'mountain', stone: 'mountain', cave: 'cave', crypt: 'crypt'
  }
  return regions[terrainType] || 'grass'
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
    if (!hero) return

    const playerArmy = hero.army.slots.filter(slot => slot.followingHero)
    const equipment = calculateEquipmentBonuses(hero.equipment)
    const playerHero = {
      id: hero.id,
      name: hero.name,
      level: hero.level,
      hp: hero.hp + equipment.hp,
      maxHp: hero.maxHp + equipment.hp,
      attack: hero.attributes.attack + equipment.attack,
      defense: hero.attributes.defense + equipment.defense,
      speed: 8 + equipment.speed,
      mana: hero.mana + equipment.mana,
      maxMana: hero.maxMana + equipment.mana,
      critRate: equipment.critRate,
      critDamage: equipment.critDamage,
      skills: hero.skills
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

    const activeEntities = state.currentLayer === 'dungeon' && state.currentDungeonId
      ? state.dungeons.find(dungeon => dungeon.id === state.currentDungeonId)?.entities || []
      : state.mapEntities
    const entity = activeEntities.find(candidate => candidate.id === state.currentBattleEntityId)
    let enemyArmy: { unitType: string; count: number }[]
    if (entity?.type === 'neutral_tribe') {
      enemyArmy = (entity.data.originalArmy || []).filter((slot: { count: number }) => slot.count > 0)
      if (!enemyArmy.length) enemyArmy = [{ unitType: 'pikeman', count: 5 }]
    } else if (entity) {
      enemyArmy = (entity.data.army || [{ unitType: entity.data.unitType, count: entity.data.count }])
        .filter((slot: { count: number }) => slot.count > 0)
    } else {
      enemyArmy = [
        { unitType: 'Goblin', count: 15 },
        { unitType: 'Orc', count: 8 },
        { unitType: 'Wolf', count: 10 }
      ]
    }
    const bossUnitTypes = enemyArmy
      .filter(slot => UNIT_CONFIGS[slot.unitType]?.isBoss)
      .map(slot => slot.unitType)
    initBattle({
      playerArmy,
      enemyArmy,
      playerHero,
      enemyHero: null,
      bossUnitTypes: bossUnitTypes.length ? bossUnitTypes : undefined,
      battleType: 'field',
      region: deriveBattleRegion(hero.position)
    })
  }, [initBattle])

  const hasFinished = useRef(false)
  useEffect(() => {
    if (battlePhase === 'result' && result && !hasFinished.current) {
      hasFinished.current = true
      finishBattle(result)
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
