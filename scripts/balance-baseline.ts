/**
 * Genera `src/data/balanceBaseline.ts` a partir del catálogo crudo.
 *
 * Uso: npm run balance:baseline
 *
 * El catálogo crudo se descarga del espejo público de Superhero API. No se lee
 * de Postgres ni del Worker a propósito: así el generador siempre parte de los
 * mismos valores, aunque la base ya tenga aplicada una línea base anterior.
 *
 * El archivo generado contiene:
 *  - `BALANCE_BASELINE`: los stats finales (normalizados + formados) de las 563
 *    cartas, como overrides absolutos e idempotentes;
 *  - `FROZEN_SSR` / `FROZEN_SR`: los IDs que conservan su rareza actual, para
 *    que el pase de valores no rompa las cuotas del mazo.
 */
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { SEED_HEROES } from '../src/data/seedHeroes';
import {
  ACTIVE_STAT_KEYS,
  TARGET_MEAN,
  TARGET_SD,
  classifyRole,
  measureScales,
  normalizeStats,
  profileOf,
  rarityOfStats,
  shapeStats,
} from './balance-values';
import type { ActiveStats, RoleId } from './balance-values';

const MIRROR_API = 'https://akabab.github.io/superhero-api/api/all.json';
const OUT_PATH = join(process.cwd(), 'src/data/balanceBaseline.ts');
const VERSION = 1;

interface RawHero {
  id: number;
  name: string;
  powerstats: Record<string, unknown>;
}

const clampStat = (value: unknown): number => {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.max(0, Math.min(100, Math.round(number)));
};

function statsOf(raw: RawHero): ActiveStats {
  return {
    intelligence: clampStat(raw.powerstats.intelligence),
    strength: clampStat(raw.powerstats.strength),
    speed: clampStat(raw.powerstats.speed),
    durability: clampStat(raw.powerstats.durability),
    combat: clampStat(raw.powerstats.combat),
  };
}

async function fetchCatalog(): Promise<RawHero[]> {
  console.log(`Descargando catálogo crudo: ${MIRROR_API}`);
  const response = await fetch(MIRROR_API, { headers: { Accept: 'application/json' } });
  if (!response.ok) {
    throw new Error(`El catálogo respondió HTTP ${response.status}.`);
  }
  const payload: unknown = await response.json();
  if (!Array.isArray(payload)) {
    throw new Error('El catálogo recibido no es una lista.');
  }

  const heroes: RawHero[] = [];
  for (const value of payload) {
    if (value === null || typeof value !== 'object') continue;
    const raw = value as Record<string, unknown>;
    const id = Number(raw.id);
    const name = typeof raw.name === 'string' ? raw.name.trim() : '';
    const powerstats =
      raw.powerstats !== null && typeof raw.powerstats === 'object'
        ? (raw.powerstats as Record<string, unknown>)
        : null;
    if (!Number.isInteger(id) || id <= 0 || !name || !powerstats) continue;
    heroes.push({ id, name, powerstats });
  }

  heroes.sort((a, b) => a.id - b.id);
  return heroes;
}

const ROLE_LABELS: Record<RoleId, string> = {
  Cubretodo: 'Cubretodo',
  Cristal: 'Cristal',
  Triple: 'Triple',
  Dual: 'Dual',
  Especialista: 'Especialista',
  Versátil: 'Versátil',
  Equilibrado: 'Equilibrado',
  Base: 'Base',
};

