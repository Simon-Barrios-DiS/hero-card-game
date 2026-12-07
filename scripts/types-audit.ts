/**
 * Auditoría de cobertura de tipos temáticos.
 *
 * Cruza `balance/cartas.csv` con el espejo público de Superhero API para
 * clasificar cada carta con la ficha completa (nombre, nombre real, ocupación,
 * grupo y alias) y compararla con la clasificación que ve el simulador, que
 * solo tiene id y nombre.
 *
 * Uso:
 *   npm run types:audit
 *   npm run types:audit -- --list          # detalla el Humano no manual
 *   npm run types:audit -- --top 200       # limita los cortes al top N
 *   npm run types:audit -- --json          # salida legible por máquina
 *
 * El espejo se cachea en `%TEMP%/heroes-all.json`; si no existe se descarga.
 * No toca la base de datos ni el catálogo: es una herramienta de lectura.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  HERO_TYPE_DEFINITIONS,
  HERO_TYPE_IDS,
  clearHeroTypeCache,
  heroTypeInfo,
  type HeroType,
  type HeroTypeInfo,
  type HeroTypeSubject,
} from '../src/data/heroTypes';

const MIRROR_API = 'https://akabab.github.io/superhero-api/api/all.json';
const MIRROR_CACHE = join(tmpdir(), 'heroes-all.json');
const CARDS_CSV = 'balance/cartas.csv';

interface ApiHero {
  id: number;
  name: string;
  biography?: { fullName?: string; aliases?: string[] };
  work?: { occupation?: string };
  connections?: { groupAffiliation?: string };
}

interface Card {
  rank: number;
  id: number;
  name: string;
}

interface Row extends Card {
  full: HeroTypeInfo;
  nameOnly: HeroTypeInfo;
}

interface Options {
  list: boolean;
  top: number | null;
  json: boolean;
}

function parseOptions(argv: string[]): Options {
  const options: Options = { list: false, top: null, json: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--list') options.list = true;
    else if (arg === '--json') options.json = true;
    else if (arg === '--top') {
      const value = Number(argv[index + 1]);
      if (!Number.isInteger(value) || value <= 0) {
        throw new Error('--top espera un entero positivo.');
      }
      options.top = value;
      index += 1;
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        [
          'Uso: npm run types:audit [-- --list] [-- --top N] [-- --json]',
          '',
          '  --list     detalla las cartas que caen en Humano por defecto',
          '  --top N    limita los cortes y el detalle al top N del catálogo',
          '  --json     imprime el resultado como JSON',
        ].join('\n'),
      );
      process.exit(0);
    } else {
      throw new Error(`Opción desconocida: ${arg}`);
    }
  }
  return options;
}

function parseCards(path: string): Card[] {
  const text = readFileSync(path, 'utf8').replace(/^\uFEFF/, '');
  const lines = text.trim().split(/\r?\n/);
  const header = lines[0].split(';');
  const indexOf = (name: string): number => {
    const index = header.indexOf(name);
    if (index < 0) throw new Error(`Falta la columna «${name}» en ${path}.`);
    return index;
  };
  const rankAt = indexOf('Rank');
  const idAt = indexOf('ID');
  const nameAt = indexOf('Nombre');

  const cards: Card[] = [];
  for (const line of lines.slice(1)) {
    const cells = line.split(';');
    const id = Number(cells[idAt]);
    const rank = Number(cells[rankAt]);
    if (!Number.isInteger(id) || !Number.isInteger(rank)) continue;
    cards.push({ id, rank, name: cells[nameAt] });
  }
  return cards;
}

async function loadMirror(): Promise<ApiHero[]> {
  if (existsSync(MIRROR_CACHE)) {
    return JSON.parse(readFileSync(MIRROR_CACHE, 'utf8')) as ApiHero[];
  }
  console.log(`Descargando espejo de Superhero API en ${MIRROR_CACHE}…`);
  const response = await fetch(MIRROR_API, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`El espejo respondió HTTP ${response.status}.`);
  const payload = (await response.json()) as ApiHero[];
  writeFileSync(MIRROR_CACHE, JSON.stringify(payload));
  return payload;
}

function subjectOf(hero: ApiHero): HeroTypeSubject {
  return {
    id: hero.id,
    name: hero.name,
    fullName: hero.biography?.fullName ?? '',
    occupation: hero.work?.occupation ?? '',
    groupAffiliation: hero.connections?.groupAffiliation ?? '',
    aliases: hero.biography?.aliases ?? [],
  };
}

function countByType(rows: Row[], pick: (row: Row) => HeroTypeInfo): Record<HeroType, number> {
  const counts = Object.fromEntries(HERO_TYPE_IDS.map((type) => [type, 0])) as Record<
    HeroType,
    number
  >;
  for (const row of rows) counts[pick(row).type] += 1;
  return counts;
}

function countBySource(rows: Row[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const row of rows) counts[row.full.source] = (counts[row.full.source] ?? 0) + 1;
  return counts;
}

function formatPercent(value: number, total: number): string {
  return total === 0 ? '0.0 %' : `${((value / total) * 100).toFixed(1)} %`;
}

function printDistribution(rows: Row[]): void {
  const full = countByType(rows, (row) => row.full);
  const nameOnly = countByType(rows, (row) => row.nameOnly);
  const total = rows.length;

  console.log('\nDistribución por tipo');
  console.log('  tipo              ficha completa       solo nombre');
  const ordered = [...HERO_TYPE_IDS].sort((a, b) => full[b] - full[a]);
  for (const type of ordered) {
    const { short, name } = HERO_TYPE_DEFINITIONS[type];
    const label = `${short} ${name}`.padEnd(15);
    console.log(
      `  ${label} ${String(full[type]).padStart(4)} (${formatPercent(full[type], total).padStart(6)})` +
        `        ${String(nameOnly[type]).padStart(4)} (${formatPercent(nameOnly[type], total).padStart(6)})`,
    );
  }
}

function printSources(rows: Row[]): void {
  const sources = countBySource(rows);
  const total = rows.length;
  const labels: Record<string, string> = {
    manual: 'mapa manual',
    heuristic: 'heurística',
    default: 'por defecto',
    random: 'aleatoria',
  };
  console.log('\nOrigen (ficha completa)');
  for (const [source, count] of Object.entries(sources).sort((a, b) => b[1] - a[1])) {
    console.log(
      `  ${(labels[source] ?? source).padEnd(12)} ${String(count).padStart(4)} (${formatPercent(count, total)})`,
    );
  }
}

function printBands(rows: Row[], top: number | null): void {
  const cuts = top ? [top] : [100, 200];
  console.log('\nCortes por ranking');
  for (const cut of cuts) {
    const band = rows.filter((row) => row.rank <= cut);
    if (band.length === 0) continue;
    const types = countByType(band, (row) => row.full);
    const sources = countBySource(band);
    const typeText = [...HERO_TYPE_IDS]
      .sort((a, b) => types[b] - types[a])
      .filter((type) => types[type] > 0)
      .map((type) => `${HERO_TYPE_DEFINITIONS[type].short} ${types[type]}`)
      .join(' · ');
    const sourceText = Object.entries(sources)
      .sort((a, b) => b[1] - a[1])
      .map(([source, count]) => `${source} ${count}`)
      .join(' · ');
    console.log(`  top ${String(cut).padStart(3)}: ${band.length} cartas · ${typeText}`);
    console.log(`           origen: ${sourceText}`);
  }
}

function printDefaults(rows: Row[], limit: number | null): void {
  const defaults = rows
    .filter((row) => row.full.type === 'humano' && row.full.source === 'default')
    .sort((a, b) => a.rank - b.rank);
  console.log(
    `\nHumano por defecto: ${defaults.length} ${defaults.length === 1 ? 'carta' : 'cartas'}`,
  );
  if (limit === 0) return;
  const visible = limit === null ? defaults : defaults.slice(0, limit);
  for (const row of visible) {
    console.log(`  ${String(row.rank).padStart(3)}. ${row.name}`);
  }
  if (limit !== null && defaults.length > visible.length) {
    console.log(`  … y ${defaults.length - visible.length} más`);
  }
}

async function main(): Promise<void> {
  const options = parseOptions(process.argv.slice(2));
  const cards = parseCards(CARDS_CSV);
  const mirror = await loadMirror();
  const byId = new Map(mirror.map((hero) => [hero.id, hero]));

  const rows: Row[] = [];
  let missing = 0;
  clearHeroTypeCache();
  for (const card of cards) {
    const hero = byId.get(card.id);
    if (!hero) {
      missing += 1;
      continue;
    }
    // El nombre y la ficha completa usan claves de caché distintas, así que
    // ambos resultados conviven sin pisarse.
    const full = heroTypeInfo(subjectOf(hero));
    const nameOnly = heroTypeInfo({ id: card.id, name: card.name });
    rows.push({ ...card, full, nameOnly });
  }

  if (options.json) {
    const top = options.top;
    const scoped = top ? rows.filter((row) => row.rank <= top) : rows;
    const full = countByType(rows, (row) => row.full);
    const nameOnly = countByType(rows, (row) => row.nameOnly);
    const defaults = scoped
      .filter((row) => row.full.type === 'humano' && row.full.source === 'default')
      .sort((a, b) => a.rank - b.rank)
      .map((row) => ({ rank: row.rank, id: row.id, name: row.name }));
    console.log(
      JSON.stringify(
        {
          cards: cards.length,
          matched: rows.length,
          missing,
          total: rows.length,
          full,
          nameOnly,
          sources: countBySource(rows),
          defaults: options.list ? defaults : defaults.length,
        },
        null,
        2,
      ),
    );
    return;
  }

  console.log('Tipos temáticos · auditoría de cobertura');
  console.log(
    `\nCatálogo: ${cards.length} cartas · con ficha: ${rows.length} · sin ficha: ${missing}`,
  );
  printDistribution(rows);
  printSources(rows);
  printBands(rows, options.top);
  const top = options.top;
  const scoped = top ? rows.filter((row) => row.rank <= top) : rows;
  if (options.list) printDefaults(scoped, null);
  else printDefaults(scoped, 0);
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
