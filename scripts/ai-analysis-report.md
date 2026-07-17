# 战斗界面与大地图 AI 改善分析报告

> 项目：hero-webgame（Vite + React + TS 战棋/策略游戏）
> 对标：英雄无敌 3（HoMM3）AI 设计
> 日期：2026-07-17
> 分析对象：`battleStore.ts`（战斗 AI）、`AIManager.ts`（大地图 AI）、`BattleGrid.tsx`（战斗 UI）、`terrainUtils.ts`（BFS 寻路）

## 核心结论（先看这 3 条）

1. **大地图 AI 用「贪心逐步移动」(`smartMove`)，玩家用「全局 BFS 寻路」(`findPath`)** —— 同一张地图两套寻路标准。AI 在复杂地形下会卡死（"全被挡则不动"直接 `return false`），且永远不会绕远路，行动力利用率远低于玩家（`AIManager.ts:695-777` vs `terrainUtils.ts:112-191`）。
2. **AI 发起的所有攻击都「秒结算」(`autoResolveBattle`)，完全绕过战斗界面与战斗 AI** —— 战力比一刀切（`ratio≥0.9` 胜），损失比例只是 `if-else` 常数，既无战术深度，也和玩家用的真实战斗模型（`runAutoAction`）完全不一致（`AIManager.ts:368-465`）。
3. **AI 不做战略层决策** —— `makeDecision` 是 `if-else` 阈值树，目标排序是 `priority = 基础值 − 距离`，没有"价值评估 / 威胁地图 / 多步规划"。HoMM3 的 AI 是"对象价值评估 + 威胁规避 + 英雄分工"的体系。

## 1. 当前 AI 现状速览

| 维度 | 战斗 AI (`runAutoAction`) | 大地图 AI (`AIManager`) |
|---|---|---|
| 评分/权重 | ✅ 有。`score = 命中(+100) − 距目标 + 兵种战术分` | ⚠️ 弱。目标用 `priority=基础值−距离` 排序；决策是 if-else 阈值树 |
| 是否分层 | 单层战术 | ✅ 两层：战略 + 战术 |
| 寻路 | 曼哈顿菱形（空场无障碍，等价 BFS） | ❌ 贪心方向 + 局部绕障 |
| 进战斗界面？ | 是 | ❌ 否（秒结算） |
| 攻击怪物？ | — | ❌ 否 |
| 难度/性格 | 无 | 无 |
| 英雄协同 | — | 无 |
| 威胁规避 | 仅"被 2+ 敌相邻则脱离" | 仅残血撤退 |

## 2. 战斗 AI 剖析（`battleStore.runAutoAction`）

已是「评分/权重寻优」型，对每个候选落点算 `score` 取最大，区分兵种角色。核心（`:1033-1079`）：

```ts
let score = canHitFromHere /*命中+100*/ - distToTarget
if (ranged && frontlineAllies > 0) { if (canHitFromHere>0) score+=50; if (distToTarget<attackRange-1) score-=20 }
if (melee) { if (canHitFromHere>0) score+=30 }
if (inDanger) score -= adjacentEnemiesAtPos * 30
```

**做得好**：角色感知齐全（远程风筝/近战冲锋/被围脱离/英雄受肉盾保护）；目标优先级合理（优先英雄/最低血）；法师选命中最多敌人的 AoE 目标；英雄技能有触发条件。

**不足（vs HoMM3）**：
- 无"击杀可行性"判断（不评估这下能否干掉对面这堆）。
- 无"等待(Wait)"战术（慢速单位不后手补刀）。
- 无"得失比/报复"计算（不评估被打报复代价，常送死）。
- 无法术优先级体系（英雄技 50% 概率丢，不区分时机）。
- 无地形利用（棋盘空场，无障碍/掩体/墙/壕）。

## 3. 大地图 AI 剖析（`AIManager.ts`）

### 3.1 决策树（`makeDecision` 行 206-238）
```ts
if (hero.hp < hero.maxHp*0.3) return 'retreat'
if (enemyTargets.length>0 && army>0) return 'attack'
if (tribeTargets.length>0 && army>0) return 'attack'
if (targets.length>0) return 'explore'
return 'explore'
```
单层反应式规则，视野固定 `viewRange=12`，且**怪物不进入 AI 目标**（玩家主要成长源，AI 不去打 → 发育曲线不对称）。

### 3.2 致命缺陷：`smartMove` 贪心移动（行 695-777）
AI 不用已有的 BFS `findPath`，而是朝目标方向走一步 + 局部绕障；所有方向被挡就 `return false`（原地空过一整回合）。玩家在地图上用的是 `findPath`（BFS，避障，终点兜底）。同图不同路 → AI 卡墙角、不绕路、一回合只挪 1 格。

### 3.3 战斗秒结算（`autoResolveBattle` 行 368-465）
```ts
const ratio = attackerPower / defenderPower
const lossRatio = ratio>=2?0.1 : ratio>=1.5?0.2 : ratio>=1.2?0.35 : 0.5
// 失败分支：固定损失 70% 兵力、英雄血减半
```
战力估算 `attack*10 + defense*5 + count*5` 极粗糙，忽略克制/数量边际/技能/先手；且 AI 战斗与玩家真实战斗是两套模型，体验割裂、战损失真。

### 3.4 其他结构性问题
- 经济/招兵靠随机数（30%/50% 概率），不可控、难调平衡。
- 兵种选择只看兵营等级，不按缺口/威胁。
- 无英雄分工；无难度/性格；外交是单向硬编码阈值。

