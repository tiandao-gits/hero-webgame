# Pages / Stores 模块化设计

## 1. 当前问题

| 文件 | 当前规模 | 混合职责 |
| --- | ---: | --- |
| `stores/gameStore.ts` | 约 4,000 行 | 初始化、地图生成、回合、战斗结算、英雄、城堡、外交、任务、剧情、地下城 |
| `stores/battleStore.ts` | 约 2,200 行 | 单位生成、战场规则、攻击、技能、药水、回合、AI 编排 |
| `pages/BattlePage.tsx` | 323 行 | 战斗参数组装、初始化、结算退出、页面布局、结果弹窗 |
| `pages/GamePage.tsx` | 169 行 | 页面布局与多个面板的开关状态 |

大文件的主要风险不是行数本身，而是领域边界不清：修改一个功能时必须理解整份文件，并容易形成循环依赖、旧状态覆盖和难以独立测试的问题。

## 2. 目标结构

```text
src/
  pages/
    battle/
      useBattleSession.ts       # 战斗初始化与退出流程
      BattleResultPanel.tsx     # 结算展示
    game/
      useGamePageController.ts  # 主页面面板状态与定位动作
  stores/
    game/
      battleResultActions.ts    # 战斗结果写回大地图
      heroActions.ts            # 英雄、技能、装备、药水
      castleActions.ts          # 城堡、训练、调兵、生产
      diplomacyActions.ts       # 宣战、停战、同盟
      taskActions.ts            # 任务、剧情和奖励
      worldActions.ts           # 移动、回合、地图与地下城
      initialState.ts           # 初始实体和地图生成
    battle/
      unitFactory.ts            # 战斗单位与英雄加成
      battlefieldRules.ts       # 障碍、BFS、攻城结构
      bossRules.ts              # Boss 狂暴与召唤
      turnRules.ts              # 回合与僵局
      combatActions.ts          # 普攻和伤害
      skillActions.ts           # 主动技能与法师技能
      inventoryActions.ts       # 战斗药水
```

## 3. 依赖规则

1. `pages/` 只能组装 props、调用 hook 和渲染，不实现战斗数值与地图生成。
2. `stores/gameStore.ts`、`stores/battleStore.ts` 是兼容入口，保持现有 `useGameStore/useBattleStore` API。
3. 领域模块不能反向导入页面。
4. 纯规则模块不得直接读取 Zustand；需要的数据必须通过参数传入。
5. 会修改状态的 action 模块统一接收 `get/set`，不创建第二份 store。
6. 单文件建议不超过 500 行；超过时必须继续按子领域拆分。

## 4. 本轮实施顺序

- 第一阶段：拆分 `BattlePage` 的会话初始化与结果展示。
- 第二阶段：迁移 `gameStore.finishBattle`，隔离最大的战斗写回流程。
- 第三阶段：迁移 `battleStore` 中 Boss、单位工厂、战场与僵局纯规则。
- 后续阶段：继续迁移英雄、城堡、外交、任务和世界回合 action，直到两个 store 入口主要剩下状态定义和 action 聚合。

## 5. 验收标准

- 页面路由、Zustand 导出名和 action 签名不变。
- `BattlePage` 不直接拼装怪物/Boss/攻城初始化数据。
- 迁出的纯规则可被脚本直接导入测试。
- 生产构建、P0 AI 验证和世界地图验证全部通过。
- 新模块无新的运行时循环依赖。

## 6. 本轮落地结果

本轮采用“兼容入口 + 领域切片”的渐进拆分方式：页面和 UI 仍然只导入原有
`useGameStore` / `useBattleStore`，因此不需要一次性修改所有调用方。

| 入口或模块 | 拆分后规模 | 当前职责 |
| --- | ---: | --- |
| `pages/BattlePage.tsx` | 53 行 | 仅保留页面布局与组件编排 |
| `pages/battle/useBattleSession.ts` | 128 行 | 战斗初始化、结算写回、返回地图 |
| `pages/battle/BattleResultPanel.tsx` | 71 行 | 战斗结果及奖励展示 |
| `stores/gameStore.ts` | 1,897 行 | 兼容入口、世界移动/回合及尚未迁移的动作 |
| `stores/game/heroActions.ts` | 366 行 | 英雄、技能、装备、药水 |
| `stores/game/castleActions.ts` | 287 行 | 城堡税收、攻城入口、驻军调度、兵种升级 |
| `stores/game/diplomacyActions.ts` | 288 行 | 协战、宣战、停战、结盟及外交剧情选择 |
| `stores/game/battleResultActions.ts` | 569 行 | 战斗结果写回世界状态 |
| `stores/battleStore.ts` | 1,519 行 | 兼容入口、基础战斗动作、回合及 AI 调度 |
| `stores/battle/skillActions.ts` | 357 行 | 主动技能、目标选择和战斗药水 |
| `stores/battle/*Rules.ts` | 35～117 行 | Boss、战场、回合等纯规则 |

相较拆分前，`BattlePage` 从 323 行降到 53 行，`gameStore` 从约 4,000 行降到
1,897 行，`battleStore` 从约 2,200 行降到 1,519 行。两个 Store 入口暂时仍超过
500 行，是因为要保持现有公开 API 并控制单次重构风险；下一阶段优先迁移
`worldActions / taskActions` 与 `combatActions / autoBattleActions`，入口最终只保留
状态定义、初始值和切片聚合。
