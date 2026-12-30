/**
 * What anyone may do without an account: look at a published shop, book, and change that booking
 * through its private link. The link's secret is made in the customer's browser and only its hash is
 * stored; it is sent in request bodies, never in an address.
 */
import { asBusiness, bookingService, publishedBusiness, type Slot } from '@slate/db';
import { addDays, canMove, localParts, normalisePhone, whole } from '@slate/domain';
import { createHash } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type pg from 'pg';
import { z } from 'zod';
import { basket, loadShop, offers, photoUrl, today, whoCan, type Shop } from './shop.ts';

/** How far ahead one request looks. The customer page asks for two weeks at a time. */
const DAYS = 14;
/** Open holds a shop can have at once, so a script cannot sit on the whole diary. */
const MAX_HOLDS = 30;
/** Bookings one phone number can have ahead of it at one shop. */
const MAX_PER_PHONE = 3;
/** New holds per shop per minute. */
const HOLDS_A_MINUTE = 60;

const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const ids = z.array(z.uuid()).max(10);
const person = z.union([z.literal('any'), z.uuid()]);
const hashed = (secret: string) => createHash('sha256').update(secret).digest('hex');

const Times = z.object({ services: ids.min(1), addOns: ids.default([]), person: person.default('any'), from: z.iso.date().optional() });
const Hold = z.object({ token, services: ids.min(1), addOns: ids.default([]), person, start: z.number().int() });
const Confirm = z.object({ token, name: z.string().trim().min(1).max(80), phone: z.string().max(40), website: z.string().max(0).optional() });
const Manage = z.object({ token });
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
}

