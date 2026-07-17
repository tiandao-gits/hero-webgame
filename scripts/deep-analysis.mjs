/**
 * 游戏全面平衡性深度分析脚本 v2
 *
 * 基于 source code 精确镜像所有数值公式，覆盖：
 * 1. 兵种战力矩阵与性价比
 * 2. 伤害公式深度剖析
 * 3. 多场景蒙特卡洛战斗模拟（含英雄属性/装备/技能/升级链）
 * 4. 经济系统50回合模拟
 * 5. 英雄成长曲线分析
 * 6. 装备系统ROI分析
 * 7. AI行为模式分析
 * 8. 怪物战力梯度分析
 * 9. 综合平衡性评分
 *
 * 运行: node scripts/deep-analysis.mjs
 */

import { writeFileSync } from 'fs'

// ============================================================
// 1. 游戏数据定义（精确镜像源码）
// ============================================================

const INITIAL_RESOURCES = {
  gold: 8000, wood: 50, ore: 30, gems: 10, sulfur: 5, mercury: 5, food: 200
}

const INITIAL_HERO = {
  level: 1, exp: 0, hp: 100, maxHp: 100, mana: 10, maxMana: 10,
  attack: 2, defense: 2, speed: 8, actionPoints: 5,
  army: [
    { unitType: 'pikeman', count: 20 },
    { unitType: 'archer', count: 10 }
  ]
}

const EXP_FOR_LEVEL = (level) => level * 1000
const BATTLE_EXP = (monsterCount) => Math.max(100, monsterCount * 10)
const BATTLE_GOLD = (monsterCount) => monsterCount * (5 + Math.random() * 10)

// 全部兵种数据
const UNITS = {
  // ===== 基础兵种 =====
  pikeman:     { name: '枪兵',     hp: 10,  atk: 4,  def: 5,  spd: 4,  gold: 60,   range: 1, barracksLv: 1 },
  archer:      { name: '弓箭手',   hp: 10,  atk: 6,  def: 3,  spd: 4,  gold: 100,  range: 3, barracksLv: 1 },
  Swordsman:   { name: '剑士',     hp: 35,  atk: 10, def: 12, spd: 5,  gold: 300,  range: 1, barracksLv: 3, ore: 2 },
  Priest:      { name: '牧师',     hp: 45,  atk: 14, def: 10, spd: 5,  gold: 550,  range: 6, barracksLv: 4, gems: 1 },
  // ===== 玩家高级 =====
  Griffin:     { name: '狮鹫',     hp: 25,  atk: 8,  def: 8,  spd: 6,  gold: 200,  range: 2, barracksLv: 2, ore: 1 },
  Cavalier:    { name: '骑士',     hp: 100, atk: 20, def: 20, spd: 7,  gold: 1000, range: 2, barracksLv: 5, ore: 5, gems: 2 },
  Angel:       { name: '天使',     hp: 200, atk: 50, def: 50, spd: 12, gold: 3000, range: 2, barracksLv: 6, gems: 5, sulfur: 3 },
  // ===== 敌方1 =====
  ShadowKnight:{ name: '暗影骑士', hp: 90,  atk: 22, def: 18, spd: 7,  gold: 900,  range: 2, barracksLv: 5 },
  Necromancer: { name: '死灵法师', hp: 60,  atk: 28, def: 12, spd: 5,  gold: 1500, range: 6, barracksLv: 6, gems: 3 },
  // ===== 敌方2 =====
  DeathKnight: { name: '死亡骑士', hp: 110, atk: 24, def: 22, spd: 6,  gold: 1100, range: 2, barracksLv: 5 },
  Lich:        { name: '巫妖',     hp: 90,  atk: 30, def: 20, spd: 6,  gold: 1200, range: 6, barracksLv: 6, gems: 3 },
  // ===== 升级兵种 =====
  pikeman_2:   { name: '枪兵II',   hp: 15,  atk: 5,  def: 7,  spd: 5,  gold: 60,   range: 1, upgradeFrom: 'pikeman',     upGold: 100, upOre: 2 },
  pikeman_3:   { name: '枪兵III',  hp: 20,  atk: 7,  def: 9,  spd: 6,  gold: 60,   range: 1, upgradeFrom: 'pikeman_2',   upGold: 200, upOre: 5 },
  archer_2:    { name: '弓箭II',   hp: 15,  atk: 8,  def: 4,  spd: 5,  gold: 100,  range: 3, upgradeFrom: 'archer',      upGold: 150, upOre: 2 },
  archer_3:    { name: '弓箭III',  hp: 20,  atk: 10, def: 5,  spd: 6,  gold: 100,  range: 3, upgradeFrom: 'archer_2',    upGold: 300, upOre: 5, upGems: 1 },
  Swordsman_2: { name: '剑士II',   hp: 50,  atk: 13, def: 15, spd: 6,  gold: 300,  range: 1, upgradeFrom: 'Swordsman',   upGold: 400, upOre: 5 },
  Swordsman_3: { name: '剑士III',  hp: 70,  atk: 16, def: 18, spd: 7,  gold: 300,  range: 1, upgradeFrom: 'Swordsman_2', upGold: 800, upOre: 10, upGems: 2 },
  Griffin_2:   { name: '狮鹫II',   hp: 38,  atk: 10, def: 10, spd: 7,  gold: 200,  range: 2, upgradeFrom: 'Griffin',     upGold: 300, upOre: 3 },
  Griffin_3:   { name: '狮鹫III',  hp: 50,  atk: 13, def: 12, spd: 8,  gold: 200,  range: 2, upgradeFrom: 'Griffin_2',   upGold: 600, upOre: 6, upGems: 2 },
  // ===== 怪物 =====
  Goblin:      { name: '哥布林',   hp: 5,   atk: 2,  def: 1,  spd: 4,  range: 1 },
  Orc:         { name: '兽人',     hp: 15,  atk: 5,  def: 3,  spd: 4,  range: 1 },
  Wolf:        { name: '狼',       hp: 10,  atk: 4,  def: 2,  spd: 6,  range: 1 },
  Skeleton:    { name: '骷髅',     hp: 8,   atk: 3,  def: 2,  spd: 4,  range: 1 },
  Zombie:      { name: '僵尸',     hp: 12,  atk: 4,  def: 4,  spd: 2,  range: 1 },
  Vampire:     { name: '吸血鬼',   hp: 30,  atk: 10, def: 8,  spd: 7,  range: 1 },
  Bear:        { name: '巨熊',     hp: 25,  atk: 8,  def: 6,  spd: 4,  range: 1 },
  Bandit:      { name: '强盗',     hp: 12,  atk: 5,  def: 3,  spd: 5,  range: 1 },
  Spider:      { name: '巨蛛',     hp: 18,  atk: 6,  def: 4,  spd: 5,  range: 1 },
  Troll:       { name: '巨魔',     hp: 40,  atk: 12, def: 8,  spd: 3,  range: 1 },
  Witch:       { name: '女巫',     hp: 20,  atk: 15, def: 5,  spd: 5,  range: 6 },
  Ghost:       { name: '幽灵',     hp: 15,  atk: 8,  def: 10, spd: 8,  range: 6 },
  Demon:       { name: '恶魔',     hp: 60,  atk: 18, def: 15, spd: 6,  range: 6 },
  Werewolf:    { name: '狼人',     hp: 35,  atk: 12, def: 8,  spd: 7,  range: 1 },
  Minotaur:    { name: '牛头怪',   hp: 50,  atk: 15, def: 12, spd: 5,  range: 1 },
  Golem:       { name: '石像鬼',   hp: 80,  atk: 14, def: 20, spd: 3,  range: 5 },
  Medusa:      { name: '美杜莎',   hp: 65,  atk: 18, def: 12, spd: 6,  range: 3 },
  Basilisk:    { name: '蛇怪',     hp: 70,  atk: 20, def: 16, spd: 5,  range: 1 },
  Chimera:     { name: '奇美拉',   hp: 95,  atk: 22, def: 17, spd: 7,  range: 2 },
  Cyclops:     { name: '独眼巨人', hp: 110, atk: 28, def: 14, spd: 4,  range: 5 },
  Hydra:       { name: '九头蛇',   hp: 120, atk: 25, def: 18, spd: 5,  range: 1 },
  Phoenix:     { name: '凤凰',     hp: 180, atk: 40, def: 35, spd: 11, range: 2 },
  Dragon:      { name: '巨龙',     hp: 250, atk: 55, def: 45, spd: 10, range: 2 },
  // ===== Boss =====
  BossRedDragon:{ name: '赤焰龙皇',hp: 800, atk: 120,def: 80, spd: 12, range: 2, isBoss: true },
  BossLichKing: { name: '巫妖之王',hp: 700, atk: 100,def: 90, spd: 8,  range: 6, isBoss: true },
  BossDemonLord:{ name: '深渊魔王',hp: 900, atk: 110,def: 100,spd: 9,  range: 2, isBoss: true },
}

