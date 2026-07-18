# 11 项功能增强实现计划

## Context

用户提出 11 项功能增强需求，覆盖战斗 AI、经济系统、建筑系统、地图生成和 UI 改进。当前代码库已有野战/攻城战双地图系统、建筑建造、回合通知等基础设施，本计划在此基础上扩展。

### 关键现状
- `Castle` 接口缺少 `gold/population/taxRate` 字段
- `SiegeStructure` 缺少 `defense` 字段，`createSiegeStructures` 硬编码 HP
- `generateMapEntities` 中立部落用全图随机位置（`randomPassablePos`）
- 行走格高亮 `bg-emerald-300/15` 对比度过低
- `endTurn` 建筑完成只走 toast，未进 `turnNotifications`
- `finishBattle` 金币奖励 = `monsterCount × random(5~15)`，与战力无关
- `rollRandomDrop`：30% 掉落概率，`powerRatio` 仅影响品质权重

---

## 实现顺序（按依赖关系）

| 阶段 | 需求 | 依赖 |
|------|------|------|
| 1 | #3 对比度、#4 中立部落、#11 城墙血量统一 | 无 |
| 2 | #9 人口、#8 税收、#10 城墙合并、#5 商会 | #11 |
| 3 | #1 追击、#6 金币改进、#7 抢夺/攻城 | #5/#8/#11 |
| 4 | #2 回合报告 | 触点多，最后整合 |

---

## 步骤 1：类型与配置基础

**文件**：`src/types/game.ts`、`src/game/config/buildings.ts`

### 1a. Castle 接口扩展（types/game.ts L129-142）
```typescript
export interface Castle {
  // ...原有字段...
  gold: number              // #8 城堡金库
  population: number        // #9 当前人口
  maxPopulation: number     // #9 人口上限
  taxRate: number           // #8 税率 0~0.5，默认 0.1
}
```

### 1b. SiegeStructure 接口扩展（types/game.ts L210-218）
```typescript
export interface SiegeStructure {
  // ...原有字段...
  defense: number   // #11 结构体防御值
}
```

### 1c. BattleUnit 扩展（types/game.ts L175-201）
```typescript
isRetreating?: boolean   // #1 标记残血撤退状态
```

### 1d. 新增建筑配置（buildings.ts）
```typescript
// #5 商会
chamber_of_commerce: {
  id: 'chamber_of_commerce', name: '商会',
  description: '按百分比提升市场金币收益，每级 +10% 市场 + 100 金币',
  maxLevel: 3,
  cost: (level) => ({ gold: 1500 * level, wood: 10 * level, ore: 5 * level, gems: 0, sulfur: 0, mercury: 0, food: 0 }),
  production: (level) => ({ gold: 100 * level }),
  buildTurns: (level) => level + 2, icon: '💼'
}
// #8 税收所
tax_office: {
  id: 'tax_office', name: '税收所',
  description: '每回合按人口×税率产出金币，累积在城堡金库',
  maxLevel: 3,
  cost: (level) => ({ gold: 1200 * level, wood: 8 * level, ore: 8 * level, gems: 0, sulfur: 0, mercury: 0, food: 0 }),
  buildTurns: (level) => level + 1, icon: '🏦'
}
```

### 1e. wall 建筑标记隐藏（#10）
`BuildingConfig` 接口新增 `hidden?: boolean`，`wall` 配置设 `hidden: true`。

---

## 步骤 2：需求 #3 — 行走格对比度

**文件**：`src/ui/map/GameMap.tsx` L535

```typescript
// 原：bg-emerald-300/15 border border-emerald-300/40
// 改：提高透明度与边框
<div className="absolute inset-0 bg-emerald-400/35 border-2 border-emerald-300/70 pointer-events-none" />
```

---

## 步骤 3：需求 #4 — 中立部落主城附近

**文件**：`src/stores/gameStore.ts` `generateMapEntities` L567-595

前 2 个中立部落用玩家附近位置（复用 `generateNearbyWeakMonsters` L440-453 的极坐标采样逻辑），剩余 6 个用 `randomPassablePos()`。`playerPos` 已通过参数传入。

