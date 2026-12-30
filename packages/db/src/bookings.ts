import { randomUUID } from 'node:crypto';
import { allowedFrom, type Status } from '@slate/domain';
import type pg from 'pg';
import { asBusiness } from './client.ts';

export interface Slot {
  subjectId: string;
  /** Epoch milliseconds, half open. */
  start: number;
  end: number;
}

export type Result<T = object> =
  | ({ ok: true } & T)
  | { ok: false; reason: 'taken' | 'not_found' | 'not_allowed' | 'expired' };

export type Booked = Result<{ bookingId: string; status: string }>;

interface NewBooking {
  branchId: string;
  /** Made by the caller; sending it again returns the same booking. */
  requestId: string;
  slots: readonly Slot[];
  record?: AlsoWrite;
}

/** More writes that must succeed or fail with the booking itself. */
export type AlsoWrite = (c: pg.PoolClient, bookingId: string) => Promise<void>;

const DAY = 86_400_000;
const WAITING = ['held', 'awaiting_deposit'];
const MOVABLE = ['held', 'awaiting_deposit', 'confirmed', 'arrived', 'in_service'];

class Refused extends Error {
  readonly reason: Exclude<Result, { ok: true }>['reason'];
  constructor(reason: Refused['reason']) {
    super(reason);
    this.reason = reason;
  }
}

const code = (e: unknown) => (e as { code?: string }).code;

async function refusable<T extends object>(work: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, ...(await work()) };
  } catch (error) {
    if (error instanceof Refused) return { ok: false, reason: error.reason };
    if (code(error) === '23P01') return { ok: false, reason: 'taken' }; // the exclusion constraint
    throw error;
  }
}

const columns = (slots: readonly Slot[]) => [
  slots.map((s) => s.subjectId),
  slots.map((s) => new Date(s.start)),
  slots.map((s) => new Date(s.end)),
];

const NEW_SLOTS = `unnest($1::uuid[], $2::timestamptz[], $3::timestamptz[]) AS n(subject_id, starts, ends)`;

/**
 * One transaction lock per person (or chair) and day, always in the same order.
 * The constraint ignores override rows, so every writer has to queue here
 * before it looks for one.
 */
async function lock(c: pg.PoolClient, slots: readonly Slot[]) {
  const keys = new Set<string>();
  for (const s of slots) {
    for (let day = Math.floor(s.start / DAY); day <= Math.floor((s.end - 1) / DAY); day++) keys.add(`${s.subjectId}:${day}`);
  }
  for (const key of [...keys].sort()) await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [key]);
}

const EXPIRE = (where: string) => `
  WITH gone AS (
    UPDATE booking b SET status = 'expired'
     WHERE b.status IN ('held', 'awaiting_deposit') AND b.hold_expires_at <= $4 AND ${where}
    RETURNING b.id, b.business_id
  ), freed AS (
    UPDATE allocation SET active = false WHERE booking_id IN (SELECT id FROM gone)
  )
  INSERT INTO booking_event (business_id, booking_id, at, actor, kind)
  SELECT business_id, id, $4, 'system', 'expired' FROM gone`;

/** Frees expired holds in the way. A constraint cannot test the time, so we do. */
async function releaseExpired(c: pg.PoolClient, slots: readonly Slot[], now: Date, self: string | null) {
  await c.query(
    EXPIRE(`b.id IS DISTINCT FROM $5 AND EXISTS (
      SELECT 1 FROM allocation a JOIN ${NEW_SLOTS}
        ON a.subject_id = n.subject_id AND a.during && tstzrange(n.starts, n.ends)
      WHERE a.booking_id = b.id AND a.active)`),
    [...columns(slots), now, self],
  );
}

/** The constraint does not see override rows, so look for them by hand. */
async function refuseOverOverride(c: pg.PoolClient, slots: readonly Slot[], self: string | null) {
  const { rowCount } = await c.query(
    `SELECT 1 FROM allocation a JOIN ${NEW_SLOTS}
        ON a.subject_id = n.subject_id AND a.during && tstzrange(n.starts, n.ends)
      WHERE a.active AND a.override AND a.booking_id IS DISTINCT FROM $4 LIMIT 1`,
    [...columns(slots), self],
  );
  if (rowCount) throw new Refused('taken');
}

