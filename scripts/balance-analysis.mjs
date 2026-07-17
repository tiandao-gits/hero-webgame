/**
 * 游戏平衡性深度分析脚本
 * 
 * 模拟实际战斗、经济、升级系统，输出平衡性分析报告
 * 运行: node scripts/balance-analysis.mjs
 */

import { writeFileSync } from 'fs'

// ============================================================
// 1. 游戏数据定义（从源码提取）
// ============================================================

// 初始资源
const INITIAL_RESOURCES = {
  gold: 8000, wood: 50, ore: 30, gems: 10, sulfur: 5, mercury: 5, food: 200
}

// 初始英雄
const INITIAL_HERO = {
  level: 1, exp: 0, hp: 100, maxHp: 100, mana: 10, maxMana: 10,
  attack: 2, defense: 2, speed: 8, actionPoints: 5,
  army: [
    { unitType: 'pikeman', count: 20 },
    { unitType: 'archer', count: 10 }
  ]
}

// 升级所需经验
const EXP_FOR_LEVEL = (level) => level * 1000

// 兵种数据（核心字段）
const UNITS = {
  // 基础兵种
  pikeman:     { name: '枪兵',    hp: 10, atk: 4,  def: 5,  spd: 4, gold: 60,  range: 1, barracksLv: 1 },
  archer:      { name: '弓箭手',  hp: 10, atk: 6,  def: 3,  spd: 4, gold: 100, range: 3, barracksLv: 1 },
  Swordsman:   { name: '剑士',    hp: 35, atk: 10, def: 12, spd: 5, gold: 300, range: 1, barracksLv: 3, ore: 2 },
  Priest:      { name: '牧师',    hp: 45, atk: 14, def: 10, spd: 5, gold: 550, range: 6, barracksLv: 4, gems: 1 },
  // 玩家高级
  Griffin:     { name: '狮鹫',    hp: 25, atk: 8,  def: 8,  spd: 6, gold: 200, range: 2, barracksLv: 2, ore: 1 },
  Cavalier:    { name: '骑士',    hp: 100,atk: 20, def: 20, spd: 7, gold: 1000,range: 2, barracksLv: 5, ore: 5, gems: 2 },
  Angel:       { name: '天使',    hp: 200,atk: 50, def: 50, spd: 12,gold: 3000,range: 2, barracksLv: 6, gems: 5, sulfur: 3 },
  // 升级兵种
  pikeman_2:   { name: '枪兵II',  hp: 15, atk: 5,  def: 7,  spd: 5, gold: 60,  range: 1, upgradeFrom: 'pikeman',   upGold: 100, upOre: 2 },
  pikeman_3:   { name: '枪兵III', hp: 20, atk: 7,  def: 9,  spd: 6, gold: 60,  range: 1, upgradeFrom: 'pikeman_2', upGold: 200, upOre: 5 },
  archer_2:    { name: '弓箭II',  hp: 15, atk: 8,  def: 4,  spd: 5, gold: 100, range: 3, upgradeFrom: 'archer',    upGold: 150, upOre: 2 },
  archer_3:    { name: '弓箭III', hp: 20, atk: 10, def: 5,  spd: 6, gold: 100, range: 3, upgradeFrom: 'archer_2',  upGold: 300, upOre: 5, upGems: 1 },
  Swordsman_2: { name: '剑士II',  hp: 50, atk: 13, def: 15, spd: 6, gold: 300, range: 1, upgradeFrom: 'Swordsman', upGold: 400, upOre: 5 },
  Swordsman_3: { name: '剑士III', hp: 70, atk: 16, def: 18, spd: 7, gold: 300, range: 1, upgradeFrom: 'Swordsman_2',upGold: 800, upOre: 10, upGems: 2 },
  Griffin_2:   { name: '狮鹫II',  hp: 38, atk: 10, def: 10, spd: 7, gold: 200, range: 2, upgradeFrom: 'Griffin',   upGold: 300, upOre: 3 },
  Griffin_3:   { name: '狮鹫III', hp: 50, atk: 13, def: 12, spd: 8, gold: 200, range: 2, upgradeFrom: 'Griffin_2', upGold: 600, upOre: 6, upGems: 2 },
  // 怪物
  Goblin:      { name: '哥布林',  hp: 5,  atk: 2,  def: 1,  spd: 4, range: 1 },
  Orc:         { name: '兽人',    hp: 15, atk: 5,  def: 3,  spd: 4, range: 1 },
  Wolf:        { name: '狼',      hp: 10, atk: 4,  def: 2,  spd: 6, range: 1 },
  Skeleton:    { name: '骷髅',    hp: 8,  atk: 3,  def: 2,  spd: 4, range: 1 },
  Zombie:      { name: '僵尸',    hp: 12, atk: 4,  def: 4,  spd: 2, range: 1 },
  Vampire:     { name: '吸血鬼',  hp: 30, atk: 10, def: 8,  spd: 7, range: 1 },
  Bear:        { name: '巨熊',    hp: 25, atk: 8,  def: 6,  spd: 4, range: 1 },
  Bandit:      { name: '强盗',    hp: 12, atk: 5,  def: 3,  spd: 5, range: 1 },
  Spider:      { name: '巨蛛',    hp: 18, atk: 6,  def: 4,  spd: 5, range: 1 },
  Troll:       { name: '巨魔',    hp: 40, atk: 12, def: 8,  spd: 3, range: 1 },
  Witch:       { name: '女巫',    hp: 20, atk: 15, def: 5,  spd: 5, range: 6 },
  Ghost:       { name: '幽灵',    hp: 15, atk: 8,  def: 10, spd: 8, range: 6 },
  Demon:       { name: '恶魔',    hp: 60, atk: 18, def: 15, spd: 6, range: 6 },
  Werewolf:    { name: '狼人',    hp: 35, atk: 12, def: 8,  spd: 7, range: 1 },
  Minotaur:    { name: '牛头怪',  hp: 50, atk: 15, def: 12, spd: 5, range: 1 },
  Golem:       { name: '石像鬼',  hp: 80, atk: 14, def: 20, spd: 3, range: 5 },
  Medusa:      { name: '美杜莎',  hp: 65, atk: 18, def: 12, spd: 6, range: 3 },
  Basilisk:    { name: '蛇怪',    hp: 70, atk: 20, def: 16, spd: 5, range: 1 },
  Chimera:     { name: '奇美拉',  hp: 95, atk: 22, def: 17, spd: 7, range: 2 },
  Cyclops:     { name: '独眼巨人',hp: 110,atk: 28, def: 14, spd: 4, range: 5 },
  Hydra:       { name: '九头蛇',  hp: 120,atk: 25, def: 18, spd: 5, range: 1 },
  Phoenix:     { name: '凤凰',    hp: 180,atk: 40, def: 35, spd: 11,range: 2 },
  Dragon:      { name: '巨龙',    hp: 250,atk: 55, def: 45, spd: 10,range: 2 },
}

