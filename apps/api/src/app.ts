import { asBusiness } from '@slate/db';
import { can, needsSecondFactor, type Permission, type Role } from '@slate/domain';
import { Hono } from 'hono';
import { createMiddleware } from 'hono/factory';
import type pg from 'pg';
import { z } from 'zod';
import type { Auth } from './auth.ts';

export { makeAuth } from './auth.ts';

export interface Deps {
  auth: Auth;
  /** Logs in as slate_app. */
  app: pg.Pool;
  /** Logs in as slate_auth. */
  signIn: pg.Pool;
}

interface Member {
  userId: string;
  name: string;
  businessId: string;
  role: Role;
  subjectId: string | null;
  secondFactor: boolean;
}

type Env = { Variables: { member: Member } };

export function createApp({ auth, app: db, signIn }: Deps) {
  /** Who is asking, from the session cookie and the membership table. Nothing comes from the request body. */
  async function member(headers: Headers): Promise<Member | 'signed_out' | 'no_business'> {
    const found = await auth.api.getSession({ headers });
    if (!found) return 'signed_out';
    const { rows } = await signIn.query(
      'SELECT business_id AS "businessId", role, subject_id AS "subjectId" FROM membership WHERE user_id = $1',
      [found.user.id],
    );
    if (!rows[0]) return 'no_business';
    return { ...rows[0], userId: found.user.id, name: found.user.name, secondFactor: Boolean(found.user.twoFactorEnabled) };
  }

  /** Signed in, a member, past the second factor if the role needs one, and allowed. */
  const needs = (permission: Permission) =>
    createMiddleware<Env>(async (c, next) => {
      const who = await member(c.req.raw.headers);
      if (who === 'signed_out') return c.json({ error: 'signed_out' }, 401);
      if (who === 'no_business') return c.json({ error: 'not_allowed' }, 403);
      if (needsSecondFactor(who.role) && !who.secondFactor) return c.json({ error: 'second_factor_required' }, 403);
      if (!can(who.role, permission)) return c.json({ error: 'not_allowed' }, 403);
      c.set('member', who);
      await next();
    });

  const api = new Hono().basePath('/api');

  api.use('*', async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-store');
  });
  api.on(['GET', 'POST'], '/auth/*', (c) => auth.handler(c.req.raw));

  api.get('/me', async (c) => {
    const who = await member(c.req.raw.headers);
    if (who === 'signed_out') return c.json({ error: 'signed_out' }, 401);
    if (who === 'no_business') return c.json({ error: 'not_allowed' }, 403);
    const business = await asBusiness(db, who.businessId, async (q) =>
      (await q.query('SELECT name FROM business')).rows[0] as { name: string });
    return c.json({
      name: who.name,
      role: who.role,
      business: business.name,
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
                lower(a.during) AS starts, upper(a.during) AS ends, c.id AS "clientId", c.name AS client,
                CASE WHEN $3 THEN c.phone END AS phone
           FROM allocation a
           JOIN booking b ON b.id = a.booking_id
           JOIN subject s ON s.id = a.subject_id AND s.kind = 'staff'
           JOIN branch br ON br.id = b.branch_id
           LEFT JOIN client c ON c.id = b.client_id
          WHERE a.active
            AND a.during && tstzrange(($1::date)::timestamp AT TIME ZONE br.time_zone, ($1::date + 1)::timestamp AT TIME ZONE br.time_zone)
            AND ($2::uuid IS NULL OR a.subject_id = $2)
          ORDER BY lower(a.during), s.name`,
        // A staff account with no column of its own sees nothing, never everything.
        [date.data, onlyOwn ? (subjectId ?? '00000000-0000-0000-0000-000000000000') : null, can(role, 'client.contact')],
      )).rows);
    return c.json({ bookings });
  });

  api.get('/clients/:id/notes', needs('client.notes'), async (c) => {
    const id = z.uuid().safeParse(c.req.param('id'));
    if (!id.success) return c.json({ error: 'not_found' }, 404);
    const notes = await asBusiness(db, c.var.member.businessId, async (q) => {
      // Row-level security hides another business's client, so it reads as missing.
      if (!(await q.query('SELECT 1 FROM client WHERE id = $1', [id.data])).rowCount) return null;
      return (await q.query('SELECT body, created_at AS "createdAt" FROM client_note WHERE client_id = $1 ORDER BY created_at', [id.data])).rows;
    });
    return notes ? c.json({ notes }) : c.json({ error: 'not_found' }, 404);
  });

  api.onError((error, c) => {
    console.error(error);
    return c.json({ error: 'server_error' }, 500);
  });

  return api;
}
