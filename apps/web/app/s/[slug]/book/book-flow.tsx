'use client';

import { ArrowLeftIcon, TimerIcon } from '@phosphor-icons/react';
import { formatCedis } from '@slate/domain';
import { Button, Card, duration, Field, PersonPicker, useToast } from '@slate/ui';
import Link from 'next/link';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api } from '../../../api.ts';
import { copy } from '../../copy.ts';
import { useShopLook } from '../../look.ts';
import { TimePicker } from '../../time-picker.tsx';
import { inShop, type Booking, type Day, type ShopData } from '../../types.ts';

/** 256 random bits: the private link. getRandomValues works on plain http too, unlike randomUUID. */
const newToken = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');

export function BookFlow({ shop, services }: { shop: ShopData; services: string[] }) {
  useShopLook(shop.accent);
  const [person, setPerson] = useState('any');
  const [addOns, setAddOns] = useState<string[]>([]);
  const [from, setFrom] = useState<string>();
  const [days, setDays] = useState<Day[] | null>(null);
  const [time, setTime] = useState<Day['times'][number]>();
  const [held, setHeld] = useState<{ token: string; booking: Booking; until: number }>();
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field: 'name' | 'phone'; message: string }>();
  const [toast, show] = useToast();

  const chosen = shop.services.filter((s) => services.includes(s.id));
  const extras = chosen.flatMap((s) => s.addOns);
  const picked = extras.filter((a) => addOns.includes(a.id));
  const price = [...chosen, ...picked].reduce((t, x) => t + x.price, 0);
  const minutes = [...chosen, ...picked].reduce((t, x) => t + x.minutes, 0);
  const deposit = held ? (shop.takesDeposits ? held.booking.asked : 0)
    : chosen.reduce((t, s) => t + s.deposit, 0);
  const able = shop.people.filter((p) => services.every((s) => p.serviceIds.includes(s)));
  const base = `/public/${shop.slug}`;
  const say = useCallback((status: number) => show({ message: status === 429 ? copy.busy : status === 409 ? copy.taken : copy.offline }), [show]);

  useEffect(() => {
    let stale = false;
    setDays(null);
    void api<{ days: Day[] }>(`${base}/times`, { services, addOns, person, from }).then((res) => {
      if (stale) return;
      if (res.status === 200) setDays(res.data.days);
      else say(res.status);
    });
    return () => { stale = true; };
  }, [base, services, addOns, person, from, reload, say]);

  const reset = () => { setTime(undefined); setReload((n) => n + 1); };

  async function hold() {
    if (!time) return;
    setBusy(true);
    const token = newToken();
    const res = await api<{ booking: Booking; expiresInSeconds: number }>(`${base}/hold`, { token, services, addOns, person, start: time.start });
    setBusy(false);
    if (res.status !== 200) { say(res.status); return reset(); }
    setHeld({ token, booking: res.data.booking, until: Date.now() + res.data.expiresInSeconds * 1000 });
    scrollTo(0, 0);
  }

  async function back() {
    if (held) await api(`${base}/cancel`, { token: held.token });
    setHeld(undefined);
    setError(undefined);
    reset();
  }

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get('name')).trim();
    if (!name) return setError({ field: 'name', message: copy.enterName });
    setError(undefined);
    setBusy(true);
    const res = await api<{ error?: string }>(`${base}/confirm`, { token: held!.token, name, phone: form.get('phone'), website: form.get('website') });
    if (res.status === 200) return void location.assign(`/s/${shop.slug}/booking?new=1#${held!.token}`);
    setBusy(false);
    if (res.data.error === 'bad_phone') setError({ field: 'phone', message: copy.badPhone });
    else if (res.data.error === 'too_many') setError({ field: 'phone', message: copy.tooMany });
    else if (res.data.error === 'shop_full') show({ message: copy.shopFull });
    else if (res.data.error === 'taken' || res.data.error === 'gone') { setHeld(undefined); show({ message: copy.expired }); reset(); }
    else say(res.status);
  }

  const when = held?.booking.start ?? time?.start;
  const withWhom = held?.booking.person.name ?? (time && shop.people.find((p) => p.id === time.person)?.name) ?? (person === 'any' ? copy.anyone : shop.people.find((p) => p.id === person)?.name);

  return (
    <main className="mx-auto max-w-4xl p-3.5 pb-28 md:pt-8">
      <div className="mb-5 flex items-center gap-3">
        {held ? <button type="button" className="icon-btn" aria-label="Back to times" onClick={back}><ArrowLeftIcon weight="bold" /></button>
          : <Link className="icon-btn" aria-label={copy.backToShop} href={`/s/${shop.slug}`}><ArrowLeftIcon weight="bold" /></Link>}
        <h1>{held ? copy.nearly : copy.pickTime}</h1>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        {held ? (
          <form method="post" onSubmit={confirm} noValidate className="grid content-start gap-4">
            <Hold until={held.until} time={inShop(shop, held.booking.start, { hour: '2-digit', minute: '2-digit' })} />
            <Field label={copy.yourName} name="name" autoComplete="name" maxLength={80} error={error?.field === 'name' ? error.message : undefined} />
            <Field label={copy.phone} name="phone" type="tel" autoComplete="tel" placeholder="024 000 0000" error={error?.field === 'phone' ? error.message : undefined} />
            {/* People never see this; form-filling robots fill it in. */}
            <input name="website" tabIndex={-1} autoComplete="off" aria-hidden className="absolute -left-[9999px]" />
            <Button type="submit" variant="primary" block disabled={busy}>{deposit ? copy.confirmAndPay : copy.confirm}</Button>
            <p className="muted text-sm">{deposit ? copy.payNext(formatCedis(deposit)) : copy.payAtShop}</p>
          </form>
        ) : (
          <div className="grid min-w-0 content-start gap-4">
            {able.length > 0 && (
              <section className="grid min-w-0 gap-1" aria-label={copy.who}>
                <h2>{copy.who}</h2>
                <PersonPicker people={able.map((p) => ({ id: p.id, name: p.name, image: p.photo }))} value={person} onChange={(id) => { setPerson(id); setTime(undefined); }} />
              </section>
            )}
            {extras.length > 0 && (
              <section className="grid gap-2" aria-label={copy.extras}>
                <h2>{copy.extras}</h2>
                <div className="flex flex-wrap gap-2">
                  {extras.map((a) => (
                    <button key={a.id} type="button" className="slot px-4" aria-pressed={addOns.includes(a.id)}
                      onClick={() => { setAddOns((now) => (now.includes(a.id) ? now.filter((x) => x !== a.id) : [...now, a.id])); setTime(undefined); }}>
                      {a.name} · {formatCedis(a.price)}
                    </button>
                  ))}
                </div>
              </section>
            )}
            <TimePicker shop={shop} days={days} value={time?.start} onChange={setTime} onPage={(next) => { setFrom(next); setTime(undefined); }} />
          </div>
        )}
        <Card className="h-fit p-5 md:sticky md:top-6">
          <h2>{copy.summary}</h2>
          {[...chosen, ...picked].map((s) => (
            <div key={s.id} className="flex items-center gap-3 border-b border-[var(--line)] py-3">
              <div className="min-w-0 flex-1"><b className="block">{s.name}</b><small className="muted">{duration(s.minutes)}</small></div>
              <b className="num">{formatCedis(s.price)}</b>
            </div>
          ))}
          <div className="flex justify-between gap-4 border-b border-[var(--line)] py-3">
            <div><small className="muted block">{copy.with}</small><b>{withWhom}</b></div>
            <div className="text-right"><small className="muted block">{copy.when}</small>
              <b className="num">{when ? inShop(shop, when, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : copy.pickTime}</b></div>
          </div>
          <div className="flex justify-between pt-3 text-lg font-bold"><span>{copy.total}</span><span className="num">{formatCedis(price)}</span></div>
          {deposit > 0 && <div className="flex justify-between font-bold"><span>{copy.depositNow}</span><span className="num">{formatCedis(deposit)}</span></div>}
          <p className="muted text-sm">{duration(minutes)}</p>
        </Card>
      </div>
      {!held && (
        <div className="fixed inset-x-3 bottom-[calc(12px+env(safe-area-inset-bottom))] z-20 mx-auto max-w-xl">
          <Button variant="primary" block disabled={!time || busy} onClick={hold} className="shadow-lg disabled:!bg-[var(--tint)] disabled:!opacity-100">
            {time ? `${copy.continue} · ${time.time}` : copy.continue}
          </Button>
        </div>
      )}
      {toast}
    </main>
  );
}

function Hold({ until, time }: { until: number; time: string }) {
  const [left, setLeft] = useState(() => Math.max(0, until - Date.now()));
  useEffect(() => {
    const timer = setInterval(() => setLeft(Math.max(0, until - Date.now())), 1000);
    return () => clearInterval(timer);
  }, [until]);
  const seconds = Math.ceil(left / 1000);
  return (
    <p className="chip justify-self-start">
      <TimerIcon weight="bold" aria-hidden />{seconds ? <>{copy.holding(time)}&nbsp;<b className="num">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</b></> : copy.expired}
    </p>
  );
}
