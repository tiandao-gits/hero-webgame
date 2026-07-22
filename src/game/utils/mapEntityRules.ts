import type { MapEntity } from '../../types/game'

/** 可在行进途中自动拾取的实体不应阻断路径扩展。 */
export function blocksPathTraversal(entity: MapEntity): boolean {
  return entity.type !== 'resource' && entity.type !== 'chest'
}
