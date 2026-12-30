import { paystack, type Paystack, type Storage } from '@slate/adapters';
import { asBusiness } from '@slate/db';
import { can, needsSecondFactor } from '@slate/domain';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type pg from 'pg';
import { z } from 'zod';
import type { Auth } from './auth.ts';
import { clientsApi } from './clients.ts';
import { dayApi } from './day.ts';
import { guard } from './guard.ts';
import { moneyApi, moneyService, webhookApi } from './money.ts';
import { reportsApi } from './reports.ts';
import { noteBox } from './notes.ts';
import { publicApi } from './public.ts';
import { setupApi } from './setup.ts';

export { makeAuth } from './auth.ts';

export interface Deps {
  auth: Auth;
  /** Logs in as slate_app. */
  app: pg.Pool;
  /** Logs in as slate_auth. */
  signIn: pg.Pool;
  /** Where the browser sees the app. */
  origin: string;
  storage: Storage;
  /** 32 bytes. Client notes are unreadable without it. */
  notesKey: Buffer;
  clock?: () => Date;
  pay?: Paystack;
  /** Whether texts can be sent, so the customer pages promise only what will happen. */
  texts?: boolean;
  payEmailDomain?: string;
  allowLiveKeys?: boolean;
}

export function createApp({
  auth, app: db, signIn, origin, storage, notesKey, clock = () => new Date(), pay = paystack(), texts = false,
  payEmailDomain = 'customers.invalid', allowLiveKeys = false,
}: Deps) {
  const box = noteBox(notesKey);
  const money = moneyService({ app: db, box, pay, clock, emailDomain: payEmailDomain });
  const checks = guard(auth, signIn, origin);
  const { member, needs } = checks;

  const api = new Hono().basePath('/api');

  api.use('*', async (c, next) => {
    await next();
    const photo = c.req.path.startsWith('/api/photos/') && c.res.status === 200;
    c.header('Cache-Control', photo ? 'public, max-age=31536000, immutable' : 'no-store');
  });
  // Nothing anyone sends is large, except a photo, which has its own limit.
  const small = bodyLimit({ maxSize: 65_536, onError: (c) => c.json({ error: 'too_big' }, 413) });
  api.use('*', (c, next) => (c.req.path === '/api/setup/photos' ? next() : small(c, next)));
  api.on(['GET', 'POST'], '/auth/*', (c) => auth.handler(c.req.raw));
  api.route('/public', publicApi({ app: db, clock, money, origin, texts }));
  api.route('/webhooks', webhookApi({ app: db, money, clock }));
  api.route('/money', moneyApi({ money, guard: checks, box, origin, allowLiveKeys, texts, clock }));
  api.route('/reports', reportsApi({ app: db, guard: checks, clock }));
  api.route('/setup', setupApi({ app: db, storage, guard: checks }));
  api.route('/day', dayApi({ app: db, guard: checks, clock, money }));
  api.route('/clients', clientsApi({ app: db, guard: checks, notes: box }));

  // Shop photos are public. Names are random and never reused.
  api.get('/photos/:owner/:file', async (c) => {
    const photo = await storage.get(`${c.req.param('owner')}/${c.req.param('file')}`);
    if (!photo) return c.json({ error: 'not_found' }, 404);
    return c.body(photo.bytes, 200, { 'Content-Type': photo.type, 'X-Content-Type-Options': 'nosniff' });
  });

  api.get('/me', async (c) => {
    const who = await member(c.req.raw.headers);
    if (who === 'signed_out') return c.json({ error: 'signed_out' }, 401);
    if (who === 'no_business') return c.json({ error: 'not_allowed' }, 403);
    const business = await asBusiness(db, who.businessId, async (q) =>
      (await q.query('SELECT name, slug, published FROM business')).rows[0] as { name: string; slug: string; published: boolean });
    return c.json({
      name: who.name,
      role: who.role,
      business: business.name,
      slug: business.slug,
      published: business.published,
      secondFactor: who.secondFactor,
      secondFactorRequired: needsSecondFactor(who.role) && !who.secondFactor,
    });
  });

  /** One day in the branch's own time. Staff get their own column and no phone numbers. */
  api.get('/diary', needs('diary.own'), async (c) => {
    const date = z.iso.date().safeParse(c.req.query('date'));
    if (!date.success) return c.json({ error: 'bad_date' }, 400);
    const { businessId, role, subjectId } = c.var.member;
    const onlyOwn = !can(role, 'diary.all');
    const bookings = await asBusiness(db, businessId, async (q) =>
      (await q.query(
        `SELECT b.id, b.status, b.override, a.subject_id AS "subjectId", s.name AS person,
                lower(a.during) AS starts, upper(a.during) AS ends, c.id AS "clientId", coalesce(b.client_name, c.name) AS client,
                CASE WHEN $3 THEN c.phone END AS phone
           FROM allocation a
           JOIN booking b ON b.id = a.booking_id
           JOIN subject s ON s.id = a.subject_id AND s.kind = 'staff'
           JOIN branch br ON br.id = b.branch_id
           LEFT JOIN client c ON c.id = b.client_id
          WHERE a.active AND NOT (b.status = 'held' AND coalesce(b.hold_expires_at <= now(), false))
            AND a.during && tstzrange(($1::date)::timestamp AT TIME ZONE br.time_zone, ($1::date + 1)::timestamp AT TIME ZONE br.time_zone)
            AND ($2::uuid IS NULL OR a.subject_id = $2)
          ORDER BY lower(a.during), s.name`,
        // A staff account with no column of its own sees nothing, never everything.
        [date.data, onlyOwn ? (subjectId ?? '00000000-0000-0000-0000-000000000000') : null, can(role, 'client.contact')],
      )).rows);
    return c.json({ bookings });
  });

  api.onError((error, c) => {
    console.error(error);
    return c.json({ error: 'server_error' }, 500);
  });

  return api;
}
