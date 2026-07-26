import type { NarrativeScene } from '../../types/game'

/**
 * 构造"势力退出争锋"剧情场景（单 dialogue 节点，无语音）。
 * 仿照 diplomacyActions.ts declareWar 的场景构造模式。
 * factionNames 可为单个势力名或多个势力名（用"、"连接）。
 */
export function createFactionEliminationScene(factionNames: string): NarrativeScene {
  const isMultiple = factionNames.includes('、')
  return {
    id: `faction_eliminated_${Date.now()}`,
    title: '势力覆灭',
    speaker: '旁白',
    characterId: 'narrator',
    portrait: '💀',
    mandatory: true,
    mode: 'dialogue',
    continueLabel: '继续',
    startNodeId: 'elimination_intro',
    currentNodeId: 'elimination_intro',
    nodes: [{
      id: 'elimination_intro',
      type: 'dialogue',
      speaker: '旁白',
      characterId: 'narrator',
      text: `${factionNames} 的最后一座城堡陷落，最后的英雄倒在了战场上。${isMultiple ? '这些势力' : '该势力'}退出争锋，从此成为历史的尘埃。`,
      end: true
    }]
  }
}

export function createFatherLegacyScene(): NarrativeScene {
  return {
    id: 'map_event_father_legacy',
    title: '父亲的遗物',
    speaker: '旁白',
    characterId: 'narrator',
    portrait: '👑',
    mandatory: true,
    mode: 'dialogue',
    continueLabel: '收下遗物',
    startNodeId: 'legacy_intro',
    currentNodeId: 'legacy_intro',
    nodes: [
      {
        id: 'legacy_intro',
        type: 'dialogue',
        speaker: '旁白',
        characterId: 'narrator',
        text: '石壁后的暗格缓缓开启。尘封的王室宝箱中，静静躺着一柄宝剑和一副宝甲，狮鹫王徽依旧清晰。',
        next: 'legacy_father'
      },
      {
        id: 'legacy_father',
        type: 'dialogue',
        speaker: '先王的遗言',
        characterId: 'narrator',
        text: '“罗兰，王冠可以失去，土地可以重夺，但守护人民的誓言不可遗忘。若你找到这里，便带上它们，走完我未能走完的路。”',
        next: 'legacy_roland'
      },
      {
        id: 'legacy_roland',
        type: 'dialogue',
        speaker: '罗兰',
        characterId: 'roland',
        text: '父亲……我会让这柄剑为生者而战，让这副铠甲挡在王国之前。',
        end: true
      }
    ]
  }
}
