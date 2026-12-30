import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { migrate } from './client.ts';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const dir = `${root}.pg`;
const data = `${dir}/data`;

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

/** Where the local server is, for `connect`. */
export const localDatabase = (database: string) => ({ host: dir, database });

const admin = (database: string) => ({ ...localDatabase(database), user: 'slate' });

/** Creates the database if it is missing and brings it up to date. */
export async function prepareDatabase(name: string, { recreate = false } = {}) {
  if (!/^[a-z0-9_]+$/.test(name)) throw new Error('Bad database name.');
  const client = new pg.Client(admin('postgres'));
  await client.connect();
  try {
    if (recreate) await client.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    const found = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (!found.rowCount) await client.query(`CREATE DATABASE ${name}`);
  } finally {
    await client.end();
  }
  await migrate(admin(name));
}

/** The owner of the tables, for test set-up and the local command line only. */
export const adminPool = (database: string, max = 10) => new pg.Pool({ ...admin(database), max });
