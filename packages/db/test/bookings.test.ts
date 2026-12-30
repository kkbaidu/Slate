import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { Temporal } from 'temporal-polyfill';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { availableTimes, planService, allocationsFor, type AvailabilityInput, type Service } from '../../domain/src/index.ts';
import { adminPool, asBusiness, bookingService, connect, localDatabase, prepareDatabase, type Booked, type Slot } from '../src/index.ts';

const at = (iso: string) => Temporal.Instant.from(iso).epochMilliseconds;
const business = randomUUID();
const branchId = randomUUID();
/** The app's own login, so row-level security applies to everything under test. */
let pool: pg.Pool;
/** The table owner, for set-up and for looking at what was stored. */
let admin: pg.Pool;
let time: Date;
let db: ReturnType<typeof bookingService>;
let kojo: string, yaw: string, chair: string;

const later = (minutes: number) => (time = new Date(time.getTime() + minutes * 60_000));
const slot = (subjectId: string, from: string, to: string): Slot => ({ subjectId, start: at(`2027-01-04T${from}:00Z`), end: at(`2027-01-04T${to}:00Z`) });
const hold = (slots: Slot[], requestId: string = randomUUID()) => db.hold({ branchId, requestId, slots });
const walkIn = (slots: Slot[], override = false) =>
  db.staffBook({ branchId, requestId: randomUUID(), slots, actor: 'ama@front-desk', override });
const id = (r: Booked) => {
  if (!r.ok) throw new Error(`expected a booking, got ${r.reason}`);
  return r.bookingId;
};
const status = async (bookingId: string) => (await admin.query('SELECT status FROM booking WHERE id = $1', [bookingId])).rows[0].status;
const count = async (sql: string) => Number((await admin.query(`SELECT count(*) FROM ${sql}`)).rows[0].count);

/** Opens every connection first, then lets all attempts go at once. */
async function together<T>(n: number, attempt: (i: number) => Promise<T>): Promise<T[]> {
  const clients = await Promise.all(Array.from({ length: n }, () => pool.connect()));
  clients.forEach((c) => c.release());
  return Promise.all(Array.from({ length: n }, (_, i) => attempt(i)));
}
const tally = (results: { ok: boolean; reason?: string }[]) =>
  results.reduce<Record<string, number>>((t, r) => ({ ...t, [r.ok ? 'ok' : r.reason!]: (t[r.ok ? 'ok' : r.reason!] ?? 0) + 1 }), {});

const addSubject = async (subjectId: string, kind: 'staff' | 'resource') =>
  admin.query('INSERT INTO subject (id, business_id, branch_id, kind, name, resource_type) VALUES ($1, $2, $3, $4, $5, $6)', [
    subjectId, business, branchId, kind, kind, kind === 'resource' ? 'chair' : null,
  ]);

beforeAll(async () => {
  await prepareDatabase('slate_test', { recreate: true });
  admin = adminPool('slate_test');
  // Only an admin may set this; it applies to the app's connections made after it.
  await admin.query(`ALTER ROLE slate_app IN DATABASE slate_test SET deadlock_timeout = '20ms'`);
  pool = connect(localDatabase('slate_test'), 'slate_app', undefined, 120);
  await admin.query(`INSERT INTO business (id, name, slug) VALUES ($1, 'Test', 'test')`, [business]);
  await admin.query(`INSERT INTO branch (id, business_id, name) VALUES ($1, $2, 'Osu')`, [branchId, business]);
});
afterAll(async () => {
  await pool?.end();
  await admin?.end();
});
beforeEach(async () => {
  [kojo, yaw, chair] = [randomUUID(), randomUUID(), randomUUID()];
  await addSubject(kojo, 'staff');
  await addSubject(yaw, 'staff');
  await addSubject(chair, 'resource');
  time = new Date('2027-01-01T09:00:00Z');
  db = bookingService(pool, business, () => time);
});

