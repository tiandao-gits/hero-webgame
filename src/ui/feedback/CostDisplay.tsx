import { Resources } from '../../types/game'
import { RESOURCE_ICONS, RESOURCE_NAMES } from '../../game/config/resources'

interface CostDisplayProps {
  cost: Partial<Resources>
  resources: Resources
  // 是否显示为紧凑模式（单行）
  inline?: boolean
}

// 资源消耗显示组件：自动检测不足并以红色字体高亮
export function CostDisplay({ cost, resources, inline = true }: CostDisplayProps) {
  const entries = Object.entries(cost).filter(([, v]) => v && v > 0) as [keyof Resources, number][]

  if (entries.length === 0) {
    return <span className="text-medieval-parchment/50 text-xs">免费</span>
  }

  if (inline) {
    return (
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {entries.map(([key, value]) => {
          const insufficient = resources[key] < value
          return (
            <span
              key={key}
              className={`flex items-center gap-0.5 text-xs ${insufficient ? 'resource-insufficient' : 'text-medieval-parchment/70'}`}
            >
              <span>{RESOURCE_ICONS[key]}</span>
              <span>{value}</span>
              <span className="opacity-50">{RESOURCE_NAMES[key]}</span>
            </span>
          )
        })}
      </div>
    )
  }

  return (
    <div className="space-y-1">
      {entries.map(([key, value]) => {
        const insufficient = resources[key] < value
        return (
          <div
            key={key}
            className={`flex items-center justify-between text-xs ${insufficient ? 'resource-insufficient' : 'text-medieval-parchment/70'}`}
          >
            <span className="flex items-center gap-1">
              <span>{RESOURCE_ICONS[key]}</span>
              <span>{RESOURCE_NAMES[key]}</span>
            </span>
            <span>
              {value}
              {insufficient && <span className="ml-1 opacity-70">(现有 {resources[key]})</span>}
            </span>
          </div>
        )
      })}
    </div>
  )
}

// 判断是否负担得起
export function canAfford(cost: Partial<Resources>, resources: Resources): boolean {
  for (const [key, value] of Object.entries(cost)) {
    if (value && resources[key as keyof Resources] < value) return false
  }
  return true
}
