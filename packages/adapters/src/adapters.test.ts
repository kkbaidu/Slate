import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { paystack, signedByPaystack } from './paystack.ts';
import { arkesel } from './sms.ts';

const hmac = (key: string, text: string) => createHmac('sha512', key).update(text).digest('hex');
const answering = (status: number, body: unknown, seen: [string, RequestInit][] = []) =>
  (async (url: string, init: RequestInit) => {
    seen.push([url, init]);
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;

describe('Paystack webhooks', () => {
  const raw = '{"event":"charge.success"}';
  const now = Date.parse('2027-01-04T10:00:00Z');
  const t = now / 1000;
  const headers = (h: Record<string, string>) => (name: string) => h[name];
  const old = { secretKey: 'secret', signingSecret: null };
  const signing = { secretKey: 'secret', signingSecret: 'whsec' };

  it('accepts the older header signed with the secret key, only when no signing secret is set', () => {
    const h = headers({ 'x-paystack-signature': hmac('secret', raw) });
    expect(signedByPaystack(raw, h, old, now)).toBe(true);
    expect(signedByPaystack(raw, h, signing, now)).toBe(false);
  });
  it('accepts the timed header within five minutes', () => {
    const h = headers({ 'paystack-signature': `t=${t},v1=k1:${hmac('whsec', `${t}.${raw}`)}` });
    expect(signedByPaystack(raw, h, signing, now)).toBe(true);
    expect(signedByPaystack(raw, h, signing, now + 301_000)).toBe(false);
  });
  it('refuses a changed body, another key, or nothing at all', () => {
    const h = headers({ 'x-paystack-signature': hmac('secret', raw) });
    expect(signedByPaystack(`${raw} `, h, old, now)).toBe(false);
    expect(signedByPaystack(raw, h, { ...old, secretKey: 'other' }, now)).toBe(false);
    expect(signedByPaystack(raw, headers({}), old, now)).toBe(false);
  });
});

describe('Paystack calls', () => {
  it('sends pesewas in GHS with the shop’s key', async () => {
    const seen: [string, RequestInit][] = [];
    const api = paystack(answering(200, { status: true, data: { authorization_url: 'https://pay.example/x' } }, seen));
    await expect(api.initialize('key', { amount: 2000, email: 'a@b.test', reference: 'r', callbackUrl: 'https://s.test' }))
      .resolves.toEqual({ url: 'https://pay.example/x' });
    expect(seen[0]![1].headers).toMatchObject({ authorization: 'Bearer key' });
    expect(JSON.parse(seen[0]![1].body as string)).toMatchObject({ amount: 2000, currency: 'GHS', reference: 'r' });
  });
  it('throws when Paystack says no', async () => {
    await expect(paystack(answering(401, { status: false })).verify('key', 'r')).rejects.toThrow('401');
  });
});

describe('SMS', () => {
  it('knows a refusal from a fault', async () => {
    await expect(arkesel('k', 'Slate', answering(200, { status: 'success' })).send('+233241234567', 'hi')).resolves.toEqual({ ok: true });
    await expect(arkesel('k', 'Slate', answering(403, {})).send('+233241234567', 'hi')).resolves.toMatchObject({ refused: true });
    await expect(arkesel('k', 'Slate', answering(502, {})).send('+233241234567', 'hi')).rejects.toThrow();
  });
});
