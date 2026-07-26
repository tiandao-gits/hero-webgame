import type { StoreApi } from 'zustand'
import type { BattleUnit } from '../../types/game'
import { AudioManager } from '../../game/audio/AudioManager'
import { getActiveSkillDamageFormula, getActiveSkillRawDamage, SKILL_CONFIGS } from '../../game/config/skills'
import { manhattan } from '../../game/ai/battle/rules'
import {
  getHpAfterActiveSkillDamage,
  HERO_ACTIVE_SKILL_RANGE,
  isActiveSkillTargetInRange
} from '../../game/ai/battle/activeSkillRules'
import { checkBossEnrage } from './bossRules'
import { checkSiegeWinCondition } from './battlefieldRules'
import { makeBattleLog as makeLog } from './battleLog'
import { getRemainingStackCount } from './unitFactory'
import { ui } from '../uiStore'
import { useGameStore } from '../gameStore'
import type { BattleState } from '../battleStore'

type SkillActionKeys =
  | 'castActiveSkill'
  | 'beginActiveSkillTargeting'
  | 'cancelActiveSkillTargeting'
  | 'setShowBattleBackpack'
  | 'usePotionInBattle'

type SetBattleState = StoreApi<BattleState>['setState']
type GetBattleState = StoreApi<BattleState>['getState']

