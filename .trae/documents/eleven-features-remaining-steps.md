# 11 项功能增强 - 剩余步骤实施计划（s4-s13）

## 概述

本计划承接之前已完成的步骤 1-3（类型系统基础、可行走格子对比度、中立部落靠近玩家），聚焦剩余 9 个步骤（s4-s12）及最终 TypeScript 验证（s13）。

## 当前已完成状态

| 步骤 | 功能 | 状态 | 文件 |
|------|------|------|------|
| s1 | 类型系统基础（Castle 新字段、SiegeStructure.defense、BattleUnit.isRetreating、新建筑） | ✅ | `types/game.ts`, `buildings.ts` |
| s2 | #3 可行走格子对比度 | ✅ | `GameMap.tsx` L535 |
| s3 | #4 中立部落靠近玩家 | ✅ | `gameStore.ts` L567-588 |

## 关键现状分析（Phase 1 探索结论）

### battleStore.ts 关键位置
- **L23-36**：`BattleInitConfig` 接口（需扩展 `castle?` 字段）
- **L334-364**：`createSiegeStructures(_defenderSide)` 硬编码 `gateHp=200, wallHp=300`，未使用 Castle 数据
- **L574**：`initBattle` 中 `createSiegeStructures(defenderSide)` 调用点
- **L764-769**：`attackSiegeStructure` 伤害公式 `damage = max(1, attacker.attack * attacker.count)`，未减结构体防御
- **L1647+**：`runAutoAction` AI 主入口
- **L1732-1758**：低血量撤退逻辑（`isLowHp` + `findRetreatPosition`），未在单位上标记 `isRetreating`
- **L1767+**：英雄"不越过最近近战单位"规则（需被追击模式绕过）

### gameStore.ts 关键位置
- **L277-297**：`createInitialCastle` 未设置 `gold/population/maxPopulation/taxRate` 默认值
- **L300-319**：`createEnemyCastle` 同上
- **L952-968**：`handleEntityAt` 玩家英雄踩敌方城堡 → 直接进入攻城战（无抢夺选项）
- **L1004-1047**：宝箱开启逻辑（`loot.amount` 直接加金币，无商会加成）
- **L1145-1165**：`endTurn` 资源生产循环（仅累加 `config.production(level)`，无商会百分比加成）
- **L1276-1297**：建造进度推进 + `constructionMessages`（仅 toast，不入回合报告）
- **L1299-1316**：`set({...})` 状态更新（未含人口/税收字段）
- **L1730-1902**：`finishBattle` 攻城战结算分支（无 raid/siege 区分）
- **L1908-1975**：`finishBattle` 野战胜利奖励（金币公式 `monsterCount * (5+rand*10)`，无战力碾压判定）

### CastlePanel.tsx 关键位置
- **L149-203**：城墙维护区（修复 + 升级 +50HP），升级未联动 `maxPopulation`
- **L227-244**：Tabs 定义 `['buildings', 'recruit', 'train', 'craft', 'garrison']`（无税收 tab）
- **L344**：建筑列表 `Object.values(BUILDING_CONFIGS).map`（未过滤 `hidden`）
- **L304-306**：升级按钮文案"升级 +50 最大 HP（回满）"

### TurnMessage.tsx 现状
- 仅支持 3 种通知类型：`resource / ai_action / diplomacy`
- 5 秒自动关闭，`getIcon/getBgColor` switch 分支

### saveStore.ts 现状
- **L99-120**：`buildStateToSave` 持久化 `castles` 字段（含新字段，但旧存档加载时无迁移）
- 加载逻辑需补充字段默认值

---

## 步骤详细实施

### 步骤 4 (s4)：#11 城墙/城门血量统一
**目标**：城墙耐久 HP = 大门血量；城墙防御 = 大门防御；战斗时每个城墙格子 HP = 城墙耐久 HP 的 1/10，防御 = 1/2。

**文件 1：`src/stores/battleStore.ts`**

