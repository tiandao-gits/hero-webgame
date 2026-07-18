import { Hero, Faction, Position, MapEntity } from '../../types/game'
import { useGameStore, calculateHeroPower, calculateMonsterPower } from '../../stores/gameStore'
import { isPassable } from '../../game/utils/terrainUtils'

// AI决策类型
type AIDecision = 'explore' | 'attack' | 'defend' | 'retreat' | 'diplomacy' | 'develop'

interface AITarget {
  type: 'hero' | 'castle' | 'resource' | 'monster' | 'tribe'
  id: string
  position: Position
  priority: number
}

export class AIManager {
  // 获取当前地图边界（动态从 store 读取，兼容 80x80 主地图与地下城）
  private static getMapBound(): number {
    const state = useGameStore.getState()
    if (state.currentLayer === 'dungeon' && state.currentDungeonId) {
      const dung = state.dungeons.find(d => d.id === state.currentDungeonId)
      if (dung) return dung.size - 1
    }
    return (state.mapSize || 80) - 1
  }

  // 将坐标限制在地图范围内
  private static clampPos(x: number, y: number): Position {
    const bound = this.getMapBound()
    return {
      x: Math.max(0, Math.min(bound, x)),
      y: Math.max(0, Math.min(bound, y))
    }
  }

  // 执行AI回合：发展经济 → 招兵 → 英雄升级 → 外交 → 行动
  static executeAITurn(factionId: string): void {
    const state = useGameStore.getState()
    const faction = state.factions.find(f => f.id === factionId)
    if (!faction) return

    // 1. 经济发展：升级城堡建筑（farm/market/sawmill/barracks）
    this.developEconomy(faction)

    // 2. 招募兵力：从城堡兵营招募部队，编入英雄军队
    this.recruitUnitsForFaction(faction)

    // 3. 英雄每回合累计经验升级
    this.gainHeroExperience(faction)

    // 4. 处理 AI 附属地朝贡（每个 AI 势力的附属地每回合产出资源给 AI）
    this.collectTributesForAI(faction)

    // 5. AI 英雄行动（探索/攻击/撤退）
    const aiHeroes = state.heroes.filter(h => h.factionId === factionId && h.hp > 0)
    aiHeroes.forEach(hero => {
      const decision = this.makeDecision(hero, faction)
      this.executeDecision(hero, decision, faction)
    })
  }

  // AI 发展经济：升级 farm/market/sawmill/barracks 等建筑
  private static developEconomy(faction: Faction): void {
    // AI 直接升级建筑（不消耗可见资源），但限制升级速率
    const aiCastles = useGameStore.getState().castles.filter(c => c.factionId === faction.id)
    aiCastles.forEach(castle => {
      // 每回合 30% 概率升级一个建筑
      if (Math.random() > 0.3) return
      // 优先升级 farm（食物）→ market（金币）→ sawmill（木材）→ barracks（招兵）
      const upgradeOrder = ['farm', 'market', 'sawmill', 'barracks']
      for (const buildingType of upgradeOrder) {
        const building = castle.buildings.find(b => b.type === buildingType)
        if (building && building.level < 5) {
          useGameStore.getState().updateCastle(castle.id, {
            buildings: castle.buildings.map(b =>
              b.id === building.id ? { ...b, level: b.level + 1 } : b
            )
          })
          break
        }
      }
    })
  }

