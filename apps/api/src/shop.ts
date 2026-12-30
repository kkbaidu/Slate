/** A shop as the booking engine sees it, and the times it can offer. Everything here runs on the server. */
import { asBusiness, bookingService } from '@slate/db';
import {
  addDays, availableTimes, combine, dayRange, localParts, planService, quote,
  type Offer, type Person, type PricedService, type Quote, type Resource, type Step,
} from '@slate/domain';
import type pg from 'pg';

export interface ShopService extends PricedService {
  category: string;
  photo: string | null;
  steps: Step[];
  addOns: { id: string; name: string; price: number; minutes: number }[];
}

export interface Shop {
  businessId: string;
  name: string;
  slug: string;
  description: string;
  sample: boolean;
  accent: string;
  cover: string | null;
  branch: {
    id: string; address: string; phone: string; timeZone: string; holdMinutes: number; leadMinutes: number;
    horizonDays: number; slotStepMinutes: number; cancelNoticeHours: number;
  };
  services: ShopService[];
  people: (Person & { name: string; title: string; photo: string | null; serviceIds: string[] })[];
  chairs: string[];
}

/** Stored photos are keys; the sample shop uses stock photo addresses. */
export const photoUrl = (photo: string | null) => (!photo ? null : photo.startsWith('https://') ? photo : `/api/photos/${photo}`);

export function loadShop(pool: pg.Pool, businessId: string): Promise<Shop> {
  return asBusiness(pool, businessId, async (c) => {
    const rows = async (sql: string) => (await c.query(sql)).rows;
    const [business] = await rows(
      `SELECT b.name, b.slug, b.description, b.sample, coalesce(t.accent, 'tangerine') AS accent, t.cover_url AS cover
         FROM business b LEFT JOIN page_theme t ON t.business_id = b.id`);
    const [branch] = await rows(
      `SELECT id, address, phone, time_zone AS "timeZone", hold_minutes AS "holdMinutes", lead_minutes AS "leadMinutes",
              horizon_days AS "horizonDays", slot_step_minutes AS "slotStepMinutes", cancel_notice_hours AS "cancelNoticeHours"
         FROM branch ORDER BY name, id LIMIT 1`);
    const services = await rows(`SELECT id, name, category, photo, price_pesewas AS price, buffer_before, buffer_after, deposit_kind, deposit_value FROM service WHERE active ORDER BY category, name`);
    const steps = await rows(`SELECT service_id, kind, minutes, resource_types FROM service_step ORDER BY service_id, position`);
    const addOns = await rows(`SELECT id, service_id, name, price_pesewas AS price, minutes FROM add_on ORDER BY name`);
    const subjects = await rows(`SELECT id, kind, name, title, photo FROM subject WHERE active ORDER BY name, id`);
    const links = await rows(`SELECT subject_id, service_id FROM staff_service`);
    const hours = await rows(`SELECT subject_id, weekday, from_time, to_time FROM working_hours ORDER BY from_time`);
    const exceptions = await rows(`SELECT subject_id, on_date::text AS on_date, from_time, to_time FROM hours_exception`);
    const timeOff = await rows(`SELECT subject_id, lower(during) AS start, upper(during) AS end FROM time_off WHERE upper(during) > now() - interval '1 day'`);
    const hhmm = (t: string) => t.slice(0, 5);

    return {
      businessId,
      ...business,
      branch,
      services: services.map((s): ShopService => ({
        id: s.id, name: s.name, category: s.category, photo: s.photo, price: s.price,
        deposit: s.deposit_kind === 'fixed' ? { kind: 'fixed', pesewas: s.deposit_value }
          : s.deposit_kind === 'percent' ? { kind: 'percent', bps: s.deposit_value } : { kind: 'none' },
        bufferBefore: s.buffer_before, bufferAfter: s.buffer_after,
        steps: steps.filter((x) => x.service_id === s.id).map((x) => ({ kind: x.kind, minutes: x.minutes, resources: x.resource_types })),
        addOns: addOns.filter((x) => x.service_id === s.id).map(({ id, name, price, minutes }) => ({ id, name, price, minutes })),
      })).filter((s) => s.steps.length),
      people: subjects.filter((s) => s.kind === 'staff').map((p) => {
        const weekly: Person['weekly'] = {};
        for (const h of hours.filter((x) => x.subject_id === p.id)) {
          weekly[h.weekday] = [...(weekly[h.weekday] ?? []), { from: hhmm(h.from_time), to: hhmm(h.to_time) }];
        }
        const changed: Record<string, { from: string; to: string }[]> = {};
        for (const e of exceptions.filter((x) => x.subject_id === p.id)) {
          changed[e.on_date] = [...(changed[e.on_date] ?? []), ...(e.from_time ? [{ from: hhmm(e.from_time), to: hhmm(e.to_time) }] : [])];
        }
        return {
          id: p.id, name: p.name, title: p.title, photo: p.photo, weekly, exceptions: changed,
          timeOff: timeOff.filter((x) => x.subject_id === p.id).map((x) => ({ start: x.start.getTime(), end: x.end.getTime() })),
          serviceIds: links.filter((l) => l.subject_id === p.id).map((l) => l.service_id),
        };
      }),
      chairs: subjects.filter((s) => s.kind === 'resource').map((s) => s.id),
    };
  });
}

