/** The shop day, for signed-in staff: the diary, walk-ins and the queue. */
import { asBusiness, bookingService, type AlsoWrite, type Slot } from '@slate/db';
import {
  addDays, allocationsFor, can, dayRange, hoursToRange, localParts, moveSlots, normalisePhone, planService, resizeSlots, weekdayOf, whole,
  workingRanges, type Quote,
} from '@slate/domain';
import { Hono } from 'hono';
import type pg from 'pg';
import { z } from 'zod';
import type { Env, Guard } from './guard.ts';
import type { Money } from './money.ts';
import { chairsAndPeople, theLine, waitMinutes } from './line.ts';
import { basket, loadShop, offers, photoUrl, today, type Shop } from './shop.ts';

const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const name = z.string().trim().min(1).max(80);
const Book = z.object({
  requestId: z.uuid(), services: z.array(z.uuid()).min(1).max(10), addOns: z.array(z.uuid()).max(10).default([]),
  personId: z.uuid(), date: z.iso.date(), time: clockTime, name: name.optional(), phone: z.string().max(40).optional(),
  walkIn: z.boolean().default(false), squeeze: z.boolean().default(false),
});
const Move = z.object({ personId: z.uuid(), date: z.iso.date(), time: clockTime, end: clockTime.optional(), squeeze: z.boolean().default(false) });
const Status = z.object({ to: z.enum(['arrived', 'in_service', 'completed', 'cancelled', 'no_show']) });
const Undo = z.object({ from: z.enum(['arrived', 'in_service']) });
const Join = z.object({ name, serviceId: z.uuid(), personId: z.uuid().nullable().default(null) });
const Seat = z.object({ personId: z.uuid().optional(), squeeze: z.boolean().default(false) });
const Mark = z.object({ to: z.enum(['waiting', 'called', 'left']) });

const NOBODY = '00000000-0000-0000-0000-000000000000';
/** The instant a clock in the branch reads this time on this date. */
const instant = (shop: Shop, date: string, time: string) =>
  time === '00:00' ? dayRange(date, shop.branch.timeZone).start : hoursToRange(date, { from: '00:00', to: time }, shop.branch.timeZone)!.end;

