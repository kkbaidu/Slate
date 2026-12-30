/** Rules for the customer's side: several services in one visit, phone numbers, calendar files. */
import { parsePhoneNumberFromString } from 'libphonenumber-js';
import { total } from './money.ts';
import type { Quote } from './pricing.ts';

/** Back-to-back services with one person, as one visit. The outer buffers stay; inner ones are dropped. */
export function combine(quotes: readonly Quote[]): Quote {
  const [first] = quotes;
  const last = quotes.at(-1);
  if (!first || !last) throw new RangeError('Pick at least one service.');
  return {
    items: quotes.flatMap((q) => q.items),
    price: total(quotes.map((q) => q.price)),
    deposit: total(quotes.map((q) => q.deposit)),
    service: {
      steps: quotes.flatMap((q) => q.service.steps),
      bufferBefore: first.service.bufferBefore,
      bufferAfter: last.service.bufferAfter,
    },
  };
}

/** "024 123 4567" or "+233241234567" as +233241234567. Null if it is not a real number. */
export function normalisePhone(text: string): string | null {
  const parsed = parsePhoneNumberFromString(text, 'GH');
  return parsed?.isValid() ? parsed.number : null;
}

/** Free to move until this many hours before. Cancelling stays open until the start. */
export const canMove = (startsAt: number, now: number, noticeHours: number): boolean => startsAt - now >= noticeHours * 3_600_000;

export interface CalendarEvent {
  id: string;
  start: number;
  end: number;
  title: string;
  location?: string;
}

const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, '');
/** RFC 5545 text: escape, then no raw line breaks, so typed names cannot add fields. */
const escape = (s: string) => s.replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/[;,]/g, '\\$&');

export function calendarFile(event: CalendarEvent, now: number): string {
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Slate//Booking//EN', 'BEGIN:VEVENT',
    `UID:${event.id}@slate`, `DTSTAMP:${stamp(now)}`, `DTSTART:${stamp(event.start)}`, `DTEND:${stamp(event.end)}`,
    `SUMMARY:${escape(event.title)}`, ...(event.location ? [`LOCATION:${escape(event.location)}`] : []),
    'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n');
}
