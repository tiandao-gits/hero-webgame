# 主动/被动技能系统设计

## 概述 (Summary)

将英雄技能系统拆分为**主动技能**与**被动技能**两类：
- **被动技能**：保持现有 12 个技能（进攻术、防御术、战术等），学习后自动生效，无需操作。
- **主动技能**：新增 4 个可在战斗界面手动释放的技能（火球术、冰霜新星、治疗术、闪电链），消耗法力并有冷却回合 (CD)。

主动技能按钮位于战斗底部信息栏的**战斗日志**与**右侧操作按钮**之间，与两者同一行展示。释放时需手动点击战场上的目标格/单位。

---

## 当前状态分析 (Current State Analysis)

### 技能配置 `src/game/config/skills.ts`
- `SkillConfig` 接口只有 `{id, name, description, icon, maxLevel, effect}`，无 `type`、`manaCost`、`cd`、`targetType` 等主动技能字段。
- `SKILL_CONFIGS` 共 12 个技能，**全部为被动**。
- 无主动技能定义。

### 类型 `src/types/game.ts`
- `HeroSkill` (L25-28)：仅 `{id, level}`，无 CD 字段。
- `BattleUnit` (L185-213)：有 `mana?`、`maxMana?`、`hasMoved`、`hasAttacked`、`isHero?`、`heroId?`，但无技能冷却字段。

### 战斗逻辑 `src/stores/battleStore.ts`
- `castHeroSkill(heroUnitId, targetId)` (L910-993)：硬编码"神圣审判"，固定消耗 5 法力、范围 4、对目标+相邻敌人造成 AoE 伤害，**无 CD 跟踪**。
- AI 英雄施法逻辑 (L2019-2027)：`!unit.hasAttacked && minDist <= 4 && mana >= 5 && Math.random() < 0.5`，调用 `castHeroSkill`。
- `nextTurn` (L1125-1233)：索引回绕 (`wrapped`) 时 `currentTurn + 1`，并执行 Boss 召唤；可在 `wrapped` 分支中插入 CD 递减。
- `initBattle` (L504-560)：英雄 BattleUnit 构造时未初始化技能冷却字段。

### 战斗 UI
- `BattleControls.tsx` (L60-219)：3 段式布局 — 左 `w-64` 当前单位信息（含旧"技能"按钮 L119-129）、中 `flex-1` 战斗日志、右 `w-44` 操作按钮。
- `BattlePage.tsx` (L189-237)：垂直布局（顶部信息→中间战场→底部 `BattleControls` 高 160px）。
- `BattleGrid.tsx`：`handleCellClick` 通过 `attackableTargetIds` 与 `movableTiles` 区分攻击/移动点击。
- 已有 `attackableTargetIds` 高亮机制可参考。

---

## 提议变更 (Proposed Changes)

### 1. 扩展技能配置接口 — `src/game/config/skills.ts`

**修改 `SkillConfig` 接口**，新增可选字段（被动技能可不填）：

```typescript
export interface SkillConfig {
  id: string
  name: string
  description: string
  icon: string
  maxLevel: 3
  /** 技能类型：被动（默认）/ 主动 */
  type?: 'passive' | 'active'
  /** 主动技能：法力消耗（学习等级越高消耗不变） */
  manaCost?: number
  /** 主动技能：冷却回合数（按战斗回合数计） */
  cd?: number
  /** 主动技能：施法目标类型 */
  targetType?: 'enemy' | 'ally' | 'self'
  /** 主动技能：施法范围（曼哈顿距离） */
  castRange?: number
  /** 主动技能：效果类型（决定伤害/治疗/链式逻辑） */
  castType?: 'single' | 'aoe' | 'chain' | 'heal'
  effect: (level: number) => string
}
```

**为现有 12 个被动技能显式标注 `type: 'passive'`**（保持数据完整性）。

**新增 4 个主动技能**（追加到 `SKILL_CONFIGS`）：

| id | name | icon | manaCost | cd | targetType | castRange | castType | effect (level) |
|----|------|------|----------|----|-----------|-----------|----------|----------------|
| `fireball` | 火球术 | 🔥 | 4 | 2 | enemy | 5 | single | `对单体造成 ${floor(hero.atk × (1.5 + lv×0.3))} 伤害` |
| `frost_nova` | 冰霜新星 | ❄️ | 8 | 3 | enemy | 4 | aoe | `对目标及相邻敌人造成 ${floor(hero.atk × (1.2 + lv×0.2))} 伤害` |
| `heal` | 治疗术 | ✨ | 6 | 2 | ally | 3 | heal | `恢复 ${floor(hero.maxMana × (1 + lv×0.3))} HP` |
| `lightning` | 闪电链 | ⚡ | 10 | 3 | enemy | 5 | chain | `连锁 ${(2 + lv)} 个敌人，每个造成 ${floor(hero.atk × 1.3)} 伤害（递减 30%）` |

