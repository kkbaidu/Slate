/** Making accounts, for the command line and tests. There is no public sign-up yet. */
import { asBusiness } from '@slate/db';
import type { Role } from '@slate/domain';
import type pg from 'pg';
import type { Auth } from './auth.ts';

export async function addAccount(
  { auth, app }: { auth: Auth; app: pg.Pool },
  input: { businessId: string; role: Role; name: string; email: string; password: string; subjectId?: string },
) {
  const { user } = await auth.api.signUpEmail({ body: { name: input.name, email: input.email, password: input.password } });
  await asBusiness(app, input.businessId, async (c) => {
    await c.query('INSERT INTO membership (business_id, user_id, role, subject_id) VALUES ($1, $2, $3, $4)', [
      input.businessId, user.id, input.role, input.subjectId ?? null,
    ]);
    await c.query(`INSERT INTO audit_event (business_id, actor, action, data) VALUES ($1, 'command line', 'account_added', $2)`, [
      input.businessId, JSON.stringify({ userId: user.id, role: input.role }),
    ]);
  });
  return user.id;
}
