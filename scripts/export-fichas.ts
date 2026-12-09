/**
 * Exporta la ficha de clasificación de tipos.
 *
 * Los scripts de balance leen `balance/cartas.csv`, que solo trae id, nombre,
 * nombre completo, editorial, alineación y stats. La heurística de tipos de la
 * app también mira ocupación, afiliación y alias, así que el simulador necesita
 * esos campos para clasificar igual que producción.
 *
 * Este script los extrae del espejo público y escribe `balance/fichas.json`.
 * Es un snapshot determinista: se regenera a mano cuando cambie el espejo.
 *
 * Uso: npm run balance:fichas
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const MIRROR_API = 'https://akabab.github.io/superhero-api/api/all.json';
const MIRROR_CACHE = join(tmpdir(), 'heroes-all.json');
const CARDS_CSV = 'balance/cartas.csv';
const FICHAS_JSON = 'balance/fichas.json';

interface ApiHero {
  id: number;
  name: string;
  biography?: { fullName?: string; aliases?: string[] };
  work?: { occupation?: string };
  connections?: { groupAffiliation?: string };
}

interface Ficha {
  fullName?: string;
  occupation?: string;
  groupAffiliation?: string;
  aliases?: string[];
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

function catalogIds(): number[] {
  const text = readFileSync(CARDS_CSV, 'utf8').replace(/^\uFEFF/, '');
  const lines = text.trim().split(/\r?\n/);
  const header = lines[0].split(';');
  const idAt = header.indexOf('ID');
  if (idAt < 0) throw new Error(`Falta la columna «ID» en ${CARDS_CSV}.`);
  const ids: number[] = [];
  for (const line of lines.slice(1)) {
    const id = Number(line.split(';')[idAt]);
    if (Number.isInteger(id)) ids.push(id);
  }
  return ids;
}

function clean(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

async function main(): Promise<void> {
  const [mirror, ids] = [await loadMirror(), catalogIds()];
  const byId = new Map(mirror.map((hero) => [hero.id, hero]));

  const heroes: Record<string, Ficha> = {};
  let found = 0;
  for (const id of ids.sort((a, b) => a - b)) {
    const hero = byId.get(id);
    if (!hero) continue;
    found += 1;
    const ficha: Ficha = {};
    const fullName = clean(hero.biography?.fullName);
    const occupation = clean(hero.work?.occupation);
    const groupAffiliation = clean(hero.connections?.groupAffiliation);
    const aliases = (hero.biography?.aliases ?? []).map(clean).filter(Boolean);
    if (fullName) ficha.fullName = fullName;
    if (occupation) ficha.occupation = occupation;
    if (groupAffiliation) ficha.groupAffiliation = groupAffiliation;
    if (aliases.length > 0) ficha.aliases = aliases;
    heroes[String(id)] = ficha;
  }

  const payload = {
    source: MIRROR_API,
    note: 'Snapshot de los campos que usa la heurística de tipos. Regenerar con npm run balance:fichas.',
    heroes,
  };
  writeFileSync(FICHAS_JSON, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');

  const missing = ids.length - found;
  console.log(`Fichas: ${ids.length} cartas · encontradas ${found} · sin ficha ${missing}`);
  console.log(`Salida: ${FICHAS_JSON}`);
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
