import { useState } from 'react'
import { X, Handshake, Gift, Flag, Heart, ScrollText } from 'lucide-react'
import { useGameStore, calculateFactionPower } from '../../stores/gameStore'
import { ui } from '../../stores/uiStore'
import { getPlayerAllianceIds, MAX_PLAYER_ALLIANCES } from '../../game/utils/diplomacyRules'
import { CostDisplay, canAfford } from '../feedback/CostDisplay'

interface DiplomacyPanelProps {
  onClose: () => void
}

// 单条外交互动记录
interface DiplomacyLogEntry {
  id: string
  factionName: string
  action: 'gift' | 'alliance' | 'war' | 'peace'
  result: 'success' | 'fail'
  message: string
}

const GIFT_COST = { gold: 500 }

// 外交任务类型
interface DiplomacyMission {
  id: string
  factionId: string
  factionName: string
  type: 'envoy' | 'letters' | 'trade' | 'aid' | 'marriage'
  description: string
  cost: { gold?: number; wood?: number; ore?: number; food?: number }
  relationGain: number
  reward: string
  // 任务完成时给予玩家的额外资源奖励
  bonus?: { gold?: number; wood?: number; ore?: number; food?: number }
}

// 5 个外交任务模板（按顺序解锁，难度与收益递增）
const MISSION_TEMPLATES: Array<Omit<DiplomacyMission, 'id' | 'factionId' | 'factionName'>> = [
  {
    type: 'envoy',
    description: '派遣使者前往对方都城，递送国书以建立互信',
    cost: { gold: 300 },
    relationGain: 8,
    reward: '友好度 +8'
  },
  {
    type: 'letters',
    description: '互通书信与典籍，促进文化往来',
    cost: { gold: 400, wood: 5 },
    relationGain: 12,
    reward: '友好度 +12'
  },
  {
    type: 'trade',
    description: '签署贸易协定，开通商路互通有无',
    cost: { gold: 800, wood: 10 },
    relationGain: 15,
    reward: '友好度 +15，获赠 200 金币',
    bonus: { gold: 200 }
  },
  {
    type: 'aid',
    description: '向对方提供紧急物资援助，展现诚意',
    cost: { gold: 500, food: 50 },
    relationGain: 20,
    reward: '友好度 +20，获赠稀有矿石 x5',
    bonus: { ore: 5 }
  },
  {
    type: 'marriage',
    description: '联姻结亲，缔结深厚同盟关系',
    cost: { gold: 2000, wood: 30, ore: 30 },
    relationGain: 40,
    reward: '友好度 +40，获赠 1000 金币 + 20 木材',
    bonus: { gold: 1000, wood: 20 }
  }
]

const MISSION_TOTAL = MISSION_TEMPLATES.length

// 根据目标势力 + 当前任务索引，构造具体的任务对象
function buildMission(faction: { id: string; name: string }, index: number): DiplomacyMission {
  const tpl = MISSION_TEMPLATES[index]
  return {
    ...tpl,
    id: `${tpl.type}_${faction.id}`,
    factionId: faction.id,
    factionName: faction.name
  }
}

