/**
 * Rareza congelada del catálogo.
 *
 * El pase de valores normaliza y da forma a las cinco cualidades, así que la
 * media de las cartas cambia. Si la rareza se calculara con los umbrales
 * actuales (96/80), casi todo el catálogo pasaría a común y las cuotas del mazo
 * (1 SSR / 9 SR / 20 comunes) quedarían sin sentido.
 *
 * Por eso la rareza de cada carta se congela con la que tenía antes del pase.
 * Los IDs viven en `balanceBaseline.ts`, que se regenera con
 * `npm run balance:baseline`. La app y el servidor consultan este módulo.
 *
 * Si algún día se decide recalibrar o desacoplar la rareza, basta con vaciar
 * las listas generadas: `HAS_FROZEN_RARITY` pasará a false y se volverá a los
 * umbrales por media.
 */
import { FROZEN_SR, FROZEN_SSR } from './balanceBaseline';

export type FrozenRarity = 'SSR' | 'SR';

const SSR_IDS = new Set(FROZEN_SSR);
const SR_IDS = new Set(FROZEN_SR);

/** True si hay una rareza congelada aplicable al catálogo. */
export const HAS_FROZEN_RARITY = SSR_IDS.size + SR_IDS.size > 0;

/** Rareza congelada de una carta, o null si es común / no está en la lista. */
export function frozenRarityOf(heroId: number): FrozenRarity | null {
  if (SSR_IDS.has(heroId)) return 'SSR';
  if (SR_IDS.has(heroId)) return 'SR';
  return null;
}
