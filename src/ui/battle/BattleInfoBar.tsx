import { useBattleStore } from '../../stores/battleStore'
import { useGameStore } from '../../stores/gameStore'
import { UNIT_CONFIGS, getUnitUpgradeLevel } from '../../game/config/units'

export function BattleInfoBar() {
  // 细粒度 selector
  const units = useBattleStore(s => s.units)
  const heroes = useGameStore(s => s.heroes)
  const selectedHero = useGameStore(s => s.selectedHero)
  const battleType = useBattleStore(s => s.battleType)
  const siegeStructures = useBattleStore(s => s.siegeStructures)

  const playerUnits = units.filter(u => u.side === 'player')
  const enemyUnits = units.filter(u => u.side === 'enemy')
  const hero = heroes.find(h => h.id === selectedHero)

  return (
    <div className="h-28 bg-gradient-to-t from-medieval-dark to-stone-900 border-b-2 border-medieval-gold flex items-stretch">
      {/* Player units */}
      <div className="flex-1 p-2 border-r border-medieval-gold/30">
        {battleType === 'siege' ? (
          <div className="inline-block bg-red-900/60 border border-red-500/50 rounded px-1.5 py-0.5 text-[10px] text-red-200 font-bold mb-1">
            ⚔️ 攻城战
          </div>
        ) : (
          <div className="inline-block bg-stone-700/60 border border-stone-500/50 rounded px-1.5 py-0.5 text-[10px] text-stone-200 mb-1">
            野战
          </div>
        )}
        <div className="text-medieval-gold font-medieval text-xs mb-1">我方部队</div>
        <div className="flex gap-2 overflow-x-auto">
          {playerUnits.map(unit => {
            const config = unit.isHero ? null : UNIT_CONFIGS[unit.unitType]
            const hpPercent = (unit.currentHp / unit.maxHp) * 100
            const upgradeLevel = unit.isHero ? 0 : getUnitUpgradeLevel(unit.unitType)
            const levelColor = upgradeLevel >= 3 ? 'text-orange-400' : upgradeLevel >= 2 ? 'text-purple-400' : 'text-medieval-parchment'

            return (
              <div
                key={unit.id}
                className="flex-shrink-0 bg-stone-800/50 rounded border border-blue-500/30 p-1.5 min-w-[88px]"
              >
                <div className="flex items-center gap-1.5">
                  <span className="text-xl">{unit.isHero ? '🦸' : config?.icon}</span>
                  <div className="flex-1">
                    <div className={`text-[11px] font-bold ${levelColor}`}>{unit.isHero ? '英雄' : config?.name}</div>
                    <div className="text-[10px] text-medieval-parchment/70">x{unit.count}</div>
                  </div>
                </div>
                <div className="mt-1 h-1.5 bg-black/50 rounded">
                  <div
                    className={`h-full rounded ${
                      hpPercent > 50 ? 'bg-green-500' : hpPercent > 25 ? 'bg-yellow-500' : 'bg-red-500'
                    }`}
                    style={{ width: `${hpPercent}%` }}
                  />
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* Hero HP */}
      {hero && (
        <div className="flex flex-col items-center justify-center px-3 border-r border-medieval-gold/30">
          <div className="text-medieval-gold font-medieval text-xs mb-1">英雄</div>
          <div className="w-14 h-14 rounded-full bg-gradient-to-br from-medieval-gold to-amber-700 flex items-center justify-center hero-glow">
            <span className="text-2xl">🦸</span>
          </div>
          <div className="mt-1 w-20">
            <div className="flex justify-between text-[10px] text-medieval-parchment mb-0.5">
              <span>HP</span>
              <span>{hero.hp}/{hero.maxHp}</span>
            </div>
            <div className="h-1.5 bg-black/50 rounded">
              <div
                className="h-full rounded bg-red-500"
                style={{ width: `${(hero.hp / hero.maxHp) * 100}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {/* VS */}
      <div className="flex items-center justify-center px-3">
        <span className="text-2xl font-medieval font-bold text-medieval-gold">VS</span>
      </div>

      {/* Enemy units */}
      <div className="flex-1 p-2">
        <div className="text-medieval-gold font-medieval text-xs mb-1">敌方部队</div>
        {battleType === 'siege' && (() => {
          const gates = siegeStructures.filter(s => s.type === 'gate')
          const totalHp = gates.reduce((sum, s) => sum + s.hp, 0)
          const totalMax = gates.reduce((sum, s) => sum + s.maxHp, 0)
          const pct = totalMax > 0 ? (totalHp / totalMax) * 100 : 0
          return (
            <div className="mb-1">
              <div className="flex justify-between text-[10px] text-medieval-parchment mb-0.5">
                <span>🚪 城门 HP</span>
                <span>{Math.ceil(totalHp)}/{Math.ceil(totalMax)}</span>
              </div>
              <div className="h-2 bg-black/50 rounded">
                <div
                  className={`h-full rounded ${pct > 50 ? 'bg-stone-400' : pct > 10 ? 'bg-yellow-600' : 'bg-red-600'}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          )
        })()}
        <div className="flex gap-2 overflow-x-auto">
          {enemyUnits.map(unit => {
            const config = unit.isHero ? null : UNIT_CONFIGS[unit.unitType]
            const hpPercent = (unit.currentHp / unit.maxHp) * 100
            const upgradeLevel = unit.isHero ? 0 : getUnitUpgradeLevel(unit.unitType)
            const levelColor = upgradeLevel >= 3 ? 'text-orange-400' : upgradeLevel >= 2 ? 'text-purple-400' : 'text-medieval-parchment'

            return (
              <div
                key={unit.id}
                className="flex-shrink-0 bg-stone-800/50 rounded border border-red-500/30 p-1.5 min-w-[88px]"
              >
                <div className="flex items-center gap-1.5">
                  <span className="text-xl">{unit.isHero ? '🦸' : config?.icon}</span>
                  <div className="flex-1">
                    <div className={`text-[11px] font-bold ${levelColor}`}>{unit.isHero ? '英雄' : config?.name}</div>
                    <div className="text-[10px] text-medieval-parchment/70">x{unit.count}</div>
                  </div>
                </div>
                <div className="mt-1 h-1.5 bg-black/50 rounded">
                  <div
                    className={`h-full rounded ${
                      hpPercent > 50 ? 'bg-green-500' : hpPercent > 25 ? 'bg-yellow-500' : 'bg-red-500'
                    }`}
                    style={{ width: `${hpPercent}%` }}
                  />
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
