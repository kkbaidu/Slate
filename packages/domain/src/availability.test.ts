import * as fc from 'fast-check';
import { Temporal } from 'temporal-polyfill';
import { describe, expect, it } from 'vitest';
import {
  MINUTE, availableTimes, hoursToRange, localParts, overlaps, planService,
  type AvailabilityInput, type Person, type Range, type Service,
} from './index.ts';

const at = (iso: string) => Temporal.Instant.from(iso).epochMilliseconds;
const range = (from: string, to: string): Range => ({ start: at(from), end: at(to) });
const WEEK = (from: string, to: string): Person['weekly'] =>
  Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((d) => [d, [{ from, to }]]));

const cut: Service = { steps: [{ kind: 'busy', minutes: 45, resources: ['chair'] }] };
const colour: Service = {
  steps: [
    { kind: 'busy', minutes: 40, resources: ['chair'] },
    { kind: 'processing', minutes: 45, resources: ['chair'] },
    { kind: 'busy', minutes: 35, resources: ['chair'] },
  ],
};

function input(over: Partial<AvailabilityInput> = {}): AvailabilityInput {
  return {
    timeZone: 'Africa/Accra',
    now: at('2027-01-04T00:00:00Z'),
    fromDate: '2027-01-04',
    toDate: '2027-01-04',
    leadMinutes: 0,
    horizonDays: 30,
    slotStepMinutes: 15,
    service: cut,
    people: [{ id: 'kojo', weekly: WEEK('08:00', '11:00') }],
    resources: [{ id: 'chair1', type: 'chair' }],
    ...over,
  };
}
const times = (i: AvailabilityInput) => availableTimes(i).map((o) => o.time);

describe('examples', () => {
  it('offers every slot that fits before closing', () => {
    expect(times(input())).toEqual(['08:00', '08:15', '08:30', '08:45', '09:00', '09:15', '09:30', '09:45', '10:00', '10:15']);
  });

  it('lets one booking end exactly where the next starts', () => {
    const busy = [range('2027-01-04T09:00:00Z', '2027-01-04T10:00:00Z')];
    expect(times(input({ people: [{ id: 'kojo', weekly: WEEK('08:00', '11:00'), busy }] }))).toEqual(['08:00', '08:15', '10:00', '10:15']);
  });

  it('respects leave, a one-day exception, lead time and how far ahead booking opens', () => {
    const person: Person = { id: 'kojo', weekly: WEEK('08:00', '11:00') };
    const leave = [range('2027-01-04T08:00:00Z', '2027-01-04T10:00:00Z')];
    expect(times(input({ people: [{ ...person, timeOff: leave }] }))).toEqual(['10:00', '10:15']);
    expect(times(input({ people: [{ ...person, exceptions: { '2027-01-04': [] } }] }))).toEqual([]);
    expect(times(input({ people: [{ ...person, exceptions: { '2027-01-04': [{ from: '13:00', to: '14:00' }] } }] }))).toEqual(['13:00', '13:15']);
    expect(times(input({ now: at('2027-01-04T09:00:00Z'), leadMinutes: 60 }))).toEqual(['10:00', '10:15']);
    expect(times(input({ fromDate: '2027-01-06', toDate: '2027-01-06', horizonDays: 1 }))).toEqual([]);
  });

  it('frees the stylist, but not the chair, while colour develops', () => {
    const start = at('2027-01-04T08:00:00Z');
    const plan = planService(colour, start);
    const person = { id: 'efua', weekly: WEEK('08:00', '11:00'), busy: plan.person };
    const short: Service = { steps: [{ kind: 'busy', minutes: 45, resources: ['chair'] }] };
    const chair = (id: string, busy: Range[] = []) => ({ id, type: 'chair', busy });
    const taken = chair('chair1', plan.resources.get('chair'));

    // One chair: no one else can sit down until the client gets up at 10:00.
    expect(times(input({ service: short, people: [person], resources: [taken] }))).toEqual(['10:00', '10:15']);
    // A second chair: Efua can fit the 45 minute gap, 08:40–09:25.
    expect(times(input({ service: short, people: [person], resources: [taken, chair('chair2')] }))).toEqual(['10:00', '10:15']);
    expect(times(input({ service: short, slotStepMinutes: 5, people: [person], resources: [taken, chair('chair2')] })))
      .toEqual(['08:40', '10:00', '10:05', '10:10', '10:15']);
  });

  it('keeps buffers inside working hours and clear of other bookings', () => {
    expect(times(input({ service: { ...cut, bufferBefore: 15, bufferAfter: 15 } }))[0]).toBe('08:15');
    expect(times(input({ service: { ...cut, bufferBefore: 15, bufferAfter: 15 } })).at(-1)).toBe('10:00');
  });

  it('puts the person with the fewest booked minutes first', () => {
    const [offer] = availableTimes(input({
      people: [
        { id: 'kojo', weekly: WEEK('08:00', '11:00'), busy: [range('2027-01-04T10:00:00Z', '2027-01-04T11:00:00Z')] },
        { id: 'yaw', weekly: WEEK('08:00', '11:00') },
      ],
    }));
    expect(offer!.choices.map((c) => c.personId)).toEqual(['yaw', 'kojo']);
  });

  it('marks, but still offers, a time that strands a short gap', () => {
    const offers = availableTimes(input({ shortestSellableMinutes: 30 }));
    const stranded = Object.fromEntries(offers.map((o) => [o.time, o.choices[0]!.strandedMinutes]));
    expect(stranded['08:00']).toBe(0);
    expect(stranded['08:15']).toBe(15);
    expect(offers).toHaveLength(10);
  });

  it('refuses nonsense', () => {
    expect(() => times(input({ slotStepMinutes: 0 }))).toThrow(RangeError);
    expect(() => times(input({ service: { steps: [] } }))).toThrow(RangeError);
    expect(() => times(input({ people: [{ id: 'k', weekly: WEEK('18:00', '02:00') }] }))).toThrow(RangeError);
  });
});

