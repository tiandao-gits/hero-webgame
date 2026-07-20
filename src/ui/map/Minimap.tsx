import { useRef, useEffect, useMemo } from 'react'
import { Hero, Castle } from '../../types/game'

type TerrainType = 'grass' | 'forest' | 'mountain' | 'road' | 'water' | 'stone' | 'valley' | 'cave' | 'crypt' | 'desert' | 'snow'

interface MinimapProps {
  terrainMap: TerrainType[][]
  mapSize: number
  tileSize: number
  heroes: Hero[]
  castles: Castle[]
  fogOfWar: Set<string>
  mapOffset: { x: number; y: number }
  containerWidth: number
  containerHeight: number
  onCenterOn: (x: number, y: number) => void
  selectedHero?: string | null
}

const TERRAIN_COLORS: Record<TerrainType, string> = {
  grass: '#4a7c3f',
  forest: '#1a4d1a',
  mountain: '#555555',
  road: '#7a5c2e',
  water: '#1a3a5c',
  stone: '#666666',
  valley: '#2d5a2d',
  cave: '#3a2e2a',
  crypt: '#3d2b4a',
  desert: '#d4a85a',
  snow: '#d8dde2'
}

export function Minimap({
  terrainMap,
  mapSize,
  tileSize,
  heroes,
  castles,
  fogOfWar,
  mapOffset,
  containerWidth,
  containerHeight,
  onCenterOn,
  selectedHero
}: MinimapProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const minimapPixelSize = 180
  const scale = minimapPixelSize / mapSize

  // 中危 #9：地形 + 战争迷雾 + 城堡属于"几乎不变"的静态层，
  // 拖动主地图时只需更新视口框；原实现每次重绘约 mapSize*mapSize*2 ≈ 12800 次
  // fillRect，明显掉帧。把静态层缓存到 offscreen canvas，
  // 每帧只需 drawImage + 几十个英雄/视口绘制即可。
  // 仅当 terrainMap / mapSize / scale / fogOfWar / castles 真正变化时才重画静态层。
  const staticLayerRef = useRef<HTMLCanvasElement | null>(null)
  const staticSignatureRef = useRef<string>('')

  const staticSignature = useMemo(() => {
    const castleSig = castles.map(c => `${c.id}:${c.owner}:${c.position.x},${c.position.y}`).join('|')
    return `${mapSize}:${scale}:${terrainMap.length}:${fogOfWar.size}:${castleSig}`
  }, [mapSize, scale, terrainMap, fogOfWar, castles])

  useEffect(() => {
    if (staticSignatureRef.current === staticSignature && staticLayerRef.current) return
    staticSignatureRef.current = staticSignature

    let offscreen = staticLayerRef.current
    if (!offscreen) {
      offscreen = document.createElement('canvas')
      offscreen.width = minimapPixelSize
      offscreen.height = minimapPixelSize
      staticLayerRef.current = offscreen
    }
    const sctx = offscreen.getContext('2d')
    if (!sctx) return

    sctx.clearRect(0, 0, minimapPixelSize, minimapPixelSize)

    // Draw terrain
    for (let y = 0; y < mapSize; y++) {
      for (let x = 0; x < mapSize; x++) {
        const terrain = terrainMap[y]?.[x] || 'grass'
        sctx.fillStyle = TERRAIN_COLORS[terrain]
        sctx.fillRect(x * scale, y * scale, Math.ceil(scale), Math.ceil(scale))
      }
    }

    // Fog of war overlay
    sctx.fillStyle = 'rgba(0, 0, 0, 0.65)'
    for (let y = 0; y < mapSize; y++) {
      for (let x = 0; x < mapSize; x++) {
        if (!fogOfWar.has(`${x}-${y}`)) {
          sctx.fillRect(x * scale, y * scale, Math.ceil(scale), Math.ceil(scale))
        }
      }
    }

    // Castles
    castles.forEach(castle => {
      if (fogOfWar.has(`${castle.position.x}-${castle.position.y}`)) {
        sctx.fillStyle = castle.owner === 'player' ? '#ffd700' : castle.owner === 'enemy' ? '#ff4444' : '#aaaaaa'
        const cx = castle.position.x * scale
        const cy = castle.position.y * scale
        sctx.fillRect(cx - 2, cy - 2, 5, 5)
      }
    })
  }, [staticSignature, mapSize, scale, terrainMap, fogOfWar, castles, minimapPixelSize])

  // 动态层：每帧重绘。把缓存的静态层贴回主 canvas，再叠加英雄 + 视口框。
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    ctx.clearRect(0, 0, minimapPixelSize, minimapPixelSize)

    // 贴入静态层
    if (staticLayerRef.current) {
      ctx.drawImage(staticLayerRef.current, 0, 0)
    }

    // Heroes
    heroes.forEach(hero => {
      if (fogOfWar.has(`${hero.position.x}-${hero.position.y}`)) {
        const hx = hero.position.x * scale
        const hy = hero.position.y * scale
        ctx.beginPath()
        ctx.arc(hx, hy, 2, 0, Math.PI * 2)
        ctx.fillStyle = hero.id === selectedHero ? '#ffff00' : '#00aaff'
        ctx.fill()
      }
    })

    // Viewport rectangle
    if (containerWidth > 0 && containerHeight > 0) {
      const vpX = (-mapOffset.x / tileSize) * scale
      const vpY = (-mapOffset.y / tileSize) * scale
      const vpW = (containerWidth / tileSize) * scale
      const vpH = (containerHeight / tileSize) * scale

      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = 1.5
      ctx.strokeRect(vpX, vpY, vpW, vpH)
    }
  }, [heroes, selectedHero, mapOffset, tileSize, containerWidth, containerHeight, scale, minimapPixelSize, fogOfWar, staticSignature])

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const clickX = e.clientX - rect.left
    const clickY = e.clientY - rect.top
    const mapX = Math.floor(clickX / scale)
    const mapY = Math.floor(clickY / scale)
    onCenterOn(mapX, mapY)
  }

  return (
    <div
      className="relative border-2 border-medieval-gold/60 bg-black cursor-pointer"
      style={{ width: minimapPixelSize, height: minimapPixelSize }}
      onClick={handleClick}
      onMouseDown={e => e.stopPropagation()}
    >
      <canvas
        ref={canvasRef}
        width={minimapPixelSize}
        height={minimapPixelSize}
        className="block"
      />
      <div className="absolute top-0 left-0 right-0 text-center text-xs text-medieval-gold/80 bg-black/50 py-0.5 pointer-events-none font-medieval tracking-wider">
        小地图
      </div>
    </div>
  )
}
