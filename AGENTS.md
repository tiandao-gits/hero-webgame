# Hero Webgame 开发协作规范

本文件适用于整个仓库。修改子目录中的代码时，除非存在更具体的
`AGENTS.md`，否则都应遵循本规范。

## 1. 项目概览

- 技术栈：React 18、TypeScript、Vite、Zustand、Tailwind CSS。
- 游戏类型：回合制英雄、城堡经营、大地图势力 AI 与网格战斗。
- 主要入口：
  - `src/pages/`：路由页面与页面级编排。
  - `src/ui/`：可复用界面及领域面板，按 `audio`、`battle`、`castle`、
    `diplomacy`、`feedback`、`hero`、`map`、`story`、`task` 等领域分子化组织。
  - `src/stores/`：Zustand 状态入口与领域 action。
  - `src/game/`：配置、规则、地图、音频、AI 算法和剧情规则。
  - `src/game/story/`：剧情节点图、任务规则、剧情效果引擎与资源查询。
  - `src/assets/`：静态资源；`src/assets/data/` 是剧情、任务、语音索引等
    JSON 数据的事实来源，由 `scripts/generate-story-data.mjs` 生成。
  - `src/types/game.ts`：跨领域核心类型。
  - `scripts/`：数值模拟、回归验证与剧情/语音资源生成脚本。
  - `docs/`：设计、架构和分析报告。

开始修改前，按任务范围阅读：

- 页面或 Store 重构：阅读 `stores/game/`、`stores/battle/` 切片与
  `gameStore.ts`、`battleStore.ts` 兼容入口；数据架构参考
  `docs/data-architecture.md`。
- 战斗 AI 或大地图势力 AI：阅读 `game/ai/battle/`、`game/ai/world/`
  与 `game/ai/AIManager.ts`。
- 数值调整：`docs/current-balance-report.md`。
- 任务剧情与节点图：`docs/quest-design-report.md`、
  `docs/story-script.md`、`docs/story-node-graph-design.md`；多轮对话
  问题排查见 `docs/multi-round-dialogue-diagnostic.md`。
- 资源审计：`docs/resource-audit-report.md`。

## 2. 架构边界

### Pages

- `pages/` 只负责路由参数、页面布局、页面级 hook 和组件编排。
- 页面中不得实现伤害公式、地图生成、AI 决策或复杂状态写回。
- 超过约 200 行的页面应优先拆成同名子目录中的 hook、面板或展示组件。

### UI

- `ui/` 组件通过 props 或 Store selector 获取所需数据。
- 不在展示组件中复制 Store 的领域规则；共用计算应放入 `game/utils`、
  `game/ai` 或对应 `stores/<domain>/` 纯规则模块。
- 保持大地图、城堡、英雄、战斗等面板的职责边界，不建立跨领域巨型组件。

### Stores

- `stores/gameStore.ts` 和 `stores/battleStore.ts` 是兼容入口。除非需求明确，
  不修改现有 `useGameStore`、`useBattleStore` 导出名和 action 签名。
- 新增或修改成片业务时，优先放入：
  - `stores/game/*Actions.ts`：世界、英雄、城堡、外交、任务和结算动作。
  - `stores/battle/*Actions.ts`：攻击、技能、物品、回合和自动战斗动作。
  - `stores/game/*Rules.ts`、`stores/battle/*Rules.ts`：无副作用的纯规则。
  - 切片目录还可放 `initialState.ts`、`power.ts`、`progression.ts`、
    `battleLog.ts`、`unitFactory.ts` 等与本切片强相关的辅助文件；不要把
    跨领域通用逻辑塞进这些文件。
- Action 切片统一接收 Zustand 的 `set/get`，不得创建第二份平行 Store。
- 纯规则模块不得直接读取 Zustand；依赖数据必须通过参数传入。
- 领域模块不得反向导入 `pages/` 或 UI 组件。
- 单文件建议控制在 500 行以内。若修改的文件已经超过 500 行，优先把本次
  涉及的完整职责迁出，而不是继续向大文件追加代码。

### Game 与 AI

- `game/config/` 是兵种、建筑、物品、技能等静态配置的事实来源。
- `game/ai/battle/` 只负责战术候选、评分和目标选择，不直接修改 Store。
- `game/ai/world/` 负责势力经济、外交、战略、防守、后勤和合法寻路。
- `game/ai/simulation/` 提供战斗模拟、固定场景与种子随机，供 AI 评估与
  离线脚本复用，不得引入 Store 依赖。
- `game/ai/AIManager.ts` 保持为稳定编排入口，不重新堆积具体算法。
- 跨领域类型优先加入 `types/game.ts`；仅模块内部使用的类型留在模块内。

### 剧情与数据资产

- `src/assets/data/` 下的 `narrative-scenes.json`、`tasks.json`、
  `dialog_voice.json`、`characters.json`、`random-events.json`、
  `story-effects.json`、`resource-manifest.json` 由
  `scripts/generate-story-data.mjs`（依赖 `scripts/lib/convert-to-node-graph.mjs`）
  生成，不要手工直接编辑这些 JSON，改剧本应回到 `docs/story-script.md` 与
  生成脚本。
- `src/game/story/` 中的 `nodeGraph.ts`、`storyData.ts`、`assetQueries.ts`、
  `taskRules.ts`、`storyEffectEngine.ts`、`storyEffects.ts`、
  `storyProgression.ts`、`storyWorldRules.ts` 负责运行时从数据重建剧情状态，
  属于纯规则层；副作用写回仍由 `stores/game/` 对应 action 承担。