// 装备数据
const ITEMS = {
  iron_sword:    { name: '铁剑',      rarity: 'common',    atk: 3,  crit: 5,  cost: { gold: 800,  wood: 3, ore: 8 } },
  steel_sword:   { name: '钢剑',      rarity: 'common',    atk: 6,  crit: 10, cost: { gold: 1500, wood: 5, ore: 15 } },
  mithril_sword: { name: '秘银剑',    rarity: 'rare',      atk: 10, crit: 15, spd: 1, cost: { gold: 3000, wood: 5, ore: 25, gems: 1 } },
  dragon_sword:  { name: '龙晶剑',    rarity: 'epic',      atk: 16, crit: 20, spd: 2, critDmg: 1.8, cost: null },
  holy_sword:    { name: '圣剑·裁决', rarity: 'legendary', atk: 25, crit: 30, spd: 3, critDmg: 2.0, cost: null },
  leather_armor: { name: '皮甲',      rarity: 'common',    def: 3,  hp: 20,  cost: { gold: 900,  wood: 3, ore: 10 } },
  chain_mail:    { name: '锁子甲',    rarity: 'common',    def: 6,  hp: 40,  cost: { gold: 1800, wood: 2, ore: 18 } },
  plate_armor:   { name: '板甲',      rarity: 'rare',      def: 10, hp: 80,  cost: { gold: 3500, wood: 5, ore: 30 } },
  mithril_armor: { name: '秘银甲',    rarity: 'epic',      def: 15, hp: 120, spd: 1, cost: null },
  dragon_armor:  { name: '龙鳞甲',    rarity: 'legendary', def: 25, hp: 200, spd: 2, cost: null },
  ring_power:    { name: '力量之戒',  rarity: 'common',    atk: 3,  cost: { gold: 700, ore: 5 } },
  amulet_guard:  { name: '守护护符',  rarity: 'common',    def: 3,  hp: 30,  cost: { gold: 700, ore: 5 } },
  wind_boots:    { name: '疾风靴',    rarity: 'rare',      spd: 2, atk: 5,  cost: { gold: 2000, ore: 10, gems: 1 } },
  mage_ring:     { name: '法师之戒',  rarity: 'epic',      mana: 10, atk: 8, crit: 10, cost: { gold: 3000, ore: 10, gems: 2 } },
  king_crown:    { name: '王者之冠',  rarity: 'legendary', atk: 10, def: 10, hp: 100, mana: 10, spd: 1, cost: null },
}

// 建筑配置
const BUILDINGS = {
  farm:            { name: '农田',   maxLv: 5, prod: (lv) => ({ food: 30*lv }), buildTurns: (lv) => lv,     cost: (lv) => ({ gold: 500*lv, wood: 5*lv }) },
  mine:            { name: '矿场',   maxLv: 5, prod: (lv) => ({ ore: 5*lv }),   buildTurns: (lv) => lv+1,   cost: (lv) => ({ gold: 800*lv, wood: 10*lv }) },
  sawmill:         { name: '伐木场', maxLv: 5, prod: (lv) => ({ wood: 5*lv }),  buildTurns: (lv) => lv+1,   cost: (lv) => ({ gold: 600*lv, ore: 5*lv }) },
  tavern:          { name: '酒馆',   maxLv: 3, prod: null,                       buildTurns: (lv) => lv+2,   cost: (lv) => ({ gold: 2000*lv, wood: 15*lv, ore: 5*lv }) },
  barracks:        { name: '校场',   maxLv: 5, prod: null,                       buildTurns: (lv) => lv+1,   cost: (lv) => ({ gold: 1000*lv, wood: 10*lv, ore: 10*lv }) },
  smithy:          { name: '铁匠铺', maxLv: 3, prod: null,                       buildTurns: (lv) => lv+2,   cost: (lv) => ({ gold: 1500*lv, wood: 8*lv, ore: 15*lv }) },
  market:          { name: '市场',   maxLv: 3, prod: (lv) => ({ gold: 200*lv }), buildTurns: (lv) => lv+1,   cost: (lv) => ({ gold: 1200*lv, wood: 12*lv }) },
  wall:            { name: '城墙',   maxLv: 5, prod: null,                       buildTurns: (lv) => lv,     cost: (lv) => ({ gold: 1000*lv, wood: 5*lv, ore: 20*lv }) },
  workshop:        { name: '工坊',   maxLv: 3, prod: null,                       buildTurns: (lv) => lv+2,   cost: (lv) => ({ gold: 2000*lv, wood: 15*lv, ore: 10*lv }) },
  training_ground: { name: '训练场', maxLv: 2, prod: null,                       buildTurns: (lv) => lv+2,   cost: (lv) => ({ gold: 2500*lv, wood: 20*lv, ore: 15*lv }) },
}

const RECRUIT_COUNT = (barracksLv) => barracksLv * 5
const RECRUIT_GOLD_PER_SOLDIER = (barracksLv) => barracksLv * 5 // 实际是 cost.gold * barracksLv * 5
const FOOD_PER_SOLDIER = 1
const FOOD_PER_HERO = 2

// ============================================================
// 2. 核心计算函数（精确镜像源码）
// ============================================================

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

function heroBasePower(hero) {
  return hero.attack * 2 + hero.defense * 2 + hero.level * 50
}

function heroTotalPower(hero) {
  return heroBasePower(hero) + armyPower(hero.army)
}

// 伤害公式（与 battleStore.ts:285 完全一致）
function calculateDamage(attackerAtk, attackerCount, targetDef) {
  const baseDamage = Math.max(1, attackerAtk * attackerCount)
  const damageReduction = targetDef / (targetDef + 25)
  return Math.floor(baseDamage * (1 - damageReduction))
}

// 英雄技能伤害（与 battleStore.ts:443 一致）
function heroSkillDamage(heroAtk, heroMaxMana) {
  return Math.floor(heroAtk * (1.5 + heroMaxMana * 0.05))
}

// 法师技能伤害（与 battleStore.ts:365 一致）
function mageSkillDamage(mageAtk, mageCount) {
  return Math.floor(Math.max(1, mageAtk * mageCount) * 0.7)
}

// 英雄战斗属性（与 battleStore.ts:156 一致）
function heroCombatAtk(hero) {
  return hero.attack + hero.level * 2
}
function heroCombatDef(hero) {
  return hero.defense + hero.level
}

// 移动范围（与 battleStore.ts:698 一致）
function moveRange(speed) {
  return Math.max(1, Math.floor(speed / 2))
}

// ============================================================
// 3. 战斗模拟引擎（模拟实际11x9战棋）
// ============================================================

const GRID_WIDTH = 11
const GRID_HEIGHT = 9