describe('one slot, many at once', () => {
  it.each([1, 2, 3, 4, 5])('100 simultaneous bookings give exactly one (round %i)', async () => {
    const results = await together(100, () => hold([slot(kojo, '10:00', '10:45')]));
    expect(tally(results)).toEqual({ ok: 1, taken: 99 });
    expect(await count(`allocation WHERE subject_id = '${kojo}'`)).toBe(1);
  });

  it('the database alone allows one, with no locks and no application checks', async () => {
    // Without locks these transactions deadlock one another in long chains. At the
    // default of a second per deadlock that can take over a minute, so detect faster.
    const subject = kojo;
    const results = await together(100, async () => {
      try {
        await asBusiness(pool, business, async (c) => {
          const bookingId = randomUUID();
          await c.query(`INSERT INTO booking (id, business_id, branch_id, request_id, status) VALUES ($1, $2, $3, $4, 'confirmed')`, [bookingId, business, branchId, randomUUID()]);
          await c.query(
            `INSERT INTO allocation (business_id, booking_id, subject_id, during) VALUES ($1, $2, $3, '[2027-01-04 10:00Z, 2027-01-04 10:45Z)')`,
            [business, bookingId, subject],
          );
        });
        return { ok: true };
      } catch (error) {
        return { ok: false, reason: (error as { code: string }).code };
      }
    });
    const t = tally(results);
    expect(t.ok).toBe(1);
    // Losers are refused by the constraint, or picked as a deadlock victim twice running.
    expect((t['23P01'] ?? 0) + (t['40P01'] ?? 0)).toBe(99);
    expect(await count(`allocation WHERE subject_id = '${subject}'`)).toBe(1);
  });

  it('overlapping, not identical, times still cannot both win', async () => {
    const results = await together(60, (i) => {
      const start = at('2027-01-04T10:00:00Z') + (i % 6) * 5 * 60_000;
      return hold([{ subjectId: kojo, start, end: start + 45 * 60_000 }]);
    });
    expect(tally(results)).toEqual({ ok: 1, taken: 59 });
  });

  it('two people wanting one chair: one wins, and the loser keeps nothing', async () => {
    const results = await together(100, (i) => hold([slot(i % 2 ? kojo : yaw, '10:00', '10:45'), slot(chair, '10:00', '10:45')]));
    expect(tally(results)).toEqual({ ok: 1, taken: 99 });
    expect(await count(`allocation WHERE subject_id IN ('${kojo}', '${yaw}', '${chair}')`)).toBe(2);
  });

  it('back to back is not a clash', async () => {
    expect((await hold([slot(kojo, '10:00', '11:00')])).ok).toBe(true);
    expect((await hold([slot(kojo, '11:00', '12:00')])).ok).toBe(true);
    expect((await hold([slot(kojo, '09:00', '10:00')])).ok).toBe(true);
  });

  it('the same request sent many times makes one booking', async () => {
    const results = await together(50, () => hold([slot(kojo, '10:00', '10:45')], `repeat-${kojo}`));
    expect(new Set(results.map(id)).size).toBe(1);
  });

  it('the same request id for two different slots still makes one booking', async () => {
    const results = await together(20, (i) => hold([slot(i % 2 ? kojo : yaw, '10:00', '10:45')], `twice-${kojo}`));
    expect(new Set(results.map(id)).size).toBe(1);
    expect(await count(`allocation WHERE subject_id IN ('${kojo}', '${yaw}')`)).toBe(1);
  });

  it('rejects a slot that belongs to another business', async () => {
    const other = randomUUID();
    const otherBranch = randomUUID();
    await admin.query(`INSERT INTO business (id, name, slug) VALUES ($1, 'Other', $2)`, [other, other]);
    await admin.query(`INSERT INTO branch (id, business_id, name) VALUES ($1, $2, 'Tema')`, [otherBranch, other]);
    const theirs = bookingService(pool, other, () => time);
    await expect(theirs.hold({ branchId: otherBranch, requestId: randomUUID(), slots: [slot(kojo, '10:00', '10:45')] }))
      .rejects.toMatchObject({ code: '23503' });
  });

  it('gives another business no way to touch a booking', async () => {
    const mine = id(await hold([slot(kojo, '10:00', '10:45')]));
    const theirs = bookingService(pool, randomUUID(), () => time);
    expect(await theirs.confirm(mine, 'x')).toEqual({ ok: false, reason: 'not_found' });
    expect(await theirs.release(mine, 'cancelled', 'x')).toEqual({ ok: false, reason: 'not_allowed' });
    expect(await theirs.busy([kojo], at('2027-01-04T00:00:00Z'), at('2027-01-05T00:00:00Z'))).toEqual([]);
    later(11);
    expect(await theirs.sweepExpired()).toBe(0);
    expect(await status(mine)).toBe('held');
  });
});