export function createSkillActions(
  set: SetBattleState,
  get: GetBattleState
): Pick<BattleState, SkillActionKeys> {
  return {
    // 英雄施放主动技能：按 skillId 查表，支持 single/aoe/chain/heal 四种 castType
    castActiveSkill: (heroUnitId, skillId, targetId) => {
      const state = get()
      if (state.battlePhase !== 'combat') return  // 战斗已结束，拒绝操作
      // 回合归属校验：仅当前行动单位可施放主动技能（同 moveUnit）
      if (state.turnOrder[state.currentTurnIndex] !== heroUnitId) return
      const hero = state.units.find(u => u.id === heroUnitId)
      const target = state.units.find(u => u.id === targetId)
      if (!hero || !hero.isHero || hero.hasAttacked) return
      const config = SKILL_CONFIGS[skillId]
      if (!config || config.type !== 'active') return
  
      // 校验英雄已学习该技能并取得 level
      const heroSkill = (hero.heroSkills || []).find(s => s.id === skillId)
      if (!heroSkill || heroSkill.level < 1) return
      const level = heroSkill.level
  
      // 法力 / CD 校验
      const manaCost = config.manaCost || 0
      if ((hero.mana || 0) < manaCost) return
      if (hero.skillCooldowns?.[skillId] && hero.skillCooldowns[skillId] > 0) return
  
      // 目标合法性
      if (!target) return
      if (config.targetType === 'enemy' && target.side === hero.side) return
      if (config.targetType === 'ally' && target.side !== hero.side) return
      if (!isActiveSkillTargetInRange(hero, target)) {
        ui.toast.error(`技能目标必须位于 ${HERO_ACTIVE_SKILL_RANGE} 格以内`)
        return
      }
  
      const newLogs = [...state.logs]
      newLogs.push(makeLog(`${hero.side === 'player' ? '我方' : '敌方'}英雄施放了【${config.name}】！`, hero.side))
  
      let killedCount = 0
      let totalDamage = 0
      let totalHeal = 0
  
      // ===== 计算受影响单位集合 =====
      // affectedIds: 受伤害或治疗的单位 id 集合；dmgMap: id → 伤害值；healMap: id → 治疗值
      const dmgMap = new Map<string, number>()
      const healMap = new Map<string, number>()
  
      if (config.castType === 'single') {
        const baseDmg = getActiveSkillRawDamage(config, level, hero.attack)
        dmgMap.set(target.id, baseDmg)
      } else if (config.castType === 'aoe') {
        // 冰霜新星：目标及曼哈顿≤1 的所有敌方单位
        const baseDmg = getActiveSkillRawDamage(config, level, hero.attack)
        const aoeTargets = state.units.filter(u =>
          u.side !== hero.side && manhattan(u.position, target.position) <= 1
        )
        aoeTargets.forEach(u => dmgMap.set(u.id, baseDmg))
      } else if (config.castType === 'chain') {
        const maxJumps = 3 + level
        const baseDmg = getActiveSkillRawDamage(config, level, hero.attack)
        const chainDecay = getActiveSkillDamageFormula(config, level)?.chainDecay ?? 1
        const hitIds = new Set<string>()
        let current = target
        for (let i = 0; i < maxJumps; i++) {
          if (!current || hitIds.has(current.id)) break
          hitIds.add(current.id)
          const dmg = Math.floor(baseDmg * Math.pow(chainDecay, i))
          dmgMap.set(current.id, dmg)
          // 找下一个最近的未命中敌方单位（距离 ≤2）
          const next = state.units
            .filter(u =>
              u.side !== hero.side &&
              !hitIds.has(u.id) &&
              u.currentHp > 0 &&
              manhattan(u.position, current.position) <= 2
            )
            .sort((a, b) => manhattan(a.position, current.position) - manhattan(b.position, current.position))[0]
          current = next || null
        }
      } else if (config.castType === 'heal') {
        // 治疗术：恢复 hero.maxMana × (1 + lv×0.3) HP
        const healAmount = Math.floor((hero.maxMana || 0) * (1.5 + level * 0.5))
        healMap.set(target.id, healAmount)
      }
  
      // ===== 应用伤害/治疗到 units =====
      let newUnits = state.units.map(u => {
        if (u.id === heroUnitId) {
          // 英雄消耗法力、置 CD、本回合不能再行动
          const newCds: Record<string, number> = { ...(u.skillCooldowns || {}) }
          newCds[skillId] = config.cd || 0
          return {
            ...u,
            hasAttacked: true,
            hasMoved: true,
            mana: Math.max(0, (u.mana || 0) - manaCost),
            skillCooldowns: newCds
          }
        }
        const dmg = dmgMap.get(u.id)
        if (dmg !== undefined) {
          const reduction = u.defense / (u.defense + 20)
          const actualDmg = Math.floor(dmg * (1 - reduction))
          const newHp = getHpAfterActiveSkillDamage(u, actualDmg)
          totalDamage += u.currentHp - newHp
          const dead = newHp <= 0
          if (dead) killedCount++
          const cnt = getRemainingStackCount(u, newHp)
          return { ...u, currentHp: Math.max(0, newHp), count: cnt }
        }
        const heal = healMap.get(u.id)
        if (heal !== undefined) {
          const cap = u.maxHp
          const newHp = Math.min(cap, u.currentHp + heal)
          totalHeal += (newHp - u.currentHp)
          return { ...u, currentHp: newHp }
        }
        return u
      })
  
      // 写入效果日志
      if (config.castType === 'heal') {
        newLogs.push(makeLog(`${config.name}恢复 ${totalHeal} 生命`, hero.side))
      } else {
        newLogs.push(makeLog(
          `${config.name}造成共 ${totalDamage} 伤害${killedCount > 0 ? `，消灭 ${killedCount} 个单位` : ''}`,
          hero.side
        ))
      }
  
      newUnits = newUnits.filter(u => u.count > 0)
  
      // ===== Boss 狂暴检查（技能伤害也可能触发） =====
      newUnits = checkBossEnrage(newUnits, newLogs)
  
      AudioManager.play('attack')
  
      set({ units: newUnits, logs: newLogs.slice(-30), pendingActiveSkill: null })
  
      // 检查英雄阵亡
      const playerHeroDead = !newUnits.some(u => u.side === 'player' && u.isHero) && state.units.some(u => u.side === 'player' && u.isHero)
      const enemyHeroDead = !newUnits.some(u => u.side === 'enemy' && u.isHero) && state.units.some(u => u.side === 'enemy' && u.isHero)
      const playerUnits = newUnits.filter(u => u.side === 'player')
      const enemyUnits = newUnits.filter(u => u.side === 'enemy')
      // ===== 攻城战特殊胜负判定 =====
      if (state.battleType === 'siege') {
        const siegeResult = checkSiegeWinCondition(newUnits, state.siegeStructures, state.defenderSide)
        if (siegeResult === 'attacker_win') { get().endBattle('victory'); return }
        if (siegeResult === 'defender_win') { get().endBattle('defeat'); return }
      } else {
        // 野战：先检查敌方是否全灭（优先判定胜利）
        if (enemyUnits.length === 0 || enemyHeroDead) {
          get().endBattle('victory')
          return
        }
        if (playerUnits.length === 0) {
          get().endBattle('defeat')
          return
        }
        if (playerHeroDead) {
          newLogs.push(makeLog('英雄阵亡，战斗失败。幸存部队将在结算后撤回城堡。', 'system'))
          set({ logs: newLogs.slice(-30), pendingActiveSkill: null })
          get().endBattle('defeat')
          return
        }
      }
  
      setTimeout(() => get().endUnitTurn(), 400)
    },
  
    // 玩家开始主动技能目标选择：校验条件并计算合法目标
    beginActiveSkillTargeting: (heroUnitId, skillId) => {
      const state = get()
      if (state.battlePhase !== 'combat') return
      const hero = state.units.find(u => u.id === heroUnitId)
      if (!hero || !hero.isHero || hero.hasAttacked) return
      const config = SKILL_CONFIGS[skillId]
      if (!config || config.type !== 'active') return
  
      if ((hero.mana || 0) < (config.manaCost || 0)) {
        ui.toast.error('法力不足')
        return
      }
      if (hero.skillCooldowns?.[skillId] && hero.skillCooldowns[skillId] > 0) {
        ui.toast.error(`技能冷却中（剩余 ${hero.skillCooldowns[skillId]} 回合）`)
        return
      }
  
      // 计算合法目标：所有主动技能的首个目标统一限制在 6 格以内。
      const validTargetIds = state.units
        .filter(u => {
          if (u.currentHp <= 0 || u.count <= 0) return false
          if (config.targetType === 'enemy' && u.side === hero.side) return false
          if (config.targetType === 'ally' && u.side !== hero.side) return false
          if (!isActiveSkillTargetInRange(hero, u)) return false
          return true
        })
        .map(u => u.id)
  
      if (validTargetIds.length === 0) {
        ui.toast.error('没有合法目标')
        return
      }
  
      set({
        pendingActiveSkill: { skillId, casterId: heroUnitId, validTargetIds },
        // 清除移动/攻击高亮，避免冲突
        movableTiles: [],
        attackRangeTiles: [],
        attackableTargetIds: []
      })
    },
  
    // 取消主动技能目标选择
    cancelActiveSkillTargeting: () => {
      set({ pendingActiveSkill: null })
      // 重新计算当前单位行动范围
      get().computeRangeForCurrent()
    },
  
    // 切换战斗背包面板显示
    setShowBattleBackpack: (show) => {
      set({ showBattleBackpack: show })
    },
  
    // 战斗中使用药水：对 BattleUnit 应用效果 + 从 gameStore 英雄身上消耗药水
    // 注意：HP 通过 finishBattle 同步回 hero.hp；mana 不被同步，需直接更新 gameStore 英雄
    usePotionInBattle: (heroUnitId, potionId) => {
      const state = get()
      if (state.battlePhase !== 'combat') return
      const unit = state.units.find(u => u.id === heroUnitId)
      if (!unit || !unit.isHero || !unit.heroId) return
      if (unit.currentHp <= 0) return
  
      // 从 gameStore 查找药水
      const gameState = useGameStore.getState()
      const hero = gameState.heroes.find(h => h.id === unit.heroId)
      if (!hero) return
      const potion = hero.potions.find(p => p.id === potionId)
      if (!potion) return
      if (potion.type === 'town_portal') {
        ui.toast.warning('回城卷轴只能在大地图使用')
        return
      }
  
      // 1. 应用效果到 BattleUnit（立即生效）
      let updatedUnit: BattleUnit = { ...unit }
      let weakenEnemies = false
      const newLogs = [...state.logs]
      switch (potion.type) {
        case 'heal_hp': {
          const before = updatedUnit.currentHp
          updatedUnit.currentHp = Math.min(updatedUnit.maxHp, updatedUnit.currentHp + potion.value)
          const healed = updatedUnit.currentHp - before
          newLogs.push(makeLog(`💊 英雄使用 ${potion.name}，恢复 ${healed} 点生命值`, 'player'))
          break
        }
        case 'heal_mana': {
          const before = updatedUnit.mana || 0
          updatedUnit.mana = Math.min(updatedUnit.maxMana || 0, before + potion.value)
          const healed = updatedUnit.mana - before
          newLogs.push(makeLog(`💧 英雄使用 ${potion.name}，恢复 ${healed} 点法力值`, 'player'))
          break
        }
        case 'buff_attack': {
          updatedUnit.attack = updatedUnit.attack + potion.value
          newLogs.push(makeLog(`⚔️ 英雄使用 ${potion.name}，攻击力 +${potion.value}（持续本战斗）`, 'player'))
          break
        }
        case 'buff_defense': {
          updatedUnit.defense = updatedUnit.defense + potion.value
          newLogs.push(makeLog(`🛡️ 英雄使用 ${potion.name}，防御力 +${potion.value}（持续本战斗）`, 'player'))
          break
        }
        case 'weaken_enemy': {
          weakenEnemies = true
          newLogs.push(makeLog(`☠️ 英雄投掷 ${potion.name}，敌军攻防降低 ${potion.value}%`, 'player'))
          break
        }
        case 'temp_action': {
          // 战斗中不消耗行动点（行动点是大地图概念），转化为提示
          newLogs.push(makeLog(`⚡ 英雄使用 ${potion.name}，但战斗中无法发挥行动点效果`, 'system'))
          break
        }
      }
  
      // 2. 从 gameStore 英雄身上移除药水（mana 也同步更新到英雄，因为 finishBattle 不同步 mana）
      // 对 HP 不在 gameStore 重复应用（finishBattle 会用 BattleUnit.currentHp 覆盖 hero.hp）
      // 对 mana 在 gameStore 同步更新（finishBattle 不同步 mana，需要这里更新）
      if (potion.type === 'heal_mana') {
        useGameStore.setState(s => ({
          heroes: s.heroes.map(h =>
            h.id === unit.heroId
              ? {
                  ...h,
                  mana: Math.min(h.maxMana, h.mana + potion.value),
                  potions: h.potions.filter(p => p.id !== potionId)
                }
              : h
          )
        }))
      } else if (potion.type === 'heal_hp') {
        // HP：仅消耗药水，hero.hp 会在 finishBattle 时由 BattleUnit.currentHp 同步覆盖
        useGameStore.setState(s => ({
          heroes: s.heroes.map(h =>
            h.id === unit.heroId
              ? { ...h, potions: h.potions.filter(p => p.id !== potionId) }
              : h
          )
        }))
      } else {
        // buff 类：在 gameStore 英雄身上也加 buff（用于战斗结束后下一场战斗的属性来源）
        // temp_action：仅消耗药水
        if (potion.type === 'buff_attack' || potion.type === 'buff_defense') {
          useGameStore.setState(s => ({
            heroes: s.heroes.map(h =>
              h.id === unit.heroId
                ? {
                    ...h,
                    buffs: [...h.buffs, {
                      id: `buff_${Date.now()}`,
                      type: potion.type === 'buff_attack' ? 'attack' : 'defense',
                      value: potion.value,
                      remainingTurns: potion.duration || 10
                    }],
                    potions: h.potions.filter(p => p.id !== potionId)
                  }
                : h
            )
          }))
        } else {
          // temp_action：直接消耗
          useGameStore.setState(s => ({
            heroes: s.heroes.map(h =>
              h.id === unit.heroId
                ? { ...h, potions: h.potions.filter(p => p.id !== potionId) }
                : h
            )
          }))
        }
      }
  
      // 3. 更新战斗单位
      set({
        units: state.units.map(u => {
          if (u.id === heroUnitId) return updatedUnit
          if (weakenEnemies && u.side !== unit.side) {
            const multiplier = Math.max(0.2, 1 - potion.value / 100)
            return { ...u, attack: Math.max(1, Math.floor(u.attack * multiplier)), defense: Math.max(0, Math.floor(u.defense * multiplier)) }
          }
          return u
        }),
        logs: newLogs.slice(-30)
      })
  
      // 重新计算行动范围（攻击/防御 buff 可能影响范围）
      get().computeRangeForCurrent()
    },
  }
}
