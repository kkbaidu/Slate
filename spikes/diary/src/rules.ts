/** Checks a move or stretch with the same rules package the server will use. */
import { MINUTE, overlaps, planService, type Range, type Service } from '@slate/domain';
import { CLOSE, OPEN, SERVICES, type Booking, type Staff } from './data.ts';

/** The booking's service, with any stretch added to its last step. */
export function serviceOf(b: Booking): Service {
  const { steps } = SERVICES[b.serviceId].service;
  const last = steps.at(-1)!;
  return { steps: [...steps.slice(0, -1), { ...last, minutes: last.minutes + b.extra }] };
}

export const minutesOf = (b: Booking): number => serviceOf(b).steps.reduce((t, s) => t + s.minutes, 0);

/** The shortest a booking can be stretched down to: its last step keeps 10 minutes. */
export const minExtra = (b: Booking): number => 10 - SERVICES[b.serviceId].service.steps.at(-1)!.minutes;

const personRanges = (b: Booking): Range[] => planService(serviceOf(b), b.start * MINUTE).person;

export type Refusal = { reason: string; canSqueeze: boolean };

/** Null if the booking may sit where it is. */
export function refusal(next: Booking, staff: readonly Staff[], bookings: readonly Booking[]): Refusal | null {
  const person = staff.find((s) => s.id === next.who)!;
  if (!person.can.includes(next.serviceId)) return { reason: `${person.name} does not do that service.`, canSqueeze: false };
  if (next.start < OPEN || next.start + minutesOf(next) > CLOSE) return { reason: 'That is outside opening hours.', canSqueeze: false };
  const need = personRanges(next);
  const clash = bookings.some(
    (b) => b.id !== next.id && b.day === next.day && b.who === next.who && b.status !== 'noshow' &&
      personRanges(b).some((r) => need.some((n) => overlaps(r, n))),
  );
  return clash ? { reason: `${person.name} is busy then.`, canSqueeze: true } : null;
}