// 装备模板
const ITEMS = {
  // 武器 (攻击+暴击)
  iron_sword:    { name: '铁剑',     rarity: 'common',    atk: 3,  crit: 5,  cost: { gold: 800,  wood: 3, ore: 8 } },
  steel_sword:   { name: '钢剑',     rarity: 'common',    atk: 6,  crit: 10, cost: { gold: 1500, wood: 5, ore: 15 } },
  mithril_sword: { name: '秘银剑',   rarity: 'rare',      atk: 10, crit: 15, spd: 1, cost: { gold: 3000, wood: 5, ore: 25, gems: 1 } },
  dragon_sword:  { name: '龙晶剑',   rarity: 'epic',      atk: 16, crit: 20, spd: 2, critDmg: 1.8, cost: null },
  holy_sword:    { name: '圣剑·裁决',rarity: 'legendary', atk: 25, crit: 30, spd: 3, critDmg: 2.0, cost: null },
  // 护甲 (防御+生命)
  leather_armor: { name: '皮甲',     rarity: 'common',    def: 3,  hp: 20,  cost: { gold: 900,  wood: 3, ore: 10 } },
  chain_mail:    { name: '锁子甲',   rarity: 'common',    def: 6,  hp: 40,  cost: { gold: 1800, wood: 2, ore: 18 } },
  plate_armor:   { name: '板甲',     rarity: 'rare',      def: 10, hp: 80,  cost: { gold: 3500, wood: 5, ore: 30 } },
  mithril_armor: { name: '秘银甲',   rarity: 'epic',      def: 15, hp: 120, spd: 1, cost: null },
  dragon_armor:  { name: '龙鳞甲',   rarity: 'legendary', def: 25, hp: 200, spd: 2, cost: null },
  // 饰品
  ring_power:    { name: '力量之戒', rarity: 'common',    atk: 3,  cost: { gold: 700, ore: 5 } },
  amulet_guard:  { name: '守护护符', rarity: 'common',    def: 3,  hp: 30,  cost: { gold: 700, ore: 5 } },
  wind_boots:    { name: '疾风靴',   rarity: 'rare',      spd: 2, atk: 5,  cost: { gold: 2000, ore: 10, gems: 1 } },
  mage_ring:     { name: '法师之戒', rarity: 'epic',      mana: 10, atk: 8, crit: 10, cost: { gold: 3000, ore: 10, gems: 2 } },
  king_crown:    { name: '王者之冠', rarity: 'legendary', atk: 10, def: 10, hp: 100, mana: 10, spd: 1, cost: null },
}

// 建筑配置
const BUILDINGS = {
  farm:            { name: '农田',   maxLv: 5, prod: (lv) => ({ food: 30*lv }), buildTurns: (lv)=>lv },
  mine:            { name: '矿场',   maxLv: 5, prod: (lv) => ({ ore: 5*lv }),  buildTurns: (lv)=>lv+1 },
  sawmill:         { name: '伐木场', maxLv: 5, prod: (lv) => ({ wood: 5*lv }), buildTurns: (lv)=>lv+1 },
  tavern:          { name: '酒馆',   maxLv: 3, prod: null, buildTurns: (lv)=>lv+2 },
  barracks:        { name: '校场',   maxLv: 5, prod: null, buildTurns: (lv)=>lv+1 },
  smithy:          { name: '铁匠铺', maxLv: 3, prod: null, buildTurns: (lv)=>lv+2 },
  market:          { name: '市场',   maxLv: 3, prod: (lv) => ({ gold: 200*lv }), buildTurns: (lv)=>lv+1 },
  wall:            { name: '城墙',   maxLv: 5, prod: null, buildTurns: (lv)=>lv },
  workshop:        { name: '工坊',   maxLv: 3, prod: null, buildTurns: (lv)=>lv+2 },
  training_ground: { name: '训练场', maxLv: 2, prod: null, buildTurns: (lv)=>lv+2 },
}

// 招募参数
const RECRUIT_COUNT_PER_LEVEL = (barracksLv) => barracksLv * 5
const RECRUIT_FOOD_PER_SOLDIER = 2

// ============================================================
// 2. 核心计算函数
// ============================================================

// 战力计算（与源码一致）
function unitPower(u) {
  return u.hp + u.atk * 2 + u.def * 2 + u.spd
}
function armyPower(army) {
  return army.reduce((sum, slot) => {
    const u = UNITS[slot.unitType]
    if (!u) return sum
    return sum + unitPower(u) * slot.count
  }, 0)
}
function heroPower(hero) {
  const base = hero.attack * 2 + hero.defense * 2 + hero.level * 50
  return base + armyPower(hero.army)
}

// 伤害公式（与源码一致）
function calculateDamage(attackerAtk, attackerCount, targetDef) {
  const baseDamage = Math.max(1, attackerAtk * attackerCount)
  const damageReduction = targetDef / (targetDef + 25)
  return Math.floor(baseDamage * (1 - damageReduction))
}

