/**
 * The job worker: releases lapsed holds, writes the texts that are due and sends them. A text is
 * claimed before it is sent, so a crash or a retry can lose one but never sends it twice.
 */
import type { Sms } from '@slate/adapters';
import { asBusiness, bookingService } from '@slate/db';
import { messageText, reminderAt, segments, sendableAt, type MessageKind } from '@slate/domain';
import type pg from 'pg';
import { theLine } from './line.ts';
import { loadShop } from './shop.ts';

/** Texts cost the shop money: a ceiling a day for the shop, and for any one number. */
const SHOP_A_DAY = 200;
const PHONE_A_DAY = 6;
const HOUR = 3_600_000;

export interface JobDeps {
  app: pg.Pool;
  /** Only used to list the businesses: every one has at least one account. */
  signIn: pg.Pool;
  sms: Sms;
  clock: () => Date;
}

interface Write {
  kind: MessageKind; bookingId: string | null; phone: string; key: string; about: number | null; after: number;
  shop: string; timeZone: string;
}

const write = (q: pg.PoolClient, m: Write) => {
  const body = messageText(m.kind, { shop: m.shop, start: m.about ?? m.after, timeZone: m.timeZone });
  return q.query(
    `INSERT INTO message (business_id, booking_id, kind, to_phone, body, about_at, dedupe_key, send_after, segments)
     VALUES (current_business(), $1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (business_id, dedupe_key) DO NOTHING`,
    [m.bookingId, m.kind, m.phone, body, m.about === null ? null : new Date(m.about), m.key, new Date(m.after), segments(body)]);
};

/** What each booking looks like now, for those with a number to text. */
const BOOKING = `
  SELECT b.id, b.status, c.phone, s.name AS shop, br.time_zone AS "timeZone",
         (SELECT min(lower(during)) FROM allocation WHERE booking_id = b.id) AS start
    FROM booking b JOIN client c ON c.id = b.client_id JOIN business s ON s.id = b.business_id JOIN branch br ON br.id = b.branch_id`;

interface Row { id: string; status: string; phone: string; shop: string; timeZone: string; start: Date }

/** Booked, moved and cancelled, read from the booking history so no change can be forgotten. */
async function fromHistory(q: pg.PoolClient, now: number) {
  const { rows } = await q.query(
    `SELECT e.id AS event, e.kind AS what, e.actor, x.*,
            EXISTS (SELECT 1 FROM booking_event p WHERE p.booking_id = e.booking_id AND p.kind = 'confirmed' AND p.id < e.id) AS "wasBooked"
       FROM booking_event e JOIN (${BOOKING}) x ON x.id = e.booking_id
      WHERE e.kind IN ('confirmed', 'moved', 'cancelled') AND e.at > $1
        AND NOT EXISTS (SELECT 1 FROM message m WHERE m.dedupe_key = 'event:' || e.id)
      ORDER BY e.id`, [new Date(now - 24 * HOUR)]);
  for (const r of rows as (Row & { event: string; what: string; actor: string; wasBooked: boolean })[]) {
    const start = r.start.getTime();
    if (start <= now) continue;
    const kind = r.what === 'confirmed' ? 'booked' : (r.what as 'moved' | 'cancelled');
    if (kind === 'cancelled' ? r.status !== 'cancelled' || !r.wasBooked : r.status !== 'confirmed') continue;
    // The customer is awake when they did it. The shop's changes wait for morning, and a moment for an undo.
    const byThem = r.actor === 'customer' || r.actor.startsWith('paystack');
    const after = byThem ? now : sendableAt(kind === 'moved' ? now + 2 * 60_000 : now, r.timeZone);
    await write(q, { kind, bookingId: r.id, phone: r.phone, key: `event:${r.event}`, about: start, after, shop: r.shop, timeZone: r.timeZone });
  }
}

async function reminders(q: pg.PoolClient, now: number) {
  const { rows } = await q.query(
    `SELECT x.*, (SELECT max(at) FROM booking_event WHERE booking_id = x.id AND kind IN ('confirmed', 'moved')) AS since
       FROM (${BOOKING} WHERE b.status = 'confirmed') x WHERE x.start > $1 AND x.start < $2`,
    [new Date(now), new Date(now + 48 * HOUR)]);
  for (const r of rows as (Row & { since: Date | null })[]) {
    for (const kind of ['day_before', 'two_hours'] as const) {
      const start = r.start.getTime();
      const due = reminderAt(kind, start, r.since?.getTime() ?? now, r.timeZone);
      // Written only once due, so a moved booking leaves nothing stale behind.
      if (due === null || due > now) continue;
      await write(q, { kind, bookingId: r.id, phone: r.phone, key: `${kind}:${r.id}:${start}`, about: start, after: due, shop: r.shop, timeZone: r.timeZone });
    }
  }
}

