import { serve } from '@hono/node-server';
import { diskStorage } from '@slate/adapters';
import { connect, localDatabase } from '@slate/db';
import { fileURLToPath } from 'node:url';
import { createApp, makeAuth } from './app.ts';

export interface ApiOptions {
  database: string;
  secret: string;
  origin: string;
  port: number;
  notesKey: Buffer;
  rateLimit?: boolean;
  /** Where uploaded photos go. */
  uploads?: string;
}

/** Listens on this machine only. The web server forwards /api to it. */
export function startApi({
  database, secret, origin, port, notesKey, rateLimit, uploads = fileURLToPath(new URL('../../../.pg/uploads', import.meta.url)),
}: ApiOptions) {
  // Development connects to the throwaway server in .pg/. Hosted settings come with the hosting choice.
  const where = localDatabase(database);
  const signIn = connect(where, 'slate_auth');
  const api = createApp({ auth: makeAuth(signIn, { secret, origin, rateLimit }), app: connect(where, 'slate_app'), signIn, origin, storage: diskStorage(uploads), notesKey });
  return serve({ fetch: api.fetch, port, hostname: '127.0.0.1' });
}
