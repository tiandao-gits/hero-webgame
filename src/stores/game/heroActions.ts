import type { StoreApi } from 'zustand'
import { SKILL_CONFIGS } from '../../game/config/skills'
import { findNearestPassable } from '../../game/utils/terrainUtils'
import type { Item, ItemRarity, Potion, PotionType } from '../../types/game'
import type { GameStore } from '../gameStore'
import { ui } from '../uiStore'
import { POTION_CONFIGS } from './initialState'
import { EXP_FOR_LEVEL } from './progression'

type GameStoreGet = StoreApi<GameStore>['getState']
type GameStoreSet = StoreApi<GameStore>['setState']
type HeroActionKeys =
  | 'usePotion' | 'addItemToInventory' | 'equipItem' | 'unequipItem'
  | 'levelUpHero' | 'learnSkill' | 'purchasePotion' | 'transferPotion'
  | 'useTownPortal' | 'upgradeEquipmentQuality'

export function createHeroActions(set: GameStoreSet, get: GameStoreGet): Pick<GameStore, HeroActionKeys> {
  return {
    usePotion: (heroId, potionId) => {
      const state = get()
      const hero = state.heroes.find(h => h.id === heroId)
      if (!hero) return
    
      const potion = hero.potions.find(p => p.id === potionId)
      if (!potion) return
      if (potion.type === 'town_portal') {
        get().useTownPortal(heroId, potionId)
        return
      }
      if (potion.type === 'weaken_enemy') {
        ui.toast.warning('虚弱药剂只能在战斗中使用')
        return
      }
    
      let updatedHero = { ...hero }
      let updatedResources = { ...state.resources }
    
      // 根据药水类型应用效果
      switch (potion.type) {
        case 'heal_hp':
          updatedHero.hp = Math.min(hero.maxHp, hero.hp + potion.value)
          break
        case 'heal_mana':
          updatedHero.mana = Math.min(hero.maxMana, hero.mana + potion.value)
          break
        case 'buff_attack':
          updatedHero.buffs = [...hero.buffs, {
            id: `buff_${Date.now()}`,
            type: 'attack',
            value: potion.value,
            remainingTurns: potion.duration || 10
          }]
          break
        case 'buff_defense':
          updatedHero.buffs = [...hero.buffs, {
            id: `buff_${Date.now()}`,
            type: 'defense',
            value: potion.value,
            remainingTurns: potion.duration || 10
          }]
          break
        case 'temp_action':
          updatedHero.actionPoints += potion.value
          break
      }
    
      // 移除使用的药水
      updatedHero.potions = hero.potions.filter(p => p.id !== potionId)
    
      set({
        heroes: state.heroes.map(h => h.id === heroId ? updatedHero : h),
        resources: updatedResources
      })
    },
    
    // 把物品加入英雄背包
    addItemToInventory: (heroId, item) => {
      const state = get()
      const hero = state.heroes.find(h => h.id === heroId)
      if (!hero) return
      const inventory = hero.inventory || []
      set({
        heroes: state.heroes.map(h =>
          h.id === heroId
            ? { ...h, inventory: [...inventory, item] }
            : h
        )
      })
    },
    
    // 装备物品：从背包取出装备到对应槽位，原装备放回背包
    equipItem: (heroId, itemId) => {
      const state = get()
      const hero = state.heroes.find(h => h.id === heroId)
      if (!hero) return
      const inventory = hero.inventory || []
      const item = inventory.find(i => i.id === itemId)
      if (!item) return
    
      const slotKey = item.type as 'weapon' | 'armor' | 'accessory'
      const previousEquipped = hero.equipment[slotKey]
      const newInventory = inventory.filter(i => i.id !== itemId)
      if (previousEquipped) {
        newInventory.push(previousEquipped)
      }
    
      set({
        heroes: state.heroes.map(h =>
          h.id === heroId
            ? {
                ...h,
                equipment: { ...h.equipment, [slotKey]: item },
                inventory: newInventory
              }
            : h
        )
      })
    },
    
    // 卸下装备：从装备槽放回背包
    unequipItem: (heroId, slot) => {
      const state = get()
      const hero = state.heroes.find(h => h.id === heroId)
      if (!hero) return
      const equipped = hero.equipment[slot]
      if (!equipped) return
    
      const inventory = hero.inventory || []
      set({
        heroes: state.heroes.map(h =>
          h.id === heroId
            ? {
                ...h,
                equipment: { ...h.equipment, [slot]: null },
                inventory: [...inventory, equipped]
              }
            : h
        )
      })
    },
    levelUpHero: (heroId, attributeChoice) => {
      const state = get()
      const hero = state.heroes.find(h => h.id === heroId)
      if (!hero) return
    
      const expNeeded = EXP_FOR_LEVEL(hero.level)
      if (hero.exp < expNeeded) return
    
      const updatedHero = { ...hero }
      updatedHero.level += 1
      updatedHero.exp -= expNeeded
    
      // 根据选择提升属性
      switch (attributeChoice) {
        case 'attack':
          updatedHero.attributes.attack += 1
          break
        case 'defense':
          updatedHero.attributes.defense += 1
          break
        case 'mana':
          updatedHero.attributes.mana += 1
          updatedHero.maxMana += 5
          updatedHero.mana = updatedHero.maxMana
          break
        case 'knowledge':
          updatedHero.attributes.knowledge += 1
          break
      }
    
      // 提升生命值和行动力；升级会恢复满血。
      updatedHero.maxHp += 10
      updatedHero.hp = updatedHero.maxHp
      updatedHero.maxActionPoints += 1
      updatedHero.actionPoints = updatedHero.maxActionPoints
      // 每次升级获得 1 技能点（用于学习/升级技能）
      updatedHero.skillPoints = (updatedHero.skillPoints || 0) + 1
    
      set({
        heroes: state.heroes.map(h => h.id === heroId ? updatedHero : h)
      })
    },
    
    // 学习/升级技能（消耗技能配置中声明的技能点）
    learnSkill: (heroId, skillId) => {
      const state = get()
      const hero = state.heroes.find(h => h.id === heroId)
      if (!hero) return
    
      const skillConfig = SKILL_CONFIGS[skillId]
      if (!skillConfig) return
      if (skillConfig.implemented === false) {
        ui.toast.info(`${skillConfig.name} 的玩法效果尚未开放，当前不能消耗技能点学习`)
        return
      }
    
      const existingSkill = hero.skills.find(s => s.id === skillId)
      const dreamPenalty = !existingSkill && state.storyFlags.next_skill_cost_penalty ? 1 : 0
      const skillPointCost = skillConfig.skillPointCost + dreamPenalty
      if ((hero.skillPoints || 0) < skillPointCost) {
        ui.toast.error(`技能点不足：${skillConfig.name} 需要 ${skillPointCost} 点`)
        return
      }
    
      // 如果技能已存在，检查是否可以升级
      if (existingSkill) {
        if (existingSkill.level >= skillConfig.maxLevel) return
        const updatedHero = {
          ...hero,
          skillPoints: hero.skillPoints - skillPointCost,
          skills: hero.skills.map(s =>
            s.id === skillId ? { ...s, level: s.level + 1 } : s
          )
        }
        set({ heroes: state.heroes.map(h => h.id === heroId ? updatedHero : h) })
        ui.toast.success(`${skillConfig.name} 升级至 ${existingSkill.level + 1} 级`)
      } else {
        // 学习新技能
        const updatedHero = {
          ...hero,
          skillPoints: hero.skillPoints - skillPointCost,
          skills: [...hero.skills, { id: skillId, level: 1 }]
        }
        set({
          heroes: state.heroes.map(h => h.id === heroId ? updatedHero : h),
          storyFlags: dreamPenalty
            ? { ...state.storyFlags, next_skill_cost_penalty: false }
            : state.storyFlags
        })
        ui.toast.success(`学习了新技能：${skillConfig.name}`)
      }
    },
    
    purchasePotion: (heroId, potionType) => {
      const state = get()
      const hero = state.heroes.find(h => h.id === heroId && h.factionId === 'player')
      if (!hero) return
      const nearbyShop = state.castles.find(c =>
        (c.owner === 'player' || c.factionId === 'player') &&
        Math.abs(c.position.x - hero.position.x) <= 1 &&
        Math.abs(c.position.y - hero.position.y) <= 1 &&
        c.buildings.some(b => b.type === 'shop')
      )
      if (!nearbyShop) {
        ui.toast.error('英雄必须在建有商店的己方城堡周围才能购买')
        return
      }
      const prices: Record<PotionType, number> = {
        heal_hp: 120,
        heal_mana: 140,
        buff_attack: 260,
        buff_defense: 260,
        weaken_enemy: 420,
        town_portal: 180,
        temp_action: 220
      }
      const price = prices[potionType]
      const config = POTION_CONFIGS[potionType]
      if (!config || state.resources.gold < price) {
        ui.toast.error(`金币不足，需要 ${price} 金币`)
        return
      }
      const potion: Potion = { id: `potion_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, ...config }
      set({
        resources: { ...state.resources, gold: state.resources.gold - price },
        heroes: state.heroes.map(h => h.id === heroId ? { ...h, potions: [...h.potions, potion] } : h)
      })
      ui.toast.success(`${hero.name} 购买了 ${config.name}`)
    },
    
    transferPotion: (fromHeroId, toHeroId, potionId) => {
      const state = get()
      const from = state.heroes.find(h => h.id === fromHeroId)
      const to = state.heroes.find(h => h.id === toHeroId)
      const potion = from?.potions.find(p => p.id === potionId)
      if (!from || !to || !potion || from.id === to.id) return
      const distance = Math.abs(from.position.x - to.position.x) + Math.abs(from.position.y - to.position.y)
      if (distance > 1) {
        ui.toast.error('两个英雄必须在同一格或相邻格才能转让物品')
        return
      }
      set({ heroes: state.heroes.map(h => {
        if (h.id === fromHeroId) return { ...h, potions: h.potions.filter(p => p.id !== potionId) }
        if (h.id === toHeroId) return { ...h, potions: [...h.potions, potion] }
        return h
      }) })
      ui.toast.success(`${potion.name} 已转让给 ${to.name}`)
    },
    
    useTownPortal: (heroId, potionId) => {
      const state = get()
      if (state.gamePhase === 'battle') {
        ui.toast.warning('战斗中无法使用回城卷轴')
        return
      }
      const hero = state.heroes.find(h => h.id === heroId)
      if (!hero || !hero.potions.some(p => p.id === potionId && p.type === 'town_portal')) return
      const castle = state.castles
        .filter(c => c.owner === 'player' || c.factionId === 'player')
        .sort((a, b) =>
          Math.abs(a.position.x - hero.position.x) + Math.abs(a.position.y - hero.position.y) -
          Math.abs(b.position.x - hero.position.x) - Math.abs(b.position.y - hero.position.y)
        )[0]
      if (!castle) return
      const occupied = new Set<string>()
      state.mapEntities.forEach(e => occupied.add(`${e.position.x}-${e.position.y}`))
      state.castles.forEach(c => occupied.add(`${c.position.x}-${c.position.y}`))
      state.heroes.filter(h => h.id !== heroId).forEach(h => occupied.add(`${h.position.x}-${h.position.y}`))
      const arrival = findNearestPassable(state.terrain as any, castle.position, 8, occupied)
      if (!arrival) {
        ui.toast.error('城堡附近没有可用的回城落点')
        return
      }
      set({ heroes: state.heroes.map(h => h.id === heroId ? {
        ...h,
        position: arrival,
        actionPoints: 0,
        potions: h.potions.filter(p => p.id !== potionId)
      } : h) })
      ui.toast.success(`${hero.name} 已返回 ${castle.name}`)
    },
    
    upgradeEquipmentQuality: (heroId, itemId) => {
      const state = get()
      const hero = state.heroes.find(h => h.id === heroId)
      if (!hero || !get().isHeroNearCastle(heroId)) {
        ui.toast.error('英雄必须在己方城堡周围使用铁匠铺')
        return
      }
      const castle = state.castles.find(c =>
        (c.owner === 'player' || c.factionId === 'player') &&
        Math.abs(c.position.x - hero.position.x) <= 1 && Math.abs(c.position.y - hero.position.y) <= 1
      )
      if (!castle?.buildings.some(b => b.type === 'smithy')) {
        ui.toast.error('附近城堡尚未建造铁匠铺')
        return
      }
      const equipped = Object.values(hero.equipment).find(item => item?.id === itemId) || null
      const item = equipped || (hero.inventory || []).find(i => i.id === itemId)
      if (!item || (item.type !== 'weapon' && item.type !== 'armor')) return
      const order: ItemRarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary']
      const currentIndex = order.indexOf(item.rarity || 'common')
      if (currentIndex >= order.length - 1) {
        ui.toast.info('该装备已达到神器品质')
        return
      }
      const costs = [500, 1000, 2500, 5000]
      const chances = [1, 0.82, 0.58, 0.32]
      const cost = costs[currentIndex]
      if (state.resources.gold < cost) {
        ui.toast.error(`金币不足，需要 ${cost}`)
        return
      }
      const success = Math.random() <= chances[currentIndex]
      const nextRarity = success ? order[currentIndex + 1] : 'common'
      const multiplier = success ? 1.18 : Math.pow(1 / 1.18, currentIndex)
      const upgraded: Item = {
        ...item,
        rarity: nextRarity,
        attack: item.attack ? Math.max(1, Math.round(item.attack * multiplier)) : undefined,
        defense: item.defense ? Math.max(1, Math.round(item.defense * multiplier)) : undefined,
        special: success && (nextRarity === 'epic' || nextRarity === 'legendary')
          ? `${nextRarity === 'legendary' ? '神器共鸣' : '圣器祝福'}：暴击与生存能力强化`
          : (nextRarity === 'common' ? undefined : item.special),
        critRate: success && (nextRarity === 'epic' || nextRarity === 'legendary') ? (item.critRate || 0) + 5 : item.critRate,
        hp: success && (nextRarity === 'epic' || nextRarity === 'legendary') ? Math.round((item.hp || 10) * multiplier) + 25 : (item.hp ? Math.max(1, Math.round(item.hp * multiplier)) : undefined)
      }
      const replaceItem = (candidate: Item | null) => candidate?.id === itemId ? upgraded : candidate
      set({
        resources: { ...state.resources, gold: state.resources.gold - cost },
        heroes: state.heroes.map(h => h.id === heroId ? {
          ...h,
          equipment: {
            weapon: replaceItem(h.equipment.weapon),
            armor: replaceItem(h.equipment.armor),
            accessory: h.equipment.accessory
          },
          inventory: (h.inventory || []).map(i => i.id === itemId ? upgraded : i)
        } : h)
      })
      ui.toast[success ? 'success' : 'error'](success ? `强化成功：装备提升为 ${nextRarity}` : '强化失败，装备品质回到普通')
    },
  }
}