1. **修改 `createSiegeStructures`（L334-364）**：接受 `Castle` 参数，从 `castle.wallHp/maxWallHp` 派生结构体 HP 和防御：
```typescript
function createSiegeStructures(castle: Castle, defenderSide: 'player' | 'enemy'): SiegeStructure[] {
  const structures: SiegeStructure[] = []
  const wallX = 6
  // 大门：HP = 城墙耐久 HP，防御 = floor(maxWallHp/50)
  const gateHp = Math.max(50, castle.wallHp)
  const gateMaxHp = Math.max(50, castle.maxWallHp)
  const gateDefense = Math.max(1, Math.floor(castle.maxWallHp / 50))
  // 城墙格：HP = 城墙耐久 HP 的 1/10，防御 = 大门防御的 1/2
  const wallCellHp = Math.max(20, Math.floor(castle.wallHp / 10))
  const wallCellMaxHp = Math.max(20, Math.floor(castle.maxWallHp / 10))
  const wallCellDefense = Math.max(0, Math.floor(gateDefense / 2))
  
  const gateYs = [4, 5]
  for (const y of gateYs) {
    structures.push({
      id: `gate_${y}`, type: 'gate', position: { x: wallX, y },
      hp: gateHp, maxHp: gateMaxHp, defense: gateDefense, destroyed: false
    })
  }
  const wallYs = [0, 1, 2, 3, 6, 7, 8]
  for (const y of wallYs) {
    structures.push({
      id: `wall_${y}`, type: 'wall', position: { x: wallX, y },
      hp: wallCellHp, maxHp: wallCellMaxHp, defense: wallCellDefense, destroyed: false
    })
  }
  return structures
}
```

2. **扩展 `BattleInitConfig`（L23-36）**：新增 `castle?: Castle` 字段。

3. **更新 `initBattle` 调用（L574）**：
```typescript
const siegeStructures = battleType === 'siege' && config.castle
  ? createSiegeStructures(config.castle, defenderSide)
  : []
```

4. **修改 `attackSiegeStructure` 伤害公式（L764-769）**：扣除结构体防御：
```typescript
// 伤害计算：减去结构体防御
let damage = Math.max(1, attacker.attack * attacker.count - (structure.defense || 0))
// 攻城类单位对结构体伤害 ×2
if (!attacker.isHero && getAttackRangeClass(attacker.unitType) === 'siege') {
  damage = Math.floor(damage * 2)
}
```

5. **导入 Castle 类型**：文件顶部 `import` 添加 `Castle`。

**文件 2：`src/pages/BattlePage.tsx`**

6. **修改攻城战分支（L82-94）**：在 `initBattle` 配置中传入 `castle`：
```typescript
initBattle({
  playerArmy,
  enemyArmy: enemyArmy.length > 0 ? enemyArmy : [{ unitType: 'pikeman', count: 5 }],
  playerHero: playerHeroData,
  enemyHero: null,
  battleType: 'siege',
  defenderSide: 'enemy',
  castle: battleCastle  // 新增
})
```

---

### 步骤 5 (s5)：#9 人口系统
**目标**：城堡每回合增加人口，到达上限后不再增加；城墙级别越高，人口上限越多（`floor(maxWallHp/50)*100`）。

**文件：`src/stores/gameStore.ts`**

1. **`createInitialCastle`（L277-297）添加默认值**：
```typescript
gold: 0,
population: 100,
maxPopulation: 200,  // floor(100/50)*100 = 200
taxRate: 0.1
```

2. **`createEnemyCastle`（L300-319）添加同样默认值**。

3. **`endTurn` 在建筑生产循环后（L1165 之后）添加人口增长逻辑**：
```typescript
// 人口增长：每回合 +5% 上限，至 maxPopulation 停止
const castlesWithPopulation = state.castles.map(castle => {
  if (castle.owner !== 'player') return castle
  const newMaxPop = Math.floor(castle.maxWallHp / 50) * 100
  const growth = Math.floor(newMaxPop * 0.05)
  const newPop = Math.min(newMaxPop, castle.population + growth)
  return { ...castle, maxPopulation: newMaxPop, population: newPop }
})
```
（后续 `set({ castles: ... })` 中使用 `castlesWithPopulation` 替代 `state.castles`，注意与建造进度推进的 `updatedCastles` 合并：先做人口增长，再做建造推进，两者链式处理。）

**文件：`src/stores/saveStore.ts`**

4. **`loadFromSlot` 加载后迁移**：遍历 `state.castles`，对每个城堡补齐缺失字段：
```typescript
castles: (loadedState.castles || []).map(c => ({
  ...c,
  gold: c.gold ?? 0,
  population: c.population ?? 100,
  maxPopulation: c.maxPopulation ?? Math.floor((c.maxWallHp || 100) / 50) * 100,
  taxRate: c.taxRate ?? 0.1
}))
```

---