```typescript
// L570 循环内，i=0,1 用附近位置
const pos = i < 2 && playerPos
  ? findNearbyPassable(terrain, playerPos, 8, 16, occupied)
  : randomPassablePos()
```

---

## 步骤 4：需求 #11 — 城墙/城门血量统一

**文件**：`src/stores/battleStore.ts`、`src/pages/BattlePage.tsx`

### 4a. 修改 createSiegeStructures（L334-364）接受 Castle 参数
```typescript
function createSiegeStructures(castle: Castle): SiegeStructure[] {
  const wallX = 6
  const castleDefense = Math.max(1, Math.floor(castle.maxWallHp / 50))
  // 城门：HP = 城墙耐久，防御 = 城堡防御
  const gateHp = castle.wallHp
  const gateMaxHp = castle.maxWallHp
  const gateDefense = castleDefense
  // 城墙格：HP = 耐久/10（下限 20），防御 = 城堡防御/2
  const wallCellHp = Math.max(20, Math.floor(castle.wallHp / 10))
  const wallCellMaxHp = Math.max(20, Math.floor(castle.maxWallHp / 10))
  const wallCellDefense = Math.max(0, Math.floor(castleDefense / 2))
  // ... 生成 gate(4,5) 和 wall(0-3,6-8) 结构体，带 defense 字段
}
```

### 4b. BattleInitConfig 新增 castle 字段
```typescript
interface BattleInitConfig {
  // ...原有字段...
  castle?: Castle   // siege 时必填
}
```

### 4c. initBattle 中调用（L574）
```typescript
const siegeStructures = battleType === 'siege' && config.castle
  ? createSiegeStructures(config.castle) : []
```

### 4d. attackSiegeStructure 伤害公式加入防御减伤（L764-769）
```typescript
let damage = Math.max(1, attacker.attack * attacker.count - structure.defense)
if (!attacker.isHero && getAttackRangeClass(attacker.unitType) === 'siege') {
  damage = Math.floor(damage * 2)
}
```

### 4e. BattlePage.tsx 攻城分支传 castle（L82-94）
```typescript
initBattle({ ..., battleType: 'siege', defenderSide: 'enemy', castle: battleCastle })
```

---

## 步骤 5：需求 #9 — 人口系统

**文件**：`src/stores/gameStore.ts`

### 5a. 初始化默认值
- `createInitialCastle`（L277-297）：`gold: 0, population: 100, maxPopulation: 200, taxRate: 0.1`
- `createEnemyCastle`（L300-319）：`gold: 500, population: 50, maxPopulation: 300, taxRate: 0.2`

### 5b. endTurn 中人口增长（L1261-1281 updatedCastles map 内）
```typescript
const maxPop = Math.floor(castle.maxWallHp / 50) * 100
const farmLevel = castle.buildings.find(b => b.type === 'farm')?.level || 0
const taxPenalty = castle.taxRate > 0.3 ? 0.5 : 1.0
const growth = Math.floor((5 + farmLevel * 3) * taxPenalty)
const newPopulation = Math.min(maxPop, castle.population + growth)
return { ...castle, population: newPopulation, maxPopulation: maxPop }
```

### 5c. saveStore 迁移（saveStore.ts loadFromSlot）
旧存档 castle 补默认值：`gold ?? 0, population ?? 100, maxPopulation ?? floor(maxWallHp/50)*100, taxRate ?? 0.1`

---

## 步骤 6：需求 #8 — 税收所

**文件**：`src/stores/gameStore.ts`、`src/ui/castle/CastlePanel.tsx`

### 6a. endTurn 税收累积（L1261 updatedCastles map 内）
```typescript
const taxOffice = castle.buildings.find(b => b.type === 'tax_office')
let newGold = castle.gold
if (taxOffice) {
  const efficiency = taxOffice.level === 1 ? 1.0 : taxOffice.level === 2 ? 1.2 : 1.5
  const taxGold = Math.floor(newPopulation * castle.taxRate * efficiency)
  newGold += taxGold
}
return { ...castle, population: newPopulation, maxPopulation: maxPop, gold: newGold }
```