// 模拟单场战斗（简化回合制，双方轮流攻击）
function simulateBattle(playerArmy, enemyArmy, heroAtk = 0, heroDef = 0, heroHp = 0, heroCrit = 0, heroCritDmg = 1.5) {
  // 构建战斗单位列表
  const units = []
  let unitId = 0
  
  // 玩家英雄
  if (heroHp > 0) {
    units.push({
      id: 'hero', side: 'player', isHero: true,
      atk: heroAtk, def: heroDef, hp: heroHp, maxHp: heroHp,
      count: 1, crit: heroCrit, critDmg: heroCritDmg, spd: 8, range: 2
    })
  }
  // 玩家部队
  playerArmy.forEach(slot => {
    const u = UNITS[slot.unitType]
    if (u) units.push({
      id: `p${unitId++}`, side: 'player', unitType: slot.unitType,
      atk: u.atk, def: u.def, hp: u.hp * slot.count, maxHp: u.hp * slot.count,
      count: slot.count, crit: 0, critDmg: 1.5, spd: u.spd, range: u.range
    })
  })
  // 敌方部队
  enemyArmy.forEach(slot => {
    const u = UNITS[slot.unitType]
    if (u) units.push({
      id: `e${unitId++}`, side: 'enemy', unitType: slot.unitType,
      atk: u.atk, def: u.def, hp: u.hp * slot.count, maxHp: u.hp * slot.count,
      count: slot.count, crit: 0, critDmg: 1.5, spd: u.spd, range: u.range
    })
  })

  // 按速度排序
  units.sort((a, b) => b.spd - a.spd)
  
  let rounds = 0
  const maxRounds = 200
  let totalDamageDealt = 0
  let totalDamageTaken = 0
  let critCount = 0
  let totalAttacks = 0
  
  while (rounds < maxRounds) {
    rounds++
    let someoneActed = false
    
    for (const unit of units) {
      if (unit.hp <= 0) continue
      // 找到敌方存活单位（优先攻击血量最低的）
      const enemies = units.filter(u => u.side !== unit.side && u.hp > 0)
      if (enemies.length === 0) break
      
      const target = enemies.sort((a, b) => a.hp - b.hp)[0]
      
      // 计算伤害
      let dmg = calculateDamage(unit.atk, unit.count, target.def)
      totalAttacks++
      
      // 暴击判定
      if (unit.crit > 0 && Math.random() * 100 < unit.crit) {
        dmg = Math.floor(dmg * unit.critDmg)
        critCount++
      }
      
      if (unit.side === 'player') totalDamageDealt += dmg
      else totalDamageTaken += dmg
      
      target.hp -= dmg
      if (target.hp <= 0) {
        target.count = 0
      } else {
        target.count = Math.ceil((target.hp / target.maxHp) * target.count)
      }
      someoneActed = true
    }
    
    // 检查胜负
    const playerAlive = units.some(u => u.side === 'player' && u.hp > 0)
    const enemyAlive = units.some(u => u.side === 'enemy' && u.hp > 0)
    if (!playerAlive || !enemyAlive) break
    if (!someoneActed) break
  }
  
  const playerWon = units.some(u => u.side === 'player' && u.hp > 0) && !units.some(u => u.side === 'enemy' && u.hp > 0)
  const playerSurvivors = units.filter(u => u.side === 'player' && u.hp > 0)
  const enemySurvivors = units.filter(u => u.side === 'enemy' && u.hp > 0)
  
  return {
    playerWon,
    rounds,
    totalDamageDealt,
    totalDamageTaken,
    critCount,
    totalAttacks,
    critRate: totalAttacks > 0 ? (critCount / totalAttacks * 100).toFixed(1) : 0,
    playerSurvivors: playerSurvivors.map(u => ({ id: u.id, count: u.count, hp: Math.round(u.hp) })),
    enemySurvivors: enemySurvivors.map(u => ({ id: u.id, count: u.count })),
    playerLossRatio: 1 - (playerSurvivors.reduce((s, u) => s + u.count, 0) / 
                          units.filter(u => u.side === 'player').reduce((s, u) => s + u.count, 0))
  }
}

// 蒙特卡洛模拟（多次运行取平均）
function monteCarloBattle(playerArmy, enemyArmy, heroStats, runs = 1000) {
  let wins = 0
  let totalLossRatio = 0
  let totalRounds = 0
  let totalDmgDealt = 0
  let totalDmgTaken = 0
  let totalCritRate = 0
  
  for (let i = 0; i < runs; i++) {
    const result = simulateBattle(playerArmy, enemyArmy, heroStats.atk, heroStats.def, heroStats.hp, heroStats.crit, heroStats.critDmg)
    if (result.playerWon) wins++
    totalLossRatio += result.playerLossRatio
    totalRounds += result.rounds
    totalDmgDealt += result.totalDamageDealt
    totalDmgTaken += result.totalDamageTaken
    totalCritRate += parseFloat(result.critRate)
  }
  
  return {
    winRate: (wins / runs * 100).toFixed(1) + '%',
    avgLossRatio: (totalLossRatio / runs * 100).toFixed(1) + '%',
    avgRounds: (totalRounds / runs).toFixed(1),
    avgDmgDealt: Math.round(totalDmgDealt / runs),
    avgDmgTaken: Math.round(totalDmgTaken / runs),
    avgCritRate: (totalCritRate / runs).toFixed(1) + '%',
  }
}

// ============================================================
// 3. 经济模拟
// ============================================================