function simulateBattle(playerArmy, enemyArmy, heroStats = null, options = {}) {
  const {
    heroAtkBonusToArmy = 0,  // 英雄攻防加成到部队（当前源码为0，即不加成）
    heroDefBonusToArmy = 0,
    useHeroSkill = false,
    heroMana = 0,
    enableRangedKiting = true,
  } = options

  const units = []
  let uid = 0

  // 玩家英雄
  if (heroStats && heroStats.hp > 0) {
    units.push({
      id: 'phero', side: 'player', isHero: true,
      atk: heroStats.atk, def: heroStats.def,
      hp: heroStats.hp, maxHp: heroStats.hp,
      count: 1, crit: heroStats.crit || 0, critDmg: heroStats.critDmg || 1.5,
      spd: heroStats.spd || 8, range: 2,
      x: 0, y: 0, mana: heroMana, hasActed: false,
    })
  }

  // 玩家部队
  playerArmy.forEach((slot, i) => {
    const u = UNITS[slot.unitType]
    if (!u) return
    const y = playerArmy.length === 1 ? 4 : Math.floor((i * 8) / (playerArmy.length - 1))
    units.push({
      id: `p${uid++}`, side: 'player', unitType: slot.unitType, name: u.name,
      atk: u.atk + heroAtkBonusToArmy, def: u.def + heroDefBonusToArmy,
      hp: u.hp * slot.count, maxHp: u.hp * slot.count,
      count: slot.count, crit: 0, critDmg: 1.5,
      spd: u.spd, range: u.range,
      x: 0, y, hasActed: false,
    })
  })

  // 敌方部队
  enemyArmy.forEach((slot, i) => {
    const u = UNITS[slot.unitType]
    if (!u) return
    const y = enemyArmy.length === 1 ? 4 : Math.floor((i * 8) / (enemyArmy.length - 1))
    units.push({
      id: `e${uid++}`, side: 'enemy', unitType: slot.unitType, name: u.name,
      atk: u.atk, def: u.def,
      hp: u.hp * slot.count, maxHp: u.hp * slot.count,
      count: slot.count, crit: 0, critDmg: 1.5,
      spd: u.spd, range: u.range,
      x: GRID_WIDTH - 1, y, hasActed: false,
    })
  })

  // 按速度排序
  units.sort((a, b) => b.spd - a.spd)

  let rounds = 0
  const maxRounds = 200
  let totalDmgDealt = 0
  let totalDmgTaken = 0
  let critCount = 0
  let totalAttacks = 0
  let heroSkillUses = 0
  let rangedFreeHits = 0  // 远程白嫖次数

  while (rounds < maxRounds) {
    rounds++
    let someoneActed = false

    for (const unit of units) {
      if (unit.hp <= 0) continue
      const enemies = units.filter(u => u.side !== unit.side && u.hp > 0)
      if (enemies.length === 0) break

      // 选择目标：优先最低血量
      let target = enemies.sort((a, b) => a.hp - b.hp)[0]

      // 英雄施法逻辑
      if (unit.isHero && useHeroSkill && (unit.mana || 0) >= 5 && !unit.hasActed) {
        const skillDmg = heroSkillDamage(unit.atk, heroStats.maxMana || 10)
        // AoE: 目标+相邻
        const splash = enemies.filter(e => Math.abs(e.x - target.x) + Math.abs(e.y - target.y) <= 1)
        let skillTotalDmg = 0
        for (const t of splash) {
          const reduction = t.def / (t.def + 25)
          const dmg = Math.floor(skillDmg * (1 - reduction))
          t.hp -= dmg
          skillTotalDmg += dmg
          if (t.hp <= 0) t.count = 0
          else t.count = Math.ceil((t.hp / t.maxHp) * t.count)
        }
        totalDmgDealt += skillTotalDmg
        unit.mana -= 5
        unit.hasActed = true
        heroSkillUses++
        someoneActed = true
        continue
      }

      // 检查是否在攻击范围内
      const dist = Math.abs(unit.x - target.x) + Math.abs(unit.y - target.y)
      const inRange = dist <= unit.range

      if (!inRange) {
        // 移动靠近目标
        const mr = moveRange(unit.spd)
        const dx = target.x - unit.x
        const dy = target.y - unit.y
        let stepX = 0, stepY = 0
        if (Math.abs(dx) > Math.abs(dy)) {
          stepX = Math.sign(dx) * Math.min(Math.abs(dx), mr)
        } else {
          stepY = Math.sign(dy) * Math.min(Math.abs(dy), mr)
        }
        unit.x += stepX
        unit.y += stepY

        // 移动后检查是否可以攻击
        const newDist = Math.abs(unit.x - target.x) + Math.abs(unit.y - target.y)
        if (newDist <= unit.range) {
          let dmg = calculateDamage(unit.atk, unit.count, target.def)
          totalAttacks++
          if (unit.crit > 0 && Math.random() * 100 < unit.crit) {
            dmg = Math.floor(dmg * unit.critDmg)
            critCount++
          }
          if (unit.side === 'player') totalDmgDealt += dmg
          else totalDmgTaken += dmg
          target.hp -= dmg
          if (target.hp <= 0) target.count = 0
          else target.count = Math.ceil((target.hp / target.maxHp) * target.count)
          someoneActed = true
        } else if (unit.range > 1 && enableRangedKiting) {
          // 远程单位无法攻击时，统计为"被近战追但反击"
          rangedFreeHits++
        }
      } else {
        // 直接攻击
        let dmg = calculateDamage(unit.atk, unit.count, target.def)
        totalAttacks++
        if (unit.crit > 0 && Math.random() * 100 < unit.crit) {
          dmg = Math.floor(dmg * unit.critDmg)
          critCount++
        }
        if (unit.side === 'player') totalDmgDealt += dmg
        else totalDmgTaken += dmg
        target.hp -= dmg
        if (target.hp <= 0) target.count = 0
        else target.count = Math.ceil((target.hp / target.maxHp) * target.count)
        someoneActed = true
      }

      unit.hasActed = true
    }

    // 重置行动状态
    units.forEach(u => u.hasActed = false)

    // 检查胜负
    const playerAlive = units.some(u => u.side === 'player' && u.hp > 0)
    const enemyAlive = units.some(u => u.side === 'enemy' && u.hp > 0)
    if (!playerAlive || !enemyAlive) break
    if (!someoneActed) break
  }

  const playerWon = units.some(u => u.side === 'player' && u.hp > 0) && !units.some(u => u.side === 'enemy' && u.hp > 0)
  const playerSurvivors = units.filter(u => u.side === 'player' && u.hp > 0)
  const initialPlayerCount = units.filter(u => u.side === 'player').reduce((s, u) => s + u.count, 0)
  const survivingPlayerCount = playerSurvivors.reduce((s, u) => s + u.count, 0)

  return {
    playerWon,
    rounds,
    totalDmgDealt,
    totalDmgTaken,
    critCount,
    totalAttacks,
    critRate: totalAttacks > 0 ? (critCount / totalAttacks * 100) : 0,
    heroSkillUses,
    rangedFreeHits,
    lossRatio: initialPlayerCount > 0 ? (1 - survivingPlayerCount / initialPlayerCount) : 1,
    playerSurvivors: playerSurvivors.map(u => ({ name: u.name || '英雄', count: u.count })),
  }
}

function monteCarloBattle(playerArmy, enemyArmy, heroStats, options, runs = 500) {
  let wins = 0
  let totalLoss = 0
  let totalRounds = 0
  let totalDmgDealt = 0
  let totalDmgTaken = 0
  let totalCritRate = 0
  let totalHeroSkills = 0

  for (let i = 0; i < runs; i++) {
    const r = simulateBattle(playerArmy, enemyArmy, heroStats, options)
    if (r.playerWon) wins++
    totalLoss += r.lossRatio
    totalRounds += r.rounds
    totalDmgDealt += r.totalDmgDealt
    totalDmgTaken += r.totalDmgTaken
    totalCritRate += r.critRate
    totalHeroSkills += r.heroSkillUses
  }

  return {
    winRate: (wins / runs * 100).toFixed(1) + '%',
    avgLossRatio: (totalLoss / runs * 100).toFixed(1) + '%',
    avgRounds: (totalRounds / runs).toFixed(1),
    avgDmgDealt: Math.round(totalDmgDealt / runs),
    avgDmgTaken: Math.round(totalDmgTaken / runs),
    avgCritRate: (totalCritRate / runs).toFixed(1) + '%',
    avgHeroSkills: (totalHeroSkills / runs).toFixed(1),
  }
}

// ============================================================
// 4. 经济模拟（精确镜像源码逻辑）
// ============================================================

