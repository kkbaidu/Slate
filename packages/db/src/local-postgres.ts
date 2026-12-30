import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const dir = `${root}.pg`;
const data = `${dir}/data`;
const migrations = fileURLToPath(new URL('../migrations/', import.meta.url));

/** PostgreSQL 17 tools: PG_BIN, else Homebrew's. */
const bin = (name: string) => `${process.env.PG_BIN ?? '/opt/homebrew/opt/postgresql@17/bin'}/${name}`;
// Homebrew's server on macOS refuses to start without a valid LC_ALL.
const run = (name: string, args: string[]) =>
  execFileSync(bin(name), args, { stdio: 'pipe', env: { ...process.env, LC_ALL: 'C' } }).toString();

function running() {
  try {
    run('pg_ctl', ['-D', data, 'status']);
    return true;
  } catch {
    return false;
  }
}

/**
 * A throwaway server in .pg/, reached only through a socket in that folder
 * (no network port, no password). Returns a function that stops it.
 */
export function startPostgres(): () => void {
  if (!existsSync(bin('pg_ctl'))) throw new Error(`PostgreSQL 17 tools not found at ${bin('')}. Set PG_BIN.`);
  if (!/ 17\./.test(run('postgres', ['--version']))) throw new Error('Slate needs PostgreSQL 17.');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (!existsSync(`${data}/PG_VERSION`)) run('initdb', ['-D', data, '-U', 'slate', '--auth=trust', '--encoding=UTF8', '--locale=C']);
  if (running()) return () => {};
  run('pg_ctl', ['-D', data, '-l', `${dir}/server.log`, '-w', '-o', `-c listen_addresses='' -k '${dir}' -c max_connections=200 -c timezone=UTC`, 'start']);
  return () => run('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop']);
}

const connection = (database: string) => ({ host: dir, user: 'slate', database });

/** Drops and recreates a database, applies the migrations and returns a pool. */
export async function freshDatabase(name: string, max = 120): Promise<pg.Pool> {
  if (!/^[a-z_]+$/.test(name)) throw new Error('Bad database name.');
  const admin = new pg.Client(connection('postgres'));
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();
  const pool = new pg.Pool({ ...connection(name), max });
  for (const file of readdirSync(migrations).filter((f) => f.endsWith('.sql')).sort()) {
    await pool.query(readFileSync(`${migrations}${file}`, 'utf8'));
  }
  return pool;
}