## 4. 战斗界面剖析（`BattleGrid.tsx`）
工程质量不错：11×9 棋盘、拖动平移、细粒度 selector、绿/红双高亮、`actionMode` 切换、血条+数量角标、镜头居中。不足：
- 无伤害预估（点击前看不到能否击杀）。
- 无单位属性面板（只显示图标+数量+血条）。
- 无 AI 意图提示（只有"敌方思考中…"脉冲）。
- 战斗场景无地形（纯空场，战术维度单一）。
- 无战斗日志面板；无速度/跳过控制。

## 5. HoMM3 AI 行业标杆

**战斗层**：目标选择算"可击杀性"优先消灭高威胁堆、用 Wait 后手补刀；估算"我打你+你报复我"净收益避免送死；近战绕侧翼减反击；射手保持最大射程；法术按优先级（伤害打密集/ buff 给核心/ curse 给敌方核心）；战局无望按概率撤退。

**地图层**：对象价值评估（金/经验/神器/兵营/矿打分）；与玩家完全相同的代价寻路；优先揭未探索+高价值；早期抢经济点滚动优势；基于敌方英雄位置+估算战力构建"危险地图"主动绕行；英雄分工（主将/副将/侦察）；招兵按价值与缺口；难度调节资源/视野/AI 智商，性格影响取舍。

## 6. 差距分析（优先级）

**P0 致命**
1. 大地图 AI 贪心寻路 → 改用 `findPath` BFS + 行动力走满 + 途中拾取。
2. `autoResolveBattle` 秒结算与真实战斗脱节 → 复用真实战斗模型做轻量模拟。
3. AI 不攻击怪物 → 加入怪物目标（打得过才打）。

**P1 严重**
4. 无战略层（价值评估+威胁地图），`makeDecision` 仅 if-else 阈值树。
5. 战斗 AI 无击杀可行性与得失比计算。
6. 无英雄分工/协同。
7. 招兵/经济靠随机数。

**P2 进阶**
8. 无难度/性格分化。
9. 战斗 UI 缺伤害预估/属性面板/意图提示/日志/倍速。
10. 战斗场景无障碍地形。
11. 战斗 AI 无 Wait/Defend、无法术优先级。
12. 外交单向硬编码阈值。

## 7. 改善方案与架构

### 7.1 大地图寻路（最小改动、最高收益）
```ts
private static smartMove(hero, target) {
  const path = findPath(terrain, hero.position, target, hero.actionPoints)
  if (!path || path.length === 0) return false
  const steps = Math.min(path.length, hero.actionPoints)
  for (let i=0; i<steps; i++) state.moveHero(hero.id, path[i]) // 途中自动处理资源/战斗
  return true
}
```

### 7.2 战略层 `MapGoalPlanner`（价值评估 + 威胁地图）
```ts
score(goal, hero) =
    goal.value - distance(hero,goal)*TRAVEL_COST - threatAt(goal)*hero.cowardice
  + (goal.type==='monster' && canBeat(hero,goal) ? XP_BONUS : 0)
threatAt(pos) = Σ_enemyHero max(0, enemyPower-heroPower)/(1+dist²)
```

### 7.3 战斗秒结算 → 复用真实战斗模型
- 方案 A（推荐）：`autoResolveBattle` 跑 N 次轻量战斗模拟（复用 `runAutoAction` 的伤害/技能公式，无 UI、无延迟）取平均损失。
- 方案 B（体验最佳）：AI 间战斗也进战斗界面（默认 2× + 自动），玩家可观看/接管。

### 7.4 战斗 AI 升级：击杀可行性 + 得失比 + Wait
```ts
for (const e of enemiesInRange) {
  const canKill = estimateDamage(unit,e) >= e.currentHp
  const retaliation = e.canRetaliate ? estimateDamage(e,unit) : 0
  const score = (canKill?1000:0)+killDmg - retaliation*RETAL_WEIGHT - (e.isHero?-200:0)
  pickMax(score)
}
// 慢速单位：若攻击不能击杀且会被报复，选择 Wait 让高速友军先动
```

### 7.5 英雄分工与难度/性格
- 分工：主力(attack/explore) / 副将(defend 守城+运兵)。
- 性格：aggressive 降撤退阈值、economic 提资源权重、defensive 提守城权重。
- 难度：easy 降寻路智能/战力系数；hard 提评估精度/视野/招兵确定性（去随机）。

## 8. 战斗界面改造清单
- 信息增强：伤害预估（可击杀标记）、单位属性面板、AI 意图提示、战斗日志。
- 战术增强：地形障碍（墙/壕/掩体）、Wait/Defend 显式化、速度&跳过、阵型预览。

## 9. 实施路线图
| 阶段 | 任务 | 优先级 | 工作量 |
|---|---|---|---|
| ① 立即 | `smartMove` 改用 `findPath` + 行动力走满 + 途中拾取 | P0 | 小 |
| ① 立即 | AI 目标加入怪物（打得过才打） | P0 | 小 |
| ② 近期 | `autoResolveBattle` 复用真实战斗模型轻量模拟 | P0 | 中 |
| ② 近期 | 新增 `MapGoalPlanner` 价值评估+威胁地图 | P1 | 中 |
| ② 近期 | 战斗 AI 加击杀可行性/得失比/Wait | P1 | 中 |
| ③ 中期 | 招兵/经济去随机化 + 英雄分工 | P1 | 中 |
| ③ 中期 | 战斗 UI：伤害预估/属性/意图/日志 | P2 | 中 |
| ④ 远期 | 难度/性格 + 战斗地形障碍 + 法术优先级 | P2 | 大 |

> 建议先做阶段①两项 P0（均复用现有 `findPath` / 战力公式，改动小、收益大），再推进战略层重构。
