import { serve } from '@hono/node-server';
import { diskStorage, type Sms } from '@slate/adapters';
import { connect, localDatabase } from '@slate/db';
import { fileURLToPath } from 'node:url';
import { createApp, makeAuth } from './app.ts';
import { runJobs } from './jobs.ts';

export interface ApiOptions {
  database: string;
  secret: string;
  origin: string;
  port: number;
  notesKey: Buffer;
  rateLimit?: boolean;
  /** Sends the texts. Without it none are written or sent. */
  sms?: Sms;
  payEmailDomain?: string;
  allowLiveKeys?: boolean;
  /** Where uploaded photos go. */
  uploads?: string;
}

/** Listens on this machine only. The web server forwards /api to it. */
export function startApi({
  database, secret, origin, port, notesKey, rateLimit, sms, payEmailDomain, allowLiveKeys, uploads = fileURLToPath(new URL('../../../.pg/uploads', import.meta.url)),
}: ApiOptions) {
  // Development connects to the throwaway server in .pg/. Hosted settings come with the hosting choice.
  const where = localDatabase(database);
  const signIn = connect(where, 'slate_auth');
  const app = connect(where, 'slate_app');
  const api = createApp({
    auth: makeAuth(signIn, { secret, origin, rateLimit }), app, signIn, origin, storage: diskStorage(uploads), notesKey,
    texts: Boolean(sms), payEmailDomain, allowLiveKeys,
  });
  if (sms) {
    // One run at a time, every half minute.
    const work = () => runJobs({ app, signIn, sms, clock: () => new Date() })
      .catch((error) => console.error('Jobs failed:', error))
      .finally(() => setTimeout(work, 30_000).unref());
    setTimeout(work, 5_000).unref();
  }
  return serve({ fetch: api.fetch, port, hostname: '127.0.0.1' });
}
