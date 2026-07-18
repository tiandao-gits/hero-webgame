# 野战与攻城战双地图系统实现计划（续）

## 摘要

为战斗系统引入两种不同的战斗地图模式：
1. **野战（field）**：根据地图地形区域显示不同背景色，随机生成不阻挡移动的视觉障碍物，玩法与现有战斗完全一致。
2. **攻城战（siege）**：全新玩法。攻击方目标是全灭城墙内驻守部队 **且** 打下城门至 10% 血量以下。城墙/城门为可被攻击破坏的结构体，城门仅防守方可通行，攻破后（HP ≤ 10%）全员可通行。

### 已确认的设计决策
- **城门通行规则**：城门 HP ≤ 最大 HP 的 10% 时视为攻破，攻击方可通行。
- **攻城机器**：投石车/弩车/攻城塔作为**普通部队单位**存在，必须编队到英雄队伍中参战（不从城堡自动调集）。

---

## 当前进度

### ✅ 已完成

#### t1 + t2：`src/stores/battleStore.ts`（已完成，已验证）
- `BattleInitConfig` 接口（L23-L36）替代多参数 `initBattle`
- `BattleState` 新增字段（L63-L75）：`battleType / region / obstacles / siegeStructures / defenderSide / attackableStructureIds`
- `attackSiegeStructure` action（L84, L750-L805）
- 辅助函数（L298-L445）：`generateFieldObstacles / createSiegeStructures / isTilePassable / computeMovableBFS / checkSiegeWinCondition`
- `initBattle` 重构为 config 入参（L474+），攻城战敌方布阵在 x=GRID_WIDTH-3=8（城墙内）
- 胜负判定集成：`attackUnit`(L727)、`castSkill`(L877)、`castHeroSkill`(L963)、`endPlayerTurn`(L1027) 均加入攻城战分支
- `computeRangeForCurrent`(L1264-L1297) 分支：攻城战移动用 BFS，并计算 `attackableStructureIds`
- AI 城墙攻击 fallback：`runAutoAction`(L1663, L1885) 攻击方优先打城门

#### t5：`src/game/config/units.ts`（已完成，已验证）
- 3 个攻城机器单位（L680-L722）：`siege_catapult` / `siege_ballista` / `siege_siegeTower`
- `ATTACK_RANGES` 新增（L803）：`siege_catapult: 5, siege_ballista: 5, siege_siegeTower: 1`

#### 类型定义：`src/types/game.ts`（已完成）
- `BattleType` / `BattleRegion` / `SiegeStructure` / `BattleObstacle`（L203-L224）

### ⚠️ 待执行（按依赖顺序）

> **关键阻塞**：`BattlePage.tsx` L89 仍在用旧的多参数 `initBattle(playerArmy, enemyArmy, playerHeroData, null, bossUnitTypes...)` 调用，而 battleStore 的 `initBattle` 已改为接受 `BattleInitConfig` 对象。**当前 TypeScript 编译会失败**，必须修复 t6。

---

## 待执行步骤

### 步骤 t3：`gameStore.ts` — currentBattleCastleId + handleEntityAt 城堡检测 + finishBattle 攻城结算

**文件**：`src/stores/gameStore.ts`

#### t3a. 新增状态字段（接口 + 初始值 + setter）

**接口**（在 L153-L154 `currentBattleEntityId` 之后插入）：
```typescript
// 当前攻城战目标城堡 id（野战时为 null）
currentBattleCastleId: string | null
setCurrentBattleCastleId: (id: string | null) => void
```

**初始值**（在 L734 `currentBattleEntityId: null,` 之后插入）：
```typescript
currentBattleCastleId: null,
```

**setter 实现**（在 L1681-L1683 `setCurrentBattleEntityId` 实现之后插入）：
```typescript
setCurrentBattleCastleId: (id: string | null) => {
  set({ currentBattleCastleId: id })
},
```

#### t3b. handleEntityAt 城堡检测（在 L934 `const entity = activeEntities.find(...)` 之前插入）

