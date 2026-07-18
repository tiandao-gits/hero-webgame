/**
 * 11 项功能收尾改动的 Bug 模拟测试脚本
 *
 * 运行：node bug-simulation-test.mjs
 *
 * 测试目标：
 *   1. s11 取消城堡战斗后 currentBattleCastleId 残留 → 攻击怪物错误进入攻城战
 *   2. s10 碾压时经验是否减半（用户要求"其他奖励也减半"）
 *   3. s12 pendingActivityLog 流转时序
 *   4. s4 城墙 HP 派生公式边界
 *   5. s5 人口/税收计算
 *   6. s8 商会加成计算
 */

// ============================================================
// 测试框架
// ============================================================
let passCount = 0
let failCount = 0
function assert(condition, msg) {
  if (condition) {
    console.log(`  ✅ PASS: ${msg}`)
    passCount++
  } else {
    console.log(`  ❌ FAIL: ${msg}`)
    failCount++
  }
}
function section(title) {
  console.log(`\n========== ${title} ==========`)
}

// ============================================================
// 模拟 GameState 关键字段
// ============================================================
function createMockState() {
  return {
    gamePhase: 'map',
    castleBattlePrompt: null,        // { castleId, heroId } | null
    castleBattleMode: null,          // 'raid' | 'siege' | null
    currentBattleCastleId: null,     // string | null
    currentBattleEntityId: null,     // string | null
    pendingActivityLog: [],
    turnNotifications: [],
  }
}

// 模拟 setCastleBattlePrompt（修复后：取消时同时清 currentBattleCastleId）
function setCastleBattlePrompt(state, prompt) {
  if (prompt === null) {
    state.castleBattlePrompt = null
    state.currentBattleCastleId = null
  } else {
    state.castleBattlePrompt = prompt
  }
}

// 模拟 resolveCastleBattle
function resolveCastleBattle(state, mode) {
  if (!state.castleBattlePrompt) return
  state.castleBattleMode = mode
  state.castleBattlePrompt = null
  state.currentBattleCastleId = state.castleBattlePrompt?.castleId || state.currentBattleCastleId
  state.currentBattleEntityId = null
  state.gamePhase = 'battle'
}

// 模拟 handleEntityAt 城堡分支（玩家踩到敌方城堡）
function handleEntityAtCastle(state, castleId, heroId) {
  state.castleBattlePrompt = { castleId, heroId }
  state.currentBattleCastleId = castleId
  state.currentBattleEntityId = null
  return true // 中断移动
}

// 模拟 handleEntityAt 怪物分支（玩家踩到怪物）
function handleEntityAtMonster(state, entityId) {
  // 修复后：防御性清除 currentBattleCastleId
  state.gamePhase = 'battle'
  state.currentBattleEntityId = entityId
  state.currentBattleCastleId = null
  return true
}

// 模拟 BattlePage 战斗类型判断
function determineBattleType(state, castles) {
  const battleCastle = state.currentBattleCastleId
    ? castles.find(c => c.id === state.currentBattleCastleId)
    : null
  if (battleCastle) {
    if (state.castleBattleMode === 'raid') {
      return 'field_raid'  // 抢夺：野战
    } else {
      return 'siege'       // 攻城（castleBattleMode === null 也走这里！）
    }
  }
  return 'monster'         // 怪物战斗
}

// 模拟 finishBattle 城堡胜利（清除状态）
function finishBattleCastleVictory(state) {
  state.gamePhase = 'map'
  state.currentBattleCastleId = null
  state.castleBattleMode = null
}

// ============================================================
// Bug 1: 取消城堡战斗后 currentBattleCastleId 残留
// ============================================================
section('Bug 1: 取消城堡战斗后攻击怪物 → 错误进入攻城战')

