# AI 系统改造设计

> **文档状态**：2026-07-19 完成 P0–P3 实施、剩余问题闭环与长期校准。
> **关键结论**：战斗 AI 已具备真正参与站位评分的军团黑板、伤害/站位预约、角色协同、精确威胁和技能收益评估；世界 AI 的局部英雄与远征军均受侦察信息约束，并能真实清剿怪物、采集势力资源和显示玩家可见行军轨迹；固定六类阵容与真实 50 回合世界模拟均已通过阈值。

---

## 0. 代码现状核对

### 0.1 架构已落地（与本文档设计一致）

```
src/game/ai/
├── AIManager.ts              # 稳定入口：executeAITurn / executeAIDiplomacy
├── battle/                   # 战斗层（战术决策）
│   ├── rules.ts              # 网格、距离、移动力、合法格计算
│   ├── targeting.ts          # 目标选择、追击预约、阵型角色
│   ├── threat.ts             # 障碍/射线/行动顺序威胁、安全位置、伤害估算
│   ├── tacticalContext.ts    # 军团黑板、角色、集火与伤害/站位预约
│   ├── skillEvaluation.ts    # 技能/普攻统一收益评估
│   └── lowHpStrategy.ts      # 残血收益评估（攻击/撤退/待命）
├── simulation/               # P3 固定阵容、种子随机、战斗批次
└── world/                    # 世界层（战略决策）
    ├── types.ts              # AIDecision / AITarget 等内部类型
    ├── turn.ts               # 势力回合编排
    ├── economy.ts            # 建筑升级、招募、朝贡
    ├── strategy.ts           # 非远征英雄决策、怪物清剿、资源目标
    ├── defense.ts            # 城堡威胁评估、防守分配
    ├── logistics.ts          # 驻军转移、英雄整补
    ├── intelligence.ts       # 战争迷雾、侦察报告与战力区间
    ├── operations.ts         # 持久作战阶段与行军轨迹
    ├── factionState.ts       # 势力成员同步（派生缓存）
    ├── diplomacy.ts          # 宣战 / 停战 / 同盟
    └── navigation.ts         # BFS 行军与合法落点
```

战斗状态仍由 `src/stores/battleStore.ts` 统一编排，纯战术计算已拆分到 `battle/`，长期校准逻辑位于 `simulation/`。

### 0.2 问题 → 代码定位对照表

下表把你的分析逐项映射到**当前代码**的真实位置与状态（你原引用的行号多来自重构前的单体文件，已失效）。

**战斗 AI**

| 问题 | 原引用（旧） | 当前位置 | 状态 |
| --- | --- | --- | --- |
| 非法移动候选（障碍/不可达） | battleStore:747/2822 | `battleStore.ts:740` `moveUnit` 校验 `movableTiles` | ✅ 已修复 |
| 全军被残兵诱骗（脱离阵型） | battleStore:2450 | `battle/targeting.ts:99` `selectAssignedPursuitTarget`，每目标最多 1 追击者 | ✅ 已修复 |
| 驻军转移复制兵力 | AIManager:130 | `world/logistics.ts:12` `planGarrisonTransfer` 原子计算 | ✅ 已修复 |
| 防守逻辑是死代码 | AIManager:300/693 | `world/strategy.ts:97` 返回 `defend` + `world/defense.ts:41` | ✅ 已修复 |
| 低血量英雄不恢复 | AIManager:— | `world/logistics.ts:37` `recoverHeroAtFriendlyCastle` | ✅ 已修复 |
| 新英雄/占领城堡不同步 | gameStore:1921 | `world/factionState.ts:9` + `world/turn.ts:23` 每回合重派生 | ✅ 已修复 |
| **过度追杀英雄（硬锁）** | battleStore:1866/861 | `battle/targeting.ts` 按威胁、击杀概率、预约伤害综合选择 | ✅ P2 已修复 |
| **无军团级共享信息**（集火/伤害预约/角色分配） | battleStore:1864 | `battle/tacticalContext.ts` + `BattleState.tacticalContexts` | ✅ P2 已修复 |
| **威胁精度**（无障碍/行动顺序） | battleStore:1921 | `battle/threat.ts` 使用 BFS、障碍、射线与剩余行动序列 | ✅ P2 已修复 |
| **法师 35% 随机施法** | battleStore:2758 | `skillEvaluation.ts` 比较 AoE 与普攻收益 | ✅ P2 已修复 |
| **技能决策随机**（英雄 0.8 + 固定顺序） | battleStore:2611 | 统一计算击杀、治疗、溢出、法力和冷却成本 | ✅ P2 已修复 |
| 英雄阵亡即判负 | battleStore:861 | 玩家英雄阵亡触发军心崩溃和撤退结算，幸存部队保留 | ✅ P2 已修复 |