**移除硬编码的"神圣审判"**：将其从 `castHeroSkill` 中删除，由上述 4 个主动技能替代（玩家可在 HeroDetailPanel 学习这些技能）。

---

### 2. 类型扩展 — `src/types/game.ts`

**为 `BattleUnit` 增加可选 CD 字段**（仅英雄单位使用）：

```typescript
export interface BattleUnit {
  // ... 现有字段 ...
  /** 主动技能冷却：{ [skillId]: 剩余回合数 }（仅英雄单位，战斗中维护） */
  skillCooldowns?: Record<string, number>
}
```

`HeroSkill` 接口不变（CD 是战斗态，不属于英雄持久数据）。

---

### 3. 战斗状态扩展 — `src/stores/battleStore.ts`

#### 3.1 `BattleState` 接口新增字段

```typescript
interface BattleState {
  // ... 现有字段 ...

  /** 主动技能目标选择态：玩家点击主动技能后置位，选择目标后清除 */
  pendingActiveSkill: {
    skillId: string
    casterId: string
    validTargetIds: string[]
  } | null

  // ... Actions ...
  /** 替换 castHeroSkill：根据 skillId 查表施放主动技能 */
  castActiveSkill: (heroUnitId: string, skillId: string, targetId: string) => void
  /** 玩家开始目标选择：计算合法目标并置 pendingActiveSkill */
  beginActiveSkillTargeting: (heroUnitId: string, skillId: string) => void
  /** 取消目标选择 */
  cancelActiveSkillTargeting: () => void
}
```

删除 `castHeroSkill`（被 `castActiveSkill` 替代）。

#### 3.2 `initBattle` 英雄单位构造（L504-524、L541-560）

为英雄 BattleUnit 增加 `skillCooldowns: {}` 初始化。

#### 3.3 `nextTurn` 中递减 CD（L1187-1199 `wrapped` 分支内）

```typescript
if (wrapped) {
  // ... 现有僵局检测、Boss 召唤 ...
  // 递减所有英雄主动技能 CD（按回合计，每完成一轮 -1）
  newUnits = newUnits.map(u => {
    if (!u.isHero || !u.skillCooldowns) return u
    const newCds: Record<string, number> = {}
    let changed = false
    for (const [sid, cd] of Object.entries(u.skillCooldowns)) {
      const n = Math.max(0, cd - 1)
      if (n > 0) newCds[sid] = n
      if (n !== cd) changed = true
    }
    return changed ? { ...u, skillCooldowns: newCds } : u
  })
}
```

**CD 语义**：按**回合数**计（一个完整轮次 = 1 CD）。`cd: 2` 表示英雄施放后需等待 2 个完整轮次（所有单位各行动一次）才能再次施放该技能。

#### 3.4 新增 `castActiveSkill` 实现

替代 `castHeroSkill`，根据 `skillId` 分发到不同效果逻辑：

```typescript
castActiveSkill: (heroUnitId, skillId, targetId) => {
  const state = get()
  if (state.battlePhase !== 'combat') return
  const hero = state.units.find(u => u.id === heroUnitId)
  const target = state.units.find(u => u.id === targetId)
  if (!hero || !hero.isHero || hero.hasAttacked) return

  const config = SKILL_CONFIGS[skillId]
  if (!config || config.type !== 'active') return

  // 校验：英雄已学习该技能
  const heroSkill = /* 从 gameStore 中按 heroId 查 hero.skills */
  // 校验：法力、CD、范围、目标类型
  if ((hero.mana || 0) < (config.manaCost || 0)) return
  if (hero.skillCooldowns?.[skillId] && hero.skillCooldowns[skillId] > 0) return
  if (!target) return
  if (config.targetType === 'enemy' && target.side === hero.side) return
  if (config.targetType === 'ally' && target.side !== hero.side) return
  const dist = manhattan(hero.position, target.position)
  if (dist > (config.castRange || 1)) return

  // 按 castType 计算效果
  // ... single/aoe/chain/heal 四种分支 ...
  // 扣除法力、置 CD、设置 hasAttacked/hasMoved = true、记录日志
  // 检查胜负 → endBattle 或 endUnitTurn
}
```

