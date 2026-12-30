/** Phase 5: what a script, or a rush, can do to the addresses anyone can reach. */
import { randomBytes } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { diskStorage } from '@slate/adapters';
import { adminPool, connect, localDatabase, prepareDatabase } from '@slate/db';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addAccount } from '../src/accounts.ts';
import { createApp, makeAuth } from '../src/app.ts';

const ORIGIN = 'http://localhost:5200';
const SECRET = randomBytes(32).toString('hex');
const PASSWORD = randomBytes(18).toString('base64url');
/** Monday 4 January 2027, 07:00 in Accra. */
const MONDAY = Date.parse('2027-01-04T07:00:00Z');
const HOUR = 3_600_000;

let admin: pg.Pool, app: pg.Pool, signIn: pg.Pool;
let api: ReturnType<typeof createApp>;
let now = MONDAY;
let cut: string, business: string;
const people: string[] = [];
let cookie = '';

async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await api.request(`${ORIGIN}/api${path}`, {
    method,
    headers: { origin: ORIGIN, ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  const json = (res.headers.get('content-type') ?? '').includes('json');
  return { status: res.status, body: (json ? await res.json() : null) as any, headers: res.headers };
}
const shop = (path: string, body: unknown) => call('POST', `/public/mine/${path}`, body);
const secret = () => randomBytes(32).toString('base64url');
const hold = async (start: number, person: string, token = secret()) =>
  ({ token, ...(await shop('hold', { token, services: [cut], person, start })) });
const count = (statuses: number[]) => statuses.reduce<Record<number, number>>((all, s) => ({ ...all, [s]: (all[s] ?? 0) + 1 }), {});

beforeAll(async () => {
  await prepareDatabase('slate_abuse', { recreate: true });
  admin = adminPool('slate_abuse');
  // The same pool sizes as the running server.
  app = connect(localDatabase('slate_abuse'), 'slate_app');
  signIn = connect(localDatabase('slate_abuse'), 'slate_auth');
  const auth = makeAuth(signIn, { secret: SECRET, origin: ORIGIN, rateLimit: false });
  api = createApp({
    auth, app, signIn, origin: ORIGIN, storage: diskStorage(mkdtempSync(join(tmpdir(), 'slate-abuse-'))),
    clock: () => new Date(now), notesKey: randomBytes(32),
  });
  business = (await admin.query(`INSERT INTO business (name, slug) VALUES ('mine', 'mine') RETURNING id`)).rows[0].id;
  await admin.query(`INSERT INTO branch (business_id, name) VALUES ($1, 'Main')`, [business]);
  const make = { auth: makeAuth(signIn, { secret: SECRET, origin: ORIGIN, allowSignUp: true, rateLimit: false }), app };
  await addAccount(make, { businessId: business, role: 'owner', name: 'owner', email: 'owner@example.test', password: PASSWORD });
  const signedIn = await call('POST', '/auth/sign-in/email', { email: 'owner@example.test', password: PASSWORD });
  cookie = signedIn.headers.getSetCookie().map((line) => line.split(';')[0]).join('; ');
  // Turned on after signing in: the second step itself is covered in api.test.ts.
  await admin.query(`UPDATE "user" SET two_factor_enabled = true WHERE email = 'owner@example.test'`);
  const owner = (method: string, path: string, body: unknown) => call(method, path, body, { cookie });
  await owner('PUT', '/setup/shop', { name: 'Fade House', slug: 'mine', description: '', address: '', phone: '', accent: 'teal', cancelNoticeHours: 6 });
  await owner('PUT', '/setup/chairs', { count: 8 });
  cut = (await owner('POST', '/setup/services', { name: 'Haircut', category: 'Barber', price: 6000, minutes: 30, needsChair: true })).body.id;
  const days = [1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, from: '08:00', to: '17:00' }));
  for (let i = 0; i < 6; i++) {
    people.push((await owner('POST', '/setup/people', { name: `Barber ${i}`, title: 'Barber', serviceIds: [cut], days })).body.id);
  }
  expect((await owner('POST', '/setup/publish', { published: true })).status).toBe(200);
});
afterAll(async () => Promise.all([admin?.end(), app?.end(), signIn?.end()]));
// Each test starts with an empty diary, past every per-minute window.
beforeEach(async () => {
  now += HOUR / 4;
  await admin.query('TRUNCATE booking, queue_entry CASCADE');
});

const tomorrow = Date.parse('2027-01-05T09:00:00Z');