  // AI 招募兵力：从城堡兵营招募基础兵种加入驻军/英雄军队
  private static recruitUnitsForFaction(faction: Faction): void {
    const state = useGameStore.getState()
    const aiCastles = state.castles.filter(c => c.factionId === faction.id)
    aiCastles.forEach(castle => {
      const barracks = castle.buildings.find(b => b.type === 'barracks')
      if (!barracks || barracks.level < 1) return
      // ★ 每回合必定招募（原 50% 概率导致 AI 兵力增长过慢、战力显示过低）
      // 根据兵营等级招募不同兵种
      const recruitType = barracks.level >= 3 ? 'Swordsman' : barracks.level >= 2 ? 'archer' : 'pikeman'
      const recruitCount = Math.floor(barracks.level * 4 + Math.random() * 6) + 3
      // 加入城堡驻军
      const existingSlot = castle.garrison.slots.find(s => s.unitType === recruitType)
      const newSlots = existingSlot
        ? castle.garrison.slots.map(s => s.unitType === recruitType ? { ...s, count: s.count + recruitCount } : s)
        : [...castle.garrison.slots, { unitType: recruitType, count: recruitCount, followingHero: false }]
      useGameStore.getState().updateCastle(castle.id, {
        garrison: { slots: newSlots }
      })
    })

    // 编排兵力：把城堡驻军部分兵力转给英雄（英雄军队较少时）
    const aiHeroes = state.heroes.filter(h => h.factionId === faction.id && h.hp > 0)
    aiHeroes.forEach(hero => {
      const armyCount = hero.army.slots.reduce((s, slot) => s + slot.count, 0)
      if (armyCount >= 50) return  // 已有足够兵力
      // 找最近的 AI 城堡
      const nearestCastle = aiCastles.length > 0
        ? aiCastles.slice().sort((a, b) =>
            Math.abs(a.position.x - hero.position.x) + Math.abs(a.position.y - hero.position.y)
            - Math.abs(b.position.x - hero.position.x) - Math.abs(b.position.y - hero.position.y)
          )[0]
        : null
      if (!nearestCastle) return
      const distance = Math.abs(nearestCastle.position.x - hero.position.x) + Math.abs(nearestCastle.position.y - hero.position.y)

      // ★ 紧急补充：英雄兵力严重不足（< 10）时无视距离从城堡空运兵力
      // 避免 AI 英雄被打空后永远无法恢复战斗力
      const isEmergency = armyCount < 10
      // ★ 普通补给距离从 3 提升到 8（原 3 格太短，英雄外出探索时永远拿不到兵）
      if (!isEmergency && distance > 8) return

      // 重新读取城堡最新状态（避免闭包中旧数据）
      const currentCastle = useGameStore.getState().castles.find(c => c.id === nearestCastle.id)
      if (!currentCastle) return
      const transferableSlots = currentCastle.garrison.slots.filter(s => s.count >= 5)
      // 紧急补充时转移更多兵力
      const maxTransferPerSlot = isEmergency ? 20 : 10
      transferableSlots.forEach(slot => {
        const transferCount = Math.min(slot.count, maxTransferPerSlot)
        // 从城堡驻军扣除
        useGameStore.getState().updateCastle(currentCastle.id, {
          garrison: {
            slots: currentCastle.garrison.slots.map(s =>
              s.unitType === slot.unitType ? { ...s, count: s.count - transferCount } : s
            ).filter(s => s.count > 0)
          }
        })
        // 加入英雄军队
        const heroState = useGameStore.getState().heroes.find(h => h.id === hero.id)
        if (heroState) {
          const existingHeroSlot = heroState.army.slots.find(s => s.unitType === slot.unitType)
          const newHeroSlots = existingHeroSlot
            ? heroState.army.slots.map(s => s.unitType === slot.unitType ? { ...s, count: s.count + transferCount } : s)
            : [...heroState.army.slots, { unitType: slot.unitType, count: transferCount, followingHero: true }]
          useGameStore.getState().updateHero(hero.id, { army: { slots: newHeroSlots } })
        }
      })
    })
  }

