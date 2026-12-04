import { HAS_FROZEN_RARITY, frozenRarityOf } from '../data/balanceTiers';
import { overallRating } from './qualities';
import type { Hero } from './types';

export type Rarity = 'SSR' | 'SR';

/**
 * Umbrales de rareza sobre la media (redondeada) de las cualidades que
 * puntúan, que es el mismo número que se muestra como valor de la carta.
 *
 * Durante el pase de valores la rareza está congelada: se usa la que tenía la
 * carta antes de normalizar (ver `src/data/balanceTiers.ts`). Estos umbrales
 * quedan como respaldo si algún día se vacía la lista congelada.
 */
export const RARITY_THRESHOLDS = {
  ssr: 96,
  sr: 80,
} as const;

/** Rareza de un héroe, o null si es común. */
export function heroRarity(hero: Hero): Rarity | null {
  if (HAS_FROZEN_RARITY) return frozenRarityOf(hero.id);
  const rating = overallRating(hero);
  if (rating >= RARITY_THRESHOLDS.ssr) return 'SSR';
  if (rating >= RARITY_THRESHOLDS.sr) return 'SR';
  return null;
}