export function dayApi({ app: db, guard, clock, money }: { app: pg.Pool; guard: Guard; clock: () => Date; money: Money }) {
  const { needs } = guard;
  const api = new Hono<Env>();
  const shopOf = (businessId: string) => loadShop(db, businessId);
  const query = <T>(businessId: string, sql: string, values: unknown[] = []) =>
    asBusiness(db, businessId, async (q) => (await q.query(sql, values)).rows as T[]);

  async function body<T>(request: { json(): Promise<unknown> }, schema: z.ZodType<T>) {
    return schema.safeParse(await request.json().catch(() => null));
  }

  /** Writes the price, items and steps a staff booking was made with. */
  const details = (shop: Shop, visit: Quote, serviceIds: string[], addOnIds: string[], clientName: string | null, phone: string | null): AlsoWrite =>
    async (q, bookingId) => {
      let clientId: string | null = null;
      if (phone) {
        const found = await q.query(
          `INSERT INTO client (business_id, name, phone) VALUES (current_business(), $1, $2)
           ON CONFLICT (business_id, phone) DO UPDATE SET phone = excluded.phone RETURNING id`,
          [clientName ?? 'Client', phone],
        );
        clientId = found.rows[0].id;
      }
      await q.query(
        'UPDATE booking SET price_pesewas = $2, cancel_notice_hours = $3, plan = $4, client_id = $5, client_name = $6 WHERE id = $1',
        [bookingId, visit.price, shop.branch.cancelNoticeHours, JSON.stringify({ serviceIds, addOnIds, service: visit.service }), clientId, clientName],
      );
      for (const [position, item] of visit.items.entries()) {
        await q.query(
          `INSERT INTO booking_item (business_id, booking_id, position, name, price_pesewas, minutes)
           VALUES (current_business(), $1, $2, $3, $4, $5)`,
          [bookingId, position, item.name, whole(item.price, 'price'), item.minutes],
        );
      }
    };

  /** The parts of a visit at any time, clash or not, in whichever chair is least in the way. */
  async function anyway(shop: Shop, visit: Quote, personId: string, start: number) {
    const plan = planService(visit.service, start);
    const { chairs } = await chairsAndPeople(db, shop, new Date(start));
    const chosen = new Map<string, string>();
    for (const [type, needs_] of plan.resources) {
      const free = chairs.find((r) => r.type === type && needs_.every((n) => !(r.busy ?? []).some((b) => n.start < b.end && b.start < n.end)));
      const any = free ?? chairs.find((r) => r.type === type);
      if (!any) return null;
      chosen.set(type, any.id);
    }
    return allocationsFor(plan, personId, chosen);
  }

  api.get('/', needs('diary.own'), async (c) => {
    const { businessId, role, subjectId, userId } = c.var.member;
    const shop = await shopOf(businessId);
    const now = clock();
    const asked = z.iso.date().safeParse(c.req.query('from'));
    const from = asked.success ? asked.data : today(shop, now);
    const count = Math.min(7, Math.max(1, Number(c.req.query('days')) || 1));
    const own = can(role, 'diary.all') ? null : (subjectId ?? NOBODY);
    const { timeZone } = shop.branch;

    const rows = await query<{
      id: string; status: string; override: boolean; online: boolean; personId: string; client: string | null; clientId: string | null;
      phone: string | null; price: number; services: string[] | null; parts: { start: number; end: number }[];
      deposit: { amount: number; status: string; method: string; reference: string } | null;
    }>(businessId,
      `SELECT b.id, b.status, b.override, a.subject_id AS "personId", coalesce(b.client_name, c.name) AS client, b.client_id AS "clientId",
              CASE WHEN $4 THEN c.phone END AS phone, b.price_pesewas AS price,
              (SELECT json_build_object('amount', p.amount_pesewas, 'status', p.status, 'method', p.method, 'reference', p.reference)
                 FROM payment p WHERE p.booking_id = b.id) AS deposit,
              EXISTS (SELECT 1 FROM booking_event e WHERE e.booking_id = b.id AND e.actor = 'online') AS online,
              (SELECT array_agg(name ORDER BY position) FROM booking_item i WHERE i.booking_id = b.id) AS services,
              json_agg(json_build_object('start', extract(epoch FROM lower(a.during)) * 1000, 'end', extract(epoch FROM upper(a.during)) * 1000)
                       ORDER BY lower(a.during)) AS parts
         FROM booking b
         JOIN allocation a ON a.booking_id = b.id
         JOIN subject s ON s.id = a.subject_id AND s.kind = 'staff'
         LEFT JOIN client c ON c.id = b.client_id
        WHERE (a.active OR b.status = 'completed') AND b.status NOT IN ('held', 'expired', 'cancelled')
          AND NOT (b.status = 'awaiting_deposit' AND coalesce(b.hold_expires_at <= $5, false))
          AND a.during && tstzrange($1, $2) AND ($3::uuid IS NULL OR a.subject_id = $3)
        GROUP BY b.id, a.subject_id, c.id
        ORDER BY min(lower(a.during)), b.id`,
      [new Date(instant(shop, from, '00:00')), new Date(instant(shop, addDays(from, count), '00:00')), own, can(role, 'client.contact'), now],
    );

    const local = (at: number) => localParts(at, timeZone);
    const bookings = rows.map((r) => {
      const start = Number(r.parts[0]!.start), end = Math.max(...r.parts.map((p) => Number(p.end)));
      const gaps: { from: number; to: number }[] = [];
      for (let i = 1; i < r.parts.length; i++) {
        const [a, z_] = [Number(r.parts[i - 1]!.end), Number(r.parts[i]!.start)];
        if (z_ > a) gaps.push({ from: (a - start) / 60_000, to: (z_ - start) / 60_000 });
      }
      return {
        id: r.id, status: r.status, override: r.override, online: r.online, personId: r.personId, client: r.client, clientId: r.clientId,
        phone: r.phone, price: r.price, deposit: r.deposit, services: r.services ?? [], date: local(start).date, time: local(start).time,
        endTime: local(end).time, minutes: (end - start) / 60_000, gaps,
      };
    });

    const people = shop.people.filter((p) => !own || p.id === own);
    const spans = people.flatMap((p) => Object.values(p.weekly).flatMap((h) => h ?? []));
    const hours = [...spans.map((h) => h.from), ...bookings.map((b) => b.time)].sort();
    const ends = [...spans.map((h) => h.to), ...bookings.map((b) => b.endTime)].sort();
    return c.json({
      userId, shop: shop.name, slug: shop.slug, timeZone, today: today(shop, now), now: local(now.getTime()).time, from, days: count,
      opens: hours[0] ?? '08:00', closes: ends.at(-1) ?? '18:00',
      may: {
        manage: can(role, 'booking.manage'), override: can(role, 'booking.override'),
        notes: can(role, 'client.notes'), everyone: !own,
      },
      people: people.map((p) => ({
        id: p.id, name: p.name, title: p.title, photo: photoUrl(p.photo), serviceIds: p.serviceIds,
        worksOn: Array.from({ length: count }, (_, i) => addDays(from, i)).filter((d) => workingRanges(p, d, timeZone).length),
        weekdays: [1, 2, 3, 4, 5, 6, 7].filter((d) => p.weekly[d]?.length),
      })),
      services: shop.services.map((s) => ({
        id: s.id, name: s.name, category: s.category, price: s.price, minutes: s.steps.reduce((t, x) => t + x.minutes, 0), addOns: s.addOns,
      })),
      weekday: weekdayOf(from),
      bookings,
    });
  });

  /** Times staff can offer: no notice period, every five minutes. */
  api.get('/times', needs('booking.manage'), async (c) => {
    const input = z.object({ date: z.iso.date(), services: z.string(), person: z.uuid().optional(), walkIn: z.string().optional() })
      .safeParse(c.req.query());
    if (!input.success) return c.json({ error: 'bad_request' }, 400);
    const shop = await shopOf(c.var.member.businessId);
    const serviceIds = input.data.services.split(',');
    const visit = basket(shop, serviceIds, []);
    if (!visit) return c.json({ error: 'not_on_menu' }, 400);
    const found = await offers(db, { ...shop, branch: { ...shop.branch, leadMinutes: 0, horizonDays: 365, slotStepMinutes: input.data.walkIn ? 5 : shop.branch.slotStepMinutes } },
      { visit, serviceIds, person: input.data.person ?? 'any', fromDate: input.data.date, toDate: input.data.date, now: clock() });
    return c.json({ times: found.map((o) => ({ time: o.time, people: o.choices.map((x) => x.personId) })) });
  });

  api.post('/book', needs('booking.manage'), async (c) => {
    const input = await body(c.req, Book);
    if (!input.success) return c.json({ error: 'bad_request' }, 400);
    const data = input.data;
    const { businessId, userId } = c.var.member;
    const phone = data.phone?.trim() ? normalisePhone(data.phone) : null;
    if (data.phone?.trim() && !phone) return c.json({ error: 'bad_phone' }, 400);
    const shop = await shopOf(businessId);
    const visit = basket(shop, data.services, data.addOns);
    const person = shop.people.find((p) => p.id === data.personId);
    if (!visit || !person) return c.json({ error: 'not_on_menu' }, 400);
    if (!data.services.every((s) => person.serviceIds.includes(s))) return c.json({ error: 'cannot_do' }, 409);

    const start = instant(shop, data.date, data.time);
    const free = (await offers(db, { ...shop, branch: { ...shop.branch, leadMinutes: -24 * 60, horizonDays: 365, slotStepMinutes: 5 } },
      { visit, serviceIds: data.services, person: data.personId, fromDate: data.date, toDate: data.date, now: clock() }))
      .find((o) => o.start === start)?.choices[0];
    // A clash, or outside working hours. Staff who may override can put it in anyway.
    if (!free && !data.squeeze) return c.json({ error: 'busy', canSqueeze: can(c.var.member.role, 'booking.override') }, 409);
    if (!free && !can(c.var.member.role, 'booking.override')) return c.json({ error: 'not_allowed' }, 403);
    const slots: Slot[] | null = free?.allocations ?? (await anyway(shop, visit, data.personId, start));
    if (!slots) return c.json({ error: 'no_chair' }, 409);

    const result = await bookingService(db, businessId, clock).staffBook({
      branchId: shop.branch.id, requestId: `staff:${data.requestId}`, slots, actor: userId, override: !free,
      status: data.walkIn ? 'arrived' : 'confirmed',
      record: details(shop, visit, data.services, data.addOns, data.name ?? null, phone),
    });
    return result.ok ? c.json({ id: result.bookingId }) : c.json({ error: 'busy', canSqueeze: false }, 409);
  });

  /** Staff without the whole diary may only touch their own column. */
  async function mine(c: { var: Env['Variables'] }, bookingId: string) {
    const { businessId, role, subjectId } = c.var.member;
    if (!z.uuid().safeParse(bookingId).success) return false;
    const rows = await query(businessId,
      'SELECT 1 FROM allocation WHERE booking_id = $1 AND ($2::uuid IS NULL OR subject_id = $2) LIMIT 1',
      [bookingId, can(role, 'diary.all') ? null : (subjectId ?? NOBODY)]);
    return rows.length > 0;
  }

  api.post('/bookings/:id/status', needs('booking.progress'), async (c) => {
    const input = await body(c.req, Status);
    if (!input.success) return c.json({ error: 'bad_request' }, 400);
    const id = c.req.param('id');
    const { businessId, userId, role } = c.var.member;
    const { to } = input.data;
    if ((to === 'cancelled' || to === 'no_show') && !can(role, 'booking.manage')) return c.json({ error: 'not_allowed' }, 403);
    if (!(await mine(c, id))) return c.json({ error: 'not_found' }, 404);
    const service = bookingService(db, businessId, clock);
    const result = to === 'cancelled' || to === 'no_show' ? await service.release(id, to, userId) : await service.progress(id, to, userId);
    // The shop cancelling always gives the deposit back. A no-show loses it.
    if (result.ok && to === 'cancelled') await money.cancelled(businessId, id, 'shop');
    return result.ok ? c.json({}) : c.json({ error: 'not_allowed' }, 409);
  });

  api.post('/bookings/:id/undo', needs('booking.progress'), async (c) => {
    const input = await body(c.req, Undo);
    if (!input.success) return c.json({ error: 'bad_request' }, 400);
    const id = c.req.param('id');
    if (!(await mine(c, id))) return c.json({ error: 'not_found' }, 404);
    const result = await bookingService(db, c.var.member.businessId, clock).undo(id, input.data.from, c.var.member.userId);
    return result.ok ? c.json({}) : c.json({ error: 'not_allowed' }, 409);
  });

  /** Staff saw the MoMo transfer arrive. */
  api.post('/bookings/:id/deposit', needs('booking.manage'), async (c) => {
    const id = z.uuid().safeParse(c.req.param('id'));
    if (!id.success) return c.json({ error: 'not_found' }, 404);
    const { businessId, userId } = c.var.member;
    const payment = await money.byBooking(businessId, id.data);
    if (!payment || payment.method !== 'momo' || payment.status !== 'pending') return c.json({ error: 'not_allowed' }, 409);
    return c.json({ outcome: await money.received(businessId, payment, userId) });
  });

  api.post('/bookings/:id/move', needs('booking.manage'), async (c) => {
    const input = await body(c.req, Move);
    if (!input.success) return c.json({ error: 'bad_request' }, 400);
    const data = input.data;
    const id = c.req.param('id');
    const { businessId, userId, role } = c.var.member;
    if (!(await mine(c, id))) return c.json({ error: 'not_found' }, 404);
    const shop = await shopOf(businessId);
    const [booking] = await query<{ plan: { serviceIds: string[]; service: { steps: { minutes: number }[] } } | null }>(businessId, 'SELECT plan FROM booking WHERE id = $1', [id]);
    const rows = await query<{ subjectId: string; start: Date; end: Date }>(businessId,
      `SELECT subject_id AS "subjectId", lower(during) AS start, upper(during) AS end FROM allocation WHERE booking_id = $1 AND active ORDER BY lower(during)`, [id]);
    const old: Slot[] = rows.map((r) => ({ subjectId: r.subjectId, start: r.start.getTime(), end: r.end.getTime() }));
    const held = old.find((s) => shop.people.some((p) => p.id === s.subjectId));
    const person = shop.people.find((p) => p.id === data.personId);
    if (!held || !person) return c.json({ error: 'not_allowed' }, 409);
    if (person.id !== held.subjectId && booking!.plan && !booking!.plan.serviceIds.every((s) => person.serviceIds.includes(s))) {
      return c.json({ error: 'cannot_do' }, 409);
    }

    const first = Math.min(...old.map((s) => s.start));
    const start = instant(shop, data.date, data.time);
    let slots = moveSlots(old, { by: start - first, from: held.subjectId, to: person.id });
    let longer = 0;
    if (data.end) {
      const end = instant(shop, data.date, data.end);
      longer = (end - Math.max(...slots.map((s) => s.end))) / 60_000;
      const resized = resizeSlots(slots, end);
      if (!resized) return c.json({ error: 'too_short' }, 409);
      slots = resized;
    }

    const service = bookingService(db, businessId, clock);
    const busy = await service.busy([...shop.people.map((p) => p.id), ...shop.chairs], instant(shop, data.date, '00:00'), instant(shop, addDays(data.date, 1), '00:00'), id);
    const clashes = (s: Slot, subjectId = s.subjectId) => busy.some((b) => b.subjectId === subjectId && s.start < b.end && b.start < s.end);
    // Keep the chair if it is free, else take another.
    slots = slots.map((s) => {
      if (!shop.chairs.includes(s.subjectId) || !clashes(s)) return s;
      const other = shop.chairs.find((chair) => slots.filter((x) => x.subjectId === s.subjectId).every((x) => !clashes(x, chair)));
      return other ? { ...s, subjectId: other } : s;
    });
    const clash = slots.some((s) => clashes(s));
    if (clash && !data.squeeze) return c.json({ error: 'busy', canSqueeze: can(role, 'booking.override') }, 409);
    if (clash && !can(role, 'booking.override')) return c.json({ error: 'not_allowed' }, 403);

    const result = await service.move({ bookingId: id, slots, actor: userId, override: clash, from: ['confirmed', 'arrived', 'in_service'] });
    if (!result.ok) return c.json({ error: result.reason === 'taken' ? 'busy' : 'not_allowed', canSqueeze: false }, 409);
    // A customer moving it later keeps the new length.
    const last = booking!.plan?.service.steps.at(-1);
    if (longer && last && last.minutes + longer > 0) {
      last.minutes += longer;
      await query(businessId, 'UPDATE booking SET plan = $2 WHERE id = $1', [id, JSON.stringify(booking!.plan)]);
    }
    return c.json({});
  });

  /* ---------- the queue ---------- */

  api.get('/queue', needs('diary.all'), async (c) => {
    const shop = await shopOf(c.var.member.businessId);
    const now = clock();
    const [branch] = await query<{ open: boolean }>(shop.businessId, 'SELECT queue_open AS open FROM branch WHERE id = $1', [shop.branch.id]);
    const sitting = await query<{ personId: string; client: string | null; end: Date }>(shop.businessId,
      `SELECT a.subject_id AS "personId", coalesce(b.client_name, c.name) AS client, max(upper(a.during)) AS end
         FROM booking b JOIN allocation a ON a.booking_id = b.id LEFT JOIN client c ON c.id = b.client_id
        WHERE a.active AND b.status = 'in_service' AND lower(a.during) <= $1 AND lower(a.during) >= $2
        GROUP BY b.id, a.subject_id, c.name`,
      [now, new Date(instant(shop, today(shop, now), '00:00'))]);
    const line = await theLine(db, shop, now);
    const person = (id: string | null) => shop.people.find((p) => p.id === id);
    return c.json({
      shop: shop.name, slug: shop.slug, open: branch!.open, may: { manage: can(c.var.member.role, 'booking.manage') },
      now: localParts(now.getTime(), shop.branch.timeZone).time,
      chairs: shop.people.map((p) => {
        const seat = sitting.find((s) => s.personId === p.id);
        return {
          id: p.id, name: p.name, photo: photoUrl(p.photo), serviceIds: p.serviceIds,
          client: seat ? (seat.client ?? 'Walk-in') : null,
          until: seat ? localParts(Math.max(now.getTime() + 5 * 60_000, seat.end.getTime()), shop.branch.timeZone).time : null,
        };
      }),
      services: shop.services.map((s) => ({ id: s.id, name: s.name })),
      line: line.map((e) => ({
        id: e.id, name: e.name, status: e.status, serviceId: e.serviceId,
        service: shop.services.find((s) => s.id === e.serviceId)?.name ?? '',
        personId: e.turn.personId, person: person(e.turn.personId)?.name ?? null, wait: waitMinutes(e.turn, now),
      })),
    });
  });

  api.post('/queue', needs('booking.manage'), async (c) => {
    const input = await body(c.req, Join);
    if (!input.success) return c.json({ error: 'bad_request' }, 400);
    const shop = await shopOf(c.var.member.businessId);
    if (!shop.services.some((s) => s.id === input.data.serviceId)) return c.json({ error: 'not_on_menu' }, 400);
    if (input.data.personId && !shop.people.some((p) => p.id === input.data.personId)) return c.json({ error: 'bad_request' }, 400);
    await query(shop.businessId,
      'INSERT INTO queue_entry (business_id, branch_id, name, service_id, preferred_id, joined_at) VALUES (current_business(), $1, $2, $3, $4, $5)',
      [shop.branch.id, input.data.name, input.data.serviceId, input.data.personId, clock()]);
    return c.json({});
  });

  api.post('/queue/open', needs('booking.manage'), async (c) => {
    const input = await body(c.req, z.object({ open: z.boolean() }));
    if (!input.success) return c.json({ error: 'bad_request' }, 400);
    await query(c.var.member.businessId, 'UPDATE branch SET queue_open = $1', [input.data.open]);
    return c.json({});
  });

  api.post('/queue/:id', needs('booking.manage'), async (c) => {
    const input = await body(c.req, Mark);
    const id = z.uuid().safeParse(c.req.param('id'));
    if (!input.success || !id.success) return c.json({ error: 'bad_request' }, 400);
    const changed = await query(c.var.member.businessId,
      `UPDATE queue_entry SET status = $2 WHERE id = $1 AND status <> 'seated' RETURNING id`, [id.data, input.data.to]);
    return changed.length ? c.json({}) : c.json({ error: 'not_found' }, 404);
  });

  api.post('/queue/:id/seat', needs('booking.manage'), async (c) => {
    const input = await body(c.req, Seat);
    const id = z.uuid().safeParse(c.req.param('id'));
    if (!input.success || !id.success) return c.json({ error: 'bad_request' }, 400);
    const { businessId, userId, role } = c.var.member;
    const shop = await shopOf(businessId);
    const now = clock();
    const entry = (await theLine(db, shop, now)).find((e) => e.id === id.data);
    if (!entry) return c.json({ error: 'not_found' }, 404);
    const personId = input.data.personId ?? entry.turn.personId;
    const person = shop.people.find((p) => p.id === personId);
    const visit = basket(shop, [entry.serviceId], []);
    if (!person || !visit) return c.json({ error: 'busy', canSqueeze: false }, 409);
    if (!person.serviceIds.includes(entry.serviceId)) return c.json({ error: 'cannot_do' }, 409);

    const start = Math.floor(now.getTime() / 60_000) * 60_000;
    const slots = await anyway(shop, visit, person.id, start);
    if (!slots) return c.json({ error: 'no_chair' }, 409);
    const { people, chairs } = await chairsAndPeople(db, shop, now);
    const clash = slots.some((s) => [...people, ...chairs].find((x) => x.id === s.subjectId)!.busy!.some((b) => s.start < b.end && b.start < s.end));
    if (clash && !input.data.squeeze) return c.json({ error: 'busy', canSqueeze: can(role, 'booking.override') }, 409);
    if (clash && !can(role, 'booking.override')) return c.json({ error: 'not_allowed' }, 403);

    const write = details(shop, visit, [entry.serviceId], [], entry.name, null);
    const result = await bookingService(db, businessId, clock).staffBook({
      branchId: shop.branch.id, requestId: `queue:${entry.id}`, slots, actor: userId, override: clash, status: 'in_service',
      record: async (q, bookingId) => {
        await write(q, bookingId);
        await q.query(`UPDATE queue_entry SET status = 'seated', booking_id = $2 WHERE id = $1`, [entry.id, bookingId]);
      },
    });
    return result.ok ? c.json({ id: result.bookingId }) : c.json({ error: 'busy', canSqueeze: false }, 409);
  });

  return api;
}
