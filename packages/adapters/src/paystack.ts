/**
 * Paystack, with each shop's own secret key. Shapes follow PaystackOSS/openapi; webhook signing follows
 * PaystackOSS/woo-paystack. Neither is Paystack's documentation, so check both with a test account.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

export interface Paid {
  /** Only "success" means money arrived. */
  status: string;
  /** In pesewas. */
  amount: number;
  currency: string;
}

export interface Paystack {
  initialize(secretKey: string, charge: { amount: number; email: string; reference: string; callbackUrl: string }): Promise<{ url: string }>;
  verify(secretKey: string, reference: string): Promise<Paid>;
  refund(secretKey: string, reference: string): Promise<void>;
}

export function paystack(send: typeof fetch = fetch, base = 'https://api.paystack.co'): Paystack {
  async function call(secretKey: string, path: string, body?: object): Promise<any> {
    const res = await send(`${base}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { authorization: `Bearer ${secretKey}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    const out = (await res.json().catch(() => null)) as { status?: boolean; data?: unknown } | null;
    // The message is left out: it can echo what was sent.
    if (!res.ok || !out?.status) throw new Error(`Paystack ${path.split('/')[1]} failed (${res.status})`);
    return out.data;
  }

  return {
    async initialize(secretKey, { amount, email, reference, callbackUrl }) {
      const data = await call(secretKey, '/transaction/initialize', {
        amount, email, reference, currency: 'GHS', channels: ['mobile_money', 'card'], callback_url: callbackUrl,
      });
      return { url: data.authorization_url as string };
    },
    async verify(secretKey, reference) {
      const data = await call(secretKey, `/transaction/verify/${encodeURIComponent(reference)}`);
      return { status: data.status, amount: data.amount, currency: data.currency };
    },
    async refund(secretKey, reference) {
      await call(secretKey, '/refund', { transaction: reference });
    },
  };
}

const matches = (given: string, secret: string, payload: string) => {
  const wanted = createHmac('sha512', secret).update(payload).digest();
  const got = Buffer.from(given, 'hex');
  return got.length === wanted.length && timingSafeEqual(got, wanted);
};

/** A signing secret, once set, is the only thing accepted. Without one, the older header signed with the secret key. */
export function signedByPaystack(
  raw: string, header: (name: string) => string | undefined, keys: { secretKey: string; signingSecret: string | null }, now: number,
): boolean {
  if (!keys.signingSecret) return matches(header('x-paystack-signature') ?? '', keys.secretKey, raw);
  const parts = (header('paystack-signature') ?? '').split(',').map((p) => p.trim());
  const time = parts.find((p) => p.startsWith('t='))?.slice(2) ?? '';
  if (!/^\d+$/.test(time) || Math.abs(now / 1000 - Number(time)) > 300) return false;
  return parts.some((p) => p.startsWith('v1=') && matches(p.slice(p.indexOf(':') + 1), keys.signingSecret!, `${time}.${raw}`));
}
