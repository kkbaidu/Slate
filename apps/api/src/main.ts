import { arkesel } from '@slate/adapters';
import { hostedDatabase, needed } from '@slate/db';
import { startApi } from './server.ts';

const secret = process.env.BETTER_AUTH_SECRET;
if (!secret) throw new Error('BETTER_AUTH_SECRET is not set');
const notesKey = Buffer.from(process.env.NOTES_KEY ?? '', 'base64');
if (notesKey.length !== 32) throw new Error('NOTES_KEY must be 32 bytes in base64');

const { ARKESEL_API_KEY, SMS_SENDER } = process.env;
const hosted = hostedDatabase();
console.log(ARKESEL_API_KEY && SMS_SENDER ? `Texts: REAL, sent through Arkesel as "${SMS_SENDER}".` : 'Texts: off.');

startApi({
  sms: ARKESEL_API_KEY && SMS_SENDER ? arkesel(ARKESEL_API_KEY, SMS_SENDER) : undefined,
  payEmailDomain: process.env.PAYMENT_EMAIL_DOMAIN,
  allowLiveKeys: process.env.ALLOW_LIVE_KEYS === 'yes',
  database: hosted
    ? { ...hosted, passwords: { slate_app: needed('SLATE_APP_PASSWORD'), slate_auth: needed('SLATE_AUTH_PASSWORD') } }
    : (process.env.SLATE_DATABASE ?? 'slate_dev'),
  ipHeader: process.env.TRUSTED_IP_HEADER,
  uploads: process.env.UPLOADS_DIR,
  secret,
  notesKey,
  origin: process.env.WEB_ORIGIN ?? 'http://localhost:5200',
  port: Number(process.env.API_PORT ?? 5201),
});
