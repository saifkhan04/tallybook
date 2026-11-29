import type { CategoryColour } from './model.ts';

/** v8's palette upgrade. Keep these old defaults stable for database and backup upgrades. */
export function lifePaletteV8(category: {
  name?: unknown;
  icon?: unknown;
  colour?: unknown;
  deletedAt?: unknown;
}): CategoryColour | undefined {
  if (category.deletedAt !== null) return undefined;
  if (category.name === 'Self care' && category.icon === 'sparkles' && category.colour === 'pink') return 'sky';
  if (category.name === 'Charity' && category.icon === 'heart' && category.colour === 'rose') return 'green';
  return undefined;
}