  // AI 英雄每回合累计经验升级
  private static gainHeroExperience(faction: Faction): void {
    const state = useGameStore.getState()
    const aiHeroes = state.heroes.filter(h => h.factionId === faction.id && h.hp > 0)
    aiHeroes.forEach(hero => {
      // 每回合获得 100 经验
      const expGain = 100
      const newExp = hero.exp + expGain
      let newLevel = hero.level
      const EXP_FOR_LEVEL = (lvl: number) => lvl * 1000
      while (newExp >= EXP_FOR_LEVEL(newLevel)) {
        newLevel++
      }
      const levelUp = newLevel > hero.level
      if (levelUp) {
        useGameStore.getState().updateHero(hero.id, {
          exp: newExp,
          level: newLevel,
          maxHp: hero.maxHp + (newLevel - hero.level) * 20,
          hp: hero.hp + (newLevel - hero.level) * 20,
          // 升级自动提升属性
          attributes: {
            ...hero.attributes,
            attack: hero.attributes.attack + 1,
            defense: hero.attributes.defense + 1
          }
        })
      } else {
        useGameStore.getState().updateHero(hero.id, { exp: newExp })
      }
    })
  }

  // AI 收集附属地朝贡：每个 AI 势力的附属地每回合产出金币（直接加到 AI 资源池概念上）
  // 由于 AI 没有独立资源池，这里通过升级 AI 城堡驻军来体现"资源增长"
  private static collectTributesForAI(faction: Faction): void {
    const state = useGameStore.getState()
    const aiCastles = state.castles.filter(c => c.factionId === faction.id)
    if (aiCastles.length === 0) return
    state.mapEntities.forEach(entity => {
      if (entity.type !== 'neutral_tribe') return
      if (entity.data.ownerFactionId !== faction.id) return
      // AI 附属地朝贡：每回合给 AI 主城堡驻军增加少量兵力（等效资源转化）
      const tributeGold = 100 * entity.data.level * (entity.data.tributeLevel || 1)
      // 简化：每 100 金币 = 1 个 pikeman 加入主城堡
      const newRecruits = Math.floor(tributeGold / 100)
      if (newRecruits > 0) {
        const mainCastle = aiCastles[0]
        const cur = useGameStore.getState().castles.find(c => c.id === mainCastle.id)
        if (!cur) return
        const existing = cur.garrison.slots.find(s => s.unitType === 'pikeman')
        const newSlots = existing
          ? cur.garrison.slots.map(s => s.unitType === 'pikeman' ? { ...s, count: s.count + newRecruits } : s)
          : [...cur.garrison.slots, { unitType: 'pikeman', count: newRecruits, followingHero: false }]
        useGameStore.getState().updateCastle(mainCastle.id, { garrison: { slots: newSlots } })
      }
    })
  }

  // 决策逻辑
  private static makeDecision(hero: Hero, faction: Faction): AIDecision {
    const state = useGameStore.getState()

    // 1. 血量过低，撤退
    if (hero.hp < hero.maxHp * 0.3) {
      return 'retreat'
    }

    // 2. 寻找附近目标
    const targets = this.findTargets(hero, faction)

    // 3. 有敌方英雄/城堡目标，攻击
    const enemyTargets = targets.filter(t =>
      t.type === 'hero' && state.heroes.find(h => h.id === t.id && h.factionId !== faction.id)
    )
    if (enemyTargets.length > 0 && hero.army.slots.length > 0) {
      return 'attack'
    }

    // 4. 有中立部落目标（未被本势力附属），攻击
    const tribeTargets = targets.filter(t => t.type === 'tribe')
    if (tribeTargets.length > 0 && hero.army.slots.length > 0) {
      return 'attack'
    }

    // 5. 有资源（探索拾取）
    if (targets.length > 0) {
      return 'explore'
    }

    // 6. 默认探索
    return 'explore'
  }