### 步骤 6 (s6)：#8 税收所 + 城堡金库
**目标**：城堡金币通过税收所每回合累积，英雄到城堡周围才能获取；城堡详情加税收 tab，可调税率；税收跟人口相关。

**文件 1：`src/stores/gameStore.ts`**

1. **`endTurn` 人口增长后添加税收累积**（紧接 s5 的人口增长逻辑）：
```typescript
// 税收累积：taxGold = floor(population * taxRate * taxOfficeLevel)
// 仅当城堡建有税收所时产出
const castlesWithTax = castlesWithPopulation.map(castle => {
  if (castle.owner !== 'player') return castle
  const taxOffice = castle.buildings.find(b => b.type === 'tax_office')
  if (!taxOffice) return castle
  const taxGold = Math.floor(castle.population * castle.taxRate * taxOffice.level)
  return { ...castle, gold: castle.gold + taxGold }
})
```

2. **新增 action `collectCastleGold(heroId: string)`**：检查英雄是否相邻玩家城堡，收取金币：
```typescript
collectCastleGold: (heroId) => {
  const state = get()
  const hero = state.heroes.find(h => h.id === heroId)
  if (!hero || hero.factionId !== 'player') return
  // 查找英雄相邻或同格的玩家城堡
  const adjacentCastles = state.castles.filter(c =>
    c.owner === 'player' &&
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
}
```

3. **新增 action `setTaxRate(castleId: string, rate: number)`**：限制 0~0.5。

4. **在 `moveHero` 完成后自动触发收取**：在 `moveHero` action 末尾（路径走完后），若英雄是玩家方，调用 `get().collectCastleGold(heroId)`。注意 AI 英雄不触发。

5. **GameStore 接口扩展**：添加 `collectCastleGold`、`setTaxRate` 方法签名。

**文件 2：`src/ui/castle/CastlePanel.tsx`**

6. **Tabs 数组扩展（L228）**：`['buildings', 'recruit', 'train', 'craft', 'garrison', 'tax']`，并添加 '税收' 文案。

7. **新增税收 tab 内容区**（在 garrison tab 后追加）：
   - 显示当前金库 `castle.gold`、人口 `population/maxPopulation`、税率 `taxRate*100%`
   - 税率调整：5 个按钮（0% / 10% / 20% / 30% / 50%）调用 `setTaxRate`
   - 显示"英雄到达城堡周围自动收取"提示
   - 若 `selectedHeroData` 相邻城堡，显示"立即收取"按钮（手动收取）

8. **Header（L213-219）追加人口显示**：在防御值徽章后添加人口徽章。

---

### 步骤 7 (s7)：#10 城墙升级合并
**目标**：城墙建筑从建筑列表去掉（已通过 `hidden:true` 实现，但 UI 未过滤）；升级按钮加血同时升级防御力和人口上限。

**文件：`src/ui/castle/CastlePanel.tsx`**

1. **过滤隐藏建筑（L344）**：
```typescript
{Object.values(BUILDING_CONFIGS).filter(c => !c.hidden).map(config => {
```

2. **修改 `handleUpgradeWall`（L187-203）**：联动 `maxPopulation`：
```typescript
const handleUpgradeWall = () => {
  // ... 原前置检查
  const newMax = playerCastle.maxWallHp + 50
  const newMaxPop = Math.floor(newMax / 50) * 100
  updateCastle(playerCastle.id, {
    maxWallHp: newMax,
    wallHp: newMax,
    maxPopulation: newMaxPop
  })
  ui.toast.success(`城墙升级！最大 HP ${newMax}，人口上限 ${newMaxPop}`)
}
```

3. **修改升级按钮文案（L304-306）**：
```
升级 +50 最大 HP（回满）· 防御 +1 · 人口上限 +100
```

4. **城墙维护区添加人口显示**（L262-266 防御值徽章后追加人口徽章）：
```jsx
<div className="bg-emerald-900/40 border border-emerald-500/40 rounded px-2 py-1 text-center">
  <div className="text-[9px] text-emerald-300/70">人口</div>
  <div className="text-sm text-emerald-300 font-bold leading-none">
    {playerCastle.population}/{playerCastle.maxPopulation}
  </div>
</div>
```

---

### 步骤 8 (s8)：#5 商会建筑
**目标**：商会按百分比提升市场金币收益，1 级 +10% 市场金币 + 额外 100 金币。

**文件：`src/stores/gameStore.ts`**

