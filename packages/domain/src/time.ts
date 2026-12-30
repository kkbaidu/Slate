import { Temporal } from 'temporal-polyfill';
import type { Range } from './range.ts';

/** Local wall-clock hours, "HH:MM". "24:00" means the end of the day. */
export interface LocalHours {
  from: string;
  to: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

function minutesOfDay(hhmm: string): number {
  const m = /^(\d\d):(\d\d)$/.exec(hhmm);
  const value = m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
  if (!(value >= 0 && value <= 1440 && Number(m![2]) < 60)) throw new RangeError(`Bad time: ${hhmm}`);
  return value;
}

/**
 * Wall-clock time on a date to an instant.
 * When the clocks change a wall time can be missing or happen twice.
 */
export function toInstant(date: string, minutes: number, timeZone: string, pick: 'earlier' | 'later'): number {
  const day = Temporal.PlainDate.from(date).add({ days: Math.floor(minutes / 1440) });
  const m = minutes % 1440;
  return Temporal.PlainDateTime.from(`${day.toString()}T${pad(Math.floor(m / 60))}:${pad(m % 60)}`)
    .toZonedDateTime(timeZone, { disambiguation: pick }).epochMilliseconds;
}

/**
 * Opens at the later reading and closes at the earlier one, so a time is never
 * offered outside the hours on the clock, whichever way the clocks move.
 */
export function hoursToRange(date: string, hours: LocalHours, timeZone: string): Range | null {
  const from = minutesOfDay(hours.from);
  const to = minutesOfDay(hours.to);
  if (to <= from) throw new RangeError(`Hours must end after they start (${hours.from}–${hours.to}).`);
  const start = toInstant(date, from, timeZone, 'later');
  const end = toInstant(date, to, timeZone, 'earlier');
  return start < end ? { start, end } : null;
}

export const dayRange = (date: string, timeZone: string): Range => ({
  start: Temporal.PlainDate.from(date).toZonedDateTime(timeZone).epochMilliseconds,
  end: Temporal.PlainDate.from(date).add({ days: 1 }).toZonedDateTime(timeZone).epochMilliseconds,
});

export function localParts(instant: number, timeZone: string) {
  const z = Temporal.Instant.fromEpochMilliseconds(instant).toZonedDateTimeISO(timeZone);
  return {
    date: z.toPlainDate().toString(),
    minutes: z.hour * 60 + z.minute,
    time: `${pad(z.hour)}:${pad(z.minute)}`,
    offset: z.offset,
    /** 1 = Monday … 7 = Sunday */
    weekday: z.dayOfWeek,
  };
}

export const weekdayOf = (date: string): number => Temporal.PlainDate.from(date).dayOfWeek;
export const addDays = (date: string, days: number): string => Temporal.PlainDate.from(date).add({ days }).toString();
