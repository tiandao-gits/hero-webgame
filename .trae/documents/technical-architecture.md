## 1. 架构设计

```mermaid
graph TB
    subgraph Frontend["前端层 React + TypeScript"]
        UI[用户界面组件]
        GameEngine[游戏引擎]
        StateManagement[状态管理 Zustand]
    end
    
    subgraph GameLogic["游戏逻辑层"]
        MapSystem[地图系统]
        BattleSystem[战斗系统]
        HeroSystem[英雄系统]
        CastleSystem[城堡系统]
        ResourceSystem[资源系统]
        TurnSystem[回合系统]
        AISystem[AI系统]
    end
    
    subgraph DataLayer["数据层"]
        LocalStorage[本地存储]
        GameData[游戏数据配置]
    end
    
    UI --> GameEngine
    GameEngine --> GameLogic
    GameLogic --> StateManagement
    StateManagement --> DataLayer
```

## 2. 技术描述

### 2.1 技术栈
- **前端框架**: React 18 + TypeScript
- **构建工具**: Vite
- **样式方案**: TailwindCSS 3
- **状态管理**: Zustand
- **路由**: React Router DOM（用于不同界面切换）
- **动画**: CSS Animations + Framer Motion（战斗动画）
- **图标**: Lucide React

### 2.2 项目结构
```
src/
├── components/           # 通用UI组件
│   ├── Button.tsx
│   ├── Modal.tsx
│   ├── Tooltip.tsx
│   └── ResourceIcon.tsx
├── game/                 # 游戏核心逻辑
│   ├── engine/           # 游戏引擎
│   │   ├── GameEngine.ts
│   │   ├── TurnManager.ts
│   │   └── ActionPointSystem.ts
│   ├── systems/          # 游戏系统
│   │   ├── MapSystem.ts
│   │   ├── BattleSystem.ts
│   │   ├── HeroSystem.ts
│   │   ├── CastleSystem.ts
│   │   └── ResourceSystem.ts
│   ├── entities/         # 游戏实体
│   │   ├── Hero.ts
│   │   ├── Army.ts
│   │   ├── Castle.ts
│   │   ├── Unit.ts
│   │   └── Enemy.ts
│   └── config/           # 游戏配置数据
│       ├── units.ts
│       ├── buildings.ts
│       ├── skills.ts
│       └── resources.ts
├── pages/                # 页面组件
│   ├── GamePage.tsx      # 主游戏页面
│   ├── BattlePage.tsx    # 战斗页面
│   └── MenuPage.tsx      # 菜单页面
├── ui/                   # 游戏UI组件
│   ├── map/              # 地图相关UI
│   │   ├── GameMap.tsx
│   │   ├── MapTile.tsx
│   │   ├── HeroPanel.tsx
│   │   └── ResourceBar.tsx
│   ├── battle/           # 战斗相关UI
│   │   ├── BattleGrid.tsx
│   │   ├── BattleUnit.tsx
│   │   └── BattleControls.tsx
│   ├── castle/           # 城堡相关UI
│   │   ├── CastlePanel.tsx
│   │   ├── BuildingList.tsx
│   │   └── RecruitPanel.tsx
│   └── hero/             # 英雄相关UI
│       ├── HeroDetail.tsx
│       ├── HeroSkills.tsx
│       └── HeroInventory.tsx
├── stores/               # Zustand状态存储
│   ├── gameStore.ts
│   ├── heroStore.ts
│   ├── castleStore.ts
│   └── battleStore.ts
├── hooks/                # 自定义Hooks
│   ├── useGameState.ts
│   └── useBattle.ts
├── utils/                # 工具函数
│   ├── pathfinding.ts    # 寻路算法
│   ├── combat.ts         # 战斗计算
│   └── resources.ts      # 资源计算
└── assets/               # 静态资源
    ├── images/
    └── sounds/
```

## 3. 核心系统设计

### 3.1 地图系统 (MapSystem)
- **地图尺寸**: 100x100 格子
- **地形类型**: 草地、沙漠、雪地、沼泽、山地、水域
- **地图元素**: 英雄、城堡、怪物、资源、中立城市
- **寻路算法**: A* 算法计算移动路径
- **行动力消耗**: 每移动1格消耗1点行动力

### 3.2 战斗系统 (BattleSystem)
- **战场尺寸**: 6x8 格子
- **战斗类型**: 回合制战棋
- **行动顺序**: 按单位速度属性排序
- **操作选项**: 移动、攻击、等待、防御、逃跑
- **伤害计算**: 基于攻击力、防御力、兵种属性的公式

### 3.3 英雄系统 (HeroSystem)
- **属性**: 攻击力、防御力、法力、知识
- **技能树**: 12种技能，每种3级（基础/高级/专家）
- **升级**: 经验值升级，提升属性点和行动力上限
- **装备**: 武器、盔甲、饰品三个槽位

### 3.4 城堡系统 (CastleSystem)
- **建筑类型**: 农田、矿场、酒馆、校场、铁匠铺、市场、城墙
- **建筑等级**: 每座建筑可升级多次
- **功能**: 资源产出、招募英雄、训练士兵、制造装备

### 3.5 资源系统 (ResourceSystem)
- **资源类型**: 金币、木材、矿石、宝石、硫磺、水银
- **产出**: 城堡建筑每回合产出
- **消耗**: 建设、招募、制造

### 3.6 回合系统 (TurnManager)
- **回合流程**: 玩家阶段 → AI阶段 → 资源结算
- **行动力**: 每回合重置，英雄移动消耗
- **AI行为**: 前10回合被动，之后主动进攻

