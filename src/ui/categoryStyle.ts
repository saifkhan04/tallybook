import type { CSSProperties } from 'react';
import type { CategoryColour } from '../domain/model.ts';

/** CSS variables (`--ink`, `--tint`) that colour a category's icon, chip or bar in the current theme. */
export function categoryStyle(colour: CategoryColour): CSSProperties {
  return {
    '--ink': `var(--cat-${colour}-ink)`,
    '--tint': `var(--cat-${colour}-tint)`,
  } as CSSProperties;
}
