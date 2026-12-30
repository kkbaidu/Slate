import { startApi } from './server.ts';

const secret = process.env.BETTER_AUTH_SECRET;
if (!secret) throw new Error('BETTER_AUTH_SECRET is not set');

startApi({
  database: process.env.SLATE_DATABASE ?? 'slate_dev',
  secret,
  origin: process.env.WEB_ORIGIN ?? 'http://localhost:5200',
  port: Number(process.env.API_PORT ?? 5201),
});