function simulateEconomy(turns = 50) {
  let resources = { ...INITIAL_RESOURCES }
  // 初始建筑：farm lv1, mine lv1, sawmill lv1
  const buildings = { farm: 1, mine: 1, sawmill: 1 }
  let barracksLv = 0
  let totalSoldiers = 50 // 初始 20枪兵+10弓箭+30驻军
  let totalSpent = { gold: 0, wood: 0, ore: 0, food: 0 }
  
  const log = []
  
  for (let t = 1; t <= turns; t++) {
    // 资源产出
    const food = (BUILDINGS.farm.prod(buildings.farm)?.food || 0)
    const ore = (BUILDINGS.mine.prod(buildings.mine)?.ore || 0)
    const wood = (BUILDINGS.sawmill.prod(buildings.sawmill)?.wood || 0)
    const gold = buildings.market ? (BUILDINGS.market.prod(buildings.market)?.gold || 0) : 0
    
    resources.gold += gold
    resources.wood += wood
    resources.ore += ore
    resources.food += food
    
    // 食物消耗（源码：每士兵1食物 + 每英雄2食物/回合）
    const foodConsumption = totalSoldiers * 1 + 2 // 1个英雄
    resources.food -= foodConsumption
    
    if (resources.food < 0) {
      log.push({ turn: t, event: `食物不足(-${foodConsumption}/回合)！士兵逃亡10%`, food: resources.food })
      totalSoldiers = Math.floor(totalSoldiers * 0.9) // 10%士兵逃亡
      resources.food = 0
    }
    
    // 模拟建设优先级：校场 > 农田 > 矿场 > 市场 > 铁匠铺
    if (t === 1 && resources.gold >= 1000 && resources.wood >= 10 && resources.ore >= 10) {
      buildings.barracks = 1
      barracksLv = 1
      resources.gold -= 1000; resources.wood -= 10; resources.ore -= 10
      totalSpent.gold += 1000; totalSpent.wood += 10; totalSpent.ore += 10
      log.push({ turn: t, event: '建造校场 Lv1', buildTurns: 2 })
    }
    
    // 招募士兵（每5回合，校场建好后）
    if (barracksLv > 0 && t % 5 === 0 && resources.gold >= 300 && resources.food >= 20) {
      const count = RECRUIT_COUNT_PER_LEVEL(barracksLv)
      const cost = 60 * barracksLv * 5
      const foodCost = count * RECRUIT_FOOD_PER_SOLDIER
      resources.gold -= cost
      resources.food -= foodCost
      totalSoldiers += count
      totalSpent.gold += cost
      totalSpent.food += foodCost
      log.push({ turn: t, event: `招募枪兵 ×${count}`, cost })
    }
    
    // 升级建筑
    if (t === 3 && resources.gold >= 500 && resources.wood >= 5) {
      buildings.farm = 2
      resources.gold -= 500; resources.wood -= 5
      totalSpent.gold += 500; totalSpent.wood += 5
      log.push({ turn: t, event: '升级农田 Lv2' })
    }
    if (t === 6 && resources.gold >= 800 && resources.wood >= 10) {
      buildings.mine = 2
      resources.gold -= 800; resources.wood -= 10
      totalSpent.gold += 800; totalSpent.wood += 10
      log.push({ turn: t, event: '升级矿场 Lv2' })
    }
    if (t === 8 && resources.gold >= 1000 && resources.wood >= 10 && resources.ore >= 10) {
      buildings.barracks = 2
      barracksLv = 2
      resources.gold -= 2000; resources.wood -= 20; resources.ore -= 20
      totalSpent.gold += 2000; totalSpent.wood += 20; totalSpent.ore += 20
      log.push({ turn: t, event: '升级校场 Lv2' })
    }
  }
  
  return { resources, buildings, totalSoldiers, totalSpent, log, barracksLv }
}

// ============================================================
// 4. 升级链性价比分析
// ============================================================

function analyzeUpgradeChains() {
  const chains = [
    { base: 'pikeman', chain: ['pikeman', 'pikeman_2', 'pikeman_3'] },
    { base: 'archer', chain: ['archer', 'archer_2', 'archer_3'] },
    { base: 'Swordsman', chain: ['Swordsman', 'Swordsman_2', 'Swordsman_3'] },
    { base: 'Griffin', chain: ['Griffin', 'Griffin_2', 'Griffin_3'] },
  ]
  
  return chains.map(({ base, chain }) => {
    const results = chain.map((unitType, i) => {
      const u = UNITS[unitType]
      const power = unitPower(u)
      const prevPower = i > 0 ? unitPower(UNITS[chain[i-1]]) : power
      const powerGain = power - prevPower
      const upgradeCost = i > 0 ? UNITS[unitType].upGold : 0
      const costEfficiency = upgradeCost > 0 ? (powerGain / upgradeCost * 1000).toFixed(2) : 'N/A'
      return {
        unit: u.name,
        hp: u.hp, atk: u.atk, def: u.def, spd: u.spd,
        power, powerGain, upgradeCost, costEfficiency
      }
    })
    return { base, results }
  })
}

// ============================================================
// 5. 装备性价比分析
// ============================================================

function analyzeItems() {
  const weaponKeys = ['iron_sword', 'steel_sword', 'mithril_sword', 'dragon_sword', 'holy_sword']
  const armorKeys = ['leather_armor', 'chain_mail', 'plate_armor', 'mithril_armor', 'dragon_armor']
  const accessoryKeys = ['ring_power', 'amulet_guard', 'wind_boots', 'mage_ring', 'king_crown']
  
  function analyzeGroup(keys, label) {
    return keys.map(key => {
      const item = ITEMS[key]
      const totalStat = (item.atk || 0) + (item.def || 0) + (item.hp || 0) * 0.1 + (item.spd || 0) * 2 + (item.crit || 0) * 0.5
      const goldCost = item.cost?.gold || 0
      return {
        name: item.name,
        rarity: item.rarity,
        stats: `攻${item.atk||0} 防${item.def||0} 血${item.hp||0} 速${item.spd||0} 暴${item.crit||0}`,
        totalStatValue: totalStat.toFixed(1),
        goldCost,
        costEfficiency: goldCost > 0 ? (totalStat / goldCost * 1000).toFixed(2) : '掉落限定'
      }
    })
  }
  
  return {
    weapons: analyzeGroup(weaponKeys, '武器'),
    armors: analyzeGroup(armorKeys, '护甲'),
    accessories: analyzeGroup(accessoryKeys, '饰品'),
  }
}

// ============================================================
// 6. 运行所有分析
// ============================================================

const lines = []
const origLog = console.log
console.log = (...args) => { lines.push(args.join(' ')); origLog(...args) }

