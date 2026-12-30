/**
 * What anyone may do without an account: look at a published shop, book, and change that booking
 * through its private link. The link's secret is made in the customer's browser and only its hash is
 * stored; it is sent in request bodies, never in an address.
 */
import { asBusiness, bookingService, publishedBusiness, type Slot } from '@slate/db';
import { addDays, canMove, localParts, normalisePhone, quote, whole } from '@slate/domain';
import { createHash } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type pg from 'pg';
import { z } from 'zod';
import { theLine, waitMinutes } from './line.ts';
import type { Money } from './money.ts';
import { basket, loadShop, offers, photoUrl, today, whoCan, type Shop } from './shop.ts';

/** How far ahead one request looks. The customer page asks for two weeks at a time. */
const DAYS = 14;
/** Open holds a shop can have at once, so a script cannot sit on the whole diary. */
const MAX_HOLDS = 30;
/** Bookings one phone number can have ahead of it at one shop. */
const MAX_PER_PHONE = 3;
/** New holds per shop per minute. */
const HOLDS_A_MINUTE = 60;
/**
 * New online bookings a shop takes in an hour and in a day. Phone numbers are not checked, so this is
 * what stops invented ones filling the diary. Staff are not limited.
 */
const BOOKINGS_AN_HOUR = 20;
const BOOKINGS_A_DAY = 60;
/** People waiting at once, and new joins per shop per minute. */
const MAX_WAITING = 30;
const JOINS_A_MINUTE = 20;

const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const ids = z.array(z.uuid()).max(10);
const person = z.union([z.literal('any'), z.uuid()]);
const hashed = (secret: string) => createHash('sha256').update(secret).digest('hex');

const Times = z.object({ services: ids.min(1), addOns: ids.default([]), person: person.default('any'), from: z.iso.date().optional() });
const Hold = z.object({ token, services: ids.min(1), addOns: ids.default([]), person, start: z.number().int() });
const Confirm = z.object({ token, name: z.string().trim().min(1).max(80), phone: z.string().max(40), website: z.string().max(0).optional() });
const Manage = z.object({ token });
const Join = z.object({
  token, name: z.string().trim().min(1).max(80), phone: z.string().max(40), serviceId: z.uuid(),
  personId: z.uuid().nullable().default(null), website: z.string().max(0).optional(),
});
const Move = z.object({ token, start: z.number().int(), person: person.optional() });
const MoveTimes = z.object({ token, person: person.optional(), from: z.iso.date().optional() });

class Refuse extends Error {
  readonly reason: string;
  constructor(reason: string) {
    super(reason);
    this.reason = reason;
  }
}

interface Stored {
  id: string;
  status: string;
  holdExpired: boolean;
  plan: { serviceIds: string[]; addOnIds: string[] };
  price: number;
  notice: number;
  name: string | null;
  start: Date;
  end: Date;
  personId: string;
  personName: string;
  items: { name: string; price: number; minutes: number }[];
  /** What the shop's rule asks for this basket. */
  asked: number;
  holdUntil: Date | null;
  payment: {
    status: string; method: string; amount: number; reference: string; url: string | null;
    momoNumber: string | null; momoName: string | null;
  } | null;
}

