import { useState } from 'react'
import { X, Scroll, CheckCircle, Circle, Gift } from 'lucide-react'
import { useGameStore } from '../../stores/gameStore'
import { useShallow } from 'zustand/react/shallow'
import { getTaskProgressText } from '../../game/story/taskRules'

interface TaskPanelProps {
  onClose: () => void
}

export function TaskPanel({ onClose }: TaskPanelProps) {
  const [cheatCommand, setCheatCommand] = useState('')
  // 中危 #11：原 `const state = useGameStore()` 订阅整个 store，
  // 任何字段（包括 aiTurnActive / mapOffset 等 UI 状态）变化都会触发重组件重渲染。
  // 改为 useShallow 选择任务进度计算所需的字段，仅在列表中字段真正变化时重渲染。
  // getTaskProgressText / isTaskComplete 会按 objective 类型动态访问：
  // factions / resourcesCollected / storyFlags / monstersKilled / killedBosses /
  // mapEntities / currentDungeonId / heroes / castles / tasks / hasEmperorSword。
  const state = useGameStore(useShallow(s => ({
    tasks: s.tasks,
    claimedTaskIds: s.claimedTaskIds,
    claimTaskReward: s.claimTaskReward,
    factions: s.factions,
    resourcesCollected: s.resourcesCollected,
    storyFlags: s.storyFlags,
    monstersKilled: s.monstersKilled,
    killedBosses: s.killedBosses,
    mapEntities: s.mapEntities,
    currentDungeonId: s.currentDungeonId,
    heroes: s.heroes,
    castles: s.castles,
    hasEmperorSword: s.hasEmperorSword,
    executeDebugCheat: s.executeDebugCheat
  })))
  const { claimedTaskIds, claimTaskReward, executeDebugCheat } = state
  const tasks = state.tasks.filter(task => task.available)

  const submitCheat = () => {
    if (!cheatCommand.trim()) return
    if (executeDebugCheat(cheatCommand)) setCheatCommand('')
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="medieval-border flex h-[500px] min-h-0 w-[560px] max-h-[calc(100dvh-2rem)] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-lg bg-gradient-to-b from-stone-800 to-medieval-dark">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b-2 border-medieval-gold p-3">
          <div className="flex items-center gap-3">
            <Scroll className="w-6 h-6 text-medieval-gold" />
            <h2 className="text-lg font-medieval text-medieval-gold">任务列表</h2>
          </div>
          <button onClick={onClose} className="text-medieval-parchment hover:text-medieval-gold">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="min-h-0 flex-1 touch-pan-y overscroll-contain overflow-y-auto p-3 space-y-3">
          {tasks.length === 0 ? (
            <div className="text-center text-medieval-parchment/70 py-8 text-sm">
              暂无任务
            </div>
          ) : (
            tasks.map(task => {
              const claimed = claimedTaskIds.includes(task.id)
              const canClaim = task.completed && !claimed
              return (
                <div
                  key={task.id}
                  className={`bg-stone-900/50 rounded-lg border p-3 ${
                    task.completed
                      ? 'border-green-600/50'
                      : 'border-medieval-gold/30'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    {task.completed ? (
                      <CheckCircle className="w-5 h-5 text-green-500 flex-shrink-0 mt-0.5" />
                    ) : (
                      <Circle className="w-5 h-5 text-medieval-gold/50 flex-shrink-0 mt-0.5" />
                    )}
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        <h3 className={`font-bold text-sm ${
                          task.completed
                            ? 'text-green-400 line-through'
                            : 'text-medieval-parchment'
                        }`}>
                          {task.title}
                        </h3>
                        <span className={`text-xs px-2 py-0.5 rounded ${
                          task.type === 'main'
                            ? 'bg-red-900/50 text-red-300'
                            : task.type === 'side'
                            ? 'bg-blue-900/50 text-blue-300'
                            : task.type === 'transition'
                            ? 'bg-amber-900/50 text-amber-300'
                            : 'bg-purple-900/50 text-purple-300'
                        }`}>
                          {task.type === 'main' ? '主线' : task.type === 'side' ? '支线' : task.type === 'transition' ? '过渡' : 'Boss'}
                        </span>
                        {claimed && (
                          <span className="text-xs px-2 py-0.5 rounded bg-green-900/60 text-green-300">
                            已领取
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-medieval-parchment/70 mb-1">
                        {task.description}
                      </p>
                      <p className="text-xs text-medieval-parchment/50 mb-2">
                        进度：{getTaskProgressText(task, state)}
                      </p>
                      {task.reward && (
                        <div className="text-xs text-medieval-gold mb-2">
                          奖励: {task.reward}
                        </div>
                      )}
                      {canClaim && (
                        <button
                          onClick={() => claimTaskReward(task.id)}
                          className="medieval-button text-xs px-3 py-1 flex items-center gap-1"
                        >
                          <Gift className="w-3 h-3" />
                          领取奖励
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )
            })
          )}
        </div>

        <form
          className="flex shrink-0 items-center gap-2 border-t border-medieval-gold/30 p-3"
          onSubmit={(event) => {
            event.preventDefault()
            submitCheat()
          }}
        >
          <input
            type="text"
            value={cheatCommand}
            onChange={event => setCheatCommand(event.target.value)}
            placeholder="输入游戏秘籍（调试）"
            aria-label="游戏秘籍"
            autoComplete="off"
            className="min-w-0 flex-1 rounded border border-medieval-gold/40 bg-stone-950/70 px-3 py-2 text-sm text-medieval-parchment outline-none placeholder:text-medieval-parchment/35 focus:border-medieval-gold"
          />
          <button
            type="submit"
            disabled={!cheatCommand.trim()}
            className="medieval-button whitespace-nowrap px-4 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50"
          >
            确定
          </button>
        </form>
      </div>
    </div>
  )
}