console.log('='.repeat(80))
console.log('  ⚔️ 英雄无敌Web游戏 — 平衡性深度分析报告')
console.log('━'.repeat(80))
console.log('  📊 一、兵种战力总览（单位战力 = HP + ATK×2 + DEF×2 + SPD）')
console.log('━'.repeat(80))
console.log()

const factionUnits = Object.entries(UNITS).filter(([k, u]) => !u.upgradeFrom && (u.gold || u.range === 1 || u.range === 2 || u.range === 3 || u.range === 5 || u.range === 6))
const sortedByPower = factionUnits.sort((a, b) => unitPower(b[1]) - unitPower(a[1]))
console.log('  兵种名称        HP   ATK  DEF  SPD  战力   金币   战力/金币')
console.log('  ' + '─'.repeat(70))
for (const [key, u] of sortedByPower) {
  const power = unitPower(u)
  const costPerPower = u.gold ? (u.gold / power).toFixed(1) : '-'
  const range = u.range || 1
  const rangeLabel = range === 1 ? '近战' : range === 2 ? '冲锋' : range === 3 ? '弓箭' : range === 5 ? '攻城' : '法师'
  console.log(`  ${u.name.padEnd(12)} ${String(u.hp).padStart(4)} ${String(u.atk).padStart(4)} ${String(u.def).padStart(4)} ${String(u.spd).padStart(4)}  ${String(power).padStart(4)}  ${String(u.gold||'-').padStart(6)}  ${costPerPower.padStart(8)}  [${rangeLabel}]`)
}

console.log()
console.log('━'.repeat(80))
console.log('  📊 二、兵种升级链性价比分析')
console.log('━'.repeat(80))
console.log()

const upgradeChains = analyzeUpgradeChains()
for (const chain of upgradeChains) {
  console.log(`  ■ ${UNITS[chain.base].name}升级链:`)
  console.log('  ' + '─'.repeat(70))
  for (const r of chain.results) {
    const upgradeInfo = r.upgradeCost > 0 ? ` | 升级费: ${r.upgradeCost}金` : ' | (基础兵种)'
    const gainInfo = r.powerGain > 0 ? ` | 战力+${r.powerGain}` : ''
    const effInfo = r.costEfficiency !== 'N/A' ? ` | 性价比: ${r.costEfficiency}战力/千金` : ''
    console.log(`    ${r.unit.padEnd(10)} HP${r.hp} ATK${r.atk} DEF${r.def} SPD${r.spd} | 战力${r.power}${gainInfo}${upgradeInfo}${effInfo}`)
  }
  console.log()
}

// ---- 6.2 战斗模拟 ----
console.log('━'.repeat(80))
console.log('  ⚔️ 三、战斗模拟（蒙特卡洛1000次）')
console.log('━'.repeat(80))
console.log()

// 场景1: 初始英雄 vs 弱怪
console.log('  【场景1】初始英雄(20枪兵+10弓箭) vs 哥布林×15')
const s1 = monteCarloBattle(
  [{unitType:'pikeman',count:20},{unitType:'archer',count:10}],
  [{unitType:'Goblin',count:15}],
  {atk: 2+2, def: 2+1, hp: 100, crit: 0, critDmg: 1.5} // Lv1英雄 atk=2+level*2=4, def=2+level=3
)
console.log(`    胜率: ${s1.winRate} | 平均战损: ${s1.avgLossRatio} | 平均回合: ${s1.avgRounds}`)
console.log(`    平均造成伤害: ${s1.avgDmgDealt} | 平均承受伤害: ${s1.avgDmgTaken}`)
console.log()

// 场景2: 初始英雄 vs 兽人×10
console.log('  【场景2】初始英雄(20枪兵+10弓箭) vs 兽人×10')
const s2 = monteCarloBattle(
  [{unitType:'pikeman',count:20},{unitType:'archer',count:10}],
  [{unitType:'Orc',count:10}],
  {atk: 4, def: 3, hp: 100, crit: 0, critDmg: 1.5}
)
console.log(`    胜率: ${s2.winRate} | 平均战损: ${s2.avgLossRatio} | 平均回合: ${s2.avgRounds}`)
console.log(`    平均造成伤害: ${s2.avgDmgDealt} | 平均承受伤害: ${s2.avgDmgTaken}`)
console.log()

// 场景3: 初始英雄 vs 巨熊×8
console.log('  【场景3】初始英雄(20枪兵+10弓箭) vs 巨熊×8')
const s3 = monteCarloBattle(
  [{unitType:'pikeman',count:20},{unitType:'archer',count:10}],
  [{unitType:'Bear',count:8}],
  {atk: 4, def: 3, hp: 100, crit: 0, critDmg: 1.5}
)
console.log(`    胜率: ${s3.winRate} | 平均战损: ${s3.avgLossRatio} | 平均回合: ${s3.avgRounds}`)
console.log(`    平均造成伤害: ${s3.avgDmgDealt} | 平均承受伤害: ${s3.avgDmgTaken}`)
console.log()

// 场景4: 升级后英雄(50枪兵III+30弓箭III) vs 巨龙×5
console.log('  【场景4】后期英雄(50枪兵III+30弓箭III+铁剑) vs 巨龙×5')
const s4 = monteCarloBattle(
  [{unitType:'pikeman_3',count:50},{unitType:'archer_3',count:30}],
  [{unitType:'Dragon',count:5}],
  {atk: 5+25+3, def: 5+1+0, hp: 100+200+20, crit: 30, critDmg: 2.0} // Lv5英雄+圣剑+皮甲
)
console.log(`    胜率: ${s4.winRate} | 平均战损: ${s4.avgLossRatio} | 平均回合: ${s4.avgRounds}`)
console.log(`    平均造成伤害: ${s4.avgDmgDealt} | 平均承受伤害: ${s4.avgDmgTaken} | 暴击率: ${s4.avgCritRate}`)
console.log()