```typescript
// ★ 攻城战检测：玩家英雄踩到敌方城堡 → 进入攻城战（中断移动）
// 注意：仅在主地图层检测（地下城无城堡）；AI 英雄攻城由 AIManager 自动结算，不走战斗界面
if (!inDungeon) {
  const castle = cur.castles.find(c => c.position.x === pos.x && c.position.y === pos.y)
  if (castle && castle.owner === 'enemy' && curHero.factionId === 'player') {
    // 驻军为空且城墙已破 → 直接占领（避免空战斗）
    if (castle.garrison.slots.length === 0 && castle.wallHp <= castle.maxWallHp * 0.1) {
      get().occupyCastle(castle.id, 'player')
      return true
    }
    set({
      gamePhase: 'battle',
      currentBattleCastleId: castle.id,
      currentBattleEntityId: null
    })
    return true // 中断移动，进入攻城战
  }
}
```

#### t3c. finishBattle 攻城结算分支（在 L1686 `finishBattle` 函数体开头、L1690 `const entityId = ...` 之前插入）

```typescript
// ===== 攻城战结算分支 =====
const castleId = state.currentBattleCastleId
if (castleId) {
  const castle = state.castles.find(c => c.id === castleId)
  if (!castle) {
    set({ gamePhase: 'map', currentBattleCastleId: null })
    return
  }
  // 从 battleStore 读取攻城结构体与存活单位
  const battleState = useBattleStore.getState()
  // 存活守军（写回城堡驻军）
  const survivingDefenders = battleState.units.filter(u => u.side === 'enemy' && !u.isHero && u.count > 0)
  // 城门平均 HP 比例（同步到 castle.wallHp）
  const gateStructures = battleState.siegeStructures.filter(s => s.type === 'gate')
  const avgGateHpRatio = gateStructures.length > 0
    ? gateStructures.reduce((sum, s) => sum + (s.hp / s.maxHp), 0) / gateStructures.length
    : 0
  const newWallHp = Math.floor(castle.maxWallHp * avgGateHpRatio)

  // 玩家英雄存活部队回写（复用野战逻辑）
  const battleUnits = battleState.units
  const survivingSlots = battleUnits
    .filter(u => u.side === 'player' && !u.isHero && u.count > 0)
    .reduce<Record<string, number>>((acc, u) => {
      acc[u.unitType] = (acc[u.unitType] || 0) + u.count
      return acc
    }, {})
  const battleHeroUnit = battleUnits.find(u => u.side === 'player' && u.isHero)
  const heroSurvivedHp = battleHeroUnit ? battleHeroUnit.currentHp : 0

  const baseHeroUpdate = (h: typeof state.heroes[number]) => {
    if (h.id !== state.selectedHero) return h
    const newSlots = h.army.slots.map(slot => {
      if (!slot.followingHero) return slot
      const remaining = survivingSlots[slot.unitType] || 0
      if (remaining > 0) { delete survivingSlots[slot.unitType]; return { ...slot, count: remaining } }
      return null
    }).filter((s): s is NonNullable<typeof s> => s !== null)
    Object.entries(survivingSlots).forEach(([unitType, count]) => {
      if (count > 0) newSlots.push({ unitType, count, followingHero: true })
    })
    return { ...h, hp: heroSurvivedHp > 0 ? heroSurvivedHp : h.hp, army: { slots: newSlots } }
  }

  if (result === 'victory') {
    // 攻城胜利：占领城堡
    const updatedCastle = {
      ...castle,
      garrison: { slots: [] },
      wallHp: newWallHp,
      owner: 'player' as const,
      factionId: 'player'
    }
    const updatedHeroes = state.heroes.map(baseHeroUpdate)
    AudioManager.play('castleCapture')
    set({
      castles: state.castles.map(c => c.id === castleId ? updatedCastle : c),
      heroes: updatedHeroes,
      gamePhase: 'map',
      currentBattleCastleId: null,
      battleRewards: null
    })
    ui.toast.success(`你成功占领了城堡「${castle.name}」！`)
    get().checkTasks()
    return
  } else if (result === 'defeat') {
    // 攻城失败：英雄阵亡流程（同野战 defeat 分支：幸存部队转移至最近城堡）
    const heroId = state.selectedHero
    AudioManager.play('defeat')
    const hero = state.heroes.find(h => h.id === heroId)
    const px = hero?.position.x ?? 0
    const py = hero?.position.y ?? 0
    const nearestCastle = state.castles
      .filter(c => c.owner === 'player')
      .sort((a, b) =>
        (Math.abs(a.position.x - px) + Math.abs(a.position.y - py)) -
        (Math.abs(b.position.x - px) + Math.abs(b.position.y - py))
      )[0]
    const surviving = battleUnits.filter(u => u.side === 'player' && !u.isHero && u.count > 0)
    let updatedCastles = state.castles.map(c =>
      c.id === castleId
        ? { ...c, garrison: { slots: survivingDefenders.map(u => ({ unitType: u.unitType, count: u.count, followingHero: false })) }, wallHp: newWallHp }
        : c
    )
    if (nearestCastle) {
      const merged = [...nearestCastle.garrison.slots]
      surviving.forEach(u => {
        const idx = merged.findIndex(s => s.unitType === u.unitType)
        if (idx >= 0) merged[idx] = { ...merged[idx], count: merged[idx].count + u.count }
        else merged.push({ unitType: u.unitType, count: u.count, followingHero: false })
      })
      updatedCastles = updatedCastles.map(c =>
        c.id === nearestCastle.id ? { ...c, garrison: { ...c.garrison, slots: merged } } : c
      )
    }
    if (hero && nearestCastle) set({ showHeroDeathAnimation: true })
    const remainingHeroes = state.heroes.filter(h => h.id !== heroId)
    const nextHero = remainingHeroes.find(h => h.factionId === 'player' && h.hp > 0)
    set({
      gamePhase: 'map',
      currentBattleCastleId: null,
      battleRewards: null,
      castles: updatedCastles,
      heroes: remainingHeroes,
      selectedHero: nextHero ? nextHero.id : null,
    })
    return
  } else if (result === 'retreat') {
    // 撤退：英雄存活但受损，部队随机损失 20%-50%，城堡保留守军与城墙 HP
    const heroId = state.selectedHero
    AudioManager.play('defeat')
    const retreatSurvivingSlots = battleUnits
      .filter(u => u.side === 'player' && !u.isHero && u.count > 0)
      .reduce<Record<string, number>>((acc, u) => {
        const lossRate = 0.2 + Math.random() * 0.3
        const remaining = Math.floor(u.count * (1 - lossRate))
        acc[u.unitType] = (acc[u.unitType] || 0) + remaining
        return acc
      }, {})
    const retreatHeroUnit = battleUnits.find(u => u.side === 'player' && u.isHero)
    const updatedHeroes = state.heroes.map(h => {
      if (h.id !== heroId) return h
      const newSlots = h.army.slots
        .map(slot => {
          if (!slot.followingHero) return slot
          const remaining = retreatSurvivingSlots[slot.unitType] || 0
          if (remaining > 0) { delete retreatSurvivingSlots[slot.unitType]; return { ...slot, count: remaining } }
          return null
        })
        .filter((s): s is NonNullable<typeof s> => s !== null)
      let newHp = h.hp
      if (retreatHeroUnit) {
        const hpLossRate = 0.2 + Math.random() * 0.2
        newHp = Math.max(1, Math.floor(h.hp * (1 - hpLossRate)))
      }
      return { ...h, hp: newHp, army: { slots: newSlots } }
    })
    const updatedCastle = {
      ...castle,
      garrison: { slots: survivingDefenders.map(u => ({ unitType: u.unitType, count: u.count, followingHero: false })) },
      wallHp: newWallHp
    }
    set({
      castles: state.castles.map(c => c.id === castleId ? updatedCastle : c),
      heroes: updatedHeroes,
      gamePhase: 'map',
      currentBattleCastleId: null,
      battleRewards: null
    })
    return
  } else {
    // 和局：城堡守军/城墙 HP 同步，英雄部队回写
    const updatedHeroes = state.heroes.map(baseHeroUpdate)
    const updatedCastle = {
      ...castle,
      garrison: { slots: survivingDefenders.map(u => ({ unitType: u.unitType, count: u.count, followingHero: false })) },
      wallHp: newWallHp
    }
    set({
      castles: state.castles.map(c => c.id === castleId ? updatedCastle : c),
      heroes: updatedHeroes,
      gamePhase: 'map',
      currentBattleCastleId: null,
      battleRewards: null
    })
    return
  }
}
// ===== 以下保留原有野战结算逻辑（entityId 分支） =====
```

