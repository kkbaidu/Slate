/** Sending one text. Arkesel's shape comes from its blog, not its API reference: check it with a real account. */
export interface Sms {
  /** `refused` means it certainly did not go, so trying again is safe. Anything thrown means nobody knows. */
  send(to: string, text: string): Promise<{ ok: true; ref?: string } | { ok: false; refused: true }>;
}

export function arkesel(apiKey: string, sender: string, send: typeof fetch = fetch): Sms {
  return {
    async send(to, text) {
      const res = await send('https://sms.arkesel.com/api/v2/sms/send', {
        method: 'POST',
        headers: { 'api-key': apiKey, 'content-type': 'application/json' },
        body: JSON.stringify({ sender, message: text, recipients: [to.replace(/^\+/, '')] }),
        signal: AbortSignal.timeout(15_000),
      });
      if (res.status >= 400 && res.status < 500) return { ok: false, refused: true };
      if (!res.ok) throw new Error(`SMS provider answered ${res.status}`);
      const out = (await res.json().catch(() => null)) as { status?: string } | null;
      if (out?.status && out.status !== 'success') return { ok: false, refused: true };
      return { ok: true };
    },
  };
}