**效果计算**：

- **`single` (火球术)**：仅对 `target` 造成伤害。`dmg = floor(hero.attack × (1.5 + level × 0.3))`，防御减免同现有公式 `1 - def/(def+20)`。
- **`aoe` (冰霜新星)**：对 `target` 及其曼哈顿距离 ≤1 的所有敌方单位造成伤害。`dmg = floor(hero.attack × (1.2 + level × 0.2))`。
- **`chain` (闪电链)**：从 `target` 起，依次跳到距离 ≤2 的下一个未命中敌方单位，最多 `2 + level` 跳。每跳伤害递减 30%。`dmg = floor(hero.attack × 1.3 × 0.7^跳数)`。
- **`heal` (治疗术)**：对 `target`（我方单位，可为英雄自己）治疗。`heal = floor(hero.maxMana × (1 + level × 0.3))`，不超过 `maxHp × count` 上限。

施放后：
- `hero.mana -= manaCost`
- `hero.skillCooldowns[skillId] = config.cd`
- `hero.hasAttacked = true; hero.hasMoved = true`
- 写入战斗日志（不同技能不同文案）
- `set({ units, logs, pendingActiveSkill: null })`
- 触发 `endUnitTurn` 延迟 400ms（与现有 castHeroSkill 一致）

**英雄等级查询**：英雄学习等级从 `useGameStore.getState().heroes` 中按 `hero.heroId` 查找 `hero.skills.find(s => s.id === skillId)?.level || 0`，未学习则拒绝。

#### 3.5 新增 `beginActiveSkillTargeting`

```typescript
beginActiveSkillTargeting: (heroUnitId, skillId) => {
  const state = get()
  const hero = state.units.find(u => u.id === heroUnitId)
  if (!hero || !hero.isHero || hero.hasAttacked) return
  const config = SKILL_CONFIGS[skillId]
  if (!config || config.type !== 'active') return
  if ((hero.mana || 0) < (config.manaCost || 0)) {
    ui.toast.error('法力不足')
    return
  }
  if (hero.skillCooldowns?.[skillId] && hero.skillCooldowns[skillId] > 0) {
    ui.toast.error(`技能冷却中（剩余 ${hero.skillCooldowns[skillId]} 回合）`)
    return
  }
  // 计算合法目标
  const validTargetIds = state.units
    .filter(u => {
      if (u.currentHp <= 0) return false
      if (config.targetType === 'enemy' && u.side === hero.side) return false
      if (config.targetType === 'ally' && u.side !== hero.side) return false
      // self 类型仅允许英雄自己（实际可复用 ally）
      return manhattan(u.position, hero.position) <= (config.castRange || 1)
    })
    .map(u => u.id)
  if (validTargetIds.length === 0) {
    ui.toast.error('没有合法目标')
    return
  }
  set({
    pendingActiveSkill: { skillId, casterId: heroUnitId, validTargetIds },
    // 清除移动/攻击高亮，避免冲突
    movableTiles: [],
    attackRangeTiles: [],
    attackableTargetIds: []
  })
}
```

#### 3.6 新增 `cancelActiveSkillTargeting`

```typescript
cancelActiveSkillTargeting: () => {
  set({ pendingActiveSkill: null })
  // 重新计算当前单位行动范围
  get().computeRangeForCurrent()
}
```

#### 3.7 AI 英雄主动技能施放逻辑（替换 L2019-2027）