### 6b. 新增 collectCastleGold action
英雄在城堡附近时收取累积金币。校验 `isHeroNearCastle`（曼哈顿距离 ≤ 2）。

### 6c. CastlePanel 新增"税收"tab
- 显示金库 `castle.gold`、人口 `population/maxPopulation`、税率 `taxRate`
- 税率调整按钮：0%/10%/20%/30%/40%/50%
- "收取金币"按钮（调用 `collectCastleGold`）
- 无 tax_office 时显示"需建造税收所"

---

## 步骤 7：需求 #10 — 城墙升级合并

**文件**：`src/ui/castle/CastlePanel.tsx`、`src/game/config/buildings.ts`

### 7a. 建筑列表过滤（L344）
```typescript
{Object.values(BUILDING_CONFIGS).filter(config => !config.hidden).map(...)}
```

### 7b. 城墙升级按钮提示更新（L156）
```typescript
// 升级 +50 最大 HP（回满）·防御 +1 ·人口上限 +100
```
> `wallDefense = floor(maxWallHp/50)` 与 `maxPopulation = floor(maxWallHp/50)*100` 均为派生，maxWallHp+50 自动同步。

### 7c. 城墙维护区显示人口
在城墙耐久/防御信息旁追加 `人口 {population}/{maxPopulation}`。

---

## 步骤 8：需求 #5 — 商会建筑

**文件**：`src/stores/gameStore.ts` endTurn L1135-1149

生产计算循环后追加商会加成：
```typescript
state.castles.forEach(castle => {
  if (castle.owner !== 'player') return
  const marketLevel = castle.buildings.find(b => b.type === 'market')?.level || 0
  const chamberLevel = castle.buildings.find(b => b.type === 'chamber_of_commerce')?.level || 0
  if (marketLevel > 0 && chamberLevel > 0) {
    const baseMarketGold = 200 * marketLevel
    production.gold += Math.floor(baseMarketGold * chamberLevel * 0.1)
  }
})
```
> 商会固定金币（100×level）由 `config.production` 自动计入。

---

## 步骤 9：需求 #1 — 敌人残血逃跑全队追击

**文件**：`src/stores/battleStore.ts` `runAutoAction` L1647-2061

### 9a. 撤退标记
`findRetreatPosition` 调用处（L1732-1757）moveUnit 后设 `isRetreating: true`。

### 9b. 追击模式判定
```typescript
const fleeingEnemies = enemies.filter(e => e.isRetreating && e.currentHp > 0)
const anyEnemyFleeing = fleeingEnemies.length > 0
const inPursuitMode = anyEnemyFleeing && !isLowHp(unit)
```

### 9c. 追击覆盖前线限制
`inPursuitMode` 时跳过"英雄不超过最前近战"规则（L1760-1765），评分偏向最近的 `isRetreating` 敌人（距离权重 ×2）。

---

## 步骤 10：需求 #6 — 打怪/宝箱金币改进

**文件**：`src/stores/gameStore.ts` finishBattle L1906-1908、宝箱拾取 L988-1030

### 10a. 怪物金币与战力挂钩 + 碾压判定
```typescript
const isCrushed = playerPower >= monsterPowerVal * 5
let goldGain = isCrushed ? 0 : Math.floor(monsterPowerVal / 10) + Math.floor(monsterCount * 2)
let expGain = entity ? Math.max(100, monsterCount * 10) : 100
if (isCrushed) expGain = Math.floor(expGain / 2)
```

### 10b. 碾压时掉落减半
```typescript
// rollRandomDrop 前：碾压时 50% 概率跳过掉落
if (isCrushed && Math.random() > 0.15) {
  // 不掉落（原 30% 概率 → 碾压 15%）
} else {
  const droppedItem = rollRandomDrop(isBossKill, isCrushed ? powerRatio * 0.5 : powerRatio)
}
```

