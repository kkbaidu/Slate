/** Section 8 of the plan. */
export const STATUSES = [
  'held', 'awaiting_deposit', 'confirmed', 'arrived', 'in_service', 'completed', 'expired', 'cancelled', 'no_show',
] as const;
export type Status = (typeof STATUSES)[number];

const NEXT: Record<Status, readonly Status[]> = {
  held: ['awaiting_deposit', 'confirmed', 'expired', 'cancelled'],
  awaiting_deposit: ['confirmed', 'expired', 'cancelled'],
  confirmed: ['arrived', 'cancelled', 'no_show'],
  arrived: ['in_service', 'cancelled'],
  in_service: ['completed'],
  completed: [],
  // A payment that arrives late may take the same time again.
  expired: ['confirmed'],
  cancelled: [],
  no_show: [],
};

export const canBecome = (from: Status, to: Status): boolean => NEXT[from].includes(to);

/** Which statuses a booking may be in to become `to`. */
export const allowedFrom = (to: Status): Status[] => STATUSES.filter((from) => canBecome(from, to));
