import { useEffect, useRef, useState, useMemo } from 'react'
import { useBattleStore, GRID_WIDTH, GRID_HEIGHT } from '../../stores/battleStore'
import { UNIT_CONFIGS, getAttackRange, getAttackRangeClass, getUnitUpgradeLevel } from '../../game/config/units'

const CELL_SIZE = 56
const DRAG_THRESHOLD = 4

// 棋盘像素尺寸
const BOARD_W = GRID_WIDTH * CELL_SIZE
const BOARD_H = GRID_HEIGHT * CELL_SIZE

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
  rock: '🪨', tree: '🌲', bush: '🌿', stump: '🪵', log: '🪵',
  stalagmite: '🗿', crystal: '💎', bones: '🦴', pillar: '🏛️', web: '🕸️'
}

export function BattleGrid() {
  // 细粒度 selector，避免无关字段（logs 等）变化触发重渲染
  const units = useBattleStore(s => s.units)
  const selectedUnit = useBattleStore(s => s.selectedUnit)
  const movableTiles = useBattleStore(s => s.movableTiles)
  const attackRangeTiles = useBattleStore(s => s.attackRangeTiles)
  const attackableTargetIds = useBattleStore(s => s.attackableTargetIds)
  const aiThinking = useBattleStore(s => s.aiThinking)
  const battlePhase = useBattleStore(s => s.battlePhase)
  const actionMode = useBattleStore(s => s.actionMode)
  const moveUnit = useBattleStore(s => s.moveUnit)
  const attackUnit = useBattleStore(s => s.attackUnit)
  const selectUnit = useBattleStore(s => s.selectUnit)
  const setActionMode = useBattleStore(s => s.setActionMode)
  const battleType = useBattleStore(s => s.battleType)
  const region = useBattleStore(s => s.region)
  const isUnderground = region === 'cave' || region === 'crypt'
  const obstacles = useBattleStore(s => s.obstacles)
  const siegeStructures = useBattleStore(s => s.siegeStructures)
  const attackableStructureIds = useBattleStore(s => s.attackableStructureIds)
  const attackSiegeStructure = useBattleStore(s => s.attackSiegeStructure)
  const pendingActiveSkill = useBattleStore(s => s.pendingActiveSkill)
  const castActiveSkill = useBattleStore(s => s.castActiveSkill)
  const cancelActiveSkillTargeting = useBattleStore(s => s.cancelActiveSkillTargeting)

  // 拖动相关
  const viewportRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const isDraggingRef = useRef(false)
  const hasDraggedRef = useRef(false)
  const downPosRef = useRef({ x: 0, y: 0 })
  const downOffsetRef = useRef({ x: 0, y: 0 })
  const liveOffsetRef = useRef({ x: 0, y: 0 })
  const rafIdRef = useRef<number | null>(null)
  // 低危 #6：跟踪当前拖动注册的 window 监听器清理函数。
  // 拖动正常结束时会清空（onUp/onEnd 内置 null），组件卸载时由 useEffect 兜底调用。
  const activeDragCleanupRef = useRef<(() => void) | null>(null)
  const [offset, setOffset] = useState({ x: 0, y: 0 })

  const currentUnit = units.find(u => u.id === selectedUnit)
  const isPlayerTurn = currentUnit?.side === 'player' && battlePhase === 'combat' && !aiThinking

  // 三个 Set 记忆化：依赖变化才重建，避免每次渲染 new Set
  const movableSet = useMemo(() => new Set(movableTiles.map(t => `${t.x}-${t.y}`)), [movableTiles])
  const attackRangeSet = useMemo(() => new Set(attackRangeTiles.map(t => `${t.x}-${t.y}`)), [attackRangeTiles])
  const attackableSet = useMemo(() => new Set(attackableTargetIds), [attackableTargetIds])
  // 预计算敌方单位位置 Map（O(1) 查找），渲染循环中判断格子是否有敌人
  const enemyPosSet = useMemo(() => {
    const s = new Set<string>()
    units.forEach(u => {
      if (u.side !== currentUnit?.side) s.add(`${u.position.x}-${u.position.y}`)
    })
    return s
  }, [units, currentUnit?.side])

  // 根据行动模式决定显示哪些高亮
  // 'auto' = 同时显示移动(绿)+攻击范围(红) ；'move' = 仅绿色；'attack' = 仅红色
  const showMove = isPlayerTurn && (actionMode === 'auto' || actionMode === 'move')
  const showAttack = isPlayerTurn && (actionMode === 'auto' || actionMode === 'attack')

  // 将棋盘/单位居中：优先把当前行动单位置于视口中心（保证单位始终可见）
  const centerOn = (px: number, py: number) => {
    const vp = viewportRef.current
    if (!vp) return
    const vx = vp.clientWidth
    const vy = vp.clientHeight
    let newX = vx / 2 - px
    let newY = vy / 2 - py
    // 限制：棋盘小于视口时居中；大于视口时允许平移但不超出
    if (vx >= BOARD_W) newX = (vx - BOARD_W) / 2
    else newX = Math.min(0, Math.max(vx - BOARD_W, newX))
    if (vy >= BOARD_H) newY = (vy - BOARD_H) / 2
    else newY = Math.min(0, Math.max(vy - BOARD_H, newY))
    liveOffsetRef.current = { x: newX, y: newY }
    setOffset({ x: newX, y: newY })
  }

  // 初始居中到当前单位
  useEffect(() => {
    const u = units.find(x => x.id === selectedUnit)
    if (u) {
      centerOn(u.position.x * CELL_SIZE + CELL_SIZE / 2, u.position.y * CELL_SIZE + CELL_SIZE / 2)
    } else {
      centerOn(BOARD_W / 2, BOARD_H / 2)
    }
  }, [])

  // 当前行动单位变化时，自动把镜头移到该单位（保证操作单位始终可见）
  useEffect(() => {
    if (!currentUnit) return
    centerOn(currentUnit.position.x * CELL_SIZE + CELL_SIZE / 2, currentUnit.position.y * CELL_SIZE + CELL_SIZE / 2)
  }, [selectedUnit, currentUnit?.position.x, currentUnit?.position.y])

  // 窗口尺寸变化时重新居中（清理监听器避免泄漏）
  useEffect(() => {
    const handleResize = () => {
      const u = useBattleStore.getState().units.find(x => x.id === useBattleStore.getState().selectedUnit)
      if (u) {
        centerOn(u.position.x * CELL_SIZE + CELL_SIZE / 2, u.position.y * CELL_SIZE + CELL_SIZE / 2)
      }
    }
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  // 低危 #6：组件卸载时清理可能残留的拖动 window 监听器 + 取消 rAF。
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

  // 同步 offset 到 DOM（拖动以外的情况）
  useEffect(() => {
    if (contentRef.current) {
      contentRef.current.style.transform = `translate(${offset.x}px, ${offset.y}px)`
    }
  }, [offset])

  // ESC 键取消主动技能目标选择
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && useBattleStore.getState().pendingActiveSkill) {
        cancelActiveSkillTargeting()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [cancelActiveSkillTargeting])

  const applyOffset = (x: number, y: number) => {
    liveOffsetRef.current = { x, y }
    if (contentRef.current) {
      contentRef.current.style.transform = `translate(${x}px, ${y}px)`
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

  const startDrag = (clientX: number, clientY: number) => {
    isDraggingRef.current = true
    hasDraggedRef.current = false
    downPosRef.current = { x: clientX, y: clientY }
    downOffsetRef.current = { ...liveOffsetRef.current }
  }

  const moveDrag = (clientX: number, clientY: number) => {
    if (!isDraggingRef.current) return
    const dx = clientX - downPosRef.current.x
    const dy = clientY - downPosRef.current.y
    if (!hasDraggedRef.current && (Math.abs(dx) > DRAG_THRESHOLD || Math.abs(dy) > DRAG_THRESHOLD)) {
      hasDraggedRef.current = true
    }
    if (!hasDraggedRef.current) return
    applyOffset(downOffsetRef.current.x + dx, downOffsetRef.current.y + dy)
  }

  // 鼠标拖动
  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return
    e.preventDefault()
    startDrag(e.clientX, e.clientY)
    const onMove = (ev: MouseEvent) => moveDrag(ev.clientX, ev.clientY)
    const onUp = () => {
      endDrag()
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      activeDragCleanupRef.current = null
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    // 低危 #6：拖动期间组件卸载（如战斗结束路由切换）会泄漏 window 监听器。
    activeDragCleanupRef.current = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }

  // 触摸拖动（触摸屏）
  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return
    const t = e.touches[0]
    startDrag(t.clientX, t.clientY)
    const onMove = (ev: TouchEvent) => {
      if (ev.touches.length !== 1) return
      ev.preventDefault()
      const tt = ev.touches[0]
      moveDrag(tt.clientX, tt.clientY)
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

  const handleCellClick = (x: number, y: number) => {
    if (hasDraggedRef.current) return
    if (!isPlayerTurn || !currentUnit) return

    // 0. 主动技能目标选择优先：点击合法目标 → 释放；点击其他位置 → 取消
    const pending = useBattleStore.getState().pendingActiveSkill
    if (pending) {
      const targetUnit = units.find(u => u.position.x === x && u.position.y === y)
      if (targetUnit && pending.validTargetIds.includes(targetUnit.id)) {
        castActiveSkill(pending.casterId, pending.skillId, targetUnit.id)
      } else {
        cancelActiveSkillTargeting()
      }
      return
    }

    const targetUnit = units.find(u => u.position.x === x && u.position.y === y)

    // 1. 点到敌方单位且在攻击范围内 → 攻击（必须未攻击过）
    if (targetUnit && targetUnit.side !== currentUnit.side && attackableSet.has(targetUnit.id) && !currentUnit.hasAttacked) {
      attackUnit(currentUnit.id, targetUnit.id)
      return
    }
    // 2. 点到空格子且在可移动范围内 → 移动（必须未移动过且未攻击过）
    if (!targetUnit && movableSet.has(`${x}-${y}`) && !currentUnit.hasMoved && !currentUnit.hasAttacked) {
      moveUnit(currentUnit.id, { x, y })
      return
    }
    // 3. 点到友方单位 → 切换选中
    if (targetUnit && targetUnit.side === currentUnit.side) {
      selectUnit(targetUnit.id)
    }
  }

  const canAct = isPlayerTurn && currentUnit && (!currentUnit.hasMoved || !currentUnit.hasAttacked)

  return (
    <div
      ref={viewportRef}
      className="relative w-full h-full overflow-hidden cursor-grab active:cursor-grabbing bg-stone-900/30"
      style={{ touchAction: 'none' }}
      onMouseDown={handleMouseDown}
      onTouchStart={handleTouchStart}
    >
      {/* 顶部提示与操作模式切换 */}
      <div className="absolute top-2 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 pointer-events-none">
        <div className="text-[10px] text-medieval-parchment/50">
          拖动查看战场 · 绿格移动 · 红格攻击
        </div>
      </div>

      {/* 主动技能目标选择提示（悬浮显示） */}
      {pendingActiveSkill && (
        <div className="absolute top-12 left-1/2 -translate-x-1/2 z-30 pointer-events-none">
          <div className="px-3 py-1 rounded bg-cyan-950/80 border-2 border-cyan-500/60 shadow-lg">
            <span className="text-cyan-200 text-xs font-medieval">
              点击青色高亮目标释放技能 · ESC 取消
            </span>
          </div>
        </div>
      )}

      {/* 行动模式切换按钮（仅玩家回合显示） */}
      {isPlayerTurn && currentUnit && (!currentUnit.hasMoved || !currentUnit.hasAttacked) && (
        <div className="absolute top-8 left-1/2 -translate-x-1/2 z-30 flex gap-1 bg-stone-900/80 border border-medieval-gold/40 rounded p-0.5">
          <button
            onClick={(e) => { e.stopPropagation(); setActionMode('auto') }}
            className={`px-2 py-0.5 text-[10px] rounded ${actionMode === 'auto' ? 'bg-medieval-gold text-stone-900 font-bold' : 'text-medieval-parchment/70'}`}
          >全部</button>
          <button
            onClick={(e) => { e.stopPropagation(); setActionMode('move') }}
            disabled={currentUnit.hasMoved || currentUnit.hasAttacked}
            className={`px-2 py-0.5 text-[10px] rounded ${actionMode === 'move' ? 'bg-green-600 text-white font-bold' : 'text-medieval-parchment/70'} disabled:opacity-30`}
          >移动</button>
          <button
            onClick={(e) => { e.stopPropagation(); setActionMode('attack') }}
            disabled={currentUnit.hasAttacked}
            className={`px-2 py-0.5 text-[10px] rounded ${actionMode === 'attack' ? 'bg-red-600 text-white font-bold' : 'text-medieval-parchment/70'} disabled:opacity-30`}
          >攻击</button>
        </div>
      )}

      {/* AI 思考提示 */}
      {aiThinking && (
        <div className="absolute top-2 right-2 z-30 bg-red-900/70 border border-red-500/50 rounded px-2 py-1 text-xs text-red-200 animate-pulse">
          敌方思考中...
        </div>
      )}

      {/* 当前单位攻击范围信息 */}
      {isPlayerTurn && currentUnit && (
        <div className="absolute bottom-2 left-2 z-30 bg-stone-900/80 border border-medieval-gold/40 rounded px-2 py-1 text-[10px] text-medieval-parchment/80 pointer-events-none">
          {currentUnit.isHero ? '英雄' : (UNIT_CONFIGS[currentUnit.unitType]?.name || currentUnit.unitType)} · 攻击范围 {currentUnit.isHero ? 2 : getAttackRange(currentUnit.unitType)} 格（{currentUnit.isHero ? '英雄' : getAttackRangeClass(currentUnit.unitType)}）
        </div>
      )}

      <div
        ref={contentRef}
        className="absolute top-0 left-0"
        style={{ width: BOARD_W, height: BOARD_H, transform: `translate(${offset.x}px, ${offset.y}px)` }}
      >
        {/* 棋盘背景 */}
        <div
          className="absolute inset-0 rounded-lg border-2 border-medieval-gold/60"
          style={{
            backgroundImage:
              isUnderground
                ? 'radial-gradient(circle at 25% 30%, rgba(120,90,160,0.16) 0 3px, transparent 4px),' +
                  'linear-gradient(rgba(150,130,180,0.09) 1px, transparent 1px),' +
                  'linear-gradient(90deg, rgba(150,130,180,0.09) 1px, transparent 1px)'
                : 'linear-gradient(rgba(120,80,40,0.08) 1px, transparent 1px),' +
                  'linear-gradient(90deg, rgba(120,80,40,0.08) 1px, transparent 1px)',
            backgroundSize: `${CELL_SIZE}px ${CELL_SIZE}px`,
            backgroundColor: battleType === 'siege'
              ? 'rgba(50,40,35,0.5)'
              : (REGION_BG[region] || 'rgba(40,30,20,0.4)')
          }}
        />

        {isUnderground && (
          <div className="absolute inset-0 pointer-events-none rounded-lg shadow-[inset_0_0_90px_rgba(0,0,0,0.85)] ring-2 ring-purple-950/70" />
        )}

        {/* 网格单元（红色攻击范围高亮 - 显示在底层） */}
        {Array.from({ length: GRID_HEIGHT }).map((_, y) =>
          Array.from({ length: GRID_WIDTH }).map((_, x) => {
            const isMovable = movableSet.has(`${x}-${y}`)
            const isAttackRange = attackRangeSet.has(`${x}-${y}`)
            // 攻击范围内的空格子显示淡红色范围，有敌方单位时由单位的红框强化显示
            const hasEnemy = enemyPosSet.has(`${x}-${y}`)
            return (
              <div
                key={`${x}-${y}`}
                className={`absolute transition-colors ${
                  isMovable && showMove
                    ? 'bg-green-500/30 hover:bg-green-400/50 cursor-pointer'
                    : isAttackRange && showAttack && !hasEnemy
                      ? 'bg-red-500/15 hover:bg-red-500/25'
                      : isAttackRange && showAttack && hasEnemy
                        ? 'bg-red-500/30 hover:bg-red-500/45 cursor-crosshair'
                        : 'hover:bg-medieval-gold/5'
                }`}
                style={{
                  left: x * CELL_SIZE,
                  top: y * CELL_SIZE,
                  width: CELL_SIZE,
                  height: CELL_SIZE,
                  border: '1px solid rgba(120,80,40,0.15)'
                }}
                onClick={() => handleCellClick(x, y)}
              />
            )
          })
        )}

        {/* 野战障碍物（真实占位，移动范围会自动绕行） */}
        {obstacles.map((obs, i) => (
          <div
            key={`obs-${i}`}
            className="absolute flex items-center justify-center pointer-events-none bg-black/10 ring-1 ring-stone-700/30 rounded-sm"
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

        {/* 单位 */}
        {units.map(unit => {
          const config = UNIT_CONFIGS[unit.unitType]
          const isCurrent = unit.id === selectedUnit
          const isAttackable = attackableSet.has(unit.id)
          const hpPercent = (unit.currentHp / unit.maxHp) * 100
          const isPlayer = unit.side === 'player'
          const upgradeLevel = unit.isHero ? 1 : getUnitUpgradeLevel(unit.unitType)

          return (
            <div
              key={unit.id}
              className={`absolute flex flex-col items-center justify-center transition-all ${
                isCurrent ? 'z-10' : 'z-0'
              } ${isAttackable && isPlayerTurn && showAttack ? 'cursor-crosshair' : 'cursor-pointer'}`}
              style={{
                left: unit.position.x * CELL_SIZE,
                top: unit.position.y * CELL_SIZE,
                width: CELL_SIZE,
                height: CELL_SIZE
              }}
              onClick={(e) => {
                e.stopPropagation()
                handleCellClick(unit.position.x, unit.position.y)
              }}
            >
              {isAttackable && isPlayerTurn && showAttack && (
                <div className="absolute inset-1 border-2 border-red-500 rounded animate-pulse pointer-events-none" />
              )}
              {/* 主动技能合法目标高亮（青色，区别于攻击红框） */}
              {pendingActiveSkill?.validTargetIds.includes(unit.id) && (
                <div className="absolute inset-1 border-2 border-cyan-400 bg-cyan-500/20 rounded animate-pulse pointer-events-none" />
              )}
              {isCurrent && (
                <div className="absolute inset-0 border-2 border-yellow-300 rounded pointer-events-none" />
              )}
              {/* ★ 单位图标背景圆：浅色透明色块区分阵营（蓝=玩家 / 红=敌方） */}
              <div
                className={`absolute inset-1.5 rounded-full pointer-events-none ${
                  isPlayer
                    ? 'bg-blue-500/30 ring-2 ring-blue-400/50'
                    : 'bg-red-500/30 ring-2 ring-red-400/50'
                }`}
              />
              <div
                className={`relative text-2xl leading-none ${
                  isPlayer
                    ? 'drop-shadow-[0_0_6px_rgba(59,130,246,0.9)]'
                    : 'drop-shadow-[0_0_6px_rgba(239,68,68,0.9)]'
                }`}
                style={upgradeLevel >= 3
                  ? { filter: 'sepia(1) saturate(3) hue-rotate(330deg) drop-shadow(0 0 5px #fb923c)' }
                  : upgradeLevel === 2
                    ? { filter: 'sepia(1) saturate(3) hue-rotate(215deg) drop-shadow(0 0 4px #c084fc)' }
                    : undefined}
              >
                {unit.isHero ? '🦸' : (config?.icon || '👹')}
              </div>
              <div className="text-[10px] font-bold text-white bg-black/70 rounded px-1 mt-0.5">
                {unit.count}
              </div>
              <div className="absolute bottom-1 left-1 right-1 h-1.5 bg-black/60 rounded">
                <div
                  className={`h-full rounded transition-all ${
                    hpPercent > 50 ? 'bg-green-500' : hpPercent > 25 ? 'bg-yellow-500' : 'bg-red-500'
                  }`}
                  style={{ width: `${hpPercent}%` }}
                />
              </div>
            </div>
          )
        })}

        {/* 当前单位无可行动作提示 */}
        {canAct === false && isPlayerTurn && currentUnit && (
          <div className="absolute top-2 left-2 z-20 bg-stone-900/80 border border-medieval-gold/40 rounded px-2 py-1 text-xs text-medieval-parchment/80 pointer-events-none">
            当前单位已行动，请点击「结束本回合」
          </div>
        )}
      </div>
    </div>
  )
}
