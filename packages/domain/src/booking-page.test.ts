import { describe, expect, it } from 'vitest';
import { calendarFile, canMove, combine, normalisePhone } from './booking-page.ts';
import { quote, type PricedService } from './pricing.ts';
import { planService } from './service.ts';

const service = (name: string, price: number, minutes: number, extra: Partial<PricedService> = {}): PricedService =>
  ({ id: name, name, price, steps: [{ kind: 'busy', minutes, resources: ['chair'] }], deposit: { kind: 'none' }, ...extra });

describe('several services in one visit', () => {
  it('adds price and time, keeping only the outer buffers', () => {
    const both = combine([
      quote(service('Cut', 6000, 45, { bufferBefore: 5, bufferAfter: 10 })),
      quote(service('Beard', 3000, 20, { bufferBefore: 7, bufferAfter: 3 })),
    ]);
    expect(both.price).toBe(9000);
    expect(both.items.map((i) => i.name)).toEqual(['Cut', 'Beard']);
    const plan = planService(both.service, 0);
    expect(plan.visit.end).toBe(65 * 60_000);
    expect(plan.span).toEqual({ start: -5 * 60_000, end: 68 * 60_000 });
  });
  it('refuses an empty basket', () => expect(() => combine([])).toThrow(RangeError));
});

describe('phone numbers', () => {
  it.each(['024 123 4567', '0241234567', '+233 24 123 4567'])('reads %s', (text) => expect(normalisePhone(text)).toBe('+233241234567'));
  it.each(['', '12345', 'call me', '024 123'])('refuses %s', (text) => expect(normalisePhone(text)).toBeNull());
});

describe('moving a booking', () => {
  const start = Date.parse('2027-01-04T12:00:00Z');
  it('is open up to the notice the customer was shown', () => {
    expect(canMove(start, start - 6 * 3_600_000, 6)).toBe(true);
    expect(canMove(start, start - 6 * 3_600_000 + 1, 6)).toBe(false);
  });
});

describe('calendar file', () => {
  const file = calendarFile(
    { id: 'abc', start: Date.parse('2027-01-04T09:30:00Z'), end: Date.parse('2027-01-04T10:15:00Z'), title: 'Cut; fade, at Shop', location: 'Osu\r\nATTENDEE:mailto:x@y.z' },
    Date.parse('2027-01-01T00:00:00Z'),
  );
  it('carries the times in UTC', () => {
    expect(file).toContain('DTSTART:20270104T093000Z\r\nDTEND:20270104T101500Z');
  });
  it('escapes text so it cannot add fields', () => {
    expect(file).toContain('SUMMARY:Cut\\; fade\\, at Shop');
    expect(file.split('\r\n').some((line) => line.startsWith('ATTENDEE'))).toBe(false);
  });
});
