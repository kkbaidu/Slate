import { MINUTE, merge, type Range } from './range.ts';

/**
 * busy and cleanup need the person. processing frees the person
 * (colour developing) but may keep the chair.
 */
export interface Step {
  kind: 'busy' | 'processing' | 'cleanup';
  minutes: number;
  /** Resource types held during this step, e.g. ["chair"]. */
  resources?: readonly string[];
}

export interface Service {
  steps: readonly Step[];
  /** Person time kept free before and after, e.g. to set up. */
  bufferBefore?: number;
  bufferAfter?: number;
}

export interface ServicePlan {
  /** Whole footprint, buffers included, relative to the client's start time. */
  span: Range;
  /** What the client sees: first step to last step. */
  visit: Range;
  person: Range[];
  resources: Map<string, Range[]>;
}

/** Turns a service into the ranges it needs, for a client arriving at `start`. */
export function planService(service: Service, start: number): ServicePlan {
  const { steps, bufferBefore = 0, bufferAfter = 0 } = service;
  if (steps.length === 0) throw new RangeError('A service needs at least one step.');
  for (const minutes of [...steps.map((s) => s.minutes), bufferBefore, bufferAfter]) {
    if (!Number.isInteger(minutes) || minutes < 0) throw new RangeError(`Bad duration: ${minutes}`);
  }
  if (steps.some((s) => s.minutes === 0)) throw new RangeError('A step cannot be empty.');

  const person: Range[] = [];
  const resources = new Map<string, Range[]>();
  const hold = (type: string, r: Range) => resources.set(type, [...(resources.get(type) ?? []), r]);

  let at = start;
  steps.forEach((step, i) => {
    const range = { start: at, end: at + step.minutes * MINUTE };
    at = range.end;
    // A buffer belongs to the step next to it, so it keeps that step's chair too.
    const before = i === 0 ? bufferBefore * MINUTE : 0;
    const after = i === steps.length - 1 ? bufferAfter * MINUTE : 0;
    if (before) person.push({ start: range.start - before, end: range.start });
    if (step.kind !== 'processing') person.push(range);
    if (after) person.push({ start: range.end, end: range.end + after });
    for (const type of step.resources ?? []) hold(type, { start: range.start - before, end: range.end + after });
  });

  for (const [type, ranges] of resources) resources.set(type, merge(ranges));
  return {
    span: { start: start - bufferBefore * MINUTE, end: at + bufferAfter * MINUTE },
    visit: { start, end: at },
    person: merge(person),
    resources,
  };
}

export interface Allocation extends Range {
  subjectId: string;
}

/** The rows to store: who and what is busy, and when. */
export function allocationsFor(
  plan: ServicePlan,
  personId: string,
  resourceIds: ReadonlyMap<string, string>,
): Allocation[] {
  const out = plan.person.map((r) => ({ subjectId: personId, ...r }));
  for (const [type, ranges] of plan.resources) {
    const subjectId = resourceIds.get(type);
    if (!subjectId) throw new Error(`No ${type} chosen.`);
    out.push(...ranges.map((r) => ({ subjectId, ...r })));
  }
  return out;
}
