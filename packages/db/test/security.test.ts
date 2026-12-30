import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { adminPool, asBusiness, connect, localDatabase, prepareDatabase } from '../src/index.ts';

const [mine, theirs] = [randomUUID(), randomUUID()];
let admin: pg.Pool, app: pg.Pool, auth: pg.Pool;
/** Every table that holds a business's data, read from the catalogue so none can be forgotten. */
let tables: string[];
const businessColumn = (table: string) => (table === 'business' ? 'id' : 'business_id');

/** One row in every tenant table, for each of the two businesses. */
async function seed(businessId: string, name: string) {
  const [branch, person, chair, service, client, booking] = Array.from({ length: 6 }, () => randomUUID());
  const user = `user-${name}`;
  const q = (sql: string, values: unknown[] = []) => admin.query(sql, values);
  await q(`INSERT INTO "user" (id, name, email) VALUES ($1, $2, $3)`, [user, name, `${name}@example.test`]);
  await q('INSERT INTO business (id, name, slug) VALUES ($1, $2, $2)', [businessId, name]);
  await q(`INSERT INTO branch (id, business_id, name) VALUES ($1, $2, 'Main')`, [branch, businessId]);
  await q(`INSERT INTO subject (id, business_id, branch_id, kind, name) VALUES ($1, $2, $3, 'staff', 'A')`, [person, businessId, branch]);
  await q(`INSERT INTO subject (id, business_id, branch_id, kind, name, resource_type) VALUES ($1, $2, $3, 'resource', 'Chair 1', 'chair')`, [chair, businessId, branch]);
  await q(`INSERT INTO membership (business_id, user_id, role, subject_id) VALUES ($1, $2, 'owner', $3)`, [businessId, user, person]);
  await q('INSERT INTO page_theme (business_id) VALUES ($1)', [businessId]);
  await q(`INSERT INTO service (id, business_id, name, category, price_pesewas) VALUES ($1, $2, 'Cut', 'Barber', 6000)`, [service, businessId]);
  await q(`INSERT INTO service_step (business_id, service_id, position, kind, minutes) VALUES ($1, $2, 0, 'busy', 45)`, [businessId, service]);
  await q(`INSERT INTO add_on (business_id, service_id, name, price_pesewas) VALUES ($1, $2, 'Beard', 2000)`, [businessId, service]);
  await q('INSERT INTO staff_service (business_id, subject_id, service_id) VALUES ($1, $2, $3)', [businessId, person, service]);
  await q(`INSERT INTO working_hours (business_id, subject_id, weekday, from_time, to_time) VALUES ($1, $2, 1, '08:00', '17:00')`, [businessId, person]);
  await q(`INSERT INTO hours_exception (business_id, subject_id, on_date) VALUES ($1, $2, '2027-01-04')`, [businessId, person]);
  await q(`INSERT INTO time_off (business_id, subject_id, during) VALUES ($1, $2, '[2027-02-01Z,2027-02-02Z)')`, [businessId, person]);
  await q(`INSERT INTO client (id, business_id, name, phone) VALUES ($1, $2, 'Client', '+233240000000')`, [client, businessId]);
  await q(`INSERT INTO client_note (business_id, client_id, body) VALUES ($1, $2, 'note')`, [businessId, client]);
  await q(`INSERT INTO consent (business_id, client_id, kind) VALUES ($1, $2, 'photos')`, [businessId, client]);
  await q(`INSERT INTO client_photo (business_id, client_id, storage_key) VALUES ($1, $2, 'k')`, [businessId, client]);
  await q(`INSERT INTO booking (id, business_id, branch_id, client_id, request_id, status) VALUES ($1, $2, $3, $4, 'r', 'confirmed')`, [booking, businessId, branch, client]);
  await q(`INSERT INTO booking_item (business_id, booking_id, position, name, price_pesewas, minutes) VALUES ($1, $2, 0, 'Cut', 6000, 45)`, [businessId, booking]);
  await q(`INSERT INTO allocation (business_id, booking_id, subject_id, during) VALUES ($1, $2, $3, '[2027-01-04 09:00Z,2027-01-04 09:45Z)')`, [businessId, booking, person]);
  await q(`INSERT INTO queue_entry (business_id, branch_id, name) VALUES ($1, $2, 'Walk-in')`, [businessId, branch]);
  await q(`INSERT INTO booking_event (business_id, booking_id, at, actor, kind) VALUES ($1, $2, now(), 'a', 'confirmed')`, [businessId, booking]);
  await q(`INSERT INTO audit_event (business_id, actor, action) VALUES ($1, 'a', 'created')`, [businessId]);
  await q('INSERT INTO payment_account (business_id) VALUES ($1)', [businessId]);
  await q(`INSERT INTO payment (business_id, booking_id, reference, method, amount_pesewas) VALUES ($1, $2, $3, 'momo', 100)`, [businessId, booking, name]);
  await q(`INSERT INTO message (business_id, kind, to_phone, body, dedupe_key, send_after, segments) VALUES ($1, 'booked', '1', 'x', 'k', now(), 1)`, [businessId]);
}