**大地图势力 AI**

| 问题 | 原引用（旧） | 当前位置 | 状态 |
| --- | --- | --- | --- |
| 假经济（免费升级/招兵/朝贡刷兵） | 旧实现 | `world/economy.ts` 真实收入、维护、建造与招募扣费 | ✅ P1 已修复 |
| 不会建造缺失建筑 | 旧实现 | `world/economy.ts` 的建设计划支持从 Lv.1 新建 | ✅ P1 已修复 |
| 远征定时空降 | 旧实现 | `world/operations.ts` 从现有英雄与驻军真实集结 | ✅ P1 已修复 |
| 无 FactionAIState 真实资源 | 旧实现 | `Faction.ai` + `world/factionAIState.ts`，兼容旧存档补齐 | ✅ P1 已修复 |
| 无持续作战计划 | 旧实现 | `WarOperation` 持久化 assemble/march/attack/resupply/retreat/complete | ✅ P1 已修复 |
| 无法击败仍强攻 | 旧实现 | 达到任务所需战力和守军下限后才允许出征 | ✅ P1 已修复 |
| 全图透视 | AIManager:334/396 | `world/intelligence.ts` 持久已知格；英雄仅在半径内暴露，城堡未侦察时使用宽战力区间 | ✅ P2 已修复 |
| 怪物清剿/资源采集为空壳 | world/strategy | 已知格内加入怪物与资源目标；怪物按真实编队战力结算，资源进入所属 AI 资源池 | ✅ 剩余问题已修复 |
| 关系自动回 0（无外交后果） | 旧实现 | 已移除自动漂移；城堡和附属地易手会扣关系 | ✅ P1 已修复 |
| AI 行动被全屏遮罩隐藏 | AITurnOverlay:9 | 遮罩实时展示行动摘要、远征阶段、轨迹长度与侦察区间 | ✅ P2 已修复 |

---

## 1. 目标

AI 分为战斗层与世界层，两层共享"可验证状态、明确任务、受资源约束"的原则：

- 战斗 AI 只从合法行动集合中决策，不绕过移动、射程、障碍和技能规则。
- 世界 AI 拥有真实成员、资源、城堡和军队，不通过凭空升级、刷兵或空降完成行动。
- 决策结果必须可解释，能够形成玩家可见的行动报告、侦察信息和行军轨迹。
- 所有长期数值通过固定随机种子、固定阵容和 50 回合模拟校准。

---

## 2. 分层结构与当前职责

### 2.1 战斗 AI

| 模块 | 当前职责 | 禁止事项 |
| --- | --- | --- |
| `battle/rules` | 网格、距离、移动力、`computeMovableBFS` 合法格 | 不读取 store 业务状态 |
| `battle/targeting` | 目标价值、`selectAssignedPursuitTarget` 追击预约、阵型角色判断 | 不执行动作 |
| `battle/threat` | 即时/下回合威胁、`evaluatePositionSafety`、`findRetreatPosition`、伤害估算 | 不产生非法候选格 |
| `battle/lowHpStrategy` | 残血攻击/撤退/待命收益比较 | 只能使用调用方传入的合法移动格 |
| `battleStore` | 状态变化、动作校验（`moveUnit`/`attackUnit` 合法性）、行动编排 | 不重复实现战术公式 |

### 2.2 世界 AI

| 模块 | 当前职责 |
| --- | --- |
| `world/turn` | 势力回合顺序、经济/招募/远征/英雄决策编排、成员同步 |
| `world/economy` | 真实收入、维护、建设、招募和资源扣费 |
| `world/strategy` | 非远征英雄的探索、防守与局部目标决策 |
| `world/operations` | 持久远征的集结、行军、攻击、撤退和补给 |
| `world/intelligence` | 已知格、侦察目标与近似战力区间 |
| `world/defense` | 城堡威胁评估、单英雄防守分配 |
| `world/logistics` | 驻军转移（原子）、英雄整补恢复 |
| `world/factionState` | 以实体归属为事实源的成员缓存重建/校验 |
| `world/diplomacy` | 宣战、停战、同盟请求响应 |
| `world/navigation` | BFS 行军与合法落点 |

