import { MINUTE, contains, merge, overlaps, subtract, type Range } from './range.ts';
import { allocationsFor, planService, type Allocation, type Service } from './service.ts';
import { addDays, dayRange, hoursToRange, localParts, weekdayOf, type LocalHours } from './time.ts';

export interface Person {
  id: string;
  /** Keyed by weekday, 1 = Monday … 7 = Sunday. A missing day is a day off. */
  weekly: Partial<Record<number, readonly LocalHours[]>>;
  /** Replaces the weekly hours for one date. An empty list closes the day. */
  exceptions?: Readonly<Record<string, readonly LocalHours[]>>;
  timeOff?: readonly Range[];
  busy?: readonly Range[];
}

export interface Resource {
  id: string;
  type: string;
  busy?: readonly Range[];
}

export interface AvailabilityInput {
  timeZone: string;
  /** The current instant. The engine never reads a clock. */
  now: number;
  /** Local dates, inclusive. */
  fromDate: string;
  toDate: string;
  leadMinutes: number;
  /** How many days past today booking is open. */
  horizonDays: number;
  slotStepMinutes: number;
  /** A gap shorter than this cannot be sold. */
  shortestSellableMinutes?: number;
  service: Service;
  /** Only people who can do the service. Leave one in for a named person. */
  people: readonly Person[];
  resources?: readonly Resource[];
}

export interface Choice {
  personId: string;
  allocations: Allocation[];
  /** Person minutes left in gaps too short to sell, if booked this way. */
  strandedMinutes: number;
}

export interface Offer {
  start: number;
  date: string;
  time: string;
  /** Best first: fewest booked minutes that day, then the order given. */
  choices: Choice[];
}

/** A person's free-to-be-rostered ranges on one local date, before bookings. */
export function workingRanges(person: Person, date: string, timeZone: string): Range[] {
  const hours = person.exceptions?.[date] ?? person.weekly[weekdayOf(date)] ?? [];
  const ranges = hours.map((h) => hoursToRange(date, h, timeZone)).filter((r) => r !== null);
  return subtract(ranges, person.timeOff ?? []);
}

/**
 * The start times that work, and for whom. Pure: same input, same answer.
 * The whole visit, buffers included, must fit in one stretch of working time.
 */
export function availableTimes(input: AvailabilityInput): Offer[] {
  const { timeZone, now, slotStepMinutes: step, service, people, resources = [] } = input;
  if (!Number.isInteger(step) || step <= 0) throw new RangeError('Slot step must be a positive whole number.');

  const shape = planService(service, 0);
  const earliest = now + input.leadMinutes * MINUTE;
  const lastDate = addDays(localParts(now, timeZone).date, input.horizonDays);
  const sellable = (input.shortestSellableMinutes ?? 0) * MINUTE;
  const offers: Offer[] = [];

  for (let date = input.fromDate; date <= input.toDate && date <= lastDate; date = addDays(date, 1)) {
    const day = dayRange(date, timeZone);
    const roster = people.map((person, order) => {
      const work = workingRanges(person, date, timeZone);
      const busy = merge(person.busy ?? []);
      const booked = busy.reduce((sum, r) => sum + Math.max(0, Math.min(r.end, day.end) - Math.max(r.start, day.start)), 0);
      return { person, order, work, busy, booked };
    });
    roster.sort((a, b) => a.booked - b.booked || a.order - b.order);

    // Every time zone offset is a multiple of 15 minutes, so slots on the local clock
    // can only fall on these ticks, on either side of a clock change.
    const starts: { start: number; time: string }[] = [];
    const tick = gcd(step, 15) * MINUTE;
    for (let start = Math.ceil(day.start / tick) * tick; start < day.end; start += tick) {
      if (start < earliest) continue;
      const local = localParts(start, timeZone);
      if (local.date === date && local.minutes % step === 0) starts.push({ start, time: local.time });
    }

    const found = new Map<number, Offer>();
    for (const { person, work, busy } of roster) {
      const free = subtract(work, busy);
      for (const { start, time } of starts) {
        const choice = tryStart(start);
        if (!choice) continue;
        const existing = found.get(start);
        if (existing) existing.choices.push(choice);
        else found.set(start, { start, date, time, choices: [choice] });
      }

      function tryStart(start: number): Choice | null {
        const span = { start: start + shape.span.start, end: start + shape.span.end };
        if (!work.some((w) => contains(w, span))) return null;
        const plan = planService(service, start);
        if (plan.person.some((need) => busy.some((b) => overlaps(need, b)))) return null;
        const chosen = new Map<string, string>();
        for (const [type, needs] of plan.resources) {
          const resource = resources.find(
            (r) => r.type === type && needs.every((need) => !(r.busy ?? []).some((b) => overlaps(need, b))),
          );
          if (!resource) return null;
          chosen.set(type, resource.id);
        }
        return {
          personId: person.id,
          allocations: allocationsFor(plan, person.id, chosen),
          strandedMinutes: stranded(free, plan.person, sellable),
        };
      }
    }
    offers.push(...[...found.values()].sort((a, b) => a.start - b.start));
  }
  return offers;
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/** Ranks times without ever hiding one. */
function stranded(free: readonly Range[], used: readonly Range[], sellable: number): number {
  const touched = free.filter((f) => used.some((u) => overlaps(f, u)));
  return subtract(touched, used).reduce((sum, r) => sum + (r.end - r.start < sellable ? (r.end - r.start) / MINUTE : 0), 0);
}