describe('holds that expire', () => {
  const ten = () => [slot(kojo, '10:00', '10:45')];

  it('blocks until the last moment, then lets exactly one of 100 take over', async () => {
    const first = id(await hold(ten()));
    later(9.99);
    expect(await hold(ten())).toEqual({ ok: false, reason: 'taken' });
    later(0.01);
    const results = await together(100, () => hold(ten()));
    expect(tally(results)).toEqual({ ok: 1, taken: 99 });
    expect(await status(first)).toBe('expired');
  });

  it('confirms a late payment when the time is still free', async () => {
    const swept = id(await hold(ten()));
    later(11);
    expect(await db.sweepExpired()).toBeGreaterThanOrEqual(1);
    expect(await status(swept)).toBe('expired');
    expect(await db.confirm(swept, 'paystack')).toEqual({ ok: true });
    expect(await hold(ten())).toEqual({ ok: false, reason: 'taken' });
    expect(await db.confirm(swept, 'paystack')).toEqual({ ok: true }); // webhook sent twice
  });

  it('says "taken" for a late payment when someone else has the time', async () => {
    const first = id(await hold(ten()));
    later(11);
    id(await hold(ten()));
    expect(await db.confirm(first, 'paystack')).toEqual({ ok: false, reason: 'taken' });
    expect(await status(first)).toBe('expired');
  });

  it('also refuses a late payment over a squeeze-in', async () => {
    const first = id(await hold(ten()));
    later(11);
    await db.sweepExpired();
    id(await walkIn(ten(), true));
    expect(await db.confirm(first, 'paystack')).toEqual({ ok: false, reason: 'taken' });
  });

  it('a payment racing a new booking for a lapsed hold ends with one owner', async () => {
    for (let round = 0; round < 25; round++) {
      const from = at('2027-02-01T08:00:00Z') + round * 3_600_000;
      const slots = [{ subjectId: kojo, start: from, end: from + 45 * 60_000 }];
      const first = id(await hold(slots));
      later(11);
      const results = await Promise.all([db.confirm(first, 'paystack'), hold(slots)]);
      expect(tally(results)).toEqual({ ok: 1, taken: 1 });
    }
  });

  it('a confirmed booking never expires', async () => {
    const booking = id(await hold(ten()));
    await db.confirm(booking, 'paystack');
    later(60);
    expect(await hold(ten())).toEqual({ ok: false, reason: 'taken' });
  });
});

describe('moving', () => {
  const booked = async (from: string, to: string, who = kojo) => id(await walkIn([slot(who, from, to)]));

  it('takes the new time and frees the old one', async () => {
    const booking = await booked('10:00', '10:45');
    expect(await db.move({ bookingId: booking, slots: [slot(yaw, '12:00', '12:45')], actor: 'front-desk' })).toEqual({ ok: true });
    expect((await hold([slot(kojo, '10:00', '10:45')])).ok).toBe(true);
    expect(await hold([slot(yaw, '12:00', '12:45')])).toEqual({ ok: false, reason: 'taken' });
  });

  it('keeps the old time if the new one is taken', async () => {
    const booking = await booked('10:00', '10:45');
    await booked('12:00', '12:45');
    expect(await db.move({ bookingId: booking, slots: [slot(kojo, '12:30', '13:15')], actor: 'front-desk' })).toEqual({ ok: false, reason: 'taken' });
    expect(await hold([slot(kojo, '10:00', '10:45')])).toEqual({ ok: false, reason: 'taken' });
  });

  it('may overlap its own old time (nudge or stretch)', async () => {
    const booking = await booked('10:00', '10:45');
    expect(await db.move({ bookingId: booking, slots: [slot(kojo, '10:15', '11:30')], actor: 'front-desk' })).toEqual({ ok: true });
    expect(await db.busy([kojo], at('2027-01-04T00:00:00Z'), at('2027-01-05T00:00:00Z'))).toEqual([slot(kojo, '10:15', '11:30')]);
  });

  it('many moves onto one empty time: one lands', async () => {
    const bookings = await Promise.all(Array.from({ length: 30 }, async () => {
      const own = randomUUID();
      await addSubject(own, 'staff');
      return booked('08:00', '08:45', own);
    }));
    const results = await together(30, (i) => db.move({ bookingId: bookings[i]!, slots: [slot(kojo, '15:00', '15:45')], actor: 'front-desk' }));
    expect(tally(results)).toEqual({ ok: 1, taken: 29 });
  });

  it('two bookings swapping places at once do not corrupt either', async () => {
    const a = await booked('10:00', '10:45');
    const b = await booked('12:00', '12:45');
    const results = await together(2, (i) =>
      db.move({ bookingId: [a, b][i]!, slots: [i ? slot(kojo, '10:00', '10:45') : slot(kojo, '12:00', '12:45')], actor: 'front-desk' }));
    expect(tally(results)).toEqual({ taken: 2 });
    expect(await count(`allocation WHERE subject_id = '${kojo}' AND active`)).toBe(2);
  });

  it('refuses to move a cancelled booking, and cancelling frees the time', async () => {
    const booking = await booked('10:00', '10:45');
    await db.release(booking, 'cancelled', 'customer');
    expect((await hold([slot(kojo, '10:00', '10:45')])).ok).toBe(true);
    expect(await db.move({ bookingId: booking, slots: [slot(yaw, '12:00', '12:45')], actor: 'x' })).toEqual({ ok: false, reason: 'not_allowed' });
  });
});