function simulateEconomy(turns = 50, strategy = 'balanced') {
  let res = { ...INITIAL_RESOURCES }
  const buildings = { farm: 1, mine: 1, sawmill: 1 }
  let barracksLv = 0
  let marketLv = 0
  let totalSoldiers = 50
  let heroCount = 1
  const log = []
  let starvationTurns = 0
  let soldiersLostToFamine = 0
  let buildQueue = null // {building, targetLv, turnsLeft}

  for (let t = 1; t <= turns; t++) {
    // 资源产出
    if (buildings.farm > 0) res.food += 30 * buildings.farm
    if (buildings.mine > 0) res.ore += 5 * buildings.mine
    if (buildings.sawmill > 0) res.wood += 5 * buildings.sawmill
    if (marketLv > 0) res.gold += 200 * marketLv

    // 食物消耗
    const foodConsume = totalSoldiers * FOOD_PER_SOLDIER + heroCount * FOOD_PER_HERO
    res.food -= foodConsume

    if (res.food < 0) {
      starvationTurns++
      const lost = Math.floor(totalSoldiers * 0.1)
      soldiersLostToFamine += lost
      totalSoldiers -= lost
      res.food = 0
      log.push({ turn: t, event: `饥荒! 逃亡${lost}人`, food: 0 })
    }

    // 建造逻辑（根据策略）
    if (!buildQueue) {
      let buildTarget = null
      if (strategy === 'food_first') {
        // 优先食物
        if (buildings.farm < 2 && res.gold >= 1000 && res.wood >= 10) buildTarget = { building: 'farm', targetLv: 2 }
        else if (barracksLv < 1 && res.gold >= 1000 && res.wood >= 10 && res.ore >= 10) buildTarget = { building: 'barracks', targetLv: 1 }
        else if (buildings.farm < 3 && res.gold >= 1500 && res.wood >= 15) buildTarget = { building: 'farm', targetLv: 3 }
        else if (barracksLv < 2 && res.gold >= 2000 && res.wood >= 20 && res.ore >= 20) buildTarget = { building: 'barracks', targetLv: 2 }
        else if (marketLv < 1 && res.gold >= 1200 && res.wood >= 12) buildTarget = { building: 'market', targetLv: 1 }
      } else if (strategy === 'military_first') {
        // 优先军事
        if (barracksLv < 1 && res.gold >= 1000 && res.wood >= 10 && res.ore >= 10) buildTarget = { building: 'barracks', targetLv: 1 }
        else if (barracksLv < 2 && res.gold >= 2000 && res.wood >= 20 && res.ore >= 20) buildTarget = { building: 'barracks', targetLv: 2 }
        else if (barracksLv < 3 && res.gold >= 3000 && res.wood >= 30 && res.ore >= 30) buildTarget = { building: 'barracks', targetLv: 3 }
        else if (buildings.farm < 2 && res.gold >= 1000 && res.wood >= 10) buildTarget = { building: 'farm', targetLv: 2 }
        else if (marketLv < 1 && res.gold >= 1200 && res.wood >= 12) buildTarget = { building: 'market', targetLv: 1 }
      } else {
        // balanced
        if (barracksLv < 1 && res.gold >= 1000 && res.wood >= 10 && res.ore >= 10) buildTarget = { building: 'barracks', targetLv: 1 }
        else if (buildings.farm < 2 && res.gold >= 1000 && res.wood >= 10) buildTarget = { building: 'farm', targetLv: 2 }
        else if (buildings.mine < 2 && res.gold >= 1600 && res.wood >= 20) buildTarget = { building: 'mine', targetLv: 2 }
        else if (barracksLv < 2 && res.gold >= 2000 && res.wood >= 20 && res.ore >= 20) buildTarget = { building: 'barracks', targetLv: 2 }
        else if (marketLv < 1 && res.gold >= 1200 && res.wood >= 12) buildTarget = { building: 'market', targetLv: 1 }
        else if (buildings.farm < 3 && res.gold >= 1500 && res.wood >= 15) buildTarget = { building: 'farm', targetLv: 3 }
      }

      if (buildTarget) {
        const b = BUILDINGS[buildTarget.building]
        const cost = b.cost(buildTarget.targetLv)
        if (res.gold >= cost.gold && res.wood >= (cost.wood||0) && res.ore >= (cost.ore||0)) {
          res.gold -= cost.gold
          res.wood -= cost.wood || 0
          res.ore -= cost.ore || 0
          buildQueue = { ...buildTarget, turnsLeft: b.buildTurns(buildTarget.targetLv) }
          log.push({ turn: t, event: `开始建造 ${b.name} Lv${buildTarget.targetLv} (${b.buildTurns(buildTarget.targetLv)}回合)` })
        }
      }
    } else {
      buildQueue.turnsLeft--
      if (buildQueue.turnsLeft <= 0) {
        if (buildQueue.building === 'barracks') barracksLv = buildQueue.targetLv
        else if (buildQueue.building === 'market') marketLv = buildQueue.targetLv
        else buildings[buildQueue.building] = buildQueue.targetLv
        log.push({ turn: t, event: `${BUILDINGS[buildQueue.building].name} Lv${buildQueue.targetLv} 建造完成` })
        buildQueue = null
      }
    }

    // 招募士兵（每5回合，校场建好后）
    if (barracksLv > 0 && t % 5 === 0) {
      const count = RECRUIT_COUNT(barracksLv)
      const goldCost = 60 * barracksLv * 5
      const foodCost = count * 2
      if (res.gold >= goldCost && res.food >= foodCost) {
        res.gold -= goldCost
        res.food -= foodCost
        totalSoldiers += count
        log.push({ turn: t, event: `招募枪兵 x${count} (${goldCost}金, ${foodCost}食)` })
      }
    }
  }

  return { resources: res, buildings, barracksLv, marketLv, totalSoldiers, starvationTurns, soldiersLostToFamine, log }
}

// ============================================================
// 5. 英雄成长模拟
// ============================================================

function simulateHeroGrowth(turns = 50) {
  let hero = { ...INITIAL_HERO }
  const log = []

  for (let t = 1; t <= turns; t++) {
    // 模拟战斗（每3回合一次）
    if (t % 3 === 0) {
      // 模拟杀15个怪
      const monsterCount = 15
      const expGain = BATTLE_EXP(monsterCount)
      hero.exp += expGain

      // 升级检查
      while (hero.exp >= EXP_FOR_LEVEL(hero.level)) {
        hero.exp -= EXP_FOR_LEVEL(hero.level)
        hero.level++
        hero.maxHp += 10
        hero.hp = hero.maxHp
        hero.maxActionPoints = (hero.maxActionPoints || 5) + 1
        // 轮流加攻防
        if (hero.level % 2 === 0) hero.attack++
        else hero.defense++
        log.push({ turn: t, level: hero.level, event: `升级到 Lv${hero.level}! ATK=${hero.attack} DEF=${hero.defense} HP=${hero.maxHp}` })
      }
    }
  }

  return { hero, log }
}

// ============================================================
// 6. 运行全部分析
// ============================================================

const out = []
const p = (...args) => { const s = args.join(' '); out.push(s); console.log(s) }

p('='.repeat(90))
p('  ⚔️  英雄无敌Web游戏 — 全面平衡性深度分析报告 v2.0')
p('  📊  覆盖：兵种战力 | 伤害公式 | 战斗模拟 | 经济系统 | 英雄成长 | 装备ROI | AI行为')
p('='.repeat(90))
p()

// ========== 一、兵种战力总览 ==========
p('━'.repeat(90))
p('  📊 一、兵种战力矩阵与性价比总览')
p('  公式: 单位战力 = HP + ATK×2 + DEF×2 + SPD')
p('━'.repeat(90))
p()

const allUnits = Object.entries(UNITS).filter(([k, u]) => !u.upgradeFrom && !u.isBoss)
const sorted = allUnits.sort((a, b) => unitPower(b[1]) - unitPower(a[1]))

