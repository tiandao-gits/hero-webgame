import type { StoreApi } from 'zustand'
import type { AllianceWarRequest, NarrativeChoice, NarrativeNode } from '../../types/game'
import { UNIT_CONFIGS } from '../../game/config/units'
import { AudioManager } from '../../game/audio/AudioManager'
import { resolveStoryChoice } from '../../game/story/storyEffects'
import { edgeToChoice } from '../../game/story/nodeGraph'
import { canFormAllianceByStatus, playerAllianceLimitReached } from '../../game/utils/diplomacyRules'
import type { GameStore } from '../gameStore'
import { ui } from '../uiStore'

type DiplomacyActionKeys =
  | 'requestAllianceWar'
  | 'respondAllianceWar'
  | 'declareWar'
  | 'queueNarrativeScene'
  | 'resolveNarrativeChoice'
  | 'makePeace'
  | 'formAlliance'

type SetGameState = StoreApi<GameStore>['setState']
type GetGameState = StoreApi<GameStore>['getState']

export function createDiplomacyActions(
  set: SetGameState,
  get: GetGameState
): Pick<GameStore, DiplomacyActionKeys> {
  return {
    // 请求同盟协战
    requestAllianceWar: (fromFactionId, targetFactionId, targetType, targetId) => {
      const state = get()
      const fromFaction = state.factions.find(f => f.id === fromFactionId)
      const targetFaction = state.factions.find(f => f.id === targetFactionId)
      if (!fromFaction || !targetFaction) return
  
      // 检查是否是同盟关系
      if (fromFaction.diplomacyStatus[targetFactionId] !== 'alliance') return
  
      const request: AllianceWarRequest = {
        id: `req_${Date.now()}`,
        fromFactionId,
        toFactionId: targetFactionId,
        targetFactionId,
        targetType,
        targetId,
        accepted: null,
        turn: state.turn
      }
  
      set({
        allianceRequests: [...state.allianceRequests, request]
      })
    },
  
    // 响应同盟协战请求
    respondAllianceWar: (requestId, accept) => {
      const state = get()
      const request = state.allianceRequests.find(r => r.id === requestId)
      if (!request) return
  
      const updatedRequests = state.allianceRequests.map(r =>
        r.id === requestId ? { ...r, accepted: accept } : r
      )
  
      let updatedFactions = state.factions
  
      if (!accept) {
        // 拒绝协战，降低友好度
        updatedFactions = state.factions.map(f => {
          if (f.id === request.toFactionId) {
            return {
              ...f,
              relation: f.relation - 20,
              diplomacyStatus: {
                ...f.diplomacyStatus,
                [request.fromFactionId]: 'peace'
              }
            }
          }
          return f
        })
      } else {
        // 接受协战，派遣军队攻击目标
        // 这里简化处理：直接对目标造成伤害
        const targetFaction = state.factions.find(f => f.id === request.targetFactionId)
        if (targetFaction) {
          if (request.targetType === 'hero') {
            const targetHero = state.heroes.find(h => h.id === request.targetId)
            if (targetHero) {
              const damage = 30
              const updatedHeroes = state.heroes.map(h =>
                h.id === request.targetId
                  ? { ...h, hp: Math.max(0, h.hp - damage) }
                  : h
              )
              set({ heroes: updatedHeroes })
            }
          } else if (request.targetType === 'castle') {
            const targetCastle = state.castles.find(c => c.id === request.targetId)
            if (targetCastle) {
              const damage = 50
              const updatedCastles = state.castles.map(c =>
                c.id === request.targetId
                  ? { ...c, wallHp: Math.max(0, c.wallHp - damage) }
                  : c
              )
              set({ castles: updatedCastles })
            }
          }
        }
      }
  
      set({
        allianceRequests: updatedRequests,
        factions: updatedFactions
      })
    },
  
    // 宣战
    declareWar: (factionId1, factionId2) => {
      const state = get()
      const faction1 = state.factions.find(f => f.id === factionId1)
      const faction2 = state.factions.find(f => f.id === factionId2)
      if (!faction1 || !faction2) return
  
      // 检查是否在停战期
      if (faction1.peaceTurns[factionId2] && faction1.peaceTurns[factionId2] > 0) return
  
      const updatedFactions = state.factions.map(f => {
        if (f.id === factionId1) {
          return {
            ...f,
            diplomacyStatus: { ...f.diplomacyStatus, [factionId2]: 'war' as const },
            relation: -100
          }
        }
        if (f.id === factionId2) {
          return {
            ...f,
            diplomacyStatus: { ...f.diplomacyStatus, [factionId1]: 'war' as const },
            relation: -100
          }
        }
        return f
      })
  
      const involvesPlayer = factionId1 === 'player' || factionId2 === 'player'
      const aggressor = faction1.name
      const defender = faction2.name
      const aggressorHero = state.heroes.find(hero => hero.factionId === factionId1)
      const defenderCastle = state.castles.find(castle => castle.factionId === factionId2 || castle.owner === factionId2)
      const armyDescription = aggressorHero?.army.slots
        .slice(0, 5)
        .map(slot => `${UNIT_CONFIGS[slot.unitType]?.name || slot.unitType}×${slot.count}`)
        .join('、')
      const warText = `${aggressor} 已正式向 ${defender} 宣战。${aggressorHero ? `${aggressorHero.name} 正率领 ${armyDescription || '主力军团'} 集结。` : ''}${defenderCastle ? `侦察报告显示其首要方向是 ${defenderCastle.name} 附近的薄弱防线。` : ''}从现在起双方地图单位的进攻行动均处于战争状态。`
      set({
        factions: updatedFactions,
        // 节点图模式：必须提供 nodes 字段才能被 NarrativeDialog 渲染，
        // 否则 useNarrativeNode 返回兜底空上下文，UI 显示空白对话框 5 秒后自动关闭。
        // 此处构造单 dialogue 节点（无 voices，无 next），用户点击继续或 5 秒后自动关闭。
        narrativeScene: involvesPlayer ? {
          id: `war_declaration_${state.turn}_${factionId1}_${factionId2}`,
          title: '宣战书',
          speaker: `${aggressor}使者`,
          portrait: '⚔️',
          text: warText,
          mandatory: true,
          mode: 'dialogue',
          continueLabel: '确认宣战',
          choices: [],
          startNodeId: 'war_intro',
          currentNodeId: 'war_intro',
          nodes: [{
            id: 'war_intro',
            type: 'dialogue',
            speaker: `${aggressor}使者`,
            text: warText,
            end: true
          }]
        } : state.narrativeScene
      })
      AudioManager.play('warDeclare')
    },
  
    queueNarrativeScene: (scene) => set({ narrativeScene: scene }),
  
    resolveNarrativeChoice: (choiceId) => {
      const state = get()
      const scene = state.narrativeScene
      if (!scene) return

      // ===== 节点图模式：scene.nodes 存在时按节点图推进 =====
      if (scene.nodes?.length) {
        const currentNodeId = scene.currentNodeId ?? scene.startNodeId ?? scene.nodes[0].id
        const currentNode: NarrativeNode | undefined = scene.nodes.find(n => n.id === currentNodeId)

        // case 1: choice 节点 + 用户选了某个 edge
        if (currentNode?.type === 'choice') {
          const edge = currentNode.choices.find(c => c.id === choiceId)
          if (!edge) return
          // 应用 effects：把 edge 转 NarrativeChoice 传给 resolveStoryChoice
          // 显式 response: undefined 跳过旧 _playerchoice/_response 两阶段补丁
          const choiceForEffects: NarrativeChoice = edgeToChoice(edge)
          const result = resolveStoryChoice(state, choiceForEffects)
          // 跳转到 edge.next 节点；覆盖 result.patch.narrativeScene 防止被旧补丁覆盖
          // 保留 scene 的所有字段（含 nodes），仅更新 currentNodeId
          set({
            ...result.patch,
            narrativeScene: { ...scene, currentNodeId: edge.next }
          })
          if (choiceId === 'reforge_castle' || choiceId === 'reforge_field') AudioManager.play('swordReforge')
          if (result.declareWarTargetId) get().declareWar(result.declareWarTargetId, 'player')
          get().checkTasks()
          return
        }

        // case 2: dialogue 节点 + 用户点"继续"（dialogue_continue）
        if (currentNode?.type === 'dialogue' && choiceId === 'dialogue_continue') {
          if (currentNode.next) {
            // 跳到下一节点继续播放
            set({ narrativeScene: { ...scene, currentNodeId: currentNode.next } })
            return
          }
          // end 节点（无 next）：关闭场景
          // 复用 storyEffects.ts 中 dialogue_continue 的特殊处理（ending → epilogue 切换）
          // 必须传一个 id='dialogue_continue' 的 fake choice，否则 storyEffects 中
          // `choiceId === 'dialogue_continue'` 判断不成立，ending 切换不会触发
          const fakeChoice: NarrativeChoice = {
            id: 'dialogue_continue',
            label: '',
            description: ''
          }
          const result = resolveStoryChoice(state, fakeChoice)
          set({
            ...result.patch,
            // storyEffects 可能把 narrativeScene 切到 story_epilogue（result.patch.narrativeScene），
            // 否则置 null 关闭场景
            narrativeScene: result.patch.narrativeScene ?? null
          })
          get().checkTasks()
          return
        }

        // case 3: 节点图模式下收到非预期 choiceId（不应发生，兜底关闭）
        console.warn('[resolveNarrativeChoice] node-graph mode: unexpected choiceId', choiceId, 'at node', currentNodeId)
        set({ narrativeScene: null })
        return
      }

      // ===== 旧格式回退（无 nodes 字段）：保留原 resolveNarrativeChoice 行为 =====
      const choice = scene.choices?.find(candidate => candidate.id === choiceId)
      const result = resolveStoryChoice(state, choice)
      set(result.patch)
      if (choiceId === 'reforge_castle' || choiceId === 'reforge_field') AudioManager.play('swordReforge')
      if (result.declareWarTargetId) get().declareWar(result.declareWarTargetId, 'player')
      get().checkTasks()
    },
  
    // 求和
    makePeace: (factionId1, factionId2) => {
      const state = get()
      const faction1 = state.factions.find(f => f.id === factionId1)
      const faction2 = state.factions.find(f => f.id === factionId2)
      if (!faction1 || !faction2) return
  
      // 战力差异越大，求和成功率越高
      const powerDiff = faction1.power - faction2.power
      const successRate = Math.min(0.9, Math.max(0.1, powerDiff / 200 + 0.5))
  
      if (Math.random() < successRate) {
        const updatedFactions = state.factions.map(f => {
          if (f.id === factionId1) {
            return {
              ...f,
              diplomacyStatus: { ...f.diplomacyStatus, [factionId2]: 'peace' as const },
              peaceTurns: { ...f.peaceTurns, [factionId2]: 30 },
              relation: Math.min(0, f.relation + 30)
            }
          }
          if (f.id === factionId2) {
            return {
              ...f,
              diplomacyStatus: { ...f.diplomacyStatus, [factionId1]: 'peace' as const },
              peaceTurns: { ...f.peaceTurns, [factionId1]: 30 },
              relation: Math.min(0, f.relation + 30)
            }
          }
          return f
        })
  
        set({ factions: updatedFactions })
        get().checkTasks()
        return true
      }
  
      return false
    },
  
    // 结盟
    formAlliance: (factionId1, factionId2) => {
      const state = get()
      const faction1 = state.factions.find(f => f.id === factionId1)
      const faction2 = state.factions.find(f => f.id === factionId2)
      if (!faction1 || !faction2) return
      if (!canFormAllianceByStatus(state.factions, factionId1, factionId2)) {
        ui.toast.warning('只有和平状态才能结盟；交战双方必须先求和')
        return
      }
      if (playerAllianceLimitReached(state.factions, factionId1, factionId2)) {
        ui.toast.warning('玩家最多只能同时维持两个势力同盟')
        return
      }
  
      // 结盟条件：战力达到一定条件且友好值达到
      const powerCondition = faction1.power >= faction2.power * 0.8
      const relationCondition = faction2.relation >= 50
  
      if (!powerCondition || !relationCondition) return
  
      const updatedFactions = state.factions.map(f => {
        if (f.id === factionId1) {
          return {
            ...f,
            diplomacyStatus: { ...f.diplomacyStatus, [factionId2]: 'alliance' as const },
            relation: 100
          }
        }
        if (f.id === factionId2) {
          return {
            ...f,
            diplomacyStatus: { ...f.diplomacyStatus, [factionId1]: 'alliance' as const },
            relation: 100
          }
        }
        return f
      })
  
      set({ factions: updatedFactions })
      AudioManager.play('diplomacySuccess')
    },
  }
}
