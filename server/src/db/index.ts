import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import * as schema from './schema';

export type Database = NodePgDatabase<typeof schema>;

export interface DbConnection {
  client: Client;
  db: Database;
}

/**
 * Crea una conexión por petición. Hyperdrive mantiene el pool real de
 * conexiones, así que abrir/cerrar un cliente es barato.
 */
export async function createDb(connectionString: string): Promise<DbConnection> {
  const client = new Client({ connectionString });
  await client.connect();
  const db = drizzle(client, { schema });
  return { client, db };
}