---

## 3. 战斗 AI 设计

### 3.1 已落地（P0 规则正确性）

1. **非法移动候选** — 所有移动经 `moveUnit` 校验 `movableTiles`（`battleStore.ts:740`）。
2. **全军追残兵** — `selectAssignedPursuitTarget` 每残血目标最多预约 1 名追击者，其余单位保持本职（`battle/targeting.ts:99`）。
3. **驻军转移复制** — `planGarrisonTransfer` 一次性生成并应用，总量守恒（`world/logistics.ts:12`）。
4. **防守死代码** — `decideHeroAction` 在存在威胁时返回 `defend`，由 `getDefenseAssignment` 分配（`world/strategy.ts:97`、`world/defense.ts:41`）。
5. **英雄不回血** — 抵达己方城堡相邻格每回合恢复 HP/法力（`world/logistics.ts:37`）。
6. **成员不同步** — 每回合末 `synchronizeFactionMembers` 以实体归属重建（`world/factionState.ts:9`、`world/turn.ts:23`）。

### 3.2 P2 问题闭环

1. **英雄硬锁** — 已改为威胁、击杀概率、距离与预约伤害综合排序。
2. **无军团共享信息** — 已由 `TacticalContext` 在同阵营单位间共享焦点、保护对象、角色、伤害和位置预约。
3. **威胁精度不足** — 已增加障碍、BFS 可达、剩余行动序列与远程视线判断。
4. **技能决策随机** — 已移除固定概率门槛，英雄和法师均按技能/普攻统一收益选择。
5. **英雄阵亡即负** — 玩家英雄阵亡改为军心崩溃并触发撤退，幸存部队按撤退流程结算；不再直接进入失败分支。

### 3.3 推荐改造：军团黑板 + 单步收益评估

战场规模不大，**不引入深度搜索**，采用"战术上下文（黑板）+ 单步收益评估"即可。

**TacticalContext（每回合战斗开始时构建一次）**

- 敌方威胁排名（结合 `threat.ts` 但补充障碍/行动顺序）
- 本回合集火目标（高价值且最可击杀）
- 每个目标已分配的预计伤害（伤害预约，避免过量集火）
- 角色分组：前排 / 远程 / 法师 / 治疗 / Boss
- 合法移动格威胁图（基于真实 `movableTiles`）
- 保护区、危险区、控制区
- 已被友军预留的位置（防止拥堵）

**每个单位只从真实合法行动中选择**

- 原地攻击 / 移动后攻击 / 施放技能 / 等待 / 防御 / 撤退

**评分公式**

```
行动收益 =
    + 击杀价值
    + 有效伤害
    + 消除敌方输出价值
    + 范围技能命中价值（按命中数与击杀数，非固定概率）
    + 保护远程/英雄价值
    + 占领关键位置价值
    - 预计承受伤害
    - 过量伤害（对已预约击杀目标的重复投入）
    - 阵型破坏
    - 路径与拥堵成本
```

**优先修复顺序**

1. AI 只能从 `movableTiles` 选位置（已完成，保持）。
2. 取消"一名残兵触发全军追击"（已完成，保持）。
3. 英雄优先级改为"击杀概率 + 威胁值"，不再硬锁（已完成）。
4. 增加目标伤害预约，避免多人过量集火（已完成）。
5. 法师按"范围总伤害 + 击杀数"决定是否施法，移除固定概率（已完成）。
6. 玩家英雄阵亡结算改为军心崩溃并撤退（已完成）。

---

## 4. 大地图势力 AI 设计

### 4.1 已落地

- 防守可达（`decideHeroAction` 返回 `defend`）。
- 英雄整补恢复（`recoverHeroAtFriendlyCastle`）。
- 驻军转移守恒（`planGarrisonTransfer`）。
- 成员同步（`synchronizeFactionMembers`）。
- 外交已有真实函数 `executeAIDiplomacy`（宣战/停战/同盟），且 AI 之间可互相宣战。

### 4.2 P1 实施结果

