import { useGameStore, calculateHeroPower, calculateMonsterPower } from '../../stores/gameStore'
import { ChevronDown, ChevronUp, User, Scroll, Handshake, Castle, MapPin } from 'lucide-react'
import { useState } from 'react'
import { Minimap } from './Minimap'

interface HeroPanelProps {
  onTaskClick: () => void
  onDiplomacyClick: () => void
  mapData?: any
  onCenterMap?: (x: number, y: number) => void
  onCastleOpen?: (castleId: string) => void
  onHeroOpen?: (heroId: string) => void
}

export function HeroPanel({ onTaskClick, onDiplomacyClick, mapData, onCenterMap, onCastleOpen, onHeroOpen }: HeroPanelProps) {
  // 用细粒度 selector，避免无关字段（resources/logs 等）变化触发本组件重渲染
  const heroes = useGameStore(s => s.heroes)
  const selectedHero = useGameStore(s => s.selectedHero)
  const selectHero = useGameStore(s => s.selectHero)
  const endTurn = useGameStore(s => s.endTurn)
  const aiTurnActive = useGameStore(s => s.aiTurnActive)
  const castles = useGameStore(s => s.castles)
  const [expandedHero, setExpandedHero] = useState<string | null>(null)
  const [castlesExpanded, setCastlesExpanded] = useState(true)
  const [heroesExpanded, setHeroesExpanded] = useState(true)

  // 右侧栏只显示玩家方英雄，不显示也不能控制其他势力的英雄
  const playerHeroes = heroes.filter(h => h.factionId === 'player')
  // 玩家方所有城堡（owner 或 factionId 为 player）
  const playerCastles = castles.filter(c => c.owner === 'player' || c.factionId === 'player')

  // 玩家势力总战力 = 所有英雄战力 + 所有城堡驻军战力
  const playerFactionPower = playerHeroes.reduce((sum, h) => sum + calculateHeroPower(h), 0)
    + playerCastles.reduce((sum, c) => {
      return sum + c.garrison.slots.reduce((s, slot) => s + calculateMonsterPower(slot.unitType, slot.count), 0)
    }, 0)

  // 跳转到地图位置（小地图/城堡/英雄复用）
  const jumpTo = (x: number, y: number) => {
    onCenterMap?.(x, y)
  }
  const handleMinimapCenter = (x: number, y: number) => {
    jumpTo(x, y)
  }

  return (
    <div className="w-56 bg-gradient-to-b from-stone-900 to-medieval-dark border-l-2 border-medieval-gold flex flex-col">
      {/* Minimap at the top */}
      {mapData && (
        <div className="p-2 border-b border-medieval-gold/30 flex justify-center">
          <Minimap
            terrainMap={mapData.terrainMap}
            mapSize={mapData.mapSize || 80}
            tileSize={40}
            heroes={heroes}
            castles={castles}
            fogOfWar={mapData.fogOfWar}
            mapOffset={mapData.offset}
            containerWidth={mapData.containerSize?.width || 0}
            containerHeight={mapData.containerSize?.height || 0}
            onCenterOn={handleMinimapCenter}
            selectedHero={selectedHero}
          />
        </div>
      )}

      {/* 城堡列表默认展开，可手动折叠。 */}
      <div className="p-2 border-b border-medieval-gold/30">
        <button
          type="button"
          onClick={() => setCastlesExpanded(expanded => !expanded)}
          aria-expanded={castlesExpanded}
          className={`flex w-full cursor-pointer items-center gap-1.5 hover:text-medieval-gold ${castlesExpanded ? 'mb-1.5' : ''}`}
        >
          <Castle className="w-3.5 h-3.5 text-medieval-gold" />
          <h3 className="text-medieval-gold font-medieval text-xs">城堡</h3>
          <span className="ml-auto text-[10px] text-medieval-parchment/60">{playerCastles.length}</span>
          {castlesExpanded
            ? <ChevronUp className="h-3.5 w-3.5 text-medieval-gold" />
            : <ChevronDown className="h-3.5 w-3.5 text-medieval-gold" />}
        </button>
        {castlesExpanded && playerCastles.length === 0 ? (
          <div className="text-[10px] text-medieval-parchment/50 text-center py-1">暂无城堡</div>
        ) : castlesExpanded ? (
          <div className="space-y-1 max-h-32 overflow-y-auto">
            {playerCastles.map(castle => {
              const wallPercent = castle.maxWallHp > 0 ? (castle.wallHp / castle.maxWallHp) * 100 : 0
              return (
                <div
                  key={castle.id}
                  onClick={() => onCastleOpen?.(castle.id)}
                  className="group flex items-center gap-2 p-1.5 rounded cursor-pointer bg-stone-800/40 hover:bg-medieval-gold/15 border border-stone-700 hover:border-medieval-gold/50 transition-all"
                  title={`打开 ${castle.name} 详情`}
                >
                  <div
                    className="w-8 h-8 flex-shrink-0 rounded bg-gradient-to-br from-stone-600 to-stone-800 border border-medieval-gold/40 flex items-center justify-center group-hover:scale-105 transition-transform"
                    onClick={(event) => {
                      event.stopPropagation()
                      jumpTo(castle.position.x, castle.position.y)
                    }}
                    title={`定位到 ${castle.name}`}
                  >
                    <Castle className="w-4 h-4 text-medieval-gold" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex min-w-0 items-center gap-1">
                      <div className="min-w-0 flex-1 truncate text-[11px] font-bold text-medieval-parchment">{castle.name}</div>
                      <span className="flex-shrink-0 font-mono text-[9px] text-medieval-parchment/55">
                        ({castle.position.x},{castle.position.y})
                      </span>
                    </div>
                    {/* 城墙血量条 */}
                    <div className="flex items-center gap-1 mt-0.5">
                      <div className="flex-1 h-1 bg-black/50 rounded overflow-hidden">
                        <div
                          className={`h-full rounded transition-all ${
                            wallPercent > 60 ? 'bg-green-500'
                            : wallPercent > 30 ? 'bg-yellow-500'
                            : 'bg-red-500'
                          }`}
                          style={{ width: `${wallPercent}%` }}
                        />
                      </div>
                      <span className="text-[9px] text-medieval-parchment/75 flex-shrink-0 tabular-nums">
                        {castle.wallHp}/{castle.maxWallHp}
                      </span>
                    </div>
                  </div>
                  <MapPin className="w-3 h-3 text-medieval-parchment/40 group-hover:text-medieval-gold transition-colors flex-shrink-0" />
                </div>
              )
            })}
          </div>
        ) : null}
      </div>

      <div className="border-b border-medieval-gold/30 p-3">
        <button
          type="button"
          onClick={() => setHeroesExpanded(expanded => !expanded)}
          aria-expanded={heroesExpanded}
          className="flex w-full cursor-pointer items-center justify-between"
        >
          <div className="flex items-center gap-1.5">
            <h3 className="text-medieval-gold font-medieval text-lg">英雄</h3>
            <span className="text-[10px] text-medieval-parchment/60">{playerHeroes.length}</span>
            {heroesExpanded
              ? <ChevronUp className="h-4 w-4 text-medieval-gold" />
              : <ChevronDown className="h-4 w-4 text-medieval-gold" />}
          </div>
          <div className="text-right">
            <div className="text-[9px] text-medieval-parchment/60">势力总战力</div>
            <div className="text-sm text-yellow-400 font-bold tabular-nums">{playerFactionPower}</div>
          </div>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-2">
        {heroesExpanded && playerHeroes.length === 0 && (
          <div className="text-center text-xs text-medieval-parchment/40 py-8">
            暂无英雄
          </div>
        )}
        {heroesExpanded && playerHeroes.map(hero => {
          const isExpanded = expandedHero === hero.id
          const isSelected = selectedHero === hero.id

          return (
            <div
              key={hero.id}
              className={`rounded-lg border-2 transition-all ${
                isSelected
                  ? 'border-medieval-gold bg-medieval-gold/10'
                  : 'border-stone-700 bg-stone-800/50'
              }`}
            >
              {/* Hero header */}
              <div
                className="p-3 cursor-pointer flex items-center gap-3"
                onClick={() => {
                  selectHero(hero.id)
                  onHeroOpen?.(hero.id)
                }}
              >
                {/* Hero avatar - 单独点击跳到英雄地图位置 */}
                <div
                  className="w-12 h-12 rounded-full bg-gradient-to-br from-medieval-gold to-amber-700 flex items-center justify-center hero-glow hover:ring-2 hover:ring-medieval-gold/80 transition-all relative group/avatar"
                  onClick={(e) => {
                    e.stopPropagation()
                    selectHero(hero.id)
                    jumpTo(hero.position.x, hero.position.y)
                  }}
                  title={`点击跳到 ${hero.name} 的位置`}
                >
                  <User className="w-7 h-7 text-medieval-dark" />
                  <MapPin className="w-3 h-3 text-medieval-dark absolute -bottom-0.5 -right-0.5 bg-medieval-gold rounded-full p-0.5 box-content opacity-0 group-hover/avatar:opacity-100 transition-opacity" />
                </div>

                {/* Hero info */}
                <div className="flex-1">
                  <div className="text-medieval-parchment font-bold">{hero.name}</div>
                  <div className="text-xs text-medieval-parchment/85">
                    Lv.{hero.level} · 战斗力 <span className="text-yellow-400 font-bold">{calculateHeroPower(hero)}</span>
                  </div>
                </div>

                {/* Expand icon */}
                <button
                  type="button"
                  className="p-1 rounded hover:bg-medieval-gold/15"
                  onClick={(event) => {
                    event.stopPropagation()
                    setExpandedHero(isExpanded ? null : hero.id)
                  }}
                  aria-label={isExpanded ? '收起英雄状态' : '展开英雄状态'}
                >
                  {isExpanded ? (
                    <ChevronUp className="w-5 h-5 text-medieval-gold" />
                  ) : (
                    <ChevronDown className="w-5 h-5 text-medieval-gold" />
                  )}
                </button>
              </div>

              {/* Expanded details */}
              {isExpanded && (
                <div className="px-3 pb-3 space-y-2 border-t border-medieval-gold/20 pt-2">
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="text-medieval-parchment/85">
                      攻击: <span className="text-red-400 font-bold">{hero.attributes.attack}</span>
                    </div>
                    <div className="text-medieval-parchment/85">
                      防御: <span className="text-blue-400 font-bold">{hero.attributes.defense}</span>
                    </div>
                    <div className="text-medieval-parchment/85">
                      法力: <span className="text-purple-400 font-bold">{hero.attributes.mana}</span>
                    </div>
                    <div className="text-medieval-parchment/85">
                      知识: <span className="text-green-400 font-bold">{hero.attributes.knowledge}</span>
                    </div>
                  </div>

                  <div className="text-xs text-medieval-parchment/85">
                    行动力: <span className="text-yellow-400 font-bold">{hero.actionPoints}/{hero.maxActionPoints}</span>
                  </div>

                  <div className="text-xs text-medieval-parchment/85">
                    军队: {hero.army.slots.length} 个单位
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* 底部按钮区域 */}
      <div className="border-t border-medieval-gold/30 p-3 space-y-2">
        {/* 任务和外交按钮同一行 */}
        <div className="flex gap-2">
          <button
            onClick={onTaskClick}
            className="medieval-button flex-1 flex items-center justify-center gap-1 py-2 text-sm"
          >
            <Scroll className="w-4 h-4" />
            任务
          </button>
          <button
            onClick={onDiplomacyClick}
            className="medieval-button flex-1 flex items-center justify-center gap-1 py-2 text-sm"
          >
            <Handshake className="w-4 h-4" />
            外交
          </button>
        </div>

        {/* 结束按钮 */}
        <button
          onClick={endTurn}
          disabled={aiTurnActive}
          className={`medieval-button w-full py-3 text-lg font-medieval ${aiTurnActive ? 'opacity-50 cursor-not-allowed' : ''}`}
        >
          {aiTurnActive ? '敌方行动中...' : '结束'}
        </button>
      </div>
    </div>
  )
}