## 4. 数据模型

### 4.1 实体关系图

```mermaid
erDiagram
    Hero ||--o{ Army : commands
    Hero ||--o| Equipment : wears
    Hero ||--o{ Skill : knows
    Castle ||--o{ Building : contains
    Castle ||--o{ Army : garrisons
    Army ||--o{ Unit : contains
    Unit }|--|| UnitType : is_a
    Building }|--|| BuildingType : is_a
    
    Hero {
        string id
        string name
        number level
        number exp
        number attack
        number defense
        number mana
        number knowledge
        number actionPoints
        number maxActionPoints
    }
    
    Army {
        string id
        number slot1_unit_id
        number slot1_count
        number slot2_unit_id
        number slot2_count
        boolean following_hero
    }
    
    Castle {
        string id
        string name
        number owner
        number wall_hp
        number max_wall_hp
    }
    
    Building {
        string id
        string castle_id
        string type
        number level
    }
    
    Unit {
        string id
        string type
        number count
        number hp
        number attack
        number defense
        number speed
    }
```

### 4.2 核心数据结构

```typescript
// 英雄
interface Hero {
  id: string;
  name: string;
  level: number;
  exp: number;
  attributes: {
    attack: number;
    defense: number;
    mana: number;
    knowledge: number;
  };
  skills: Map<string, number>; // skill_id -> level
  equipment: {
    weapon: Item | null;
    armor: Item | null;
    accessory: Item | null;
  };
  actionPoints: number;
  maxActionPoints: number;
  position: { x: number; y: number };
  army: Army;
}

// 城堡
interface Castle {
  id: string;
  name: string;
  owner: 'player' | 'enemy' | 'neutral' | null;
  position: { x: number; y: number };
  buildings: Building[];
  garrison: Army;
  wallHp: number;
  maxWallHp: number;
}

// 建筑
interface Building {
  id: string;
  type: BuildingType;
  level: number;
  constructionProgress?: number;
}

// 军队
interface Army {
  slots: ArmySlot[];
}

interface ArmySlot {
  unitType: string;
  count: number;
  followingHero: boolean;
}

// 战斗单位
interface BattleUnit {
  id: string;
  unitType: string;
  count: number;
  currentHp: number;
  maxHp: number;
  attack: number;
  defense: number;
  speed: number;
  position: { x: number; y: number };
  side: 'player' | 'enemy';
  hasMoved: boolean;
  hasAttacked: boolean;
}

// 游戏状态
interface GameState {
  turn: number;
  phase: 'player' | 'ai' | 'battle';
  resources: Resources;
  heroes: Hero[];
  castles: Castle[];
  mapEntities: MapEntity[];
  selectedHero: string | null;
}

interface Resources {
  gold: number;
  wood: number;
  ore: number;
  gems: number;
  sulfur: number;
  mercury: number;
}
```

## 5. 关键算法

### 5.1 寻路算法 (A*)
```typescript
function findPath(start: Position, end: Position, map: GameMap): Position[] {
  // A*算法实现
  // 考虑地形移动成本
  // 返回路径数组
}
```

### 5.2 战斗伤害计算
```typescript
function calculateDamage(attacker: BattleUnit, defender: BattleUnit, hero: Hero): number {
  const baseDamage = attacker.attack * attacker.count;
  const defense = defender.defense;
  const heroBonus = hero.attributes.attack;
  const damageReduction = defense / (defense + 20); // 防御减伤公式
  const finalDamage = baseDamage * (1 - damageReduction) * (1 + heroBonus * 0.05);
  return Math.floor(finalDamage);
}
```

### 5.3 资源产出计算
```typescript
function calculateResourceProduction(castle: Castle): Resources {
  const production: Resources = { gold: 0, wood: 0, ore: 0, gems: 0, sulfur: 0, mercury: 0 };
  
  castle.buildings.forEach(building => {
    const config = BUILDING_CONFIGS[building.type];
    const levelMultiplier = building.level;
    
    Object.keys(config.production).forEach(resource => {
      production[resource] += config.production[resource] * levelMultiplier;
    });
  });
  
  return production;
}
```

## 6. 性能优化

### 6.1 渲染优化
- 地图使用虚拟滚动，只渲染可视区域
- 战斗动画使用CSS transform而非重排
- 使用React.memo优化组件重渲染

### 6.2 状态管理优化
- 使用Zustand的selector避免不必要的重渲染
- 游戏状态分片存储，按需更新

### 6.3 数据持久化
- 使用localStorage保存游戏进度
- 自动保存每回合结束时的状态
- 支持手动保存/加载

## 7. 扩展性设计

### 7.1 配置驱动
- 所有游戏数据（兵种、建筑、技能）使用配置文件
- 易于添加新内容和平衡调整

### 7.2 模块化系统
- 每个游戏系统独立模块
- 通过事件系统通信
- 易于添加新功能

## 8. 开发计划

### Phase 1: 核心框架
- 项目初始化
- 地图系统基础
- 英雄移动和行动力

### Phase 2: 战斗系统
- 战斗界面
- 手动战斗逻辑
- 战斗AI

### Phase 3: 城堡系统
- 城堡建筑
- 资源产出
- 招募系统

### Phase 4: 英雄系统
- 技能树
- 装备系统
- 升级系统

### Phase 5: 完善内容
- AI系统
- 任务系统
- Boss战
- 平衡调整
