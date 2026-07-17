import { useGameStore } from '../stores/gameStore'
import { useNavigate } from 'react-router-dom'
import { useEffect, useState } from 'react'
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
import { RecruitPrompt } from '../ui/feedback/RecruitPrompt'

export default function GamePage() {
  // 细粒度 selector
  const gamePhase = useGameStore(s => s.gamePhase)
  const selectedHero = useGameStore(s => s.selectedHero)
  const heroes = useGameStore(s => s.heroes)
  const [showCastle, setShowCastle] = useState(false)
  const [showHeroDetail, setShowHeroDetail] = useState(false)
  const [showTask, setShowTask] = useState(false)
  const [showDiplomacy, setShowDiplomacy] = useState(false)
  const [showTransfer, setShowTransfer] = useState(false)
  const [transferTarget, setTransferTarget] = useState<{ heroId: string; castleId: string } | null>(null)
  const [mapData, setMapData] = useState<any>(null)
  const [centerTarget, setCenterTarget] = useState<{ x: number; y: number } | null>(null)
  const navigate = useNavigate()

  // Check if we should go to battle
  useEffect(() => {
    if (gamePhase === 'battle') {
      navigate('/battle')
    }
  }, [gamePhase, navigate])

  const selectedHeroData = heroes.find(h => h.id === selectedHero)

  return (
    <div className="w-full h-full flex flex-col bg-medieval-dark overflow-hidden relative">
      {/* Top resource bar */}
      <ResourceBar />

      {/* 回合消息提示（资源获取 / AI 行动） */}
      <TurnMessage />

      {/* Main content */}
      <div className="flex-1 flex overflow-hidden">
        {/* Map area */}
        <div className="flex-1 relative overflow-hidden">
          <GameMap
            onCastleClick={() => setShowCastle(true)}
            onHeroClick={() => setShowHeroDetail(true)}
            onMapData={setMapData}
            centerTarget={centerTarget}
          />
        </div>

        {/* Right hero panel */}
        <HeroPanel
          onTaskClick={() => setShowTask(true)}
          onDiplomacyClick={() => setShowDiplomacy(true)}
          mapData={mapData}
          onCenterMap={(x, y) => setCenterTarget({ x, y })}
        />
      </div>

      {/* Castle panel overlay */}
      {showCastle && (
        <CastlePanel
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
    </div>
  )
}
