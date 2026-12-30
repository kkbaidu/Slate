/** The walk-in line as it stands today, with each person's estimated turn. */
import { asBusiness, bookingService } from '@slate/db';
import { dayRange, queueTimes, type Resource, type Turn } from '@slate/domain';
import type pg from 'pg';
import { basket, today, type Shop } from './shop.ts';

export interface Entry {
  id: string;
  name: string;
  serviceId: string;
  preferredId: string | null;
  status: 'waiting' | 'called';
}

export async function chairsAndPeople(db: pg.Pool, shop: Shop, now: Date) {
  const { start, end } = dayRange(today(shop, now), shop.branch.timeZone);
  const service = bookingService(db, shop.businessId, () => now);
  const busy = await service.busy([...shop.people.map((p) => p.id), ...shop.chairs], start, end);
  // Someone running over is still in the chair.
  const over = await asBusiness(db, shop.businessId, async (q) =>
    (await q.query(
      `SELECT a.subject_id AS "subjectId", max(upper(a.during)) AS end FROM allocation a JOIN booking b ON b.id = a.booking_id
        WHERE a.active AND b.status = 'in_service' AND lower(a.during) <= $1 AND upper(a.during) > $2
        GROUP BY a.booking_id, a.subject_id HAVING max(upper(a.during)) <= $1`,
      [now, new Date(start)],
    )).rows as { subjectId: string; end: Date }[]);
  // Expected free at the next five-minute mark.
  const soon = (Math.floor(now.getTime() / 300_000) + 1) * 300_000;
  for (const o of over) busy.push({ subjectId: o.subjectId, start: o.end.getTime(), end: soon });
  const of = (id: string) => busy.filter((b) => b.subjectId === id);
  return {
    people: shop.people.map((p) => ({ ...p, busy: of(p.id) })),
    chairs: shop.chairs.map((id): Resource => ({ id, type: 'chair', busy: of(id) })),
  };
}

export async function theLine(db: pg.Pool, shop: Shop, now: Date): Promise<(Entry & { turn: Turn })[]> {
  const entries = await asBusiness(db, shop.businessId, async (q) =>
    (await q.query(
      `SELECT id, name, service_id AS "serviceId", preferred_id AS "preferredId", status FROM queue_entry
        WHERE status IN ('waiting', 'called') AND joined_at >= $1 ORDER BY joined_at, id`,
      [new Date(dayRange(today(shop, now), shop.branch.timeZone).start)],
    )).rows as Entry[]);
  const { people, chairs } = await chairsAndPeople(db, shop, now);
  // Each person in the line may only go to someone who does their service.
  const turns: (Entry & { turn: Turn })[] = [];
  const taken = people.map((p) => ({ ...p, busy: [...p.busy] }));
  const seats = chairs.map((r) => ({ ...r, busy: [...(r.busy ?? [])] }));
  for (const entry of entries) {
    const visit = basket(shop, [entry.serviceId], []);
    const [turn] = queueTimes({
      timeZone: shop.branch.timeZone, now: now.getTime(), resources: seats,
      people: taken.filter((p) => p.serviceIds.includes(entry.serviceId)),
      line: visit ? [{ id: entry.id, service: visit.service, preferred: entry.preferredId }] : [],
    });
    for (const a of turn?.allocations ?? []) [...taken, ...seats].find((x) => x.id === a.subjectId)?.busy.push(a);
    turns.push({ ...entry, turn: turn ?? { id: entry.id, personId: null, start: null, allocations: [] } });
  }
  return turns;
}

export const waitMinutes = (turn: Turn, now: Date) => (turn.start === null ? null : Math.max(0, Math.round((turn.start - now.getTime()) / 60_000)));
