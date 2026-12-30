import { percentOf, total, whole } from './money.ts';
import type { Service, Step } from './service.ts';

export type DepositRule = { kind: 'none' } | { kind: 'fixed'; pesewas: number } | { kind: 'percent'; bps: number };

export interface PricedService {
  id: string;
  name: string;
  price: number;
  steps: readonly Step[];
  deposit: DepositRule;
  bufferBefore?: number;
  bufferAfter?: number;
}

export interface AddOn {
  name: string;
  price: number;
  /** Person time added to the service. */
  minutes: number;
}

/** What one person charges or takes, when it differs from the service's own figures. */
export interface StaffOverride {
  price?: number;
  /** Added to (or taken from) the last step. */
  extraMinutes?: number;
}

export interface Quote {
  /** Copied onto the booking, so a later price change does not rewrite history. */
  items: { name: string; price: number; minutes: number }[];
  price: number;
  deposit: number;
  service: Service;
}

const minutesOf = (steps: readonly Step[]) => steps.reduce((t, s) => t + s.minutes, 0);

/** The server's price and duration for a service with add-ons, for one person. */
export function quote(service: PricedService, addOns: readonly AddOn[] = [], override: StaffOverride = {}): Quote {
  const price = whole(override.price ?? service.price, 'price');
  const last = service.steps.at(-1);
  if (!last) throw new RangeError('A service needs at least one step.');

  const extra = override.extraMinutes ?? 0;
  const lastMinutes = last.minutes + extra;
  if (lastMinutes <= 0) throw new RangeError('The override leaves the last step with no time.');
  const added = addOns.reduce((t, a) => t + whole(a.minutes, 'minutes'), 0);

  // Add-ons are work for the person, after the last step, keeping its chair.
  const steps: Step[] = [...service.steps.slice(0, -1), { ...last, minutes: lastMinutes }];
  if (added) steps.push({ kind: 'busy', minutes: added, resources: last.resources });

  const items = [
    { name: service.name, price, minutes: minutesOf(service.steps) + extra },
    ...addOns.map((a) => ({ name: a.name, price: whole(a.price, 'price'), minutes: a.minutes })),
  ];
  const sum = total(items.map((i) => i.price));
  const rule = service.deposit;
  const asked = rule.kind === 'fixed' ? whole(rule.pesewas, 'deposit') : rule.kind === 'percent' ? percentOf(sum, rule.bps) : 0;

  return {
    items,
    price: sum,
    deposit: Math.min(asked, sum),
    service: { steps, bufferBefore: service.bufferBefore, bufferAfter: service.bufferAfter },
  };
}

/** Whether a customer cancelling now gets the deposit back, under the rule they were shown. */
export const refundable = (startsAt: number, now: number, noticeHours: number): boolean =>
  startsAt - now >= whole(noticeHours, 'notice') * 3_600_000;
