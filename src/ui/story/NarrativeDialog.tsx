import { motion } from 'framer-motion'
import { useGameStore } from '../../stores/gameStore'

export function NarrativeDialog() {
  const scene = useGameStore(s => s.narrativeScene)
  const resolveChoice = useGameStore(s => s.resolveNarrativeChoice)
  if (!scene) return null
  const isDialogue = scene.mode === 'dialogue' || scene.choices.length === 0

  return (
    <div className="absolute inset-0 z-[260] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.94, y: 18 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="w-[680px] max-w-[92vw] bg-gradient-to-b from-stone-800 via-stone-900 to-medieval-dark border-2 border-medieval-gold rounded-xl shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-3 border-b border-medieval-gold/40 bg-black/20 flex items-center gap-3">
          <div className="text-4xl w-14 h-14 rounded-full bg-stone-950 border border-medieval-gold/50 flex items-center justify-center">{scene.portrait}</div>
          <div>
            <div className="text-medieval-gold font-medieval text-xl">{scene.title}</div>
            <div className="text-xs text-medieval-parchment/60">{scene.speaker}</div>
          </div>
          {scene.mandatory && <span className="ml-auto text-[10px] rounded border border-red-500/50 bg-red-950/50 text-red-200 px-2 py-1">{isDialogue ? '剧情对话' : '剧情选择'} · 不可跳过</span>}
        </div>
        <div className="px-6 py-5 text-medieval-parchment leading-7 min-h-28">{scene.text}</div>
        <div className={`grid grid-cols-1 ${isDialogue ? '' : 'sm:grid-cols-2'} gap-3 px-5 pb-5`}>
          {isDialogue ? (
            <button
              onClick={() => resolveChoice('dialogue_continue')}
              className="mx-auto min-w-40 rounded-lg border border-medieval-gold/50 bg-medieval-gold/15 hover:bg-medieval-gold/25 text-medieval-gold font-bold px-6 py-3 transition-all"
            >
              {scene.continueLabel || '确认'}
            </button>
          ) : scene.choices.map(choice => (
            <button
              key={choice.id}
              onClick={() => resolveChoice(choice.id)}
              className="group text-left rounded-lg border border-medieval-gold/40 bg-stone-800/80 hover:bg-medieval-gold/15 hover:border-medieval-gold px-4 py-3 transition-all"
            >
              <div className="text-medieval-gold font-bold group-hover:text-yellow-300">{choice.label}</div>
              <div className="text-xs text-medieval-parchment/65 mt-1 leading-5">{choice.description}</div>
            </button>
          ))}
        </div>
      </motion.div>
    </div>
  )
}