- 剧情节点必须设置 `speaker`/`characterId`；`resp` 节点按语音段拆分为独立
  节点，避免不同说话人台词合并在同一对话框。
- 语音、图片、BGM、SFX 等资源路径以 `resource-manifest.json` 为准，不在
  源码中硬编码资源文件名。

## 3. 必须保持的游戏不变量

修改相关代码时必须显式检查以下约束：

1. 大地图上的英雄、城堡、怪物、资源和其他实体不能重叠生成或落位。
2. 地图与战场移动必须来自真实可达路径，不能穿过障碍、建筑或被占格。
3. 驻军与英雄之间转移兵力必须总量守恒，禁止共享可变数组导致复制兵力。
4. 英雄带兵数量不能超过领导术计算出的容量上限。
5. 战斗 AI 只能从合法移动格、合法目标和合法技能目标中选择行动。
6. 势力成员列表必须由英雄和城堡的真实归属同步，不能成为第二事实源。
7. AI 攻击其他势力前必须处于战争状态；涉及玩家的宣战应触发剧情交互。
8. 战斗结算只能写回一次；返回地图时不得重复发奖、重复删单位或卡住页面。
9. Boss、普通敌军和野怪的混编队伍必须完整进入战斗与结算流程。
10. 修改数值公式时同步检查战斗力、招募/回收成本、AI 评估和模拟脚本。

## 4. 修改原则

- 先定位事实来源和调用链，再修改；不要只修补 UI 表面症状。
- 保持现有存档字段、路由、公开 Store API 和组件调用方式，除非需求明确要求迁移。
- 使用不可变更新；不要原地修改英雄军队、城堡驻军、势力成员或地图实体数组。
- 新增规则时优先编写可独立调用的纯函数，再由 Store action 负责状态提交。
- 避免新的运行时循环依赖。跨 Store 依赖应尽量通过类型导入、参数或明确的
  编排层处理。
- 不编辑 `dist/`、`node_modules/` 等生成目录。
- 不删除现有报告、脚本或用户修改；仓库可能存在未提交工作，必须只改任务范围。
- 中文文档和源码使用 UTF-8。PowerShell 读取中文时显式使用 `-Encoding UTF8`。

## 5. 验证要求

根据修改范围执行最小充分验证。

### 所有 TypeScript、页面或 Store 修改

```powershell
npm.cmd run build
```

生产构建包含 TypeScript 检查。Vite 的单包超过 500 kB 警告目前是已知性能事项，
不等同于构建失败。

### 战斗 AI、世界 AI、兵力转移或势力同步

当前仓库暂无独立的 AI 回归脚本（`validate-ai-p0.mjs` 等尚未提供）。
此类修改以 `npm.cmd run build` 与下文 `validate-world.mjs` 为最低验收标准，
并人工检查合法移动格、合法目标、兵力守恒与结算单次写回等不变量。

### 地图生成、实体落位、寻路、障碍或远征军

```powershell
node scripts/validate-world.mjs
```

地图难度曲线还可辅以：

```powershell
node scripts/validate-map-difficulty.mjs
```

### 剧情、语音与数据资产

修改 `src/assets/data/`、`src/game/story/` 或剧情/语音生成脚本后：

```powershell
node scripts/audit-story-loading.mjs
```

该脚本审计节点图结构、孤儿 voice 引用与资源加载链路。语音播放顺序问题可辅以：

```powershell
node scripts/validate-playback-sequences.mjs
```

### 数值与长期可玩性

数值结论以 `docs/current-balance-report.md` 为准。当前仓库暂无
`current-balance-simulation.mjs`，调整数值时应在报告中记录输入参数、
随机次数、关键分位数和判断结论，不能只给出单次随机结果；重建模拟脚本后
以脚本输出为验收依据。

### 提交前格式检查

```powershell
git diff --check
```

`package.json` 虽保留 `npm.cmd run lint`，但使用前应先确认仓库中的 ESLint 配置
完整；不可用时以生产构建和上述领域验证为最低验收标准，并在交付说明中注明。
`package.json` 中 `validate:ai:p2`、`validate:ai:remaining`、`calibrate:ai:p3`
等脚本当前指向的文件尚不存在，调用前应先确认脚本已提供，否则以本节列出的
可用脚本为准。

## 6. 文档与交付

- 新系统或跨模块改造必须先更新或新增 `docs/` 下的设计文档。
- 文档中的行号容易失效，优先引用模块名和函数名；需要行号时必须基于当前代码。
- 交付说明应包含：修改结果、关键文件、兼容性说明、执行过的验证和仍存在的限制。
- 若只是完成渐进式拆分，应明确剩余的大文件及下一阶段边界，不能声称已经完全拆完。

## 7. 完成检查表

- [ ] 代码放在正确领域，没有向页面或 Store 入口继续堆积复杂逻辑。
- [ ] 现有公开 API、路由和存档兼容性未被意外破坏。
- [ ] 地图占位、路径、兵力守恒和战斗结算不变量仍成立。
- [ ] 已执行与修改范围相符的构建和验证脚本。
- [ ] `git diff --check` 无错误。
- [ ] 设计文档和交付说明与实际实现一致。
