/** Walk-ins and the diary: who the queue gets next, and how a booking moves. Pure functions. */
import { availableTimes, type Person, type Resource } from './availability.ts';
import { MINUTE, type Range } from './range.ts';
import type { Allocation, Service } from './service.ts';
import { localParts } from './time.ts';

export interface Waiting {
  id: string;
  service: Service;
  /** A person they asked for. */
  preferred?: string | null;
}

export interface Turn {
  id: string;
  /** Null when nothing is left today. */
  personId: string | null;
  start: number | null;
  allocations: Allocation[];
}

/**
 * When each person in the line could sit down, first come first served, around the bookings already
 * made. The same engine as online booking, so chairs, hours and buffers are respected.
 */
export function queueTimes(input: {
  timeZone: string; now: number; people: readonly Person[]; resources?: readonly Resource[]; line: readonly Waiting[];
}): Turn[] {
  const { timeZone } = input;
  // Times are offered every five minutes. Counting from the last mark lets a free person mean "now".
  const now = Math.floor(input.now / (5 * MINUTE)) * 5 * MINUTE;
  const date = localParts(now, timeZone).date;
  const taken = new Map<string, Range[]>();
  const withTaken = <T extends Person | Resource>(x: T): T => ({ ...x, busy: [...(x.busy ?? []), ...(taken.get(x.id) ?? [])] });

  return input.line.map((waiting) => {
    const [offer] = availableTimes({
      timeZone, now, fromDate: date, toDate: date, leadMinutes: 0, horizonDays: 0, slotStepMinutes: 5, service: waiting.service,
      people: input.people.filter((p) => !waiting.preferred || p.id === waiting.preferred).map(withTaken),
      resources: (input.resources ?? []).map(withTaken),
    });
    const choice = offer?.choices[0];
    if (!offer || !choice) return { id: waiting.id, personId: null, start: null, allocations: [] };
    for (const a of choice.allocations) taken.set(a.subjectId, [...(taken.get(a.subjectId) ?? []), a]);
    return { id: waiting.id, personId: choice.personId, start: offer.start, allocations: choice.allocations };
  });
}

/** Every part moves by the same amount; the person's parts can change hands. */
export const moveSlots = (slots: readonly Allocation[], { by, from, to }: { by: number; from: string; to: string }): Allocation[] =>
  slots.map((s) => ({ subjectId: s.subjectId === from ? to : s.subjectId, start: s.start + by, end: s.end + by }));

/** Changes when a booking finishes. Null if that would swallow its last part. */
export function resizeSlots(slots: readonly Allocation[], end: number): Allocation[] | null {
  const last = Math.max(...slots.map((s) => s.end));
  const out = slots.map((s) => (s.end === last ? { ...s, end } : { ...s }));
  return out.some((s) => s.end - s.start < 5 * MINUTE) ? null : out;
}
