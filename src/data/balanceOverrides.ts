/**
 * Capa de balance: valores definitivos de una carta por encima del catálogo.
 *
 * Los stats vienen de Superhero API y se copian a Neon al sembrar. Si se
 * editaran solo en la base de datos, el siguiente `npm run db:seed` los
 * pisaría. Este archivo es la fuente de verdad del balance y se aplica:
 *
 *  - al normalizar el catálogo en el servidor (`normalizeRemoteHero`);
 *  - al leer filas de Postgres (`heroRowToApi`, mazos y sobres);
 *  - al sembrar el catálogo (`seed-catalog.ts`);
 *  - al normalizar el catálogo en la app (`api.ts`, `CollectionProvider`).
 *
 * Aplicar dos veces el mismo override no cambia el resultado, así que la
 * doble aplicación (servidor + app) es segura.
 *
 * Para cambiar una carta, añade su ID y solo las cualidades que cambian:
 *
 * ```ts
 * export const BALANCE_OVERRIDES: BalanceOverrides = {
 *   644: { strength: 92, durability: 88 }, // Superman
 * };
 * ```
 *
 * Los valores se redondean y se limitan a 0-100. Un override vacío (`{}`) es
 * válido pero no hace nada. Este archivo no debe importar nada: lo comparten
 * la app (Metro), el Worker (esbuild) y los scripts (tsx).
 */

export type BalanceStatKey =
  | 'intelligence'
  | 'strength'
  | 'speed'
  | 'durability'
  | 'power'
  | 'combat';

export type BalanceStats = Record<BalanceStatKey, number>;

export type BalanceOverride = Partial<BalanceStats>;

export type BalanceOverrides = Readonly<Record<number, BalanceOverride>>;

/** Versión del conjunto de overrides. Súbela al aplicar un lote de balance. */
export const BALANCE_OVERRIDES_VERSION = 1;

/**
 * Overrides vigentes. Vacío a propósito: el primer lote se acuerda antes de
 * tocar stats. Las claves son el ID de la carta en el catálogo.
 */
export const BALANCE_OVERRIDES: BalanceOverrides = {};

const STAT_KEYS: readonly BalanceStatKey[] = [
  'intelligence',
  'strength',
  'speed',
  'durability',
  'power',
  'combat',
];

const clampStat = (value: number): number =>
  Math.max(0, Math.min(100, Math.round(value)));

/** Cualquier cosa con id y los seis stats: Hero de la app o fila del servidor. */
export interface OverridableHero {
  id: number;
  stats: BalanceStats;
}

/**
 * Aplica un override concreto a un héroe. Es la pieza pura y testeable: no
 * consulta el registro y no muta la entrada. Si no hay override (o no cambia
 * nada), devuelve la misma referencia.
 */
export function applyStatsOverride<T extends OverridableHero>(
  hero: T,
  override: BalanceOverride | undefined,
): T {
  if (!override) return hero;

  let stats: BalanceStats | null = null;
  for (const key of STAT_KEYS) {
    const value = override[key];
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;

    const next = clampStat(value);
    if (stats === null) {
      if (hero.stats[key] === next) continue;
      stats = { ...hero.stats };
    }
    stats[key] = next;
  }

  return stats === null ? hero : { ...hero, stats };
}

/**
 * Devuelve el héroe con los overrides vigentes aplicados. No muta la entrada
 * y, si no hay override (o no cambia nada), devuelve la misma referencia.
 */
export function applyBalanceOverride<T extends OverridableHero>(hero: T): T {
  return applyStatsOverride(hero, BALANCE_OVERRIDES[hero.id]);
}

/** Overrides de una carta, o null si no tiene ninguno. Útil para depurar. */
export function balanceOverrideOf(heroId: number): BalanceOverride | null {
  return BALANCE_OVERRIDES[heroId] ?? null;
}

/**
 * Comprueba que los overrides tengan forma válida. Devuelve la lista de
 * problemas; vacía significa que todo está bien. Pensado para scripts y tests.
 */
export function validateBalanceOverrides(): string[] {
  const problems: string[] = [];
  for (const [rawId, override] of Object.entries(BALANCE_OVERRIDES)) {
    const id = Number(rawId);
    if (!Number.isInteger(id) || id <= 0) {
      problems.push(`ID inválido: ${rawId}`);
      continue;
    }

    const entries = Object.entries(override);
    if (entries.length === 0) {
      problems.push(`La carta ${id} tiene un override vacío.`);
      continue;
    }

    for (const [key, value] of entries) {
      if (!STAT_KEYS.includes(key as BalanceStatKey)) {
        problems.push(`La carta ${id} usa una cualidad desconocida: ${key}`);
        continue;
      }
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        problems.push(`La carta ${id} tiene un valor no numérico en ${key}.`);
        continue;
      }
      if (value < 0 || value > 100) {
        problems.push(`La carta ${id} tiene ${key}=${value}; debe estar en 0-100.`);
      }
    }
  }
  return problems;
}