---

### 步骤 t4：`gameStore.ts` — produceSiegeEquipment 改为驻军 slot

**文件**：`src/stores/gameStore.ts`（L2666-L2713）

将原 `produceSiegeEquipment` 中"添加 SiegeEquipment 对象到 `castle.siegeEquipment`"改为"添加 ArmySlot 到 `castle.garrison.slots`"。这样攻城机器可被 `transferUnits` 编入英雄队伍参战。

替换 L2687-L2712 的 `equipment` 构造与 `updatedCastle`/`set` 逻辑为：

```typescript
// 映射 equipmentType → 单位 unitType（与 units.ts 配置一致）
const unitTypeMap: Record<string, string> = {
  catapult: 'siege_catapult',
  ballista: 'siege_ballista',
  siegeTower: 'siege_siegeTower'
}
const unitType = unitTypeMap[equipmentType]
if (!unitType) return

// 添加到驻军 slot（同 unitType 叠加 count）
const existingSlot = castle.garrison.slots.find(s => s.unitType === unitType)
let newSlots
if (existingSlot) {
  newSlots = castle.garrison.slots.map(s =>
    s.unitType === unitType ? { ...s, count: s.count + 1 } : s
  )
} else {
  newSlots = [...castle.garrison.slots, { unitType, count: 1, followingHero: false }]
}

const updatedCastle = {
  ...castle,
  garrison: { ...castle.garrison, slots: newSlots }
}

set({
  castles: state.castles.map(c => c.id === castleId ? updatedCastle : c),
  resources: {
    gold: state.resources.gold - cost.gold,
    wood: state.resources.wood - cost.wood,
    ore: state.resources.ore - cost.ore,
    gems: state.resources.gems,
    sulfur: state.resources.sulfur,
    mercury: state.resources.mercury,
    food: state.resources.food
  }
})
```