```typescript
if (unit.isHero && !unit.hasAttacked) {
  // 优先级策略：低血量我方单位优先治疗 → 多敌人聚集优先 AoE/Chain → 单体敌人 Fireball
  const learnedActiveSkills = /* 查 gameStore 获取该英雄已学的主动技能 */
  for (const skill of learnedActiveSkills) {
    const config = SKILL_CONFIGS[skill.id]
    if (!config || config.type !== 'active') continue
    if ((unit.mana || 0) < (config.manaCost || 0)) continue
    if (unit.skillCooldowns?.[skill.id]) continue

    // 选目标
    let bestTarget: BattleUnit | null = null
    if (config.castType === 'heal') {
      // 找血量最低的友方单位（含英雄自己）
      bestTarget = allies
        .filter(a => a.currentHp < a.maxHp * 0.5 && manhattan(a.position, unit.position) <= (config.castRange || 1))
        .sort((a, b) => a.currentHp / a.maxHp - b.currentHp / b.maxHp)[0] || null
    } else {
      // 敌方目标：优先血量高/聚集
      const inRange = enemies.filter(e => manhattan(e.position, unit.position) <= (config.castRange || 1))
      if (config.castType === 'aoe') {
        // 找能让 AoE 命中最多敌人的目标
        bestTarget = inRange
          .map(e => ({ e, count: enemies.filter(x => manhattan(x.position, e.position) <= 1).length }))
          .sort((a, b) => b.count - a.count)[0]?.e || null
      } else {
        // single/chain：选血量最高的
        bestTarget = inRange.sort((a, b) => b.currentHp - a.currentHp)[0] || null
      }
    }
    if (bestTarget) {
      useBattleStore.getState().castActiveSkill(unit.id, skill.id, bestTarget.id)
      useBattleStore.setState({ aiThinking: false })
      return
    }
  }
  // ... 后续原有攻击/移动逻辑 ...
}
```

#### 3.8 删除 `castHeroSkill` 函数及其 action 类型声明

---

### 4. BattleGrid 目标选择 UI — `src/ui/battle/BattleGrid.tsx`

#### 4.1 增加订阅 `pendingActiveSkill` 与 `castActiveSkill`/`cancelActiveSkillTargeting`

#### 4.2 高亮合法目标

在现有 `attackableTargetIds` 红色高亮之外，新增 `pendingActiveSkill.validTargetIds` 紫色/青色高亮（区别于攻击红框）：

```typescript
{pendingActiveSkill?.validTargetIds.includes(unit.id) && (
  <div className="absolute inset-0 border-2 border-cyan-400 bg-cyan-500/20 pointer-events-none animate-pulse" />
)}
```

#### 4.3 修改 `handleCellClick`

```typescript
const handleCellClick = (x: number, y: number) => {
  const state = useBattleStore.getState()
  // 主动技能目标选择优先
  if (state.pendingActiveSkill) {
    const targetUnit = state.units.find(u => u.position.x === x && u.position.y === y)
    if (targetUnit && state.pendingActiveSkill.validTargetIds.includes(targetUnit.id)) {
      state.castActiveSkill(state.pendingActiveSkill.casterId, state.pendingActiveSkill.skillId, targetUnit.id)
    } else {
      // 点击空格或非法目标 → 取消
      state.cancelActiveSkillTargeting()
    }
    return
  }
  // ... 现有移动/攻击逻辑 ...
}
```

#### 4.4 ESC 键监听

在 `BattlePage.tsx` 或 `BattleGrid.tsx` 添加 `useEffect` 监听 `Escape` 键 → `cancelActiveSkillTargeting()`。

---

### 5. 主动技能按钮 UI — `src/ui/battle/BattleControls.tsx`

#### 5.1 调整 3 段式布局为 4 段式

```jsx
<div className="h-40 bg-gradient-to-b ... flex">
  {/* 左：当前单位信息（去掉旧"技能"按钮，缩窄到 w-56） */}
  <div className="w-56 flex-shrink-0 ...">...</div>

  {/* 中：战斗日志（flex-1） */}
  <div className="flex-1 min-w-0 ...">...</div>

  {/* ★ 新增：主动技能面板 w-52 */}
  <div className="w-52 flex-shrink-0 p-2 border-r border-medieval-gold/30 flex flex-col">
    <div className="text-medieval-gold font-medieval text-xs mb-1 flex-shrink-0 flex items-center justify-between">
      <span>主动技能</span>
      {pendingActiveSkill && (
        <button onClick={cancelActiveSkillTargeting} className="text-[10px] text-red-300 hover:text-red-200">取消</button>
      )}
    </div>
    <ActiveSkillButtons />
  </div>

  {/* 右：操作按钮（w-44，保持不变） */}
  <div className="w-44 flex-shrink-0 ...">...</div>
</div>
```

#### 5.2 移除旧"技能"按钮（L119-129）

由主动技能面板替代。

#### 5.3 `ActiveSkillButtons` 组件

从 `useGameStore` 读取当前英雄的 `skills` 列表，过滤出主动技能，渲染按钮：