  // 寻找目标
  private static findTargets(hero: Hero, faction: Faction): AITarget[] {
    const state = useGameStore.getState()
    const targets: AITarget[] = []
    const viewRange = 12

    // 寻找敌方英雄（仅战争状态）
    state.heroes.forEach(enemyHero => {
      if (enemyHero.factionId === faction.id) return
      if (faction.diplomacyStatus[enemyHero.factionId] !== 'war') return

      const distance = this.calculateDistance(hero.position, enemyHero.position)
      if (distance <= viewRange) {
        targets.push({
          type: 'hero',
          id: enemyHero.id,
          position: enemyHero.position,
          priority: 100 - distance
        })
      }
    })

    // 寻找敌方城堡（仅战争状态）
    state.castles.forEach(castle => {
      if (castle.factionId === faction.id) return
      if (!castle.factionId || faction.diplomacyStatus[castle.factionId] !== 'war') return

      const distance = this.calculateDistance(hero.position, castle.position)
      if (distance <= viewRange) {
        targets.push({
          type: 'castle',
          id: castle.id,
          position: castle.position,
          priority: 80 - distance
        })
      }
    })

    // 寻找资源（不打怪物，只拾取资源）
    state.mapEntities.forEach(entity => {
      if (entity.type === 'resource') {
        const distance = this.calculateDistance(hero.position, entity.position)
        if (distance <= viewRange) {
          targets.push({
            type: 'resource',
            id: entity.id,
            position: entity.position,
            priority: 50 - distance
          })
        }
      } else if (entity.type === 'neutral_tribe') {
        // 中立部落：未被本势力附属 → 可攻打
        if (entity.data.ownerFactionId === faction.id) return
        const distance = this.calculateDistance(hero.position, entity.position)
        if (distance <= viewRange) {
          // 中立部落优先级较高（70），且已被其他势力附属的优先级更高（夺占）
          const isOtherOwned = entity.data.ownerFactionId !== null
          const priority = (isOtherOwned ? 75 : 70) - distance
          targets.push({
            type: 'tribe',
            id: entity.id,
            position: entity.position,
            priority
          })
        }
      }
      // 注意：怪物（type === 'monster'）不进入 AI 目标，AI 不会攻打怪物
    })

    // 按优先级排序
    return targets.sort((a, b) => b.priority - a.priority)
  }

  // 执行决策
  private static executeDecision(hero: Hero, decision: AIDecision, faction: Faction): void {
    switch (decision) {
      case 'retreat':
        this.executeRetreat(hero, faction)
        break
      case 'attack':
        this.executeAttack(hero, faction)
        break
      case 'explore':
        this.executeExplore(hero, faction)
        break
      case 'defend':
        this.executeDefend(hero, faction)
        break
    }
  }

  // 撤退逻辑
  private static executeRetreat(hero: Hero, faction: Faction): void {
    const state = useGameStore.getState()

    const homeCastle = state.castles.find(c => c.factionId === faction.id)
    if (!homeCastle) return

    // 向城堡方向移动（smartMove自动绕路）
    this.smartMove(hero, homeCastle.position)
    state.addTurnNotification('ai_action', `${faction.name} 的 ${hero.name} 因受伤向 ${homeCastle.name} 撤退`)
  }

  // 攻击逻辑：AI 自动结算战斗（不进入战斗界面）
  private static executeAttack(hero: Hero, faction: Faction): void {
    const state = useGameStore.getState()

    const targets = this.findTargets(hero, faction)
    if (targets.length === 0) return

    // 选择最佳目标
    const bestTarget = this.selectBestTarget(hero, targets)
    if (!bestTarget) return

    // 移动到目标附近
    this.smartMove(hero, bestTarget.position)

    const targetName = this.getTargetName(bestTarget)
    state.addTurnNotification('ai_action', `${faction.name} 的 ${hero.name} 向${this.targetTypeText(bestTarget.type)}「${targetName}」发起进攻`)

    // 到达目标位置 → 自动结算战斗（smartMove 后重新从 store 读取英雄最新位置）
    const updatedHero = useGameStore.getState().heroes.find(h => h.id === hero.id)
    if (updatedHero && updatedHero.position.x === bestTarget.position.x && updatedHero.position.y === bestTarget.position.y) {
      this.autoResolveBattle(updatedHero, bestTarget, faction)
    }
  }