1. **修改 `endTurn` 资源生产循环（L1151-1165）**：先按建筑类型分别计算市场基础产出和商会加成：
```typescript
state.castles.forEach(castle => {
  if (castle.owner !== 'player') return
  const marketBuilding = castle.buildings.find(b => b.type === 'market')
  const chamberBuilding = castle.buildings.find(b => b.type === 'chamber_of_commerce')
  
  // 市场基础产出
  if (marketBuilding) {
    const marketConfig = BUILDING_CONFIGS.market
    const baseProd = marketConfig.production!(marketBuilding.level)
    production.gold += baseProd.gold || 0
    
    // 商会百分比加成 + 额外金币
    if (chamberBuilding) {
      const chamberBoost = Math.floor((baseProd.gold || 0) * 0.1 * chamberBuilding.level)
      const chamberBonus = 100 * chamberBuilding.level
      production.gold += chamberBoost + chamberBonus
    }
  }
  
  // 其他建筑（farm/mine/sawmill/chamber 自身 production 等）保持原逻辑
  castle.buildings.forEach(building => {
    if (building.type === 'market' || building.type === 'chamber_of_commerce') return  // 已单独处理
    const config = BUILDING_CONFIGS[building.type]
    if (config?.production) {
      const prod = config.production(building.level)
      Object.entries(prod).forEach(([key, val]) => {
        if (val) production[key as keyof Resources] += val
      })
    }
  })
})
```

---

### 步骤 9 (s9)：#1 敌人残血逃跑全队追击
**目标**：敌人残血逃跑时，所有非残血单位一起追击，可无视英雄在近战后方的 AI 规定。

**文件：`src/stores/battleStore.ts`**

1. **新增辅助函数 `isUnitRetreating(unit)`**：动态判断单位是否处于撤退状态（低血量且本回合已移动过）：
```typescript
function isUnitRetreating(unit: BattleUnit): boolean {
  return !unit.isHero && isLowHp(unit) && unit.hasMoved
}
```

2. **新增辅助函数 `getRetreatingEnemies(enemies)`**：
```typescript
function getRetreatingEnemies(enemies: BattleUnit[]): BattleUnit[] {
  return enemies.filter(e => isUnitRetreating(e))
}
```

3. **修改 `runAutoAction`（L1647+）**：在低血量撤退判定（L1732）之前，插入追击模式判定：
```typescript
// ===== 追击模式：若敌方有单位正在撤退，且本单位非残血，则全队追击 =====
const retreatingEnemies = getRetreatingEnemies(enemies)
const isPursuitMode = retreatingEnemies.length > 0 && !isLowHp(unit)

if (isPursuitMode) {
  // 选择最近撤退敌人为目标
  let pursuitTarget = retreatingEnemies[0]
  let pursuitDist = manhattan(unit.position, pursuitTarget.position)
  for (const e of retreatingEnemies) {
    const d = manhattan(unit.position, e.position)
    if (d < pursuitDist) { pursuitDist = d; pursuitTarget = e }
  }
  
  // 跳过英雄不越过前线规则：直接移动接近目标 + 攻击
  if (!unit.hasAttacked && manhattan(unit.position, pursuitTarget.position) <= attackRange) {
    useBattleStore.getState().attackUnit(unit.id, pursuitTarget.id)
    useBattleStore.setState({ aiThinking: false })
    return
  }
  if (!unit.hasMoved) {
    // 朝追击目标移动（无视英雄前线规则）
    const moveRange = getMoveRange(unit, state.currentTurn)
    const occupied = new Set(state.units.filter(u => u.id !== unit.id).map(u => `${u.position.x}-${u.position.y}`))
    const movable = state.battleType === 'siege'
      ? computeMovableBFS(unit, state.siegeStructures, state.defenderSide, occupied, moveRange)
      : computeMovableTiles(unit, occupied, moveRange)
    let bestPos: Position | null = null
    let bestScore = Infinity
    for (const pos of movable) {
      const d = manhattan(pos, pursuitTarget.position)
      if (d < bestScore) { bestScore = d; bestPos = pos }
    }
    if (bestPos) {
      useBattleStore.getState().moveUnit(unit.id, bestPos)
      setTimeout(() => {
        const s2 = useBattleStore.getState()
        const u2 = s2.units.find(u => u.id === unitId)
        if (u2 && !u2.hasAttacked && manhattan(u2.position, pursuitTarget.position) <= attackRange) {
          useBattleStore.getState().attackUnit(unitId, pursuitTarget.id)
        } else {
          useBattleStore.getState().endUnitTurn()
        }
        useBattleStore.setState({ aiThinking: false })
      }, 350)
      return
    }
  }
  // 无法移动到攻击范围 → 结束回合
  useBattleStore.getState().endUnitTurn()
  useBattleStore.setState({ aiThinking: false })
  return
}
```