describe('processing gaps', () => {
  const colour: Service = {
    steps: [
      { kind: 'busy', minutes: 40 },
      { kind: 'processing', minutes: 45 },
      { kind: 'busy', minutes: 35 },
    ],
  };
  const colourSlots = () => allocationsFor(planService(colour, at('2027-01-04T10:00:00Z')), kojo, new Map());

  it('lets another client into the gap, and only into the gap', async () => {
    id(await hold(colourSlots()));
    expect((await hold([slot(kojo, '10:40', '11:25')])).ok).toBe(true);
    expect(await hold([slot(kojo, '11:20', '11:35')])).toEqual({ ok: false, reason: 'taken' });
  });
});

describe('the staff override', () => {
  const ten = () => [slot(kojo, '10:00', '10:45')];

  it('squeezes someone in on purpose and records who', async () => {
    id(await hold(ten()));
    const extra = id(await walkIn(ten(), true));
    const { rows } = await admin.query('SELECT actor, data FROM booking_event WHERE booking_id = $1', [extra]);
    expect(rows).toEqual([{ actor: 'ama@front-desk', data: { override: true } }]);
  });

  it('is not automatic: staff booking without it is refused like anyone else', async () => {
    id(await walkIn(ten()));
    expect(await walkIn(ten())).toEqual({ ok: false, reason: 'taken' });
  });

  it('counts as busy for online booking, although the constraint ignores it', async () => {
    id(await walkIn(ten(), true));
    expect(await hold(ten())).toEqual({ ok: false, reason: 'taken' });
    expect(await walkIn(ten())).toEqual({ ok: false, reason: 'taken' });
  });

  it('cannot be asked for by online booking', async () => {
    id(await walkIn(ten()));
    const sneaky = { branchId, requestId: randomUUID(), slots: ten(), override: true, actor: 'x' };
    expect(await db.hold(sneaky)).toEqual({ ok: false, reason: 'taken' });
  });

  it('racing online bookings: an online one never lands on top of a squeeze-in', async () => {
    for (let round = 0; round < 40; round++) {
      const from = at('2027-03-01T08:00:00Z') + round * 3_600_000;
      const slots = [{ subjectId: kojo, start: from, end: from + 45 * 60_000 }];
      const [online, staff] = await together(2, (i) => (i ? walkIn(slots, true) : hold(slots)));
      id(staff!);
      if (online!.ok) {
        const order = await admin.query('SELECT booking_id FROM booking_event WHERE booking_id = ANY($1) ORDER BY id', [[online!.bookingId, id(staff!)]]);
        expect(order.rows[0].booking_id).toBe(online!.bookingId);
      }
    }
  });
});

describe('with the engine, across a clock change', () => {
  const service: Service = { steps: [{ kind: 'busy', minutes: 30 }] };

  it('books every time the engine offers on a fall-back night, then offers none', async () => {
    const input = (busy: Slot[]): AvailabilityInput => ({
      timeZone: 'Europe/London', now: at('2027-10-01T00:00:00Z'), fromDate: '2027-10-31', toDate: '2027-10-31',
      leadMinutes: 0, horizonDays: 60, slotStepMinutes: 30, service,
      people: [{ id: kojo, weekly: { 7: [{ from: '00:00', to: '03:00' }] }, busy }],
    });
    const offers = availableTimes(input([]));
    expect(offers.map((o) => o.time)).toEqual(['00:00', '00:30', '01:00', '01:30', '01:00', '01:30', '02:00', '02:30']);
    for (const offer of offers) expect((await hold(offer.choices[0]!.allocations)).ok).toBe(true);
    const busy = await db.busy([kojo], at('2027-10-30T00:00:00Z'), at('2027-11-01T12:00:00Z'));
    expect(availableTimes(input(busy))).toEqual([]);
  });
});