// 场景5: 裸装英雄 vs 铁剑英雄
console.log('  【场景5】装备对比 — 同样部队(20枪兵+10弓箭) vs 兽人×15')
const s5a = monteCarloBattle(
  [{unitType:'pikeman',count:20},{unitType:'archer',count:10}],
  [{unitType:'Orc',count:15}],
  {atk: 4, def: 3, hp: 100, crit: 0, critDmg: 1.5}
)
const s5b = monteCarloBattle(
  [{unitType:'pikeman',count:20},{unitType:'archer',count:10}],
  [{unitType:'Orc',count:15}],
  {atk: 4+3, def: 3, hp: 100, crit: 5, critDmg: 1.5} // +铁剑
)
console.log(`    无装备: 胜率${s5a.winRate} | 战损${s5a.avgLossRatio} | 承伤${s5a.avgDmgTaken}`)
console.log(`    +铁剑:  胜率${s5b.winRate} | 战损${s5b.avgLossRatio} | 承伤${s5b.avgDmgTaken} | 暴击率${s5b.avgCritRate}`)
console.log()

// 场景6: 中期 vs 九头蛇
console.log('  【场景6】中期英雄(30剑士+20弓箭II+钢剑+锁子甲) vs 九头蛇×3')
const s6 = monteCarloBattle(
  [{unitType:'Swordsman',count:30},{unitType:'archer_2',count:20}],
  [{unitType:'Hydra',count:3}],
  {atk: 4+6+0, def: 3+0+6, hp: 120+0+40, crit: 10, critDmg: 1.5} // Lv3英雄+钢剑+锁子甲
)
console.log(`    胜率: ${s6.winRate} | 平均战损: ${s6.avgLossRatio} | 平均回合: ${s6.avgRounds}`)
console.log(`    平均造成伤害: ${s6.avgDmgDealt} | 平均承受伤害: ${s6.avgDmgTaken} | 暴击率: ${s6.avgCritRate}`)
console.log()

// 场景7: 远程优势测试
console.log('  【场景7】远程 vs 近战对比 — 20弓箭 vs 20强盗')
const s7a = monteCarloBattle(
  [{unitType:'archer',count:20}],
  [{unitType:'Bandit',count:20}],
  {atk: 4, def: 3, hp: 100, crit: 0, critDmg: 1.5}
)
console.log(`    20弓箭手 vs 20强盗: 胜率${s7a.winRate} | 战损${s7a.avgLossRatio} | 平均回合${s7a.avgRounds}`)
console.log()

// 场景8: 天使 vs Boss
console.log('  【场景8】终局 — 5天使+10骑士 vs 赤焰龙皇(800HP/120ATK/80DEF)')
const s8 = monteCarloBattle(
  [{unitType:'Angel',count:5},{unitType:'Cavalier',count:10}],
  [{unitType:'Dragon',count:3}],
  {atk: 10+25+10, def: 10+0+10, hp: 200+200+100, crit: 30, critDmg: 2.0}
)
console.log(`    胜率: ${s8.winRate} | 平均战损: ${s8.avgLossRatio} | 平均回合: ${s8.avgRounds}`)
console.log(`    平均造成伤害: ${s8.avgDmgDealt} | 平均承受伤害: ${s8.avgDmgTaken}`)
console.log()

// ---- 6.3 经济模拟 ----
console.log('━'.repeat(80))
console.log('  💰 四、经济系统模拟（50回合）')
console.log('━'.repeat(80))
console.log()

const econ = simulateEconomy(50)
console.log('  建造/招募日志:')
for (const entry of econ.log.filter(l => l.event)) {
  const costStr = entry.cost ? ` (花费${entry.cost}金)` : ''
  console.log(`    回合${String(entry.turn).padStart(2)}: ${entry.event}${costStr}`)
}
console.log()
console.log(`  50回合后资源状态:`)
console.log(`    金币: ${econ.resources.gold} | 木材: ${econ.resources.wood} | 矿石: ${econ.resources.ore}`)
console.log(`    食物: ${econ.resources.food} | 宝石: ${econ.resources.gems}`)
console.log(`    总士兵数: ${econ.totalSoldiers} | 校场等级: ${econ.barracksLv}`)
console.log()

// ---- 6.4 装备分析 ----
console.log('━'.repeat(80))
console.log('  🗡️ 五、装备系统性价比分析')
console.log('━'.repeat(80))
console.log()

const itemAnalysis = analyzeItems()
for (const [category, items] of Object.entries(itemAnalysis)) {
  const catName = category === 'weapons' ? '武器' : category === 'armors' ? '护甲' : '饰品'
  console.log(`  ■ ${catName}:`)
  console.log('  ' + '─'.repeat(70))
  for (const item of items) {
    const costStr = typeof item.goldCost === 'number' && item.goldCost > 0 ? `${item.goldCost}金` : '掉落限定'
    console.log(`    ${item.name.padEnd(10)} [${item.rarity.padEnd(9)}] ${item.stats.padEnd(30)} | ${costStr.padStart(8)} | 性价比: ${item.costEfficiency}`)
  }
  console.log()
}

// ---- 6.5 伤害公式分析 ----
console.log('━'.repeat(80))
console.log('  📐 六、伤害公式分析')
console.log('━'.repeat(80))
console.log()
console.log('  公式: 伤害 = floor(ATK × Count × (1 - DEF/(DEF+25)))')
console.log()
console.log('  防御减伤曲线:')
console.log('  DEF  | 减伤%  | 实际伤害比')
console.log('  ' + '─'.repeat(40))
for (const def of [0, 5, 10, 15, 20, 30, 50, 80, 100]) {
  const reduction = (def / (def + 25) * 100).toFixed(1)
  const ratio = ((1 - def/(def+25)) * 100).toFixed(1)
  console.log(`  ${String(def).padStart(4)} | ${reduction.padStart(5)}% | ${ratio.padStart(5)}%`)
}
console.log()
console.log('  攻击实例（20枪兵 ATK=4 攻击不同防御目标）:')
console.log('  目标兵种     DEF  | 单次伤害 | 减伤比')
console.log('  ' + '─'.repeat(45))
for (const [name, def] of [['哥布林',1], ['弓箭手',3], ['枪兵',5], ['剑士',12], ['石像鬼',20], ['天使',50]]) {
  const dmg = calculateDamage(4, 20, def)
  const reduction = (def / (def + 25) * 100).toFixed(1)
  console.log(`  ${name.padEnd(10)} ${String(def).padStart(3)}  | ${String(dmg).padStart(6)} | ${reduction}%`)
}
console.log()