4. **英雄前线规则绕过**：在 L1767+ 的英雄战术块开头添加 `if (isPursuitMode) { /* 跳过前线限制 */ }`。具体做法：在英雄战术块的"不越过最近近战单位"判定前加 `if (!isPursuitMode)`。

**注意**：由于 `isPursuitMode` 在前文已 return，追击模式下的英雄不会走到 L1767 的英雄战术块；但为安全起见，仍保留绕过逻辑注释。

---

### 步骤 10 (s10)：#6 打怪/宝箱金币改进
**目标**：打怪和宝箱增加金币，战斗力越高的怪金币越多；碾压战力时金币=0、其他奖励减半；宝箱金币与商会等级挂钩。

**文件 1：`src/stores/gameStore.ts`**

1. **新增辅助函数 `getNearestPlayerCastleChamberLevel(pos)`**：返回距离最近的玩家城堡的商会等级：
```typescript
function getNearestPlayerCastleChamberLevel(state: GameState, pos: Position): number {
  const playerCastles = state.castles.filter(c => c.owner === 'player')
  if (playerCastles.length === 0) return 0
  const nearest = playerCastles.sort((a, b) =>
    (Math.abs(a.position.x - pos.x) + Math.abs(a.position.y - pos.y)) -
    (Math.abs(b.position.x - pos.x) + Math.abs(b.position.y - pos.y))
  )[0]
  const chamber = nearest.buildings.find(b => b.type === 'chamber_of_commerce')
  return chamber?.level || 0
}
```

2. **修改 `finishBattle` 野战胜利分支（L1908-1975）**：金币和掉落按战力比调整：
```typescript
// 原有计算
const playerHero = state.heroes.find(h => h.id === state.selectedHero)
const playerPower = playerHero ? calculateHeroPower(playerHero) : 1000
const monsterPowerVal = entity ? calculateMonsterPower(entity.data.unitType, monsterCount) : 100
const powerRatio = monsterPowerVal / Math.max(1, playerPower)
const isCrush = playerPower >= monsterPowerVal * 5  // 碾压判定

// 金币奖励
let goldGain: number
if (isCrush) {
  goldGain = 0  // 碾压时金币为 0
} else {
  // 金币 = 怪物战力 / 10 + 怪物数量 × 随机(5~15)
  goldGain = Math.floor(monsterPowerVal / 10 + monsterCount * (5 + Math.random() * 10))
}

// 掉落：碾压时掉率减半（30% → 15%）
const droppedItem = isCrush
  ? (Math.random() < 0.15 ? rollRandomDrop(isBossKill, powerRatio) : null)
  : rollRandomDrop(isBossKill, powerRatio)
```

3. **修改宝箱开启（L1004-1047）**：金币宝箱按商会等级加成：
```typescript
if (loot.type === 'gold') {
  const chamberLevel = getNearestPlayerCastleChamberLevel(cur, curHero.position)
  const boostedAmount = Math.floor(loot.amount * (1 + chamberLevel * 0.1))
  newResources.gold += boostedAmount
  lootMsg = `宝箱：获得 ${boostedAmount} 金币${chamberLevel > 0 ? `（商会加成 +${chamberLevel * 10}%）` : ''}`
}
```

---

### 步骤 11 (s11)：#7 抢夺/攻城选择
**目标**：攻击城堡可选抢夺（全灭驻军获金币，不占领）或攻城（占领无金币）。

**文件 1：`src/stores/gameStore.ts`**

1. **GameState 扩展字段**：
```typescript
// 城堡战斗模式：'raid' 抢夺 / 'siege' 攻城 / null（未选择）
castleBattleMode: 'raid' | 'siege' | null
// 城堡战斗选择提示
castleBattlePrompt: { castleId: string; heroId: string } | null
```