  // AI 自动结算战斗：根据战力对比判定胜负，不进入战斗界面
  private static autoResolveBattle(hero: Hero, target: AITarget, faction: Faction): void {
    const state = useGameStore.getState()
    const attackerPower = calculateHeroPower(hero)

    let defenderPower = 0
    let defenderName = ''
    let targetEntity: MapEntity | undefined

    if (target.type === 'hero') {
      const enemyHero = state.heroes.find(h => h.id === target.id)
      if (!enemyHero) return
      defenderPower = calculateHeroPower(enemyHero)
      defenderName = enemyHero.name
    } else if (target.type === 'castle') {
      const castle = state.castles.find(c => c.id === target.id)
      if (!castle) return
      castle.garrison.slots.forEach(slot => {
        defenderPower += calculateMonsterPower(slot.unitType, slot.count)
      })
      defenderPower += castle.wallHp
      defenderName = castle.name
    } else if (target.type === 'tribe') {
      targetEntity = state.mapEntities.find(e => e.id === target.id)
      if (!targetEntity) return
      targetEntity.data.originalArmy.forEach((slot: { unitType: string; count: number }) => {
        defenderPower += calculateMonsterPower(slot.unitType, slot.count)
      })
      defenderName = targetEntity.data.name
    } else {
      return
    }

    // 战力比 ≥ 1.2 视为胜利；≤ 0.8 视为失败；之间为惨胜（兵力损失大）
    const ratio = defenderPower > 0 ? attackerPower / defenderPower : 5
    const heroPower = calculateHeroPower(hero)
    void heroPower

    if (ratio >= 0.9) {
      // AI 胜利
      // 兵力损失：根据战力比决定损失比例
      const lossRatio = ratio >= 2 ? 0.1 : ratio >= 1.5 ? 0.2 : ratio >= 1.2 ? 0.35 : 0.5
      const updatedSlots = hero.army.slots
        .map(slot => ({
          ...slot,
          count: Math.max(0, Math.floor(slot.count * (1 - lossRatio)))
        }))
        .filter(s => s.count > 0)
      useGameStore.getState().updateHero(hero.id, { army: { slots: updatedSlots } })

      // 处理胜利后的目标
      if (target.type === 'hero') {
        // 敌方英雄被击败：从游戏中移除
        const defeatedHero = state.heroes.find(h => h.id === target.id)
        if (defeatedHero) {
          useGameStore.getState().addTurnNotification('ai_action', `${faction.name} 击败了英雄 ${defeatedHero.name}！`)
          // 移除英雄（如果有城堡则把残余兵力转移到城堡）
          const remainingHeroes = useGameStore.getState().heroes.filter(h => h.id !== target.id)
          const nextHero = remainingHeroes.find(h => h.factionId === 'player' && h.hp > 0)
          // 如果被击败的是当前选中的英雄，更新 selectedHero
          const currentSelected = useGameStore.getState().selectedHero
          useGameStore.setState({
            heroes: remainingHeroes,
            selectedHero: currentSelected === target.id ? (nextHero ? nextHero.id : null) : currentSelected
          })
        }
      } else if (target.type === 'castle') {
        // 占领城堡：变更所有权
        const castle = state.castles.find(c => c.id === target.id)
        if (castle) {
          useGameStore.getState().addTurnNotification('ai_action', `${faction.name} 攻占了城堡 ${castle.name}！`)
          useGameStore.getState().updateCastle(castle.id, {
            owner: 'enemy',
            factionId: faction.id,
            garrison: { slots: [] },
            wallHp: Math.floor(castle.wallHp / 2)
          })
        }
      } else if (target.type === 'tribe' && targetEntity) {
        // 接管中立部落
        useGameStore.getState().transferTribeOwnership(targetEntity.id, faction.id)
        useGameStore.getState().addTurnNotification('ai_action', `${faction.name} 攻占了中立部落 ${defenderName}，成为其附属地！`)
      }
    } else {
      // AI 失败：兵力大幅损失，英雄受伤
      const lossRatio = 0.7
      const updatedSlots = hero.army.slots
        .map(slot => ({
          ...slot,
          count: Math.max(0, Math.floor(slot.count * (1 - lossRatio)))
        }))
        .filter(s => s.count > 0)
      useGameStore.getState().updateHero(hero.id, {
        army: { slots: updatedSlots },
        hp: Math.max(1, Math.floor(hero.hp * 0.5))
      })
      useGameStore.getState().addTurnNotification('ai_action', `${faction.name} 的 ${hero.name} 攻打 ${defenderName} 失败，损失惨重`)
    }
  }