```jsx
function ActiveSkillButtons() {
  const currentUnit = useBattleStore(s => s.units.find(u => u.id === s.selectedUnit))
  const pendingActiveSkill = useBattleStore(s => s.pendingActiveSkill)
  const beginActiveSkillTargeting = useBattleStore(s => s.beginActiveSkillTargeting)
  const heroes = useGameStore(s => s.heroes)
  const isPlayerHero = currentUnit?.isHero && currentUnit?.side === 'player' && /* isPlayerTurn */

  if (!isPlayerHero || !currentUnit?.heroId) {
    return <div className="flex-1 flex items-center justify-center text-[10px] text-medieval-parchment/40">非英雄单位</div>
  }
  const heroData = heroes.find(h => h.id === currentUnit.heroId)
  const activeSkills = (heroData?.skills || []).filter(s => SKILL_CONFIGS[s.id]?.type === 'active')

  if (activeSkills.length === 0) {
    return <div className="flex-1 flex items-center justify-center text-[10px] text-medieval-parchment/40 text-center px-2">尚未学习主动技能</div>
  }

  return (
    <div className="flex-1 grid grid-cols-2 gap-1 overflow-y-auto">
      {activeSkills.map(skill => {
        const config = SKILL_CONFIGS[skill.id]
        const cd = currentUnit.skillCooldowns?.[skill.id] || 0
        const mana = currentUnit.mana || 0
        const canCast = !currentUnit.hasAttacked && mana >= (config.manaCost || 0) && cd === 0
        const isSelecting = pendingActiveSkill?.skillId === skill.id
        return (
          <button
            key={skill.id}
            disabled={!canCast}
            onClick={() => beginActiveSkillTargeting(currentUnit.id, skill.id)}
            className={`relative rounded border-2 p-1 text-left transition-all ${
              isSelecting
                ? 'border-cyan-400 bg-cyan-900/60'
                : canCast
                ? 'border-purple-500 bg-gradient-to-b from-purple-700 to-purple-900 hover:from-purple-600'
                : 'border-stone-600 bg-stone-800/50 opacity-50 cursor-not-allowed'
            }`}
            title={`${config.name} · 法力 ${config.manaCost} · CD ${config.cd}回合\n${config.effect(skill.level)}`}
          >
            <div className="flex items-center gap-1">
              <span className="text-base">{config.icon}</span>
              <div className="flex-1 min-w-0">
                <div className="text-[10px] font-bold text-purple-100 truncate">{config.name}</div>
                <div className="text-[9px] text-purple-300/70">Lv.{skill.level}</div>
              </div>
            </div>
            <div className="flex items-center justify-between mt-0.5 text-[9px]">
              <span className="text-blue-300">💧{config.manaCost}</span>
              {cd > 0 ? (
                <span className="text-red-300 font-bold">CD {cd}</span>
              ) : (
                <span className="text-stone-400">CD {config.cd}</span>
              )}
            </div>
          </button>
        )
      })}
    </div>
  )
}
```

#### 5.4 顶部"取消选择"提示

当 `pendingActiveSkill` 非空时，在主动技能面板顶部显示"取消"按钮（见 5.1），并在战场中央可叠加一个浮动提示"点击青色高亮目标释放技能，ESC 取消"。

---

### 6. 英雄详情面板更新 — `src/ui/hero/HeroDetailPanel.tsx`

#### 6.1 技能 Tab 按 `type` 分组展示

- **被动技能**组：展示现有 12 个被动技能列表，学习按钮不变。
- **主动技能**组：展示 4 个主动技能，每个卡片显示：
  - 图标 + 名称 + 当前等级 (Lv.0~3)
  - 法力消耗、CD、施法范围、目标类型
  - `effect(level)` 描述
  - 学习/升级按钮（消耗技能点，与被动技能共用 `learnSkill` 逻辑）

#### 6.2 学习按钮共用现有 `learnSkill`

无需修改 `gameStore.learnSkill` 逻辑（已支持任意 skillId），只需 UI 区分展示。

---

### 7. 存档兼容性

- `skillCooldowns?: Record<string, number>` 为可选字段，旧存档 BattleUnit 无此字段时按 `{}` 处理。
- `HeroSkill` 接口不变。
- 旧英雄存档可能未学习任何主动技能 → 战斗时主动技能面板显示"尚未学习主动技能"，不影响游戏。
- 旧存档英雄若曾使用过 `castHeroSkill`，无任何持久化影响（神圣审判本是硬编码）。

---

## 假设与决策 (Assumptions & Decisions)