注意：`castle.siegeEquipment` 字段保留（类型兼容旧存档），但新生产的装备不再写入该数组。原 `equipment` 变量与 `SiegeEquipment` 构造删除。

---

### 步骤 t6：`BattlePage.tsx` — 攻城战检测 + 野战区域检测 + 修复 initBattle 调用（**关键阻塞**）

**文件**：`src/pages/BattlePage.tsx`

#### t6a. 新增 selector（在 L26 `currentBattleEntityId` 之后）

```typescript
const currentBattleCastleId = useGameStore(s => s.currentBattleCastleId)
const castles = useGameStore(s => s.castles)
```

#### t6b. 新增 deriveBattleRegion 辅助函数（文件顶部 import 之后）

```typescript
import { BattleRegion, Position } from '../types/game'
// ... 其他 import ...

// 根据英雄当前地形推导野战区域配色
function deriveBattleRegion(pos: Position): BattleRegion {
  const terrain = useGameStore.getState().terrain
  const t = terrain?.[pos.y]?.[pos.x] || 'grass'
  const map: Record<string, BattleRegion> = {
    grass: 'grass', forest: 'forest', valley: 'grass',
    desert: 'desert', snow: 'snow',
    mountain: 'mountain', stone: 'mountain',
    cave: 'cave', crypt: 'crypt'
  }
  return map[t] || 'grass'
}
```

#### t6c. 重构 useEffect（替换 L38-L92 的 useEffect 内部逻辑）

在原有 `playerArmy`、`playerHeroData`、`bossUnitTypes` 计算之后，根据 `currentBattleCastleId` 分支：

