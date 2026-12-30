/**
 * Rehearses losing the database server: dumps a sample shop, restores it into a brand-new server and
 * checks what came back. Run with `pnpm restore:check`. It touches only its own database and a
 * temporary folder, and deletes both.
 */
import { noteBox } from '@slate/api/notes';
import { adminPool, connect, localDatabase, prepareDatabase, startPostgres } from '@slate/db';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { seed } from './seed.ts';

const bin = (name: string) => `${process.env.PG_BIN ?? '/opt/homebrew/opt/postgresql@17/bin'}/${name}`;
const env = { ...process.env, LC_ALL: 'C' };
const run = (name: string, args: string[]) => execFileSync(bin(name), args, { stdio: 'pipe', env }).toString();

const stop = startPostgres();
// Short, because a socket's path has a length limit.
const temp = mkdtempSync('/tmp/slate-restore-');
const fresh = join(temp, 'data');
let started = false;
let failed = 0;
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? 'ok    ' : 'FAILED'} ${what}`);
  if (!ok) failed++;
};

try {
  await prepareDatabase('slate_restore', { recreate: true });
  await seed('slate_restore');
  const key = randomBytes(32);
  const source = adminPool('slate_restore');
  const client = (await source.query('SELECT id, business_id FROM client LIMIT 1')).rows[0];
  await source.query('INSERT INTO client_note (business_id, client_id, body) VALUES ($1, $2, $3)',
    [client.business_id, client.id, noteBox(key).seal('Allergic to ammonia.', client.id)]);

  /** Every table's rows, boiled down to one value each. */
  const fingerprint = async (db: pg.Pool) => {
    const tables = (await db.query(`SELECT schemaname || '.' || quote_ident(tablename) AS name FROM pg_tables WHERE schemaname IN ('public', 'drizzle') ORDER BY 1`)).rows;
    const out: Record<string, string> = {};
    for (const { name } of tables) {
      out[name] = (await db.query(`SELECT count(*) || ':' || md5(coalesce(string_agg(t::text, ',' ORDER BY t::text), '')) AS v FROM ${name} t`)).rows[0].v;
    }
    return out;
  };
  const guards = async (db: pg.Pool) => (await db.query(
    `SELECT (SELECT count(*) FROM pg_policies) AS policies,
            (SELECT count(*) FROM pg_class WHERE relforcerowsecurity) AS forced,
            (SELECT count(*) FROM pg_constraint WHERE contype = 'x') AS exclusions,
            (SELECT count(*) FROM information_schema.role_table_grants WHERE grantee IN ('slate_app', 'slate_auth')) AS grants`)).rows[0];
  const before = { data: await fingerprint(source), guards: await guards(source) };
  await source.end();

  const dump = join(temp, 'slate.dump');
  const began = Date.now();
  run('pg_dump', ['-h', localDatabase('postgres').host, '-U', 'slate', '-Fc', '-f', dump, 'slate_restore']);
  const dumped = Date.now() - began;

  run('initdb', ['-D', fresh, '-U', 'slate', '--auth=trust', '--encoding=UTF8', '--locale=C']);
  run('pg_ctl', ['-D', fresh, '-l', join(temp, 'server.log'), '-w', '-o', `-c listen_addresses='' -k '${temp}' -c timezone=UTC`, 'start']);
  started = true;
  // Logins belong to the server, not the database, so a dump does not carry them.
  for (const role of ['slate_app', 'slate_auth']) run('psql', ['-h', temp, '-U', 'slate', '-d', 'postgres', '-c', `CREATE ROLE ${role} LOGIN`]);
  run('createdb', ['-h', temp, '-U', 'slate', 'restored']);
  const restoring = Date.now();
  run('pg_restore', ['-h', temp, '-U', 'slate', '-d', 'restored', '--exit-on-error', dump]);
  console.log(`dump ${dumped}ms (${Math.round(statSync(dump).size / 1024)}KB), restore ${Date.now() - restoring}ms`);

  const restored = new pg.Pool({ host: temp, database: 'restored', user: 'slate' });
  const after = { data: await fingerprint(restored), guards: await guards(restored) };
  const differing = Object.keys(before.data).filter((t) => before.data[t] !== after.data[t]);
  check(!differing.length && Object.keys(after.data).length === Object.keys(before.data).length,
    `all ${Object.keys(before.data).length} tables hold the same rows ${differing.join(' ')}`);
  check(JSON.stringify(before.guards) === JSON.stringify(after.guards), `the same security rules and grants (${JSON.stringify(after.guards)})`);

  const note = (await restored.query('SELECT body FROM client_note')).rows[0].body as string;
  check(noteBox(key).open(note, client.id) === 'Allergic to ammonia.', 'a private note opens with the saved key');

  const app = connect({ host: temp, database: 'restored' }, 'slate_app');
  check((await app.query('SELECT count(*)::int AS n FROM client')).rows[0].n === 0, 'the app login sees nothing until it names a business');
  await app.end();

  const taken = (await restored.query('SELECT business_id, booking_id, subject_id, during FROM allocation WHERE active AND NOT override LIMIT 1')).rows[0];
  const refused = await restored.query('INSERT INTO allocation (business_id, booking_id, subject_id, during) VALUES ($1, $2, $3, $4)',
    [taken.business_id, taken.booking_id, taken.subject_id, taken.during]).then(() => '', (e) => e.code as string);
  check(refused === '23P01', 'a second booking on a taken time is still refused');
  await restored.end();
} finally {
  if (started) run('pg_ctl', ['-D', fresh, '-m', 'fast', '-w', 'stop']);
  rmSync(temp, { recursive: true, force: true });
  const admin = new pg.Client({ host: localDatabase('postgres').host, database: 'postgres', user: 'slate' });
  await admin.connect();
  await admin.query('DROP DATABASE IF EXISTS slate_restore WITH (FORCE)');
  await admin.end();
  stop();
}
process.exitCode = failed ? 1 : 0;