async function insertSlots(c: pg.PoolClient, businessId: string, bookingId: string, slots: readonly Slot[], override: boolean) {
  await c.query(
    `INSERT INTO allocation (business_id, booking_id, subject_id, during, override)
     SELECT $4, $5, n.subject_id, tstzrange(n.starts, n.ends), $6 FROM ${NEW_SLOTS}`,
    [...columns(slots), businessId, bookingId, override],
  );
}

const event = (c: pg.PoolClient, bookingId: string, at: Date, actor: string, kind: string, data: object = {}) =>
  c.query(
    'INSERT INTO booking_event (business_id, booking_id, at, actor, kind, data) VALUES (current_business(), $1, $2, $3, $4, $5)',
    [bookingId, at, actor, kind, JSON.stringify(data)],
  );

function check(slots: readonly Slot[]) {
  if (!slots.length || slots.some((s) => !(s.start < s.end))) throw new RangeError('A booking needs at least one non-empty slot.');
}

/** Every call runs as one business; row-level security hides the others. */
export function bookingService(pool: pg.Pool, businessId: string, clock: () => Date = () => new Date()) {
  const run = <T>(work: (c: pg.PoolClient) => Promise<T>) => asBusiness(pool, businessId, work);

  async function findRequest(c: pg.PoolClient, requestId: string) {
    const { rows } = await c.query('SELECT id AS "bookingId", status FROM booking WHERE business_id = $1 AND request_id = $2', [businessId, requestId]);
    return rows[0] as { bookingId: string; status: string } | undefined;
  }

  async function create(
    input: NewBooking & { actor: string; status: 'held' | 'confirmed' | 'arrived' | 'in_service'; holdMinutes: number | null; override: boolean },
  ): Promise<Booked> {
    check(input.slots);
    const attempt = () => refusable(() => run(async (c) => {
      await lock(c, input.slots);
      const repeat = await findRequest(c, input.requestId);
      if (repeat) return repeat;

      const now = clock();
      await releaseExpired(c, input.slots, now, null);
      if (!input.override) await refuseOverOverride(c, input.slots, null);

      const bookingId = randomUUID();
      const expires = input.holdMinutes === null ? null : new Date(now.getTime() + input.holdMinutes * 60_000);
      await c.query(
        'INSERT INTO booking (id, business_id, branch_id, request_id, status, hold_expires_at, override) VALUES ($1, $2, $3, $4, $5, $6, $7)',
        [bookingId, businessId, input.branchId, input.requestId, input.status, expires, input.override],
      );
      await insertSlots(c, businessId, bookingId, input.slots, input.override);
      await event(c, bookingId, now, input.actor, input.status, input.override ? { override: true } : {});
      await input.record?.(c, bookingId);
      return { bookingId, status: input.status };
    }));
    try {
      return await attempt();
    } catch (error) {
      // The same request arrived twice at once, for slots that share no lock.
      const repeat = code(error) === '23505' && (await run((c) => findRequest(c, input.requestId)));
      if (repeat) return { ok: true, ...repeat };
      throw error;
    }
  }

  return {
    /** Online booking. There is no way to ask for an override here. */
    hold: (input: NewBooking & { holdMinutes?: number }): Promise<Booked> =>
      create({
        branchId: input.branchId, requestId: input.requestId, slots: input.slots, record: input.record,
        actor: 'online', status: 'held', holdMinutes: input.holdMinutes ?? 10, override: false,
      }),

    /** Diary and walk-ins. `override` overlaps on purpose and records who did it. */
    staffBook: (input: NewBooking & { actor: string; override?: boolean; status?: 'confirmed' | 'arrived' | 'in_service' }): Promise<Booked> =>
      create({ ...input, status: input.status ?? 'confirmed', holdMinutes: null, override: input.override ?? false }),

    /**
     * Turns a hold into a booking, for example when a payment arrives.
     * A late payment tries to take the same time again; "taken" means offer
     * another time or refund.
     */
    confirm(bookingId: string, actor: string, record?: AlsoWrite): Promise<Result> {
      return this.advance(bookingId, actor, 'confirmed', null, record);
    },

    /** The time stays held while the customer pays the deposit. */
    awaitDeposit(bookingId: string, holdMinutes: number, record?: AlsoWrite): Promise<Result> {
      return this.advance(bookingId, 'customer', 'awaiting_deposit', holdMinutes, record);
    },

    async advance(bookingId: string, actor: string, to: 'confirmed' | 'awaiting_deposit', holdMinutes: number | null, record?: AlsoWrite): Promise<Result> {
      const { rows } = await run((c) => c.query(
        `SELECT subject_id AS "subjectId", lower(during) AS start, upper(during) AS end FROM allocation WHERE booking_id = $1`,
        [bookingId],
      ));
      const slots: Slot[] = rows.map((r) => ({ subjectId: r.subjectId, start: r.start.getTime(), end: r.end.getTime() }));
      return refusable(() => run(async (c) => {
        await lock(c, slots);
        const found = await c.query('SELECT status, override FROM booking WHERE id = $1 FOR UPDATE', [bookingId]);
        const booking = found.rows[0];
        if (!booking) throw new Refused('not_found');
        if (booking.status === to) return {};
        const now = clock();
        if (booking.status === 'expired') {
          await releaseExpired(c, slots, now, bookingId);
          if (!booking.override) await refuseOverOverride(c, slots, bookingId);
          await c.query('UPDATE allocation SET active = true WHERE booking_id = $1', [bookingId]);
        } else if (!allowedFrom(to).includes(booking.status)) {
          throw new Refused('not_allowed');
        }
        // A hold past its time but not yet released still owns the slot, so it can confirm.
        const expires = holdMinutes === null ? null : new Date(now.getTime() + holdMinutes * 60_000);
        await c.query('UPDATE booking SET status = $2, hold_expires_at = $3 WHERE id = $1', [bookingId, to, expires]);
        await event(c, bookingId, now, actor, to, booking.status === 'expired' ? { late: true } : {});
        await record?.(c, bookingId);
        return {};
      }));
    },

    /** One transaction: the old time is freed only if the new one is taken. */
    async move(input: { bookingId: string; slots: readonly Slot[]; actor: string; override?: boolean; from?: readonly string[] }): Promise<Result> {
      check(input.slots);
      const override = input.override ?? false;
      return refusable(() => run(async (c) => {
        await lock(c, input.slots);
        const found = await c.query('SELECT business_id, status, hold_expires_at FROM booking WHERE id = $1 FOR UPDATE', [input.bookingId]);
        const booking = found.rows[0];
        if (!booking) throw new Refused('not_found');
        const now = clock();
        if (!(input.from ?? MOVABLE).includes(booking.status)) throw new Refused('not_allowed');
        if (WAITING.includes(booking.status) && booking.hold_expires_at && booking.hold_expires_at <= now) throw new Refused('expired');

        await releaseExpired(c, input.slots, now, input.bookingId);
        if (!override) await refuseOverOverride(c, input.slots, input.bookingId);
        const old = await c.query(
          `DELETE FROM allocation WHERE booking_id = $1
           RETURNING subject_id AS "subjectId", lower(during) AS start, upper(during) AS end`,
          [input.bookingId],
        );
        await insertSlots(c, booking.business_id, input.bookingId, input.slots, override);
        await c.query('UPDATE booking SET override = $2 WHERE id = $1', [input.bookingId, override]);
        await event(c, input.bookingId, now, input.actor, 'moved', { from: old.rows, to: input.slots, override });
        return {};
      }));
    },

    /** Cancel or no-show: both give the time back. */
    async release(bookingId: string, to: 'cancelled' | 'no_show', actor: string): Promise<Result> {
      return refusable(() => run(async (c) => {
        const { rowCount } = await c.query(
          `UPDATE booking SET status = $2 WHERE id = $1 AND status = ANY($3)`,
          [bookingId, to, allowedFrom(to)],
        );
        if (!rowCount) throw new Refused('not_allowed');
        await c.query('UPDATE allocation SET active = false WHERE booking_id = $1', [bookingId]);
        await event(c, bookingId, clock(), actor, to);
        return {};
      }));
    },

    /**
     * The shop day: arrived, started, finished. Finishing early gives the rest of the time back.
     */
    async progress(bookingId: string, to: 'arrived' | 'in_service' | 'completed', actor: string): Promise<Result> {
      return refusable(() => run(async (c) => {
        const { rowCount } = await c.query('UPDATE booking SET status = $2 WHERE id = $1 AND status = ANY($3)', [bookingId, to, allowedFrom(to)]);
        if (!rowCount) throw new Refused('not_allowed');
        const now = clock();
        // Seated early: the booking moves to now, unless that would run into someone else.
        if (to === 'in_service') {
          await c.query('SAVEPOINT early');
          try {
            await c.query(
              `UPDATE allocation a SET during = tstzrange(lower(a.during) - f.by, upper(a.during) - f.by)
                 FROM (SELECT min(lower(during)) - date_trunc('minute', $2::timestamptz) AS by FROM allocation WHERE booking_id = $1 AND active) f
                WHERE a.booking_id = $1 AND a.active AND f.by > interval '0'`,
              [bookingId, now],
            );
          } catch (error) {
            if (code(error) !== '23P01') throw error;
            await c.query('ROLLBACK TO SAVEPOINT early');
          }
        }
        if (to === 'completed') {
          // Whole minutes, like seating: the next person can sit down straight away.
          const done = new Date(Math.floor(now.getTime() / 60_000) * 60_000);
          await c.query('UPDATE allocation SET active = false WHERE booking_id = $1 AND lower(during) >= $2', [bookingId, done]);
          await c.query(
            'UPDATE allocation SET during = tstzrange(lower(during), $2) WHERE booking_id = $1 AND lower(during) < $2 AND upper(during) > $2',
            [bookingId, done],
          );
        }
        await event(c, bookingId, now, actor, to);
        return {};
      }));
    },

    /** Takes back a mistaken "arrived" or "start". */
    async undo(bookingId: string, from: 'arrived' | 'in_service', actor: string): Promise<Result> {
      const to: Status = from === 'arrived' ? 'confirmed' : 'arrived';
      return refusable(() => run(async (c) => {
        const { rowCount } = await c.query('UPDATE booking SET status = $2 WHERE id = $1 AND status = $3', [bookingId, to, from]);
        if (!rowCount) throw new Refused('not_allowed');
        await event(c, bookingId, clock(), actor, 'undone', { from, to });
        return {};
      }));
    },

    /** For the job worker. Booking does not depend on it having run. */
    async sweepExpired(): Promise<number> {
      const { rowCount } = await run((c) => c.query(EXPIRE('$1::int IS NULL AND $2::int IS NULL AND $3::int IS NULL'), [null, null, null, clock()]));
      return rowCount ?? 0;
    },

    /** What the engine should treat as busy. Expired holds do not count. */
    async busy(subjectIds: readonly string[], from: number, to: number, except: string | null = null): Promise<Slot[]> {
      const { rows } = await run((c) => c.query(
        `SELECT a.subject_id AS "subjectId", lower(a.during) AS start, upper(a.during) AS end
           FROM allocation a JOIN booking b ON b.id = a.booking_id
          WHERE a.active AND a.subject_id = ANY($1) AND a.during && tstzrange($2, $3)
            AND NOT (b.status IN ('held', 'awaiting_deposit') AND coalesce(b.hold_expires_at <= $4, false))
            AND b.id IS DISTINCT FROM $5
          ORDER BY 1, 2`,
        [subjectIds, new Date(from), new Date(to), clock(), except],
      ));
      return rows.map((r) => ({ subjectId: r.subjectId, start: r.start.getTime(), end: r.end.getTime() }));
    },
  };
}