```typescript
useEffect(() => {
  const hero = heroes.find(h => h.id === selectedHero)
  if (hero) {
    const playerArmy = hero.army.slots.filter(s => s.followingHero)
    // 玩家英雄作为战斗单位参战
    const equipBonus = calculateEquipmentBonuses(hero.equipment)
    const playerHeroData = {
      id: hero.id,
      name: hero.name,
      level: hero.level,
      hp: hero.hp + equipBonus.hp,
      maxHp: hero.maxHp + equipBonus.hp,
      attack: hero.attributes.attack + equipBonus.attack,
      defense: hero.attributes.defense + equipBonus.defense,
      speed: 8 + equipBonus.speed,
      mana: hero.mana + equipBonus.mana,
      maxMana: hero.maxMana + equipBonus.mana,
      critRate: equipBonus.critRate,
      critDamage: equipBonus.critDamage,
      skills: hero.skills
    }

    // ★ 检测攻城战 vs 野战
    const battleCastle = currentBattleCastleId
      ? castles.find(c => c.id === currentBattleCastleId)
      : null

    if (battleCastle) {
      // ===== 攻城战 =====
      const enemyArmy = battleCastle.garrison.slots
        .filter(s => s.count > 0)
        .map(s => ({ unitType: s.unitType, count: s.count }))
      initBattle({
        playerArmy,
        enemyArmy: enemyArmy.length > 0 ? enemyArmy : [{ unitType: 'pikeman', count: 5 }],
        playerHero: playerHeroData,
        enemyHero: null,
        battleType: 'siege',
        defenderSide: 'enemy'
      })
    } else {
      // ===== 野战（原逻辑） =====
      const activeEntities = currentLayer === 'dungeon' && currentDungeonId
        ? (dungeons.find(d => d.id === currentDungeonId)?.entities || [])
        : mapEntities
      const monsterEntity = activeEntities.find(e => e.id === currentBattleEntityId)
      let enemyArmy: { unitType: string; count: number }[]
      if (monsterEntity && monsterEntity.type === 'neutral_tribe') {
        enemyArmy = (monsterEntity.data.originalArmy || []).filter(
          (s: { unitType: string; count: number }) => s.count > 0
        )
        if (enemyArmy.length === 0) enemyArmy = [{ unitType: 'pikeman', count: 5 }]
      } else if (monsterEntity) {
        enemyArmy = [{ unitType: monsterEntity.data.unitType, count: monsterEntity.data.count }]
      } else {
        enemyArmy = [
          { unitType: 'Goblin', count: 15 },
          { unitType: 'Orc', count: 8 },
          { unitType: 'Wolf', count: 10 }
        ]
      }
      const bossUnitTypes = enemyArmy.filter(s => UNIT_CONFIGS[s.unitType]?.isBoss).map(s => s.unitType)
      const region = deriveBattleRegion(hero.position)
      initBattle({
        playerArmy,
        enemyArmy,
        playerHero: playerHeroData,
        enemyHero: null,
        bossUnitTypes: bossUnitTypes.length > 0 ? bossUnitTypes : undefined,
        battleType: 'field',
        region
      })
    }
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
}, [])
```

---

### 步骤 t7：`BattleGrid.tsx` — 区域背景 + 障碍物渲染 + 城墙/城门渲染

**文件**：`src/ui/battle/BattleGrid.tsx`

#### t7a. 新增 selector（在 L25 `setActionMode` 之后）

```typescript
const battleType = useBattleStore(s => s.battleType)
const region = useBattleStore(s => s.region)
const obstacles = useBattleStore(s => s.obstacles)
const siegeStructures = useBattleStore(s => s.siegeStructures)
const attackableStructureIds = useBattleStore(s => s.attackableStructureIds)
const attackSiegeStructure = useBattleStore(s => s.attackSiegeStructure)
```

#### t7b. 顶部新增常量映射（在 `CELL_SIZE` 等常量之后）

```typescript
// 野战区域背景色
const REGION_BG: Record<string, string> = {
  grass: 'rgba(40,60,30,0.45)',
  forest: 'rgba(20,50,20,0.5)',
  desert: 'rgba(120,90,40,0.4)',
  mountain: 'rgba(70,60,55,0.5)',
  snow: 'rgba(200,210,220,0.4)',
  cave: 'rgba(30,25,35,0.6)',
  crypt: 'rgba(50,30,60,0.55)'
}
// 障碍物图标
const OBSTACLE_ICON: Record<string, string> = {
  rock: '🪨', tree: '🌲', bush: '🌿', stump: '🪵', log: '🪵'
}
```

#### t7c. 替换背景色（L280）

将 `backgroundColor: 'rgba(40,30,20,0.4)'` 替换为：

```typescript
backgroundColor: battleType === 'siege'
  ? 'rgba(50,40,35,0.5)'
  : (REGION_BG[region] || 'rgba(40,30,20,0.4)')
```

