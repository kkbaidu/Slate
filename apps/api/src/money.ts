/**
 * Deposits (plan section 9). The money goes to the shop's own Paystack account or MoMo number, never
 * through us. A deposit is paid only when Paystack's verify call says so, or staff confirm a transfer.
 */
import { signedByPaystack, type Paystack } from '@slate/adapters';
import { asBusiness, bookingService, publishedBusiness, type AlsoWrite } from '@slate/db';
import { normalisePhone, refundable } from '@slate/domain';
import { randomInt, randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type pg from 'pg';
import { z } from 'zod';
import type { Env, Guard } from './guard.ts';
import type { NoteBox } from './notes.ts';

/** How long a time is kept while the customer pays. MoMo by hand needs staff to see it. */
const PAY_MINUTES = { paystack: 20, momo: 180 } as const;

export type Method = keyof typeof PAY_MINUTES;

export interface MoneyDeps {
  app: pg.Pool;
  box: NoteBox;
  pay: Paystack;
  clock: () => Date;
  /** Paystack wants an email for every charge and we ask customers for none. */
  emailDomain: string;
}

interface Account { secretKey: string | null; signingSecret: string | null; keyHint: string | null; momoNumber: string | null; momoName: string | null }

export interface Payment {
  id: string; bookingId: string; reference: string; method: Method; amount: number;
  status: 'pending' | 'paid' | 'refund_due' | 'refunding' | 'refunded'; checkoutUrl: string | null;
}

const PAYMENT = `SELECT id, booking_id AS "bookingId", reference, method, amount_pesewas AS amount, status, checkout_url AS "checkoutUrl" FROM payment`;

/** Short enough to type into a MoMo reference, without letters that look like digits. */
const code = () => `S${Array.from({ length: 7 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[randomInt(31)]).join('')}`;

export function moneyService({ app: db, box, pay, clock, emailDomain }: MoneyDeps) {
  const run = <T>(businessId: string, work: (c: pg.PoolClient) => Promise<T>) => asBusiness(db, businessId, work);
  const rows = <T>(businessId: string, sql: string, values: unknown[] = []) =>
    run(businessId, async (q) => (await q.query(sql, values)).rows as T[]);

  async function account(businessId: string) {
    const [found] = await rows<Account>(businessId,
      `SELECT secret_key AS "secretKey", signing_secret AS "signingSecret", key_hint AS "keyHint",
              momo_number AS "momoNumber", momo_name AS "momoName" FROM payment_account`);
    if (!found) return null;
    const open = (sealed: string | null) => (sealed ? box.open(sealed, businessId) : null);
    return { ...found, secretKey: open(found.secretKey), signingSecret: open(found.signingSecret) };
  }

  /** How this shop takes a deposit now, or null when it cannot. */
  async function method(businessId: string): Promise<Method | null> {
    const found = await account(businessId);
    return found?.secretKey ? 'paystack' : found?.momoNumber ? 'momo' : null;
  }

  const byBooking = async (businessId: string, bookingId: string) =>
    (await rows<Payment>(businessId, `${PAYMENT} WHERE booking_id = $1`, [bookingId]))[0] ?? null;

  /** Written with the booking's move to awaiting_deposit, so neither exists without the other. */
  const owe = (how: Method, amount: number): AlsoWrite => async (c, bookingId) => {
    await c.query(
      `INSERT INTO payment (business_id, booking_id, reference, method, amount_pesewas)
       VALUES (current_business(), $1, $2, $3, $4) ON CONFLICT (business_id, booking_id) DO NOTHING`,
      [bookingId, how === 'momo' ? code() : `slate_${randomUUID()}`, how, amount]);
  };

  /** Paystack's payment page for this booking, made once. Null if Paystack cannot be reached. */
  async function checkout(businessId: string, bookingId: string, returnTo: string): Promise<string | null> {
    const payment = await byBooking(businessId, bookingId);
    if (!payment || payment.method !== 'paystack' || payment.status !== 'pending') return null;
    if (payment.checkoutUrl) return payment.checkoutUrl;
    const key = (await account(businessId))?.secretKey;
    if (!key) return null;
    try {
      const { url } = await pay.initialize(key, {
        amount: payment.amount, reference: payment.reference, email: `${payment.reference}@${emailDomain}`, callbackUrl: returnTo,
      });
      await rows(businessId, 'UPDATE payment SET checkout_url = $2 WHERE id = $1', [payment.id, url]);
      return url;
    } catch (error) {
      console.error((error as Error).message);
      return null;
    }
  }

  /** Sends money back. Claims the row first, so two callers cannot both refund. */
  async function refund(businessId: string, paymentId: string, from: Payment['status'][] = ['paid']) {
    const [claimed] = await rows<{ reference: string; method: Method }>(businessId,
      `UPDATE payment SET status = CASE method WHEN 'paystack' THEN 'refunding' ELSE 'refund_due' END,
              paid_at = coalesce(paid_at, $3) WHERE id = $1 AND status = ANY($2) RETURNING reference, method`,
      [paymentId, from, clock()]);
    if (!claimed || claimed.method !== 'paystack') return;
    try {
      const key = (await account(businessId))?.secretKey;
      if (!key) throw new Error('No Paystack key to refund with.');
      await pay.refund(key, claimed.reference);
    } catch (error) {
      console.error((error as Error).message);
      await rows(businessId, `UPDATE payment SET status = 'refund_due' WHERE id = $1 AND status = 'refunding'`, [paymentId]);
    }
  }

  /**
   * The money is in. Confirm the booking; if its time has gone to someone else, give the money back.
   * Safe to call any number of times, in any order.
   */
  async function received(businessId: string, payment: Payment, actor: string): Promise<'confirmed' | 'refunded' | 'kept'> {
    const markPaid: AlsoWrite = async (c) => {
      await c.query(`UPDATE payment SET status = 'paid', paid_at = $2, confirmed_by = $3 WHERE id = $1 AND status = 'pending'`,
        [payment.id, clock(), actor.startsWith('paystack') ? null : actor]);
    };
    const result = await bookingService(db, businessId, clock).confirm(payment.bookingId, actor, markPaid);
    if (result.ok) {
      await run(businessId, (c) => markPaid(c, payment.bookingId));
      return 'confirmed';
    }
    const [booking] = await rows<{ status: string }>(businessId, 'SELECT status FROM booking WHERE id = $1', [payment.bookingId]);
    if (booking && ['arrived', 'in_service', 'completed', 'no_show'].includes(booking.status)) {
      await run(businessId, (c) => markPaid(c, payment.bookingId));
      return 'kept';
    }
    await refund(businessId, payment.id, ['pending']);
    return 'refunded';
  }

  /** Asks Paystack about a payment we are still waiting for. */
  async function check(businessId: string, reference: string) {
    const [payment] = await rows<Payment>(businessId, `${PAYMENT} WHERE reference = $1`, [reference]);
    if (!payment || payment.method !== 'paystack' || payment.status !== 'pending') return;
    const key = (await account(businessId))?.secretKey;
    if (!key) return;
    const paid = await pay.verify(key, reference);
    if (paid.status !== 'success' || paid.currency !== 'GHS' || paid.amount < payment.amount) return;
    await received(businessId, payment, 'paystack');
  }

  /** A customer who cancels in time gets the deposit back; the shop cancelling always gives it back. */
  async function cancelled(businessId: string, bookingId: string, by: 'customer' | 'shop') {
    const payment = await byBooking(businessId, bookingId);
    if (payment?.status !== 'paid') return;
    if (by === 'customer') {
      const [b] = await rows<{ start: Date; notice: number | null }>(businessId,
        `SELECT min(lower(a.during)) AS start, b.cancel_notice_hours AS notice
           FROM booking b JOIN allocation a ON a.booking_id = b.id WHERE b.id = $1 GROUP BY b.id`, [bookingId]);
      if (!b || !refundable(b.start.getTime(), clock().getTime(), b.notice ?? 0)) return;
    }
    await refund(businessId, payment.id);
  }

  return { account, method, byBooking, owe, checkout, refund, received, check, cancelled, rows, run };
}
export type Money = ReturnType<typeof moneyService>;

/** Paystack's calls to us. One address per shop, because each shop has its own account. */
export function webhookApi({ app: db, money, clock }: { app: pg.Pool; money: Money; clock: () => Date }) {
  const api = new Hono();
  api.post('/paystack/:slug', bodyLimit({ maxSize: 65_536 }), async (c) => {
    const slug = c.req.param('slug');
    const businessId = /^[a-z0-9-]{2,60}$/.test(slug) ? await publishedBusiness(db, slug) : undefined;
    const account = businessId ? await money.account(businessId) : null;
    if (!businessId || !account?.secretKey) return c.json({ error: 'not_found' }, 404);
    const raw = await c.req.text();
    const keys = { secretKey: account.secretKey, signingSecret: account.signingSecret };
    if (!signedByPaystack(raw, (name) => c.req.header(name), keys, clock().getTime())) return c.json({ error: 'bad_signature' }, 401);
    const parsed = z.object({ event: z.string(), data: z.object({ reference: z.string().max(100) }) }).safeParse(JSON.parse(raw));
    // An error here makes Paystack send it again later.
    if (parsed.success && parsed.data.event === 'charge.success') await money.check(businessId, parsed.data.data.reference);
    return c.json({ ok: true });
  });
  api.onError((error, c) => {
    console.error(error.message);
    return c.json({ error: 'server_error' }, 500);
  });
  return api;
}

const Keys = z.object({
  secretKey: z.string().trim().regex(/^sk_(test|live)_[A-Za-z0-9]{10,100}$/).optional(),
  signingSecret: z.string().trim().regex(/^whsec_[A-Za-z0-9_-]{10,200}$/).optional(),
  removePaystack: z.boolean().default(false),
  momoNumber: z.string().trim().max(30).default(''),
  momoName: z.string().trim().max(60).default(''),
});
const Deposit = z.object({ kind: z.enum(['none', 'fixed', 'percent']), value: z.number().int().min(0).max(10_000_000) })
  .refine((d) => d.kind !== 'percent' || d.value <= 10_000, 'A share is at most all of it.');

/** The shop's own settings, and refunds that need a person. */
export function moneyApi({ money, guard: { needs }, box, origin, allowLiveKeys, texts, clock }: {
  money: Money; guard: Guard; box: NoteBox; origin: string; allowLiveKeys: boolean; texts: boolean; clock: () => Date;
}) {
  const api = new Hono<Env>();
  const audit = (c: pg.PoolClient, userId: string, action: string, data: object = {}) =>
    c.query('INSERT INTO audit_event (business_id, actor, action, data) VALUES (current_business(), $1, $2, $3)', [userId, action, JSON.stringify(data)]);

  api.get('/settings', needs('catalogue.manage'), async (c) => {
    const { businessId } = c.var.member;
    const account = await money.account(businessId);
    const [shop] = await money.rows<{ slug: string }>(businessId, 'SELECT slug FROM business');
    const services = await money.rows(businessId,
      `SELECT id, name, price_pesewas AS price, deposit_kind AS kind, deposit_value AS value FROM service WHERE active ORDER BY category, name`);
    return c.json({
      // The keys themselves never leave the server.
      paystackKey: account?.keyHint ?? null, signing: Boolean(account?.signingSecret),
      momoNumber: account?.momoNumber ?? '', momoName: account?.momoName ?? '',
      webhook: `${origin}/api/webhooks/paystack/${shop!.slug}`, services,
    });
  });

  api.put('/account', bodyLimit({ maxSize: 4096 }), needs('business.manage'), async (c) => {
    const parsed = Keys.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'bad_request', fields: parsed.error.issues.map((i) => i.path[0]) }, 400);
    const { secretKey, signingSecret, removePaystack, momoNumber, momoName } = parsed.data;
    if (secretKey?.startsWith('sk_live_') && !allowLiveKeys) return c.json({ error: 'live_key' }, 400);
    const { businessId, userId } = c.var.member;
    const seal = (value?: string) => (value ? box.seal(value, businessId) : null);
    await money.run(businessId, async (q) => {
      await q.query(
        `INSERT INTO payment_account AS p (business_id, secret_key, signing_secret, key_hint, momo_number, momo_name)
         VALUES (current_business(), $1, $2, $3, nullif($4, ''), nullif($5, ''))
         ON CONFLICT (business_id) DO UPDATE SET
           secret_key = CASE WHEN $6 THEN NULL ELSE coalesce(excluded.secret_key, p.secret_key) END,
           signing_secret = CASE WHEN $6 THEN NULL ELSE coalesce(excluded.signing_secret, p.signing_secret) END,
           key_hint = CASE WHEN $6 THEN NULL ELSE coalesce(excluded.key_hint, p.key_hint) END,
           momo_number = excluded.momo_number, momo_name = excluded.momo_name`,
        [seal(secretKey), seal(signingSecret), secretKey ? `${secretKey.slice(0, 8)}…${secretKey.slice(-4)}` : null, momoNumber, momoName, removePaystack]);
      await audit(q, userId, 'payment_account_saved', { keyChanged: Boolean(secretKey), removed: removePaystack });
    });
    return c.json({ ok: true });
  });

  api.put('/deposits/:id', bodyLimit({ maxSize: 1024 }), needs('catalogue.manage'), async (c) => {
    const id = z.uuid().safeParse(c.req.param('id'));
    const parsed = Deposit.safeParse(await c.req.json().catch(() => null));
    if (!id.success || !parsed.success) return c.json({ error: 'bad_request' }, 400);
    const { businessId, userId } = c.var.member;
    const found = await money.run(businessId, async (q) => {
      const { rowCount } = await q.query('UPDATE service SET deposit_kind = $2, deposit_value = $3 WHERE id = $1',
        [id.data, parsed.data.kind, parsed.data.kind === 'none' ? 0 : parsed.data.value]);
      if (rowCount) await audit(q, userId, 'deposit_saved', { serviceId: id.data });
      return rowCount;
    });
    return found ? c.json({ ok: true }) : c.json({ error: 'not_found' }, 404);
  });

  /** Written like any other text, so the same daily limits apply. */
  api.post('/test-text', bodyLimit({ maxSize: 1024 }), needs('business.manage'), async (c) => {
    const parsed = z.object({ phone: z.string().max(40) }).safeParse(await c.req.json().catch(() => null));
    const phone = parsed.success ? normalisePhone(parsed.data.phone) : null;
    if (!phone) return c.json({ error: 'bad_phone' }, 400);
    if (!texts) return c.json({ error: 'no_texts' }, 409);
    const { businessId, userId } = c.var.member;
    await money.run(businessId, async (q) => {
      await q.query(
        `INSERT INTO message (business_id, kind, to_phone, body, dedupe_key, send_after, segments)
         VALUES (current_business(), 'test', $1, $2, $3, $4, 1)`,
        [phone, 'This is a test text from Slate.', `test:${randomUUID()}`, clock()]);
      await audit(q, userId, 'test_text');
    });
    return c.json({ ok: true });
  });

  /** `retry` asks Paystack again; `done` records that the money went back by hand. */
  api.post('/refunds/:id/:what', needs('reports.view'), async (c) => {
    const id = z.uuid().safeParse(c.req.param('id'));
    const what = z.enum(['retry', 'done']).safeParse(c.req.param('what'));
    if (!id.success || !what.success) return c.json({ error: 'not_found' }, 404);
    const { businessId, userId } = c.var.member;
    if (what.data === 'retry') await money.refund(businessId, id.data, ['refund_due']);
    else {
      await money.run(businessId, async (q) => {
        const { rowCount } = await q.query(`UPDATE payment SET status = 'refunded' WHERE id = $1 AND status IN ('refund_due', 'refunding')`, [id.data]);
        if (rowCount) await audit(q, userId, 'refund_marked_done', { paymentId: id.data });
      });
    }
    return c.json({ ok: true });
  });

  return api;
}
