'use client';

import { toPesewas } from '@slate/domain';
import { Button, Card, Field, Skeleton, useToast } from '@slate/ui';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, problem } from '../api.ts';
import { StaffNav } from '../staff/nav.tsx';

type Kind = 'none' | 'fixed' | 'percent';
interface Settings {
  paystackKey: string | null; signing: boolean; momoNumber: string; momoName: string; webhook: string;
  services: { id: string; name: string; price: number; kind: Kind; value: number }[];
}

export default function Money() {
  const router = useRouter();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [owner, setOwner] = useState(false);
  const [error, setError] = useState('');
  const [toast, show] = useToast();

  const load = useCallback(async () => {
    const res = await api<Settings>('/money/settings');
    if (res.status === 401) return router.replace('/sign-in');
    if (res.status === 403) return router.replace('/account');
    if (res.status !== 200) return setError(problem(res.status) ?? 'These settings could not be loaded.');
    setSettings(res.data);
    setOwner((await api<{ role: string }>('/me')).data.role === 'owner');
  }, [router]);
  useEffect(() => { void load(); }, [load]);

  const said = (status: number, ok: string, otherwise: string) => show({ message: status === 200 ? ok : (problem(status) ?? otherwise) });

  async function saveAccount(event: FormEvent<HTMLFormElement>, removePaystack = false) {
    event.preventDefault();
    const element = event.currentTarget.closest('form') ?? event.currentTarget;
    const form = new FormData(element as HTMLFormElement);
    const text = (name: string) => String(form.get(name) ?? '').trim();
    const res = await api<{ error?: string }>('/money/account', {
      momoNumber: text('momoNumber'), momoName: text('momoName'), removePaystack,
      ...(text('secretKey') ? { secretKey: text('secretKey') } : {}),
      ...(text('signingSecret') ? { signingSecret: text('signingSecret') } : {}),
    }, 'PUT');
    said(res.status, 'Saved', res.data.error === 'live_key' ? 'Use a test key here. Live keys are off.' : 'Check the keys and try again.');
    if (res.status === 200) { for (const field of element.querySelectorAll<HTMLInputElement>('input[type=password]')) field.value = ''; await load(); }
  }

  async function saveDeposit(event: FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const kind = String(form.get('kind')) as Kind;
    // Percent is typed as 25 and kept as 2500 basis points; cedis as pesewas. Both are two decimal places.
    const value = kind === 'none' ? 0 : toPesewas(String(form.get('value')));
    if (value === null) return show({ message: 'Enter a number, such as 20 or 25.' });
    const res = await api(`/money/deposits/${id}`, { kind, value }, 'PUT');
    said(res.status, 'Saved', kind === 'percent' ? 'A share cannot be more than 100.' : 'Check the amount.');
  }

  async function test(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const res = await api('/money/test-text', { phone: new FormData(event.currentTarget).get('phone') });
    said(res.status, 'The text will go within a minute.', res.status === 409 ? 'Text messages are not set up on this server.' : 'Check the number.');
  }

  return (
    <div className="staff">
      <StaffNav />
      <main className="staff-work max-w-3xl">
        <h1>Deposits and texts</h1>
        {error && <p className="field-error" role="alert">{error}</p>}
        {!settings && !error && <Skeleton height={240} />}
        {settings && (
          <>
            {owner && (
              <Card className="p-5">
                <form className="grid gap-3" onSubmit={saveAccount} aria-label="Where deposits go">
                  <h2>Where deposits go</h2>
                  <p className="muted">Straight to you: your own Paystack account, or your MoMo number. Slate never holds the money.</p>
                  <Field label={settings.paystackKey ? `Paystack secret key (saved: ${settings.paystackKey})` : 'Paystack secret key'} name="secretKey" type="password" autoComplete="off" />
                  <Field label={settings.signing ? 'Paystack webhook signing secret (saved)' : 'Paystack webhook signing secret, if your dashboard has one'} name="signingSecret" type="password" autoComplete="off" />
                  <p className="muted break-all">Webhook address for your Paystack dashboard: {settings.webhook}</p>
                  <Field label="MoMo number, if you do not use Paystack" name="momoNumber" defaultValue={settings.momoNumber} inputMode="tel" />
                  <Field label="Name on the MoMo account" name="momoName" defaultValue={settings.momoName} />
                  <Button type="submit" variant="dark" block>Save</Button>
                  {settings.paystackKey && <Button block onClick={(e) => void saveAccount(e as unknown as FormEvent<HTMLFormElement>, true)}>Stop using Paystack</Button>}
                </form>
              </Card>
            )}
            <section className="grid gap-3" aria-labelledby="deposits">
              <h2 id="deposits">Deposit for each service</h2>
              {!settings.paystackKey && !settings.momoNumber && <p className="offline">No deposit is asked for until a Paystack key or a MoMo number is saved.</p>}
              {settings.services.map((s) => (
                <Card key={s.id} className="p-4">
                  <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => saveDeposit(e, s.id)} aria-label={s.name}>
                    <b className="w-full">{s.name} <span className="muted num">GH₵{s.price / 100}</span></b>
                    <div className="field">
                      <label htmlFor={`kind-${s.id}`}>Deposit</label>
                      <select id={`kind-${s.id}`} name="kind" defaultValue={s.kind}>
                        <option value="none">None</option><option value="fixed">GH₵</option><option value="percent">% of price</option>
                      </select>
                    </div>
                    <Field label="Amount" name="value" inputMode="decimal" defaultValue={s.kind === 'none' ? '' : s.value / 100} />
                    <Button type="submit">Save</Button>
                  </form>
                </Card>
              ))}
            </section>
            {owner && (
              <Card className="p-5">
                <form className="grid gap-3" onSubmit={test} aria-label="Test text">
                  <h2>Send yourself a test text</h2>
                  <Field label="Your phone number" name="phone" type="tel" inputMode="tel" required />
                  <Button type="submit" block>Send test text</Button>
                </form>
              </Card>
            )}
          </>
        )}
      </main>
      {toast}
    </div>
  );
}
