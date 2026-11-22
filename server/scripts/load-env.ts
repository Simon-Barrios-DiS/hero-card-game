import { config } from 'dotenv';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

/**
 * Carga el entorno que administra Neon (neon env pull / neon deploy) y, como
 * respaldo, archivos locales del servidor. Nunca imprime valores.
 */
export function loadEnv(): void {
  config({
    path: [
      resolve(here, '../../.env.local'),
      resolve(here, '../../.env'),
      resolve(here, '../.env.local'),
      resolve(here, '../.env'),
    ],
    quiet: true,
  });
}

/** Migraciones, seed y herramientas de consola: siempre conexión directa. */
export function directDatabaseUrl(): string {
  loadEnv();
  const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      'Falta DATABASE_URL_UNPOOLED/DATABASE_URL. Ejecuta `neon deploy` en la raíz del proyecto o crea server/.env.',
    );
  }
  return url;
}
