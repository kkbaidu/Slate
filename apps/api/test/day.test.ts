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
const [branch, theirBranch] = [randomUUID(), randomUUID()];
const [kojo, yaw, chair1, chair2] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
const [cut, braid] = [randomUUID(), randomUUID()];
const DATE = '2027-01-04'; // a Monday
const at = (time: string) => Date.parse(`${DATE}T${time}:00Z`);

let admin: pg.Pool, app: pg.Pool, signIn: pg.Pool;
let api: ReturnType<typeof createApp>;
let now = at('09:00');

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
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    for (const line of res.headers.getSetCookie()) {
      const [name, ...rest] = line.split(';')[0]!.split('=');
      jar.set(name!, rest.join('='));
    }
    return { status: res.status, body: await res.json() };
  };
}

const anyone = browser();
let desk: Call, barber: Call, outsider: Call;
const secret = () => randomBytes(32).toString('base64url');
const day = async (who: Call = desk) => (await who('GET', `/day?from=${DATE}`)).body;
const find = async (id: string) => (await day()).bookings.find((b: any) => b.id === id);
const book = (over: Record<string, unknown> = {}, who: Call = desk) =>
  who('POST', '/day/book', { requestId: randomUUID(), services: [cut], personId: kojo, date: DATE, time: '10:00', name: 'Ama', ...over });
const queue = async () => (await desk('GET', '/day/queue')).body;

beforeAll(async () => {
  await prepareDatabase('slate_day', { recreate: true });
  admin = adminPool('slate_day');
  app = connect(localDatabase('slate_day'), 'slate_app', undefined, 40);
  signIn = connect(localDatabase('slate_day'), 'slate_auth');
  const auth = makeAuth(signIn, { secret: SECRET, origin: ORIGIN, rateLimit: false });
  api = createApp({
    auth, app, signIn, origin: ORIGIN, storage: diskStorage(mkdtempSync(join(tmpdir(), 'slate-day-'))),
    notesKey: randomBytes(32), clock: () => new Date(now),
  });

  for (const [id, b, slug] of [[mine, branch, 'mine'], [theirs, theirBranch, 'theirs']] as const) {
    await admin.query('INSERT INTO business (id, name, slug, published) VALUES ($1, $2, $2, true)', [id, slug]);
    await admin.query(`INSERT INTO branch (id, business_id, name) VALUES ($1, $2, 'Main')`, [b, id]);
  }
  for (const [id, kind, name, type] of [[kojo, 'staff', 'Kojo', null], [yaw, 'staff', 'Yaw', null], [chair1, 'resource', 'Chair 1', 'chair'], [chair2, 'resource', 'Chair 2', 'chair']]) {
    await admin.query('INSERT INTO subject (id, business_id, branch_id, kind, name, resource_type) VALUES ($1, $2, $3, $4, $5, $6)', [id, mine, branch, kind, name, type]);
    if (kind === 'staff') await admin.query(`INSERT INTO working_hours (business_id, subject_id, weekday, from_time, to_time) VALUES ($1, $2, 1, '08:00', '17:00')`, [mine, id]);
  }
  for (const [id, name, minutes, people] of [[cut, 'Haircut', 45, [kojo, yaw]], [braid, 'Braids', 90, [yaw]]] as const) {
    await admin.query(`INSERT INTO service (id, business_id, name, category, price_pesewas) VALUES ($1, $2, $3, 'Barber', 6000)`, [id, mine, name]);
    await admin.query(`INSERT INTO service_step (business_id, service_id, position, kind, minutes, resource_types) VALUES ($1, $2, 0, 'busy', $3, '{chair}')`, [mine, id, minutes]);
    for (const p of people) await admin.query('INSERT INTO staff_service (business_id, subject_id, service_id) VALUES ($1, $2, $3)', [mine, p, id]);
  }

  const make = { auth: makeAuth(signIn, { secret: SECRET, origin: ORIGIN, allowSignUp: true, rateLimit: false }), app };
  desk = browser(); barber = browser(); outsider = browser();
  for (const [call, businessId, role, email, subjectId] of [
    [desk, mine, 'front_desk', 'desk@test.test', undefined], [barber, mine, 'staff', 'kojo@test.test', kojo], [outsider, theirs, 'front_desk', 'other@test.test', undefined],
  ] as const) {
    await addAccount(make, { businessId, role, name: role, email, password: PASSWORD, subjectId });
    expect((await call('POST', '/auth/sign-in/email', { email, password: PASSWORD })).status).toBe(200);
  }
});
afterAll(async () => { await Promise.all([admin.end(), app.end(), signIn.end()]); });
beforeEach(async () => {
  now = at('09:00');
  await admin.query('TRUNCATE queue_entry, allocation, booking_item, booking_event, client_note, booking, client CASCADE');
  await admin.query('UPDATE branch SET queue_open = false');
});

