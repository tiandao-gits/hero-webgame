import { useGameStore } from '../../stores/gameStore'
import { Clock } from 'lucide-react'

export function EndTurnButton() {
  const endTurn = useGameStore(s => s.endTurn)

  return (
    <button
      onClick={endTurn}
      className="absolute bottom-4 left-4 medieval-button flex items-center gap-2 px-6 py-3 text-lg"
    >
      <Clock className="w-5 h-5" />
      结束回合
    </button>
  )
}