export function publicApi({ app: db, clock, money, origin, texts }: { app: pg.Pool; clock: () => Date; money: Money; origin: string; texts: boolean }) {
  const recent = new Map<string, number[]>();
  const tooFast = (shop: string, now: number) => {
    const kept = (recent.get(shop) ?? []).filter((t) => t > now - 60_000);
    // Refused requests are not counted, or a flood would keep the shop shut for as long as it lasted.
    const over = kept.length >= HOLDS_A_MINUTE;
    recent.set(shop, over ? kept : [...kept, now]);
    return over;
  };

  /** The published shop at this address, or nothing. */
  async function open(c: Context): Promise<Shop | null> {
    const slug = c.req.param('slug') ?? '';
    const businessId = /^[a-z0-9-]{2,60}$/.test(slug) ? await publishedBusiness(db, slug) : undefined;
    return businessId ? loadShop(db, businessId) : null;
  }

  async function body<T>(c: Context, schema: z.ZodType<T>): Promise<T> {
    const parsed = schema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) throw new Refuse('bad_request');
    return parsed.data;
  }

  async function find(shop: Shop, secret: string): Promise<Stored | null> {
    return asBusiness(db, shop.businessId, async (q) => {
      const { rows } = await q.query(
        `SELECT b.id, b.status, coalesce(b.hold_expires_at <= $2, false) AS "holdExpired", b.plan, b.price_pesewas AS price,
                b.cancel_notice_hours AS notice, b.client_name AS name, lower(a.during) AS start,
                b.deposit_pesewas AS asked, b.hold_expires_at AS "holdUntil",
                s.id AS "personId", s.name AS "personName",
                (SELECT max(upper(during)) FROM allocation WHERE booking_id = b.id AND subject_id = s.id) AS end
           FROM booking b JOIN allocation a ON a.booking_id = b.id JOIN subject s ON s.id = a.subject_id AND s.kind = 'staff'
          WHERE b.request_id = $1 AND b.plan IS NOT NULL ORDER BY lower(a.during) LIMIT 1`,
        [hashed(secret), clock()],
      );
      if (!rows[0]) return null;
      const items = await q.query('SELECT name, price_pesewas AS price, minutes FROM booking_item WHERE booking_id = $1 ORDER BY position', [rows[0].id]);
      const payment = await q.query(
        `SELECT p.status, p.method, p.amount_pesewas AS amount, p.reference, p.checkout_url AS url,
                a.momo_number AS "momoNumber", a.momo_name AS "momoName"
           FROM payment p LEFT JOIN payment_account a ON a.business_id = p.business_id WHERE p.booking_id = $1`, [rows[0].id]);
      return { ...rows[0], items: items.rows, payment: payment.rows[0] ?? null };
    });
  }

  /** Where Paystack sends the customer back to. The secret stays after the #. */
  const returnTo = (shop: Shop, secret: string) => `${origin}/s/${shop.slug}/booking#${secret}`;

  const view = (b: Stored) => {
    const now = clock().getTime();
    const lapsed = b.holdExpired && (b.status === 'held' || b.status === 'awaiting_deposit');
    const upcoming = (b.status === 'confirmed' || (b.status === 'awaiting_deposit' && !lapsed)) && b.start.getTime() > now;
    return {
      status: lapsed ? 'expired' : b.status,
      asked: b.asked, deposit: b.payment, holdUntil: b.status === 'awaiting_deposit' ? (b.holdUntil?.getTime() ?? null) : null,
      start: b.start.getTime(), end: b.end.getTime(), person: { id: b.personId, name: b.personName },
      items: b.items, price: b.price, name: b.name, services: b.plan.serviceIds,
      noticeHours: b.notice, canCancel: upcoming, canMove: upcoming && b.status === 'confirmed' && canMove(b.start.getTime(), now, b.notice),
    };
  };

  const window = (shop: Shop, from: string | undefined) => {
    const first = today(shop, clock());
    const fromDate = from && from > first ? from : first;
    return { fromDate, toDate: addDays(fromDate, DAYS - 1) };
  };

  const days = (shop: Shop, fromDate: string, found: Awaited<ReturnType<typeof offers>>) =>
    Array.from({ length: DAYS }, (_, i) => {
      const date = addDays(fromDate, i);
      return {
        date,
        times: found.filter((o) => o.date === date).map((o) => ({
          start: o.start, time: o.time, person: o.choices[0]!.personId,
        })),
      };
    });

  const api = new Hono();
  api.use('*', bodyLimit({ maxSize: 4096, onError: (c) => c.json({ error: 'bad_request' }, 413) }));

  api.get('/:slug', async (c) => {
    const shop = await open(c);
    if (!shop) return c.json({ error: 'not_found' }, 404);
    const queue = await queueIsOpen(shop);
    const offered = shop.services.filter((s) => whoCan(shop, [s.id]).length);
    // The shop is open when anyone is working.
    const hours = [1, 2, 3, 4, 5, 6, 7].map((weekday) => {
      const spans = shop.people.flatMap((p) => p.weekly[weekday] ?? []);
      return spans.length
        ? { weekday, from: spans.map((h) => h.from).sort()[0]!, to: spans.map((h) => h.to).sort().at(-1)! }
        : { weekday, from: null, to: null };
    });
    const takesDeposits = await money.method(shop.businessId);
    return c.json({
      queue, texts, takesDeposits, name: shop.name, slug: shop.slug, description: shop.description, sample: shop.sample, accent: shop.accent,
      cover: photoUrl(shop.cover), address: shop.branch.address, phone: shop.branch.phone, timeZone: shop.branch.timeZone,
      cancelNoticeHours: shop.branch.cancelNoticeHours, holdMinutes: shop.branch.holdMinutes,
      services: offered.map((s) => ({
        id: s.id, name: s.name, category: s.category, price: s.price, photo: photoUrl(s.photo),
        minutes: s.steps.reduce((t, x) => t + x.minutes, 0), addOns: s.addOns,
        deposit: takesDeposits ? quote(s).deposit : 0,
      })),
      people: shop.people.filter((p) => p.serviceIds.length).map((p) => ({ id: p.id, name: p.name, title: p.title, photo: photoUrl(p.photo), serviceIds: p.serviceIds })),
      hours,
    });
  });

  api.post('/:slug/times', async (c) => {
    const input = await body(c, Times);
    const shop = await open(c);
    if (!shop) return c.json({ error: 'not_found' }, 404);
    const visit = basket(shop, input.services, input.addOns);
    if (!visit) return c.json({ error: 'not_on_menu' }, 400);
    const { fromDate, toDate } = window(shop, input.from);
    const found = await offers(db, shop, { visit, serviceIds: input.services, person: input.person, fromDate, toDate, now: clock() });
    return c.json({ days: days(shop, fromDate, found) });
  });

  api.post('/:slug/hold', async (c) => {
    const input = await body(c, Hold);
    const shop = await open(c);
    if (!shop) return c.json({ error: 'not_found' }, 404);
    const visit = basket(shop, input.services, input.addOns);
    if (!visit) return c.json({ error: 'not_on_menu' }, 400);
    const now = clock();
    if (tooFast(shop.businessId, now.getTime())) return c.json({ error: 'busy' }, 429);

    // The same request again gets the same answer.
    const before = await find(shop, input.token);
    if (before) return c.json({ booking: view(before), expiresInSeconds: shop.branch.holdMinutes * 60 });

    const holds = await asBusiness(db, shop.businessId, async (q) =>
      (await q.query(`SELECT count(*)::int AS n FROM booking WHERE status IN ('held', 'awaiting_deposit') AND hold_expires_at > $1`, [now])).rows[0].n as number);
    if (holds >= MAX_HOLDS) return c.json({ error: 'busy' }, 429);

    const date = localParts(input.start, shop.branch.timeZone).date;
    // Two people can reach for the same chair at once. Look again while another may be free.
    for (let look = 0; look <= shop.chairs.length; look++) {
      const found = await offers(db, shop, { visit, serviceIds: input.services, person: input.person, fromDate: date, toDate: date, now });
      const choice = found.find((o) => o.start === input.start)?.choices[0];
      if (!choice) break;
      const result = await bookingService(db, shop.businessId, clock).hold({
        branchId: shop.branch.id, requestId: hashed(input.token), slots: choice.allocations, holdMinutes: shop.branch.holdMinutes,
        record: async (q, bookingId) => {
          await q.query('UPDATE booking SET price_pesewas = $2, cancel_notice_hours = $3, plan = $4, deposit_pesewas = $5 WHERE id = $1', [
            bookingId, visit.price, shop.branch.cancelNoticeHours,
            JSON.stringify({ serviceIds: input.services, addOnIds: input.addOns, service: visit.service }), visit.deposit,
          ]);
          for (const [position, item] of visit.items.entries()) {
            await q.query(
              `INSERT INTO booking_item (business_id, booking_id, position, name, price_pesewas, minutes)
               VALUES (current_business(), $1, $2, $3, $4, $5)`,
              [bookingId, position, item.name, whole(item.price, 'price'), item.minutes],
            );
          }
          // Counted again with everyone else waiting their turn, so a rush cannot pass the limit together.
          await q.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 2))', [shop.businessId]);
          const open = await q.query(`SELECT count(*)::int AS n FROM booking WHERE status IN ('held', 'awaiting_deposit') AND hold_expires_at > $1`, [now]);
          if (open.rows[0].n > MAX_HOLDS) throw new Refuse('busy');
        },
      });
      if (result.ok) {
        return c.json({ booking: view((await find(shop, input.token))!), expiresInSeconds: shop.branch.holdMinutes * 60 });
      }
    }
    return c.json({ error: 'taken' }, 409);
  });

  api.post('/:slug/confirm', async (c) => {
    const input = await body(c, Confirm);
    const phone = normalisePhone(input.phone);
    if (!phone) return c.json({ error: 'bad_phone' }, 400);
    const shop = await open(c);
    if (!shop) return c.json({ error: 'not_found' }, 404);
    const held = await find(shop, input.token);
    if (!held) return c.json({ error: 'not_found' }, 404);
    if (held.status === 'confirmed') return c.json({ booking: view(held) });
    if (held.status === 'awaiting_deposit') return c.json({ booking: view(held) });
    // An expired hold is retaken if its time is still free. One the customer let go of stays let go.
    if (held.status !== 'held' && held.status !== 'expired') return c.json({ error: 'gone' }, 409);
    const now = clock();
    if (held.start.getTime() <= now.getTime()) return c.json({ error: 'taken' }, 409);

    // A shop that cannot take money yet asks for none: the customer pays there.
    const how = held.asked > 0 ? await money.method(shop.businessId) : null;
    const bookings = bookingService(db, shop.businessId, clock);
    const claim = async (q: pg.PoolClient, bookingId: string) => {
      // Touching the row locks it, so two confirmations for one number take turns at the limit.
      const found = await q.query(
        `INSERT INTO client (business_id, name, phone) VALUES (current_business(), $1, $2)
         ON CONFLICT (business_id, phone) DO UPDATE SET phone = excluded.phone RETURNING id`,
        [input.name, phone],
      );
      const clientId = found.rows[0].id as string;
      const ahead = await q.query(
        `SELECT count(DISTINCT b.id)::int AS n FROM booking b JOIN allocation a ON a.booking_id = b.id
          WHERE b.client_id = $1 AND b.status IN ('confirmed', 'awaiting_deposit') AND upper(a.during) > $2`,
        [clientId, now],
      );
      if (ahead.rows[0].n >= MAX_PER_PHONE) throw new Refuse('too_many');
      // One lock per shop, so a rush is counted one at a time. This booking's own event is already written.
      await q.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 3))', [shop.businessId]);
      const taken = (await q.query(
        `SELECT count(*)::int AS day, count(*) FILTER (WHERE at > $2)::int AS hour FROM booking_event
          WHERE actor = 'customer' AND kind IN ('confirmed', 'awaiting_deposit') AND at > $1`,
        [new Date(now.getTime() - 24 * 60 * 60_000), new Date(now.getTime() - 60 * 60_000)])).rows[0];
      if (taken.hour > BOOKINGS_AN_HOUR || taken.day > BOOKINGS_A_DAY) throw new Refuse('shop_full');
      await q.query('UPDATE booking SET client_id = $2, client_name = $3 WHERE id = $1', [bookingId, clientId, input.name]);
      if (how) await money.owe(how, held.asked)(q, bookingId);
    };
    // Waiting to pay never runs past the appointment itself.
    const minutes = how ? Math.min(how === 'momo' ? 180 : 20, Math.max(1, Math.floor((held.start.getTime() - now.getTime()) / 60_000))) : 0;
    const result = how ? await bookings.awaitDeposit(held.id, minutes, claim) : await bookings.confirm(held.id, 'customer', claim);
    if (!result.ok) return c.json({ error: 'taken' }, 409);
    if (how) await money.checkout(shop.businessId, held.id, returnTo(shop, input.token));
    return c.json({ booking: view((await find(shop, input.token))!) });
  });

  /** Asks for the payment page again, if it could not be had the first time. */
  api.post('/:slug/pay', async (c) => {
    const input = await body(c, Manage);
    const shop = await open(c);
    const found = shop && (await find(shop, input.token));
    if (!shop || !found) return c.json({ error: 'not_found' }, 404);
    if (view(found).status === 'awaiting_deposit') await money.checkout(shop.businessId, found.id, returnTo(shop, input.token));
    return c.json({ booking: view((await find(shop, input.token))!) });
  });

  api.post('/:slug/booking', async (c) => {
    const input = await body(c, Manage);
    const shop = await open(c);
    let found = shop && (await find(shop, input.token));
    // Coming back from paying: ask Paystack rather than wait for its call.
    if (shop && found?.payment?.status === 'pending' && found.payment.method === 'paystack') {
      await money.check(shop.businessId, found.payment.reference).catch((error: Error) => console.error(error.message));
      found = await find(shop, input.token);
    }
    return found ? c.json({ booking: view(found) }) : c.json({ error: 'not_found' }, 404);
  });

  api.post('/:slug/cancel', async (c) => {
    const input = await body(c, Manage);
    const shop = await open(c);
    const found = shop && (await find(shop, input.token));
    if (!found) return c.json({ error: 'not_found' }, 404);
    const letGo = found.status === 'held' || found.status === 'awaiting_deposit';
    if (!letGo && !view(found).canCancel) return c.json({ error: 'not_allowed' }, 409);
    const result = await bookingService(db, shop.businessId, clock).release(found.id, 'cancelled', 'customer');
    if (!result.ok) return c.json({ error: 'not_allowed' }, 409);
    await money.cancelled(shop.businessId, found.id, 'customer');
    return c.json({ booking: view((await find(shop, input.token)) ?? found) });
  });

  /** The services as booked, against people and hours as they are now. */
  async function moveOffers(shop: Shop, found: Stored, who: string, fromDate: string, toDate: string) {
    const { rows } = await asBusiness(db, shop.businessId, (q) => q.query('SELECT plan FROM booking WHERE id = $1', [found.id]));
    const visit = { items: found.items, price: found.price, deposit: 0, service: rows[0].plan.service };
    return offers(db, shop, { visit, serviceIds: found.plan.serviceIds, person: who, fromDate, toDate, now: clock(), except: found.id });
  }

  api.post('/:slug/move-times', async (c) => {
    const input = await body(c, MoveTimes);
    const shop = await open(c);
    const found = shop && (await find(shop, input.token));
    if (!found) return c.json({ error: 'not_found' }, 404);
    if (!view(found).canMove) return c.json({ error: 'not_allowed' }, 409);
    const { fromDate, toDate } = window(shop, input.from);
    return c.json({ days: days(shop, fromDate, await moveOffers(shop, found, input.person ?? found.personId, fromDate, toDate)) });
  });

  api.post('/:slug/move', async (c) => {
    const input = await body(c, Move);
    const shop = await open(c);
    const found = shop && (await find(shop, input.token));
    if (!found) return c.json({ error: 'not_found' }, 404);
    if (!view(found).canMove) return c.json({ error: 'not_allowed' }, 409);
    const date = localParts(input.start, shop.branch.timeZone).date;
    for (let look = 0; look <= shop.chairs.length; look++) {
      const times = await moveOffers(shop, found, input.person ?? found.personId, date, date);
      const choice = times.find((o) => o.start === input.start)?.choices[0];
      if (!choice) break;
      const slots: Slot[] = choice.allocations;
      const result = await bookingService(db, shop.businessId, clock).move({ bookingId: found.id, slots, actor: 'customer', from: ['confirmed'] });
      if (result.ok) return c.json({ booking: view((await find(shop, input.token))!) });
    }
    return c.json({ error: 'taken' }, 409);
  });

  /* ---------- the walk-in queue ---------- */

  const queueIsOpen = async (shop: Shop) => asBusiness(db, shop.businessId, async (q) =>
    (await q.query('SELECT queue_open AS open FROM branch WHERE id = $1', [shop.branch.id])).rows[0].open as boolean);

  api.get('/:slug/queue', async (c) => {
    const shop = await open(c);
    if (!shop) return c.json({ error: 'not_found' }, 404);
    const line = await theLine(db, shop, clock());
    return c.json({
      texts, name: shop.name, slug: shop.slug, accent: shop.accent, sample: shop.sample, open: await queueIsOpen(shop), waiting: line.length,
      services: shop.services.filter((s) => whoCan(shop, [s.id]).length)
        .map((s) => ({ id: s.id, name: s.name, price: s.price, minutes: s.steps.reduce((t, x) => t + x.minutes, 0) })),
      people: shop.people.filter((p) => p.serviceIds.length).map((p) => ({ id: p.id, name: p.name, serviceIds: p.serviceIds })),
    });
  });

  /** A visitor's own place, found by the secret in their link. Nothing about anyone else. */
  async function place(shop: Shop, secret: string) {
    const [row] = await asBusiness(db, shop.businessId, async (q) =>
      (await q.query('SELECT id, name, status FROM queue_entry WHERE token_hash = $1', [hashed(secret)])).rows);
    if (!row) return null;
    const now = clock();
    const line = await theLine(db, shop, now);
    const at = line.findIndex((e) => e.id === row.id);
    const entry = line[at];
    return {
      name: row.name as string,
      // Yesterday's place is gone.
      status: (row.status === 'waiting' || row.status === 'called') && !entry ? 'left' : (row.status as string),
      ahead: entry ? at : null,
      wait: entry ? waitMinutes(entry.turn, now) : null,
      person: shop.people.find((p) => p.id === entry?.turn.personId)?.name ?? null,
    };
  }

  const joins = new Map<string, number[]>();

  api.post('/:slug/queue/join', async (c) => {
    const input = await body(c, Join);
    const phone = normalisePhone(input.phone);
    if (!phone) return c.json({ error: 'bad_phone' }, 400);
    const shop = await open(c);
    if (!shop) return c.json({ error: 'not_found' }, 404);
    const before = await place(shop, input.token);
    if (before) return c.json({ place: before });
    if (!(await queueIsOpen(shop))) return c.json({ error: 'closed' }, 409);
    const can = whoCan(shop, [input.serviceId]);
    if (!can.length || (input.personId && !can.some((p) => p.id === input.personId))) return c.json({ error: 'not_on_menu' }, 400);

    const now = clock();
    const recentJoins = (joins.get(shop.businessId) ?? []).filter((t) => t > now.getTime() - 60_000);
    if (recentJoins.length >= JOINS_A_MINUTE) return c.json({ error: 'busy' }, 429);
    joins.set(shop.businessId, [...recentJoins, now.getTime()]);

    // Joining needs a time left today for this service, so nobody queues at a closed door.
    const visit = basket(shop, [input.serviceId], [])!;
    const date = today(shop, now);
    const left = await offers(db, { ...shop, branch: { ...shop.branch, leadMinutes: 0, horizonDays: 0, slotStepMinutes: 5 } },
      { visit, serviceIds: [input.serviceId], person: input.personId ?? 'any', fromDate: date, toDate: date, now });
    if (!left.length) return c.json({ error: 'full' }, 409);

    const from = new Date(now.getTime() - 24 * 60 * 60_000);
    const added = await asBusiness(db, shop.businessId, async (q) => {
      // One lock per shop, so the limits hold when many join at once.
      await q.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 1))', [shop.businessId]);
      const counted = (await q.query(
        `SELECT count(*)::int AS all, count(*) FILTER (WHERE phone = $2)::int AS theirs FROM queue_entry
          WHERE status IN ('waiting', 'called') AND joined_at >= $1`, [from, phone])).rows[0];
      if (counted.all >= MAX_WAITING) return 'full';
      if (counted.theirs) return 'already';
      await q.query(
        `INSERT INTO queue_entry (business_id, branch_id, name, phone, service_id, preferred_id, token_hash, joined_at)
         VALUES (current_business(), $1, $2, $3, $4, $5, $6, $7)`,
        [shop.branch.id, input.name, phone, input.serviceId, input.personId, hashed(input.token), now]);
      return 'ok';
    });
    if (added !== 'ok') return c.json({ error: added }, 409);
    return c.json({ place: await place(shop, input.token) });
  });

  api.post('/:slug/queue/status', async (c) => {
    const input = await body(c, Manage);
    const shop = await open(c);
    const found = shop && (await place(shop, input.token));
    return found ? c.json({ place: found }) : c.json({ error: 'not_found' }, 404);
  });

  api.post('/:slug/queue/leave', async (c) => {
    const input = await body(c, Manage);
    const shop = await open(c);
    if (!shop) return c.json({ error: 'not_found' }, 404);
    await asBusiness(db, shop.businessId, (q) =>
      q.query(`UPDATE queue_entry SET status = 'left' WHERE token_hash = $1 AND status IN ('waiting', 'called')`, [hashed(input.token)]));
    const found = await place(shop, input.token);
    return found ? c.json({ place: found }) : c.json({ error: 'not_found' }, 404);
  });

  api.onError((error, c) => {
    if (error instanceof Refuse) return c.json({ error: error.reason }, error.reason === 'bad_request' ? 400 : error.reason === 'busy' || error.reason === 'shop_full' ? 429 : 409);
    console.error(error);
    return c.json({ error: 'server_error' }, 500);
  });

  return api;
}