  // 获取目标名称
  private static getTargetName(target: AITarget): string {
    const state = useGameStore.getState()
    if (target.type === 'hero') {
      return state.heroes.find(h => h.id === target.id)?.name || '敌方英雄'
    } else if (target.type === 'castle') {
      return state.castles.find(c => c.id === target.id)?.name || '敌方城堡'
    } else if (target.type === 'monster') {
      return '怪物营地'
    } else if (target.type === 'tribe') {
      const e = state.mapEntities.find(e => e.id === target.id)
      return e?.data.name || '中立部落'
    }
    return '资源点'
  }

  // 目标类型中文
  private static targetTypeText(type: string): string {
    switch (type) {
      case 'hero': return '英雄'
      case 'castle': return '城堡'
      case 'monster': return '怪物'
      case 'tribe': return '中立部落'
      case 'resource': return '资源'
      default: return '目标'
    }
  }

  // 选择最佳攻击目标
  private static selectBestTarget(hero: Hero, targets: AITarget[]): AITarget | null {
    if (targets.length === 0) return null

    // 计算己方战力
    const heroPower = this.calculateArmyPower(hero)

    // 优先选择可以击败的目标
    const beatableTargets = targets.filter(target => {
      const targetPower = this.estimateTargetPower(target)
      return heroPower > targetPower * 1.2 // 需要20%优势
    })

    if (beatableTargets.length > 0) {
      // 选择战力最高的可击败目标（收益最大）
      return beatableTargets.sort((a, b) => {
        const powerA = this.estimateTargetPower(a)
        const powerB = this.estimateTargetPower(b)
        return powerB - powerA
      })[0]
    }

    // 如果没有可击败的目标，选择最弱的目标尝试
    return targets.sort((a, b) => {
      const powerA = this.estimateTargetPower(a)
      const powerB = this.estimateTargetPower(b)
      return powerA - powerB
    })[0]
  }

  // 计算军队战力
  private static calculateArmyPower(hero: Hero): number {
    let power = hero.attributes.attack * 10 + hero.attributes.defense * 5

    hero.army.slots.forEach(slot => {
      // 根据兵种数量和属性计算战力
      power += slot.count * 5
    })

    return power
  }

  // 估算目标战力
  private static estimateTargetPower(target: AITarget): number {
    const state = useGameStore.getState()

    if (target.type === 'hero') {
      const enemyHero = state.heroes.find(h => h.id === target.id)
      if (!enemyHero) return 0
      return this.calculateArmyPower(enemyHero)
    } else if (target.type === 'monster') {
      const monster = state.mapEntities.find(e => e.id === target.id)
      if (!monster || !monster.data) return 50
      return (monster.data.count || 10) * 3
    } else if (target.type === 'castle') {
      const castle = state.castles.find(c => c.id === target.id)
      if (!castle) return 0
      let garrisonPower = 0
      castle.garrison.slots.forEach(slot => {
        garrisonPower += slot.count * 5
      })
      return garrisonPower + castle.wallHp
    } else if (target.type === 'tribe') {
      // 中立部落战力 = 原始部队总战力
      const tribe = state.mapEntities.find(e => e.id === target.id)
      if (!tribe) return 50
      let tribePower = 0
      tribe.data.originalArmy.forEach((slot: { unitType: string; count: number }) => {
        tribePower += calculateMonsterPower(slot.unitType, slot.count)
      })
      return tribePower
    }

    return 0
  }

