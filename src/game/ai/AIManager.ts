import { executeAIDiplomacy } from './world/diplomacy'
import { executeFactionTurn } from './world/turn'

/**
 * 世界 AI 的稳定入口。具体职责拆分在 world 目录中，调用方无需感知内部结构。
 */
export class AIManager {
  static executeAITurn(factionId: string): void {
    executeFactionTurn(factionId)
  }

  static executeAIDiplomacy(factionId: string): void {
    executeAIDiplomacy(factionId)
  }
}
