import type { Castle, Hero } from '../../types/game'

export function getHeroesForMapLayer(
  heroes: Hero[],
  layer: 'main' | 'dungeon',
  selectedHeroId: string | null
): Hero[] {
  if (layer === 'main') return heroes
  const selectedHero = heroes.find(hero => hero.id === selectedHeroId)
  return selectedHero ? [selectedHero] : []
}

export function getCastlesForMapLayer(castles: Castle[], layer: 'main' | 'dungeon'): Castle[] {
  return layer === 'main' ? castles : []
}