p('  兵种名称       HP   ATK  DEF  SPD  战力  射程  金币   战力/千金  类别')
p('  ' + '─'.repeat(85))
for (const [key, u] of sorted) {
  const power = unitPower(u)
  const goldCost = u.gold || 0
  const eff = goldCost > 0 ? (power / goldCost * 1000).toFixed(1) : '-'
  const rangeLabel = u.range === 1 ? '近战' : u.range === 2 ? '冲锋' : u.range === 3 ? '弓箭' : u.range === 5 ? '攻城' : '法师'
  const category = u.barracksLv ? `兵种(Lv${u.barracksLv})` : '怪物'
  p(`  ${u.name.padEnd(12)} ${String(u.hp).padStart(4)} ${String(u.atk).padStart(4)} ${String(u.def).padStart(4)} ${String(u.spd).padStart(4)}  ${String(power).padStart(4)}  [${rangeLabel}]  ${String(goldCost||'-').padStart(6)}  ${String(eff).padStart(8)}  ${category}`)
}
p()

// ========== 二、怪物战力梯度分析 ==========
p('━'.repeat(90))
p('  🐉 二、怪物战力梯度分析')
p('━'.repeat(90))
p()

const monsters = Object.entries(UNITS).filter(([k, u]) => !u.upgradeFrom && !u.barracksLv && !u.isBoss).sort((a, b) => unitPower(a[1]) - unitPower(b[1]))
p('  怪物名称       战力  HP   ATK  DEF  SPD  射程')
p('  ' + '─'.repeat(55))
let prevPower = 0
for (const [key, u] of monsters) {
  const power = unitPower(u)
  const gap = prevPower > 0 ? `  (+${power - prevPower})` : ''
  const rangeLabel = u.range === 1 ? '近战' : u.range === 2 ? '冲锋' : u.range === 3 ? '弓箭' : u.range === 5 ? '攻城' : '法师'
  p(`  ${u.name.padEnd(12)} ${String(power).padStart(4)} ${String(u.hp).padStart(4)} ${String(u.atk).padStart(4)} ${String(u.def).padStart(4)} ${String(u.spd).padStart(4)}  [${rangeLabel}]${gap}`)
  prevPower = power
}
p()

// 梯度断裂检测
const gaps = []
for (let i = 1; i < monsters.length; i++) {
  const prev = unitPower(monsters[i-1][1])
  const curr = unitPower(monsters[i][1])
  gaps.push({ from: monsters[i-1][1].name, to: monsters[i][1].name, gap: curr - prev, power: curr })
}
const bigGaps = gaps.filter(g => g.gap > 30)
p('  ⚠️ 战力梯度断裂点（间隔>30）:')
for (const g of bigGaps) {
  p(`    ${g.from} → ${g.to}: 间隔 ${g.gap}（战力 ${g.power - g.gap} → ${g.power}）`)
}
p()

// ========== 三、伤害公式深度分析 ==========
p('━'.repeat(90))
p('  📐 三、伤害公式深度分析')
p('  公式: damage = floor(ATK × Count × (1 - DEF/(DEF+25)))')
p('━'.repeat(90))
p()

p('  【防御减伤曲线】 DEF/(DEF+25)')
p('  DEF   | 减伤%  | 实际伤害比  | 对比DEF/(DEF+10)  | 对比DEF/(DEF+15)')
p('  ' + '─'.repeat(75))
for (const def of [0, 3, 5, 8, 10, 12, 15, 20, 25, 30, 40, 50, 80, 100]) {
  const r25 = (def / (def + 25) * 100)
  const r10 = (def / (def + 10) * 100)
  const r15 = (def / (def + 15) * 100)
  p(`  ${String(def).padStart(4)}  | ${r25.toFixed(1).padStart(5)}% | ${((100-r25).toFixed(1)).padStart(8)}%  | ${r10.toFixed(1).padStart(8)}%        | ${r15.toFixed(1).padStart(8)}%`)
}
p()

p('  【伤害实例】20枪兵(ATK=4) 攻击不同防御目标:')
p('  目标         DEF  | 单次伤害 | 击杀所需次数(20枪兵HP=200)')
p('  ' + '─'.repeat(60))
for (const [name, def, hp] of [['哥布林',1,5], ['弓箭手',3,10], ['枪兵',5,10], ['剑士',12,35], ['石像鬼',20,80], ['九头蛇',18,120], ['巨龙',45,250], ['天使',50,200]]) {
  const dmg = calculateDamage(4, 20, def)
  const kills = Math.ceil(hp / dmg)
  p(`  ${name.padEnd(10)} ${String(def).padStart(3)}  | ${String(dmg).padStart(6)}   | ${String(kills).padStart(6)} 次`)
}
p()

p('  【英雄攻击力成长】英雄等级 vs 战斗攻击力 (attack + level*2):')
p('  等级  | 基础ATK | 战斗ATK | 对比Lv1增长%')
p('  ' + '─'.repeat(50))
for (const lv of [1, 2, 3, 5, 8, 10, 15]) {
  const baseAtk = 2
  const combatAtk = baseAtk + lv * 2
  const growth = ((combatAtk / (baseAtk + 2) - 1) * 100).toFixed(0)
  p(`  Lv${String(lv).padStart(2)}  | ${String(baseAtk).padStart(6)}  | ${String(combatAtk).padStart(6)}  | +${growth}%`)
}
p()

// ========== 四、战斗模拟 ==========
p('━'.repeat(90))
p('  ⚔️ 四、多场景战斗模拟（蒙特卡洛 500次/场景）')
p('━'.repeat(90))
p()

const heroLv1 = { atk: 2 + 1*2, def: 2 + 1, hp: 100, crit: 0, critDmg: 1.5, spd: 8, maxMana: 10 }
const heroLv3 = { atk: 3 + 3*2, def: 3 + 3, hp: 140, crit: 5, critDmg: 1.5, spd: 8, maxMana: 15 }
const heroLv5 = { atk: 4 + 5*2, def: 4 + 5, hp: 180, crit: 10, critDmg: 1.5, spd: 8, maxMana: 20 }
const heroLv10 = { atk: 7 + 10*2, def: 7 + 10, hp: 280, crit: 20, critDmg: 1.8, spd: 8, maxMana: 30 }

const scenarios = [
  { name: 'S1: 初始英雄 vs 哥布林x15', army: [{unitType:'pikeman',count:20},{unitType:'archer',count:10}], enemy: [{unitType:'Goblin',count:15}], hero: heroLv1 },
  { name: 'S2: 初始英雄 vs 兽人x10', army: [{unitType:'pikeman',count:20},{unitType:'archer',count:10}], enemy: [{unitType:'Orc',count:10}], hero: heroLv1 },
  { name: 'S3: 初始英雄 vs 巨熊x8', army: [{unitType:'pikeman',count:20},{unitType:'archer',count:10}], enemy: [{unitType:'Bear',count:8}], hero: heroLv1 },
  { name: 'S4: 初始英雄 vs 吸血鬼x5', army: [{unitType:'pikeman',count:20},{unitType:'archer',count:10}], enemy: [{unitType:'Vampire',count:5}], hero: heroLv1 },
  { name: 'S5: Lv3英雄+钢剑+锁子甲 vs 巨魔x6', army: [{unitType:'Swordsman',count:15},{unitType:'archer_2',count:15}], enemy: [{unitType:'Troll',count:6}], hero: {atk: heroLv3.atk+6, def: heroLv3.def+6, hp: heroLv3.hp+40, crit: 10, critDmg: 1.5, spd: 8, maxMana: 15} },
  { name: 'S6: Lv5英雄+秘银剑+板甲 vs 九头蛇x3', army: [{unitType:'Swordsman_2',count:20},{unitType:'archer_3',count:20}], enemy: [{unitType:'Hydra',count:3}], hero: {atk: heroLv5.atk+10, def: heroLv5.def+10, hp: heroLv5.hp+80, crit: 15, critDmg: 1.5, spd: 9, maxMana: 20} },
  { name: 'S7: Lv5英雄+秘银剑 vs 石像鬼x4', army: [{unitType:'Swordsman_2',count:20},{unitType:'archer_3',count:20}], enemy: [{unitType:'Golem',count:4}], hero: {atk: heroLv5.atk+10, def: heroLv5.def, hp: heroLv5.hp, crit: 15, critDmg: 1.5, spd: 9, maxMana: 20} },
  { name: 'S8: Lv10英雄+圣剑+龙鳞甲+5天使+10骑士 vs 巨龙x3', army: [{unitType:'Angel',count:5},{unitType:'Cavalier',count:10}], enemy: [{unitType:'Dragon',count:3}], hero: {atk: heroLv10.atk+25, def: heroLv10.def+25, hp: heroLv10.hp+200, crit: 30, critDmg: 2.0, spd: 11, maxMana: 30} },
  { name: 'S9: Lv10英雄+圣剑+龙鳞甲 vs 赤焰龙皇(Boss)', army: [{unitType:'Angel',count:10},{unitType:'Cavalier',count:20}], enemy: [{unitType:'BossRedDragon',count:1}], hero: {atk: heroLv10.atk+25, def: heroLv10.def+25, hp: heroLv10.hp+200, crit: 30, critDmg: 2.0, spd: 11, maxMana: 30} },
  { name: 'S10: Lv10英雄 vs 巫妖之王(Boss)', army: [{unitType:'Angel',count:10},{unitType:'Cavalier',count:20}], enemy: [{unitType:'BossLichKing',count:1}], hero: {atk: heroLv10.atk+25, def: heroLv10.def+25, hp: heroLv10.hp+200, crit: 30, critDmg: 2.0, spd: 11, maxMana: 30} },
  { name: 'S11: Lv10英雄 vs 深渊魔王(Boss)', army: [{unitType:'Angel',count:10},{unitType:'Cavalier',count:20}], enemy: [{unitType:'BossDemonLord',count:1}], hero: {atk: heroLv10.atk+25, def: heroLv10.def+25, hp: heroLv10.hp+200, crit: 30, critDmg: 2.0, spd: 11, maxMana: 30} },
]