describe('the diary', () => {
  it('books a walk-in and a phone booking', async () => {
    const walkIn = await book({ time: '09:00', walkIn: true, name: undefined });
    const later = await book({ phone: '024 123 4567' });
    expect([walkIn.status, later.status]).toEqual([200, 200]);
    expect(await find(walkIn.body.id)).toMatchObject({ status: 'arrived', time: '09:00', endTime: '09:45', client: null, services: ['Haircut'], price: 6000 });
    expect(await find(later.body.id)).toMatchObject({ status: 'confirmed', client: 'Ama', phone: '+233241234567' });
  });

  it('refuses a clash, unless someone who may squeezes it in', async () => {
    await book();
    expect((await book()).body).toEqual({ error: 'busy', canSqueeze: true });
    const squeezed = await book({ squeeze: true });
    expect(await find(squeezed.body.id)).toMatchObject({ override: true });
  });

  it('moves a booking to another person and time, and stretches it', async () => {
    const { body } = await book();
    expect((await desk('POST', `/day/bookings/${body.id}/move`, { personId: yaw, date: DATE, time: '11:00' })).status).toBe(200);
    expect(await find(body.id)).toMatchObject({ personId: yaw, time: '11:00', endTime: '11:45' });
    expect((await desk('POST', `/day/bookings/${body.id}/move`, { personId: yaw, date: DATE, time: '11:00', end: '12:15' })).status).toBe(200);
    expect(await find(body.id)).toMatchObject({ endTime: '12:15' });
  });

  it('takes another chair when the first is busy, and will not move onto someone', async () => {
    const a = (await book({ time: '10:00' })).body.id;
    const b = (await book({ personId: yaw, time: '12:00' })).body.id;
    expect((await desk('POST', `/day/bookings/${b}/move`, { personId: yaw, date: DATE, time: '10:00' })).status).toBe(200);
    expect((await desk('POST', `/day/bookings/${b}/move`, { personId: kojo, date: DATE, time: '10:15' })).body).toMatchObject({ error: 'busy' });
    expect(await find(a)).toMatchObject({ time: '10:00' });
  });

  it('will not give a service to someone who does not do it', async () => {
    const { body } = await book({ services: [braid], personId: yaw });
    expect((await desk('POST', `/day/bookings/${body.id}/move`, { personId: kojo, date: DATE, time: '12:00' })).body).toMatchObject({ error: 'cannot_do' });
  });

  it('runs the chair, undoes a slip, and frees the time when finished early', async () => {
    const { body } = await book({ time: '09:00' });
    const set = (to: string) => desk('POST', `/day/bookings/${body.id}/status`, { to });
    expect((await set('arrived')).status).toBe(200);
    expect((await set('in_service')).status).toBe(200);
    expect((await desk('POST', `/day/bookings/${body.id}/undo`, { from: 'in_service' })).status).toBe(200);
    expect(await find(body.id)).toMatchObject({ status: 'arrived' });
    await set('in_service');
    now = at('09:20');
    expect((await set('completed')).status).toBe(200);
    expect(await find(body.id)).toMatchObject({ status: 'completed', endTime: '09:20' });
    expect((await book({ time: '09:20' })).status).toBe(200);
  });

  it('moves a booking to now when it starts early, if nobody is in the way', async () => {
    const early = (await book({ time: '11:00' })).body.id;
    await desk('POST', `/day/bookings/${early}/status`, { to: 'arrived' });
    await desk('POST', `/day/bookings/${early}/status`, { to: 'in_service' });
    expect(await find(early)).toMatchObject({ time: '09:00', endTime: '09:45' });

    const blocked = (await book({ time: '13:00' })).body.id;
    now = at('12:45');
    await book({ time: '12:15', name: 'Esi' });
    await desk('POST', `/day/bookings/${blocked}/status`, { to: 'arrived' });
    await desk('POST', `/day/bookings/${blocked}/status`, { to: 'in_service' });
    expect(await find(blocked)).toMatchObject({ status: 'in_service', time: '13:00' });
  });

  it('frees the chair for the next person in the same minute', async () => {
    const first = (await book({ time: '09:00' })).body.id;
    now = at('09:20') + 40_000;
    for (const to of ['arrived', 'in_service', 'completed']) await desk('POST', `/day/bookings/${first}/status`, { to });
    now += 5_000;
    expect((await book({ time: '09:20', walkIn: true })).status).toBe(200);
  });

  it('gives the time back when a customer does not come', async () => {
    const { body } = await book();
    expect((await desk('POST', `/day/bookings/${body.id}/status`, { to: 'no_show' })).status).toBe(200);
    expect((await book()).status).toBe(200);
  });

  it('lets a barber work their own chair and nothing else', async () => {
    const own = (await book()).body.id;
    const other = (await book({ personId: yaw })).body.id;
    expect((await day(barber)).bookings.map((b: any) => b.id)).toEqual([own]);
    expect((await barber('POST', `/day/bookings/${own}/status`, { to: 'arrived' })).status).toBe(200);
    expect((await barber('POST', `/day/bookings/${other}/status`, { to: 'arrived' })).status).toBe(404);
    expect((await barber('POST', `/day/bookings/${own}/status`, { to: 'cancelled' })).status).toBe(403);
    expect((await book({ time: '14:00' }, barber)).status).toBe(403);
    expect((await barber('GET', '/day/queue')).status).toBe(403);
    expect((await barber('GET', '/clients')).status).toBe(403);
  });

  it('keeps shops apart and refuses changes from other sites', async () => {
    const { body } = await book();
    expect((await outsider('POST', `/day/bookings/${body.id}/status`, { to: 'arrived' })).status).toBe(404);
    expect((await outsider('GET', `/day?from=${DATE}`)).body.bookings).toEqual([]);
    expect((await desk('POST', `/day/bookings/${body.id}/status`, { to: 'arrived' }, { origin: 'https://evil.test' })).status).toBe(403);
    expect((await anyone('GET', '/day')).status).toBe(401);
  });
});