#### t7d. 新增障碍物渲染层（在 L314 网格单元 `</>` 之后、L317 `{units.map(...)` 之前插入）

```typescript
{/* 野战障碍物（纯视觉，不阻挡移动） */}
{obstacles.map((obs, i) => (
  <div
    key={`obs-${i}`}
    className="absolute flex items-center justify-center pointer-events-none"
    style={{
      left: obs.position.x * CELL_SIZE,
      top: obs.position.y * CELL_SIZE,
      width: CELL_SIZE,
      height: CELL_SIZE
    }}
  >
    <span className="text-2xl opacity-70">{OBSTACLE_ICON[obs.kind] || '🌿'}</span>
  </div>
))}

{/* 攻城战结构体：城墙/城门（带 HP 条，可点击攻击） */}
{siegeStructures.map(s => {
  const hpPercent = (s.hp / s.maxHp) * 100
  const isAttackable = attackableStructureIds.includes(s.id) && isPlayerTurn && currentUnit && !currentUnit.hasAttacked
  return (
    <div
      key={s.id}
      className={`absolute flex flex-col items-center justify-center ${isAttackable ? 'cursor-crosshair' : 'pointer-events-none'}`}
      style={{
        left: s.position.x * CELL_SIZE,
        top: s.position.y * CELL_SIZE,
        width: CELL_SIZE,
        height: CELL_SIZE
      }}
      onClick={(e) => {
        e.stopPropagation()
        if (isAttackable && currentUnit) {
          attackSiegeStructure(currentUnit.id, s.id)
        }
      }}
    >
      <span className="text-3xl leading-none">
        {s.destroyed ? '💥' : s.type === 'gate' ? '🚪' : '🧱'}
      </span>
      {!s.destroyed && (
        <div className="absolute bottom-1 left-1 right-1 h-1.5 bg-black/60 rounded">
          <div
            className={`h-full rounded ${hpPercent > 50 ? 'bg-stone-400' : hpPercent > 25 ? 'bg-yellow-600' : 'bg-red-600'}`}
            style={{ width: `${hpPercent}%` }}
          />
        </div>
      )}
      {isAttackable && (
        <div className="absolute inset-1 border-2 border-red-500 rounded animate-pulse pointer-events-none" />
      )}
    </div>
  )
})}
```

---

### 步骤 t8：`BattleInfoBar.tsx` — 战斗类型徽章 + 城门 HP 显示

**文件**：`src/ui/battle/BattleInfoBar.tsx`

#### t8a. 新增 selector（在 L9 `selectedHero` 之后）

```typescript
const battleType = useBattleStore(s => s.battleType)
const siegeStructures = useBattleStore(s => s.siegeStructures)
```

#### t8b. 战斗类型徽章（在 L19 `<div className="text-medieval-gold font-medieval text-xs mb-1">我方部队</div>` 之前插入）

```typescript
{battleType === 'siege' ? (
  <div className="inline-block bg-red-900/60 border border-red-500/50 rounded px-1.5 py-0.5 text-[10px] text-red-200 font-bold mb-1">
    ⚔️ 攻城战
  </div>
) : (
  <div className="inline-block bg-stone-700/60 border border-stone-500/50 rounded px-1.5 py-0.5 text-[10px] text-stone-200 mb-1">
    野战
  </div>
)}
```

#### t8c. 城门 HP 进度条（在 L82 `<div className="text-medieval-gold font-medieval text-xs mb-1">敌方部队</div>` 之后插入）

