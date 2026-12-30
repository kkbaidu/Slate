import { createHmac, randomBytes } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { diskStorage, type Paid, type Paystack, type Sms } from '@slate/adapters';
import { adminPool, connect, localDatabase, prepareDatabase } from '@slate/db';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addAccount } from '../src/accounts.ts';
import { createApp, makeAuth } from '../src/app.ts';
import { runJobs } from '../src/jobs.ts';

const ORIGIN = 'http://localhost:5200';
const SECRET = randomBytes(32).toString('hex');
const PASSWORD = randomBytes(18).toString('base64url');
/** Made here, and only ever seen by the stand-in below. */
const KEY = `sk_test_${randomBytes(20).toString('hex')}`;
const at = (time: string, day = '2027-01-04') => Date.parse(`${day}T${time}:00Z`);

/** Paystack, standing in. Tests decide what it says was paid. */
const charges = new Map<string, Paid & { key: string }>();
const refunds: string[] = [];
let refundsFail = false;
const pay: Paystack = {
  async initialize(key, charge) {
    // The real service turns away a reserved ending like .invalid.
    if (!charge.email.endsWith('@example.com')) throw new Error('Invalid Email Address Passed');
    charges.set(charge.reference, { status: 'abandoned', amount: charge.amount, currency: 'GHS', key });
    return { url: `https://checkout.example/${charge.reference}` };
  },
  async verify(key, reference) {
    const found = charges.get(reference);
    if (!found || found.key !== key) throw new Error('unknown');
    return found;
  },
  async refund(_key, reference) {
    if (refundsFail) throw new Error('refused');
    refunds.push(reference);
  },
};

const texts: { to: string; body: string }[] = [];
const sms: Sms = { async send(to, body) { texts.push({ to, body }); return { ok: true }; } };

let admin: pg.Pool, app: pg.Pool, signIn: pg.Pool;
let api: ReturnType<typeof createApp>;
let now = at('07:00');

type Call = (method: string, path: string, body?: unknown, headers?: Record<string, string>) => Promise<{ status: number; body: any }>;
function browser(): Call {
  const jar = new Map<string, string>();
  return async (method, path, body, headers = {}) => {
    const res = await api.request(`${ORIGIN}/api${path}`, {
      method,
      headers: {
        origin: ORIGIN, ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), ...headers,
      },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    for (const line of res.headers.getSetCookie()) {
      const [name, ...rest] = line.split(';')[0]!.split('=');
      jar.set(name!, rest.join('='));
    }
    return { status: res.status, body: (res.headers.get('content-type') ?? '').includes('json') ? await res.json() : null };
  };
}

const anyone = browser();
const accounts: Record<string, Call> = {};
const ids = { mine: '', theirs: '' };
let cut: string, kojo: string;
const shop = (path: string, body: unknown) => anyone('POST', `/public/mine/${path}`, body);
const jobs = () => runJobs({ app, signIn, sms, clock: () => new Date(now) });

async function book(start: number, phone: string) {
  const token = randomBytes(32).toString('base64url');
  const held = await shop('hold', { token, services: [cut], person: kojo, start });
  expect(held.status, JSON.stringify(held.body)).toBe(200);
  const done = await shop('confirm', { token, name: 'Ama', phone });
  expect(done.status, JSON.stringify(done.body)).toBe(200);
  return { token, booking: done.body.booking };
}
const look = async (token: string) => (await shop('booking', { token })).body.booking;
function webhook(reference: string, key = KEY, slug = 'mine') {
  const raw = JSON.stringify({ event: 'charge.success', data: { reference } });
  return anyone('POST', `/webhooks/paystack/${slug}`, raw, {
    'x-paystack-signature': createHmac('sha512', key).update(raw).digest('hex'), origin: 'https://paystack.example',
  });
}
const paid = (reference: string) => Object.assign(charges.get(reference)!, { status: 'success' });
const bookingId = async (reference: string) => (await admin.query('SELECT booking_id FROM payment WHERE reference = $1', [reference])).rows[0].booking_id as string;

beforeAll(async () => {
  await prepareDatabase('slate_money', { recreate: true });
  admin = adminPool('slate_money');
  app = connect(localDatabase('slate_money'), 'slate_app', undefined, 40);
  signIn = connect(localDatabase('slate_money'), 'slate_auth');
  const auth = makeAuth(signIn, { secret: SECRET, origin: ORIGIN, rateLimit: false });
  api = createApp({
    auth, app, signIn, origin: ORIGIN, storage: diskStorage(mkdtempSync(join(tmpdir(), 'slate-money-'))),
    clock: () => new Date(now), notesKey: randomBytes(32), pay, texts: true,
  });
  const make = { auth: makeAuth(signIn, { secret: SECRET, origin: ORIGIN, allowSignUp: true, rateLimit: false }), app };
  for (const slug of ['mine', 'theirs'] as const) {
    ids[slug] = (await admin.query('INSERT INTO business (name, slug) VALUES ($1, $1) RETURNING id', [slug])).rows[0].id;
    await admin.query(`INSERT INTO branch (business_id, name) VALUES ($1, 'Main')`, [ids[slug]]);
  }
  for (const [key, businessId, role] of [
    ['owner', ids.mine, 'owner'], ['manager', ids.mine, 'manager'], ['desk', ids.mine, 'front_desk'], ['other', ids.theirs, 'owner'],
  ] as const) {
    const email = `${key}@example.test`;
    await addAccount(make, { businessId, role, name: key, email, password: PASSWORD });
    accounts[key] = browser();
    expect((await accounts[key]('POST', '/auth/sign-in/email', { email, password: PASSWORD })).status).toBe(200);
  }
  await admin.query(`UPDATE "user" SET two_factor_enabled = true WHERE email IN ('owner@example.test', 'other@example.test')`);
  const owner = accounts.owner!;
  await owner('PUT', '/setup/shop', { name: 'Fade House', slug: 'mine', description: '', address: '', phone: '', accent: 'teal', cancelNoticeHours: 6 });
  await owner('PUT', '/setup/chairs', { count: 2 });
  cut = (await owner('POST', '/setup/services', { name: 'Haircut', category: 'Barber', price: 6000, minutes: 45, needsChair: true })).body.id;
  const days = [1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, from: '08:00', to: '17:00' }));
  kojo = (await owner('POST', '/setup/people', { name: 'Kojo', title: 'Barber', serviceIds: [cut], days })).body.id;
  expect((await owner('POST', '/setup/publish', { published: true })).status).toBe(200);
  expect((await owner('PUT', `/money/deposits/${cut}`, { kind: 'percent', value: 2500 })).status).toBe(200);
});
afterAll(async () => Promise.all([admin?.end(), app?.end(), signIn?.end()]));

