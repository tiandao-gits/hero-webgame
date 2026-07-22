import { useGameStore } from '../stores/gameStore'
import { useNavigate, useLocation } from 'react-router-dom'
import { useCallback, useEffect, useRef, useState } from 'react'
import { HeroPanel } from '../ui/map/HeroPanel'
import { ResourceBar } from '../ui/map/ResourceBar'
import { GameMap } from '../ui/map/GameMap'
import { CastlePanel } from '../ui/castle/CastlePanel'
import { HeroDetailPanel } from '../ui/hero/HeroDetailPanel'
import { TaskPanel } from '../ui/task/TaskPanel'
import { DiplomacyPanel } from '../ui/diplomacy/DiplomacyPanel'
import { HeroDeathAnimation } from '../ui/hero/HeroDeathAnimation'
import { ArmyTransferPanel } from '../ui/hero/ArmyTransferPanel'
import { TurnMessage } from '../ui/feedback/TurnMessage'
import { AITurnOverlay } from '../ui/feedback/AITurnOverlay'
import { RecruitPrompt } from '../ui/feedback/RecruitPrompt'
import { MonsterFleePrompt } from '../ui/feedback/MonsterFleePrompt'
import { CastleBattlePrompt } from '../ui/map/CastleBattlePrompt'
import { GameLoadingOverlay } from '../ui/feedback/GameLoadingOverlay'
import { NarrativeDialog } from '../ui/story/NarrativeDialog'

