import { randomBytes, randomUUID } from 'node:crypto';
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
const [mine, theirs] = [randomUUID(), randomUUID()];
/** Monday 4 January 2027, 07:00 in Accra. */
const MONDAY = Date.parse('2027-01-04T07:00:00Z');
const at = (time: string, day = '2027-01-04') => Date.parse(`${day}T${time}:00Z`);
const DAYS = [1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, from: '08:00', to: '17:00' }));

let admin: pg.Pool, app: pg.Pool, signIn: pg.Pool;
let api: ReturnType<typeof createApp>;
let now = MONDAY;

type Call = (method: string, path: string, body?: unknown, headers?: Record<string, string>) => Promise<{ status: number; body: any }>;

function browser(): Call {
  const jar = new Map<string, string>();
  return async (method, path, body, headers = {}) => {
    const raw = body instanceof Uint8Array;
    const res = await api.request(`${ORIGIN}/api${path}`, {
      method,
      headers: {
        origin: ORIGIN,
        ...(body === undefined ? {} : { 'content-type': raw ? 'image/jpeg' : 'application/json' }),
        cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '),
        ...headers,
      },
      body: body === undefined ? undefined : raw ? (body as Uint8Array<ArrayBuffer>) : JSON.stringify(body),
    });
    for (const line of res.headers.getSetCookie()) {
      const [name, ...rest] = line.split(';')[0]!.split('=');
      jar.set(name!, rest.join('='));
    }
    const type = res.headers.get('content-type') ?? '';
    return { status: res.status, body: type.includes('json') ? await res.json() : new Uint8Array(await res.arrayBuffer()) };
  };
}

const anyone = browser();
const secret = () => randomBytes(32).toString('base64url');
const accounts: Record<string, Call> = {};
let cut: string, beard: string, kojo: string, yaw: string;
const shop = (path: string, body: unknown, slug = 'mine') => anyone('POST', `/public/${slug}/${path}`, body);

async function hold(start: number, who: string = 'any', services = [cut], token = secret()) {
  return { token, ...(await shop('hold', { token, services, person: who, start })) };
}
async function book(start: number, phone: string, who: string = 'any', name = 'Ama') {
  const held = await hold(start, who);
  expect(held.status, JSON.stringify(held.body)).toBe(200);
  const done = await shop('confirm', { token: held.token, name, phone });
  return { token: held.token, ...done };
}
const timesOn = async (date: string, who = 'any', services = [cut]) =>
  ((await shop('times', { services, person: who, from: date })).body.days.find((d: any) => d.date === date)?.times ?? []).map((t: any) => t.time) as string[];

beforeAll(async () => {
  await prepareDatabase('slate_booking', { recreate: true });
  admin = adminPool('slate_booking');
  app = connect(localDatabase('slate_booking'), 'slate_app', undefined, 40);
  signIn = connect(localDatabase('slate_booking'), 'slate_auth');
  const storage = diskStorage(mkdtempSync(join(tmpdir(), 'slate-booking-')));
  const auth = makeAuth(signIn, { secret: SECRET, origin: ORIGIN, rateLimit: false });
  api = createApp({ auth, app, signIn, origin: ORIGIN, storage, clock: () => new Date(now), notesKey: randomBytes(32) });

  for (const [id, slug] of [[mine, 'mine'], [theirs, 'theirs']] as const) {
    await admin.query('INSERT INTO business (id, name, slug) VALUES ($1, $2, $2)', [id, slug]);
    await admin.query(`INSERT INTO branch (business_id, name) VALUES ($1, 'Main')`, [id]);
  }
  const make = { auth: makeAuth(signIn, { secret: SECRET, origin: ORIGIN, allowSignUp: true, rateLimit: false }), app };
  for (const [key, businessId, role] of [
    ['owner', mine, 'owner'], ['manager', mine, 'manager'], ['desk', mine, 'front_desk'], ['staff', mine, 'staff'], ['other', theirs, 'owner'],
  ] as const) {
    const email = `${key}@example.test`;
    await addAccount(make, { businessId, role, name: key, email, password: PASSWORD });
    accounts[key] = browser();
    expect((await accounts[key]('POST', '/auth/sign-in/email', { email, password: PASSWORD })).status).toBe(200);
  }
  // The second factor itself is covered in api.test.ts.
  await admin.query(`UPDATE "user" SET two_factor_enabled = true WHERE email IN ('owner@example.test', 'other@example.test')`);
});
afterAll(async () => Promise.all([admin?.end(), app?.end(), signIn?.end()]));

