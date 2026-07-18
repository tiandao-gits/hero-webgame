# 11 项功能收尾实施计划

## 背景与当前状态

用户提出 11 项功能增强需求（详见历史会话），上一轮会话已完成 s4-s11 的核心代码改动并通过查看验证。本计划聚焦剩余收尾工作：s11 渲染、s12 回合报告通告、s13 TypeScript 验证。

### 已验证完成的步骤

| 步骤 | 功能 | 关键文件/位置 | 状态 |
|------|------|--------------|------|
| s4 | 城墙耐久 HP = 大门血量；城墙格 HP=1/10、防御=1/2 | `battleStore.ts` createSiegeStructures(L337-375)、attackSiegeStructure(L778) | ✅ |
| s5 | 城堡每回合人口增长 + 税收累积 | `gameStore.ts` endTurn 城堡循环(L1331-1372)、createInitialCastle/createEnemyCastle(L310-339) | ✅ |
| s6 | 税收所 + 城堡金库 + 税收 tab | `gameStore.ts` collectCastleGold(L2352-2377)、setTaxRate(L2380-2388)、moveHero 自动收取(L1147)；`CastlePanel.tsx` 税收 tab(L800-900) | ✅ |
| s7 | 城墙升级整合（去建筑列表 + 加血同时升防御/人口上限） | `CastlePanel.tsx` handleUpgradeWall(L187-208)、建筑列表 filter !c.hidden(L345)；`buildings.ts` wall.hidden=true(L168) | ✅ |
| s8 | 商会建筑（市场金币 +10%×等级 + 100×等级） | `buildings.ts` chamber_of_commerce(L204-221)；`gameStore.ts` endTurn 市场单独处理 + 商会加成(L1192-1206) | ✅ |
| s9 | 残血追击：所有非残血单位一起追击，无视英雄前线规则 | `battleStore.ts` runAutoAction 追击模式(L1740-1809) | ✅ |
| s10 | 打怪/宝箱金币（碾压时金币=0、奖励减半；宝箱按商会等级加成） | `gameStore.ts` finishBattle 怪物胜利分支 crush 检测(L2025-2040)、宝箱开启(L1037-1048) | ✅ |
| s11 | 抢夺 vs 攻城选择 | `gameStore.ts` handleEntityAt 弹出 prompt(L979-996)、finishBattle raid/siege 分支(L1854-1876)；`BattlePage.tsx` 按 castleBattleMode 区分(L88-110)；`CastleBattlePrompt.tsx` 组件已创建 | ✅（缺 GamePage 渲染）|

### 剩余工作

- **s11 收尾**：`CastleBattlePrompt` 组件已创建但未在 `GamePage.tsx` 渲染
- **s12 回合报告通告**：`TurnMessage.tsx` 仍只支持 3 种类型；`endTurn` 中建造完成消息走 `ui.toast` 而非回合报告；`upgradeUnit`/`produceSiegeEquipment`/武器制造未调用 `addPendingActivity`
- **s13 TypeScript 验证**

---

## 实施步骤

### 步骤 1：s11 收尾 — 在 GamePage 渲染 CastleBattlePrompt

**文件**：`e:\workspaces\games\hero-webgame\src\pages\GamePage.tsx`

**改动**：
1. 在 import 区（L15 附近）添加：
   ```typescript
   import { CastleBattlePrompt } from '../ui/map/CastleBattlePrompt'
   ```
2. 在 `<RecruitPrompt />`（L120）下方添加：
   ```tsx
   {/* 城堡战斗抢夺/攻城选择提示 */}
   <CastleBattlePrompt />
   ```

**理由**：玩家英雄踩到敌方城堡时 `handleEntityAt` 已设置 `castleBattlePrompt` 状态，需要该组件渲染才能显示弹窗。

---

### 步骤 2：s12 — TurnMessage 添加 construction 类型

**文件**：`e:\workspaces\games\hero-webgame\src\ui\feedback\TurnMessage.tsx`

**改动**：
1. L3 import 添加 `Hammer`：
   ```typescript
   import { Coins, Swords, Handshake, Hammer } from 'lucide-react'
   ```
2. `getIcon` 函数（L49-56）添加 case：
   ```typescript
   case 'construction': return <Hammer className="w-4 h-4 text-amber-400" />
   ```
3. `getBgColor` 函数（L58-65）添加 case：
   ```typescript
   case 'construction': return 'border-amber-500/50 bg-amber-900/20'
   ```

**理由**：用户要求建筑完成/士兵训练/武器投石机完成在回合报告通告，需要新增 `construction` 通知类型展示样式。

---

### 步骤 3：s12 — endTurn 中将 constructionMessages 改为 pendingActivityLog

**文件**：`e:\workspaces\games\hero-webgame\src\stores\gameStore.ts`

**改动 1**：替换 L1394 的 `constructionMessages.forEach(msg => ui.toast.success(msg))` 为：
```typescript
constructionMessages.forEach(msg => get().addPendingActivity(msg))
```

**改动 2**：在 endTurn 的 AI 回合后段，资源通知添加后（约 L1436 之后、`get().checkTasks()` 之前），添加 pendingActivityLog 刷新逻辑：
```typescript
// 刷新待报告活动日志到回合报告（建筑/训练/生产完成等）
get().pendingActivityLog.forEach(msg => {
  get().addTurnNotification('construction', msg)
})
set({ pendingActivityLog: [] })
```

