'use client';

/** The queue, for a screen in the shop. Signed-in staff only; it shows first names. */
import { PlusIcon } from '@phosphor-icons/react';
import { Button, Field, Sheet, Skeleton, useToast } from '@slate/ui';
import { useRouter } from 'next/navigation';
import { QRCodeSVG } from 'qrcode.react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, problem } from '../api.ts';
import { StaffNav } from '../staff/nav.tsx';

interface Queue {
  shop: string;
  slug: string;
  open: boolean;
  now: string;
  may: { manage: boolean };
  chairs: { id: string; name: string; photo: string | null; serviceIds: string[]; client: string | null; until: string | null }[];
  services: { id: string; name: string }[];
  line: { id: string; name: string; status: 'waiting' | 'called'; serviceId: string; service: string; personId: string | null; person: string | null; wait: number | null }[];
}

const first = (name: string) => name.split(' ')[0]!;

export default function Board() {
  const router = useRouter();
  const [queue, setQueue] = useState<Queue | null>(null);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [toast, show] = useToast();

  const load = useCallback(async () => {
    const res = await api<Queue>('/day/queue');
    if (res.status === 401) return router.replace('/sign-in');
    if (res.status === 403) return router.replace('/diary');
    if (res.status !== 200) return setError(problem(res.status) ?? 'The queue could not be loaded.');
    setError('');
    setQueue(res.data);
  }, [router]);

  useEffect(() => {
    void load();
    const timer = setInterval(load, 10_000);
    return () => clearInterval(timer);
  }, [load]);

  async function mark(id: string, to: 'waiting' | 'called' | 'left', undo?: 'waiting' | 'called') {
    await api(`/day/queue/${id}`, { to });
    setPicked(null);
    await load();
    if (undo) show({ message: 'Taken off the queue', undo: () => void mark(id, undo) });
  }

  async function seat(id: string, personId: string | null, squeeze = false) {
    const res = await api<{ error?: string; canSqueeze?: boolean }>(`/day/queue/${id}/seat`, { ...(personId ? { personId } : {}), squeeze });
    setPicked(null);
    await load();
    if (res.status === 200) return show({ message: 'In the chair' });
    show({
      message: res.data.error === 'busy' ? 'There is a booking in the way.' : (problem(res.status) ?? 'They cannot be seated now.'),
      ...(res.data.canSqueeze ? { action: { label: 'Squeeze in', run: () => void seat(id, personId, true) } } : {}),
    });
  }

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const element = event.currentTarget;
    const res = await api('/day/queue', { name: form.get('name'), serviceId: form.get('service'), personId: form.get('person') || null });
    if (res.status !== 200) return show({ message: problem(res.status) ?? 'They could not be added.' });
    element.reset();
    setAdding(false);
    await load();
  }

  const entry = queue?.line.find((e) => e.id === picked);
  const link = queue && typeof location !== 'undefined' ? `${location.origin}/s/${queue.slug}/queue` : '';

  return (
    <div className="staff">
      <StaffNav />
      <main className="staff-work board">
        {error && <p className="field-error" role="alert">{error}</p>}
        {!queue && !error && <Skeleton height={320} />}
        {queue && (
          <>
            <header className="board-head">
              <h1>{queue.shop}</h1>
              <span className="board-clock num">{queue.now}</span>
            </header>
            <div className="board-split">
              <div className="grid content-start gap-5">
                <section aria-labelledby="chairs">
                  <h2 id="chairs">In the chair</h2>
                  <ul className="chairs">
                    {queue.chairs.map((c) => (
                      <li key={c.id}>
                        {c.photo ? <img src={c.photo} alt="" /> : <i aria-hidden>{c.name.slice(0, 1)}</i>}
                        <div>
                          <b>{c.name}</b>
                          {c.client ? <span>{first(c.client)} · done about {c.until}</span> : <span className="free">Free now</span>}
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
                {queue.open && (
                  <section className="board-join">
                    <QRCodeSVG value={link} size={120} title="Join the queue" bgColor="transparent" fgColor="#1b1512" />
                    <div><h2>Join the queue</h2><p>Scan with your phone and watch your place.</p></div>
                  </section>
                )}
                {queue.may.manage && (
                  <Button onClick={async () => { await api('/day/queue/open', { open: !queue.open }); await load(); }}>
                    {queue.open ? 'Stop joining by phone' : 'Let customers join by phone'}
                  </Button>
                )}
              </div>
              <section aria-labelledby="next">
                <h2 id="next">Up next</h2>
                <ol className="line">
                  {queue.line.map((e, i) => (
                    <li key={e.id}>
                      <button type="button" disabled={!queue.may.manage} onClick={() => setPicked(e.id)}>
                        <span className="pos num">{i + 1}</span>
                        <span className="who-waits"><b>{first(e.name)}{e.status === 'called' ? ' · called' : ''}</b><small>{e.service}{e.person ? ` · ${e.person}` : ''}</small></span>
                        <b className="num">{e.wait === null ? 'Not today' : e.wait === 0 ? 'Now' : `~${e.wait} min`}</b>
                      </button>
                    </li>
                  ))}
                  {!queue.line.length && <li className="nobody">No one is waiting.</li>}
                </ol>
                {queue.may.manage && <Button block onClick={() => setAdding(true)}><PlusIcon weight="bold" aria-hidden />Add to the queue</Button>}
              </section>
            </div>
          </>
        )}
      </main>
      <Sheet open={adding} title="Add to the queue" onClose={() => setAdding(false)}>
        <form className="grid gap-3" onSubmit={add}>
          <Field label="Name" name="name" required maxLength={80} autoComplete="off" />
          <div className="field">
            <label htmlFor="queue-service">Service</label>
            <select id="queue-service" name="service">{queue?.services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          </div>
          <div className="field">
            <label htmlFor="queue-person">With</label>
            <select id="queue-person" name="person">
              <option value="">Anyone</option>
              {queue?.chairs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <Button type="submit" variant="primary" block>Add them</Button>
        </form>
      </Sheet>
      <Sheet open={Boolean(entry)} title={entry?.name ?? ''} onClose={() => setPicked(null)}>
        {entry && (
          <>
            <p className="muted">{entry.service}</p>
            {queue!.chairs.filter((c) => c.serviceIds.includes(entry.serviceId)).map((c) => (
              <Button key={c.id} variant={c.id === entry.personId ? 'primary' : 'quiet'} block onClick={() => seat(entry.id, c.id)}>Seat with {c.name}</Button>
            ))}
            <Button block onClick={() => mark(entry.id, entry.status === 'called' ? 'waiting' : 'called')}>{entry.status === 'called' ? 'Not called after all' : 'Call them'}</Button>
            <Button block onClick={() => mark(entry.id, 'left', entry.status)}>They left</Button>
          </>
        )}
      </Sheet>
      {toast}
    </div>
  );
}