describe('clock changes (Europe/London)', () => {
  const london = (date: string, from: string, to: string) =>
    availableTimes(input({
      timeZone: 'Europe/London', now: at('2027-01-01T00:00:00Z'), fromDate: date, toDate: date, horizonDays: 400,
      slotStepMinutes: 30, service: { steps: [{ kind: 'busy', minutes: 30 }] },
      people: [{ id: 'a', weekly: WEEK(from, to) }], resources: [],
    }));

  it('keeps 09:00 meaning 09:00 on the clock in winter and summer', () => {
    expect(london('2027-03-27', '09:00', '10:00')[0]!.start).toBe(at('2027-03-27T09:00:00Z'));
    expect(london('2027-03-28', '09:00', '10:00')[0]!.start).toBe(at('2027-03-28T08:00:00Z'));
  });

  it('does not offer the hour that never happens', () => {
    // 01:00 jumps to 02:00.
    expect(london('2027-03-28', '00:00', '04:00').map((o) => o.time)).toEqual(['00:00', '00:30', '02:00', '02:30', '03:00', '03:30']);
    expect(hoursToRange('2027-03-28', { from: '01:00', to: '02:00' }, 'Europe/London')).toBeNull();
  });

  it('offers both runs of the repeated hour, as different instants', () => {
    // 02:00 falls back to 01:00.
    const offers = london('2027-10-31', '00:00', '03:00');
    expect(offers.map((o) => o.time)).toEqual(['00:00', '00:30', '01:00', '01:30', '01:00', '01:30', '02:00', '02:30']);
    expect(new Set(offers.map((o) => o.start)).size).toBe(8);
  });
});

/* ---------- properties ---------- */

const ZONES = ['Africa/Accra', 'Europe/London', 'America/New_York', 'Australia/Lord_Howe'];
// Includes the clock-change nights of 2027 for the zones above.
const DATES = ['2027-01-04', '2027-03-14', '2027-03-28', '2027-04-04', '2027-10-03', '2027-10-31', '2027-11-07'];