1. **真实经济** — `Faction.ai.resources` 保存独立资源；建筑和附属地产生收入，英雄与全部兵力产生维护费，余额不足进入节约模式。
2. **真实建设和招募** — 缺失建筑会进入 `buildQueue`，开工时按 `BUILDING_CONFIGS` 扣费；士兵按 `UNIT_CONFIGS` 扣费；英雄需要酒馆、2500 金币、100 食物和 8 回合冷却。
3. **付费恢复与城防** — 英雄恢复和受威胁城堡修墙消耗势力金币，资源始终限制为非负。
4. **持续战争任务** — `world/operations.ts` 保存固定目标、源城堡、指派英雄、所需战力、阶段和失败次数；目标不会因单回合军力变化被重新选择。
5. **真实集结** — 远征军从现有驻军转入现有英雄，保持总量守恒；城堡低于动态防守下限时禁止出征或召回军队。
6. **战略连通性** — 开局关键城堡间生成保留的可通行走廊，长距离 BFS 搜索上限覆盖当前整张地图，避免任务创建后原地停滞。
7. **外交后果** — 关系不再每回合自动回到 0；城堡和附属地易手会降低相关势力关系。

P2 后续复核发现并完成三个遗漏：非远征英雄移除 `viewRange=80` 全图扫描；怪物清剿与 AI 独立资源采集形成完整决策/结算链；军团角色、保护对象和集结点真正进入移动评分，行军轨迹点仅在玩家当前视野内显示。

### 4.3 推荐架构：FactionAIState + 回合流程

**FactionAIState（新增，替代当前空壳 factionState）**

```ts
interface FactionAIState {
  resources: { gold: number; food: number; wood: number; ore: number }
  incomeForecast: number[]          // 未来 5~10 回合收入与维护费
  strategy: 'aggressive' | 'defensive' | 'balanced' | 'economic'
  knownTiles: string[]              // 已探索/侦察格，持久化使用 x-y 键数组
  defenseReserve: Record<castleId, number>  // 每城最低驻军
  buildQueue: BuildOrder[]          // 含缺失建筑的建造队列
  recruitQueue: RecruitOrder[]
  operations: WarOperation[]        // 持久化作战任务
}
```

**每回合流程（替换 `world/turn.ts` 的扁平调用）**

1. **情报评估** — 玩家位置、可见军力、城堡威胁、资源点。
2. **经济规划** — 计算未来 5~10 回合收入与维护费，按预算分配。
3. **防守规划** — 为每座城堡计算最低驻军与增援需求（复用 `defense.ts`）。
4. **军事规划** — 创建持久化作战任务（见下）。
5. **外交规划** — 按利益、边境、历史战争、战力决定关系（改造 `diplomacy.ts`，移除自动回 0）。
6. **执行动作** — 建造、招募、编队、移动、攻击。
7. **生成玩家可见的回合报告**（替换遮罩）。

**持久化战争任务（assemble → march → attack/resiege → resupply/retreat → complete）**

- 远征军必须从城堡驻军和真实资源中产生，不凭空生成。
- 英雄通过酒馆/金币/冷却回合招募，不从 `addHero` 空降。
- 任务持久保存在 `FactionAIState.operations`，不因单回合目标变化而重置。

**经济预算建议（按 `strategy` 调整权重）**

| 用途 | 占比 |
| --- | --- |
| 经济建设 | 30%~40% |
| 征兵 | 25%~35% |
| 城堡防守 | 15%~25% |
| 战略储备 | 10%~15% |

**势力个性（用权重体现，而非免费作弊）**

- 暗影王国：进攻 + 法师优先。
- 亡灵军团：低成本兵力、持续消耗战。
- 防御势力：城墙、远程、反击优先。

**可见信息（替换 `AITurnOverlay`）**

- AI 回合摘要：本回合建造/招募/集结/行军。
- 已侦察军力区间（基于真实 `knownTiles`，不再全图透视）。
- 行军路径与任务阶段标注。

---

## 5. 优先级与实施范围

### P0：规则正确性 —— 已实现

由 `scripts/validate-ai-p0.mjs` 覆盖六项定向验收：非法移动、追击预约、驻军守恒、城堡防守、城堡治疗、成员同步。状态见 §0.2 对照表（均 ✅）。

### P1：真实经济与持续战争 —— 已实现

- [x] `Faction` 增加独立资源池、每回合收入与维护费。
- [x] 建筑、招募、治疗和修墙消耗势力资源；余额不足进入节约策略。
- [x] 远征军从现有英雄与驻军集结；英雄经酒馆、资源和冷却招募。
- [x] 战略任务持久化为 `assemble → march → attack → resupply/retreat → complete`。
- [x] 城堡威胁每回合更新，并控制守军下限、增援目标和出征许可。
- [x] 移除关系自动回 0，城堡与附属地易手会产生关系惩罚。
- [x] `developEconomy` 支持缺失建筑及 `buildQueue`。