**理由**：
- 建造完成发生在 AI 回合前，但 `clearTurnNotifications()` 会清空当前通知；必须先写入 `pendingActivityLog`，待 AI 回合后再刷入 `turnNotifications`。
- `pendingActivityLog` 也接收玩家本回合操作（训练士兵、生产装备）的延迟通知，统一在下一回合开始时展示。

---

### 步骤 4：s12 — upgradeUnit 添加 addPendingActivity 调用

**文件**：`e:\workspaces\games\hero-webgame\src\stores\gameStore.ts`

**位置**：`upgradeUnit` 函数（L2464 起），在成功完成升级后（资源扣除、驻军更新 set 调用之后）添加：
```typescript
const fromName = UNIT_CONFIGS[fromUnitType]?.name || fromUnitType
const toName = UNIT_CONFIGS[toUnitType]?.name || toUnitType
get().addPendingActivity(`🏫 训练完成：${count} 个 ${fromName} 升级为 ${toName}`)
```

**理由**：士兵训练是玩家本回合的即时操作，但用户要求在下一回合报告中通告，故写入 `pendingActivityLog` 延迟到下回合显示。

---

### 步骤 5：s12 — produceSiegeEquipment 添加 addPendingActivity 调用

**文件**：`e:\workspaces\games\hero-webgame\src\stores\gameStore.ts`

**位置**：`produceSiegeEquipment` 函数（L3065 起），在 set 调用之后添加：
```typescript
const equipNameMap: Record<string, string> = {
  catapult: '投石机',
  ballista: '弩炮',
  siegeTower: '攻城塔'
}
const equipName = equipNameMap[equipmentType] || equipmentType
get().addPendingActivity(`⚙️ 生产完成：1 台 ${equipName} 已加入驻军`)
```

**理由**：同步骤 4，攻城装备生产是即时操作，但需在下一回合报告中通告。

---

### 步骤 6：s12 — 武器/装备制造添加 addPendingActivity 调用

**文件**：`e:\workspaces\games\hero-webgame\src\ui\castle\CastlePanel.tsx`

**位置**：CastlePanel 的 craft tab 中武器/防具/饰品制造逻辑（需在实施时定位具体行号），在成功制造后调用：
```typescript
import { useGameStore } from '../../stores/gameStore'
// 在制造成功后：
useGameStore.getState().addPendingActivity(`🔨 制造完成：${newItem.name}`)
```

**理由**：用户要求"制作武器完成"也在回合报告中通告。注意 CastlePanel 内已通过 `useGameStore()` hook 解构，可以直接调用 `addPendingActivity`（需在组件顶部解构添加该 action）。

**实施提示**：实施时需先读取 CastlePanel.tsx 的 craft tab 部分，定位武器制造 handler（涉及 `getCraftableWeapons/getCraftableArmors/getCraftableAccessories` 和 `createItemFromTemplate`），在 `addItemToInventory` 调用后添加 `addPendingActivity`。

---

### 步骤 7：s13 — TypeScript 验证

**命令**：
```powershell
npx tsc --noEmit
```

**预期**：检查上述改动引入的类型错误并修复。重点关注：
- `TurnMessage.tsx` 的 `type` 参数类型已支持 `'construction'`（`gameStore.ts` 接口 L171 已含此类型）
- `CastlePanel.tsx` 解构 `addPendingActivity` 后类型正确
- `CastleBattlePrompt` 导入路径与默认/命名导出匹配（组件为命名导出 `export function CastleBattlePrompt`）

---

## 关键假设与决策

1. **pendingActivityLog 时机**：建造完成消息在 `clearTurnNotifications()` 之前产生，必须走 `pendingActivityLog` 延迟刷新；玩家回合内的训练/生产/制造也走同一通道。
2. **不修改 upgradeUnit/produceSiegeEquipment 为回合制**：保持即时操作，仅将通知延迟到下回合报告（用户语义"完成"按"操作发生"理解）。
3. **通知样式**：construction 类型用琥珀色（amber）+ Hammer 图标，与资源（黄）/AI 行动（红）/外交（蓝）区分。
4. **不重复 s4-s11 已完成改动**：本计划严格限定为收尾工作，不重新实现已完成的功能。
5. **CastlePanel craft tab 实施时定位**：本计划不预先指定 craft tab 行号，实施时读取文件后定位。

---

## 验证清单

- [ ] GamePage.tsx 导入并渲染 CastleBattlePrompt
- [ ] 玩家英雄踩到敌方城堡时弹出抢夺/攻城选择弹窗
- [ ] 选择抢夺 → 野战模式，胜利后获得金库金币、不占领
- [ ] 选择攻城 → 攻城模式，胜利后占领城堡
- [ ] TurnMessage 显示 construction 类型通知（琥珀色 + Hammer 图标）
- [ ] 建筑建造完成 → 下一回合报告显示"🏗️ XX 升级到 Lv.X"
- [ ] 训练场升级士兵 → 下一回合报告显示"🏫 训练完成..."
- [ ] 工坊生产攻城装备 → 下一回合报告显示"⚙️ 生产完成..."
- [ ] 铁匠铺制造武器 → 下一回合报告显示"🔨 制造完成..."
- [ ] `npx tsc --noEmit` 无错误