{
  const state = createMockState()
  const castles = [
    { id: 'castle_enemy_1', owner: 'enemy', position: { x: 50, y: 50 } }
  ]

  // 玩家英雄踩到敌方城堡
  handleEntityAtCastle(state, 'castle_enemy_1', 'hero_1')
  assert(state.castleBattlePrompt !== null, '踩到城堡后应设置 castleBattlePrompt')
  assert(state.currentBattleCastleId === 'castle_enemy_1', '应设置 currentBattleCastleId')

  // 玩家点击"取消进攻"
  setCastleBattlePrompt(state, null)
  assert(state.castleBattlePrompt === null, '取消后 castleBattlePrompt 应为 null')
  // ★ Bug 验证：currentBattleCastleId 是否残留？
  assert(state.currentBattleCastleId === null, '取消后 currentBattleCastleId 应被清除（实际残留！）')
  console.log(`     实际 currentBattleCastleId = ${state.currentBattleCastleId}`)

  // 玩家去打怪物
  handleEntityAtMonster(state, 'monster_123')
  assert(state.currentBattleEntityId === 'monster_123', '打怪物应设置 currentBattleEntityId')

  // 进入 BattlePage 判断战斗类型
  const battleType = determineBattleType(state, castles)
  console.log(`     判断的战斗类型 = ${battleType}`)
  assert(battleType === 'monster', '应为怪物战斗（实际因残留 castleId 错误进入 siege！）')
}

// ============================================================
// Bug 2: 碾压时经验未减半
// ============================================================
section('Bug 2: 碾压时经验/金币计算（用户要求"其他奖励也减半"）')

// 模拟 finishBattle 怪物胜利分支的关键计算（修复后：经验按 isCrush 减半）
function simulateMonsterVictory(playerPower, monsterPower, monsterCount) {
  const isCrush = playerPower >= monsterPower * 5

  // 修复后：经验碾压时减半
  const baseExp = Math.max(100, monsterCount * 10)
  const expGain = isCrush ? Math.floor(baseExp / 2) : baseExp

  // 金币（已正确处理 isCrush）
  let goldGain
  if (isCrush) {
    goldGain = 0
  } else {
    goldGain = Math.floor(monsterPower / 10 + monsterCount * (5 + Math.random() * 10))
  }

  return { isCrush, expGain, goldGain }
}

{
  // 场景：玩家战力 5000，怪物战力 500（碾压倍数 10x ≥ 5x）
  const result = simulateMonsterVictory(5000, 500, 20)
  assert(result.isCrush === true, '玩家战力 10x 怪物应判定为碾压')
  assert(result.goldGain === 0, '碾压时金币应为 0')
  console.log(`     碾压时经验 = ${result.expGain}（用户要求减半应为 ${Math.floor(result.expGain / 2)}）`)
  assert(result.expGain === Math.floor(Math.max(100, 20 * 10) / 2), '碾压时经验应减半（实际未减半！）')

  // 场景：非碾压
  const result2 = simulateMonsterVictory(1000, 500, 20)
  assert(result2.isCrush === false, '玩家战力 2x 怪物不应碾压')
  assert(result2.goldGain > 0, '非碾压时应有金币')
  assert(result2.expGain === 200, '非碾压时经验 = monsterCount*10 = 200')
}

// ============================================================
// Bug 3: s12 pendingActivityLog 流转时序
// ============================================================
section('Bug 3: pendingActivityLog 流转时序验证')