### 决策
1. **主动技能数量**：4 个（火球术/冰霜新星/治疗术/闪电链），覆盖单体伤害、AoE 伤害、治疗、连锁伤害四种典型类型。
2. **目标选择方式**：**手动点击战场目标**（玩家有完全控制权，比原 castHeroSkill 自动选目标更可控）。
3. **CD 语义**：按**完整回合数**计（一轮所有单位行动完 = 1 CD）。CD=2 表示需等 2 轮。在 `nextTurn` 的 `wrapped` 分支中递减。
4. **移除原 `castHeroSkill`**（神圣审判硬编码），由新主动技能系统替代。
5. **技能学习**：主动技能与被动技能共用 `learnSkill` 逻辑，各占 1 技能点。
6. **法力消耗**：固定值（不随等级变化），等级只影响效果强度。
7. **AI 策略**：治疗优先（低血量友方）→ AoE/Chain（敌人聚集）→ 单体（Fireball）。AI 英雄 100% 释放（玩家英雄也是手动触发，不存在概率）。
8. **施法后状态**：英雄 `hasAttacked = true`、`hasMoved = true`，本回合不能再行动（与原 castHeroSkill 一致）。

### 假设
- 现有 `learnSkill` 函数支持任意 `skillId`（已确认无需修改）。
- `SKILL_CONFIGS` 查表为唯一技能元数据来源（战斗与 UI 共享）。
- 4 段式布局在 1280×720 以上窗口宽度下仍可正常显示（总宽 = 224 + flex-1 + 208 + 176 ≈ 608 + flex）。

---

## 验证步骤 (Verification Steps)

1. **TypeScript 编译**：`npx tsc --noEmit` 无错误。
2. **存档加载**：加载旧存档进入战斗，确认英雄无主动技能时面板显示"尚未学习主动技能"，无报错。
3. **技能学习**：在 HeroDetailPanel 中给英雄学习 1 个主动技能（如火球术），确认技能点扣除、技能列表更新。
4. **战斗释放**：
   - 进入战斗，选中玩家英雄。
   - 主动技能面板显示已学技能，未满足条件（法力不足/CD 中）的按钮灰显。
   - 点击火球术 → 战场上青色高亮合法敌方目标 → 点击目标 → 伤害生效、法力扣除、CD 置 2。
   - 结束回合 → 等待 2 轮 → CD 归 0，可再次施放。
5. **治疗术**：选中英雄 → 点击治疗术 → 高亮包含友方低血量单位（含英雄自己）→ 点击治疗 → HP 恢复。
6. **取消选择**：进入目标选择态后按 ESC 或点击空格 → 取消，恢复正常高亮。
7. **AI 释放**：敌方英雄有主动技能时，AI 会根据策略选择技能与目标（可加 console.log 验证）。
8. **CD 递减**：每完成一轮（所有单位行动一次），英雄所有主动技能 CD -1。
9. **布局检查**：1280×720 窗口下，BattleControls 4 段式布局无溢出、无换行。
10. **胜负判定**：技能击杀敌方英雄/全灭敌方单位时正确触发 `endBattle('victory')`。

---

## 实施顺序（建议）

1. ✅ 扩展 `SkillConfig` 接口 + 新增 4 个主动技能配置（`skills.ts`）
2. ✅ 扩展 `BattleUnit` 类型加 `skillCooldowns?` 字段（`game.ts`）
3. ✅ 扩展 `BattleState` 接口加 `pendingActiveSkill` 与 3 个新 action（`battleStore.ts`）
4. ✅ `initBattle` 英雄单位初始化 `skillCooldowns: {}`（`battleStore.ts`）
5. ✅ `nextTurn` 中 `wrapped` 分支递减 CD（`battleStore.ts`）
6. ✅ 实现 `castActiveSkill`（含 4 种 castType 分支）（`battleStore.ts`）
7. ✅ 实现 `beginActiveSkillTargeting` + `cancelActiveSkillTargeting`（`battleStore.ts`）
8. ✅ 删除 `castHeroSkill` 函数与 action 声明（`battleStore.ts`）
9. ✅ 更新 AI 英雄施法逻辑（`battleStore.ts`）
10. ✅ 修改 `BattleGrid.tsx` 高亮与点击处理
11. ✅ 修改 `BattleControls.tsx` 4 段式布局 + 主动技能面板 + 移除旧"技能"按钮
12. ✅ 修改 `HeroDetailPanel.tsx` 技能 Tab 分组展示
13. ✅ TypeScript 编译验证
14. ✅ 手动测试各场景