export default function GamePage() {
  // 细粒度 selector
  const gamePhase = useGameStore(s => s.gamePhase)
  const gameOver = useGameStore(s => s.gameOver)
  const endingResolved = useGameStore(s => Boolean(s.storyFlags.endingResolved))
  const startNewGame = useGameStore(s => s.startNewGame)
  const selectedHero = useGameStore(s => s.selectedHero)
  const heroes = useGameStore(s => s.heroes)
  const selectHero = useGameStore(s => s.selectHero)
  const [showCastle, setShowCastle] = useState(false)
  const [selectedCastleId, setSelectedCastleId] = useState<string | null>(null)
  const [showHeroDetail, setShowHeroDetail] = useState(false)
  const [showTask, setShowTask] = useState(false)
  const [showDiplomacy, setShowDiplomacy] = useState(false)
  const [showTransfer, setShowTransfer] = useState(false)
  const [transferTarget, setTransferTarget] = useState<{ heroId: string; castleId: string } | null>(null)
  const [mapData, setMapData] = useState<any>(null)
  const [centerTarget, setCenterTarget] = useState<{ x: number; y: number } | null>(null)
  // 加载遮罩：从菜单进入游戏时显示，地图定位英雄后隐藏
  const location = useLocation()
  const isNewGameRequest = location.state?.newGame === true
  const [initializingNewGame, setInitializingNewGame] = useState(isNewGameRequest)
  const [loading, setLoading] = useState(() => location.state?.fromMenu === true || location.state?.fromBattle === true)
  const loadingStartedAtRef = useRef(Date.now())
  const navigate = useNavigate()

  // 保证进度层至少可见一小段时间，避免地图很快时只闪一下、玩家误以为按钮没反应。
  const finishLoading = useCallback(() => {
    const minimumVisibleMs = 280
    const remaining = Math.max(0, minimumVisibleMs - (Date.now() - loadingStartedAtRef.current))
    window.setTimeout(() => setLoading(false), remaining)
  }, [])

  // 新游戏初始化必须放到进度层完成首帧绘制之后执行。双 rAF 确保浏览器已经显示加载界面。
  useEffect(() => {
    if (!isNewGameRequest) return
    let secondFrame = 0
    const firstFrame = window.requestAnimationFrame(() => {
      secondFrame = window.requestAnimationFrame(() => {
        startNewGame()
        setInitializingNewGame(false)
        // 清除 newGame 标记，防止刷新页面时再次重建存档。
        navigate('/game', { replace: true, state: { fromMenu: true } })
      })
    })
    return () => {
      window.cancelAnimationFrame(firstFrame)
      if (secondFrame) window.cancelAnimationFrame(secondFrame)
    }
  }, [isNewGameRequest, navigate, startNewGame])

  // Check if we should go to battle
  useEffect(() => {
    if (!initializingNewGame && gamePhase === 'battle') {
      navigate('/battle')
    }
  }, [gamePhase, initializingNewGame, navigate])

  // 失败结局播放完成后结束本局并返回开始页；胜利结局仍停留在地图供玩家查看。
  useEffect(() => {
    if (!initializingNewGame && gameOver === 'lose' && endingResolved) {
      navigate('/', { replace: true })
    }
  }, [endingResolved, gameOver, initializingNewGame, navigate])

  // 英雄阵亡且没有下一位英雄时，地图无法发出“定位英雄完成”信号；
  // 战斗返回使用短兜底，保证加载层绝不会永久卡住。
  useEffect(() => {
    if (!loading || location.state?.fromBattle !== true) return
    const timer = window.setTimeout(finishLoading, 360)
    return () => window.clearTimeout(timer)
  }, [finishLoading, loading, location.state])

  const selectedHeroData = heroes.find(h => h.id === selectedHero)

  return (
    <div className="w-full h-full flex flex-col bg-medieval-dark overflow-hidden relative">
      {/* Top resource bar */}
      <ResourceBar />

      {/* 回合消息提示（资源获取 / AI 行动） */}
      <TurnMessage />

      {/* AI 回合全屏遮罩 */}
      <AITurnOverlay />

      {/* Main content */}
      <div className="flex-1 flex overflow-hidden">
        {/* Map area */}
        <div className="flex-1 relative overflow-hidden">
          {!initializingNewGame && (
            <GameMap
              onCastleClick={(castleId) => {
                setSelectedCastleId(castleId)
                setShowCastle(true)
              }}
              onHeroClick={(heroId) => {
                selectHero(heroId)
                setShowHeroDetail(true)
              }}
              onMapData={setMapData}
              centerTarget={centerTarget}
              onReady={finishLoading}
            />
          )}
        </div>

        {/* Right hero panel */}
        <HeroPanel
          onTaskClick={() => setShowTask(true)}
          onDiplomacyClick={() => setShowDiplomacy(true)}
          mapData={mapData}
          onCenterMap={(x, y) => setCenterTarget({ x, y })}
          onCastleOpen={(castleId) => {
            setSelectedCastleId(castleId)
            setShowCastle(true)
          }}
          onHeroOpen={(heroId) => {
            selectHero(heroId)
            setShowHeroDetail(true)
          }}
        />
      </div>

      {/* Castle panel overlay */}
      {showCastle && (
        <CastlePanel
          castleId={selectedCastleId}
          onClose={() => setShowCastle(false)}
          onOpenTransfer={(heroId, castleId) => {
            setTransferTarget({ heroId, castleId })
            setShowTransfer(true)
          }}
        />
      )}

      {/* Hero detail overlay */}
      {showHeroDetail && selectedHeroData && (
        <HeroDetailPanel
          hero={selectedHeroData}
          onClose={() => setShowHeroDetail(false)}
        />
      )}

      {/* Army transfer overlay（从城堡驻军 tab 打开） */}
      {showTransfer && transferTarget && (
        <ArmyTransferPanel
          heroId={transferTarget.heroId}
          castleId={transferTarget.castleId}
          onClose={() => setShowTransfer(false)}
        />
      )}

      {/* Task panel overlay */}
      {showTask && (
        <TaskPanel onClose={() => setShowTask(false)} />
      )}

      {/* Diplomacy panel overlay */}
      {showDiplomacy && (
        <DiplomacyPanel onClose={() => setShowDiplomacy(false)} />
      )}

      {/* Hero death animation */}
      <HeroDeathAnimation />

{/* 中立部队招募提示 */}
<RecruitPrompt />

{/* 怪物逃跑战利品提示 */}
<MonsterFleePrompt />

      {/* 城堡战斗抢夺/攻城选择提示 */}
      <CastleBattlePrompt />

      {/* 加载遮罩（从菜单进入时显示，地图就绪后淡出） */}
      <GameLoadingOverlay visible={loading} variant={location.state?.fromBattle === true ? 'returnMap' : 'newGame'} />

      {/* 主线、宣战与随机事件共用的不可跳过剧情交互层 */}
      <NarrativeDialog />
    </div>
  )
}
