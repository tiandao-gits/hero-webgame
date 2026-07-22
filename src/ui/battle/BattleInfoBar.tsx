import { useBattleStore } from '../../stores/battleStore'
import { useGameStore, calculateHeroPower } from '../../stores/gameStore'
import { UNIT_CONFIGS, getAttackRange, getUnitUpgradeLevel } from '../../game/config/units'

export function BattleInfoBar() {
  const units = useBattleStore(s => s.units)
  const selectedUnit = useBattleStore(s => s.selectedUnit)
  const battleType = useBattleStore(s => s.battleType)
  const region = useBattleStore(s => s.region)
  const siegeStructures = useBattleStore(s => s.siegeStructures)
  const heroes = useGameStore(s => s.heroes)
  const selectedHero = useGameStore(s => s.selectedHero)

  const hero = heroes.find(h => h.id === selectedHero)
  const heroUnit = units.find(unit => unit.side === 'player' && unit.isHero)
  const enemyHero = units.find(unit => unit.side === 'enemy' && unit.isHero)
  const enemyBoss = units.find(unit => unit.side === 'enemy' && unit.isBoss)
  const mainEnemy = enemyHero || enemyBoss || units.find(unit => unit.side === 'enemy')
  const enemyConfig = mainEnemy ? UNIT_CONFIGS[mainEnemy.unitType] : null
  const enemyArmyCount = units.filter(unit => unit.side === 'enemy' && !unit.isHero).reduce((sum, unit) => sum + unit.count, 0)
  const playerArmyCount = units.filter(unit => unit.side === 'player' && !unit.isHero).reduce((sum, unit) => sum + unit.count, 0)
  const gate = siegeStructures.find(structure => structure.type === 'gate')
  const currentUnit = units.find(unit => unit.id === selectedUnit)
  const currentConfig = currentUnit ? UNIT_CONFIGS[currentUnit.unitType] : null
  const currentUpgradeLevel = currentUnit && !currentUnit.isHero ? getUnitUpgradeLevel(currentUnit.unitType) : 0
  const currentLevelColor = currentUpgradeLevel >= 3
    ? 'text-orange-300'
    : currentUpgradeLevel >= 2
      ? 'text-purple-300'
      : 'text-medieval-parchment'

  return (
    <div className="min-h-[108px] border-b-2 border-medieval-gold bg-gradient-to-b from-stone-900 to-medieval-dark px-3 py-1.5">
      <div className="mx-auto flex w-full max-w-[1180px] flex-col gap-1.5">
        <div className="grid h-[62px] grid-cols-[minmax(250px,1fr)_48px_minmax(250px,1fr)] gap-2">
          <div className="flex min-w-0 items-center gap-2 rounded-lg border border-blue-500/40 bg-blue-950/25 px-2.5 py-1.5">
            <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-medieval-gold to-amber-700 text-xl hero-glow">🧙</div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="truncate font-medieval text-sm font-bold text-blue-200">{hero?.name || '我方英雄'}</span>
                <span className="text-[9px] text-medieval-parchment/60">Lv.{hero?.level || 1}</span>
              </div>
              <div className="mt-0.5 text-[9px] text-medieval-parchment/70">战力 {hero ? calculateHeroPower(hero) : 0} · 部队 {playerArmyCount}</div>
              <div className="mt-1 flex items-center gap-2">
                <div className="h-1.5 flex-1 overflow-hidden rounded bg-black/60">
                  <div className="h-full bg-gradient-to-r from-red-600 to-green-500" style={{ width: `${heroUnit ? Math.max(0, heroUnit.currentHp / heroUnit.maxHp * 100) : 0}%` }} />
                </div>
                <span className="text-[9px] text-medieval-parchment/60">HP {Math.ceil(heroUnit?.currentHp || 0)}/{Math.ceil(heroUnit?.maxHp || hero?.maxHp || 0)}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-col items-center justify-center">
            <span className="font-medieval text-xl font-bold leading-none text-medieval-gold">VS</span>
            <span className="mt-1 text-[8px] text-medieval-parchment/55">
              {battleType === 'siege' ? '攻城战' : region === 'cave' || region === 'crypt' ? '地下城战' : '野战'}
            </span>
          </div>

          <div className="flex min-w-0 items-center gap-2 rounded-lg border border-red-500/40 bg-red-950/25 px-2.5 py-1.5">
            <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full border border-red-400/50 bg-gradient-to-br from-red-700 to-stone-950 text-xl">
              {mainEnemy?.isHero ? '🧛' : (enemyConfig?.icon || '👹')}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate font-medieval text-sm font-bold text-red-200">{mainEnemy?.isHero ? '敌方英雄' : (enemyConfig?.name || '敌方军团')}</div>
              <div className="mt-0.5 text-[9px] text-medieval-parchment/70">{mainEnemy?.isBoss ? '终极 Boss · ' : ''}部队 {enemyArmyCount}</div>
              <div className="mt-1 flex items-center gap-2">
                <div className="h-1.5 flex-1 overflow-hidden rounded bg-black/60">
                  <div className="h-full bg-gradient-to-r from-red-700 to-orange-400" style={{ width: `${mainEnemy ? Math.max(0, mainEnemy.currentHp / mainEnemy.maxHp * 100) : 0}%` }} />
                </div>
                <span className="whitespace-nowrap text-[9px] text-medieval-parchment/60">
                  HP {Math.ceil(mainEnemy?.currentHp || 0)}/{Math.ceil(mainEnemy?.maxHp || 0)}{gate ? ` · 门 ${Math.ceil(gate.hp)}/${Math.ceil(gate.maxHp)}` : ''}
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className={`flex h-7 min-w-0 items-center gap-2 overflow-hidden rounded-md border px-2 text-[10px] ${
          currentUnit?.side === 'enemy'
            ? 'border-red-500/35 bg-red-950/35'
            : 'border-cyan-500/35 bg-cyan-950/30'
        }`}>
          <span className="flex-shrink-0 font-medieval tracking-wide text-medieval-gold">当前行动单位</span>
          <span className="text-base leading-none">{currentUnit ? (currentUnit.isHero ? '🧙' : (currentConfig?.icon || '⚔️')) : '⌛'}</span>
          {currentUnit ? (
            <>
              <span className={`max-w-[150px] truncate font-bold ${currentLevelColor}`}>{currentUnit.isHero ? (hero?.name || '英雄') : (currentConfig?.name || currentUnit.unitType)}</span>
              <span className={`rounded px-1.5 py-0.5 ${currentUnit.side === 'player' ? 'bg-blue-900/70 text-blue-100' : 'bg-red-900/70 text-red-100'}`}>{currentUnit.side === 'player' ? '我方' : '敌方'}</span>
              <span className="text-medieval-parchment/60">{currentUnit.isHero ? `法力 ${currentUnit.mana || 0}/${currentUnit.maxMana || 0}` : `数量 ${currentUnit.count}`}</span>
              <span className="text-red-200">攻 <b>{currentUnit.attack}</b></span>
              <span className="text-blue-200">防 <b>{currentUnit.defense}</b></span>
              <span className="text-amber-200">射程 <b>{currentUnit.isHero ? 2 : getAttackRange(currentUnit.unitType)}</b></span>
              <span className="text-emerald-200">HP <b>{Math.ceil(currentUnit.currentHp)}/{Math.ceil(currentUnit.maxHp)}</b></span>
              <span className="text-medieval-parchment/55">速度 {currentUnit.speed}</span>
              <span className={`ml-auto flex-shrink-0 ${currentUnit.hasMoved ? 'text-stone-500' : 'text-green-300'}`}>{currentUnit.hasMoved ? '已移动' : '可移动'}</span>
              <span className={`flex-shrink-0 ${currentUnit.hasAttacked ? 'text-stone-500' : 'text-red-300'}`}>{currentUnit.hasAttacked ? '已攻击' : '可攻击'}</span>
            </>
          ) : (
            <span className="text-medieval-parchment/45">等待单位进入行动序列</span>
          )}
        </div>
      </div>
    </div>
  )
}