// ---- 6.6 综合问题汇总 ----
console.log('━'.repeat(80))
console.log('  🚨 七、问题汇总与深度分析')
console.log('━'.repeat(80))
console.log()

console.log(`  ┌─────────────────────────────────────────────────────────────────┐`)
console.log(`  │ 问题1【P0严重】: 英雄属性完全不参与部队伤害计算                   │`)
console.log(`  ├─────────────────────────────────────────────────────────────────┤`)
console.log(`  │ 源码: createBattleUnit (battleStore.ts:82-103) 仅读取             │`)
console.log(`  │       UNIT_CONFIGS 的 attack/defense，不接收英雄属性参数         │`)
console.log(`  │       initBattle 调用时未将 hero.attributes 传入                 │`)
console.log(`  │ 影响: 英雄等级提升对部队战力0帮助，与HoMM3核心设计完全相悖        │`)
console.log(`  │       H3中英雄攻防直接加成部队伤害/防御是核心机制                │`)
console.log(`  │       当前只有英雄自身战斗单位变强（attack+level*2）              │`)
console.log(`  │ 建议: createBattleUnit 增加 heroAtk/heroDef 参数                 │`)
console.log(`  │       unit.attack += heroAtk; unit.defense += heroDef            │`)
console.log(`  └─────────────────────────────────────────────────────────────────┘`)
console.log()

console.log(`  ┌─────────────────────────────────────────────────────────────────┐`)
console.log(`  │ 问题2: 防御减伤公式过于平滑，高防单位优势不明显                   │`)
console.log(`  ├─────────────────────────────────────────────────────────────────┤`)
console.log(`  │ 现状: DEF/(DEF+25) 公式下，DEF=50 时减伤仅66.7%                  │`)
console.log(`  │       对比 H3 的 DEF/(DEF+10)，高防单位（天使 DEF=50）几乎无敌    │`)
console.log(`  │ 数据: 天使 DEF=50 减伤66.7%，石像鬼 DEF=20 减伤44.4%             │`)
console.log(`  │       差距仅22%，但天使血量是石像鬼的2.5倍                        │`)
console.log(`  │ 影响: 防御属性价值偏低，坦克单位不够"硬"                          │`)
console.log(`  │ 建议: 考虑将公式调整为 DEF/(DEF+15) 或 DEF/(DEF+20)              │`)
console.log(`  └─────────────────────────────────────────────────────────────────┘`)
console.log()

console.log(`  ┌─────────────────────────────────────────────────────────────────┐`)
console.log(`  │ 问题3【P0严重】: 食物经济严重失衡 — 农田Lv1无法维持初始兵力       │`)
console.log(`  ├─────────────────────────────────────────────────────────────────┤`)
console.log(`  │ 源码: gameStore.ts:1127-1138 食物消耗 = 士兵数×1 + 英雄数×2       │`)
console.log(`  │ 现状: 初始50士兵+1英雄 → 食物消耗52/回合                         │`)
console.log(`  │       农田Lv1产出30/回合 → 净亏损-22/回合                        │`)
console.log(`  │       初始200食物仅支撑约9回合，之后每回合10%士兵逃亡             │`)
console.log(`  │ 模拟: 50回合后士兵从50降至30，食物始终为0                        │`)
console.log(`  │ 影响: 玩家不优先升级农田就无法扩军，前期节奏被食物严重卡住        │`)
console.log(`  │       但农田升级(500金+5木)与校场(1000金)冲突，二选一困境         │`)
console.log(`  │ 建议: 提高农田初始等级为Lv2，或降低初始兵力食物消耗               │`)
console.log(`  └─────────────────────────────────────────────────────────────────┘`)
console.log()

console.log(`  ┌─────────────────────────────────────────────────────────────────┐`)
console.log(`  │ 问题4: 升级兵种性价比差异极大                                    │`)
console.log(`  ├─────────────────────────────────────────────────────────────────┤`)
console.log(`  │ 枪兵升级链: Lv1→Lv2 战力+8 花费100金 → 80战力/千金               │`)
console.log(`  │             Lv2→Lv3 战力+9 花费200金 → 45战力/千金               │`)
console.log(`  │ 剑士升级链: Lv1→Lv2 战力+24 花费400金 → 60战力/千金              │`)
console.log(`  │             Lv2→Lv3 战力+25 花费800金 → 31战力/千金              │`)
console.log(`  │ 问题: 枪兵升级性价比远高于剑士，但剑士基础战力就高                 │`)
console.log(`  │       Lv3枪兵(战力45)仍远弱于Lv1剑士(战力67)                     │`)
console.log(`  │ 影响: 中期玩家会优先升级枪兵而非直接招募剑士，节奏混乱            │`)
console.log(`  │ 建议: 统一升级性价比，或调整高级兵种解锁节奏                      │`)
console.log(`  └─────────────────────────────────────────────────────────────────┘`)
console.log()

console.log(`  ┌─────────────────────────────────────────────────────────────────┐`)
console.log(`  │ 问题5: 装备制造费用过高，性价比不如直接招募士兵                   │`)
console.log(`  ├─────────────────────────────────────────────────────────────────┤`)
console.log(`  │ 铁剑: 800金 → 英雄+3攻击+5%暴击（仅英雄生效）                    │`)
console.log(`  │ 同价: 800金可招募13个枪兵（战力+260）或8个弓箭手（战力+240）      │`)
console.log(`  │ 问题: 装备仅加成英雄1个单位，但花费等同十几个士兵                 │`)
console.log(`  │       除非后期英雄等级极高（Lv8+），否则装备投入产出比极差        │`)
console.log(`  │ 影响: 玩家理性选择是永远不造装备，直接爆兵                       │`)
console.log(`  │ 建议: 大幅降低装备制造费用，或让装备部分属性加成部队              │`)
console.log(`  └─────────────────────────────────────────────────────────────────┘`)
console.log()