describe('money settings', () => {
  it('asks for nothing until the shop can take it', async () => {
    const found = (await anyone('GET', '/public/mine')).body;
    expect(found.takesDeposits).toBeNull();
    expect(found.services[0].deposit).toBe(0);
    const { booking } = await book(at('16:00'), '0240000001');
    expect(booking).toMatchObject({ status: 'confirmed', deposit: null });
  });
  it('lets only the owner set keys, and never gives them back', async () => {
    const body = { secretKey: KEY, momoNumber: '024 000 0000', momoName: 'Fade House' };
    for (const who of ['manager', 'desk']) expect((await accounts[who]!('PUT', '/money/account', body)).status, who).toBe(403);
    expect((await accounts.owner!('PUT', '/money/account', { ...body, secretKey: `sk_live_${'a'.repeat(30)}` })).body.error).toBe('live_key');
    expect((await accounts.owner!('PUT', '/money/account', body)).status).toBe(200);
    const read = await accounts.manager!('GET', '/money/settings');
    expect(JSON.stringify(read.body)).not.toContain(KEY);
    expect(read.body.paystackKey).toBe(`sk_test_…${KEY.slice(-4)}`);
    const stored = (await admin.query('SELECT secret_key FROM payment_account')).rows[0].secret_key;
    expect(stored).not.toContain(KEY);
  });
  it('shows another shop nothing of it', async () => {
    const theirs = (await accounts.other!('GET', '/money/settings')).body;
    expect(theirs).toMatchObject({ paystackKey: null, momoNumber: '', services: [] });
    expect((await accounts.other!('PUT', `/money/deposits/${cut}`, { kind: 'none', value: 0 })).status).toBe(404);
  });
});

