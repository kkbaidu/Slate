/** Sign-in: email, password and, for owners, an authenticator app. Customers never have accounts. */
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { twoFactor } from 'better-auth/plugins';
import { account, session, twoFactor as twoFactorTable, user, verification } from '@slate/db/schema';
import { drizzle } from 'drizzle-orm/node-postgres';
import type pg from 'pg';

export interface AuthOptions {
  secret: string;
  /** Where the browser sees the app; the API is reached through it, so cookies are same-origin. */
  origin: string;
  /** Only the command line that makes accounts turns this on. */
  allowSignUp?: boolean;
  rateLimit?: boolean;
  /** Set only when a proxy of ours overwrites this header; anyone else could write what they like. */
  ipHeader?: string;
}

export function makeAuth(pool: pg.Pool, { secret, origin, allowSignUp = false, rateLimit = true, ipHeader }: AuthOptions) {
  if (secret.length < 32) throw new Error('The sign-in secret must be at least 32 characters.');
  return betterAuth({
    appName: 'Slate',
    secret,
    baseURL: origin,
    trustedOrigins: [origin],
    database: drizzleAdapter(drizzle(pool), { provider: 'pg', schema: { user, session, account, verification, twoFactor: twoFactorTable } }),
    emailAndPassword: { enabled: true, disableSignUp: !allowSignUp, autoSignIn: false, minPasswordLength: 12 },
    plugins: [twoFactor()],
    rateLimit: { enabled: rateLimit },
    // With no proxy named, an address header is whatever the caller says it is, so none is trusted
    // and everyone shares one limit.
    advanced: {
      ipAddress: { ipAddressHeaders: ipHeader ? [ipHeader] : [] },
      // Better Auth turns these off under a test runner unless told otherwise.
      // Set them so tests exercise what production does.
      disableOriginCheck: false,
      disableCSRFCheck: false,
    },
    telemetry: { enabled: false },
  });
}
export type Auth = ReturnType<typeof makeAuth>;
