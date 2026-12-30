import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { diskStorage } from '@slate/adapters';
import { adminPool, connect, localDatabase, prepareDatabase } from '@slate/db';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addAccount } from '../src/accounts.ts';
import { createApp, makeAuth } from '../src/app.ts';

const ORIGIN = 'http://localhost:5200';
const SECRET = randomBytes(32).toString('hex');
const PASSWORD = randomBytes(18).toString('base64url');
const uploads = mkdtempSync(join(tmpdir(), 'slate-api-'));
const [mine, theirs] = [randomUUID(), randomUUID()];
const [kojo, yaw, client, theirClient] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];

let admin: pg.Pool, app: pg.Pool, signIn: pg.Pool;
let api: ReturnType<typeof createApp>;

/** A browser: keeps its cookies and sends the app's origin. */
function browser(target = () => api) {
  const jar = new Map<string, string>();
  return async (path: string, body?: unknown) => {
    const res = await target().request(`${ORIGIN}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        origin: ORIGIN,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    for (const line of res.headers.getSetCookie()) {
      const [pair] = line.split(';');
      const [name, ...rest] = pair!.split('=');
      if (/max-age=0/i.test(line) || !rest.join('=')) jar.delete(name!);
      else jar.set(name!, rest.join('='));
    }
    return { status: res.status, body: (await res.json().catch(() => null)) as any };
  };
}

async function signedIn(email: string) {
  const call = browser();
  const res = await call('/api/auth/sign-in/email', { email, password: PASSWORD });
  expect(res.status).toBe(200);
  return call;
}

/** The six digits an authenticator app would show for this enrolment. */
function totp(uri: string) {
  const secret = new URL(uri).searchParams.get('secret')!;
  const bits = [...secret.replace(/=+$/, '')].map((ch) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(ch).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const mac = createHmac('sha1', key).update(counter).digest();
  const offset = mac[mac.length - 1]! & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

beforeAll(async () => {
  await prepareDatabase('slate_api', { recreate: true });
  admin = adminPool('slate_api');
  app = connect(localDatabase('slate_api'), 'slate_app');
  signIn = connect(localDatabase('slate_api'), 'slate_auth');
  api = createApp({ auth: makeAuth(signIn, { secret: SECRET, origin: ORIGIN, rateLimit: false }), app, signIn, origin: ORIGIN, storage: diskStorage(uploads), notesKey: randomBytes(32) });

  for (const [business, person, someone, slug] of [[mine, kojo, client, 'mine'], [theirs, randomUUID(), theirClient, 'theirs']] as const) {
    const branch = randomUUID();
    await admin.query('INSERT INTO business (id, name, slug) VALUES ($1, $2, $2)', [business, slug]);
    await admin.query(`INSERT INTO branch (id, business_id, name) VALUES ($1, $2, 'Osu')`, [branch, business]);
    const people = business === mine ? [[person, 'Kojo'], [yaw, 'Yaw']] : [[person, 'Other']];
    for (const [i, [id, name]] of people.entries()) {
      await admin.query(`INSERT INTO subject (id, business_id, branch_id, kind, name) VALUES ($1, $2, $3, 'staff', $4)`, [id, business, branch, name]);
      const booking = randomUUID();
      const who = i === 0 ? someone : null;
      if (who) {
        await admin.query(`INSERT INTO client (id, business_id, name, phone) VALUES ($1, $2, 'Ama', '+233240000000')`, [who, business]);
        await admin.query(`INSERT INTO client_note (business_id, client_id, body) VALUES ($1, $2, $3)`, [business, who, `${slug} note`]);
      }
      await admin.query(
        `INSERT INTO booking (id, business_id, branch_id, client_id, request_id, status) VALUES ($1, $2, $3, $4, $5, 'confirmed')`,
        [booking, business, branch, who, booking],
      );
      await admin.query(
        `INSERT INTO allocation (business_id, booking_id, subject_id, during) VALUES ($1, $2, $3, '[2027-01-04 10:00Z,2027-01-04 10:45Z)')`,
        [business, booking, id],
      );
    }
  }

  const make = { auth: makeAuth(signIn, { secret: SECRET, origin: ORIGIN, allowSignUp: true, rateLimit: false }), app };
  const add = (businessId: string, role: 'owner' | 'manager' | 'front_desk' | 'staff', email: string, subjectId?: string) =>
    addAccount(make, { businessId, role, name: email.split('@')[0]!, email, password: PASSWORD, subjectId });
  await add(mine, 'owner', 'owner@example.test');
  await add(mine, 'front_desk', 'desk@example.test');
  await add(mine, 'staff', 'kojo@example.test', kojo);
  await add(mine, 'staff', 'nocolumn@example.test');
  await add(theirs, 'front_desk', 'theirs@example.test');
});
afterAll(async () => Promise.all([admin?.end(), app?.end(), signIn?.end()]));

const DAY = '/api/diary?date=2027-01-04';

describe('who gets in', () => {
  it('has no public sign-up', async () => {
    const res = await browser()('/api/auth/sign-up/email', { name: 'x', email: 'x@example.test', password: PASSWORD });
    expect(res.status).toBe(400);
    expect((await admin.query(`SELECT 1 FROM "user" WHERE email = 'x@example.test'`)).rowCount).toBe(0);
  });

  it('turns away a stranger and a wrong password', async () => {
    const call = browser();
    for (const path of ['/api/me', DAY, `/api/clients/${client}/notes`]) expect((await call(path)).status, path).toBe(401);
    expect((await call('/api/auth/sign-in/email', { email: 'desk@example.test', password: 'wrong-password-here' })).status).toBe(401);
    expect((await call(DAY)).status).toBe(401);
  });

  it('refuses a sign-in posted from another site', async () => {
    const res = await api.request(`${ORIGIN}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { origin: 'https://evil.example', 'content-type': 'application/json', cookie: 'x=1' },
      body: JSON.stringify({ email: 'desk@example.test', password: PASSWORD }),
    });
    expect(res.status).toBe(403);
  });

  it('ends access on sign-out', async () => {
    const call = await signedIn('desk@example.test');
    expect((await call(DAY)).status).toBe(200);
    await call('/api/auth/sign-out', {});
    expect((await call(DAY)).status).toBe(401);
  });

  it('limits repeated password guesses', async () => {
    const limited = createApp({ auth: makeAuth(signIn, { secret: SECRET, origin: ORIGIN }), app, signIn, origin: ORIGIN, storage: diskStorage(uploads), notesKey: randomBytes(32) });
    const call = browser(() => limited);
    const statuses = [];
    for (let i = 0; i < 6; i++) statuses.push((await call('/api/auth/sign-in/email', { email: 'desk@example.test', password: 'wrong-password-here' })).status);
    expect(statuses).toContain(429);
  });
});

