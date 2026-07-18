export type BattleLogSide = 'player' | 'enemy' | 'system'
export interface BattleLog { id: string; message: string; side: BattleLogSide }

let logSequence = 0
export function makeBattleLog(message: string, side: BattleLogSide): BattleLog {
  return { id: `log_${Date.now()}_${logSequence++}`, message, side }
}
