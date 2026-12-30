'use client';

import { Button, Chip, Field, Sheet, type Notice } from '@slate/ui';
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { api, problem } from '../api.ts';
import { clock, type Change } from './calendar.tsx';
import { LABEL, longDate, type Booking, type Day } from './types.ts';

const cedi = (pesewas: number) => `GH₵${(pesewas / 100).toLocaleString('en-GB')}`;
const NEXT = {
  confirmed: ['arrived', 'Mark arrived'], arrived: ['in_service', 'Start'], in_service: ['completed', 'Finish'],
} as const;

export function DetailSheet({ day, booking, offline, onClose, show, reload, onMove }: {
  day: Day; booking: Booking | undefined; offline: boolean; onClose: () => void; show: (notice: Notice) => void;
  reload: () => Promise<void>; onMove: (booking: Booking, change: Change) => Promise<void>;
}) {
  const [sure, setSure] = useState<'cancelled' | 'no_show' | null>(null);
  const [changing, setChanging] = useState(false);
  useEffect(() => { setSure(null); setChanging(false); }, [booking?.id]);

  async function received(b: Booking) {
    const res = await api<{ outcome?: string }>(`/day/bookings/${b.id}/deposit`, {});
    onClose();
    await reload();
    show({ message: res.data.outcome === 'confirmed' ? 'Deposit received. Booked.'
      : res.data.outcome === 'refunded' ? 'That time has gone. Send the deposit back.' : (problem(res.status) ?? 'That booking has already changed.') });
  }

  async function set(b: Booking, to: string) {
    const res = await api(`/day/bookings/${b.id}/status`, { to });
    onClose();
    await reload();
    if (res.status !== 200) return show({ message: problem(res.status) ?? 'That booking has already changed.' });
    const undo = to === 'arrived' || to === 'in_service'
      ? () => void api(`/day/bookings/${b.id}/undo`, { from: to }).then(reload) : undefined;
    show({ message: `${b.client ?? 'Walk-in'}: ${LABEL[to as Booking['status']]?.toLowerCase() ?? 'booking cancelled'}`, undo });
  }

  function change(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const end = String(form.get('end'));
    void onMove(booking!, {
      personId: String(form.get('person')), date: String(form.get('date')), time: String(form.get('time')),
      ...(end !== booking!.endTime ? { end } : {}),
    });
  }

  const person = day.people.find((p) => p.id === booking?.personId);
  const next = booking && booking.status in NEXT ? NEXT[booking.status as keyof typeof NEXT] : null;
  const open = booking && booking.status !== 'completed' && booking.status !== 'no_show';

  return (
    <Sheet open={Boolean(booking)} title={booking?.client ?? 'Walk-in'} onClose={onClose}>
      {booking && (
        <>
          <p className="row">
            <Chip>{LABEL[booking.status]}</Chip>
            {booking.online && <Chip>Booked online</Chip>}
            {booking.override && <Chip>Squeezed in</Chip>}
          </p>
          <dl className="facts">
            <dt>Service</dt><dd>{booking.services.join(', ') || 'Booking'}</dd>
            <dt>Time</dt><dd className="num">{longDate(booking.date)}, {booking.time} – {booking.endTime}</dd>
            <dt>With</dt><dd>{person?.name}</dd>
            <dt>To pay</dt><dd className="num">{cedi(booking.price)}</dd>
            {booking.deposit && (
              <>
                <dt>Deposit</dt>
                <dd className="num">{cedi(booking.deposit.amount)} {booking.deposit.status === 'paid' ? 'paid' : booking.deposit.status === 'pending' ? 'not yet' : 'to go back'}</dd>
                {booking.deposit.method === 'momo' && booking.deposit.status === 'pending' && <><dt>MoMo reference</dt><dd className="num">{booking.deposit.reference}</dd></>}
              </>
            )}
            {booking.phone && <><dt>Phone</dt><dd><a href={`tel:${booking.phone}`}>{booking.phone}</a></dd></>}
          </dl>
          {booking.clientId && day.may.notes && <Link className="btn" href={`/clients?open=${booking.clientId}`}>History and notes</Link>}
          {!offline && day.may.manage && booking.status === 'awaiting_deposit' && booking.deposit?.method === 'momo' && (
            <Button variant="primary" block onClick={() => received(booking)}>I have the MoMo money</Button>
          )}
          {!offline && next && <Button variant="primary" block onClick={() => set(booking, next[0])}>{next[1]}</Button>}
          {!offline && day.may.manage && (booking.status === 'awaiting_deposit' || booking.status === 'confirmed' || booking.status === 'arrived') && (
            sure ? (
              <Button block onClick={() => set(booking, sure)}>{sure === 'cancelled' ? 'Yes, cancel it' : 'Yes, they did not show'}</Button>
            ) : (
              <div className="row">
                {booking.status === 'confirmed' && <Button onClick={() => setSure('no_show')}>Did not show</Button>}
                <Button onClick={() => setSure('cancelled')}>Cancel booking</Button>
              </div>
            )
          )}
          {!offline && day.may.manage && open && (changing ? (
            <form className="grid gap-3" onSubmit={change}>
              <div className="field">
                <label htmlFor="move-person">With</label>
                <select id="move-person" name="person" defaultValue={booking.personId}>
                  {day.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
              <Field label="Date" name="date" type="date" defaultValue={booking.date} required />
              <Field label="Starts" name="time" type="time" defaultValue={booking.time} required />
              <Field label="Finishes" name="end" type="time" defaultValue={booking.endTime} required />
              <p className="muted">A booked client with a phone number is sent the new time by text.</p>
              <Button type="submit" variant="dark" block>Save the new time</Button>
            </form>
          ) : <Button block onClick={() => setChanging(true)}>Change time or person</Button>)}
        </>
      )}
    </Sheet>
  );
}

/** A walk-in starts at the next free time today; a booking is for any day. */
export function BookingSheet({ day, kind, date, onClose, show, onBooked }: {
  day: Day; kind: 'walk-in' | 'booking' | null; date: string; onClose: () => void; show: (notice: Notice) => void;
  onBooked: (at: { date: string; personId: string }) => Promise<void>;
}) {
  const [service, setService] = useState('');
  const [personId, setPersonId] = useState('');
  const [on, setOn] = useState(date);
  const [time, setTime] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [times, setTimes] = useState<{ time: string; people: string[] }[] | null>(null);
  const [error, setError] = useState('');
  const [squeeze, setSqueeze] = useState(false);
  const walkIn = kind === 'walk-in';
  const chosen = day.services.find((s) => s.id === service) ?? day.services[0];
  const when = walkIn ? day.today : on;

  useEffect(() => {
    if (!kind) return;
    setOn(date < day.today ? day.today : date);
    setName(''); setPhone(''); setTime(''); setError(''); setSqueeze(false); setPersonId('');
    // Only when the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind]);

  useEffect(() => {
    if (!kind || !chosen) return;
    let current = true;
    setTimes(null);
    void api<{ times: { time: string; people: string[] }[] }>(`/day/times?date=${when}&services=${chosen.id}${walkIn ? '&walkIn=1' : ''}`)
      .then((res) => { if (current) setTimes(res.status === 200 ? res.data.times : []); });
    return () => { current = false; };
  }, [kind, chosen, when, walkIn]);

  const able = day.people.filter((p) => chosen && p.serviceIds.includes(chosen.id));
  const person = able.find((p) => p.id === personId) ?? able[0];
  const free = (times ?? []).filter((t) => person && t.people.includes(person.id));
  // The first time each person is free, soonest first.
  const firsts = able.flatMap((p) => {
    const first = times?.find((t) => t.people.includes(p.id));
    return first ? [{ person: p, time: first.time }] : [];
  }).sort((a, b) => a.time.localeCompare(b.time));

  async function book(who: string, at: string) {
    setError('');
    const res = await api<{ id?: string; error?: string; canSqueeze?: boolean }>('/day/book', {
      requestId: crypto.randomUUID(), services: [chosen!.id], personId: who, date: when, time: at,
      name: name.trim() || undefined, phone: phone.trim() || undefined, walkIn, squeeze,
    });
    if (res.status !== 200) {
      if (res.data.canSqueeze) setSqueeze(true);
      return setError(res.data.error === 'bad_phone' ? 'That phone number does not look right.'
        : res.data.error === 'busy' ? `That time is taken or outside working hours.${res.data.canSqueeze ? ' Press again to squeeze it in.' : ''}`
          : (problem(res.status) ?? 'That could not be booked.'));
    }
    onClose();
    await onBooked({ date: when, personId: who });
    show({
      message: `Added: ${day.people.find((p) => p.id === who)?.name} at ${at}`,
      undo: () => void api(`/day/bookings/${res.data.id}/status`, { to: 'cancelled' }).then(() => onBooked({ date: when, personId: who })),
    });
  }

  return (
    <Sheet open={Boolean(kind)} title={walkIn ? 'Walk-in' : 'New booking'} onClose={onClose}>
      {kind && !chosen && <p className="muted">Add your services first.</p>}
      {kind && chosen && (
        <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); if (person) void book(person.id, time || (free[0]?.time ?? '')); }}>
          <div className="row" role="group" aria-label="Service">
            {day.services.map((s) => (
              <button key={s.id} type="button" className="chip-btn" aria-pressed={s.id === chosen.id} onClick={() => { setService(s.id); setTime(''); setSqueeze(false); }}>{s.name}</button>
            ))}
          </div>
          <p className="muted num">{chosen.minutes} min · {cedi(chosen.price)}</p>
          <Field label={walkIn ? 'Name (optional)' : 'Name'} value={name} onChange={(e) => setName(e.target.value)} required={!walkIn} maxLength={80} autoComplete="off" />
          <Field label="Phone (optional)" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="off" />
          {!walkIn && (
            <>
              <div className="field">
                <label htmlFor="book-person">With</label>
                <select id="book-person" value={person?.id ?? ''} onChange={(e) => { setPersonId(e.target.value); setTime(''); setSqueeze(false); }}>
                  {able.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
              <Field label="Date" type="date" value={on} min={day.today} onChange={(e) => { setOn(e.target.value || day.today); setTime(''); setSqueeze(false); }} required />
              <Field label="Time" type="time" value={time || (free[0]?.time ?? '')} onChange={(e) => { setTime(e.target.value); setSqueeze(false); }} required />
              {times && <p className="muted">{free.length ? `First free: ${free[0]!.time}` : 'No times that day.'}</p>}
            </>
          )}
          {error && <p className="field-error" role="alert">{error}</p>}
          {!walkIn && <Button type="submit" variant="primary" block disabled={!person}>{squeeze ? 'Squeeze it in' : 'Book it'}</Button>}
          {walkIn && !times && <p className="muted">Looking for free times…</p>}
          {walkIn && times && !firsts.length && <p>No one is free for this today.</p>}
          {walkIn && firsts.map((f, i) => (
            <Button key={f.person.id} variant={i ? 'quiet' : 'primary'} block onClick={() => book(f.person.id, f.time)}>{f.person.name} at {f.time}</Button>
          ))}
        </form>
      )}
    </Sheet>
  );
}
