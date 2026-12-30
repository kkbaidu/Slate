'use client';

import { CaretLeftIcon, CaretRightIcon, PlusIcon } from '@phosphor-icons/react';
import { Button, IconButton, Skeleton, useToast } from '@slate/ui';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, problem } from '../api.ts';
import { StaffNav } from '../staff/nav.tsx';
import type { Change } from './calendar.tsx';
import { forgetWeek, savedWeek, saveWeek } from './saved.ts';
import { BookingSheet, DetailSheet } from './sheets.tsx';
import { addDays, longDate, type Booking, type Day } from './types.ts';

// The calendar library needs a real page to draw on.
const DiaryCalendar = dynamic(() => import('./calendar.tsx'), { ssr: false, loading: () => <Skeleton height={420} /> });

export default function Diary() {
  const router = useRouter();
  const [day, setDay] = useState<Day | null>(null);
  const [date, setDate] = useState('');
  const [week, setWeek] = useState(false);
  const [focus, setFocus] = useState('');
  const [narrow, setNarrow] = useState(false);
  const [offlineSince, setOfflineSince] = useState('');
  const [error, setError] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState<'walk-in' | 'booking' | null>(null);
  const [toast, show] = useToast();
  const pointerDown = useRef(false);

  useEffect(() => {
    const query = matchMedia('(max-width: 699px)');
    const change = () => setNarrow(query.matches);
    change();
    query.addEventListener('change', change);
    // Only the built app caches itself; the development server changes under it.
    if (process.env.NODE_ENV === 'production' && navigator.serviceWorker) {
      void navigator.serviceWorker.register('/sw.js');
      void navigator.serviceWorker.ready.then((worker) => {
        const loaded = performance.getEntriesByType('resource').map((r) => r.name).filter((n) => n.includes('/_next/static/'));
        worker.active?.postMessage({ type: 'keep', urls: [location.pathname, ...loaded] });
      });
    }
    return () => query.removeEventListener('change', change);
  }, []);

  const load = useCallback(async () => {
    const coming = await api<Day>('/day?days=7');
    if (coming.status === 401) { forgetWeek(); return router.replace('/sign-in'); }
    if (coming.status === 403) return router.replace('/account');
    if (coming.status !== 200) {
      const saved = savedWeek();
      if (!saved) return setError(problem(coming.status) ?? 'The diary could not be loaded.');
      setOfflineSince(saved.at);
      setDay(saved.day);
      return setDate((d) => d || saved.day.from);
    }
    saveWeek(coming.data);
    setOfflineSince('');
    setError('');
    const from = date || coming.data.today;
    const within = from >= coming.data.from && addDays(from, week ? 6 : 0) <= addDays(coming.data.from, 6);
    const shown = within ? coming : await api<Day>(`/day?from=${from}&days=7`);
    if (shown.status === 200) setDay(shown.data);
    if (!date) setDate(from);
  }, [router, date, week]);

  useEffect(() => {
    void load();
    // Fresh every half minute, but never under a finger that is dragging.
    const timer = setInterval(() => { if (!pointerDown.current && !document.hidden) void load(); }, 30_000);
    const down = () => { pointerDown.current = true; };
    const up = () => { pointerDown.current = false; };
    addEventListener('pointerdown', down);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
    addEventListener('online', load);
    return () => {
      clearInterval(timer);
      removeEventListener('pointerdown', down);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      removeEventListener('online', load);
    };
  }, [load]);

  const alone = narrow || week;
  const person = day?.people.find((p) => p.id === focus) ?? day?.people[0];
  const people = useMemo(() => (!day ? [] : alone && person ? [person] : day.people), [day, alone, person]);
  const offline = offlineSince !== '';
  const canMove = Boolean(day?.may.manage) && !offline;

  const send = async (path: string, body: unknown) => {
    const res = await api<{ error?: string; canSqueeze?: boolean }>(path, body);
    if (res.status !== 200) void load();
    return res;
  };

  /** Moves or stretches, offering to squeeze in when the time is taken. */
  async function move(booking: Booking, change: Change, squeeze = false): Promise<boolean> {
    if (change.date === booking.date && change.time === booking.time && change.personId === booking.personId && (change.end ?? booking.endTime) === booking.endTime) return true;
    const res = await send(`/day/bookings/${booking.id}/move`, { ...change, squeeze });
    if (res.status === 200) {
      const name = day!.people.find((p) => p.id === change.personId)?.name;
      const was = { personId: booking.personId, date: booking.date, time: booking.time, ...(change.end ? { end: booking.endTime } : {}) };
      show({
        message: change.end ? `Now finishes at ${change.end}` : `Moved to ${change.time} with ${name}`,
        undo: () => void send(`/day/bookings/${booking.id}/move`, { ...was, squeeze: booking.override }).then(load),
      });
      await load();
      return true;
    }
    const why = res.data.error === 'cannot_do' ? 'They do not do that service.'
      : res.data.error === 'too_short' ? 'That is too short.'
        : res.data.error === 'busy' ? 'That time is taken.' : (problem(res.status) ?? 'That booking cannot be moved.');
    show({ message: why, ...(res.data.canSqueeze ? { action: { label: 'Squeeze in', run: () => void move(booking, change, true) } } : {}) });
    return false;
  }

  if (!day || !date) {
    return <div className="staff"><StaffNav /><main className="staff-work">{error ? <p className="field-error" role="alert">{error}</p> : <Skeleton height={420} />}</main></div>;
  }

  const listed = day.bookings.filter((b) => b.date === date && (day.may.everyone || b.personId === person?.id));
  const count = (status: Booking['status']) => listed.filter((b) => b.status === status).length;
  const finished = listed.filter((b) => b.status === 'completed').reduce((t, b) => t + b.price, 0);
  const opened = day.bookings.find((b) => b.id === open);
  const step = (by: number) => setDate(addDays(date, by * (week ? 7 : 1)));

  return (
    <div className="staff">
      <StaffNav everyone={day.may.everyone} />
      <main className="staff-work">
        {offline && (
          <p className="offline" role="status">
            Offline. Showing what was saved at {new Date(offlineSince).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}. Changes need the internet.
          </p>
        )}
        <div className="diary-head">
          <h1>{week ? `Week from ${longDate(date)}` : longDate(date)}</h1>
          <IconButton label={week ? 'Week before' : 'Day before'} onClick={() => step(-1)}><CaretLeftIcon weight="bold" aria-hidden /></IconButton>
          {date !== day.today && <button type="button" className="chip-btn" onClick={() => setDate(day.today)}>Today</button>}
          <IconButton label={week ? 'Week after' : 'Day after'} onClick={() => step(1)}><CaretRightIcon weight="bold" aria-hidden /></IconButton>
          <button type="button" className="chip-btn" aria-pressed={week} onClick={() => setWeek(!week)}>Week</button>
        </div>
        {canMove && (
          <div className="row">
            <Button variant="primary" onClick={() => setAdding('walk-in')}><PlusIcon weight="bold" aria-hidden />Walk-in</Button>
            <Button onClick={() => setAdding('booking')}>Book</Button>
          </div>
        )}
        <div className="strip" aria-label="This day">
          <span className="chip"><b className="num">{listed.filter((b) => b.status !== 'no_show').length}</b>bookings</span>
          <span className="chip"><b className="num">{count('in_service')}</b>in the chair</span>
          <span className="chip"><b className="num">{count('arrived')}</b>waiting</span>
          <span className="chip"><b className="num">{count('no_show')}</b>did not show</span>
          <span className="chip"><b className="num">GH₵{(finished / 100).toLocaleString('en-GB')}</b>finished</span>
        </div>
        {alone && day.people.length > 1 && (
          <div className="strip who" role="group" aria-label="Whose diary">
            {day.people.map((p) => (
              <button key={p.id} type="button" aria-pressed={p.id === person?.id} onClick={() => setFocus(p.id)}>
                {p.photo ? <img src={p.photo} alt="" /> : <i className="avatar">{p.name.slice(0, 1)}</i>}{p.name}
              </button>
            ))}
          </div>
        )}
        <DiaryCalendar
          day={day} date={date} week={week} people={people} canMove={canMove} onOpen={(b) => setOpen(b.id)} onMove={move}
          onSwipe={(by) => {
            if (!narrow) return;
            const next = day.people[day.people.findIndex((p) => p.id === person?.id) + by];
            if (next) setFocus(next.id);
          }}
        />
        {!day.people.length && <p className="muted">Add your team in Set up your shop to see the diary.</p>}
      </main>
      <DetailSheet
        day={day} booking={opened} offline={offline} onClose={() => setOpen(null)} show={show} reload={load}
        onMove={async (booking, change) => { if (await move(booking, change)) setOpen(null); }}
      />
      <BookingSheet
        day={day} kind={adding} date={date} onClose={() => setAdding(null)} show={show}
        onBooked={async (at) => { setDate(at.date); setFocus(at.personId); await load(); }}
      />
      {toast}
    </div>
  );
}
