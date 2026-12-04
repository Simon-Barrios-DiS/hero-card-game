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
 * Hay dos capas, en este orden:
 *  1. `BALANCE_BASELINE`: el pase mecánico de las 563 cartas, generado por
 *     `npm run balance:baseline`. No se edita a mano.
 *  2. `BALANCE_OVERRIDES`: los ajustes manuales de esta carta. Manda sobre la
 *     línea base.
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
 * válido pero no hace nada. Este archivo solo importa tipos y datos: lo
 * comparten la app (Metro), el Worker (esbuild) y los scripts (tsx).
 */
import { BALANCE_BASELINE } from './balanceBaseline';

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

/** Versión del conjunto de overrides manuales. Súbela al aplicar un lote. */
export const BALANCE_OVERRIDES_VERSION = 1;

/**
 * Overrides manuales vigentes. Vacío hasta que un lote lo necesite: la línea
 * base ya deja el catálogo en la escala común. Las claves son el ID de la carta.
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
 * Devuelve el héroe con la línea base y los overrides manuales aplicados. No
 * muta la entrada y, si nada cambia, devuelve la misma referencia.
 */
export function applyBalanceOverride<T extends OverridableHero>(hero: T): T {
  const withBaseline = applyStatsOverride(hero, BALANCE_BASELINE[hero.id]);
  return applyStatsOverride(withBaseline, BALANCE_OVERRIDES[hero.id]);
}

/**
 * Override efectivo de una carta (línea base + manual), o null si no tiene
 * ninguno. Útil para depurar.
 */
export function balanceOverrideOf(heroId: number): BalanceOverride | null {
  const baseline = BALANCE_BASELINE[heroId];
  const manual = BALANCE_OVERRIDES[heroId];
  if (!baseline && !manual) return null;
  return { ...baseline, ...manual };
}

/**
 * Comprueba que la línea base y los overrides manuales tengan forma válida.
 * Devuelve la lista de problemas; vacía significa que todo está bien.
 */
export function validateBalanceOverrides(): string[] {
  return [
    ...validateMap(BALANCE_BASELINE, 'línea base'),
    ...validateMap(BALANCE_OVERRIDES, 'override manual'),
  ];
}

function validateMap(
  overrides: BalanceOverrides,
  label: string,
): string[] {
  const problems: string[] = [];
  for (const [rawId, override] of Object.entries(overrides)) {
    const id = Number(rawId);
    if (!Number.isInteger(id) || id <= 0) {
      problems.push(`ID inválido en ${label}: ${rawId}`);
      continue;
    }

    const entries = Object.entries(override);
    if (entries.length === 0) {
      problems.push(`La carta ${id} tiene un ${label} vacío.`);
      continue;
    }

    for (const [key, value] of entries) {
      if (!STAT_KEYS.includes(key as BalanceStatKey)) {
        problems.push(`La carta ${id} usa una cualidad desconocida en ${label}: ${key}`);
        continue;
      }
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        problems.push(`La carta ${id} tiene un valor no numérico en ${key} (${label}).`);
        continue;
      }
      if (value < 0 || value > 100) {
        problems.push(`La carta ${id} tiene ${key}=${value}; debe estar en 0-100 (${label}).`);
      }
    }
  }
  return problems;
}