### 10c. 宝箱金币与商会挂钩（L993-995）
```typescript
const chamberLevel = playerCastle?.buildings.find(b => b.type === 'chamber_of_commerce')?.level || 0
const multiplier = 1 + chamberLevel * 0.5
const finalAmount = Math.floor(loot.amount * multiplier)
```

---

## 步骤 11：需求 #7 — 抢夺/攻城选择

**文件**：`src/stores/gameStore.ts`、`src/pages/BattlePage.tsx`、新增 `src/ui/feedback/CastleBattlePrompt.tsx`

### 11a. 新增状态
```typescript
castleBattlePrompt: { castleId: string } | null
setCastleBattlePrompt: (prompt) => void
```

### 11b. handleEntityAt 改为弹窗（L938-952）
踩到敌方城堡 → `set({ castleBattlePrompt: { castleId: castle.id } })` 而非直接进战斗。

### 11c. 新增 CastleBattlePrompt 组件
- 显示城堡名、驻军战力、金库金币
- "抢夺"按钮：`battleType: 'field'`，全灭驻军→获金币
- "攻城"按钮：`battleType: 'siege'`，破城门→占领

### 11d. BattlePage 区分 raid/siege（L78-94）
通过 `useBattleStore.getState().battleType` 判断：field=抢夺（野战 vs 驻军），siege=攻城（传 castle）。

### 11e. finishBattle 区分结算（L1719-1885）
- siege：原攻城结算（占领，无金币）
- field（抢夺）胜利：获 `castle.gold`，驻军清空，不改 owner/wallHp
- field（抢夺）失败：原 defeat 流程

---

## 步骤 12：需求 #2 — 回合报告通告

**文件**：`src/stores/gameStore.ts`、`src/ui/feedback/TurnMessage.tsx`

### 12a. 新增状态
```typescript
pendingActivityLog: string[]
pushActivityLog: (msg: string) => void
```
turnNotifications type 扩展：新增 `'construction' | 'activity'`。

### 12b. 建筑完成入报告（endTurn L1303 后）
```typescript
constructionMessages.forEach(msg => get().addTurnNotification('construction', msg))
```

### 12c. 活动缓冲刷入报告（endTurn L1345 后）
训练/招募/生产/制造时调 `pushActivityLog`，endTurn 时刷入：
```typescript
get().pendingActivityLog.forEach(msg => get().addTurnNotification('activity', msg))
set({ pendingActivityLog: [] })
```

### 12d. TurnMessage 新增图标配色
- construction：🔨 琥珀色
- activity：👥 翠绿色

---

## 关键注意事项

1. **saveStore 迁移**：所有新增 Castle 字段必须在 `loadFromSlot` 补默认值
2. **createSiegeStructures 签名变更**：battleStore L574 调用点同步更新
3. **finishBattle 分支**：通过 `useBattleStore.getState().battleType` 区分 raid/siege
4. **pendingActivityLog 时序**：必须在 `clearTurnNotifications` 之后刷入
5. **isRetreating 复位**：单位死亡时自动失效（`currentHp > 0` 过滤保证）

---

## 验证步骤

1. `npx tsc --noEmit` 编译通过
2. **#3**：选中英雄，行走格高亮清晰可辨
3. **#4**：新开档，主城 8-16 格内有 1-2 个中立部落
4. **#11**：攻城战城门 HP = 城堡 wallHp，城墙格 HP = wallHp/10，防御减伤生效
5. **#9**：每回合人口增长，城墙升级后人口上限提升
6. **#8**：建税收所，每回合金库累积，英雄靠近收取
7. **#10**：建筑列表无城墙条目，升级按钮同时提升 HP/防御/人口上限
8. **#5**：建商会，市场金币产出增加
9. **#1**：敌人残血逃跑时，非残血单位追击（英雄可越过前线）
10. **#6**：打强怪金币多，碾压弱怪金币=0/经验减半；宝箱金币随商会等级提升
11. **#7**：踩敌方城堡弹窗选择抢夺/攻城
12. **#2**：回合报告显示建筑完成与训练/生产活动