  // 探索逻辑：优先朝中立部落方向探索
  private static executeExplore(hero: Hero, faction: Faction): void {
    const state = useGameStore.getState()

    // 寻找视野内未附属的中立部落作为探索方向
    const unownedTribes = state.mapEntities.filter(e =>
      e.type === 'neutral_tribe' && e.data.ownerFactionId !== faction.id
    )
    // 找最近的中立部落
    let exploreTarget: Position | null = null
    if (unownedTribes.length > 0) {
      const nearest = unownedTribes.slice().sort((a, b) => {
        const distA = Math.abs(a.position.x - hero.position.x) + Math.abs(a.position.y - hero.position.y)
        const distB = Math.abs(b.position.x - hero.position.x) + Math.abs(b.position.y - hero.position.y)
        return distA - distB
      })[0]
      exploreTarget = nearest.position
    }

    let newPosition: Position
    if (exploreTarget) {
      // 朝最近的中立部落方向移动（使用smartMove自动绕路）
      this.smartMove(hero, exploreTarget)
    } else {
      // 随机方向探索
      const directions = [
        { x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 },
        { x: 1, y: 1 }, { x: -1, y: -1 }, { x: 1, y: -1 }, { x: -1, y: 1 }
      ]
      const randomDirection = directions[Math.floor(Math.random() * directions.length)]
      newPosition = this.clampPos(hero.position.x + randomDirection.x, hero.position.y + randomDirection.y)
      state.moveHero(hero.id, newPosition)
    }

    state.addTurnNotification('ai_action', `${faction.name} 的 ${hero.name} 正在探索地图`)
  }

  // 防御逻辑
  private static executeDefend(hero: Hero, faction: Faction): void {
    const state = useGameStore.getState()

    const homeCastle = state.castles.find(c => c.factionId === faction.id)
    if (!homeCastle) return

    // 向城堡移动
    const distance = this.calculateDistance(hero.position, homeCastle.position)

    if (distance > 2) {
      this.smartMove(hero, homeCastle.position)
      state.addTurnNotification('ai_action', `${faction.name} 的 ${hero.name} 正在返回 ${homeCastle.name} 防守`)
    }
  }

  // AI外交决策
  static executeAIDiplomacy(factionId: string): void {
    const state = useGameStore.getState()
    const faction = state.factions.find(f => f.id === factionId)
    if (!faction) return

    const playerFaction = state.factions.find(f => f.id === 'player')
    if (!playerFaction) return

    const relation = faction.relation

    // 友好度高，考虑同盟
    if (relation > 60 && faction.diplomacyStatus['player'] === 'peace') {
      state.formAlliance(factionId, 'player')
      state.addTurnNotification('diplomacy', `${faction.name} 与你方缔结了同盟！`)
    }

    // 友好度低，考虑宣战
    if (relation < -30 && faction.diplomacyStatus['player'] === 'peace') {
      state.declareWar(factionId, 'player')
      state.addTurnNotification('diplomacy', `${faction.name} 向你方宣战！`)
    }

    // 处理协战请求
    const warRequests = state.allianceRequests.filter(
      (req: any) => req.toFactionId === factionId && req.accepted === null
    )

    warRequests.forEach((request: any) => {
      // 根据友好度和战力决定是否接受
      const shouldAccept = relation > 30 && Math.random() > 0.3

      if (shouldAccept) {
        state.respondAllianceWar(request.id, true)
        // AI派出军队攻击目标
        const aiHeroes = state.heroes.filter(h => h.factionId === factionId && h.hp > 0)
        if (aiHeroes.length > 0) {
          const hero = aiHeroes[0]
          // 向目标移动
          const target = request.targetType === 'hero'
            ? state.heroes.find(h => h.id === request.targetId)
            : state.castles.find(c => c.id === request.targetId)

if (target) {
this.smartMove(hero, target.position)
}
        }
      } else {
        state.respondAllianceWar(request.id, false)
      }
    })
  }

  // 计算距离
  private static calculateDistance(pos1: Position, pos2: Position): number {
    return Math.abs(pos1.x - pos2.x) + Math.abs(pos1.y - pos2.y)
  }