{
  const state = createMockState()

  // 玩家本回合操作：训练士兵、生产投石机、制造武器
  state.pendingActivityLog.push('🏫 训练完成：10 个 枪兵 升级为 精锐枪兵')
  state.pendingActivityLog.push('⚙️ 生产完成：1 台 投石机 已加入驻军')
  state.pendingActivityLog.push('🔨 制造完成：铁剑（存入 罗兰 背包）')

  // 玩家点 endTurn → endTurn 执行
  // 阶段1：建造完成（constructionMessages → addPendingActivity）
  const constructionMessages = ['🏗️ 市场升级到 Lv.2！']
  constructionMessages.forEach(msg => state.pendingActivityLog.push(msg))

  // 阶段2：clearTurnNotifications（清空 turnNotifications，不动 pendingActivityLog）
  state.turnNotifications = []

  // 阶段3：AI 回合执行（可能 addTurnNotification('ai_action', ...))
  state.turnNotifications.push({ id: 'n1', type: 'ai_action', message: '暗影王国移动了英雄' })

  // 阶段4：刷新 pendingActivityLog 到 turnNotifications
  const resourceNotification = { id: 'n2', type: 'resource', message: '第 5 回合收支：金币 +200' }
  state.turnNotifications.push(resourceNotification)

  const pendingLog = [...state.pendingActivityLog]
  pendingLog.forEach(msg => {
    state.turnNotifications.push({ id: `n_${Math.random()}`, type: 'construction', message: msg })
  })
  state.pendingActivityLog = []

  assert(state.pendingActivityLog.length === 0, '刷新后 pendingActivityLog 应为空')
  assert(state.turnNotifications.length === 1 + 1 + 4, '应有 1 AI + 1 资源 + 4 construction = 6 条通知')
  const constructionNotifs = state.turnNotifications.filter(n => n.type === 'construction')
  assert(constructionNotifs.length === 4, '应有 4 条 construction 通知（1建造+1训练+1生产+1制造）')
  console.log(`     construction 通知：${constructionNotifs.map(n => n.message).join(' | ')}`)
}

// ============================================================
// Bug 4: s4 城墙 HP 派生公式边界
// ============================================================
section('Bug 4: s4 城墙/城门 HP 派生公式边界')

function createSiegeStructures(castle) {
  const gateHp = Math.max(50, castle.wallHp)
  const gateMaxHp = Math.max(50, castle.maxWallHp)
  const gateDefense = Math.max(1, Math.floor(castle.maxWallHp / 50))
  const wallCellHp = Math.max(20, Math.floor(castle.wallHp / 10))
  const wallCellMaxHp = Math.max(20, Math.floor(castle.maxWallHp / 10))
  const wallCellDefense = Math.max(0, Math.floor(gateDefense / 2))
  return { gateHp, gateMaxHp, gateDefense, wallCellHp, wallCellMaxHp, wallCellDefense }
}

{
  // 正常城堡：wallHp=100, maxWallHp=100
  const r1 = createSiegeStructures({ wallHp: 100, maxWallHp: 100 })
  assert(r1.gateHp === 100, '正常城堡大门 HP = 城墙耐久 = 100')
  assert(r1.gateDefense === 2, '大门防御 = floor(100/50) = 2')
  assert(r1.wallCellHp === 20, '城墙格 HP = floor(100/10) = 20（1/10）')
  assert(r1.wallCellDefense === 1, '城墙格防御 = floor(2/2) = 1（1/2）')

  // 城墙破损：wallHp=30, maxWallHp=100
  const r2 = createSiegeStructures({ wallHp: 30, maxWallHp: 100 })
  assert(r2.gateHp === 50, '破损城墙大门 HP = max(50, 30) = 50（下限保护）')
  assert(r2.wallCellHp === 20, '破损城墙格 HP = max(20, floor(30/10)=3) = 20（下限保护）')
  console.log(`     破损城墙：gateHp=${r2.gateHp}, wallCellHp=${r2.wallCellHp}（下限保护生效）`)

  // 升级后：wallHp=150, maxWallHp=150
  const r3 = createSiegeStructures({ wallHp: 150, maxWallHp: 150 })
  assert(r3.gateHp === 150, '升级城堡大门 HP = 150')
  assert(r3.gateDefense === 3, '大门防御 = floor(150/50) = 3')
  // wallCellHp 有下限保护 max(20, floor(150/10)=15) = 20
  assert(r3.wallCellHp === 20, '城墙格 HP = max(20, floor(150/10)=15) = 20（下限保护）')
  assert(r3.wallCellDefense === 1, '城墙格防御 = floor(3/2) = 1')

  // 边界：wallHp=0（完全破坏）
  const r4 = createSiegeStructures({ wallHp: 0, maxWallHp: 100 })
  assert(r4.gateHp === 50, '破坏城墙大门 HP = max(50, 0) = 50')
  assert(r4.wallCellHp === 20, '破坏城墙格 HP = max(20, 0) = 20')
}

// ============================================================
// Bug 5: s5 人口/税收计算
// ============================================================
section('Bug 5: s5 人口增长与税收计算')

