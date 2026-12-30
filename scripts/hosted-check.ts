/**
 * Rehearses a hosted database: a new server whose administrator is not a superuser, as on Azure, with
 * passwords over the network. Run with `pnpm hosted:check`. Everything it makes is deleted.
 */
import { startApi } from '@slate/api/server';
import { asOwner, connect, migrate } from '@slate/db';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';

const bin = (name: string) => `${process.env.PG_BIN ?? '/opt/homebrew/opt/postgresql@17/bin'}/${name}`;
const run = (name: string, args: string[]) => execFileSync(bin(name), args, { stdio: 'pipe', env: { ...process.env, LC_ALL: 'C' } });
const secret = () => randomBytes(18).toString('base64url');

const temp = mkdtempSync('/tmp/slate-hosted-');
const data = join(temp, 'data');
const port = 5433;
const [rootPassword, adminPassword] = [secret(), secret()];
const passwords = { slate_app: secret(), slate_auth: secret() };
let started = false;
let failed = 0;
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? 'ok    ' : 'FAILED'} ${what}`);
  if (!ok) failed++;
};

try {
  writeFileSync(join(temp, 'password'), rootPassword, { mode: 0o600 });
  run('initdb', ['-D', data, '-U', 'root', '--auth=scram-sha-256', `--pwfile=${join(temp, 'password')}`, '--encoding=UTF8', '--locale=C']);
  run('pg_ctl', ['-D', data, '-l', join(temp, 'server.log'), '-w', '-o', `-p ${port} -c listen_addresses=127.0.0.1 -k '${temp}' -c timezone=UTC`, 'start']);
  started = true;
  const where = { host: '127.0.0.1', port, database: 'slate' };
  const root = new pg.Client({ ...where, database: 'postgres', user: 'root', password: rootPassword });
  await root.connect();
  await root.query(`CREATE ROLE slateadmin LOGIN CREATEROLE CREATEDB PASSWORD ${root.escapeLiteral(adminPassword)}`);
  await root.query('CREATE DATABASE slate OWNER slateadmin');
  await root.end();

  const admin = { ...where, user: 'slateadmin', password: adminPassword };
  await migrate(admin, passwords);
  await migrate(admin, passwords);
  check(true, 'the migrations run without a superuser, and run again safely');

  const owner = new pg.Pool(admin);
  const business = randomUUID();
  const insert = `INSERT INTO business (id, name, slug, published) VALUES ('${business}', 'Rehearsal', 'rehearsal', true)`;
  const plain = await owner.query(insert).then(() => 'allowed', () => 'refused');
  check(plain === 'refused', 'row security binds the administrator in ordinary use');
  await asOwner(owner, async (c) => {
    await c.query(insert);
    await c.query(`INSERT INTO branch (business_id, name) VALUES ($1, 'Main')`, [business]);
  });
  const forced = await owner.query(`SELECT count(*)::int AS n FROM pg_class WHERE relname IN ('business', 'branch') AND relforcerowsecurity`);
  check(forced.rows[0].n === 2, 'setting up a shop works, and row security is back afterwards');
  await owner.end();

  const app = connect(where, 'slate_app', passwords.slate_app);
  check((await app.query('SELECT count(*)::int AS n FROM business')).rows[0].n === 0, 'the app login signs in with its password and sees nothing by itself');
  await app.end();

  const server = startApi({
    database: { ...where, passwords }, secret: randomBytes(32).toString('hex'), notesKey: randomBytes(32),
    origin: 'https://slate.example', port: 5231, uploads: join(temp, 'uploads'),
  });
  await new Promise((resolve) => server.once('listening', resolve));
  const page = await fetch('http://127.0.0.1:5231/api/public/rehearsal');
  check(page.status === 200, 'the API serves the shop from the hosted database');
  server.close();
} finally {
  if (started) run('pg_ctl', ['-D', data, '-m', 'immediate', '-w', 'stop']);
  rmSync(temp, { recursive: true, force: true });
}
// The API keeps its pools open.
process.exit(failed ? 1 : 0);
