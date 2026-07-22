import { MapPin, X } from 'lucide-react'

interface TileCoordinatePopupProps {
  x: number
  y: number
  onClose: () => void
}

export function TileCoordinatePopup({ x, y, onClose }: TileCoordinatePopupProps) {
  return (
    <div
      className="absolute right-3 top-3 z-30 flex items-center gap-2 rounded border border-medieval-gold/60 bg-stone-950/90 px-3 py-2 text-medieval-parchment shadow-lg backdrop-blur-sm"
      onMouseDown={event => event.stopPropagation()}
      onTouchStart={event => event.stopPropagation()}
    >
      <MapPin className="h-4 w-4 text-medieval-gold" />
      <div>
        <div className="text-[10px] text-medieval-parchment/60">格子坐标</div>
        <div className="font-mono text-sm font-bold text-medieval-gold">({x}, {y})</div>
      </div>
      <button
        type="button"
        onClick={onClose}
        className="ml-1 rounded p-0.5 text-medieval-parchment/50 hover:bg-white/10 hover:text-medieval-parchment"
        aria-label="关闭坐标"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  )
}