describe('what each role sees', () => {
  it('front desk: the whole day, with phone numbers and notes', async () => {
    const call = await signedIn('desk@example.test');
    const day = await call(DAY);
    expect(day.body.bookings.map((b: any) => [b.person, b.phone])).toEqual([['Kojo', '+233240000000'], ['Yaw', null]]);
    expect((await call(`/api/clients/${client}/notes`)).body.notes.map((n: any) => n.body)).toEqual(['mine note']);
  });

  it('staff: only their own column, no phone numbers, no notes', async () => {
    const call = await signedIn('kojo@example.test');
    const day = await call(DAY);
    expect(day.body.bookings.map((b: any) => [b.person, b.client, b.phone])).toEqual([['Kojo', 'Ama', null]]);
    expect((await call(`/api/clients/${client}/notes`)).status).toBe(403);
  });

  it('staff with no column of their own: nothing', async () => {
    const call = await signedIn('nocolumn@example.test');
    expect((await call(DAY)).body.bookings).toEqual([]);
  });

  it('another business: none of ours', async () => {
    const call = await signedIn('theirs@example.test');
    expect((await call(DAY)).body.bookings.map((b: any) => b.person)).toEqual(['Other']);
    expect((await call(`/api/clients/${client}/notes`)).status).toBe(404);
    expect((await call(`/api/clients/${theirClient}/notes`)).status).toBe(200);
  });

  it('refuses a nonsense date', async () => {
    const call = await signedIn('desk@example.test');
    expect((await call('/api/diary?date=2027-13-40')).status).toBe(400);
  });
});

describe('the owner’s second factor', () => {
  let uri: string;

  it('sees nothing until it is set up', async () => {
    const call = await signedIn('owner@example.test');
    expect((await call('/api/me')).body).toMatchObject({ role: 'owner', secondFactorRequired: true });
    expect(await call(DAY)).toEqual({ status: 403, body: { error: 'second_factor_required' } });

    const enable = await call('/api/auth/two-factor/enable', { password: PASSWORD });
    uri = enable.body.totpURI;
    // Asking is not enough: a code from the app has to be confirmed.
    expect((await call(DAY)).status).toBe(403);
    expect((await call('/api/auth/two-factor/verify-totp', { code: totp(uri) })).status).toBe(200);
    expect((await call(DAY)).status).toBe(200);
  });

  it('then needs the code every time they sign in', async () => {
    const call = browser();
    const first = await call('/api/auth/sign-in/email', { email: 'owner@example.test', password: PASSWORD });
    expect(first.body.twoFactorRedirect).toBe(true);
    expect((await call(DAY)).status).toBe(401);
    const wrong = String((Number(totp(uri)) + 500_000) % 1_000_000).padStart(6, '0');
    expect((await call('/api/auth/two-factor/verify-totp', { code: wrong })).status).toBe(401);
    expect((await call(DAY)).status).toBe(401);
    expect((await call('/api/auth/two-factor/verify-totp', { code: totp(uri) })).status).toBe(200);
    expect((await call(DAY)).status).toBe(200);
  });
});
