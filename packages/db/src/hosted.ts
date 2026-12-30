/** A hosted database, read from the environment. Without DATABASE_HOST the local one in .pg/ is used. */
import type pg from 'pg';

export interface Hosted {
  host: string;
  port: number;
  database: string;
  ssl: false | { rejectUnauthorized: true };
}

export function hostedDatabase(env: NodeJS.ProcessEnv = process.env): Hosted | null {
  if (!env.DATABASE_HOST) return null;
  return {
    host: env.DATABASE_HOST,
    port: Number(env.DATABASE_PORT ?? 5432),
    database: env.DATABASE_NAME ?? 'slate',
    // Checked against the usual certificate authorities. Off only for a rehearsal on one machine.
    ssl: env.DATABASE_SSL === 'off' ? false : { rejectUnauthorized: true },
  };
}

export const needed = (name: string, env: NodeJS.ProcessEnv = process.env) => {
  const value = env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
};

/**
 * Runs `work` as the owner of the tables, past row security, for setting up a business. A hosted
 * database gives no superuser, and FORCE binds the owner too, so it is lifted inside one transaction
 * and put back before anyone else can see the tables.
 */
export async function asOwner<T>(admin: pg.Pool, work: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await admin.connect();
  const force = async (on: boolean) => {
    for (const table of ['business', 'branch']) await client.query(`ALTER TABLE ${table} ${on ? '' : 'NO '}FORCE ROW LEVEL SECURITY`);
  };
  try {
    await client.query('BEGIN');
    await force(false);
    const out = await work(client);
    await force(true);
    await client.query('COMMIT');
    return out;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
