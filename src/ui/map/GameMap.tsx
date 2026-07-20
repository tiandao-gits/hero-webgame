import { useGameStore } from '../../stores/gameStore'
import { useRef, useState, useEffect, useMemo } from 'react'
import { UNIT_CONFIGS } from '../../game/config/units'
import { RESOURCE_ICONS } from '../../game/config/resources'
import { generateTerrain, isPassable } from '../../game/utils/terrainUtils'
import { MapEntityInfo } from './MapEntityInfo'
import { NeutralTribePanel } from './NeutralTribePanel'
import type { MapEntity, Hero } from '../../types/game'
import { getHeroVisionRange } from '../../game/utils/gameRules'

interface GameMapProps {
  onCastleClick: (castleId: string) => void
  onHeroClick: (heroId: string) => void
  onMapData?: (data: { terrainMap: any; fogOfWar: Set<string>; offset: { x: number; y: number }; containerSize: { width: number; height: number }; mapSize: number }) => void
  centerTarget?: { x: number; y: number } | null
  /** 首次英雄定位完成后回调（游戏数据+DOM已就绪） */
  onReady?: () => void
}

type TerrainType = 'grass' | 'forest' | 'mountain' | 'road' | 'water' | 'stone' | 'valley' | 'cave' | 'crypt' | 'desert' | 'snow'

// 地形 → className 查找表（模块级常量，避免每次渲染重建对象）
const TERRAIN_CLASS: Record<string, string> = {
  forest: 'bg-emerald-800 border border-emerald-950/40',
  mountain: 'bg-stone-600 border border-stone-700/50',
  road: 'bg-amber-700/60 border border-amber-900/30',
  water: 'bg-sky-800 border border-sky-950/50',
  stone: 'bg-stone-500 border border-stone-600/40',
  valley: 'bg-lime-800 border border-lime-950/30',
  cave: 'bg-stone-800 border border-stone-900/50',
  crypt: 'bg-purple-900/70 border border-purple-950/50',
  desert: 'bg-amber-200/90 border border-amber-300/50',
  snow: 'bg-slate-100/90 border border-slate-200/60',
  grass: 'bg-lime-700 border border-lime-800/30'
}