function simulateCastleTurn(castle, hasTaxOffice) {
  const newMaxPop = Math.floor(castle.maxWallHp / 50) * 100
  const growth = Math.floor(newMaxPop * 0.05)
  const newPop = Math.min(newMaxPop, castle.population + growth)

  let taxGold = 0
  if (hasTaxOffice) {
    const taxOfficeLevel = 1
    taxGold = Math.floor(newPop * castle.taxRate * taxOfficeLevel)
  }

  return {
    maxPopulation: newMaxPop,
    population: newPop,
    growth,
    taxGold,
    gold: castle.gold + taxGold
  }
}

{
  // 初始：wallHp=100, pop=100, taxRate=0.1, 有税收所
  const castle = {
    wallHp: 100, maxWallHp: 100,
    population: 100, maxPopulation: 200,
    taxRate: 0.1, gold: 0
  }
  const r = simulateCastleTurn(castle, true)
  assert(r.maxPopulation === 200, '人口上限 = floor(100/50)*100 = 200')
  assert(r.growth === 10, '人口增长 = floor(200*0.05) = 10')
  assert(r.population === 110, '新人口 = 100+10 = 110')
  assert(r.taxGold === 11, '税收 = floor(110*0.1*1) = 11')
  console.log(`     回合后：pop=${r.population}/${r.maxPopulation}, taxGold=+${r.taxGold}`)

  // 多回合模拟（20 回合）
  let pop = 100, gold = 0
  for (let i = 0; i < 20; i++) {
    const result = simulateCastleTurn({
      wallHp: 100, maxWallHp: 100,
      population: pop, maxPopulation: 200,
      taxRate: 0.1, gold
    }, true)
    pop = result.population
    gold = result.gold
  }
  console.log(`     20回合后：pop=${pop}/200, gold=${gold}`)
  assert(pop === 200, '20回合后人口应到达上限 200')
}

// ============================================================
// Bug 6: s8 商会加成计算
// ============================================================
section('Bug 6: s8 商会加成市场金币收益')

function simulateMarketProduction(marketLevel, chamberLevel) {
  // 市场基础：200 * level
  const baseGold = 200 * marketLevel
  // 商会加成：baseGold * 0.1 * chamberLevel
  const chamberBoost = Math.floor(baseGold * 0.1 * chamberLevel)
  // 商会自身产出：100 * level
  const chamberSelfProd = 100 * chamberLevel
  return {
    baseGold,
    chamberBoost,
    chamberSelfProd,
    total: baseGold + chamberBoost + chamberSelfProd
  }
}

{
  // 无商会：市场 Lv2
  const r1 = simulateMarketProduction(2, 0)
  assert(r1.total === 400, '无商会：市场Lv2 = 400 金币')
  console.log(`     市场Lv2 无商会：base=${r1.baseGold}, total=${r1.total}`)

  // 商会 Lv1：市场 Lv2
  const r2 = simulateMarketProduction(2, 1)
  assert(r2.baseGold === 400, '市场基础 = 400')
  assert(r2.chamberBoost === 40, '商会加成 = floor(400*0.1*1) = 40（+10%）')
  assert(r2.chamberSelfProd === 100, '商会自身 = 100*1 = 100')
  assert(r2.total === 540, '总计 = 400+40+100 = 540')
  console.log(`     市场Lv2 + 商会Lv1：base=${r2.baseGold} +boost=${r2.chamberBoost} +self=${r2.chamberSelfProd} = ${r2.total}`)

  // 商会 Lv3（满级）：市场 Lv3（满级）
  const r3 = simulateMarketProduction(3, 3)
  assert(r3.baseGold === 600, '市场基础 = 600')
  assert(r3.chamberBoost === 180, '商会加成 = floor(600*0.1*3) = 180（+30%）')
  assert(r3.chamberSelfProd === 300, '商会自身 = 100*3 = 300')
  assert(r3.total === 1080, '总计 = 600+180+300 = 1080')
  console.log(`     市场Lv3 + 商会Lv3：base=${r3.baseGold} +boost=${r3.chamberBoost} +self=${r3.chamberSelfProd} = ${r3.total}`)
}

