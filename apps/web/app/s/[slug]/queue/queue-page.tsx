'use client';

import { formatCedis } from '@slate/domain';
import { Button, Card, Field, Skeleton } from '@slate/ui';
import Link from 'next/link';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api } from '../../../api.ts';
import { copy } from '../../copy.ts';
import { useShopLook } from '../../look.ts';

interface Info {
  texts: boolean;
  name: string;
  slug: string;
  accent: string;
  sample: boolean;
  open: boolean;
  waiting: number;
  services: { id: string; name: string; price: number; minutes: number }[];
  people: { id: string; name: string; serviceIds: string[] }[];
}
interface Place { name: string; status: 'waiting' | 'called' | 'seated' | 'left'; ahead: number | null; wait: number | null; person: string | null }

const newToken = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
/** Kept so that scanning the door code again shows the same place. */
const remembered = (slug: string) => `slate.queue.${slug}`;

export default function QueuePage({ slug }: { slug: string }) {
  const base = `/public/${slug}/queue`;
  const [info, setInfo] = useState<Info | null>();
  const [token, setToken] = useState('');
  const [place, setPlace] = useState<Place | null>(null);
  const [service, setService] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useShopLook(info?.accent ?? 'tangerine');

  const look = useCallback(async (secret: string) => {
    const [about, mine] = await Promise.all([api<Info>(base), secret ? api<{ place: Place }>(`${base}/status`, { token: secret }) : null]);
    if (about.status === 404) return setInfo(null);
    if (about.status !== 200) return setError(copy.offline);
    setError('');
    setInfo(about.data);
    if (mine?.status === 200) setPlace(mine.data.place);
  }, [base]);

  useEffect(() => {
    const secret = location.hash.slice(1) || localStorage.getItem(remembered(slug)) || '';
    setToken(secret);
    void look(secret);
    const timer = setInterval(() => void look(secret || location.hash.slice(1)), 15_000);
    return () => clearInterval(timer);
  }, [slug, look]);

  async function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const secret = newToken();
    setBusy(true);
    setError('');
    const res = await api<{ place: Place; error?: string }>(`${base}/join`, {
      token: secret, name: form.get('name'), phone: form.get('phone'), website: form.get('website'),
      serviceId: service || info!.services[0]!.id, personId: form.get('person') || null,
    });
    setBusy(false);
    if (res.status !== 200) {
      return setError(res.data.error === 'bad_phone' ? copy.badPhone : res.data.error === 'closed' ? copy.queueClosed
        : res.data.error === 'full' ? copy.queueFull : res.data.error === 'already' ? copy.alreadyWaiting
          : res.status === 429 ? copy.busy : copy.offline);
    }
    history.replaceState(null, '', `#${secret}`);
    localStorage.setItem(remembered(slug), secret);
    setToken(secret);
    setPlace(res.data.place);
  }

  async function leave() {
    const res = await api<{ place: Place }>(`${base}/leave`, { token });
    if (res.status === 200) setPlace(res.data.place);
  }

  function again() {
    localStorage.removeItem(remembered(slug));
    history.replaceState(null, '', location.pathname);
    setToken('');
    setPlace(null);
  }

  if (info === null) return <main className="mx-auto max-w-md p-4"><p>{copy.notFound}</p></main>;
  const waiting = place?.status === 'waiting' || place?.status === 'called';
  const chosen = info?.services.find((s) => s.id === service) ?? info?.services[0];

  return (
    <main className="mx-auto grid w-full max-w-md gap-4 p-4">
      {!info && !error && <Skeleton height={240} />}
      {!info && error && <p role="alert" className="field-error">{error}</p>}
      {info && (
        <>
          <header className="grid gap-1 pt-4 text-center">
            <h1>{info.name}</h1>
            {!place && <p className="muted">{copy.waitingNow(info.waiting)}</p>}
          </header>
          {place && (
            <Card className="grid gap-3 p-6 text-center">
              <h2>{waiting ? copy.yourPlace : place.status === 'seated' ? copy.seated : copy.leftQueue}</h2>
              {waiting && (
                <div role="status" aria-live="polite" className="grid gap-1">
                  <b className="num queue-wait">{place.status === 'called' ? copy.about(0) : place.wait === null ? '—' : copy.about(place.wait)}</b>
                  <p>{place.status === 'called' ? copy.called : place.wait === null ? copy.noTimeToday : copy.ahead(place.ahead ?? 0)}</p>
                  {place.person && <p className="muted">{copy.with} {place.person}</p>}
                  <p className="muted">{copy.estimate} {copy.keepOpen}{info.texts ? ` ${copy.textWhenNear}` : ''}</p>
                </div>
              )}
              {waiting ? <Button block onClick={leave}>{copy.leaveQueue}</Button> : <Button block onClick={again}>{copy.joinQueue}</Button>}
            </Card>
          )}
          {!place && !info.open && <Card className="p-5 text-center">{copy.queueClosed}</Card>}
          {!place && info.open && chosen && (
            <Card className="p-5">
              <form className="grid gap-4" onSubmit={join}>
                <div className="field">
                  <label htmlFor="q-service">{copy.whichService}</label>
                  <select id="q-service" value={chosen.id} onChange={(e) => setService(e.target.value)}>
                    {info.services.map((s) => <option key={s.id} value={s.id}>{s.name} · {formatCedis(s.price)}</option>)}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="q-person">{copy.who}</label>
                  <select id="q-person" name="person">
                    <option value="">{copy.anyone}</option>
                    {info.people.filter((p) => p.serviceIds.includes(chosen.id)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </div>
                <Field label={copy.yourName} name="name" required maxLength={80} autoComplete="name" />
                <Field label={copy.phone} name="phone" required inputMode="tel" autoComplete="tel" placeholder="024 000 0000" />
                <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden className="sr-only" />
                {error && <p className="field-error" role="alert">{error}</p>}
                <Button type="submit" variant="primary" block disabled={busy}>{copy.join}</Button>
              </form>
            </Card>
          )}
          <p className="text-center"><Link className="btn" href={`/s/${info.slug}`}>{copy.backToShop}</Link></p>
          {info.sample && <p className="muted text-center text-sm">{copy.sample}</p>}
        </>
      )}
    </main>
  );
}