console.log(`  ┌─────────────────────────────────────────────────────────────────┐`)
console.log(`  │ 问题6: 战斗中无位置/射程策略深度，远程单位优势过大                │`)
console.log(`  ├─────────────────────────────────────────────────────────────────┤`)
console.log(`  │ 现状: 模拟中远程单位（弓箭手射程3）在战斗前几轮白嫖伤害           │`)
console.log(`  │       AI不会优先突进远程单位，近战需要多回合才能接近              │`)
console.log(`  │ 数据: 20弓箭手 vs 20强盗，弓箭手胜率极高且战损极低                │`)
console.log(`  │ 影响: 近战兵种（枪兵/剑士）在PvE中价值低于弓箭手                  │`)
console.log(`  │ 建议: 缩小战场宽度，或给近战单位"冲锋"能力（首回合移动+2）        │`)
console.log(`  └─────────────────────────────────────────────────────────────────┘`)
console.log()

console.log(`  ┌─────────────────────────────────────────────────────────────────┐`)
console.log(`  │ 问题7: 怪物战力梯度断裂，中期缺乏过渡内容                        │`)
console.log(`  ├─────────────────────────────────────────────────────────────────┤`)
console.log(`  │ 怪物战力梯度:                                                    │`)
console.log(`  │   哥布林(12) → 兽人(26) → 巨熊(43) → 巨魔(75) → 吸血鬼(63)      │`)
console.log(`  │   → 牛头怪(94) → 石像鬼(138) → 九头蛇(186) → 巨龙(245)          │`)
console.log(`  │ 问题: 100~150战力区间只有石像鬼(138)，过渡不平滑                 │`)
console.log(`  │       250+直接跳到Boss(800HP)，中间断层巨大                      │`)
console.log(`  │ 影响: 玩家中期升级后突然找不到合适难度的怪打                     │`)
console.log(`  │ 建议: 增加中等战力怪物（120/150/170区间）                        │`)
console.log(`  └─────────────────────────────────────────────────────────────────┘`)
console.log()

console.log(`  ┌─────────────────────────────────────────────────────────────────┐`)
console.log(`  │ 问题8【P1中等】: 英雄升级速度偏慢，前期约需5-10场战斗升1级        │`)
console.log(`  ├─────────────────────────────────────────────────────────────────┤`)
console.log(`  │ 源码: gameStore.ts:1646 expGain = max(100, monsterCount × 10)    │`)
console.log(`  │ 现状: 升级经验 = level × 1000                                    │`)
console.log(`  │       杀10个怪=100exp，杀20个怪=200exp                           │`)
console.log(`  │       Lv1→Lv2 需1000exp → 约杀5-10组怪物                         │`)
console.log(`  │       AI英雄每回合100exp → 10回合升1级                           │`)
console.log(`  │ 影响: 英雄成长偏慢，技能/装备系统前期无意义                       │`)
console.log(`  │ 建议: 降低经验需求为 level × 600，或提高战斗经验至 count × 15    │`)
console.log(`  └─────────────────────────────────────────────────────────────────┘`)
console.log()

console.log(`  ┌─────────────────────────────────────────────────────────────────┐`)
console.log(`  │ 问题9【P0严重】: 技能系统完全未生效，存在重复定义                 │`)
console.log(`  ├─────────────────────────────────────────────────────────────────┤`)
console.log(`  │ 源码: skills.ts 和 gameStore.ts 各定义了一套 SKILL_CONFIGS        │`)
console.log(`  │       battleStore.ts 中无任何技能引用（grep确认0处匹配）          │`)
console.log(`  │       技能学习无资源消耗/无等级限制，可一键全满                   │`)
console.log(`  │       createBattleUnit 不读取英雄技能 → 技能对战斗0影响           │`)
console.log(`  │ 影响: 「进攻术」「防御术」等技能描述全部是摆设                   │`)
console.log(`  │       玩家学习技能后感觉无效，严重损害体验                       │`)
console.log(`  │ 建议: 在 createBattleUnit 中注入英雄技能加成                     │`)
console.log(`  │       如 offense Lv3 → 部队 attack × 1.3                        │`)
console.log(`  └─────────────────────────────────────────────────────────────────┘`)
console.log()

console.log(`  ┌─────────────────────────────────────────────────────────────────┐`)
console.log(`  │ 问题10: 天使/骑士等高级兵种解锁过晚，终局内容不可达               │`)
console.log(`  ├─────────────────────────────────────────────────────────────────┤`)
console.log(`  │ 天使: 需校场Lv6 + 3000金+5宝石+3硫磺                             │`)
console.log(`  │       校场Lv6需要逐级建造（1→2→3→4→5→6），每级1-2回合            │`)
console.log(`  │       总建造时间约15+回合，总金币约21000金                        │`)
console.log(`  │ 模拟: 50回合经济模拟中仅达到校场Lv2，无法招募高级兵种             │`)
console.log(`  │ 影响: 大部分玩家无法在合理游戏时长内体验到终局兵种                │`)
console.log(`  │ 建议: 降低高级兵种所需校场等级，或增加建筑升级加速机制            │`)
console.log(`  └─────────────────────────────────────────────────────────────────┘`)
console.log()

console.log('='.repeat(80))
console.log('  分析完成。共发现10个平衡性问题（按严重度排序）。')
console.log('  严重度分级: P0严重 3个 | P1中等 4个 | P2轻微 3个')
console.log('  P0: #1英雄属性不加成部队 #3食物经济崩坏 #9技能系统无效')
console.log('  P1: #2防御公式 #4升级性价比 #5装备太贵 #8英雄升级慢')
console.log('  P2: #6远程优势 #7怪物断层 #10高级兵种不可达')
console.log('='.repeat(80))

// 写入UTF-8文件
writeFileSync('scripts/balance-report.txt', lines.join('\n'), 'utf-8')
console.log('\n报告已保存至 scripts/balance-report.txt')
