/** A made-up shop with one account per role, for trying the app and for browser tests. */
import { addAccount } from '@slate/api/accounts';
import { makeAuth } from '@slate/api';
import { adminPool, connect, localDatabase } from '@slate/db';
import { randomBytes, randomUUID } from 'node:crypto';
import { localSecret } from './stack.ts';

export const SHOP = 'Sample Barbers';

export async function seed(database: string) {
  const admin = adminPool(database);
  const app = connect(localDatabase(database), 'slate_app');
  const signIn = connect(localDatabase(database), 'slate_auth');
  try {
    const [business, branch, kojo, yaw, client] = Array.from({ length: 5 }, () => randomUUID()) as [string, string, string, string, string];
    await admin.query(`INSERT INTO business (id, name, slug) VALUES ($1, $2, $3)`, [business, SHOP, `sample-${business.slice(0, 8)}`]);
    await admin.query(`INSERT INTO branch (id, business_id, name) VALUES ($1, $2, 'Osu')`, [branch, business]);
    await admin.query(`INSERT INTO subject (id, business_id, branch_id, kind, name) VALUES ($1, $3, $4, 'staff', 'Kojo'), ($2, $3, $4, 'staff', 'Yaw')`, [kojo, yaw, business, branch]);
    await admin.query(`INSERT INTO client (id, business_id, name, phone) VALUES ($1, $2, 'Kwame B.', '+233240000000')`, [client, business]);
    const day = new Date().toISOString().slice(0, 10);
    for (const [person, who, from, to] of [[kojo, client, '11:00', '11:45'], [yaw, null, '14:00', '14:30']] as const) {
      const id = randomUUID();
      await admin.query(`INSERT INTO booking (id, business_id, branch_id, client_id, request_id, status) VALUES ($1, $2, $3, $4, $5, 'confirmed')`, [id, business, branch, who, id]);
      await admin.query(`INSERT INTO allocation (business_id, booking_id, subject_id, during) VALUES ($1, $2, $3, tstzrange($4, $5))`,
        [business, id, person, `${day}T${from}:00Z`, `${day}T${to}:00Z`]);
    }

    const make = { auth: makeAuth(signIn, { secret: localSecret(), origin: 'http://localhost:5200', allowSignUp: true, rateLimit: false }), app };
    const password = randomBytes(12).toString('base64url');
    const tag = business.slice(0, 8);
    const emails = { owner: `owner-${tag}@sample.test`, desk: `desk-${tag}@sample.test`, staff: `kojo-${tag}@sample.test` };
    await addAccount(make, { businessId: business, role: 'owner', name: 'Akosua', email: emails.owner, password });
    await addAccount(make, { businessId: business, role: 'front_desk', name: 'Efua', email: emails.desk, password });
    await addAccount(make, { businessId: business, role: 'staff', name: 'Kojo', email: emails.staff, password, subjectId: kojo });
    return { emails, password };
  } finally {
    await Promise.all([admin.end(), app.end(), signIn.end()]);
  }
}
