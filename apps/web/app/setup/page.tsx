'use client';

import { ArrowLeftIcon, CheckCircleIcon, CircleIcon } from '@phosphor-icons/react';
import { formatCedis } from '@slate/domain';
import { Button, Card, duration, Field, Pills, Skeleton, useToast } from '@slate/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { api, problem } from '../api.ts';
import { copyLink } from '../s/copy-link.ts';
import { PersonForm, ServiceForm, ShopForm, type Setup } from './forms.tsx';

const STEPS = ['1. Shop', '2. Services', '3. Team', '4. Publish'] as const;
const MISSING: Record<string, string> = {
  services: 'Add a service customers can book.',
  people: 'Give at least one person working hours and a service they do.',
  chairs: 'Say how many chairs you have, or untick "Uses a chair".',
};

export default function SetupPage() {
  const router = useRouter();
  const [data, setData] = useState<Setup>();
  const [step, setStep] = useState<(typeof STEPS)[number]>('1. Shop');
  const [open, setOpen] = useState<string>();
  const [error, setError] = useState('');
  const [missing, setMissing] = useState<string[]>([]);
  const [toast, show] = useToast();

  const load = useCallback(async () => {
    const res = await api<Setup>('/setup');
    if (res.status === 401) return router.replace('/sign-in');
    if (res.status === 200) setData(res.data);
    else setError(res.status === 403 ? 'Only an owner or manager can set the shop up.' : problem(res.status) ?? 'Setup could not be loaded.');
  }, [router]);
  useEffect(() => { void load(); }, [load]);

  const saved = (message: string) => { show({ message }); void load(); };
  const go = (to: (typeof STEPS)[number]) => { setStep(to); setOpen(undefined); scrollTo(0, 0); };

  async function chairs(count: number) {
    const res = await api('/setup/chairs', { count }, 'PUT');
    if (res.status === 200) saved('Chairs saved');
    else show({ message: problem(res.status) ?? 'Enter a number from 0 to 50.' });
  }

  async function publish(published: boolean) {
    const res = await api<{ error?: string; missing?: string[] }>('/setup/publish', { published });
    setMissing(res.data.missing ?? []);
    if (res.status === 200) saved(published ? 'Your page is live' : 'Your page is hidden');
    else if (res.data.error !== 'not_ready') show({ message: res.status === 403 ? 'Only the owner can publish.' : problem(res.status) ?? 'That did not work.' });
  }

  async function samples() {
    const res = await api('/setup/sample-services', {});
    if (res.status === 200) saved('Sample services added. Change the prices to yours.');
  }

  return (
    <main className="mx-auto grid w-full max-w-xl gap-4 p-4 pb-24">
      <div className="flex items-center gap-3">
        <Link className="icon-btn" aria-label="Back to today" href="/account"><ArrowLeftIcon weight="bold" /></Link>
        <h1>Set up your shop</h1>
      </div>
      {error && <p className="field-error" role="alert">{error}</p>}
      {!data && !error && <Skeleton height={320} />}
      {data && (
        <>
          <Pills label="Step" options={STEPS} value={step} onChange={go} />
          {step === '1. Shop' && (
            <>
              <ShopForm key={data.shop.slug} shop={data.shop} onSaved={saved} />
              <Button onClick={() => go('2. Services')}>Next: services</Button>
            </>
          )}
          {step === '2. Services' && (
            <>
              {!data.services.length && (
                <Card className="grid gap-3 p-5">
                  <p>Start from a sample list for barbers and braiders, then change names and prices to yours.</p>
                  <Button variant="primary" onClick={samples}>Add sample services</Button>
                </Card>
              )}
              {data.services.map((s) => (open === s.id ? <ServiceForm key={s.id} service={s} onSaved={saved} onClose={() => setOpen(undefined)} /> : (
                <button key={s.id} type="button" className="card flex min-h-14 items-center gap-3 p-4 text-left" onClick={() => setOpen(s.id)}>
                  <span className="min-w-0 flex-1"><b className="block">{s.name}{s.active ? '' : ' (hidden)'}</b>
                    <span className="muted">{s.category} · {duration(s.minutes + s.waitingMinutes + s.finishMinutes)}</span></span>
                  <b className="num">{formatCedis(s.price)}</b>
                </button>
              )))}
              {open === 'new' ? <ServiceForm onSaved={saved} onClose={() => setOpen(undefined)} /> : <Button onClick={() => setOpen('new')}>Add a service</Button>}
              <Card className="p-5">
                <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); void chairs(Number(new FormData(e.currentTarget).get('chairs'))); }}>
                  <Field key={data.chairs} label="Chairs in the shop" name="chairs" type="number" min={0} max={50} defaultValue={data.chairs} />
                  <Button type="submit">Save chairs</Button>
                </form>
              </Card>
              <Button onClick={() => go('3. Team')}>Next: your team</Button>
            </>
          )}
          {step === '3. Team' && (
            <>
              <p className="muted">Everyone who serves customers, including you. This does not give them a sign-in.</p>
              {data.people.map((p) => (open === p.id ? <PersonForm key={p.id} person={p} services={data.services} onSaved={saved} onClose={() => setOpen(undefined)} /> : (
                <button key={p.id} type="button" className="card flex min-h-14 items-center gap-3 p-4 text-left" onClick={() => setOpen(p.id)}>
                  <span className="min-w-0 flex-1"><b className="block">{p.name}{p.active ? '' : ' (not taking bookings)'}</b>
                    <span className="muted">{p.title || 'No title'} · {p.days.length} days a week</span></span>
                </button>
              )))}
              {open === 'new' ? <PersonForm services={data.services} onSaved={saved} onClose={() => setOpen(undefined)} /> : <Button onClick={() => setOpen('new')}>Add a person</Button>}
              <Button onClick={() => go('4. Publish')}>Next: publish</Button>
            </>
          )}
          {step === '4. Publish' && (
            <Card className="grid gap-4 p-5">
              <h2>{data.shop.published ? 'Your page is live' : 'Publish your page'}</h2>
              <ul className="grid gap-2">
                {[['Services', data.services.some((s) => s.active)], ['Team with working hours', data.people.some((p) => p.active && p.days.length && p.serviceIds.length)]].map(([label, done]) => (
                  <li key={String(label)} className="flex items-center gap-2">{done ? <CheckCircleIcon weight="fill" aria-label="Done" /> : <CircleIcon aria-label="Not done" />}{label}</li>
                ))}
              </ul>
              {missing.map((m) => <p key={m} className="field-error" role="alert">{MISSING[m] ?? m}</p>)}
              {data.shop.published ? (
                <>
                  <Link className="btn btn-primary" href={`/s/${data.shop.slug}`}>View your booking page</Link>
                  <Button onClick={() => void copyLink(`${location.origin}/s/${data.shop.slug}`, show, 'Link copied')}>Copy your link</Button>
                  <Button onClick={() => void publish(false)}>Hide the page</Button>
                </>
              ) : <Button variant="primary" onClick={() => void publish(true)}>Publish</Button>}
            </Card>
          )}
        </>
      )}
      {toast}
    </main>
  );
}
