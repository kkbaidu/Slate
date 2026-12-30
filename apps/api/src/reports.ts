/** The owner's view: what came in, what was booked, who did it, and when the chairs are busy. */
import { asBusiness } from '@slate/db';
import { addDays, localParts, weekdayOf } from '@slate/domain';
import { Hono } from 'hono';
import type pg from 'pg';
import type { Env, Guard } from './guard.ts';

const DAYS = 30;

export function reportsApi({ app: db, guard: { needs }, clock }: { app: pg.Pool; guard: Guard; clock: () => Date }) {
  const api = new Hono<Env>();

  api.get('/', needs('reports.view'), async (c) => {
    const out = await asBusiness(db, c.var.member.businessId, async (q) => {
      const rows = async <T>(sql: string, values: unknown[] = []) => (await q.query(sql, values)).rows as T[];
      const [branch] = await rows<{ timeZone: string }>('SELECT time_zone AS "timeZone" FROM branch ORDER BY name, id LIMIT 1');
      const today = localParts(clock().getTime(), branch!.timeZone).date;
      const from = addDays(today, -(DAYS - 1));
      // One row for each booking's time with a person, in the branch's own dates.
      const visits = await rows<{ id: string; status: string; price: number; person: string; date: string; hour: number; minutes: number }>(
        `SELECT b.id, b.status, b.price_pesewas AS price, s.name AS person,
                to_char(min(lower(a.during)) AT TIME ZONE $1, 'YYYY-MM-DD') AS date,
                extract(hour FROM min(lower(a.during)) AT TIME ZONE $1)::int AS hour,
                (extract(epoch FROM sum(upper(a.during) - lower(a.during))) / 60)::int AS minutes
           FROM booking b JOIN allocation a ON a.booking_id = b.id JOIN subject s ON s.id = a.subject_id AND s.kind = 'staff'
          WHERE b.status IN ('confirmed', 'arrived', 'in_service', 'completed', 'no_show')
            AND (a.active OR b.status IN ('completed', 'no_show'))
          GROUP BY b.id, s.id
         HAVING min(lower(a.during)) >= ($2::date)::timestamp AT TIME ZONE $1
            AND min(lower(a.during)) < ($3::date + 1)::timestamp AT TIME ZONE $1`,
        [branch!.timeZone, from, today]);
      const items = await rows<{ booking: string; name: string; price: number }>(
        `SELECT booking_id AS booking, name, price_pesewas AS price FROM booking_item WHERE booking_id = ANY($1)`,
        [visits.map((v) => v.id)]);
      const refunds = await rows(
        `SELECT p.id, p.status, p.method, p.amount_pesewas AS amount, p.reference, b.client_name AS client
           FROM payment p JOIN booking b ON b.id = p.booking_id WHERE p.status IN ('refund_due', 'refunding') ORDER BY p.created_at`);
      const [held] = await rows<{ amount: number }>(
        `SELECT coalesce(sum(p.amount_pesewas), 0)::int AS amount FROM payment p JOIN booking b ON b.id = p.booking_id
          WHERE p.status = 'paid' AND b.status IN ('confirmed', 'arrived', 'in_service')`);
      const [texts] = await rows<{ sent: number; parts: number; failed: number }>(
        `SELECT count(*) FILTER (WHERE status = 'sent')::int AS sent, coalesce(sum(segments) FILTER (WHERE status = 'sent'), 0)::int AS parts,
                count(*) FILTER (WHERE status IN ('failed', 'sending'))::int AS failed
           FROM message WHERE created_at >= ($2::date)::timestamp AT TIME ZONE $1`, [branch!.timeZone, `${today.slice(0, 7)}-01`]);
      return { today, from, visits, items, refunds, depositsHeld: held!.amount, texts: texts! };
    });

    const { today, from, visits, items } = out;
    const sum = (list: { price: number }[]) => list.reduce((t, x) => t + x.price, 0);
    const done = visits.filter((v) => v.status === 'completed');
    const days = Array.from({ length: DAYS }, (_, i) => addDays(from, i));
    const grouped = <T extends { price: number }>(list: T[], key: (x: T) => string) =>
      [...Map.groupBy(list, key)].map(([name, group]) => ({ name, count: group.length, takings: sum(group) })).sort((a, b) => b.takings - a.takings);
    const doneIds = new Set(done.map((v) => v.id));

    const todays = visits.filter((v) => v.date === today);
    return c.json({
      today: {
        takings: sum(done.filter((v) => v.date === today)),
        booked: sum(todays.filter((v) => v.status !== 'no_show')),
        visits: todays.filter((v) => v.status !== 'no_show').length,
        noShows: todays.filter((v) => v.status === 'no_show').length,
      },
      month: {
        takings: sum(done), visits: done.length, noShows: visits.filter((v) => v.status === 'no_show').length,
        daily: days.map((date) => ({ date, takings: sum(done.filter((v) => v.date === date)) })),
        services: grouped(items.filter((i) => doneIds.has(i.booking)), (i) => i.name),
        people: grouped(done, (v) => v.person),
        /** Person-minutes booked by weekday (1 is Monday) and hour of starting. */
        busy: [...Map.groupBy(visits.filter((v) => v.status !== 'no_show'), (v) => `${weekdayOf(v.date)}:${v.hour}`)]
          .map(([key, group]) => ({ weekday: Number(key.split(':')[0]), hour: Number(key.split(':')[1]), minutes: group.reduce((t, v) => t + v.minutes, 0) })),
      },
      depositsHeld: out.depositsHeld, refunds: out.refunds, texts: out.texts,
    });
  });

  return api;
}