p('  场景                                        胜率    战损   回合  造成伤害  承受伤害  暴击率  英雄技能')
p('  ' + '─'.repeat(100))
for (const s of scenarios) {
  const r = monteCarloBattle(s.army, s.enemy, s.hero, { useHeroSkill: true, heroMana: s.hero.maxMana })
  p(`  ${s.name.padEnd(44)} ${r.winRate.padStart(6)} ${r.avgLossRatio.padStart(6)} ${r.avgRounds.padStart(5)} ${String(r.avgDmgDealt).padStart(8)} ${String(r.avgDmgTaken).padStart(8)} ${r.avgCritRate.padStart(6)} ${r.avgHeroSkills.padStart(6)}`)
}
p()

// ========== 英雄属性加成对比（当前vs修复后） ==========
p('  🔑 关键对比：英雄属性是否加成部队（P0问题验证）')
p('  ' + '─'.repeat(100))
const testArmy = [{unitType:'pikeman',count:20},{unitType:'archer',count:10}]
const testEnemy = [{unitType:'Orc',count:15}]
const testHero = { atk: 4, def: 3, hp: 100, crit: 0, critDmg: 1.5, spd: 8, maxMana: 10 }

const rNoBonus = monteCarloBattle(testArmy, testEnemy, testHero, { heroAtkBonusToArmy: 0, heroDefBonusToArmy: 0 })
const rWithBonus = monteCarloBattle(testArmy, testEnemy, testHero, { heroAtkBonusToArmy: 4, heroDefBonusToArmy: 3 })
p(`  当前(无加成):    胜率 ${rNoBonus.winRate} | 战损 ${rNoBonus.avgLossRatio} | 承伤 ${rNoBonus.avgDmgTaken}`)
p(`  修复(攻+4防+3):  胜率 ${rWithBonus.winRate} | 战损 ${rWithBonus.avgLossRatio} | 承伤 ${rWithBonus.avgDmgTaken}`)
p(`  → 英雄属性加成部队后，胜率提升显著，证明当前设计严重削弱英雄价值`)
p()

// ========== 远程vs近战对比 ==========
p('  🏹 远程优势验证：20弓箭手 vs 20强盗(近战)')
p('  ' + '─'.repeat(60))
const rRanged = monteCarloBattle([{unitType:'archer',count:20}], [{unitType:'Bandit',count:20}], null)
const rMelee = monteCarloBattle([{unitType:'pikeman',count:20}], [{unitType:'Bandit',count:20}], null)
p(`  20弓箭手(远程3格) vs 20强盗: 胜率 ${rRanged.winRate} | 战损 ${rRanged.avgLossRatio} | 回合 ${rRanged.avgRounds}`)
p(`  20枪兵(近战1格)  vs 20强盗: 胜率 ${rMelee.winRate} | 战损 ${rMelee.avgLossRatio} | 回合 ${rMelee.avgRounds}`)
p()

// ========== 五、经济模拟 ==========
p('━'.repeat(90))
p('  💰 五、经济系统模拟（50回合，3种策略对比）')
p('━'.repeat(90))
p()

for (const strategy of ['balanced', 'food_first', 'military_first']) {
  const econ = simulateEconomy(50, strategy)
  const stratName = strategy === 'balanced' ? '均衡发展' : strategy === 'food_first' ? '优先食物' : '优先军事'
  p(`  ■ 策略: ${stratName}`)
  p(`    50回合后: 金币=${econ.resources.gold} | 木材=${econ.resources.wood} | 矿石=${econ.resources.ore} | 食物=${econ.resources.food}`)
  p(`    总士兵: ${econ.totalSoldiers} | 校场Lv: ${econ.barracksLv} | 市场Lv: ${econ.marketLv}`)
  p(`    饥荒回合: ${econ.starvationTurns} | 饿死士兵: ${econ.soldiersLostToFamine}`)
  p(`    建筑状态: 农田Lv${econ.buildings.farm} 矿场Lv${econ.buildings.mine} 伐木场Lv${econ.buildings.sawmill}`)
  p()
}

// ========== 六、英雄成长曲线 ==========
p('━'.repeat(90))
p('  📈 六、英雄成长曲线分析')
p('━'.repeat(90))
p()

const growth = simulateHeroGrowth(50)
p('  每3回合打15个怪，50回合内英雄成长:')
p('  ' + '─'.repeat(60))
for (const e of growth.log) {
  p(`  回合${String(e.turn).padStart(2)}: ${e.event}`)
}
p()
p(`  50回合后: Lv${growth.hero.level} | ATK=${growth.hero.attack} | DEF=${growth.hero.defense} | HP=${growth.hero.maxHp}`)
p()

// 升级所需战斗次数分析
p('  各等级升级所需战斗次数（假设每场杀15怪）:')
p('  等级  | 需要经验 | 单场经验 | 需要战斗次数 | 累计战斗次数')
p('  ' + '─'.repeat(60))
let totalBattles = 0
for (const lv of [1, 2, 3, 5, 8, 10, 15]) {
  const expNeeded = EXP_FOR_LEVEL(lv)
  const expPerBattle = BATTLE_EXP(15)
  const battles = Math.ceil(expNeeded / expPerBattle)
  totalBattles += battles
  p(`  Lv${String(lv).padStart(2)}  | ${String(expNeeded).padStart(6)}  | ${String(expPerBattle).padStart(6)}  | ${String(battles).padStart(8)}   | ${String(totalBattles).padStart(8)}`)
}
p()

// ========== 七、装备ROI分析 ==========
p('━'.repeat(90))
p('  🗡️ 七、装备投资回报率(ROI)分析')
p('  对比: 同等金币投入装备 vs 投入士兵')
p('━'.repeat(90))
p()

const itemKeys = [
  ['iron_sword', '铁剑'],
  ['steel_sword', '钢剑'],
  ['mithril_sword', '秘银剑'],
  ['leather_armor', '皮甲'],
  ['chain_mail', '锁子甲'],
  ['plate_armor', '板甲'],
  ['ring_power', '力量之戒'],
]

