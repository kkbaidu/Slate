'use client';

import { CalendarBlankIcon, CaretLeftIcon, CaretRightIcon } from '@phosphor-icons/react';
import { Button, Card, Chip, EmptyState, Field, IconButton, Skeleton } from '@slate/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { QRCodeSVG } from 'qrcode.react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, problem } from '../api.ts';
import { forgetWeek } from '../diary/saved.ts';

interface Me { name: string; role: string; business: string; slug: string; published: boolean; secondFactorRequired: boolean }
interface Entry { id: string; person: string; client: string | null; starts: string; status: string }
const ROLE: Record<string, string> = { owner: 'Owner', manager: 'Manager', front_desk: 'Front desk', staff: 'Staff' };
const STATUS: Record<string, string> = {
  held: 'Held', awaiting_deposit: 'Awaiting deposit', confirmed: 'Booked', arrived: 'Arrived', in_service: 'In the chair', completed: 'Finished',
};
// Ghana is UTC+0. The branch's time zone comes with the diary screen in Phase 3.
const today = () => new Date().toISOString().slice(0, 10);
const shift = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export default function Account() {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [error, setError] = useState('');
  const [date, setDate] = useState(today);

  const load = useCallback(async () => {
    const who = await api<Me>('/me');
    if (who.status === 401) return router.replace('/sign-in');
    if (who.status !== 200) return setError(problem(who.status) ?? 'This account is not set up for a business yet.');
    setMe(who.data);
    if (who.data.secondFactorRequired) return;
    setEntries(null);
    const day = await api<{ bookings: Entry[] }>(`/diary?date=${date}`);
    if (day.status === 200) setEntries(day.data.bookings);
    else setError(problem(day.status) ?? 'The diary could not be loaded.');
  }, [router, date]);
  useEffect(() => { void load(); }, [load]);

  async function signOut() {
    await api('/auth/sign-out', {});
    forgetWeek();
    router.replace('/sign-in');
  }

  return (
    <main className="mx-auto grid w-full max-w-xl gap-4 p-4">
      {error && <p className="field-error" role="alert">{error}</p>}
      {!me && !error && <Skeleton height={120} />}
      {me && (
        <>
          <header className="flex flex-wrap items-center gap-3 pt-2">
            <div className="mr-auto">
              <h1>{me.business}</h1>
              <p className="muted">{me.name}</p>
            </div>
            <Chip>{ROLE[me.role]}</Chip>
            <Button onClick={signOut}>Sign out</Button>
          </header>
          {!me.secondFactorRequired && (
            <nav className="flex flex-wrap gap-2" aria-label="Your shop">
              <Link className="btn btn-primary" href="/diary">Open the diary</Link>
              {(me.role === 'owner' || me.role === 'manager') && <Link className="btn btn-dark" href="/setup">Set up your shop</Link>}
              {(me.role === 'owner' || me.role === 'manager') && <><Link className="btn" href="/owner">Takings</Link><Link className="btn" href="/money">Deposits and texts</Link></>}
              {me.published && <Link className="btn" href={`/s/${me.slug}`}>View your booking page</Link>}
            </nav>
          )}
          {me.secondFactorRequired ? <SecondFactor onDone={load} /> : (
            <section className="grid gap-3" aria-labelledby="today">
              <div className="flex items-center gap-2">
                <h2 id="today" className="mr-auto">{date === today() ? 'Today' : new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' })}</h2>
                <IconButton label="Day before" onClick={() => setDate(shift(date, -1))}><CaretLeftIcon weight="bold" aria-hidden /></IconButton>
                <IconButton label="Day after" onClick={() => setDate(shift(date, 1))}><CaretRightIcon weight="bold" aria-hidden /></IconButton>
              </div>
              {!entries && !error && <Skeleton height={80} />}
              {entries?.length === 0 && (
                <EmptyState icon={<CalendarBlankIcon aria-hidden />} title="Nothing booked">Open the diary to add a walk-in or a booking.</EmptyState>
              )}
              {entries?.map((e) => (
                <Card key={`${e.id}-${e.starts}`} className="flex items-center gap-4 p-4">
                  <b className="num">{e.starts.slice(11, 16)}</b>
                  <span className="min-w-0 flex-1"><b className="block">{e.client ?? 'Walk-in'}</b><span className="muted">with {e.person}</span></span>
                  <Chip>{STATUS[e.status] ?? e.status}</Chip>
                </Card>
              ))}
            </section>
          )}
        </>
      )}
    </main>
  );
}

/** Owners must add an authenticator app before they can see anything. */
function SecondFactor({ onDone }: { onDone: () => void }) {
  const [setup, setSetup] = useState<{ totpURI: string; backupCodes: string[] } | null>(null);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError('');
    if (!setup) {
      const res = await api<{ totpURI: string; backupCodes: string[] }>('/auth/two-factor/enable', { password: form.get('password') });
      if (res.status === 200) setSetup(res.data);
      else setError(problem(res.status) ?? 'That password is not right.');
    } else {
      const res = await api('/auth/two-factor/verify-totp', { code: String(form.get('code')).replace(/\s/g, '') });
      if (res.status === 200) onDone();
      else setError(problem(res.status) ?? 'That code did not work. Try the newest one.');
    }
  }

  return (
    <Card className="grid gap-4 p-5">
      <h2>Protect the owner account</h2>
      <p className="muted">
        {setup ? 'Scan this with an authenticator app, then type the code it shows.' : 'Add an authenticator app. Enter your password to start.'}
      </p>
      {setup && (
        <>
          <div className="justify-self-center rounded-2xl bg-white p-4">
            <QRCodeSVG value={setup.totpURI} size={184} title="Authenticator set-up code" />
          </div>
          <details>
            <summary className="min-h-11 cursor-pointer font-semibold">Cannot scan?</summary>
            <p className="muted break-all">Key: <code data-testid="totp-key">{new URL(setup.totpURI).searchParams.get('secret')}</code></p>
          </details>
          <details>
            <summary className="min-h-11 cursor-pointer font-semibold">Backup codes: save these now</summary>
            <p className="muted">Each works once if you lose your phone.</p>
            <ul className="num grid grid-cols-2 gap-1">{setup.backupCodes.map((c) => <li key={c}><code>{c}</code></li>)}</ul>
          </details>
        </>
      )}
      <form method="post" onSubmit={submit} className="grid gap-4">
        {setup
          ? <Field key="code" label="Six-digit code" name="code" inputMode="numeric" autoComplete="one-time-code" required error={error || undefined} />
          : <Field key="password" label="Password" name="password" type="password" autoComplete="current-password" required error={error || undefined} />}
        <Button type="submit" variant="primary" block>{setup ? 'Turn on' : 'Continue'}</Button>
      </form>
    </Card>
  );
}
