/** Who is asking, and whether they may. */
import { can, needsSecondFactor, type Permission, type Role } from '@slate/domain';
import { createMiddleware } from 'hono/factory';
import type pg from 'pg';
import type { Auth } from './auth.ts';

export interface Member {
  userId: string;
  name: string;
  businessId: string;
  role: Role;
  subjectId: string | null;
  secondFactor: boolean;
}

export type Env = { Variables: { member: Member } };

export function guard(auth: Auth, signIn: pg.Pool, origin: string) {
  /** From the session cookie and the membership table. Nothing comes from the request body. */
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
      // A change carried by a cookie must come from our own pages.
      if (c.req.method !== 'GET' && c.req.header('origin') !== origin) return c.json({ error: 'not_allowed' }, 403);
      const who = await member(c.req.raw.headers);
      if (who === 'signed_out') return c.json({ error: 'signed_out' }, 401);
      if (who === 'no_business') return c.json({ error: 'not_allowed' }, 403);
      if (needsSecondFactor(who.role) && !who.secondFactor) return c.json({ error: 'second_factor_required' }, 403);
      if (!can(who.role, permission)) return c.json({ error: 'not_allowed' }, 403);
      c.set('member', who);
      await next();
    });

  return { member, needs };
}
export type Guard = ReturnType<typeof guard>;