const profile = { name: 'Fade House', slug: 'mine', description: 'Cuts in Osu.', address: 'Oxford Street, Osu', phone: '030 000 0000', accent: 'teal', cancelNoticeHours: 6 };

describe('setting a shop up', () => {
  it('has no public page until published', async () => {
    expect((await anyone('GET', '/public/mine')).status).toBe(404);
    expect((await shop('times', { services: [randomUUID()] })).status).toBe(404);
  });

  it('says what is missing before it can be published', async () => {
    const res = await accounts.owner!('POST', '/setup/publish', { published: true });
    expect(res).toMatchObject({ status: 409, body: { error: 'not_ready', missing: ['services', 'people'] } });
  });

  it('is for managers, and publishing and the shop profile for the owner', async () => {
    for (const who of ['desk', 'staff']) expect((await accounts[who]!('GET', '/setup')).status, who).toBe(403);
    expect((await anyone('GET', '/setup')).status).toBe(401);
    expect((await accounts.manager!('GET', '/setup')).status).toBe(200);
    expect((await accounts.manager!('PUT', '/setup/shop', profile)).status).toBe(403);
    expect((await accounts.manager!('POST', '/setup/publish', { published: true })).status).toBe(403);
  });

  it('refuses a change sent from another site', async () => {
    const res = await accounts.owner!('PUT', '/setup/shop', profile, { origin: 'http://localhost:9999' });
    expect(res.status).toBe(403);
  });

  it('takes a shop through to a published page', async () => {
    const owner = accounts.owner!;
    expect((await owner('PUT', '/setup/shop', profile)).status).toBe(200);
    expect((await owner('PUT', '/setup/chairs', { count: 2 })).status).toBe(200);
    const service = (name: string, price: number, minutes: number) =>
      owner('POST', '/setup/services', { name, category: 'Barber', price, minutes, needsChair: true });
    cut = (await service('Haircut', 6000, 45)).body.id;
    beard = (await service('Beard', 3000, 15)).body.id;
    const person = (name: string) => owner('POST', '/setup/people', { name, title: 'Barber', serviceIds: [cut, beard], days: DAYS });
    kojo = (await person('Kojo')).body.id;
    yaw = (await person('Yaw')).body.id;
    expect((await owner('POST', '/setup/publish', { published: true })).status).toBe(200);
  });

  it('keeps one shop’s hands off another’s', async () => {
    const other = accounts.other!;
    const body = { name: 'Stolen', category: 'x', price: 1, minutes: 30, needsChair: false };
    expect((await other('PUT', `/setup/services/${cut}`, body)).status).toBe(404);
    expect((await other('PUT', `/setup/people/${kojo}`, { name: 'x', title: '', serviceIds: [], days: [] })).status).toBe(404);
    // Another shop's service id is simply not linked.
    const theirPerson = (await other('POST', '/setup/people', { name: 'Z', title: '', serviceIds: [cut], days: DAYS })).body.id;
    expect((await admin.query('SELECT 1 FROM staff_service WHERE subject_id = $1', [theirPerson])).rowCount).toBe(0);
    expect((await other('PUT', '/setup/shop', { ...profile, slug: 'mine' })).body).toEqual({ error: 'slug_taken' });
  });

  it('takes real photos only, and only the shop’s own', async () => {
    const owner = accounts.owner!;
    const html = new TextEncoder().encode('<script>alert(1)</script>');
    expect((await owner('POST', '/setup/photos', html)).body).toEqual({ error: 'not_a_photo' });
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    const stored = await owner('POST', '/setup/photos', jpeg);
    expect(stored.status).toBe(200);
    expect((await anyone('GET', stored.body.url.replace('/api', ''))).body).toEqual(jpeg);
    expect((await anyone('GET', `/photos/${mine}/..%2F..%2Fdev-secret`)).status).toBe(404);
    const theirPhoto = (await accounts.other!('POST', '/setup/photos', jpeg)).body.key;
    expect((await owner('PUT', '/setup/shop', { ...profile, cover: theirPhoto })).status).toBe(400);
    expect((await owner('PUT', '/setup/shop', { ...profile, cover: stored.body.key })).status).toBe(200);
  });
});

