import { describe, expect, it } from 'vitest';
import { messageText, segments, sendableAt, reminderAt } from './messages.ts';

const at = (iso: string) => Date.parse(iso);
const ACCRA = 'Africa/Accra';

describe('text length', () => {
  it('counts plain texts in 160s, then 153s', () => {
    expect(segments('a'.repeat(160))).toBe(1);
    expect(segments('a'.repeat(161))).toBe(2);
    expect(segments('a'.repeat(307))).toBe(3);
  });
  it('counts anything outside the SMS alphabet, such as the cedi sign, in 70s', () => {
    expect(segments(`GH₵${'a'.repeat(67)}`)).toBe(1);
    expect(segments(`GH₵${'a'.repeat(68)}`)).toBe(2);
  });
  it('counts the extended characters twice', () => {
    expect(segments(`€${'a'.repeat(158)}`)).toBe(1);
    expect(segments(`€${'a'.repeat(159)}`)).toBe(2);
  });
});

describe('message wording', () => {
  const base = { shop: 'Ama’s Braids & Barbering Lounge of East Legon', start: at('2027-01-04T14:30:00Z'), timeZone: ACCRA };
  it('is always one plain segment, however long the shop name', () => {
    for (const kind of ['booked', 'moved', 'cancelled', 'day_before', 'two_hours', 'queue_next'] as const) {
      const text = messageText(kind, { ...base, link: undefined });
      expect(segments(text), text).toBe(1);
      expect(text).not.toContain('₵');
    }
  });
  it('gives the shop, day and time', () => {
    expect(messageText('booked', { ...base, shop: 'Fade House' })).toBe('Fade House: you are booked for Mon 4 Jan at 14:30.');
  });
});

describe('no messages at night', () => {
  it('holds a text until 07:00 in the shop’s own time', () => {
    expect(sendableAt(at('2027-01-04T22:00:00Z'), ACCRA)).toBe(at('2027-01-05T07:00:00Z'));
    expect(sendableAt(at('2027-01-04T03:00:00Z'), ACCRA)).toBe(at('2027-01-04T07:00:00Z'));
    expect(sendableAt(at('2027-01-04T12:00:00Z'), ACCRA)).toBe(at('2027-01-04T12:00:00Z'));
  });
});

describe('reminders', () => {
  const start = at('2027-01-06T14:00:00Z');
  const long = at('2027-01-01T12:00:00Z');
  it('go a day and two hours before', () => {
    expect(reminderAt('day_before', start, long, ACCRA)).toBe(at('2027-01-05T14:00:00Z'));
    expect(reminderAt('two_hours', start, long, ACCRA)).toBe(at('2027-01-06T12:00:00Z'));
  });
  it('are dropped when booked too late for them', () => {
    expect(reminderAt('day_before', start, at('2027-01-06T08:00:00Z'), ACCRA)).toBeNull();
    expect(reminderAt('two_hours', start, at('2027-01-06T13:00:00Z'), ACCRA)).toBeNull();
  });
  it('come the evening before rather than at night', () => {
    expect(reminderAt('day_before', at('2027-01-06T22:00:00Z'), long, ACCRA)).toBe(at('2027-01-05T20:00:00Z'));
    expect(reminderAt('day_before', at('2027-01-06T06:00:00Z'), long, ACCRA)).toBe(at('2027-01-04T20:00:00Z'));
  });
  it('for an early appointment wait for 07:00, or are dropped', () => {
    expect(reminderAt('two_hours', at('2027-01-06T08:00:00Z'), long, ACCRA)).toBe(at('2027-01-06T07:00:00Z'));
    expect(reminderAt('two_hours', at('2027-01-06T07:00:00Z'), long, ACCRA)).toBeNull();
  });
});
