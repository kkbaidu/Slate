/** What customers are texted, and when (plan section 10). */
import { addDays, hoursToRange, localParts } from './time.ts';

export type MessageKind = 'booked' | 'moved' | 'cancelled' | 'day_before' | 'two_hours' | 'queue_next';

const GSM = '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
const TWICE = '^{}\\[~]|€\f';

/** How many texts the network will charge for. */
export function segments(text: string): number {
  const chars = [...text];
  if (chars.every((c) => GSM.includes(c) || TWICE.includes(c))) {
    const units = chars.reduce((n, c) => n + (TWICE.includes(c) ? 2 : 1), 0);
    return units <= 160 ? 1 : Math.ceil(units / 153);
  }
  return text.length <= 70 ? 1 : Math.ceil(text.length / 67);
}

/** Curly punctuation and accents the SMS alphabet lacks would triple the price. */
const plain = (text: string) =>
  [...text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/₵/g, 'S')]
    .map((c) => (GSM.includes(c) ? c : c.normalize('NFD').replace(/\p{M}/gu, '')))
    .filter((c) => [...c].every((x) => GSM.includes(x)))
    .join('');

const SHOP_LENGTH = 30;

export function messageText(kind: MessageKind, about: { shop: string; start: number; timeZone: string; link?: string }): string {
  const shop = plain(about.shop).slice(0, SHOP_LENGTH).trim();
  const day = new Intl.DateTimeFormat('en-GB', { timeZone: about.timeZone, weekday: 'short', day: 'numeric', month: 'short' })
    .format(about.start).replace(',', '');
  const { time } = localParts(about.start, about.timeZone);
  const when = `${day} at ${time}`;
  const text = {
    booked: `you are booked for ${when}.`,
    moved: `your booking is now ${when}.`,
    cancelled: `your booking for ${when} is cancelled.`,
    day_before: `see you ${when}. Call us if you cannot come.`,
    two_hours: `see you today at ${time}.`,
    queue_next: 'you are nearly up. Please come to the shop now.',
  }[kind];
  const whole = `${shop}: ${text}`;
  const linked = about.link ? `${whole} ${about.link}` : whole;
  return segments(linked) === 1 ? linked : whole;
}

const QUIET_FROM = '21:00';
const QUIET_TO = '07:00';

const clockOn = (date: string, time: string, timeZone: string) => hoursToRange(date, { from: '00:00', to: time }, timeZone)!.end;

/** The first moment from `at` that is not night in the shop. */
export function sendableAt(at: number, timeZone: string): number {
  const { date, time } = localParts(at, timeZone);
  if (time < QUIET_TO) return clockOn(date, QUIET_TO, timeZone);
  if (time >= QUIET_FROM) return clockOn(addDays(date, 1), QUIET_TO, timeZone);
  return at;
}

const HOUR = 3_600_000;

/** When a reminder is due, or null when it would be pointless. */
export function reminderAt(kind: 'day_before' | 'two_hours', start: number, bookedAt: number, timeZone: string): number | null {
  let due = start - (kind === 'day_before' ? 24 : 2) * HOUR;
  if (kind === 'day_before') {
    const { date, time } = localParts(due, timeZone);
    // Early, not late: the evening before the night it would have fallen in.
    if (time >= QUIET_FROM) due = clockOn(date, '20:00', timeZone);
    else if (time < QUIET_TO) due = clockOn(addDays(date, -1), '20:00', timeZone);
  } else {
    due = sendableAt(due, timeZone);
    if (due > start - HOUR / 2) return null;
  }
  return due > bookedAt ? due : null;
}