### P2：协同战斗与可见信息 —— 已实现

- [x] `battle/tacticalContext.ts` 建立每阵营、每回合军团黑板：角色、前线集结点、集火/保护目标、威胁排名、预约伤害和预约位置。
- [x] `battle/targeting.ts` 取消英雄硬锁，以击杀概率、威胁和过量伤害共同选目标；已预约致死目标会让后续单位转火。
- [x] `battle/skillEvaluation.ts` 统一比较有效伤害、击杀、范围命中、治疗救援、治疗溢出、法力和冷却成本；英雄 80% 与法师 35% 概率门槛已移除。
- [x] `battle/threat.ts` 使用真实网格 BFS、阻挡格、行动顺序和远程视线评估即时/下回合威胁。
- [x] `world/intelligence.ts` 保存已知格和近似战力区间；敌方英雄只有被侦察后才生成报告。
- [x] 非远征英雄只使用有效侦察报告和 `knownTiles` 选目标，不再以固定 80 格视野扫描全图。
- [x] 已侦察怪物和资源进入局部英雄目标集；清剿按真实混编战力结算，采集收益进入对应势力而非玩家资源池。
- [x] 黑板角色、保护目标和集结点通过 `evaluateRolePosition` 参与移动评分。
- [x] `WarOperation.path` 保存实际经过的地图格；`AITurnOverlay` 展示摘要和阶段，`GameMap` 只绘制玩家当前视野内的轨迹点。
- [x] `scripts/validate-ai-p2.mjs` 定向验证转火、站位预约、障碍射线、行动顺序、AoE/治疗收益、情报区间和行军轨迹。

### P3：长期校准 —— 已实现

- [x] `simulation/fixedScenarios.ts` 固定近战、远程、法师、英雄、Boss、攻城六类镜像阵容。
- [x] `simulation/seededRandom.ts` 提供可注入的 Mulberry32 随机源；战斗批次不会依赖系统随机状态。
- [x] `simulation/battleSimulator.ts` 统计胜负、平均回合和双方损失率。
- [x] `scripts/ai-p3-simulation.mjs` 每类运行 1000 场，并调用真实 `executeFactionTurn` 运行 50 回合世界模拟。
- [x] 输出 `reports/ai-p3-calibration.json`（完整资源/军力/任务曲线）和 `reports/ai-p3-calibration.md`（可读摘要）。
- [x] 当前固定种子 `20260719` 结果：六类同战力胜率 48.6%–52.3%；资源负数连续回合 0；任务最大停滞 0；战争持续 50 回合；城堡易手 1 次，全部阈值通过。

---

## 6. 数据约束

- 位置键统一为 `x-y`；所有移动目的地必须先经过路径系统验证。
- 兵力变化满足非负整数与总量守恒（已由 `planGarrisonTransfer` 保证）。
- HP、法力、城墙值限制在 `[0, max]`。
- 势力成员以 `Hero.factionId`、`Castle.factionId` 为准（已由 `synchronizeFactionMembers` 保证）。
- AI 报告记录事实结果，不记录未成功执行的意图。
- `FactionAIState` 写入后需与全局 `factions` 同步，避免成为第二事实源。

---

## 7. 验证策略

- **P0 定向脚本**：`scripts/validate-ai-p0.mjs` 已存在，覆盖障碍移动、追击预约、驻军守恒、城堡防守、城堡治疗、成员同步六项。
- **生产构建**：TypeScript 与 Vite 全量构建。
- **世界校验**：`scripts/validate-world.mjs` 覆盖地图重叠、不可通行实体、远征生成与障碍拒绝。
- **P1 定向脚本**：`scripts/validate-ai-p1.mjs` 覆盖资源非负、维护费、建设/招募扣费、酒馆英雄、付费治疗、威胁储备、驻军守恒、任务持久化、16 回合行军攻城和关系不漂移。
- **P2 定向脚本**：`scripts/validate-ai-p2.mjs` 覆盖集火转火、伤害/站位预约、障碍射线、行动顺序、技能收益、侦察区间和轨迹。
- **剩余问题脚本**：`scripts/validate-ai-remaining.mjs` 覆盖非远征英雄战争迷雾、AI 独立资源收益、怪物清剿和角色保护站位。
- **P3 校准脚本**：`scripts/ai-p3-simulation.mjs` 使用固定种子运行 6000 场战斗和 50 回合真实世界 AI，输出 JSON 与 Markdown 报告并执行阈值验收。