const hours = fc
  .tuple(fc.integer({ min: 0, max: 60 }), fc.integer({ min: 1, max: 28 }))
  .map(([from, len]) => {
    const text = (q: number) => `${String(Math.floor(q / 4)).padStart(2, '0')}:${String((q % 4) * 15).padStart(2, '0')}`;
    return { from: text(from), to: text(Math.min(96, from + len)) };
  });
const step = fc.record({
  kind: fc.constantFrom('busy' as const, 'processing' as const, 'cleanup' as const),
  minutes: fc.integer({ min: 5, max: 60 }),
  resources: fc.constantFrom([], ['chair'], ['chair', 'basin']),
});

const scenario = fc
  .record({
    timeZone: fc.constantFrom(...ZONES),
    date: fc.constantFrom(...DATES),
    slotStepMinutes: fc.constantFrom(5, 10, 15, 20, 30, 60),
    leadMinutes: fc.integer({ min: 0, max: 600 }),
    nowOffset: fc.integer({ min: -1440, max: 1440 }),
    bufferBefore: fc.integer({ min: 0, max: 20 }),
    bufferAfter: fc.integer({ min: 0, max: 20 }),
    steps: fc.array(step, { minLength: 1, maxLength: 3 }),
    people: fc.array(fc.record({
      hours: fc.array(hours, { maxLength: 2 }),
      // Offsets in minutes from UTC midnight of the date; wide enough for any zone.
      busy: fc.array(fc.tuple(fc.integer({ min: -720, max: 2160 }), fc.integer({ min: 5, max: 180 })), { maxLength: 4 }),
      off: fc.array(fc.tuple(fc.integer({ min: -720, max: 2160 }), fc.integer({ min: 15, max: 480 })), { maxLength: 2 }),
      exception: fc.option(fc.array(hours, { maxLength: 1 }), { nil: undefined }),
    }), { minLength: 1, maxLength: 3 }),
    resourceBusy: fc.array(fc.tuple(
      fc.constantFrom('chair', 'basin'),
      fc.array(fc.tuple(fc.integer({ min: -720, max: 2160 }), fc.integer({ min: 15, max: 240 })), { maxLength: 3 }),
    ), { maxLength: 3 }),
  })
  .map((s): AvailabilityInput => {
    const midnight = at(`${s.date}T00:00:00Z`);
    const toRange = ([from, len]: [number, number]) => ({ start: midnight + from * MINUTE, end: midnight + (from + len) * MINUTE });
    return {
      timeZone: s.timeZone,
      now: midnight + s.nowOffset * MINUTE,
      fromDate: s.date,
      toDate: s.date,
      leadMinutes: s.leadMinutes,
      horizonDays: 5,
      slotStepMinutes: s.slotStepMinutes,
      service: { steps: s.steps, bufferBefore: s.bufferBefore, bufferAfter: s.bufferAfter },
      people: s.people.map((p, i) => ({
        id: `p${i}`,
        weekly: Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((d) => [d, p.hours])),
        exceptions: p.exception ? { [s.date]: p.exception } : {},
        busy: p.busy.map(toRange),
        timeOff: p.off.map(toRange),
      })),
      resources: s.resourceBusy.map(([type, busy], i) => ({ id: `r${i}`, type, busy: busy.map(toRange) })),
    };
  });

/**
 * A second, deliberately slow reading of the rules that shares no code with the
 * engine's search: walk every minute and look at the clock on the wall.
 */