2. **新增 actions**：
```typescript
setCastleBattlePrompt: (prompt) => set({ castleBattlePrompt: prompt })
resolveCastleBattle: (mode: 'raid' | 'siege') => {
  const state = get()
  const prompt = state.castleBattlePrompt
  if (!prompt) return
  set({
    castleBattleMode: mode,
    castleBattlePrompt: null,
    currentBattleCastleId: prompt.castleId,
    currentBattleEntityId: null,
    gamePhase: 'battle'
  })
}
```

3. **修改 `handleEntityAt`（L952-968）**：玩家英雄踩敌方城堡时，弹出选择而非直接进入攻城：
```typescript
if (castle && castle.owner === 'enemy' && curHero.factionId === 'player') {
  // 驻军为空且城墙已破 → 直接占领
  if (castle.garrison.slots.length === 0 && castle.wallHp <= castle.maxWallHp * 0.1) {
    get().occupyCastle(castle.id, 'player')
    return true
  }
  // 弹出抢夺/攻城选择
  set({
    castleBattlePrompt: { castleId: castle.id, heroId: curHero.id },
    currentBattleCastleId: castle.id,
    currentBattleEntityId: null
  })
  return true
}
```

4. **修改 `finishBattle` 攻城战胜利分支（L1779-1799）**：根据 `castleBattleMode` 区分：
```typescript
if (result === 'victory') {
  if (state.castleBattleMode === 'raid') {
    // 抢夺：获得城堡金库，不占领
    const raidedGold = castle.gold
    const updatedCastle = {
      ...castle,
      garrison: { slots: [] },
      wallHp: newWallHp
      // owner 不变
    }
    set({
      castles: state.castles.map(c => c.id === castleId ? updatedCastle : c),
      heroes: updatedHeroes,
      resources: { ...state.resources, gold: state.resources.gold + raidedGold },
      gamePhase: 'map',
      currentBattleCastleId: null,
      castleBattleMode: null,
      battleRewards: { ...rewards, gold: rewards.gold + raidedGold }
    })
    ui.toast.success(`抢夺成功！获得 ${raidedGold} 金币`)
    return
  }
  // 攻城胜利：占领城堡（原逻辑）
  // ... 原 updatedCastle 代码，补充 castleBattleMode: null
}
```

5. **`createInitialCastle` 等处补充默认值**：`castleBattleMode: null, castleBattlePrompt: null`。

**文件 2：`src/ui/map/CastleBattlePrompt.tsx`（新建）**

6. **新建弹窗组件**：
```tsx
import { useGameStore } from '../../stores/gameStore'

export function CastleBattlePrompt() {
  const { castleBattlePrompt, resolveCastleBattle, castles } = useGameStore()
  if (!castleBattlePrompt) return null
  const castle = castles.find(c => c.id === castleBattlePrompt.castleId)
  if (!castle) return null
  
  return (
    <div className="absolute inset-0 bg-black/70 flex items-center justify-center z-50">
      <div className="bg-gradient-to-b from-stone-800 to-medieval-dark medieval-border rounded-lg p-6 w-[480px]">
        <h2 className="text-lg font-medieval text-medieval-gold mb-2">进攻 {castle.name}</h2>
        <p className="text-sm text-medieval-parchment/80 mb-4">选择进攻方式：</p>
        <div className="grid grid-cols-2 gap-3">
          <button onClick={() => resolveCastleBattle('raid')} className="...">
            <div className="font-bold">💰 抢夺</div>
            <div className="text-xs mt-1">全灭驻军即可获得城堡金库（{castle.gold} 金币），不占领城堡</div>
          </button>
          <button onClick={() => resolveCastleBattle('siege')} className="...">
            <div className="font-bold">🏰 攻城</div>
            <div className="text-xs mt-1">破坏城门 + 全灭守军占领城堡，无金币奖励</div>
          </button>
        </div>
      </div>
    </div>
  )
}
```

**文件 3：`src/pages/GamePage.tsx` 或主地图渲染入口**

7. **渲染 `CastleBattlePrompt`**：在 `castleBattlePrompt` 非空时显示。

**文件 4：`src/pages/BattlePage.tsx`**

8. **`initBattle` 区分 raid/siege**：
```typescript
if (battleCastle) {
  const isRaid = useGameStore.getState().castleBattleMode === 'raid'
  if (isRaid) {
    // 抢夺：野战模式，无城墙
    initBattle({
      playerArmy,
      enemyArmy,
      playerHero: playerHeroData,
      enemyHero: null,
      battleType: 'field',
      region: deriveBattleRegion(hero.position)
    })
  } else {
    // 攻城：原逻辑
    initBattle({ ... siege, castle: battleCastle })
  }
}
```

