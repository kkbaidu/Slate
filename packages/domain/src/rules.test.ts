import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  ROLES, STATUSES, allowedFrom, can, canBecome, formatCedis, needsSecondFactor, percentOf, quote, refundable, toPesewas, total,
  type Permission, type PricedService,
} from './index.ts';

const braids: PricedService = {
  id: 's', name: 'Knotless braids', price: 35000, deposit: { kind: 'fixed', pesewas: 10000 },
  steps: [{ kind: 'busy', minutes: 240, resources: ['chair'] }],
};

describe('money', () => {
  it('reads and writes cedis without floating point', () => {
    expect([toPesewas('20'), toPesewas('20.5'), toPesewas('0.05'), toPesewas('1.234'), toPesewas('-1'), toPesewas('')])
      .toEqual([2000, 2050, 5, null, null, null]);
    expect([formatCedis(6000), formatCedis(6050), formatCedis(123456705)]).toEqual(['GH₵60', 'GH₵60.50', 'GH₵1,234,567.05']);
    expect(() => formatCedis(1.5)).toThrow(RangeError);
    expect(() => total([1, -1])).toThrow(RangeError);
  });

  it('rounds a share half up and never past the whole', () => {
    expect([percentOf(5, 5000), percentOf(3, 5000), percentOf(10000, 1500)]).toEqual([3, 2, 1500]);
    fc.assert(fc.property(fc.nat(1e9), fc.integer({ min: 0, max: 10000 }), (amount, bps) => {
      const part = percentOf(amount, bps);
      expect(part).toBeLessThanOrEqual(amount);
      expect(Math.abs(part - (amount * bps) / 10000)).toBeLessThanOrEqual(0.5);
    }));
  });
});

describe('quotes', () => {
  it('uses one person’s price and time, and adds add-ons', () => {
    const q = quote(braids, [{ name: 'Beads', price: 2500, minutes: 20 }], { price: 40000, extraMinutes: -30 });
    expect(q.price).toBe(42500);
    expect(q.deposit).toBe(10000);
    expect(q.items).toEqual([
      { name: 'Knotless braids', price: 40000, minutes: 210 },
      { name: 'Beads', price: 2500, minutes: 20 },
    ]);
    expect(q.service.steps.map((s) => [s.minutes, s.resources])).toEqual([[210, ['chair']], [20, ['chair']]]);
  });

  it('never asks a deposit above the price, and takes a percentage of everything', () => {
    expect(quote({ ...braids, price: 5000 }).deposit).toBe(5000);
    expect(quote({ ...braids, deposit: { kind: 'percent', bps: 2000 } }, [{ name: 'x', price: 1000, minutes: 0 }]).deposit).toBe(7200);
    expect(quote({ ...braids, deposit: { kind: 'none' } }).deposit).toBe(0);
  });

  it('refuses an override that leaves no time', () => {
    expect(() => quote(braids, [], { extraMinutes: -240 })).toThrow(RangeError);
  });

  it('gives a refund only with enough notice', () => {
    const start = Date.UTC(2027, 0, 4, 12);
    expect(refundable(start, start - 6 * 3_600_000, 6)).toBe(true);
    expect(refundable(start, start - 6 * 3_600_000 + 1, 6)).toBe(false);
  });
});

describe('booking states', () => {
  it('follows the diagram and nothing else', () => {
    const allowed = STATUSES.flatMap((from) => STATUSES.filter((to) => canBecome(from, to)).map((to) => `${from}>${to}`));
    expect(allowed).toEqual([
      'held>awaiting_deposit', 'held>confirmed', 'held>expired', 'held>cancelled',
      'awaiting_deposit>confirmed', 'awaiting_deposit>expired', 'awaiting_deposit>cancelled',
      'confirmed>arrived', 'confirmed>cancelled', 'confirmed>no_show',
      'arrived>in_service', 'arrived>cancelled', 'in_service>completed', 'expired>confirmed',
    ]);
    expect(allowedFrom('no_show')).toEqual(['confirmed']);
  });
});

describe('roles', () => {
  it('matches this table exactly', () => {
    const table = Object.fromEntries(
      (['diary.own', 'diary.all', 'booking.manage', 'booking.override', 'client.contact', 'client.notes', 'catalogue.manage',
        'team.manage', 'reports.view', 'business.manage'] satisfies Permission[])
        .map((p) => [p, ROLES.filter((r) => can(r, p)).join(' ')]),
    );
    expect(table).toEqual({
      'diary.own': 'owner manager front_desk staff',
      'diary.all': 'owner manager front_desk',
      'booking.manage': 'owner manager front_desk',
      'booking.override': 'owner manager front_desk',
      'client.contact': 'owner manager front_desk',
      'client.notes': 'owner manager front_desk',
      'catalogue.manage': 'owner manager',
      'team.manage': 'owner manager',
      'reports.view': 'owner manager',
      'business.manage': 'owner',
    });
    expect(ROLES.filter(needsSecondFactor)).toEqual(['owner']);
  });
});