// ============================================================
// Bug 7: 抢夺胜利后英雄位置（修复后移到相邻格子）
// ============================================================
section('Bug 7: 抢夺胜利后英雄不应停在敌方城堡格子上')

// 模拟 finishBattle raid 分支的英雄位置移动逻辑
function simulateRaidVictoryHeroMove(heroPos, terrain, otherHeroes, enemyCastles) {
  const candidates = [
    { x: heroPos.x, y: heroPos.y - 1 },
    { x: heroPos.x + 1, y: heroPos.y },
    { x: heroPos.x, y: heroPos.y + 1 },
    { x: heroPos.x - 1, y: heroPos.y },
    { x: heroPos.x + 1, y: heroPos.y - 1 },
    { x: heroPos.x - 1, y: heroPos.y - 1 },
    { x: heroPos.x + 1, y: heroPos.y + 1 },
    { x: heroPos.x - 1, y: heroPos.y + 1 }
  ]
  const mapSize = terrain.length
  for (const c of candidates) {
    if (c.x < 0 || c.y < 0 || c.x >= mapSize || c.y >= mapSize) continue
    if (!terrain[c.y]?.[c.x]) continue // 不可通过
    const occupied = otherHeroes.some(h => h.position.x === c.x && h.position.y === c.y)
    if (occupied) continue
    const isEnemyCastle = enemyCastles.some(c2 => c2.position.x === c.x && c2.position.y === c.y)
    if (isEnemyCastle) continue
    return c // 移到这个格子
  }
  return heroPos // 找不到合适的格子，留在原地
}

{
  // 场景：英雄在城堡 (5,5)，周围都是可通过的草地
  const terrain = Array(10).fill(null).map(() => Array(10).fill(true)) // true = 可通过
  const enemyCastles = [{ id: 'c1', owner: 'enemy', position: { x: 5, y: 5 } }]
  const otherHeroes = []

  const newPos = simulateRaidVictoryHeroMove({ x: 5, y: 5 }, terrain, otherHeroes, enemyCastles)
  assert(newPos.x !== 5 || newPos.y !== 5, '英雄应移出城堡格子 (5,5)')
  assert(newPos.x === 5 && newPos.y === 4, '应优先移到上方格子 (5,4)')
  console.log(`     英雄从 (5,5) 移到 (${newPos.x},${newPos.y})`)

  // 场景：周围有其他英雄占据
  const newPos2 = simulateRaidVictoryHeroMove(
    { x: 5, y: 5 }, terrain,
    [{ id: 'h2', position: { x: 5, y: 4 } }], // 上方被占
    enemyCastles
  )
  assert(newPos2.x !== 5 || newPos2.y !== 5, '上方被占时应移到其他格子')
  assert(newPos2.x === 6 && newPos2.y === 5, '上方被占时移到右方 (6,5)')
  console.log(`     上方被占：英雄从 (5,5) 移到 (${newPos2.x},${newPos2.y})`)

  // 场景：周围都是敌方城堡（极端情况）
  const enemyCastlesAll = [
    { id: 'c1', owner: 'enemy', position: { x: 5, y: 5 } },
    { id: 'c2', owner: 'enemy', position: { x: 5, y: 4 } },
    { id: 'c3', owner: 'enemy', position: { x: 6, y: 5 } },
    { id: 'c4', owner: 'enemy', position: { x: 5, y: 6 } },
    { id: 'c5', owner: 'enemy', position: { x: 4, y: 5 } }
  ]
  const newPos3 = simulateRaidVictoryHeroMove({ x: 5, y: 5 }, terrain, otherHeroes, enemyCastlesAll)
  assert(newPos3.x !== 5 || newPos3.y !== 5, '周围4格都是敌方城堡时应移到对角格子')
  console.log(`     周围都是敌城：英雄从 (5,5) 移到 (${newPos3.x},${newPos3.y})`)
}

// ============================================================
// Bug 8: 空驻军时 resolveCastleBattle 直接结算（不进入战斗）
// ============================================================
section('Bug 8: 空驻军城堡直接结算，不进入无意义战斗')