// 地形图标：基于坐标的确定性伪随机，纯函数无副作用
function getTerrainIconAt(x: number, y: number, terrain: TerrainType | undefined): string | null {
  if (!terrain) return null
  const rand = Math.abs(Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1
  switch (terrain) {
    case 'forest': return rand > 0.66 ? '🌲' : rand > 0.33 ? '🌳' : '🌴'
    case 'mountain': return rand > 0.5 ? '⛰️' : '🏔️'
    case 'stone': return '🪨'
    case 'water': return rand > 0.7 ? '🌊' : null
    case 'valley': return rand > 0.6 ? '🌿' : rand > 0.3 ? '🍃' : null
    case 'cave': return rand > 0.85 ? '🦇' : null
    case 'crypt': return rand > 0.8 ? '💀' : rand > 0.6 ? '🕯️' : null
    case 'desert': return rand > 0.9 ? '🌵' : null
    case 'snow': return rand > 0.9 ? '❄️' : null
    case 'road': return null
    default: return rand > 0.92 ? '🌼' : rand > 0.85 ? '🌷' : null
  }
}

export function GameMap({ onCastleClick, onHeroClick, onMapData, centerTarget, onReady }: GameMapProps) {
  // 细粒度 selector：每个字段独立订阅，避免无关 state 变化（如 resources/logs）触发整图重渲染
  const heroes = useGameStore(s => s.heroes)
  const castles = useGameStore(s => s.castles)
  const factions = useGameStore(s => s.factions)
  const mapEntities = useGameStore(s => s.mapEntities)
  const selectedHero = useGameStore(s => s.selectedHero)
  const moveHero = useGameStore(s => s.moveHero)
  const mapSize = useGameStore(s => s.mapSize)
  const currentLayer = useGameStore(s => s.currentLayer)
  const currentDungeonId = useGameStore(s => s.currentDungeonId)
  const dungeons = useGameStore(s => s.dungeons)
  const exploredTiles = useGameStore(s => s.exploredTiles)
  const storeTerrain = useGameStore(s => s.terrain)
  const mapRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 })
  // 点击物品/敌人时弹出的说明框
  const [entityInfo, setEntityInfo] = useState<{
    entity: MapEntity | Hero
    entityType: 'resource' | 'chest' | 'monster' | 'enemyHero' | 'enemyCastle' | 'neutralTribe'
    position: { x: number; y: number }
  } | null>(null)

  // 拖动状态全部用 ref 管理，拖动期间绝不触发 setState，保证流畅
  const isDraggingRef = useRef(false)
  const mouseDownPosRef = useRef({ x: 0, y: 0 })
  const mouseDownOffsetRef = useRef({ x: 0, y: 0 })
  // 是否真的发生了拖动（移动距离超过阈值），用于区分点击和拖动
  const hasDraggedRef = useRef(false)
  // 实时 offset（拖动时更新，用于点击判断），不触发渲染
  const liveOffsetRef = useRef({ x: 0, y: 0 })
  // rAF 节流：拖动期间定期同步 offset 到 state，让视口外的地块也能渲染出来
  const rafIdRef = useRef<number | null>(null)
  // 低危 #6：跟踪当前拖动注册的 window 监听器清理函数。
  // 拖动正常结束时会清空（onUp/onEnd 内置 null），组件卸载时由 useEffect 兜底调用。
  const activeDragCleanupRef = useRef<(() => void) | null>(null)

  const TILE_SIZE = 40
  const DRAG_THRESHOLD = 5

  // 当前所在地下城
  const currentDungeon = currentLayer === 'dungeon'
    ? dungeons.find(d => d.id === currentDungeonId)
    : null

  // 当前层的地图尺寸：地下城用 dungeon.size，主地图用 mapSize
  const activeMapSize = currentDungeon ? currentDungeon.size : mapSize
  // 当前层实体：地下城用 dungeon.entities，主地图用 mapEntities
  const activeEntities = currentDungeon ? currentDungeon.entities : mapEntities

  const selectedHeroData = heroes.find(h => h.id === selectedHero)

  // 使用 store 中的地形（与寻路一致）。地下城用 dungeon.terrain。兜底现场生成。
  const terrainMap = useMemo<TerrainType[][]>(() => {
    if (currentLayer === 'dungeon' && currentDungeon) {
      if (currentDungeon.terrain && currentDungeon.terrain.length) {
        return currentDungeon.terrain as unknown as TerrainType[][]
      }
      return generateTerrain(currentDungeon.size, true, currentDungeonId || undefined) as unknown as TerrainType[][]
    }
    if (storeTerrain && storeTerrain.length) {
      return storeTerrain as unknown as TerrainType[][]
    }
    return generateTerrain(mapSize || 80, false) as unknown as TerrainType[][]
  }, [storeTerrain, currentLayer, currentDungeon, currentDungeonId, mapSize])

  // 预计算整张地图的 className / icon 扁平数组（仅在地形图变化时重算），
  // 渲染循环中按 y*size+x 直接索引，避免每帧为每个地块创建新对象、调用 switch
  const terrainClassGrid = useMemo<string[]>(() => {
    const grid = new Array<string>(activeMapSize * activeMapSize)
    for (let y = 0; y < activeMapSize; y++) {
      for (let x = 0; x < activeMapSize; x++) {
        const t = terrainMap[y]?.[x] || 'grass'
        grid[y * activeMapSize + x] = TERRAIN_CLASS[t] || TERRAIN_CLASS.grass
      }
    }
    return grid
  }, [terrainMap, activeMapSize])

  const terrainIconGrid = useMemo<(string | null)[]>(() => {
    const grid = new Array<string | null>(activeMapSize * activeMapSize)
    for (let y = 0; y < activeMapSize; y++) {
      for (let x = 0; x < activeMapSize; x++) {
        grid[y * activeMapSize + x] = getTerrainIconAt(x, y, terrainMap[y]?.[x])
      }
    }
    return grid
  }, [terrainMap, activeMapSize])

  // 可移动范围：基于地形的 BFS（受行动力步数限制），只高亮真正可达的格子（经典英雄无敌3行为）
  // 优化：Uint8Array visited + 并行 TypedArray 队列 + 头指针出队，比 Set + shift() 快数倍
  // 低危 #8：依赖整个 selectedHeroData 对象时，任何英雄字段变化（hp/mana/exp/buffs...）
  // 都会让 useMemo 重算 BFS。BFS 只用到 position + actionPoints，改依赖具体字段。
  const selectedHeroId = selectedHeroData?.id
  const selectedHeroPos = selectedHeroData?.position
  const selectedHeroAp = selectedHeroData?.actionPoints
  const movableRange = useMemo(() => {
    const range = new Set<string>()
    if (!selectedHeroId || !selectedHeroPos || selectedHeroAp == null) return range
    const maxSteps = selectedHeroAp
    const sx = selectedHeroPos.x
    const sy = selectedHeroPos.y
    const size = activeMapSize
    const total = size * size
    const visited = new Uint8Array(total)
    const qX = new Int16Array(total)
    const qY = new Int16Array(total)
    const qD = new Int16Array(total)
    let qHead = 0, qTail = 0
    visited[sy * size + sx] = 1
    qX[qTail] = sx; qY[qTail] = sy; qD[qTail] = 0; qTail++
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]]
    while (qHead < qTail) {
      const x = qX[qHead], y = qY[qHead], d = qD[qHead]
      qHead++
      if (d >= maxSteps) continue
      for (let i = 0; i < 4; i++) {
        const nx = x + dirs[i][0]
        const ny = y + dirs[i][1]
        if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue
        const k = ny * size + nx
        if (visited[k]) continue
        if (!isPassable(terrainMap[ny]?.[nx] as any)) continue
        visited[k] = 1
        range.add(`${nx}-${ny}`)
        qX[qTail] = nx; qY[qTail] = ny; qD[qTail] = d + 1; qTail++
      }
    }
    return range
  }, [selectedHeroId, selectedHeroPos, selectedHeroAp, terrainMap, activeMapSize])

  // 当前层的 key（主地图为 'main'，地下城为 dungeonId）
  const layerKey = currentLayer === 'dungeon' ? (currentDungeonId || 'dungeon') : 'main'

  // 计算战争迷雾：
  // - visibleSet：玩家方英雄当前视野（决定实体是否显示）
  // - exploredSet：已探索格子（永久可见地形，不显示迷雾）= 持久化的 exploredTiles ∪ 当前视野
  // 用玩家英雄位置签名做缓存 key，避免 heroes 数组引用变化时重算视野
  const heroPosKey = heroes
    .filter(h => h.factionId === 'player')
    .map(h => `${h.position.x},${h.position.y},${getHeroVisionRange(h)}`)
    .join('|')
  const { visibleSet, exploredSet } = useMemo(() => {
    const visible = new Set<string>()
    heroes.filter(h => h.factionId === 'player').forEach(hero => {
      const viewRange = getHeroVisionRange(hero)
      const viewRangeSq = viewRange * viewRange
      for (let dy = -viewRange; dy <= viewRange; dy++) {
        for (let dx = -viewRange; dx <= viewRange; dx++) {
          // 平方距离比较，避免 Math.sqrt
          if (dx * dx + dy * dy <= viewRangeSq) {
            const newX = hero.position.x + dx
            const newY = hero.position.y + dy
            if (newX >= 0 && newX < activeMapSize && newY >= 0 && newY < activeMapSize) {
              visible.add(`${newX}-${newY}`)
            }
          }
        }
      }
    })
    const explored = new Set<string>(exploredTiles[layerKey] || [])
    visible.forEach(k => explored.add(k))
    return { visibleSet: visible, exploredSet: explored }
  }, [heroPosKey, activeMapSize, exploredTiles, layerKey])

  // fogOfWar 暴露给小地图和地块迷雾判断：已探索的格子不显示迷雾
  const fogOfWar = exploredSet

  // 计算视口范围（只渲染可见地块）
  const visibleRange = useMemo(() => {
    if (containerSize.width === 0 || containerSize.height === 0) {
      // 首帧尚未测得容器尺寸时不要渲染完整 80×80 地图；
      // ResizeObserver 下一帧会给出真实视口，再只渲染可见范围。
      return { minX: 0, maxX: 0, minY: 0, maxY: 0 }
    }
    const padding = 8
    const minX = Math.max(0, Math.floor(-offset.x / TILE_SIZE) - padding)
    const maxX = Math.min(activeMapSize, Math.ceil((containerSize.width - offset.x) / TILE_SIZE) + padding)
    const minY = Math.max(0, Math.floor(-offset.y / TILE_SIZE) - padding)
    const maxY = Math.min(activeMapSize, Math.ceil((containerSize.height - offset.y) / TILE_SIZE) + padding)
    return { minX, maxX, minY, maxY }
  }, [offset, containerSize, activeMapSize])

  useEffect(() => {
    if (!mapRef.current) return
    const updateSize = () => {
      if (mapRef.current) {
        setContainerSize({
          width: mapRef.current.clientWidth,
          height: mapRef.current.clientHeight
        })
      }
    }
    updateSize()
    const observer = new ResizeObserver(updateSize)
    observer.observe(mapRef.current)
    return () => observer.disconnect()
  }, [])

  // 首次定位完成的标记（仅在首次英雄定位后触发 onReady）
  const readyFiredRef = useRef(false)

  // Center on selected hero（英雄选中/移动/进入退出地下城时，锁定英雄在屏幕中心）
  useEffect(() => {
    if (selectedHeroData && mapRef.current) {
      const container = mapRef.current
      const centerX = container.clientWidth / 2
      const centerY = container.clientHeight / 2
      const newOffset = {
        x: centerX - selectedHeroData.position.x * TILE_SIZE,
        y: centerY - selectedHeroData.position.y * TILE_SIZE
      }
      liveOffsetRef.current = newOffset
      setOffset(newOffset)

      // 首次定位完成 → 通知父组件游戏已就绪（在下一帧执行，确保 DOM 渲染完毕）
      if (!readyFiredRef.current) {
        readyFiredRef.current = true
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            onReady?.()
          })
        })
      }
    }
  }, [selectedHero, selectedHeroData?.position.x, selectedHeroData?.position.y, currentLayer, currentDungeonId])

  // Center on target from minimap click
  useEffect(() => {
    if (centerTarget && mapRef.current) {
      const container = mapRef.current
      const centerX = container.clientWidth / 2
      const centerY = container.clientHeight / 2
      const newOffset = {
        x: centerX - centerTarget.x * TILE_SIZE,
        y: centerY - centerTarget.y * TILE_SIZE
      }
      liveOffsetRef.current = newOffset
      setOffset(newOffset)
    }
  }, [centerTarget])

  // 把 mapData 同步给父组件（小地图用）。
  // 拖动期间 offset 每帧变化，但小地图只需要在以下场景刷新：
  //   1) 地形/迷雾/地图尺寸变化（数据真变了）
  //   2) 视口偏移累积超过 8 像素（避免每帧 setState 拖垮父组件），用 rAF 节流
  const lastSyncedOffsetRef = useRef({ x: 0, y: 0 })
  const syncRafRef = useRef<number | null>(null)
  const syncMapData = (force = false) => {
    if (!onMapData) return
    if (syncRafRef.current !== null) return
    syncRafRef.current = requestAnimationFrame(() => {
      syncRafRef.current = null
      const dx = Math.abs(liveOffsetRef.current.x - lastSyncedOffsetRef.current.x)
      const dy = Math.abs(liveOffsetRef.current.y - lastSyncedOffsetRef.current.y)
      if (!force && dx < 8 && dy < 8) return
      lastSyncedOffsetRef.current = { ...liveOffsetRef.current }
      onMapData({
        terrainMap,
        fogOfWar,
        offset: { ...liveOffsetRef.current },
        containerSize,
        mapSize: activeMapSize
      })
    })
  }

  // 地形/迷雾/尺寸变化时立即同步（强制）
  useEffect(() => {
    syncMapData(true)
  }, [terrainMap, fogOfWar, containerSize, activeMapSize])

  // 低危 #6：组件卸载时清理可能残留的拖动 window 监听器 + 取消 rAF。
  // React 18 严格模式下不会重复挂载监听器，但拖动期间路由切换会导致
  // handleMouseDown 注册的 window 监听器在组件销毁后仍然存活（指向已卸载的 ref）。
  useEffect(() => {
    return () => {
      if (activeDragCleanupRef.current) {
        activeDragCleanupRef.current()
        activeDragCleanupRef.current = null
      }
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current)
        rafIdRef.current = null
      }
    }
  }, [])

  // offset 变化时节流同步
  useEffect(() => {
    syncMapData(false)
  }, [offset])

  // 卸载时取消未执行的 rAF
  useEffect(() => {
    return () => {
      if (syncRafRef.current !== null) {
        cancelAnimationFrame(syncRafRef.current)
        syncRafRef.current = null
      }
    }
  }, [])

  // ===== 拖动核心：鼠标 + 触摸统一处理 =====
  // 应用拖动增量（鼠标/触摸共用）
  const applyDrag = (clientX: number, clientY: number) => {
    const dx = clientX - mouseDownPosRef.current.x
    const dy = clientY - mouseDownPosRef.current.y
    if (!hasDraggedRef.current && (Math.abs(dx) > DRAG_THRESHOLD || Math.abs(dy) > DRAG_THRESHOLD)) {
      hasDraggedRef.current = true
    }
    if (!hasDraggedRef.current) return
    const newX = mouseDownOffsetRef.current.x + dx
    const newY = mouseDownOffsetRef.current.y + dy
    liveOffsetRef.current = { x: newX, y: newY }
    if (contentRef.current) {
      contentRef.current.style.transform = `translate(${newX}px, ${newY}px)`
    }
    if (rafIdRef.current === null) {
      rafIdRef.current = requestAnimationFrame(() => {
        rafIdRef.current = null
        setOffset({ ...liveOffsetRef.current })
      })
    }
  }

  const endDrag = () => {
    isDraggingRef.current = false
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current)
      rafIdRef.current = null
    }
    if (hasDraggedRef.current) {
      setOffset({ ...liveOffsetRef.current })
      setTimeout(() => { hasDraggedRef.current = false }, 0)
    }
  }

  // 鼠标拖动
  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return
    e.preventDefault()
    isDraggingRef.current = true
    hasDraggedRef.current = false
    mouseDownPosRef.current = { x: e.clientX, y: e.clientY }
    mouseDownOffsetRef.current = { ...liveOffsetRef.current }
    const onMove = (ev: MouseEvent) => {
      if (!isDraggingRef.current) return
      applyDrag(ev.clientX, ev.clientY)
    }
    const onUp = () => {
      endDrag()
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      activeDragCleanupRef.current = null
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    // 低危 #6：拖动期间组件卸载（如路由切换）会泄漏 window 监听器。
    // 把清理函数存到 ref，由 useEffect 在卸载时调用。
    activeDragCleanupRef.current = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }

  // 触摸拖动（触摸屏）
  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return
    const t = e.touches[0]
    isDraggingRef.current = true
    hasDraggedRef.current = false
    mouseDownPosRef.current = { x: t.clientX, y: t.clientY }
    mouseDownOffsetRef.current = { ...liveOffsetRef.current }
    const onMove = (ev: TouchEvent) => {
      if (!isDraggingRef.current) return
      if (ev.touches.length !== 1) return
      ev.preventDefault() // 阻止页面滚动
      const tt = ev.touches[0]
      applyDrag(tt.clientX, tt.clientY)
    }
    const onEnd = () => {
      endDrag()
      window.removeEventListener('touchmove', onMove)
      window.removeEventListener('touchend', onEnd)
      window.removeEventListener('touchcancel', onEnd)
      activeDragCleanupRef.current = null
    }
    window.addEventListener('touchmove', onMove, { passive: false })
    window.addEventListener('touchend', onEnd)
    window.addEventListener('touchcancel', onEnd)
    // 低危 #6：同 handleMouseDown，记录清理函数以备卸载时调用。
    activeDragCleanupRef.current = () => {
      window.removeEventListener('touchmove', onMove)
      window.removeEventListener('touchend', onEnd)
      window.removeEventListener('touchcancel', onEnd)
    }
  }

  // 统一的点击处理：点击地块/城堡/英雄/怪物/资源/宝箱都走这里
  // 点击物品/敌人 -> 弹出说明框（含战力对比） -> 玩家确认后移动过去
  const handleTileClick = (x: number, y: number) => {
    if (hasDraggedRef.current) return

    // 城堡点击：不依赖选中英雄，无英雄时也能打开城堡详情
    const castle = castles.find(c => c.position.x === x && c.position.y === y)
    if (castle) {
      if (castle.owner === 'player' || castle.factionId === 'player') {
        onCastleClick(castle.id)
        return
      }
      // 敌方城堡：弹出攻城说明框（必须在可移动范围内才允许攻城）
      if (selectedHeroData && movableRange.has(`${x}-${y}`) && selectedHero) {
        setEntityInfo({ entity: castle as any, entityType: 'enemyCastle', position: { x, y } })
      }
      return
    }

    // 以下操作需要选中英雄
    if (!selectedHeroData) return

    const hero = heroes.find(h => h.position.x === x && h.position.y === y)
    if (hero) {
      if (hero.id === selectedHero) {
        onHeroClick(hero.id)
      } else if (hero.factionId === 'player') {
        useGameStore.getState().selectHero(hero.id)
      } else if (movableRange.has(`${x}-${y}`) && selectedHero) {
        // 敌方英雄：弹出攻击说明框
        setEntityInfo({ entity: hero, entityType: 'enemyHero', position: { x, y } })
      }
      return
    }

    const entity = activeEntities.find(e => e.position.x === x && e.position.y === y)
    if (entity) {
      // 资源 / 宝箱 / 怪物：弹出说明框（怪物为战斗类，资源/宝箱为拾取类）
      if (entity.type === 'resource' || entity.type === 'chest' || entity.type === 'monster') {
        if (movableRange.has(`${x}-${y}`) && selectedHero) {
          const entityType = entity.type === 'resource'
            ? 'resource'
            : entity.type === 'chest'
              ? 'chest'
              : 'monster'
          setEntityInfo({ entity, entityType, position: { x, y } })
        }
        return
      }
      // 中立部落：弹出交互面板（攻打/贿赂/升级）
      if (entity.type === 'neutral_tribe') {
        if (movableRange.has(`${x}-${y}`) && selectedHero) {
          setEntityInfo({ entity, entityType: 'neutralTribe', position: { x, y } })
        }
        return
      }
      // 其它实体（传送点、中立城市）：保持原行为，在可移动范围则直接移动
      if (movableRange.has(`${x}-${y}`) && selectedHero) {
        moveHero(selectedHero, { x, y })
        return
      }
      return
    }

    // 普通地块：检查是否在可移动范围
    if (!movableRange.has(`${x}-${y}`)) return
    if (selectedHero) {
      moveHero(selectedHero, { x, y })
    }
  }

  return (
    <div
      ref={mapRef}
      className="w-full h-full overflow-hidden cursor-move relative bg-stone-950"
      style={{ touchAction: 'none' }}
      onMouseDown={handleMouseDown}
      onTouchStart={handleTouchStart}
    >
      {/* 地下城层标识 */}
      {currentDungeon && (
        <div className="absolute top-2 left-1/2 -translate-x-1/2 z-30 bg-black/80 border border-purple-500/50 rounded-full px-4 py-1 text-sm text-purple-200 pointer-events-none flex items-center gap-2">
          <span className="text-purple-400">🕳️</span>
          <span className="font-medieval">{currentDungeon.name}</span>
          <span className="text-xs text-purple-300/70">
            （找到 🌀 出口可返回主地图）
          </span>
        </div>
      )}

      <div
        ref={contentRef}
        className="absolute"
        style={{
          transform: `translate(${offset.x}px, ${offset.y}px)`,
          width: activeMapSize * TILE_SIZE,
          height: activeMapSize * TILE_SIZE,
          willChange: 'transform'
        }}
      >
        {/* Terrain tiles - 只渲染可见范围 */}
        {Array.from({ length: visibleRange.maxY - visibleRange.minY }).map((_, rowIdx) => {
          const y = visibleRange.minY + rowIdx
          return Array.from({ length: visibleRange.maxX - visibleRange.minX }).map((_, colIdx) => {
            const x = visibleRange.minX + colIdx
            // 直接从预计算网格索引，避免每帧创建对象/调用 switch
            const terrainClass = terrainClassGrid[y * activeMapSize + x] || TERRAIN_CLASS.grass
            const terrainIcon = terrainIconGrid[y * activeMapSize + x]
            const isFogged = !fogOfWar.has(`${x}-${y}`)
            const isMovable = movableRange.has(`${x}-${y}`)

            return (
              <div
                key={`${x}-${y}`}
                className={`absolute ${terrainClass}`}
                style={{ left: x * TILE_SIZE, top: y * TILE_SIZE, width: TILE_SIZE, height: TILE_SIZE }}
                onClick={() => handleTileClick(x, y)}
              >
                {terrainIcon && (
                  <div className="absolute inset-0 flex items-center justify-center text-xl opacity-60">
                    {terrainIcon}
                  </div>
                )}
                {isMovable && !isFogged && (
                  <div className="absolute inset-0 bg-emerald-400/35 border-2 border-emerald-300/70 pointer-events-none" />
                )}
                {isFogged && (
                  <div className="absolute inset-0 bg-black/55 pointer-events-none" />
                )}
              </div>
            )
          })
        })}

        {/* 玩家当前视野内的 AI 行军轨迹；未侦察到的路径不会泄露。 */}
        {currentLayer === 'main' && factions
          .filter(faction => !faction.isPlayer)
          .flatMap(faction => (faction.ai?.operations || [])
            .filter(operation => operation.stage !== 'complete')
            .flatMap(operation => {
              const path = (operation.path || []).slice(-12)
              return path.map((position, index) => ({
                id: `${operation.id}_${index}_${position.x}_${position.y}`,
                factionId: faction.id,
                position,
                isLatest: index === path.length - 1,
                stage: operation.stage
              }))
            }))
          .filter(point => visibleSet.has(`${point.position.x}-${point.position.y}`))
          .map(point => (
            <div
              key={point.id}
              className={`absolute z-[6] flex items-center justify-center pointer-events-none ${
                point.factionId === 'enemy_1' ? 'text-red-300' : 'text-purple-300'
              }`}
              style={{
                left: point.position.x * TILE_SIZE,
                top: point.position.y * TILE_SIZE,
                width: TILE_SIZE,
                height: TILE_SIZE
              }}
              title={`AI ${point.stage}`}
            >
              <span className={`${point.isLatest ? 'text-lg animate-pulse' : 'text-base opacity-60'} drop-shadow-md`}>
                {point.isLatest ? '➤' : '•'}
              </span>
            </div>
          ))}

        {/* Castles - 玩家自己的城堡始终可见；敌方城堡仅在当前视野内显示 */}
        {currentLayer === 'main' && castles.map(castle => {
          const isPlayerCastle = castle.owner === 'player' || castle.factionId === 'player'
          const isVisible = isPlayerCastle || visibleSet.has(`${castle.position.x}-${castle.position.y}`)
          if (!isVisible) return null

          return (
            <div
              key={castle.id}
              className="absolute flex items-center justify-center cursor-pointer hover:scale-110 transition-transform z-10"
              style={{
                left: castle.position.x * TILE_SIZE,
                top: castle.position.y * TILE_SIZE,
                width: TILE_SIZE,
                height: TILE_SIZE
              }}
              onClick={(e) => {
                e.stopPropagation()
                handleTileClick(castle.position.x, castle.position.y)
              }}
            >
              <div className={`text-3xl drop-shadow-lg ${isPlayerCastle ? '' : 'opacity-90'}`}>🏰</div>
              {!isPlayerCastle && (
                <div className="absolute -bottom-1 left-1/2 -translate-x-1/2 bg-red-700/90 rounded-full px-1 text-[10px] text-white font-bold pointer-events-none whitespace-nowrap">
                  敌
                </div>
              )}
            </div>
          )
        })}

        {/* Heroes - 仅在当前视野内显示（敌方英雄离开视野后消失） */}
        {heroes.map(hero => {
          const isVisible = visibleSet.has(`${hero.position.x}-${hero.position.y}`)
          if (!isVisible) return null
          return (
            <div
              key={hero.id}
              className={`absolute flex items-center justify-center cursor-pointer transition-all ${
                hero.id === selectedHero ? 'z-20' : 'z-10'
              }`}
              style={{
                left: hero.position.x * TILE_SIZE,
                top: hero.position.y * TILE_SIZE,
                width: TILE_SIZE,
                height: TILE_SIZE
              }}
              onClick={(e) => {
                e.stopPropagation()
                handleTileClick(hero.position.x, hero.position.y)
              }}
            >
              <div className={`w-10 h-10 rounded-full flex items-center justify-center ${
                hero.id === selectedHero
                  ? 'bg-gradient-to-br from-yellow-400 to-amber-600 hero-glow'
                  : 'bg-gradient-to-br from-blue-400 to-blue-600'
              }`}>
                <span className="text-2xl">👤</span>
              </div>
            </div>
          )
        })}

        {/* Map entities（含传送点 teleport）- 仅在当前视野内显示 */}
        {activeEntities.map(entity => {
          const isVisible = visibleSet.has(`${entity.position.x}-${entity.position.y}`)
          if (!isVisible) return null
          let icon = ''
          let isBoss = false
          if (entity.type === 'resource') {
            icon = RESOURCE_ICONS[entity.data.resourceType]
          } else if (entity.type === 'monster') {
            const cfg = UNIT_CONFIGS[entity.data.unitType]
            icon = cfg?.icon || '👹'
            isBoss = !!cfg?.isBoss || !!entity.data.isBoss
          } else if (entity.type === 'neutral_city') {
            icon = '🏛️'
          } else if (entity.type === 'neutral_tribe') {
            // 中立部落：根据归属显示不同图标颜色（旗帜背景）
            icon = entity.data.ownerFactionId === 'player'
              ? '🏕️'
              : entity.data.ownerFactionId
                ? '🛖'
                : '⛺'
          } else if (entity.type === 'chest') {
            icon = '📦'
          } else if (entity.type === 'teleport') {
            icon = entity.data.isExit ? '🌀' : '🌪️'
          }
          return (
            <div
              key={entity.id}
              className="absolute flex items-center justify-center cursor-pointer hover:scale-110 transition-transform z-10"
              style={{
                left: entity.position.x * TILE_SIZE,
                top: entity.position.y * TILE_SIZE,
                width: TILE_SIZE,
                height: TILE_SIZE
              }}
              onClick={(e) => {
                e.stopPropagation()
                handleTileClick(entity.position.x, entity.position.y)
              }}
            >
              <div className={`drop-shadow pointer-events-none ${isBoss ? 'text-4xl animate-pulse' : 'text-2xl'}`}>{icon}</div>
              {entity.type === 'monster' && !isBoss && (
                <div className="absolute -bottom-1 -right-1 bg-red-600 rounded-full px-1 text-xs text-white font-bold pointer-events-none">
                  {entity.data.count}
                </div>
              )}
              {entity.type === 'teleport' && (
                <div className={`absolute -bottom-1 left-1/2 -translate-x-1/2 bg-purple-700/90 rounded-full px-1 text-[10px] text-white font-bold pointer-events-none whitespace-nowrap`}>
                  {entity.data.isExit ? '出口' : '传送'}
                </div>
              )}
              {entity.type === 'neutral_tribe' && (
                <div className={`absolute -bottom-1 left-1/2 -translate-x-1/2 rounded-full px-1 text-[10px] text-white font-bold pointer-events-none whitespace-nowrap ${
                  entity.data.ownerFactionId === 'player'
                    ? 'bg-blue-700/90'
                    : entity.data.ownerFactionId === 'enemy_1'
                      ? 'bg-red-700/90'
                      : entity.data.ownerFactionId === 'enemy_2'
                        ? 'bg-purple-700/90'
                        : 'bg-amber-700/90'
                }`}>
                  Lv.{entity.data.level}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* 点击物品/敌人时弹出的说明框（含战力对比，确认后移动过去拾取/攻击） */}
      {entityInfo && selectedHero && entityInfo.entityType !== 'neutralTribe' && (
        <MapEntityInfo
          entity={entityInfo.entity}
          entityType={entityInfo.entityType}
          heroId={selectedHero}
          onConfirm={() => {
            moveHero(selectedHero, entityInfo.position)
            setEntityInfo(null)
          }}
          onClose={() => setEntityInfo(null)}
        />
      )}
      {/* 中立部落交互面板（攻打/贿赂/升级） */}
      {entityInfo && selectedHero && entityInfo.entityType === 'neutralTribe' && (
        <NeutralTribePanel
          entity={entityInfo.entity as MapEntity}
          heroId={selectedHero}
          onAttack={() => {
            const tribeEntity = entityInfo.entity as MapEntity
            useGameStore.getState().setCurrentBattleEntityId(tribeEntity.id)
            useGameStore.getState().setGamePhase('battle')
            setEntityInfo(null)
          }}
          onClose={() => setEntityInfo(null)}
        />
      )}
    </div>
  )
}
