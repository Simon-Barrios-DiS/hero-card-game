import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { SEED_HEROES } from '../../src/data/seedHeroes';
import { applyBalanceOverride } from '../../src/data/balanceOverrides';
import { heroes } from '../src/db/schema';
import { normalizeRemoteHero, type Hero } from '../src/lib/heroes';
import { directDatabaseUrl } from './load-env';

const MIRROR_API = 'https://akabab.github.io/superhero-api/api/all.json';
const UPSERT_CHUNK = 150;

async function fetchCatalog(): Promise<unknown[]> {
  const response = await fetch(MIRROR_API, {
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error(`El catálogo respondió HTTP ${response.status}`);
  }
  const payload: unknown = await response.json();
  if (!Array.isArray(payload)) {
    throw new Error('El catálogo recibido no es una lista.');
  }
  return payload;
}

function toRow(hero: Hero) {
  const resolved = applyBalanceOverride(hero);
  return {
    id: resolved.id,
    name: resolved.name,
    fullName: resolved.fullName,
    publisher: resolved.publisher,
    alignment: resolved.alignment,
    imageUrl: resolved.imageUrl,
    stats: resolved.stats,
    firstAppearance: resolved.firstAppearance,
    aliases: resolved.aliases,
    occupation: resolved.occupation,
    base: resolved.base,
    groupAffiliation: resolved.groupAffiliation,
    appearance: resolved.appearance,
    updatedAt: new Date(),
  };
}

async function main() {
  const url = directDatabaseUrl();

  console.log('Descargando catálogo público…');
  const payload = await fetchCatalog();

  const byId = new Map<number, Hero>();
  for (const raw of payload) {
    const hero = normalizeRemoteHero(raw);
    if (hero) byId.set(hero.id, hero);
  }

  // La selección curada de la app manda sobre el dataset remoto.
  for (const hero of SEED_HEROES) byId.set(hero.id, hero as Hero);

  const rows = [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
  if (rows.length < 20) {
    throw new Error(`Catálogo sospechosamente pequeño: ${rows.length} héroes.`);
  }

  const pool = new Pool({ connectionString: url, max: 4 });
  const db = drizzle(pool);

  try {
    let written = 0;
    for (let index = 0; index < rows.length; index += UPSERT_CHUNK) {
      const chunk = rows.slice(index, index + UPSERT_CHUNK).map(toRow);
      await db
        .insert(heroes)
        .values(chunk)
        .onConflictDoUpdate({
          target: heroes.id,
          set: {
            name: sql`excluded.name`,
            fullName: sql`excluded.full_name`,
            publisher: sql`excluded.publisher`,
            alignment: sql`excluded.alignment`,
            imageUrl: sql`excluded.image_url`,
            stats: sql`excluded.stats`,
            firstAppearance: sql`excluded.first_appearance`,
            aliases: sql`excluded.aliases`,
            occupation: sql`excluded.occupation`,
            base: sql`excluded.base`,
            groupAffiliation: sql`excluded.group_affiliation`,
            appearance: sql`excluded.appearance`,
            updatedAt: new Date(),
          },
        });
      written += chunk.length;
      console.log(`  ${written}/${rows.length} héroes`);
    }

    console.log(`Catálogo sembrado: ${written} héroes en Postgres.`);
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
