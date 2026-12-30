import { describe, expect, it } from 'vitest';
import { moveSlots, queueTimes, resizeSlots } from './shop-day.ts';

const at = (time: string) => Date.parse(`2027-01-04T${time}:00Z`); // a Monday
const haircut = { steps: [{ kind: 'busy' as const, minutes: 45, resources: ['chair'] }] };
const person = (id: string, busy: [string, string][] = []) => ({
  id, weekly: { 1: [{ from: '08:00', to: '17:00' }] }, busy: busy.map(([a, b]) => ({ start: at(a), end: at(b) })),
});
const chairs = [{ id: 'c1', type: 'chair' }, { id: 'c2', type: 'chair' }];
const line = (...ids: string[]) => ids.map((id) => ({ id, service: haircut }));
const wait = (input: Partial<Parameters<typeof queueTimes>[0]>) =>
  queueTimes({ timeZone: 'Africa/Accra', now: at('09:00'), people: [person('kojo'), person('yaw')], resources: chairs, line: [], ...input })
    .map((q) => [q.id, q.personId, q.start && new Date(q.start).toISOString().slice(11, 16)]);

describe('queue', () => {
  it('seats the line in order with whoever is free first', () => {
    expect(wait({ line: line('a', 'b', 'c') })).toEqual([['a', 'kojo', '09:00'], ['b', 'yaw', '09:00'], ['c', 'kojo', '09:45']]);
  });

  it('calls a free person free, between the five-minute marks', () => {
    expect(wait({ now: at('09:03'), line: line('a') })).toEqual([['a', 'kojo', '09:00']]);
  });

  it('never runs into a booking that is coming', () => {
    const people = [person('kojo', [['09:30', '10:15']])];
    expect(wait({ people, line: line('a') })).toEqual([['a', 'kojo', '10:15']]);
  });

  it('keeps someone waiting for the person they asked for', () => {
    const people = [person('kojo', [['09:00', '10:00']]), person('yaw')];
    expect(wait({ people, line: [{ id: 'a', service: haircut, preferred: 'kojo' }] })).toEqual([['a', 'kojo', '10:00']]);
  });

  it('waits for a chair', () => {
    expect(wait({ resources: [chairs[0]!], line: line('a', 'b') })).toEqual([['a', 'kojo', '09:00'], ['b', 'yaw', '09:45']]);
  });

  it('says when there is no time left today', () => {
    expect(wait({ now: at('16:30'), line: line('a') })).toEqual([['a', null, null]]);
  });
});

const slot = (subjectId: string, from: string, to: string) => ({ subjectId, start: at(from), end: at(to) });
const read = (slots: ReturnType<typeof slot>[]) => slots.map((s) => [s.subjectId, ...[s.start, s.end].map((t) => new Date(t).toISOString().slice(11, 16))]);
// Colour: apply, develop (chair only), rinse.
const colour = [slot('kojo', '10:00', '10:30'), slot('kojo', '11:00', '11:30'), slot('c1', '10:00', '11:30')];

describe('moving and stretching a booking', () => {
  it('moves every part together and hands it to another person', () => {
    expect(read(moveSlots(colour, { by: 60 * 60_000, from: 'kojo', to: 'yaw' })))
      .toEqual([['yaw', '11:00', '11:30'], ['yaw', '12:00', '12:30'], ['c1', '11:00', '12:30']]);
  });

  it('stretches only the last part and its chair', () => {
    expect(read(resizeSlots(colour, at('11:45'))!)).toEqual([['kojo', '10:00', '10:30'], ['kojo', '11:00', '11:45'], ['c1', '10:00', '11:45']]);
  });

  it('will not shrink past the start of the last part', () => {
    expect(resizeSlots(colour, at('11:00'))).toBeNull();
  });
});