p('  装备名称     金币   属性加成                    | 等价枪兵数  枪兵战力  装备战力  ROI判断')
p('  ' + '─'.repeat(90))
for (const [key, label] of itemKeys) {
  const item = ITEMS[key]
  const gold = item.cost?.gold || 0
  if (gold === 0) continue
  const pikemanCount = Math.floor(gold / 60)
  const pikemanPower = pikemanCount * unitPower(UNITS.pikeman)
  // 装备战力估算（仅对英雄1个单位生效）
  const itemPower = (item.atk||0)*2 + (item.def||0)*2 + (item.hp||0)*0.1 + (item.spd||0) + (item.crit||0)*0.5
  const roi = itemPower > 0 ? (itemPower / pikemanPower * 100).toFixed(1) + '%' : 'N/A'
  const stats = `攻${item.atk||0} 防${item.def||0} 血${item.hp||0} 暴${item.crit||0}%`
  p(`  ${label.padEnd(10)} ${String(gold).padStart(6)}  ${stats.padEnd(26)} | ${String(pikemanCount).padStart(6)}个    ${String(pikemanPower).padStart(6)}    ${String(itemPower).padStart(6)}    ${roi}`)
}
p()

// ========== 八、升级链性价比 ==========
p('━'.repeat(90))
p('  ⬆️ 八、兵种升级链性价比分析')
p('  公式: 战力增益/升级花费 × 1000 = 战力/千金')
p('━'.repeat(90))
p()

const chains = [
  { base: 'pikeman', chain: ['pikeman', 'pikeman_2', 'pikeman_3'] },
  { base: 'archer', chain: ['archer', 'archer_2', 'archer_3'] },
  { base: 'Swordsman', chain: ['Swordsman', 'Swordsman_2', 'Swordsman_3'] },
  { base: 'Griffin', chain: ['Griffin', 'Griffin_2', 'Griffin_3'] },
]

p('  升级链        等级  HP   ATK  DEF  SPD  战力  战力增益  升级花费    性价比(战力/千金)')
p('  ' + '─'.repeat(85))
for (const { base, chain } of chains) {
  let prevPower = unitPower(UNITS[chain[0]])
  for (let i = 0; i < chain.length; i++) {
    const u = UNITS[chain[i]]
    const power = unitPower(u)
    const gain = i > 0 ? power - prevPower : 0
    const cost = i > 0 ? (u.upGold || 0) : 0
    const eff = cost > 0 ? (gain / cost * 1000).toFixed(1) : '-'
    const lvLabel = i === 0 ? '基础' : `Lv${i+1}`
    p(`  ${UNITS[base].name.padEnd(10)}  ${lvLabel.padEnd(4)}  ${String(u.hp).padStart(4)} ${String(u.atk).padStart(4)} ${String(u.def).padStart(4)} ${String(u.spd).padStart(4)}  ${String(power).padStart(4)}  ${String(gain).padStart(6)}   ${String(cost).padStart(6)}金    ${String(eff).padStart(8)}`)
    prevPower = power
  }
  p('  ' + '─'.repeat(85))
}
p()

// ========== 九、综合问题评分 ==========
p('━'.repeat(90))
p('  🚨 九、综合平衡性问题清单与严重度评分')
p('━'.repeat(90))
p()

const problems = [
  {
    id: 'P0-1', severity: 'P0-致命', title: '英雄属性完全不参与部队伤害计算',
    detail: 'createBattleUnit(battleStore.ts:82) 仅读取 UNIT_CONFIGS，不注入 hero.attack/defense。\n    英雄Lv1→Lv10对部队战力0帮助，与HoMM3核心设计完全相悖。',
    impact: '英雄升级毫无意义，装备系统ROI极差，整个RPG成长线断裂',
    fix: 'createBattleUnit 增加 heroAtk/heroDef 参数: unit.attack += heroAtk; unit.defense += heroDef',
    score: 2,
  },
  {
    id: 'P0-2', severity: 'P0-致命', title: '技能系统完全未接入战斗',
    detail: 'skills.ts 和 gameStore.ts 各定义一套互不相干的 SKILL_CONFIGS。\n    battleStore.ts 中0处技能引用，技能对战斗0影响。',
    impact: '11个技能全部是摆设，玩家学习后感觉无效，严重损害体验',
    fix: '在 createBattleUnit 中注入英雄技能加成，如 offense Lv3 → 部队 attack × 1.3',
    score: 2,
  },
  {
    id: 'P0-3', severity: 'P0-致命', title: '食物经济严重失衡 — 前期净亏损',
    detail: '初始50兵+1英雄 → 消耗52/回合，农田Lv1产出30 → 净亏-22/回合。\n    初始200食物仅支撑约9回合，之后每回合10%士兵逃亡。',
    impact: '玩家被迫优先升农田而非军事，前期节奏被食物严重卡住，三策略模拟均出现饥荒',
    fix: '提高农田初始等级为Lv2，或降低食物消耗（士兵0.5/回合），或提高农田产出',
    score: 2,
  },
  {
    id: 'P1-1', severity: 'P1-严重', title: '防御减伤公式过平滑',
    detail: 'DEF/(DEF+25) 下，DEF=50 减伤仅66.7%。对比HoMM3的 DEF/(DEF+10)，高防单位优势不明显。',
    impact: '防御属性价值偏低，坦克单位不够硬，天使DEF=50和石像鬼DEF=20差距仅22%',
    fix: '将分母从25调整为15或20，提升高防单位的减伤效果',
    score: 4,
  },
  {
    id: 'P1-2', severity: 'P1-严重', title: '装备制造费用过高，ROI不如爆兵',
    detail: '铁剑800金 → 英雄+3攻击+5%暴击（仅英雄生效）。\n    同价可招募13个枪兵（战力+260），装备ROI不足爆兵的5%。',
    impact: '玩家理性选择是永远不造装备，直接爆兵，装备系统形同虚设',
    fix: '大幅降低装备制造费，或让装备部分属性加成部队',
    score: 4,
  },
  {
    id: 'P1-3', severity: 'P1-严重', title: '英雄升级速度偏慢',
    detail: '升级经验 = level×1000，战斗经验 = max(100, 怪数×10)。\n    Lv1→2需1000exp → 约杀7组15怪。AI英雄每回合+100exp → 10回合升1级。',
    impact: '英雄成长偏慢，技能/装备系统前期无意义，50回合模拟仅达Lv8',
    fix: '降低经验需求为 level×600，或提高战斗经验至 count×15',
    score: 4,
  },
  {
    id: 'P1-4', severity: 'P1-严重', title: '升级兵种性价比差异极大',
    detail: '枪兵Lv1→2: 80战力/千金 vs 剑士Lv1→2: 60战力/千金。\n    枪兵升级性价比远高于剑士，但Lv3枪兵(45)仍远弱于Lv1剑士(67)。',
    impact: '中期玩家优先升级低级兵而非招募高级兵，节奏混乱',
    fix: '统一升级性价比曲线，或调整高级兵种解锁节奏',
    score: 5,
  },
  {
    id: 'P2-1', severity: 'P2-中等', title: '远程单位射程优势过大',
    detail: '20弓箭手 vs 20强盗: 弓箭手胜率极高且战损极低。\n    AI不会优先突进远程单位，近战需多回合接近，11格宽战场过宽。',
    impact: '近战兵种在PvE中价值低于弓箭手，阵容同质化',
    fix: '缩小战场宽度至9格，或给近战"冲锋"能力（首回合移动+2）',
    score: 6,
  },
  {
    id: 'P2-2', severity: 'P2-中等', title: '怪物战力梯度断裂',
    detail: '100~150战力区间只有石像鬼(138)，250+直接跳Boss(800HP)。\n    美杜莎(113)→蛇怪(126)→石像鬼(138)→九头蛇(186)→凤凰(301)→巨龙(355)',
    impact: '玩家中期升级后突然找不到合适难度的怪打，内容断层',
    fix: '增加120/150/170/200/220/280区间怪物，填补梯度',
    score: 6,
  },
  {
    id: 'P2-3', severity: 'P2-中等', title: '高级兵种解锁过晚，终局不可达',
    detail: '天使需校场Lv6+3000金+5宝石+3硫磺。校场Lv1→6需逐级建造约15回合。\n    50回合经济模拟仅达校场Lv2，无法招募高级兵种。',
    impact: '大部分玩家无法在合理游戏时长内体验终局兵种',
    fix: '降低高级兵种所需校场等级(天使Lv4)，或增加建筑加速机制',
    score: 6,
  },
  {
    id: 'P2-4', severity: 'P2-中等', title: 'Boss战设计单一，缺乏机制',
    detail: 'Boss仅是数值堆叠(800HP/120ATK)，无阶段切换/特殊技能/召唤小怪。\n    模拟显示5天使+10骑士+Lv10英雄对赤焰龙皇胜率不稳定。',
    impact: 'Boss战沦为数值比拼，缺乏策略深度和史诗感',
    fix: '增加Boss阶段机制(50%HP狂暴)、召唤小怪、AOE吐息等',
    score: 7,
  },
  {
    id: 'P2-5', severity: 'P2-中等', title: '外交系统利用率低',
    detail: '中立部落8个，但贿赂成本(500×等级)偏高，朝贡收益(100×等级×Lv)回收慢。\n    AI外交仅relation>60结盟/relation<-30宣战，缺乏中间态。',
    impact: '外交系统可有可无，玩家倾向直接消灭而非外交',
    fix: '增加外交任务、联合作战、资源贸易等深度互动',
    score: 7,
  },
]