describe('a Paystack deposit', () => {
  it('holds the time until the money is in, and confirms once however often told', async () => {
    const { token, booking } = await book(at('09:00'), '0240000002');
    expect(booking).toMatchObject({ status: 'awaiting_deposit', deposit: { amount: 1500, status: 'pending', method: 'paystack' } });
    const { reference, url } = booking.deposit;
    expect(url).toContain(reference);

    expect((await webhook(reference)).status).toBe(200); // Not paid: verify says so.
    expect((await look(token)).status).toBe('awaiting_deposit');
    expect((await webhook(reference, 'sk_test_wrong')).status).toBe(401);
    expect((await webhook(reference, KEY, 'theirs')).status).toBe(404);

    paid(reference);
    await Promise.all([webhook(reference), webhook(reference), webhook(reference)]);
    expect(await look(token)).toMatchObject({ status: 'confirmed', deposit: { status: 'paid' } });
    const events = await admin.query(`SELECT 1 FROM booking_event WHERE booking_id = $1 AND kind = 'confirmed'`, [await bookingId(reference)]);
    expect(events.rowCount).toBe(1);
  });

  it('refuses too little money', async () => {
    const { token, booking } = await book(at('10:00'), '0240000003');
    Object.assign(paid(booking.deposit.reference), { amount: 100 });
    await webhook(booking.deposit.reference);
    expect((await look(token)).status).toBe('awaiting_deposit');
  });

  it('gives it back when the customer cancels in time, and keeps it when late', async () => {
    const early = await book(at('09:00', '2027-01-05'), '0240000004');
    paid(early.booking.deposit.reference);
    await look(early.token); // Coming back from paying is enough.
    const gone = await shop('cancel', { token: early.token });
    expect(gone.body.booking).toMatchObject({ status: 'cancelled', deposit: { status: 'refunding' } });
    expect(refunds).toContain(early.booking.deposit.reference);

    const late = await book(at('11:00'), '0240000005');
    paid(late.booking.deposit.reference);
    await webhook(late.booking.deposit.reference);
    expect((await shop('cancel', { token: late.token })).body.booking).toMatchObject({ status: 'cancelled', deposit: { status: 'paid' } });
    expect(refunds).not.toContain(late.booking.deposit.reference);
  });

  it('takes money that arrives late if the time is still free, and refunds it if not', async () => {
    const free = await book(at('13:00'), '0240000006');
    now += 30 * 60_000;
    expect((await look(free.token)).status).toBe('expired');
    paid(free.booking.deposit.reference);
    await webhook(free.booking.deposit.reference);
    expect((await look(free.token)).status).toBe('confirmed');

    const slow = await book(at('14:00'), '0240000007');
    now += 30 * 60_000;
    await book(at('14:00'), '0240000008');
    paid(slow.booking.deposit.reference);
    await webhook(slow.booking.deposit.reference);
    expect((await look(slow.token)).deposit.status).toBe('refunding');
    expect(refunds).toContain(slow.booking.deposit.reference);
  });

  it('leaves a failed refund for a person, and lets them settle it', async () => {
    const one = await book(at('10:00', '2027-01-05'), '0240000009');
    paid(one.booking.deposit.reference);
    await webhook(one.booking.deposit.reference);
    refundsFail = true;
    const id = await bookingId(one.booking.deposit.reference);
    expect((await accounts.desk!('POST', `/day/bookings/${id}/status`, { to: 'cancelled' })).status).toBe(200);
    const listed = (await accounts.owner!('GET', '/reports')).body.refunds;
    const due = listed.filter((r: { status: string }) => r.status === 'refund_due');
    expect(due).toEqual([expect.objectContaining({ amount: 1500 })]);
    expect((await accounts.desk!('POST', `/money/refunds/${due[0].id}/done`)).status).toBe(403);
    refundsFail = false;
    await accounts.owner!('POST', `/money/refunds/${due[0].id}/retry`);
    await accounts.owner!('POST', `/money/refunds/${due[0].id}/done`);
    expect((await look(one.token)).deposit.status).toBe('refunded');
  });
});

describe('a MoMo deposit confirmed by hand', () => {
  it('waits with a reference until staff say it arrived', async () => {
    expect((await accounts.owner!('PUT', '/money/account', { removePaystack: true, momoNumber: '024 000 0000', momoName: 'Fade House' })).status).toBe(200);
    const { token, booking } = await book(at('09:00', '2027-01-06'), '0240000010');
    expect(booking.deposit).toMatchObject({ method: 'momo', momoNumber: '024 000 0000', amount: 1500 });
    expect(booking.deposit.reference).toMatch(/^S[A-Z2-9]{7}$/);
    const diary = (await accounts.desk!('GET', '/day?from=2027-01-06')).body.bookings;
    expect(diary).toEqual([expect.objectContaining({ status: 'awaiting_deposit' })]);
    expect((await accounts.other!('POST', `/day/bookings/${diary[0].id}/deposit`)).status).toBe(409);
    expect((await accounts.desk!('POST', `/day/bookings/${diary[0].id}/deposit`)).body.outcome).toBe('confirmed');
    expect(await look(token)).toMatchObject({ status: 'confirmed', deposit: { status: 'paid' } });
  });
});