  // 计算方向
  private static calculateDirection(from: Position, to: Position): Position {
    const dx = to.x - from.x
    const dy = to.y - from.y

    return {
      x: dx > 0 ? 1 : dx < 0 ? -1 : 0,
      y: dy > 0 ? 1 : dy < 0 ? -1 : 0
    }
  }

  // 智能移动：朝目标方向移动一步，遇障碍自动绕路
  // 返回是否成功移动
  private static smartMove(hero: Hero, target: Position): boolean {
    const state = useGameStore.getState()
    // 获取当前层地形
    let terrain: any[][] | null
    if (state.currentLayer === 'dungeon' && state.currentDungeonId) {
      const dung = state.dungeons.find(d => d.id === state.currentDungeonId)
      terrain = (dung?.terrain && dung.terrain.length) ? dung.terrain : null
      if (!terrain && dung) {
        // 兜底：不检查地形直接移动
        const dir = this.calculateDirection(hero.position, target)
        const np = this.clampPos(hero.position.x + dir.x, hero.position.y + dir.y)
        if (np.x !== hero.position.x || np.y !== hero.position.y) {
          state.moveHero(hero.id, np)
          return true
        }
        return false
      }
    } else {
      terrain = (state.terrain && state.terrain.length) ? state.terrain : null
    }
    if (!terrain) {
      // 无地形数据兜底
      const dir = this.calculateDirection(hero.position, target)
      const np = this.clampPos(hero.position.x + dir.x, hero.position.y + dir.y)
      if (np.x !== hero.position.x || np.y !== hero.position.y) {
        state.moveHero(hero.id, np)
        return true
      }
      return false
    }

    const bound = this.getMapBound()
    // 检查格子是否可通行且未被其他单位占用
    const isWalkable = (x: number, y: number): boolean => {
      if (x < 0 || x > bound || y < 0 || y > bound) return false
      if (!isPassable(terrain[y]?.[x] as any)) return false
      // 检查是否被其他英雄占用
      const occupied = state.heroes.some(h => h.id !== hero.id && h.position.x === x && h.position.y === y)
      if (occupied) return false
      return true
    }

    // 候选方向：优先主方向，其次绕路方向（顺时针尝试）
    const mainDir = this.calculateDirection(hero.position, target)
    const candidates: Position[] = []

    // 主方向（斜向或直向）
    if (mainDir.x !== 0 || mainDir.y !== 0) {
      candidates.push({ x: hero.position.x + mainDir.x, y: hero.position.y + mainDir.y })
    }
    // 如果是斜向，也尝试单轴方向（绕开对角障碍）
    if (mainDir.x !== 0 && mainDir.y !== 0) {
      candidates.push({ x: hero.position.x + mainDir.x, y: hero.position.y })
      candidates.push({ x: hero.position.x, y: hero.position.y + mainDir.y })
    }
    // 备选绕路方向（顺时针90°、逆时针90°、反方向）
    const perpendiculars = [
      { x: -mainDir.y, y: mainDir.x },   // 顺时针90°
      { x: mainDir.y, y: -mainDir.x },   // 逆时针90°
      { x: mainDir.x !== 0 ? mainDir.x : 1, y: 0 },  // x轴正方向
      { x: mainDir.x !== 0 ? -mainDir.x : -1, y: 0 }, // x轴负方向
      { x: 0, y: mainDir.y !== 0 ? mainDir.y : 1 },  // y轴正方向
      { x: 0, y: mainDir.y !== 0 ? -mainDir.y : -1 }, // y轴负方向
    ]
    perpendiculars.forEach(p => {
      const np = { x: hero.position.x + p.x, y: hero.position.y + p.y }
      // 去重
      if (!candidates.some(c => c.x === np.x && c.y === np.y)) {
        candidates.push(np)
      }
    })

    // 尝试每个候选位置
    for (const np of candidates) {
      if (isWalkable(np.x, np.y)) {
        state.moveHero(hero.id, np)
        return true
      }
    }

    // 所有方向都被阻挡，不动
    return false
  }
}