describe('booking', () => {
  beforeEach(async () => {
    now = MONDAY;
    await admin.query('DELETE FROM allocation');
    await admin.query('DELETE FROM booking_event');
    await admin.query('DELETE FROM booking_item');
    await admin.query('DELETE FROM booking');
    await admin.query('DELETE FROM client');
  });

  it('shows the shop and nothing private', async () => {
    const res = await anyone('GET', '/public/mine');
    expect(res.body).toMatchObject({ name: 'Fade House', accent: 'teal', cancelNoticeHours: 6 });
    expect(res.body.services.map((s: any) => [s.name, s.price, s.minutes])).toEqual([['Beard', 3000, 15], ['Haircut', 6000, 45]]);
    expect(res.body.people.map((p: any) => p.name)).toEqual(['Kojo', 'Yaw']);
    expect(res.body.hours[0]).toEqual({ weekday: 1, from: '08:00', to: '17:00' });
    expect(res.body.hours[6]).toEqual({ weekday: 7, from: null, to: null });
    expect(Object.keys(res.body)).not.toContain("businessId");
    expect(JSON.stringify(res.body)).not.toMatch(/subject|client|chairs/i);
  });

  it('offers times inside working hours, respecting notice', async () => {
    const times = await timesOn('2027-01-04');
    expect(times[0]).toBe('08:00');
    expect(times.at(-1)).toBe('16:15');
    expect(await timesOn('2027-01-10')).toEqual([]); // Sunday
  });

  it('works out the price and length itself, for several services', async () => {
    const held = await hold(at('10:00'), 'any', [cut, beard]);
    expect(held.body.booking).toMatchObject({ price: 9000, start: at('10:00'), end: at('11:00') });
  });

  it('refuses a time, person or service that is not on offer', async () => {
    expect((await hold(at('07:00'))).status).toBe(409);
    expect((await hold(at('10:07'))).status).toBe(409);
    expect((await hold(at('10:00'), randomUUID())).status).toBe(409);
    expect((await hold(at('10:00'), 'any', [randomUUID()])).status).toBe(400);
    expect((await shop('hold', { token: 'short', services: [cut], person: 'any', start: at('10:00') })).status).toBe(400);
  });

  it('books, and the time is gone for that person', async () => {
    const done = await book(at('10:00'), '024 123 4567', kojo);
    expect(done.body.booking).toMatchObject({ status: 'confirmed', name: 'Ama', person: { name: 'Kojo' }, canMove: false, canCancel: true });
    expect(await timesOn('2027-01-04', kojo)).not.toContain('10:00');
    expect(await timesOn('2027-01-04', yaw)).toContain('10:00');
  });

  it('keeps only a hash of the private link', async () => {
    const { token } = await book(at('10:00'), '0241234567');
    const stored = JSON.stringify((await admin.query('SELECT * FROM booking')).rows) + JSON.stringify((await admin.query('SELECT * FROM booking_event')).rows);
    expect(stored).not.toContain(token);
  });

  it('gives a repeated request the same booking', async () => {
    const first = await hold(at('10:00'), kojo);
    const again = await hold(at('10:00'), kojo, [cut], first.token);
    expect(again.status).toBe(200);
    expect((await admin.query('SELECT 1 FROM booking')).rowCount).toBe(1);
    for (let i = 0; i < 2; i++) expect((await shop('confirm', { token: first.token, name: 'Ama', phone: '0241234567' })).status).toBe(200);
  });

  it('gives one of 25 people the same time', async () => {
    const results = await Promise.all(Array.from({ length: 25 }, () => hold(at('10:00'), kojo)));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(24);
  });

  it('gives "anyone" the other barber, then says it is taken', async () => {
    const people = [await hold(at('10:00')), await hold(at('10:00'))].map((r) => r.body.booking.person.name);
    expect(people.sort()).toEqual(['Kojo', 'Yaw']);
    expect((await hold(at('10:00'))).status).toBe(409);
  });

  it('lets a hold lapse, and takes the time back for a late confirmation only if free', async () => {
    const first = await hold(at('10:00'), kojo);
    now += 11 * 60_000;
    expect(await timesOn('2027-01-04', kojo)).toContain('10:00');
    const second = await hold(at('10:00'), kojo);
    expect(second.status).toBe(200);
    expect((await shop('confirm', { token: first.token, name: 'Late', phone: '0241234567' })).body).toEqual({ error: 'taken' });
    await shop('cancel', { token: second.token });
    expect((await shop('confirm', { token: first.token, name: 'Late', phone: '0241234567' })).status).toBe(200);
  });

  it('frees the time when the customer backs out of a hold', async () => {
    const first = await hold(at('10:00'), kojo);
    expect((await shop('cancel', { token: first.token })).status).toBe(200);
    expect(await timesOn('2027-01-04', kojo)).toContain('10:00');
    expect((await shop('confirm', { token: first.token, name: 'Ama', phone: '0241234567' })).body).toEqual({ error: 'gone' });
  });

  it('checks the phone number and turns away a form-filling robot', async () => {
    const held = await hold(at('10:00'));
    expect((await shop('confirm', { token: held.token, name: 'Ama', phone: '12345' })).body).toEqual({ error: 'bad_phone' });
    expect((await shop('confirm', { token: held.token, name: '  ', phone: '0241234567' })).status).toBe(400);
    expect((await shop('confirm', { token: held.token, name: 'Bot', phone: '0241234567', website: 'spam' })).status).toBe(400);
  });

  it('limits how many bookings one number can stack up', async () => {
    for (const time of ['09:00', '10:00', '11:00']) expect((await book(at(time), '0241234567')).status).toBe(200);
    expect((await book(at('12:00'), '+233 24 123 4567')).body).toEqual({ error: 'too_many' });
    expect((await book(at('12:00'), '0551234567')).status).toBe(200);
  });

  it('never shows one customer the name saved for a number by another', async () => {
    await book(at('09:00'), '0241234567', 'any', 'Akosua Mensah');
    const second = await book(at('11:00'), '0241234567', 'any', 'Someone Else');
    expect(second.body.booking.name).toBe('Someone Else');
    expect(JSON.stringify(second.body)).not.toContain('Akosua');
    expect((await admin.query('SELECT name FROM client')).rows).toEqual([{ name: 'Akosua Mensah' }]);
  });

  it('puts the booking in the shop’s diary, without abandoned holds', async () => {
    await book(at('09:00'), '0241234567', kojo, 'Walk Up');
    await hold(at('11:00'), kojo);
    await admin.query(`UPDATE booking SET hold_expires_at = now() - interval '1 minute' WHERE status = 'held'`);
    const day = await accounts.desk!('GET', '/diary?date=2027-01-04');
    expect(day.body.bookings.map((b: any) => [b.client, b.person])).toEqual([['Walk Up', 'Kojo']]);
  });
});