/** The server's own price and steps for a basket. Null if anything in it is not on the menu. */
export function basket(shop: Shop, serviceIds: readonly string[], addOnIds: readonly string[]): Quote | null {
  const chosen = serviceIds.map((id) => shop.services.find((s) => s.id === id));
  if (!chosen.length || chosen.some((s) => !s) || new Set(serviceIds).size !== serviceIds.length) return null;
  const known = new Set(chosen.flatMap((s) => s!.addOns.map((a) => a.id)));
  if (addOnIds.some((id) => !known.has(id))) return null;
  return combine(chosen.map((s) => quote(s!, s!.addOns.filter((a) => addOnIds.includes(a.id)))));
}

export const whoCan = (shop: Shop, serviceIds: readonly string[]) =>
  shop.people.filter((p) => serviceIds.every((id) => p.serviceIds.includes(id)));

export async function offers(
  pool: pg.Pool,
  shop: Shop,
  { visit, serviceIds, person, fromDate, toDate, now, except }: {
    visit: Quote; serviceIds: readonly string[]; person: string; fromDate: string; toDate: string; now: Date; except?: string;
  },
): Promise<Offer[]> {
  const people = whoCan(shop, serviceIds).filter((p) => person === 'any' || p.id === person);
  if (!people.length) return [];
  const { timeZone } = shop.branch;
  const busy = await bookingService(pool, shop.businessId, () => now).busy(
    [...people.map((p) => p.id), ...shop.chairs],
    dayRange(addDays(fromDate, -1), timeZone).start, dayRange(addDays(toDate, 1), timeZone).end, except ?? null,
  );
  const busyOf = (id: string) => busy.filter((b) => b.subjectId === id);
  const resources: Resource[] = shop.chairs.map((id) => ({ id, type: 'chair', busy: busyOf(id) }));
  const shortest = Math.min(...shop.services.map((s) => planService({ steps: s.steps }, 0).visit.end / 60_000));

  return availableTimes({
    timeZone, now: now.getTime(), fromDate, toDate, service: visit.service, resources,
    leadMinutes: shop.branch.leadMinutes, horizonDays: shop.branch.horizonDays,
    slotStepMinutes: shop.branch.slotStepMinutes, shortestSellableMinutes: shortest,
    people: people.map((p) => ({ ...p, busy: busyOf(p.id) })),
  });
}

export const today = (shop: Shop, now: Date) => localParts(now.getTime(), shop.branch.timeZone).date;
