import { X, Scroll, CheckCircle, Circle, Gift } from 'lucide-react'
import { useGameStore } from '../../stores/gameStore'

interface TaskPanelProps {
  onClose: () => void
}

export function TaskPanel({ onClose }: TaskPanelProps) {
  const { tasks, claimedTaskIds, claimTaskReward, monstersKilled, resourcesCollected, killedBosses, hasEmperorSword } = useGameStore()

  // 任务进度提示
  const getProgressText = (taskId: string): string => {
    switch (taskId) {
      case 'task_1':
        return `进度：${Math.min(resourcesCollected, 3)} / 3 资源点`
      case 'task_2':
        return `进度：${Math.min(monstersKilled, 5)} / 5 怪物营地`
      case 'task_3':
        return '与敌对势力达成停战即可完成'
      case 'task_4':
        return `进度：${Math.min(killedBosses.length, 1)} / 1 Boss`
      case 'task_5':
        return `进度：${Math.min(killedBosses.length, 3)} / 3 Boss${hasEmperorSword ? '（已获得帝王之剑）' : ''}`
      default:
        return ''
    }
  }

  return (
    <div className="absolute inset-0 bg-black/70 flex items-center justify-center z-50">
      <div className="bg-gradient-to-b from-stone-800 to-medieval-dark medieval-border rounded-lg w-[560px] h-[500px] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between p-3 border-b-2 border-medieval-gold">
          <div className="flex items-center gap-3">
            <Scroll className="w-6 h-6 text-medieval-gold" />
            <h2 className="text-lg font-medieval text-medieval-gold">任务列表</h2>
          </div>
          <button onClick={onClose} className="text-medieval-parchment hover:text-medieval-gold">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-3 space-y-3">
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
                            : 'bg-purple-900/50 text-purple-300'
                        }`}>
                          {task.type === 'main' ? '主线' : task.type === 'side' ? '支线' : 'Boss'}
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
                        {getProgressText(task.id)}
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
      </div>
    </div>
  )
}
