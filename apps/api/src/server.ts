import { serve } from '@hono/node-server';
import { connect, localDatabase } from '@slate/db';
import { createApp, makeAuth } from './app.ts';

export interface ApiOptions {
  database: string;
  secret: string;
  origin: string;
  port: number;
  rateLimit?: boolean;
}

/** Listens on this machine only. The web server forwards /api to it. */
export function startApi({ database, secret, origin, port, rateLimit }: ApiOptions) {
  // Development connects to the throwaway server in .pg/. Hosted settings come with the hosting choice.
  const where = localDatabase(database);
  const signIn = connect(where, 'slate_auth');
  const api = createApp({ auth: makeAuth(signIn, { secret, origin, rateLimit }), app: connect(where, 'slate_app'), signIn });
  return serve({ fetch: api.fetch, port, hostname: '127.0.0.1' });
}