```typescript
{battleType === 'siege' && (() => {
  const gates = siegeStructures.filter(s => s.type === 'gate')
  const totalHp = gates.reduce((sum, s) => sum + s.hp, 0)
  const totalMax = gates.reduce((sum, s) => sum + s.maxHp, 0)
  const pct = totalMax > 0 ? (totalHp / totalMax) * 100 : 0
  return (
    <div className="mb-1">
      <div className="flex justify-between text-[10px] text-medieval-parchment mb-0.5">
        <span>🚪 城门 HP</span>
        <span>{Math.ceil(totalHp)}/{Math.ceil(totalMax)}</span>
      </div>
      <div className="h-2 bg-black/50 rounded">
        <div
          className={`h-full rounded ${pct > 50 ? 'bg-stone-400' : pct > 10 ? 'bg-yellow-600' : 'bg-red-600'}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  )
})()}
```

---

### 步骤 t9：TypeScript 编译验证

```bash
npx tsc --noEmit
```

修复所有类型错误，重点检查：
- `gameStore.ts`：`currentBattleCastleId` 字段与 setter、`finishBattle` 攻城分支类型（`owner: 'player' as const` 等）
- `BattlePage.tsx`：`initBattle` 新签名调用、`deriveBattleRegion` 返回类型、`BattleRegion/Position` import
- `BattleGrid.tsx`：新 selector 与渲染逻辑类型（`obstacles`、`siegeStructures` 数组类型）
- `BattleInfoBar.tsx`：新 selector 类型
- `units.ts`：新单位配置完整性（已验证）

---

## 假设与决策

1. **野战障碍物不阻挡移动**：用户明确要求"不能出现堵路问题"，障碍物为纯视觉装饰（`BattleObstacle` 无碰撞）。
2. **攻城战城墙列在 x=6**：11 列网格中，x=6 居中偏右，攻击方有 6 列空间（x=0-5）布阵，防守方有 4 列（x=7-10）布阵，城墙恰好分割战场。
3. **城门 2 格在 (6,4)(6,5)**：9 行中间两行，上下各 3/4 行城墙，符合"中间 2 格城门，上下城墙"描述。
4. **城墙 HP=300，城门 HP=200**：城墙更坚固（需攻城机器），城门稍弱（普通单位也可攻）。
5. **攻城胜负条件**：防守方部队全灭 **且** 所有城门 destroyed（HP ≤ 10%）。
6. **攻击范围不被城墙阻挡**：远程单位可越过城墙攻击（保持曼哈顿距离判定），仅移动受城墙阻挡。
7. **castle.wallHp 同步**：攻城战后，按城门平均 HP 比例同步到 `castle.wallHp`，使 `occupyCastle` 的 `wallHp < 10%` 检查与战斗结果一致。
8. **produceSiegeEquipment 改写**：改为添加 `ArmySlot` 到驻军；`siegeEquipment` 数组保留但不再写入（向后兼容旧存档）。
9. **空城堡跳过战斗**：玩家踩到敌方城堡时若驻军为空且城墙已破，直接调用 `occupyCastle` 占领，避免空战斗。
10. **攻城战 defeat 不影响 castle 归属**：英雄阵亡后城堡仍属敌方，但守军按战斗存活情况同步。

---

## 验证步骤

1. **TypeScript 编译通过**：`npx tsc --noEmit` 无错误（重点：BattlePage L89 修复后）。
2. **野战功能回归**：
   - 玩家英雄踩怪物 → 进入野战，背景色随地形变化（草地绿、沙漠黄、雪地白等）。
   - 战场有 6-10 个随机障碍物（树/石/灌木），不影响移动。
   - 移动/攻击/技能/AI 行为与改动前一致。
3. **攻城战触发**：
   - 玩家英雄移动到敌方城堡 → 进入攻城战（非野战）。
   - 战场显示城墙列（x=6）与城门（y=4,5），防守方在城墙内。
   - 顶部信息栏显示"⚔️ 攻城战"徽章与城门 HP 进度条。
4. **攻城战玩法**：
   - 攻击方单位无法穿越未破坏的城墙/城门（BFS 寻路验证）。
   - 攻击方点击城墙/城门（红色脉冲边框）可攻击，结构体 HP 下降。
   - 城门 HP ≤ 10% 后变为"💥"图标，攻击方可通行。
   - 攻城机器（投石车 range=5）可远距离攻击城墙，伤害 ×2。
5. **攻城胜负**：
   - 全灭防守方 + 所有城门 HP ≤ 10% → 胜利，城堡归玩家。
   - 攻击方全灭 → 失败，英雄阵亡流程。
   - 撤退/和局 → 城堡保留，城墙 HP 同步，守军按存活同步。
6. **攻城机器生产**：
   - 友方城堡有工坊 → 生产投石车 → 进入驻军 slot。
   - 可通过 transferUnits 将攻城机器编入英雄队伍。
   - 攻城战中攻城机器作为普通单位参战。
7. **AI 攻城**：开启自动战斗时，攻击方 AI 优先攻击城门结构体。