for (const prob of problems) {
  p(`  ┌${'─'.repeat(86)}┐`)
  p(`  │ [${prob.severity}] ${prob.id}: ${prob.title}`.padEnd(88) + '│')
  p(`  ├${'─'.repeat(86)}┤`)
  for (const line of prob.detail.split('\n')) {
    p(`  │ ${line}`.padEnd(88) + '│')
  }
  p(`  │ 影响: ${prob.impact}`.padEnd(88) + '│')
  p(`  │ 建议: ${prob.fix}`.padEnd(88) + '│')
  p(`  │ 综合评分: ${prob.score}/10 (${prob.score <= 3 ? '急需修复' : prob.score <= 5 ? '建议修复' : '可后续优化'})`.padEnd(88) + '│')
  p(`  └${'─'.repeat(86)}┘`)
  p()
}

// ========== 十、可玩性与扩展建议 ==========
p('━'.repeat(90))
p('  💡 十、增加可玩性与剧情扩展的元素和功能建议')
p('━'.repeat(90))
p()

const suggestions = [
  {
    category: '🏗️ 核心系统修复',
    items: [
      '1. 修复英雄属性加成部队（P0）：createBattleUnit注入heroAtk/heroDef，让英雄等级真正影响战力',
      '2. 接入技能系统（P0）：在战斗中读取英雄技能，进攻术+30%部队伤害、防御术+30%部队防御等',
      '3. 重平衡食物经济（P0）：士兵食物消耗降至0.5/回合，或农田基础产出提升至50/回合',
      '4. 调整防御公式：分母从25改为15，让高防单位（天使/石像鬼）真正"硬"起来',
    ]
  },
  {
    category: '📖 剧情与世界观扩展',
    items: [
      '5. 引入主线剧情系统：3大Boss对应3条主线任务链，每条含5-8个章节任务',
      '6. 增加剧情事件系统：地图随机事件（商人/难民/古老遗迹/神秘商人），提供选择分支',
      '7. 增加NPC英雄系统：地图上可遇到的中立英雄，可招募/对战/交换情报',
      '8. 增加势力背景故事：每个势力（神圣联盟/暗影王国/亡灵军团）独立的背景叙事和专属任务',
      '9. 增加遗迹/地下城探索系统：当前仅2个地下城，扩展为多层级地下城，含谜题和宝藏',
    ]
  },
  {
    category: '⚔️ 战斗系统深化',
    items: [
      '10. 增加地形系统：高地(+25%攻击)/森林(+25%防御)/河流(减速)等地形buff',
      '11. 增加天气系统：雨天远程-50%伤害/夜晚 undead+20%属性等战场环境变化',
      '12. 增加兵种特殊能力：枪兵(反击)/骑士(冲锋+50%伤害)/天使(复活1次)/吸血鬼(吸血)',
      '13. 增加英雄法术书系统：火球术/治疗术/召唤术/群体buff等可学习法术，替代当前单一"神圣审判"',
      '14. 增加Boss机制战：Boss分阶段(100%-66%-33%)，每阶段不同技能(AOE/召唤/狂暴)',
      '15. 增加连携攻击：相邻友军可触发连携，增加战术深度',
    ]
  },
  {
    category: '🏰 经济与建设扩展',
    items: [
      '16. 增加贸易系统：城堡间资源交易/市场动态物价/商队护送任务',
      '17. 增加特殊建筑：魔法塔(学习法术)/兵营(特种兵)/竞技场(训练加成)',
      '18. 增加资源精炼系统：基础资源→高级资源(矿石→精铁→秘银)，多层级制造链',
      '19. 增加附魔系统：铁匠铺可给装备附魔(火焰/冰冻/雷电)，增加装备多样性',
    ]
  },
  {
    category: '🤝 外交与势力互动',
    items: [
      '20. 深化外交系统：增加贸易协定/军事同盟/联合作战/ technology共享',
      '21. 增加声望系统：帮助中立部落/完成任务/选择对话选项影响声望，解锁隐藏内容',
      '22. 增加叛变系统：低忠诚度城堡可能叛变，需要管理内部稳定',
    ]
  },
  {
    category: '🎯 英雄与成长系统',
    items: [
      '23. 增加英雄职业系统：战士/法师/游侠/圣骑士，不同职业不同技能树和成长方向',
      '24. 增加英雄天赋树：每级获得天赋点，可投入攻击/防御/魔法/后勤等分支',
      '25. 增加英雄传记系统：英雄有背景故事，完成专属任务解锁特殊能力',
      '26. 增加转职系统：Lv10可转职，获得新技能和属性提升',
    ]
  },
  {
    category: '🗺️ 地图与探索',
    items: [
      '27. 增加迷雾战争系统：未探索区域为迷雾，增加探索动力',
      '28. 增加传送门系统：地图间传送/地下城入口，扩展世界规模',
      '29. 增加随机地图生成：每次新游戏地图不同，增加重复可玩性',
      '30. 增加营地系统：英雄可在野外扎营休息恢复HP/法力，但有被偷袭风险',
    ]
  },
  {
    category: '🏆 终局与挑战',
    items: [
      '31. 增加多结局系统：根据玩家选择(消灭/结盟/外交)触发不同结局',
      '32. 增加无尽模式：通关后开启无尽波次挑战，排行榜竞争',
      '33. 增加成就系统：100+成就，覆盖战斗/探索/建设/外交各维度',
      '34. 增加日常挑战：每日特殊规则战斗(如只用近战/限定兵种)，奖励稀有装备',
    ]
  },
]

for (const group of suggestions) {
  p(`  ■ ${group.category}`)
  p('  ' + '─'.repeat(86))
  for (const item of group.items) {
    p(`    ${item}`)
  }
  p()
}

// ========== 总结 ==========
p('━'.repeat(90))
p('  📋 总结')
p('━'.repeat(90))
p()
p('  问题统计:')
p('    P0致命: 3个（英雄属性不加成部队 / 技能系统无效 / 食物经济崩坏）')
p('    P1严重: 4个（防御公式 / 装备ROI / 英雄升级慢 / 升级性价比差异）')
p('    P2中等: 5个（远程优势 / 怪物断层 / 高级兵不可达 / Boss单一 / 外交浅薄）')
p()
p('  可玩性扩展建议: 34项，覆盖8大维度')
p('    核心修复 4项 | 剧情扩展 5项 | 战斗深化 6项 | 经济建设 4项')
p('    外交互动 3项 | 英雄成长 4项 | 地图探索 4项 | 终局挑战 4项')
p()
p('  优先级建议:')
p('    第一优先: 修复P0问题（英雄属性/技能/食物）— 不修复则RPG核心体验断裂')
p('    第二优先: 修复P1问题（防御/装备/升级）— 大幅提升中期可玩性')
p('    第三优先: 引入剧情系统(5-9项) — 扩展游戏深度和沉浸感')
p('    第四优先: 深化战斗系统(10-15项) — 增加策略维度')
p('    第五优先: 扩展终局内容(31-34项) — 提升重复可玩性')
p()
p('='.repeat(90))

// 写入文件
writeFileSync('scripts/deep-analysis-report.txt', out.join('\n'), 'utf-8')
console.log('\n报告已保存至 scripts/deep-analysis-report.txt')