function oracle(i: AvailabilityInput): string[] {
  const wall = (t: number) => Temporal.Instant.fromEpochMilliseconds(t).toZonedDateTimeISO(i.timeZone);
  const found: string[] = [];
  const midnight = at(`${i.fromDate}T00:00:00Z`);
  const lastDate = Temporal.Instant.fromEpochMilliseconds(i.now).toZonedDateTimeISO(i.timeZone).toPlainDate().add({ days: i.horizonDays }).toString();
  if (i.fromDate > lastDate) return found;
  const { steps, bufferBefore = 0, bufferAfter = 0 } = i.service;

  for (let start = midnight - 18 * 60 * MINUTE; start < midnight + 42 * 60 * MINUTE; start += 5 * MINUTE) {
    const clock = wall(start);
    if (clock.toPlainDate().toString() !== i.fromDate) continue;
    if ((clock.hour * 60 + clock.minute) % i.slotStepMinutes !== 0) continue;
    if (start < i.now + i.leadMinutes * MINUTE) continue;

    // Minute by minute: who and what does this visit need?
    const personMinutes: number[] = [];
    const resourceMinutes = new Map<string, number[]>();
    const all: number[] = [];
    let t = start;
    const take = (length: number, needsPerson: boolean, types: readonly string[]) => {
      for (let k = 0; k < length; k++, t += MINUTE) {
        all.push(t);
        if (needsPerson) personMinutes.push(t);
        for (const type of types) resourceMinutes.set(type, [...(resourceMinutes.get(type) ?? []), t]);
      }
    };
    t = start - bufferBefore * MINUTE;
    take(bufferBefore, true, steps[0]!.resources ?? []);
    for (const s of steps) take(s.minutes, s.kind !== 'processing', s.resources ?? []);
    take(bufferAfter, true, steps.at(-1)!.resources ?? []);

    const free = (busy: readonly Range[] | undefined, minutes: number[]) =>
      minutes.every((m) => !(busy ?? []).some((b) => m >= b.start && m < b.end));
    if (![...resourceMinutes].every(([type, m]) => (i.resources ?? []).some((r) => r.type === type && free(r.busy, m)))) continue;

    const someone = i.people.some((p) => {
      const date = i.fromDate;
      const shifts = p.exceptions?.[date] ?? p.weekly[Temporal.PlainDate.from(date).dayOfWeek] ?? [];
      const inShift = shifts.some((h) => {
        const open = hoursToRange(date, h, i.timeZone);
        return open !== null && all.every((m) => m >= open.start && m < open.end && free(p.timeOff, [m]));
      });
      // Two shifts that touch or overlap count as one stretch.
      const stretch = all.every((m) => shifts.some((h) => {
        const open = hoursToRange(date, h, i.timeZone);
        return open !== null && m >= open.start && m < open.end;
      }) && free(p.timeOff, [m]));
      return (inShift || stretch) && free(p.busy, personMinutes);
    });
    if (someone) found.push(new Date(start).toISOString());
  }
  return found;
}

const RUNS = { numRuns: 400 };

describe('properties', () => {
  it('offers exactly the times the rules allow: none that break them, none hidden', async () => {
    await fc.assert(fc.property(scenario, (i) => {
      expect(availableTimes(i).map((o) => new Date(o.start).toISOString())).toEqual(oracle(i));
    }), RUNS);
  });

  it('never books a person or resource over itself or outside the wall-clock hours', async () => {
    await fc.assert(fc.property(scenario, (i) => {
      for (const offer of availableTimes(i)) {
        for (const choice of offer.choices) {
          const person = i.people.find((p) => p.id === choice.personId)!;
          const shifts = person.exceptions?.[offer.date] ?? person.weekly[1]!;
          for (const a of choice.allocations) {
            const resource = i.resources!.find((r) => r.id === a.subjectId);
            const busy = resource ? (resource.busy ?? []) : [...(person.busy ?? []), ...(person.timeOff ?? [])];
            expect(busy.some((b) => overlaps(a, b))).toBe(false);
            for (let t = a.start; t < a.end; t += MINUTE) {
              const { date, time } = localParts(t, i.timeZone);
              expect(date).toBe(offer.date);
              expect(shifts.some((h) => time >= h.from && time < h.to)).toBe(true);
            }
          }
        }
      }
    }), { numRuns: 150 });
  });

  it('gives the same answer for the same input', async () => {
    await fc.assert(fc.property(scenario, (i) => {
      expect(availableTimes(i)).toEqual(availableTimes(structuredClone(i)));
    }), { numRuns: 100 });
  });

  it('actually produces offers, so the properties above are not passing on nothing', async () => {
    const samples = await fc.sample(scenario, { numRuns: 400, seed: 7 });
    expect(samples.filter((i) => availableTimes(i).length > 0).length).toBeGreaterThan(60);
  });
});