export function DiplomacyPanel({ onClose }: DiplomacyPanelProps) {
  // 中危 #11：细粒度 selector 替代全量订阅，避免任意状态变化都触发整个外交面板重渲染。
  const factions = useGameStore(s => s.factions)
  const resources = useGameStore(s => s.resources)
  const spendResources = useGameStore(s => s.spendResources)
  const updateFactionRelation = useGameStore(s => s.updateFactionRelation)
  const advanceMissionProgress = useGameStore(s => s.advanceMissionProgress)
  const declareWar = useGameStore(s => s.declareWar)
  const makePeace = useGameStore(s => s.makePeace)
  const formAlliance = useGameStore(s => s.formAlliance)
  // ★ 订阅 heroes / castles：战力实时计算需要，保证外交面板显示的战力随战场变化即时更新
  const heroes = useGameStore(s => s.heroes)
  const castles = useGameStore(s => s.castles)
  const [logs, setLogs] = useState<DiplomacyLogEntry[]>([])

  const playerFaction = factions.find(f => f.id === 'player')
  // 过滤已灭亡势力（eliminated），外交面板不再显示
  const otherFactions = factions.filter(f => f.id !== 'player' && !f.eliminated)

  // ★ 实时战力计算：基于当前 heroes + castles 计算每个势力的真实战力
  // 此前直接读 faction.power（仅每回合 endTurn 刷新一次），导致外交面板显示滞后/偏低
  const computePower = (factionId: string): number => {
    return calculateFactionPower({ heroes, castles } as any, factionId)
  }

  // 添加一条外交互动记录到日志区
  const addLog = (factionName: string, action: DiplomacyLogEntry['action'], result: DiplomacyLogEntry['result'], message: string) => {
    const entry: DiplomacyLogEntry = {
      id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      factionName,
      action,
      result,
      message
    }
    setLogs(prev => [entry, ...prev].slice(0, 30))
  }

  // 执行外交任务（顺序解锁：完成当前任务后自动解锁下一个）
  const handleMission = (mission: DiplomacyMission) => {
    if (!canAfford(mission.cost as any, resources)) {
      ui.toast.error('资源不足，无法执行该外交任务')
      addLog(mission.factionName, 'gift', 'fail', `执行「${mission.description}」失败：资源不足`)
      return
    }
    if (!spendResources(mission.cost as any)) {
      ui.toast.error('资源扣除失败')
      return
    }
    updateFactionRelation(mission.factionId, mission.relationGain)
    // 发放任务额外奖励
    if (mission.bonus) {
      useGameStore.getState().addResources(mission.bonus)
    }
    ui.toast.success(`外交任务完成：${mission.reward}`)
    addLog(mission.factionName, 'gift', 'success', `执行「${mission.description}」成功！${mission.reward}`)
    // 推进该势力的任务进度，解锁下一个任务
    advanceMissionProgress(mission.factionId)
  }

  const handleGift = (factionId: string) => {
    const faction = factions.find(f => f.id === factionId)
    if (!faction) return

    if (!canAfford(GIFT_COST, resources)) {
      ui.toast.error('金币不足，无法送礼')
      addLog(faction.name, 'gift', 'fail', `你试图向 ${faction.name} 送礼，但金币不足（需 ${GIFT_COST.gold} 金币）`)
      return
    }

    ui.confirm(
      '确认送礼',
      `将向 ${faction.name} 赠送 ${GIFT_COST.gold} 金币，以提升 10 点友好度。\n\n当前金币: ${resources.gold}`,
      () => {
        if (!spendResources(GIFT_COST)) {
          ui.toast.error('送礼失败：金币不足')
          return
        }
        updateFactionRelation(factionId, 10)
        ui.toast.success(`向 ${faction.name} 送礼成功，友好度 +10`)
        addLog(faction.name, 'gift', 'success', `使者带着满箱金币前往 ${faction.name}，对方欣然接受，友好度 +10`)
      },
      { confirmText: '赠送', cancelText: '取消' }
    )
  }

  const handleAlliance = (factionId: string) => {
    const faction = factions.find(f => f.id === factionId)
    if (!faction || !playerFaction) return

    // ★ 实时计算双方战力（避免使用滞后的 faction.power）
    const myPower = computePower('player')
    const targetPower = computePower(factionId)
    const relation = faction.relation || 0

    const currentStatus = playerFaction.diplomacyStatus[factionId] || 'peace'
    if (currentStatus === 'alliance') {
      ui.toast.info('已经处于同盟关系')
      return
    }
    if (currentStatus !== 'peace') {
      ui.toast.error('交战状态不能直接结盟，请先求和恢复和平')
      addLog(faction.name, 'alliance', 'fail', '双方仍处于交战状态，结盟国书无法递交')
      return
    }
    if (getPlayerAllianceIds(factions).length >= MAX_PLAYER_ALLIANCES) {
      ui.toast.error(`最多只能同时维持 ${MAX_PLAYER_ALLIANCES} 个势力同盟`)
      addLog(faction.name, 'alliance', 'fail', '王国现有同盟数量已达上限')
      return
    }

    if (myPower < targetPower * 0.8) {
      ui.toast.error(`战力不足（${myPower} < ${Math.floor(targetPower * 0.8)}），对方不愿结盟`)
      addLog(faction.name, 'alliance', 'fail', `你派出使者提议结盟，但 ${faction.name} 嗤之以鼻：「你们的战力太弱，不配与我们结盟！」`)
      return
    }
    if (relation < 50) {
      ui.toast.error(`友好度不足（${relation} < 50），对方拒绝结盟`)
      addLog(faction.name, 'alliance', 'fail', `使者递交了结盟国书，但 ${faction.name} 以「双方信任不足」为由拒绝`)
      return
    }

    ui.confirm(
      '提议结盟',
      `将与 ${faction.name} 缔结同盟。\n友好度 ${relation}（≥50）· 战力 ${myPower}（≥${Math.floor(targetPower * 0.8)}）\n\n结盟后双方互不侵犯，可共同对抗敌人。`,
      () => {
        formAlliance('player', factionId)
        ui.toast.success(`与 ${faction.name} 正式结盟！`)
        addLog(faction.name, 'alliance', 'success', `${faction.name} 的领袖与你在神殿前宣誓，正式缔结同盟，永结同心`)
      },
      { confirmText: '缔结同盟', cancelText: '取消' }
    )
  }

  const handleWar = (factionId: string) => {
    const faction = factions.find(f => f.id === factionId)
    if (!faction || !playerFaction) return

    if (playerFaction.diplomacyStatus[factionId] === 'war') {
      ui.toast.info('已经处于交战状态')
      return
    }

    const peaceTurns = playerFaction.peaceTurns[factionId] || 0
    if (peaceTurns > 0) {
      ui.toast.warning(`停战期还剩 ${peaceTurns} 回合，无法宣战`)
      addLog(faction.name, 'war', 'fail', `你撕毁了停战协议想要宣战，但使者提醒你：条约还有 ${peaceTurns} 回合才到期`)
      return
    }

    ui.confirm(
      '宣战',
      `确定向 ${faction.name} 宣战吗？\n\n宣战后双方进入全面战争状态，对方势力将主动攻击你的英雄与城堡。`,
      () => {
        declareWar('player', factionId)
        ui.toast.success(`已向 ${faction.name} 宣战！`)
        addLog(faction.name, 'war', 'success', `战鼓擂响！你向 ${faction.name} 递交了宣战国书，双方剑拔弩张，战争爆发`)
      },
      { confirmText: '宣战', cancelText: '取消' }
    )
  }

  const handlePeace = (factionId: string) => {
    const faction = factions.find(f => f.id === factionId)
    if (!faction || !playerFaction) return

    if (playerFaction.diplomacyStatus[factionId] === 'peace') {
      ui.toast.info('已经处于和平状态')
      return
    }

    // ★ 实时计算双方战力（避免使用滞后的 faction.power）
    const myPower = computePower('player')
    const targetPower = computePower(factionId)

    if (myPower <= targetPower * 1.5) {
      ui.toast.error(`战力优势不足（${myPower} 需 > ${Math.floor(targetPower * 1.5)}），对方拒绝求和`)
      addLog(faction.name, 'peace', 'fail', `你派出使者求和，但 ${faction.name} 嘲笑道：「等你们打不过我们时再求和吧！」`)
      return
    }

    ui.confirm(
      '请求停战',
      `将与 ${faction.name} 协商停战。\n你的战力 ${myPower} > ${Math.floor(targetPower * 1.5)}（对方）\n\n停战后双方维持和平 30 回合，期间不得互相攻击。`,
      () => {
        const oldStatus = playerFaction.diplomacyStatus[factionId]
        makePeace('player', factionId)
        const newStatus = useGameStore.getState().factions.find(f => f.id === 'player')?.diplomacyStatus[factionId]
        if (oldStatus === 'war' && newStatus === 'peace') {
          ui.toast.success(`与 ${faction.name} 达成停战协议，维持 30 回合和平`)
          addLog(faction.name, 'peace', 'success', `${faction.name} 见识到我方的实力后，被迫签订停战协议，30 回合内互不侵犯`)
        } else {
          ui.toast.error('求和失败')
          addLog(faction.name, 'peace', 'fail', `求和谈判破裂`)
        }
      },
      { confirmText: '请求停战', cancelText: '取消' }
    )
  }

  const getDiplomacyStatus = (factionId: string) => {
    if (!playerFaction) return 'peace'
    return playerFaction.diplomacyStatus[factionId] || 'peace'
  }

  // 日志条目样式
  const getLogStyle = (action: DiplomacyLogEntry['action'], result: DiplomacyLogEntry['result']) => {
    const colorMap: Record<string, string> = {
      gift: result === 'success' ? 'text-green-300 border-green-700/40' : 'text-red-300 border-red-700/40',
      alliance: result === 'success' ? 'text-blue-300 border-blue-700/40' : 'text-red-300 border-red-700/40',
      war: result === 'success' ? 'text-red-300 border-red-700/40' : 'text-yellow-300 border-yellow-700/40',
      peace: result === 'success' ? 'text-cyan-300 border-cyan-700/40' : 'text-red-300 border-red-700/40'
    }
    return colorMap[action] || 'text-medieval-parchment border-stone-700/40'
  }

  const getActionLabel = (action: DiplomacyLogEntry['action']) => {
    const map = { gift: '🎁 送礼', alliance: '🤝 结盟', war: '⚔️ 宣战', peace: '🕊️ 求和' }
    return map[action]
  }

  const canGift = canAfford(GIFT_COST, resources)

  // 获取某势力当前可进行的任务（基于进度，顺序解锁）
  const getCurrentMission = (factionId: string): DiplomacyMission | null => {
    const progress = playerFaction?.missionProgress?.[factionId] ?? 0
    if (progress >= MISSION_TOTAL) return null // 全部完成
    const faction = factions.find(f => f.id === factionId)
    if (!faction) return null
    return buildMission(faction, progress)
  }

  // 任务类型对应的图标
  const getMissionIcon = (type: DiplomacyMission['type']) => {
    const map: Record<DiplomacyMission['type'], string> = {
      envoy: '📩',
      letters: '📜',
      trade: '🤝',
      aid: '📦',
      marriage: '💍'
    }
    return map[type]
  }

  return (
    <div className="absolute inset-0 bg-black/70 flex items-center justify-center z-50">
      <div className="bg-gradient-to-b from-stone-800 to-medieval-dark medieval-border rounded-lg w-[680px] h-[600px] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between p-3 border-b-2 border-medieval-gold">
          <div className="flex items-center gap-3">
            <Handshake className="w-6 h-6 text-medieval-gold" />
            <h2 className="text-lg font-medieval text-medieval-gold">外交</h2>
          </div>
          <button onClick={onClose} className="text-medieval-parchment hover:text-medieval-gold">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content - 双栏：左侧势力列表 / 右侧外交日志 */}
        <div className="flex-1 flex overflow-hidden">
          {/* 左侧：势力列表 */}
          <div className="w-[400px] overflow-y-auto p-3 space-y-3 border-r border-medieval-gold/30">
            {otherFactions.map(faction => {
              const status = getDiplomacyStatus(faction.id)
              const peaceTurns = playerFaction?.peaceTurns[faction.id] || 0

              return (
                <div
                  key={faction.id}
                  className="bg-stone-900/50 rounded-lg border border-medieval-gold/30 p-2.5"
                >
                  <div className="flex items-center justify-between mb-2">
                    <div>
                      <h3 className="text-medieval-parchment font-bold text-sm">{faction.name}</h3>
                      <div className="text-xs text-medieval-parchment/70">
                        友好度: <span className={
                          (faction.relation || 0) > 50 ? 'text-green-400' :
                          (faction.relation || 0) < -50 ? 'text-red-400' : 'text-yellow-400'
                        }>
                          {faction.relation || 0}
                        </span>
                      </div>
                      <div className="text-xs text-medieval-parchment/60 mt-0.5">
                        关系: {status === 'war' && '🔴 交战'}
                        {status === 'peace' && '⚪ 和平'}
                        {status === 'alliance' && '🟢 同盟'}
                        {peaceTurns > 0 && ` (停战 ${peaceTurns} 回合)`}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-xs text-medieval-parchment/70">战力</div>
                      <div className="text-base text-red-400 font-bold">{computePower(faction.id)}</div>
                    </div>
                  </div>

                  {/* 送礼成本 */}
                  <div className="mb-2">
                    <CostDisplay cost={GIFT_COST} resources={resources} />
                  </div>

                  {/* 外交任务（顺序解锁：默认第1个，完成后才出现下一个） */}
                  {status !== 'war' && (() => {
                    const progress = playerFaction?.missionProgress?.[faction.id] ?? 0
                    const currentMission = getCurrentMission(faction.id)
                    return (
                      <div className="mb-2 space-y-1">
                        <div className="text-[10px] text-medieval-gold/70 font-bold flex items-center justify-between">
                          <span>外交任务</span>
                          <span className="text-medieval-parchment/50">进度 {Math.min(progress, MISSION_TOTAL)}/{MISSION_TOTAL}</span>
                        </div>
                        {currentMission ? (
                          <button
                            key={currentMission.id}
                            onClick={() => handleMission(currentMission)}
                            disabled={!canAfford(currentMission.cost as any, resources)}
                            className="w-full text-left bg-stone-800/50 hover:bg-stone-700/50 rounded border border-medieval-gold/20 px-2 py-1.5 text-[10px] disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-medieval-parchment/90 font-bold flex-1">
                                {getMissionIcon(currentMission.type)} {currentMission.description}
                              </span>
                              <span className="text-green-400/80 shrink-0">{currentMission.reward}</span>
                            </div>
                            <div className="text-[9px] text-medieval-parchment/50 mt-0.5">
                              消耗: {Object.entries(currentMission.cost).map(([k, v]) => `${v}${k === 'gold' ? '金' : k === 'wood' ? '木' : k === 'ore' ? '矿' : k === 'food' ? '食' : k}`).join(' ')}
                            </div>
                          </button>
                        ) : (
                          <div className="w-full text-center bg-stone-800/30 rounded border border-medieval-gold/10 px-2 py-1.5 text-[10px] text-medieval-gold/60">
                            ✨ 该势力外交任务已全部完成
                          </div>
                        )}
                      </div>
                    )
                  })()}

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      onClick={() => handleGift(faction.id)}
                      disabled={!canGift}
                      className="medieval-button flex items-center justify-center gap-1 py-1.5 text-xs disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Gift className="w-3.5 h-3.5" />
                      送礼
                    </button>
                    <button
                      onClick={() => handleAlliance(faction.id)}
                      disabled={status === 'alliance'}
                      className="medieval-button flex items-center justify-center gap-1 py-1.5 text-xs disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Handshake className="w-3.5 h-3.5" />
                      同盟
                    </button>
                    <button
                      onClick={() => handleWar(faction.id)}
                      disabled={status === 'war' || peaceTurns > 0}
                      className="bg-gradient-to-b from-red-700 to-red-900 text-red-100 rounded border-2 border-red-600 flex items-center justify-center gap-1 py-1.5 text-xs hover:from-red-600 hover:to-red-800 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Flag className="w-3.5 h-3.5" />
                      宣战
                    </button>
                    <button
                      onClick={() => handlePeace(faction.id)}
                      disabled={status === 'peace'}
                      className="medieval-button flex items-center justify-center gap-1 py-1.5 text-xs disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Heart className="w-3.5 h-3.5" />
                      求和
                    </button>
                  </div>
                </div>
              )
            })}
          </div>

          {/* 右侧：外交互动日志 */}
          <div className="flex-1 flex flex-col">
            <div className="flex items-center gap-2 p-2.5 border-b border-medieval-gold/30">
              <ScrollText className="w-4 h-4 text-medieval-gold" />
              <h3 className="text-medieval-gold font-medieval text-sm">交涉记录</h3>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
              {logs.length === 0 ? (
                <div className="text-center text-medieval-parchment/50 py-8 text-xs">
                  尚无外交互动记录<br />
                  <span className="text-[10px]">进行送礼/结盟/宣战/求和后，这里会显示交涉细节</span>
                </div>
              ) : (
                logs.map(log => (
                  <div
                    key={log.id}
                    className={`bg-stone-900/60 rounded border-l-2 p-2 text-xs ${getLogStyle(log.action, log.result)}`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-bold">{getActionLabel(log.action)} · {log.factionName}</span>
                      <span className={`text-[10px] px-1.5 py-0.5 rounded ${
                        log.result === 'success' ? 'bg-green-900/50 text-green-300' : 'bg-red-900/50 text-red-300'
                      }`}>
                        {log.result === 'success' ? '成功' : '失败'}
                      </span>
                    </div>
                    <p className="text-medieval-parchment/80 leading-relaxed text-[11px]">
                      {log.message}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
