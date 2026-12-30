/** `pnpm demo:booking`: 100 people tap the same time at once. Sample data, nothing is sent. */
import { randomUUID } from 'node:crypto';
import { Temporal } from 'temporal-polyfill';
import { availableTimes, type AvailabilityInput } from '../../domain/src/index.ts';
import { adminPool, bookingService, connect, localDatabase, prepareDatabase, startPostgres } from '../src/index.ts';

const stop = startPostgres();
await prepareDatabase('slate_demo', { recreate: true });
const admin = adminPool('slate_demo');
const pool = connect(localDatabase('slate_demo'), 'slate_app', undefined, 100);
try {
  const [business, branchId, kojo, chair] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  await admin.query(`INSERT INTO business (id, name, slug) VALUES ($1, 'Demo', 'demo')`, [business]);
  await admin.query(`INSERT INTO branch (id, business_id, name) VALUES ($1, $2, 'Osu')`, [branchId, business]);
  await admin.query(
    `INSERT INTO subject (id, business_id, branch_id, kind, name, resource_type)
     VALUES ($1, $3, $4, 'staff', 'Kojo', NULL), ($2, $3, $4, 'resource', 'Chair 1', 'chair')`,
    [kojo, chair, business, branchId],
  );

  let now = new Date('2027-01-03T09:00:00Z');
  const db = bookingService(pool, business, () => now);
  const ask = async (): Promise<AvailabilityInput> => {
    const busy = await db.busy([kojo, chair], Date.parse('2027-01-04T00:00:00Z'), Date.parse('2027-01-05T00:00:00Z'));
    return {
      timeZone: 'Africa/Accra', now: now.getTime(), fromDate: '2027-01-04', toDate: '2027-01-04',
      leadMinutes: 30, horizonDays: 14, slotStepMinutes: 15,
      service: { steps: [{ kind: 'busy', minutes: 45, resources: ['chair'] }] },
      people: [{ id: kojo, weekly: { 1: [{ from: '09:00', to: '12:00' }] }, busy: busy.filter((b) => b.subjectId === kojo) }],
      resources: [{ id: chair, type: 'chair', busy: busy.filter((b) => b.subjectId === chair) }],
    };
  };
  const show = async (label: string) => console.log(`${label.padEnd(34)} ${availableTimes(await ask()).map((o) => o.time).join(' ') || 'none'}`);
  const ten = availableTimes(await ask()).find((o) => o.time === '10:00')!.choices[0]!.allocations;
  const attempt = () => db.hold({ branchId, requestId: randomUUID(), slots: ten });

  await show('Free times on Monday:');
  const results = await Promise.all(Array.from({ length: 100 }, attempt));
  console.log(`\n100 people tap 10:00 at once:       ${results.filter((r) => r.ok).length} booked, ${results.filter((r) => !r.ok).length} told it was just taken`);
  await show('Free times now:');

  now = new Date(now.getTime() + 11 * 60_000);
  console.log('\nEleven minutes later, unpaid:');
  await show('The hold has lapsed:');
  const again = await Promise.all(Array.from({ length: 100 }, attempt));
  console.log(`100 more tap 10:00:                 ${again.filter((r) => r.ok).length} booked`);

  const first = results.find((r) => r.ok)!;
  const late = await db.confirm(first.bookingId, 'payment');
  console.log(`The first person's payment arrives: ${late.ok ? 'confirmed' : 'time is gone, so offer another or refund'}`);

  const walkIn = { branchId, slots: ten, actor: 'front desk' };
  const plain = await db.staffBook({ ...walkIn, requestId: randomUUID() });
  const squeezed = await db.staffBook({ ...walkIn, requestId: randomUUID(), override: true });
  console.log(`\nStaff book the same time:           ${plain.ok ? 'booked' : 'refused'}`);
  console.log(`Staff choose "squeeze in":          ${squeezed.ok ? 'booked, and recorded' : 'refused'}`);
} finally {
  await pool.end();
  await admin.end();
  stop();
}
