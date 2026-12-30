/**
 * Sets up a hosted database. Run on the server with its settings loaded:
 *   node scripts/hosted.ts migrate   brings the tables up to date and sets the two app passwords
 *   node scripts/hosted.ts owner     makes a shop and its owner
 * The database administrator's password is asked for and kept nowhere.
 */
import { makeAuth } from '@slate/api';
import { addAccount } from '@slate/api/accounts';
import { asOwner, connect, hostedDatabase, migrate, needed } from '@slate/db';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { questions } from './ask.ts';

const where = hostedDatabase();
if (!where) throw new Error('DATABASE_HOST is not set');
const what = process.argv[2];
if (what !== 'migrate' && what !== 'owner') throw new Error('Say "migrate" or "owner".');

const ask = questions();
try {
  const admin = { ...where, user: needed('DATABASE_ADMIN_USER'), password: process.env.DATABASE_ADMIN_PASSWORD || await ask.hidden('Database administrator password (not shown): ') };
  const passwords = { slate_app: needed('SLATE_APP_PASSWORD'), slate_auth: needed('SLATE_AUTH_PASSWORD') };

  if (what === 'migrate') {
    await migrate(admin, passwords);
    console.log('The database is up to date.');
  } else {
    const shop = await ask.line('Shop name: ');
    const name = await ask.line('Your name: ');
    const email = await ask.line('Your email: ');
    const password = await ask.hidden('Your password for Slate (12 characters or more, not shown): ');
    if (password.length < 12) throw new Error('That password is too short.');

    const owner = new pg.Pool(admin);
    const app = connect(where, 'slate_app', passwords.slate_app);
    const signIn = connect(where, 'slate_auth', passwords.slate_auth);
    const business = randomUUID();
    const slug = `${shop.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'shop'}-${business.slice(0, 4)}`;
    try {
      await asOwner(owner, async (c) => {
        await c.query('INSERT INTO business (id, name, slug) VALUES ($1, $2, $3)', [business, shop, slug]);
        await c.query(`INSERT INTO branch (business_id, name) VALUES ($1, 'Main')`, [business]);
      });
      const auth = makeAuth(signIn, { secret: needed('BETTER_AUTH_SECRET'), origin: needed('WEB_ORIGIN'), allowSignUp: true, rateLimit: false });
      await addAccount({ auth, app }, { businessId: business, role: 'owner', name, email, password }).catch(async (error) => {
        await asOwner(owner, async (c) => {
          await c.query('DELETE FROM branch WHERE business_id = $1', [business]);
          await c.query('DELETE FROM business WHERE id = $1', [business]);
        });
        throw error;
      });
      console.log(`Done. Sign in at ${needed('WEB_ORIGIN')}/sign-in`);
    } finally {
      await Promise.all([owner.end(), app.end(), signIn.end()]);
    }
  }
} finally {
  ask.close();
}