describe('the private link', () => {
  beforeEach(async () => {
    now = MONDAY;
    for (const table of ['allocation', 'booking_event', 'booking_item', 'booking', 'client']) await admin.query(`DELETE FROM ${table}`);
  });

  it('opens only its own booking, at its own shop', async () => {
    const { token } = await book(at('15:00'), '0241234567');
    expect((await shop('booking', { token })).status).toBe(200);
    expect((await shop('booking', { token: secret() })).status).toBe(404);
    await accounts.other!('PUT', '/setup/shop', { ...profile, slug: 'theirs' });
    await admin.query('UPDATE business SET published = true WHERE id = $1', [theirs]);
    expect((await shop('booking', { token }, 'theirs')).status).toBe(404);
  });

  it('moves a booking, keeping its price even if the service changes', async () => {
    const { token } = await book(at('15:00'), '0241234567', kojo);
    await accounts.owner!('PUT', `/setup/services/${cut}`, { name: 'Haircut', category: 'Barber', price: 9900, minutes: 45, needsChair: true });
    const times = await shop('move-times', { token, from: '2027-01-05' });
    expect(times.body.days[0].times.length).toBeGreaterThan(0);
    const moved = await shop('move', { token, start: at('09:00', '2027-01-05') });
    expect(moved.body.booking).toMatchObject({ start: at('09:00', '2027-01-05'), price: 6000, person: { name: 'Kojo' } });
    expect(await timesOn('2027-01-04', kojo)).toContain('15:00');
    expect(await timesOn('2027-01-05', kojo)).not.toContain('09:00');
    await accounts.owner!('PUT', `/setup/services/${cut}`, { name: 'Haircut', category: 'Barber', price: 6000, minutes: 45, needsChair: true });
  });

  it('keeps the old time if the new one is gone', async () => {
    await book(at('09:00'), '0551234567', kojo);
    const mineToo = await book(at('15:00'), '0241234567', kojo);
    expect((await shop('move', { token: mineToo.token, start: at('09:00') })).status).toBe(409);
    expect((await shop('booking', { token: mineToo.token })).body.booking.start).toBe(at('15:00'));
  });

  it('stops moving inside the notice period but still allows cancelling', async () => {
    const { token } = await book(at('12:00'), '0241234567', kojo);
    expect((await shop('move', { token, start: at('14:00') })).body).toEqual({ error: 'not_allowed' });
    expect((await shop('cancel', { token })).body.booking.status).toBe('cancelled');
    expect(await timesOn('2027-01-04', kojo)).toContain('12:00');
    expect((await shop('cancel', { token })).status).toBe(409);
  });

  it('cannot cancel a visit that has started', async () => {
    const { token } = await book(at('10:00'), '0241234567');
    now = at('10:05');
    expect((await shop('cancel', { token })).status).toBe(409);
  });
});
