/** The database, API and web app together, on this machine. */
import { arkesel, type Sms } from '@slate/adapters';
import { startApi } from '@slate/api/server';
import { startPostgres } from '@slate/db';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('..', import.meta.url));

/** Made on first use and kept in .pg/, which git ignores. Only ever for this machine. */
export function localSecret() {
  const file = `${root}.pg/dev-secret`;
  if (!existsSync(file)) writeFileSync(file, randomBytes(32).toString('hex'), { mode: 0o600 });
  return readFileSync(file, 'utf8');
}

/** Encrypts client notes in development. Losing the file makes them unreadable. */
function localNotesKey() {
  const file = `${root}.pg/notes-key`;
  if (!existsSync(file)) writeFileSync(file, randomBytes(32).toString('base64'), { mode: 0o600 });
  return Buffer.from(readFileSync(file, 'utf8'), 'base64');
}

/** Real texts only when a key is in the environment. Otherwise they are written to .pg/sms.log. */
function localSms(): Sms {
  const { ARKESEL_API_KEY, SMS_SENDER } = process.env;
  if (ARKESEL_API_KEY && SMS_SENDER) {
    console.log(`Texts: REAL, sent through Arkesel as "${SMS_SENDER}".`);
    return arkesel(ARKESEL_API_KEY, SMS_SENDER);
  }
  const missing = [!ARKESEL_API_KEY && 'ARKESEL_API_KEY', !SMS_SENDER && 'SMS_SENDER'].filter(Boolean).join(' and ');
  console.log(`Texts: NOT sent, only written to .pg/sms.log (${missing} not set).`);
  return {
    async send(to, text) {
      appendFileSync(`${root}.pg/sms.log`, `${new Date().toISOString()} ${to} ${text}\n`, { mode: 0o600 });
      return { ok: true };
    },
  };
}

export async function runStack(options: {
  database: string; webPort: number; apiPort: number; web: 'dev' | 'start'; rateLimit?: boolean;
  prepare: () => Promise<void>;
}) {
  const stopPostgres = await startPostgres();
  await options.prepare();
  const api = startApi({
    database: options.database, secret: localSecret(), notesKey: localNotesKey(), origin: `http://localhost:${options.webPort}`,
    port: options.apiPort, rateLimit: options.rateLimit, sms: localSms(), payEmailDomain: process.env.PAYMENT_EMAIL_DOMAIN,
  });
  // Next itself, not through pnpm, so stopping the stack really stops it.
  const next = `${root}apps/web/node_modules/next/dist/bin/next`;
  const web = spawn(process.execPath, [next, options.web, '-p', String(options.webPort), '-H', 'localhost'], {
    // API_URL is read by `next dev` here, and by `next build` for a built app.
    cwd: `${root}apps/web`, stdio: 'inherit', env: { ...process.env, API_URL: `http://127.0.0.1:${options.apiPort}` },
  });
  let stopping = false;
  const stop = (status = 0) => {
    if (stopping) return;
    stopping = true;
    web.kill();
    api.close();
    stopPostgres();
    process.exit(status);
  };
  web.on('exit', (status) => stop(status ?? 0));
  process.on('SIGINT', () => stop());
  process.on('SIGTERM', () => stop());
}
