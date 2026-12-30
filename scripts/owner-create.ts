/** Sets up a real shop and its owner. The owner types their own password here; it is never shown or stored in the clear. */
import { addAccount } from '@slate/api/accounts';
import { makeAuth } from '@slate/api';
import { adminPool, connect, localDatabase, prepareDatabase, startPostgres } from '@slate/db';
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { localSecret } from './stack.ts';

if (!process.stdin.isTTY) throw new Error('Run this yourself in a terminal.');

let hidden = false;
const output = new Writable({ write: (chunk, _, done) => { if (!hidden) process.stdout.write(chunk); done(); } });
const ask = createInterface({ input: process.stdin, output, terminal: true });
const need = async (question: string) => {
  const answer = (await ask.question(question)).trim();
  if (!answer) throw new Error('An answer is needed.');
  return answer;
};

const stop = await startPostgres();
try {
  await prepareDatabase('slate_dev');
  const shop = await need('Shop name: ');
  const name = await need('Your name: ');
  const email = await need('Your email: ');
  process.stdout.write('Password (12 characters or more, not shown): ');
  hidden = true;
  const password = await ask.question('');
  hidden = false;
  process.stdout.write('\n');
  if (password.length < 12) throw new Error('That password is too short.');

  const admin = adminPool('slate_dev');
  const app = connect(localDatabase('slate_dev'), 'slate_app');
  const signIn = connect(localDatabase('slate_dev'), 'slate_auth');
  const business = randomUUID();
  const slug = `${shop.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'shop'}-${business.slice(0, 4)}`;
  try {
    await admin.query('INSERT INTO business (id, name, slug) VALUES ($1, $2, $3)', [business, shop, slug]);
    await admin.query(`INSERT INTO branch (business_id, name) VALUES ($1, 'Main')`, [business]);
    const auth = makeAuth(signIn, { secret: localSecret(), origin: 'http://localhost:5200', allowSignUp: true, rateLimit: false });
    await addAccount({ auth, app }, { businessId: business, role: 'owner', name, email, password }).catch(async (error) => {
      await admin.query('DELETE FROM branch WHERE business_id = $1', [business]);
      await admin.query('DELETE FROM business WHERE id = $1', [business]);
      throw error;
    });
    console.log(`Done. Run "pnpm dev", then sign in at http://localhost:5200/sign-in`);
  } finally {
    await Promise.all([admin.end(), app.end(), signIn.end()]);
  }
} finally {
  ask.close();
  stop();
}
