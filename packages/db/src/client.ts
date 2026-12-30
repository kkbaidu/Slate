import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate as applyMigrations } from 'drizzle-orm/node-postgres/migrator';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

/** slate_app reads and writes one business at a time; slate_auth handles sign-in. Neither owns a table. */
export type Login = 'slate_app' | 'slate_auth';

export interface Where {
  host: string;
  port?: number;
  database: string;
  ssl?: pg.PoolConfig['ssl'];
}

export function connect(where: Where, user: Login, password?: string, max = 10): pg.Pool {
  const pool = new pg.Pool({ ...where, user, password, max });
  pool.on('error', (e) => console.error('database connection lost:', e.message));
  return pool;
}

const code = (e: unknown) => (e as { code?: string }).code;

/**
 * One transaction that can see only this business's rows, retried once on a deadlock.
 * `work` may run twice, so it must do nothing outside the database.
 */
export async function asBusiness<T>(pool: pg.Pool, businessId: string, work: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
      await client.query(`SELECT set_config('app.business_id', $1, true)`, [businessId]);
      const out = await work(client);
      await client.query('COMMIT');
      return out;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      if (code(error) !== '40P01' || attempt > 1) throw error;
    } finally {
      client.release();
    }
  }
}

/** The id of the published shop at this web address, if there is one. */
export async function publishedBusiness(pool: pg.Pool, slug: string): Promise<string | undefined> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.slug', $1, true)`, [slug]);
    const { rows } = await client.query('SELECT id FROM business WHERE slug = $1 AND published', [slug]);
    await client.query('COMMIT');
    return rows[0]?.id as string | undefined;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

/** Creates the two logins if needed and applies pending migrations. Runs as the admin, never as the app. */
export async function migrate(admin: pg.ClientConfig, passwords: Partial<Record<Login, string>> = {}) {
  const client = new pg.Client(admin);
  await client.connect();
  try {
    for (const role of ['slate_app', 'slate_auth'] satisfies Login[]) {
      // Roles belong to the whole server, so another database may create one at the same moment.
      await client.query(`DO $$ BEGIN CREATE ROLE ${role} LOGIN; EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL; END $$`);
      const password = passwords[role];
      if (password) await client.query(`ALTER ROLE ${role} PASSWORD ${client.escapeLiteral(password)}`);
    }
    await applyMigrations(drizzle(client), { migrationsFolder: fileURLToPath(new URL('../migrations', import.meta.url)) });
  } finally {
    await client.end();
  }
}
