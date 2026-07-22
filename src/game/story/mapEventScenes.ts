import type { NarrativeScene } from '../../types/game'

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