beforeAll(async () => {
  await prepareDatabase('slate_security', { recreate: true });
  admin = adminPool('slate_security');
  app = connect(localDatabase('slate_security'), 'slate_app');
  auth = connect(localDatabase('slate_security'), 'slate_auth');
  await seed(mine, 'mine');
  await seed(theirs, 'theirs');
  const { rows } = await admin.query(`SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'business_id'`);
  tables = ['business', ...rows.map((r) => r.table_name as string)].sort();
});
afterAll(async () => Promise.all([admin?.end(), app?.end(), auth?.end()]));

describe('one business cannot reach another', () => {
  it('tests the app login, which owns nothing and cannot skip the rules', async () => {
    const { rows } = await app.query('SELECT current_user, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user');
    expect(rows[0]).toEqual({ current_user: 'slate_app', rolsuper: false, rolbypassrls: false });
    const owned = await admin.query(`SELECT 1 FROM pg_tables WHERE tableowner IN ('slate_app', 'slate_auth')`);
    expect(owned.rowCount).toBe(0);
  });

  it('has row-level security forced, with a policy, on every tenant table', async () => {
    expect(tables).toHaveLength(25);
    const { rows } = await admin.query(
      `SELECT c.relname FROM pg_class c WHERE c.relname = ANY($1) AND c.relrowsecurity AND c.relforcerowsecurity
          AND EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid)`, [tables]);
    expect(rows.map((r) => r.relname).sort()).toEqual(tables);
  });

  it('shows only its own rows in every table', async () => {
    for (const table of tables) {
      const seen = await asBusiness(app, mine, async (c) =>
        (await c.query(`SELECT DISTINCT ${businessColumn(table)} AS b FROM ${table}`)).rows.map((r) => r.b));
      expect(seen, table).toEqual([mine]);
    }
  });

  it('shows nothing at all when no business is named', async () => {
    for (const table of tables) expect((await app.query(`SELECT 1 FROM ${table}`)).rowCount, table).toBe(0);
  });

  it('cannot change or delete another business’s rows', async () => {
    for (const table of tables) {
      const column = businessColumn(table);
      for (const sql of [`UPDATE ${table} SET ${column} = ${column} WHERE ${column} = $1`, `DELETE FROM ${table} WHERE ${column} = $1`]) {
        // Either the policy hides the row, or the login may not run that statement at all.
        const touched = await asBusiness(app, mine, async (c) => (await c.query(sql, [theirs])).rowCount)
          .catch((e: { code?: string }) => e.code);
        expect([0, '42501'], `${table}: ${sql}`).toContain(touched);
      }
    }
  });

  it('cannot write a row in another business’s name', async () => {
    const attempts = [
      `INSERT INTO client (business_id, name, phone) VALUES ($1, 'x', '1')`,
      `INSERT INTO branch (business_id, name) VALUES ($1, 'x')`,
      `INSERT INTO audit_event (business_id, actor, action) VALUES ($1, 'x', 'x')`,
    ];
    for (const sql of attempts) {
      await expect(asBusiness(app, mine, (c) => c.query(sql, [theirs])), sql).rejects.toMatchObject({ code: '42501' });
    }
  });

  it('cannot move its own row into another business', async () => {
    await expect(asBusiness(app, mine, (c) => c.query('UPDATE client SET business_id = $1', [theirs]))).rejects.toMatchObject({ code: '42501' });
  });

  it('cannot rewrite history', async () => {
    for (const table of ['booking_event', 'audit_event']) {
      await expect(asBusiness(app, mine, (c) => c.query(`DELETE FROM ${table}`)), table).rejects.toMatchObject({ code: '42501' });
      await expect(asBusiness(app, mine, (c) => c.query(`UPDATE ${table} SET actor = 'x'`)), table).rejects.toMatchObject({ code: '42501' });
    }
  });
});

describe('the two logins stay apart', () => {
  it('keeps the app away from sign-in data', async () => {
    for (const table of ['"user"', 'session', 'account', 'two_factor', 'verification']) {
      await expect(app.query(`SELECT 1 FROM ${table}`), table).rejects.toMatchObject({ code: '42501' });
    }
  });

  it('lets sign-in read memberships and nothing else about a business', async () => {
    expect((await auth.query('SELECT 1 FROM membership')).rowCount).toBe(2);
    await expect(auth.query('SELECT 1 FROM client')).rejects.toMatchObject({ code: '42501' });
    await expect(auth.query(`UPDATE membership SET role = 'owner'`)).rejects.toMatchObject({ code: '42501' });
  });
});