function roleCounts(stats: readonly ActiveStats[]): string {
  const counts = new Map<RoleId, number>();
  for (const card of stats) {
    const role = classifyRole(card);
    counts.set(role, (counts.get(role) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es'))
    .map(([role, count]) => `${ROLE_LABELS[role]} ${count}`)
    .join(' · ');
}

function entryOf(stats: ActiveStats): string {
  return ACTIVE_STAT_KEYS.map((key) => `${key}: ${stats[key]}`).join(', ');
}

function formatIdList(ids: readonly number[]): string {
  if (ids.length === 0) return '[]';
  const lines: string[] = [];
  for (let index = 0; index < ids.length; index += 12) {
    lines.push(`  ${ids.slice(index, index + 12).join(', ')},`);
  }
  return `[\n${lines.join('\n')}\n]`;
}

function buildFile(
  heroes: readonly RawHero[],
  finalStats: readonly ActiveStats[],
  ssr: readonly number[],
  sr: readonly number[],
): string {
  const entries = heroes
    .map((hero, index) => `  ${hero.id}: { ${entryOf(finalStats[index]!)} },`)
    .join('\n');

  return `/**
 * GENERADO por scripts/balance-baseline.ts — no editar a mano.
 *
 * Línea base de balance: stats normalizados a media ${TARGET_MEAN} / desviación ${TARGET_SD}
 * y pasados por las reglas de forma de scripts/balance-values.ts.
 *
 * Se aplica antes que los overrides manuales de \`balanceOverrides.ts\`. Es una
 * capa absoluta e idempotente: aplicar dos veces el mismo valor no cambia nada.
 *
 * Para cambiar una carta, no toques este archivo: añade su ID a
 * \`src/data/balanceOverrides.ts\`. Para regenerar la línea base:
 *
 *   npm run balance:baseline
 */
import type { BalanceOverrides } from './balanceOverrides';

export const BALANCE_BASELINE_VERSION = ${VERSION};

export const BALANCE_BASELINE: BalanceOverrides = {
${entries}
};

/** IDs que conservan la rareza SSR de antes del pase de valores. */
export const FROZEN_SSR: readonly number[] = ${formatIdList(ssr)};

/** IDs que conservan la rareza SR de antes del pase de valores. */
export const FROZEN_SR: readonly number[] = ${formatIdList(sr)};
`;
}

async function main(): Promise<void> {
  const heroes = await fetchCatalog();
  if (heroes.length < 500) {
    throw new Error(`Catálogo sospechosamente pequeño: ${heroes.length} héroes.`);
  }

  const rawStats = heroes.map(statsOf);
  const scales = measureScales(rawStats);
  const normalized = rawStats.map((stats) => normalizeStats(stats, scales));
  const finalStats = normalized.map((stats, index) => shapeStats(stats, heroes[index]!.id));

  const ssr: number[] = [];
  const sr: number[] = [];
  heroes.forEach((hero, index) => {
    const tier = rarityOfStats(rawStats[index]!);
    if (tier === 'SSR') ssr.push(hero.id);
    else if (tier === 'SR') sr.push(hero.id);
  });

  await writeFile(OUT_PATH, buildFile(heroes, finalStats, ssr, sr), 'utf8');

  // Aviso si la selección curada difiere del espejo: la línea base manda igual.
  const byId = new Map(heroes.map((hero, index) => [hero.id, rawStats[index]!]));
  let curatedDifferences = 0;
  for (const hero of SEED_HEROES) {
    const raw = byId.get(hero.id);
    if (!raw) continue;
    if (ACTIVE_STAT_KEYS.some((key) => raw[key] !== hero.stats[key])) {
      curatedDifferences += 1;
    }
  }

  const totals = finalStats.map((stats) => profileOf(stats).total);
  const sorted = [...totals].sort((a, b) => a - b);
  const percentile = (p: number) => {
    const position = ((sorted.length - 1) * p) / 100;
    const lower = Math.floor(position);
    const upper = Math.ceil(position);
    if (lower === upper) return sorted[lower] ?? 0;
    const weight = position - lower;
    return (sorted[lower] ?? 0) * (1 - weight) + (sorted[upper] ?? 0) * weight;
  };

  console.log(`Héroes: ${heroes.length}`);
  console.log(
    `Escala de entrada: ${ACTIVE_STAT_KEYS.map((key) => `${key} ${scales[key].mean.toFixed(1)}±${scales[key].sd.toFixed(1)}`).join(' · ')}`,
  );
  console.log(`Roles finales: ${roleCounts(finalStats)}`);
  console.log(
    `Totales p10/p50/p90: ${percentile(10).toFixed(0)}/${percentile(50).toFixed(0)}/${percentile(90).toFixed(0)}`,
  );
  console.log(`Rareza congelada: ${ssr.length} SSR · ${sr.length} SR · ${heroes.length - ssr.length - sr.length} comunes`);
  if (curatedDifferences > 0) {
    console.log(
      `Aviso: ${curatedDifferences} héroes de SEED_HEROES difieren del espejo; la línea base usa el espejo.`,
    );
  }
  console.log(`Escrito: ${OUT_PATH}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