/** The next person in the walk-in line is told to come. */
async function nearlyUp(deps: JobDeps, businessId: string) {
  const waiting = await asBusiness(deps.app, businessId, async (q) =>
    (await q.query(`SELECT 1 FROM queue_entry WHERE status = 'waiting' AND phone IS NOT NULL LIMIT 1`)).rowCount);
  if (!waiting) return;
  const now = deps.clock();
  const shop = await loadShop(deps.app, businessId);
  const soon = (await theLine(deps.app, shop, now)).slice(0, 2)
    .filter((e) => e.turn.start !== null && e.turn.start - now.getTime() <= 15 * 60_000);
  if (!soon.length) return;
  await asBusiness(deps.app, businessId, async (q) => {
    const { rows } = await q.query(`SELECT id, phone FROM queue_entry WHERE id = ANY($1) AND status = 'waiting' AND phone IS NOT NULL`, [soon.map((e) => e.id)]);
    for (const r of rows) {
      await write(q, {
        kind: 'queue_next', bookingId: null, phone: r.phone, key: `queue:${r.id}`, about: null, after: now.getTime(),
        shop: shop.name, timeZone: shop.branch.timeZone,
      });
    }
  });
}

interface Due { id: string; kind: string; bookingId: string | null; phone: string; body: string; about: Date | null; attempts: number }

/** Claims the due texts in one transaction, then sends them outside it. */
async function send({ app, sms, clock }: JobDeps, businessId: string) {
  const now = clock();
  const claimed = await asBusiness(app, businessId, async (q) => {
    const { rows } = await q.query(
      `SELECT id, kind, booking_id AS "bookingId", to_phone AS phone, body, about_at AS about, attempts FROM message
        WHERE status = 'pending' AND send_after <= $1 ORDER BY send_after, created_at LIMIT 20 FOR UPDATE SKIP LOCKED`, [now]);
    const out: Due[] = [];
    for (const m of rows as Due[]) {
      const stale = await q.query(
        `SELECT 1 FROM booking b WHERE b.id = $1 AND (
           CASE $2::text WHEN 'cancelled' THEN b.status <> 'cancelled' ELSE b.status <> 'confirmed'
             OR (SELECT min(lower(during)) FROM allocation WHERE booking_id = b.id) <> $3
             -- Moved and moved back: they were already told this time.
             OR ($2 = 'moved' AND $3 = (SELECT about_at FROM message WHERE booking_id = b.id AND status = 'sent'
                   AND kind IN ('booked', 'moved') ORDER BY sent_at DESC LIMIT 1)) END)`,
        [m.bookingId, m.kind, m.about]);
      const sent = (await q.query(
        `SELECT count(*)::int AS shop, count(*) FILTER (WHERE to_phone = $2)::int AS phone FROM message
          WHERE status IN ('sending', 'sent') AND send_after > $1`, [new Date(now.getTime() - 24 * HOUR), m.phone])).rows[0];
      const skip = stale.rowCount || sent.shop >= SHOP_A_DAY || sent.phone >= PHONE_A_DAY;
      if (sent.shop === SHOP_A_DAY) console.warn(`Daily text limit reached for business ${businessId}.`);
      await q.query(`UPDATE message SET status = $2, attempts = attempts + 1 WHERE id = $1`, [m.id, skip ? 'skipped' : 'sending']);
      if (!skip) out.push({ ...m, attempts: m.attempts + 1 });
    }
    return out;
  });

  for (const m of claimed) {
    try {
      const result = await sms.send(m.phone, m.body);
      await asBusiness(app, businessId, (q) => result.ok
        ? q.query(`UPDATE message SET status = 'sent', sent_at = $2, provider_ref = $3 WHERE id = $1`, [m.id, clock(), result.ref ?? null])
        : q.query(`UPDATE message SET status = $2, send_after = $3 WHERE id = $1`,
          [m.id, m.attempts < 3 ? 'pending' : 'failed', new Date(clock().getTime() + 5 * 60_000)]));
    } catch (error) {
      // It may have gone. Left as "sending": better a lost reminder than two.
      console.error('A text may not have been sent:', (error as Error).message);
    }
  }
}

export async function runJobs(deps: JobDeps) {
  const { rows } = await deps.signIn.query('SELECT DISTINCT business_id AS id FROM membership');
  for (const { id } of rows as { id: string }[]) {
    try {
      await bookingService(deps.app, id, deps.clock).sweepExpired();
      const now = deps.clock().getTime();
      await asBusiness(deps.app, id, async (q) => {
        await fromHistory(q, now);
        await reminders(q, now);
      });
      await nearlyUp(deps, id);
      await send(deps, id);
    } catch (error) {
      console.error(`Jobs failed for business ${id}:`, error);
    }
  }
}