export function publicApi({ app: db, clock }: { app: pg.Pool; clock: () => Date }) {
  const recent = new Map<string, number[]>();
  const tooFast = (shop: string, now: number) => {
    const kept = (recent.get(shop) ?? []).filter((t) => t > now - 60_000);
    recent.set(shop, [...kept, now]);
    return kept.length >= HOLDS_A_MINUTE;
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
                s.id AS "personId", s.name AS "personName",
                (SELECT max(upper(during)) FROM allocation WHERE booking_id = b.id AND subject_id = s.id) AS end
           FROM booking b JOIN allocation a ON a.booking_id = b.id JOIN subject s ON s.id = a.subject_id AND s.kind = 'staff'
          WHERE b.request_id = $1 AND b.plan IS NOT NULL ORDER BY lower(a.during) LIMIT 1`,
        [hashed(secret), clock()],
      );
      if (!rows[0]) return null;
      const items = await q.query('SELECT name, price_pesewas AS price, minutes FROM booking_item WHERE booking_id = $1 ORDER BY position', [rows[0].id]);
      return { ...rows[0], items: items.rows };
    });
  }

  const view = (b: Stored) => {
    const now = clock().getTime();
    const upcoming = b.status === 'confirmed' && b.start.getTime() > now;
    return {
      status: b.holdExpired && b.status === 'held' ? 'expired' : b.status,
      start: b.start.getTime(), end: b.end.getTime(), person: { id: b.personId, name: b.personName },
      items: b.items, price: b.price, name: b.name, services: b.plan.serviceIds,
      noticeHours: b.notice, canCancel: upcoming, canMove: upcoming && canMove(b.start.getTime(), now, b.notice),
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
    const offered = shop.services.filter((s) => whoCan(shop, [s.id]).length);
    // The shop is open when anyone is working.
    const hours = [1, 2, 3, 4, 5, 6, 7].map((weekday) => {
      const spans = shop.people.flatMap((p) => p.weekly[weekday] ?? []);
      return spans.length
        ? { weekday, from: spans.map((h) => h.from).sort()[0]!, to: spans.map((h) => h.to).sort().at(-1)! }
        : { weekday, from: null, to: null };
    });
    return c.json({
      name: shop.name, slug: shop.slug, description: shop.description, sample: shop.sample, accent: shop.accent,
      cover: photoUrl(shop.cover), address: shop.branch.address, phone: shop.branch.phone, timeZone: shop.branch.timeZone,
      cancelNoticeHours: shop.branch.cancelNoticeHours, holdMinutes: shop.branch.holdMinutes,
      services: offered.map((s) => ({
        id: s.id, name: s.name, category: s.category, price: s.price, photo: photoUrl(s.photo),
        minutes: s.steps.reduce((t, x) => t + x.minutes, 0), addOns: s.addOns,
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
      (await q.query(`SELECT count(*)::int AS n FROM booking WHERE status = 'held' AND hold_expires_at > $1`, [now])).rows[0].n as number);
    if (holds >= MAX_HOLDS) return c.json({ error: 'busy' }, 429);

    const date = localParts(input.start, shop.branch.timeZone).date;
    const found = await offers(db, shop, { visit, serviceIds: input.services, person: input.person, fromDate: date, toDate: date, now });
    const offer = found.find((o) => o.start === input.start);

    for (const choice of offer?.choices ?? []) {
      const result = await bookingService(db, shop.businessId, clock).hold({
        branchId: shop.branch.id, requestId: hashed(input.token), slots: choice.allocations, holdMinutes: shop.branch.holdMinutes,
        record: async (q, bookingId) => {
          await q.query('UPDATE booking SET price_pesewas = $2, cancel_notice_hours = $3, plan = $4 WHERE id = $1', [
            bookingId, visit.price, shop.branch.cancelNoticeHours,
            JSON.stringify({ serviceIds: input.services, addOnIds: input.addOns, service: visit.service }),
          ]);
          for (const [position, item] of visit.items.entries()) {
            await q.query(
              `INSERT INTO booking_item (business_id, booking_id, position, name, price_pesewas, minutes)
               VALUES (current_business(), $1, $2, $3, $4, $5)`,
              [bookingId, position, item.name, whole(item.price, 'price'), item.minutes],
            );
          }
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
    // An expired hold is retaken if its time is still free. One the customer let go of stays let go.
    if (held.status !== 'held' && held.status !== 'expired') return c.json({ error: 'gone' }, 409);
    const now = clock();
    if (held.start.getTime() <= now.getTime()) return c.json({ error: 'taken' }, 409);

    const result = await bookingService(db, shop.businessId, clock).confirm(held.id, 'customer', async (q, bookingId) => {
      // Touching the row locks it, so two confirmations for one number take turns at the limit.
      const found = await q.query(
        `INSERT INTO client (business_id, name, phone) VALUES (current_business(), $1, $2)
         ON CONFLICT (business_id, phone) DO UPDATE SET phone = excluded.phone RETURNING id`,
        [input.name, phone],
      );
      const clientId = found.rows[0].id as string;
      const ahead = await q.query(
        `SELECT count(DISTINCT b.id)::int AS n FROM booking b JOIN allocation a ON a.booking_id = b.id
          WHERE b.client_id = $1 AND b.status = 'confirmed' AND upper(a.during) > $2`,
        [clientId, now],
      );
      if (ahead.rows[0].n >= MAX_PER_PHONE) throw new Refuse('too_many');
      await q.query('UPDATE booking SET client_id = $2, client_name = $3 WHERE id = $1', [bookingId, clientId, input.name]);
    });
    if (!result.ok) return c.json({ error: 'taken' }, 409);
    return c.json({ booking: view((await find(shop, input.token))!) });
  });

  api.post('/:slug/booking', async (c) => {
    const input = await body(c, Manage);
    const shop = await open(c);
    const found = shop && (await find(shop, input.token));
    return found ? c.json({ booking: view(found) }) : c.json({ error: 'not_found' }, 404);
  });

  api.post('/:slug/cancel', async (c) => {
    const input = await body(c, Manage);
    const shop = await open(c);
    const found = shop && (await find(shop, input.token));
    if (!found) return c.json({ error: 'not_found' }, 404);
    const letGo = found.status === 'held';
    if (!letGo && !view(found).canCancel) return c.json({ error: 'not_allowed' }, 409);
    const result = await bookingService(db, shop.businessId, clock).release(found.id, 'cancelled', 'customer');
    return result.ok ? c.json({ booking: view((await find(shop, input.token)) ?? found) }) : c.json({ error: 'not_allowed' }, 409);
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
    const times = await moveOffers(shop, found, input.person ?? found.personId, date, date);
    for (const choice of times.find((o) => o.start === input.start)?.choices ?? []) {
      const slots: Slot[] = choice.allocations;
      const result = await bookingService(db, shop.businessId, clock).move({ bookingId: found.id, slots, actor: 'customer', from: ['confirmed'] });
      if (result.ok) return c.json({ booking: view((await find(shop, input.token))!) });
    }
    return c.json({ error: 'taken' }, 409);
  });

  api.onError((error, c) => {
    if (error instanceof Refuse) return c.json({ error: error.reason }, error.reason === 'bad_request' ? 400 : 409);
    console.error(error);
    return c.json({ error: 'server_error' }, 500);
  });

  return api;
}