---

### 步骤 12 (s12)：#2 回合报告通告
**目标**：每回合开始时如有建筑完成、士兵训练完成、武器投石机制作完成，都在回合报告中通告。

**文件 1：`src/stores/gameStore.ts`**

1. **扩展通知类型**：将 `turnNotifications` 类型从 `'resource' | 'ai_action' | 'diplomacy'` 扩展为 `'resource' | 'ai_action' | 'diplomacy' | 'construction'`。

2. **新增 `pendingActivityLog: string[]` 状态**：收集本回合活动日志。

3. **新增 action `addPendingActivity(msg: string)`**：append 到 `pendingActivityLog`。

4. **修改建造完成逻辑（L1281-1294）**：除 toast 外，同时 `addPendingActivity`：
```typescript
constructionMessages.push(`🏗️ ${buildingConfig.name} 升级到 Lv.${con.targetLevel}！`)
get().addPendingActivity(`🏗️ ${castle.name}：${buildingConfig.name} 升级到 Lv.${con.targetLevel}`)
```

5. **士兵训练/武器制造/投石机生产**：检查现有 action（`produceSiegeEquipment` 等）是否为即时操作。若即时，则在 action 内部调用 `addPendingActivity` 记录：
```typescript
// produceSiegeEquipment action 内
get().addPendingActivity(`⚙️ ${castle.name}：生产了 ${count} 台 ${equipmentName}`)
```
同理在士兵训练（`upgradeUnit`）和武器制造相关 action 中追加 `addPendingActivity`。

6. **`endTurn` 末尾（AI 回合开始前，L1334 之前）刷新到 turnNotifications**：
```typescript
// 将本回合累积的活动日志推送到回合通知
get().pendingActivityLog.forEach(msg => {
  get().addTurnNotification('construction', msg)
})
set({ pendingActivityLog: [] })  // 清空
```

**文件 2：`src/ui/feedback/TurnMessage.tsx`**

7. **扩展 `getIcon` 和 `getBgColor`（L49-65）**：
```typescript
case 'construction': return <Hammer className="w-4 h-4 text-amber-400" />
// getBgColor
case 'construction': return 'border-amber-500/50 bg-amber-900/20'
```

8. **导入 Hammer 图标**：`import { Coins, Swords, Handshake, Hammer } from 'lucide-react'`

---

### 步骤 13 (s13)：最终 TypeScript 验证

1. 运行 `npx tsc --noEmit`
2. 修复所有编译错误（重点关注）：
   - `BattleInitConfig.castle` 字段类型匹配
   - `Castle` 类型导入
   - 新增 actions 的接口签名一致性
   - `turnNotifications` 类型扩展后所有调用点兼容
   - `castleBattleMode/castleBattlePrompt` 在 GameState 接口中正确声明
3. 验证完成后向用户报告结果

---

## 假设与决策

1. **人口增长速率**：采用 5% 上限每回合（`floor(maxPopulation * 0.05)`），既不会太快也不会太慢。
2. **税收公式**：`floor(population * taxRate * taxOfficeLevel)`，需要建税收所才产出，税收所级别决定产出倍率。
3. **战力碾压阈值**：`playerPower >= monsterPower * 5`（沿用 `handleEntityAt` 中已有的 `*3` 招募阈值的延伸，更严格）。
4. **抢夺战斗模式**：使用野战规则（无城墙），更快速，符合"全灭驻军即可"的语义。
5. **追击触发条件**：敌方单位 `isLowHp && hasMoved`（已撤退标记）。这样不需要修改 `moveUnit` action 添加 `isRetreating` 标记，动态判断更简洁。
6. **商会加成顺序**：商会加成仅作用于市场基础产出，不递归作用于商会自身 `production`。
7. **税收收取时机**：英雄移动结束后自动触发 `collectCastleGold`，无需手动点击；CastlePanel 提供手动收取按钮作为补充。
8. **士兵训练/武器制造通告**：现有 action 若为即时，则在 action 内 `addPendingActivity`，下回合开始时报告；若存在多回合队列（需进一步确认），则参考建造完成逻辑。

## 验证步骤

每个步骤完成后：
1. 运行 `npx tsc --noEmit` 验证类型
2. 简要自检改动是否覆盖需求点

全部完成后：
1. 完整 `npx tsc --noEmit` 通过
2. 总结 11 项功能的实现要点返回给用户
