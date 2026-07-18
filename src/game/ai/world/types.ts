import { Position } from '../../../types/game'

export type AIDecision = 'explore' | 'attack' | 'defend' | 'retreat' | 'diplomacy' | 'develop'

export interface AITarget {
  type: 'hero' | 'castle' | 'resource' | 'monster' | 'tribe'
  id: string
  position: Position
  priority: number
}
