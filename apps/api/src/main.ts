import { arkesel } from '@slate/adapters';
import { startApi } from './server.ts';

const secret = process.env.BETTER_AUTH_SECRET;
if (!secret) throw new Error('BETTER_AUTH_SECRET is not set');
const notesKey = Buffer.from(process.env.NOTES_KEY ?? '', 'base64');
if (notesKey.length !== 32) throw new Error('NOTES_KEY must be 32 bytes in base64');

const { ARKESEL_API_KEY, SMS_SENDER } = process.env;

startApi({
  sms: ARKESEL_API_KEY && SMS_SENDER ? arkesel(ARKESEL_API_KEY, SMS_SENDER) : undefined,
  payEmailDomain: process.env.PAYMENT_EMAIL_DOMAIN,
  allowLiveKeys: process.env.ALLOW_LIVE_KEYS === 'yes',
  database: process.env.SLATE_DATABASE ?? 'slate_dev',
  secret,
  notesKey,
  origin: process.env.WEB_ORIGIN ?? 'http://localhost:5200',
  port: Number(process.env.API_PORT ?? 5201),
});