describe('the queue', () => {
  const add = (name: string, serviceId = cut, personId: string | null = null) => {
    now += 1000;
    return desk('POST', '/day/queue', { name, serviceId, personId });
  };

  it('estimates each turn around the bookings, and seats the next one', async () => {
    await book({ time: '09:30' }); // Kojo is coming free only after this
    await add('Kwesi');
    await add('Ato');
    const line = (await queue()).line;
    expect(line.map((e: any) => [e.name, e.person, e.wait])).toEqual([['Kwesi', 'Yaw', 0], ['Ato', 'Yaw', 45]]);
    expect((await desk('POST', `/day/queue/${line[0].id}/seat`, {})).status).toBe(200);
    const after = await queue();
    expect(after.line.map((e: any) => e.name)).toEqual(['Ato']);
    expect(after.chairs.find((c: any) => c.name === 'Yaw')).toMatchObject({ client: 'Kwesi', until: '09:45' });
  });

  it('keeps counting someone who is running over', async () => {
    await add('Kwesi', cut, yaw);
    await desk('POST', `/day/queue/${(await queue()).line[0].id}/seat`, {});
    now = at('10:30');
    await add('Ato', cut, yaw);
    expect((await queue()).line[0]).toMatchObject({ wait: 5 });
  });

  it('will not seat someone on top of a booking', async () => {
    await book({ time: '09:30' });
    await add('Kwesi');
    const id = (await queue()).line[0].id;
    expect((await desk('POST', `/day/queue/${id}/seat`, { personId: kojo })).body).toMatchObject({ error: 'busy', canSqueeze: true });
    expect((await desk('POST', `/day/queue/${id}/seat`, { personId: kojo, squeeze: true })).status).toBe(200);
  });

  const join = (token = secret(), phone = '0241234567') =>
    anyone('POST', '/public/mine/queue/join', { token, name: 'Efo', phone, serviceId: cut });

  it('lets a customer join only when the shop opens it, and see only their own place', async () => {
    const token = secret();
    expect((await join(token)).body).toEqual({ error: 'closed' });
    await desk('POST', '/day/queue/open', { open: true });
    await add('Kwesi');
    now += 1000;
    expect((await join(token)).body.place).toMatchObject({ status: 'waiting', ahead: 1, wait: 0 });
    expect((await join(token)).body.place).toMatchObject({ ahead: 1 }); // the same link again
    expect((await join()).body).toEqual({ error: 'already' });
    const status = await anyone('POST', '/public/mine/queue/status', { token });
    expect(JSON.stringify(status.body)).not.toContain('Kwesi');
    expect((await anyone('POST', '/public/mine/queue/leave', { token })).body.place).toMatchObject({ status: 'left' });
    expect((await anyone('POST', '/public/theirs/queue/status', { token })).status).toBe(404);
  });

  it('takes no one after the day is over', async () => {
    await desk('POST', '/day/queue/open', { open: true });
    now = at('16:30');
    expect((await join()).body).toEqual({ error: 'full' });
  });
});

describe('clients', () => {
  it('keeps notes encrypted, from the right people only', async () => {
    await book({ phone: '0241234567' });
    const [client] = (await desk('GET', '/clients?q=024')).body.clients;
    expect(client).toMatchObject({ name: 'Ama', phone: '+233241234567' });
    expect((await desk('POST', `/clients/${client.id}/notes`, { body: 'Allergic to latex' })).status).toBe(200);
    const stored = (await admin.query('SELECT body FROM client_note')).rows[0].body as string;
    expect(stored).toMatch(/^v1:/);
    expect(stored).not.toContain('latex');
    const full = (await desk('GET', `/clients/${client.id}`)).body;
    expect(full.notes.map((n: any) => n.body)).toEqual(['Allergic to latex']);
    expect(full.visits).toMatchObject([{ person: 'Kojo', time: '10:00', services: ['Haircut'] }]);
    expect((await barber('GET', `/clients/${client.id}`)).status).toBe(403);
    expect((await outsider('GET', `/clients/${client.id}`)).status).toBe(404);
    expect((await outsider('POST', `/clients/${client.id}/notes`, { body: 'x' })).status).toBe(404);
    expect((await desk('DELETE', `/clients/${client.id}/notes/${full.notes[0].id}`)).status).toBe(200);
  });
});
