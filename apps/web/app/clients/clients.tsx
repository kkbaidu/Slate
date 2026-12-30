'use client';

import { AddressBookIcon, TrashIcon } from '@phosphor-icons/react';
import { Button, Chip, EmptyState, Field, IconButton, Sheet, Skeleton } from '@slate/ui';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, problem } from '../api.ts';
import { LABEL, longDate, type Booking } from '../diary/types.ts';
import { StaffNav } from '../staff/nav.tsx';

interface Row { id: string; name: string; phone: string; visits: number; noShows: number }
interface Client {
  id: string; name: string; phone: string; mayNote: boolean;
  visits: { id: string; status: string; price: number; date: string; time: string; person: string; services: string[] }[];
  notes: { id: string; body: string; createdAt: string }[];
}
const times = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export default function Clients() {
  const router = useRouter();
  const asked = useSearchParams().get('open');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [client, setClient] = useState<Client | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    const timer = setTimeout(async () => {
      const res = await api<{ clients: Row[] }>(`/clients?q=${encodeURIComponent(search)}`);
      if (!current) return;
      if (res.status === 401) return router.replace('/sign-in');
      if (res.status === 403) return router.replace('/diary');
      if (res.status !== 200) return setError(problem(res.status) ?? 'Clients could not be loaded.');
      setError('');
      setRows(res.data.clients);
    }, search ? 250 : 0);
    return () => { current = false; clearTimeout(timer); };
  }, [search, router]);

  const open = useCallback(async (id: string) => {
    const res = await api<Client>(`/clients/${id}`);
    if (res.status === 200) setClient(res.data);
  }, []);
  useEffect(() => { if (asked) void open(asked); }, [asked, open]);

  async function addNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const res = await api(`/clients/${client!.id}/notes`, { body: new FormData(element).get('note') });
    if (res.status !== 200) return setError(problem(res.status) ?? 'The note was not saved.');
    element.reset();
    await open(client!.id);
  }

  return (
    <div className="staff">
      <StaffNav />
      <main className="staff-work">
        <h1>Clients</h1>
        <Field label="Search by name or phone" type="search" value={search} onChange={(e) => setSearch(e.target.value)} autoComplete="off" />
        {error && <p className="field-error" role="alert">{error}</p>}
        {!rows && !error && <Skeleton height={160} />}
        {rows?.length === 0 && (
          <EmptyState icon={<AddressBookIcon aria-hidden />} title={search ? 'No one matches' : 'No clients yet'}>
            {search ? 'Try part of the name or number.' : 'People appear here once they book with a phone number.'}
          </EmptyState>
        )}
        <ul className="grid gap-3">
          {rows?.map((r) => (
            <li key={r.id}>
              <button type="button" className="card flex w-full items-center gap-3 p-4 text-left" onClick={() => open(r.id)}>
                <span className="min-w-0 flex-1"><b className="block">{r.name}</b><span className="muted num">{r.phone}</span></span>
                <Chip>{times(r.visits, 'visit')}</Chip>
                {r.noShows > 0 && <Chip>Missed {r.noShows}</Chip>}
              </button>
            </li>
          ))}
        </ul>
      </main>
      <Sheet open={Boolean(client)} title={client?.name ?? ''} onClose={() => setClient(null)}>
        {client && (
          <>
            <a className="btn" href={`tel:${client.phone}`}>{client.phone}</a>
            {client.mayNote && (
              <section className="grid gap-2" aria-label="Notes">
                <h3>Notes</h3>
                <p className="muted">Preferences and allergies. Write only what you need.</p>
                {client.notes.map((n) => (
                  <p key={n.id} className="flex items-start gap-2">
                    <span className="min-w-0 flex-1 break-words">{n.body}</span>
                    <IconButton label={`Delete note: ${n.body.slice(0, 40)}`} onClick={async () => { await api(`/clients/${client.id}/notes/${n.id}`, {}, 'DELETE'); await open(client.id); }}>
                      <TrashIcon weight="bold" aria-hidden />
                    </IconButton>
                  </p>
                ))}
                <form className="grid gap-2" onSubmit={addNote}>
                  <Field label="New note" name="note" required maxLength={500} autoComplete="off" />
                  <Button type="submit" variant="dark" block>Save note</Button>
                </form>
              </section>
            )}
            <section className="grid gap-2" aria-label="Visits">
              <h3>Visits</h3>
              {client.visits.map((v) => (
                <div key={v.id} className="flex items-center gap-3">
                  <span className="min-w-0 flex-1"><b className="block">{v.services.join(', ') || 'Booking'}</b><span className="muted">{longDate(v.date)}, {v.time} · {v.person}</span></span>
                  <Chip>{LABEL[v.status as Booking['status']] ?? 'Cancelled'}</Chip>
                </div>
              ))}
              {!client.visits.length && <p className="muted">No visits yet.</p>}
            </section>
          </>
        )}
      </Sheet>
    </div>
  );
}