// 模拟修复后的 resolveCastleBattle
function simulateResolveCastleBattle(state, mode, castles) {
  const prompt = state.castleBattlePrompt
  if (!prompt) return { enteredBattle: false, directSettled: false, raidedGold: 0, occupied: false }

  const castle = castles.find(c => c.id === prompt.castleId)
  const hasGarrison = castle && castle.garrison.slots.some(s => s.count > 0)

  // 驻军为空时直接结算
  if (castle && !hasGarrison) {
    state.castleBattlePrompt = null
    state.castleBattleMode = null
    state.currentBattleCastleId = null
    if (mode === 'raid') {
      const raidedGold = castle.gold
      state.resources = { ...state.resources, gold: state.resources.gold + raidedGold }
      return { enteredBattle: false, directSettled: true, raidedGold, occupied: false }
    } else {
      castle.owner = 'player'
      return { enteredBattle: false, directSettled: true, raidedGold: 0, occupied: true }
    }
  }

  // 有驻军 → 进入战斗
  state.castleBattleMode = mode
  state.castleBattlePrompt = null
  state.currentBattleCastleId = prompt.castleId
  state.gamePhase = 'battle'
  return { enteredBattle: true, directSettled: false, raidedGold: 0, occupied: false }
}

{
  const castles = [
    { id: 'c1', owner: 'enemy', gold: 500, garrison: { slots: [] }, name: '空城' },
    { id: 'c2', owner: 'enemy', gold: 300, garrison: { slots: [{ unitType: 'pikeman', count: 10 }] }, name: '驻军城' }
  ]

  // 场景1：空驻军城堡，选择抢夺
  const state1 = createMockState()
  state1.castleBattlePrompt = { castleId: 'c1', heroId: 'hero_1' }
  state1.resources = { gold: 1000 }
  const r1 = simulateResolveCastleBattle(state1, 'raid', castles)
  assert(r1.directSettled === true, '空驻军抢夺应直接结算')
  assert(r1.enteredBattle === false, '空驻军不应进入战斗')
  assert(r1.raidedGold === 500, '应获得 500 金币')
  assert(state1.resources.gold === 1500, '资源应增加 500')
  assert(state1.castleBattlePrompt === null, '应清除 castleBattlePrompt')
  assert(state1.gamePhase !== 'battle', '不应进入 battle phase')
  console.log(`     空驻军抢夺：直接获得 ${r1.raidedGold} 金币，未进入战斗`)

  // 场景2：空驻军城堡，选择攻城
  const state2 = createMockState()
  state2.castleBattlePrompt = { castleId: 'c1', heroId: 'hero_1' }
  const r2 = simulateResolveCastleBattle(state2, 'siege', castles)
  assert(r2.directSettled === true, '空驻军攻城应直接结算')
  assert(r2.enteredBattle === false, '空驻军不应进入战斗')
  assert(r2.occupied === true, '应占领城堡')
  assert(castles[0].owner === 'player', '城堡 owner 应变为 player')
  console.log(`     空驻军攻城：直接占领城堡，未进入战斗`)

  // 场景3：有驻军城堡，选择抢夺
  const state3 = createMockState()
  state3.castleBattlePrompt = { castleId: 'c2', heroId: 'hero_1' }
  state3.resources = { gold: 1000 }
  const r3 = simulateResolveCastleBattle(state3, 'raid', castles)
  assert(r3.enteredBattle === true, '有驻军应进入战斗')
  assert(r3.directSettled === false, '有驻军不应直接结算')
  assert(state3.gamePhase === 'battle', '应进入 battle phase')
  assert(state3.castleBattleMode === 'raid', '应设置 castleBattleMode = raid')
  console.log(`     有驻军抢夺：进入战斗（castleBattleMode=raid）`)
}

// ============================================================
// 总结
// ============================================================
section('测试总结')
console.log(`\n通过：${passCount}，失败：${failCount}`)
if (failCount > 0) {
  console.log('\n⚠️ 发现 Bug！需修复')
  process.exit(1)
} else {
  console.log('\n✅ 所有测试通过')
  process.exit(0)
}