describe('texts', () => {
  const sentTo = (phone: string) => texts.filter((t) => t.to === phone).map((t) => t.body);
  let token: string;

  beforeAll(async () => {
    await admin.query(`UPDATE service SET deposit_kind = 'none'`);
    now = at('09:00', '2027-01-08');
    await jobs(); // Clears what the tests above left behind.
    texts.length = 0;
  });

  it('confirms a booking once', async () => {
    token = (await book(at('14:00', '2027-01-11'), '0550000001')).token;
    await jobs();
    await jobs();
    expect(sentTo('+233550000001')).toEqual(['Fade House: you are booked for Mon 11 Jan at 14:00.']);
  });

  it('says when it moved, and reminds a day and two hours before', async () => {
    expect((await shop('move', { token, start: at('15:00', '2027-01-11') })).status).toBe(200);
    await jobs();
    now = at('15:00', '2027-01-10');
    await jobs();
    now = at('13:00', '2027-01-11');
    await jobs();
    await jobs();
    expect(sentTo('+233550000001').slice(1)).toEqual([
      'Fade House: your booking is now Mon 11 Jan at 15:00.',
      'Fade House: see you Mon 11 Jan at 15:00. Call us if you cannot come.',
      'Fade House: see you today at 15:00.',
    ]);
  });

  it('holds the shop’s own changes until morning, and drops ones that were undone', async () => {
    texts.length = 0;
    const mine = await book(at('10:00', '2027-01-13'), '0550000002');
    await jobs();
    const id = (await admin.query(`SELECT b.id FROM booking b JOIN client c ON c.id = b.client_id WHERE c.phone = '+233550000002'`)).rows[0].id;
    now = at('22:00', '2027-01-11');
    const move = (time: string) => accounts.desk!('POST', `/day/bookings/${id}/move`, { personId: kojo, date: '2027-01-13', time });
    expect((await move('11:00')).status).toBe(200);
    expect((await move('10:00')).status).toBe(200);
    await jobs();
    expect(sentTo('+233550000002')).toHaveLength(1);
    now = at('07:00', '2027-01-12');
    await jobs();
    expect(sentTo('+233550000002')).toHaveLength(1);
    await shop('cancel', { token: mine.token });
    await jobs();
    expect(sentTo('+233550000002').at(-1)).toBe('Fade House: your booking for Wed 13 Jan at 10:00 is cancelled.');
  });

  it('does not send again after a fault nobody can explain', async () => {
    let calls = 0;
    const flaky: Sms = { async send() { calls++; throw new Error('timeout'); } };
    await book(at('10:00', '2027-01-14'), '0550000003');
    await runJobs({ app, signIn, sms: flaky, clock: () => new Date(now) });
    await runJobs({ app, signIn, sms: flaky, clock: () => new Date(now) });
    expect(calls).toBe(1);
  });

  it('calls the next person in the queue', async () => {
    texts.length = 0;
    now = at('10:00', '2027-01-15');
    await accounts.desk!('POST', '/day/queue/open', { open: true });
    const joined = await shop('queue/join', { token: randomBytes(32).toString('base64url'), name: 'Kofi', phone: '0550000004', serviceId: cut });
    expect(joined.status, JSON.stringify(joined.body)).toBe(200);
    await jobs();
    await jobs();
    expect(sentTo('+233550000004')).toEqual(['Fade House: you are nearly up. Please come to the shop now.']);
  });
});

describe('the owner’s view', () => {
  it('adds up what was finished, and is for managers', async () => {
    now = at('10:00', '2027-01-18');
    const walk = await accounts.desk!('POST', '/day/book', { requestId: crypto.randomUUID(), services: [cut], personId: kojo, date: '2027-01-18', time: '10:00', walkIn: true });
    expect(walk.status, JSON.stringify(walk.body)).toBe(200);
    const id = (await accounts.desk!('GET', '/day?from=2027-01-18')).body.bookings[0].id;
    await accounts.desk!('POST', `/day/bookings/${id}/status`, { to: 'in_service' });
    now = at('10:45', '2027-01-18');
    await accounts.desk!('POST', `/day/bookings/${id}/status`, { to: 'completed' });
    expect((await accounts.desk!('GET', '/reports')).status).toBe(403);
    const report = (await accounts.manager!('GET', '/reports')).body;
    expect(report.today).toMatchObject({ takings: 6000, visits: 1, noShows: 0 });
    expect(report.month.people).toContainEqual(expect.objectContaining({ name: 'Kojo' }));
    expect(report.month.daily.at(-1)).toEqual({ date: '2027-01-18', takings: 6000 });
    expect((await accounts.other!('GET', '/reports')).body.month.visits).toBe(0);
  });
});