describe('a rush on the public pages', () => {
  it('gives one slot to exactly one of 100 people asking at once', async () => {
    const results = await Promise.all(Array.from({ length: 100 }, () => hold(tomorrow, people[0]!)));
    const statuses = count(results.map((r) => r.status));
    expect(statuses[200], JSON.stringify(statuses)).toBe(1);
    expect(Object.keys(statuses).every((s) => ['200', '409', '429'].includes(s)), JSON.stringify(statuses)).toBe(true);
  });

  it('lets six people book six different barbers for the same instant', async () => {
    const results = await Promise.all(people.map((p) => hold(tomorrow, p)));
    expect(count(results.map((r) => r.status))).toEqual({ 200: 6 });
  });

  it('holds no more than 30 times at once, even when asked all together', async () => {
    const starts = Array.from({ length: 10 }, (_, i) => tomorrow + i * HOUR / 2);
    const results = await Promise.all(starts.flatMap((start) => people.map((p) => hold(start, p))));
    const held = (await admin.query(`SELECT count(*)::int AS n FROM booking WHERE status = 'held'`)).rows[0].n;
    expect(held, JSON.stringify(count(results.map((r) => r.status)))).toBeLessThanOrEqual(30);
  });

  it('lets customers back in a minute after a flood, even if the flood carries on', async () => {
    const flood = () => Promise.all(Array.from({ length: 80 }, () => shop('hold', { token: secret(), services: [cut], person: people[0], start: 0 })));
    await flood();
    now += 40_000;
    expect((await flood()).every((r) => r.status === 429)).toBe(true);
    now += 25_000;
    expect((await hold(tomorrow, people[0]!)).status).toBe(200);
  });

  it('keeps one phone number to three bookings when it confirms many at once', async () => {
    const held = [];
    for (let i = 0; i < 8; i++) held.push(await hold(tomorrow + i * HOUR, people[0]!));
    await Promise.all(held.map((h) => shop('confirm', { token: h.token, name: 'Ama', phone: '0240000001' })));
    expect((await admin.query(`SELECT count(*)::int AS n FROM booking WHERE status = 'confirmed'`)).rows[0].n).toBe(3);
  });

  it('takes only so many new online bookings an hour, whatever numbers are made up', async () => {
    // Twenty-five different people, each with their own number, confirming all at once.
    const held = [];
    for (let i = 0; i < 25; i++) held.push(await hold(tomorrow + Math.floor(i / 6) * HOUR, people[i % 6]!));
    const done = await Promise.all(held.map((h, i) => shop('confirm', { token: h.token, name: 'Ama', phone: `02400020${String(i).padStart(2, '0')}` })));
    expect(count(done.map((d) => d.status))).toEqual({ 200: 20, 429: 5 });
    expect(done.find((d) => d.status === 429)!.body.error).toBe('shop_full');

    // The shop's own staff are never limited, and an hour later customers can book again.
    now += HOUR + 60_000;
    const later = await hold(tomorrow + 6 * HOUR, people[0]!);
    expect((await shop('confirm', { token: later.token, name: 'Ama', phone: '0240002099' })).status).toBe(200);
  });

  it('stops at sixty in a day, even spread out', async () => {
    let taken = 0;
    for (let round = 0; round < 4; round++) {
      now += HOUR + 60_000;
      for (let i = 0; i < 18; i++) {
        const day = Date.parse(`2027-01-0${6 + round < 10 ? 6 + round : 9}T09:00:00Z`);
        const held = await hold(day + Math.floor(i / 6) * HOUR, people[i % 6]!);
        const done = await shop('confirm', { token: held.token, name: 'Ama', phone: `024000${round}${String(i).padStart(3, '0')}` });
        if (done.status === 200) taken++;
      }
    }
    expect(taken).toBe(60);
  });

  it('keeps the queue to its size', async () => {
    await call('POST', '/day/queue/open', { open: true }, { cookie });
    const joins = await Promise.all(Array.from({ length: 60 }, (_, i) =>
      shop('queue/join', { token: secret(), name: 'Kofi', phone: `02400010${String(i).padStart(2, '0')}`, serviceId: cut })));
    const n = (await admin.query('SELECT count(*)::int AS n FROM queue_entry')).rows[0].n;
    expect(n, JSON.stringify(count(joins.map((j) => j.status)))).toBeGreaterThan(0);
    expect(n).toBeLessThanOrEqual(30);
  });
});

describe('sign-in behind our web server', () => {
  it('counts wrong guesses for each address, so a stranger cannot shut everyone out', async () => {
    const guarded = createApp({
      auth: makeAuth(signIn, { secret: SECRET, origin: ORIGIN, ipHeader: 'x-real-ip' }), app, signIn, origin: ORIGIN,
      storage: diskStorage(mkdtempSync(join(tmpdir(), 'slate-abuse-'))), notesKey: randomBytes(32),
    });
    const guess = async (from: string) => (await guarded.request(`${ORIGIN}/api/auth/sign-in/email`, {
      method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json', 'x-real-ip': from },
      body: JSON.stringify({ email: 'owner@example.test', password: 'not-the-password' }),
    })).status;
    const stranger = [];
    for (let i = 0; i < 6; i++) stranger.push(await guess('203.0.113.9'));
    expect(stranger).toContain(429);
    expect(await guess('198.51.100.4')).toBe(401);
  });
});

describe('closed doors', () => {
  /** Every address the API answers on, other than the ones meant for anyone. */
  const open = /^\/api\/(public|webhooks|auth|photos)\//;
  it('asks for a sign-in on every other address', async () => {
    const routes = [...new Map(api.routes
      .filter((r) => r.method !== 'ALL' && !open.test(r.path))
      .map((r) => [`${r.method} ${r.path}`, r])).values()];
    expect(routes.length).toBeGreaterThan(25);
    for (const route of routes) {
      const path = route.path.replace(/^\/api/, '').replace(/:\w+/g, '00000000-0000-4000-8000-000000000000');
      const res = await call(route.method, path, route.method === 'GET' ? undefined : {});
      expect(res.status, `${route.method} ${route.path}`).toBe(401);
    }
  });

  it('refuses a change sent from another site, even with a good cookie', async () => {
    for (const route of api.routes.filter((r) => !['ALL', 'GET'].includes(r.method) && !open.test(r.path))) {
      const path = route.path.replace(/^\/api/, '').replace(/:\w+/g, '00000000-0000-4000-8000-000000000000');
      const res = await call(route.method, path, {}, { cookie, origin: 'https://elsewhere.example' });
      expect(res.status, `${route.method} ${route.path}`).toBe(403);
    }
  });

  it('turns away a body far bigger than anything real', async () => {
    const huge = JSON.stringify({ email: 'a@example.test', password: 'x'.repeat(3_000_000) });
    expect((await call('POST', '/auth/sign-in/email', huge)).status).toBe(413);
    expect((await call('POST', '/day/book', huge, { cookie })).status).toBe(413);
  });
});
