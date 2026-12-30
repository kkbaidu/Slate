'use client';

import { CheckIcon, PlusIcon, ScissorsIcon, UsersThreeIcon } from '@phosphor-icons/react';
import { formatCedis } from '@slate/domain';
import { Button } from './basic.tsx';

export const duration = (minutes: number) =>
  minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} hr${minutes % 60 ? ` ${minutes % 60} min` : ''}`;

export function ServiceCard({ name, minutes, price, deposit, image, selected, onToggle }: {
  name: string; minutes: number; price: number; deposit?: number; image?: string | null; selected: boolean; onToggle: (button: HTMLButtonElement) => void;
}) {
  return (
    <button type="button" className="service card" aria-pressed={selected} onClick={(e) => onToggle(e.currentTarget)}>
      {image ? <img src={image} alt="" loading="lazy" /> : <span className="photo-empty" aria-hidden><ScissorsIcon /></span>}
      <span>
        <h3>{name}</h3>
        <span className="muted">{duration(minutes)}{deposit ? ` · ${formatCedis(deposit)} deposit` : ''}</span>
        <span className="price num">{formatCedis(price)}</span>
      </span>
      <span className="add">{selected ? <CheckIcon weight="bold" aria-hidden /> : <PlusIcon weight="bold" aria-hidden />}</span>
    </button>
  );
}

export function PersonPicker({ people, value, onChange }: {
  people: readonly { id: string; name: string; image?: string | null }[]; value: string; onChange: (id: string) => void;
}) {
  return (
    <div className="people" role="group" aria-label="Who with?">
      <button type="button" className="person" aria-pressed={value === 'any'} onClick={() => onChange('any')}>
        <span className="avatar"><UsersThreeIcon weight="bold" aria-hidden /></span>Anyone
      </button>
      {people.map((p) => (
        <button key={p.id} type="button" className="person" aria-pressed={value === p.id} onClick={() => onChange(p.id)}>
          {p.image ? <img className="avatar" src={p.image} alt="" /> : <span className="avatar" aria-hidden>{p.name.slice(0, 1)}</span>}{p.name}
        </button>
      ))}
    </div>
  );
}

export interface Day {
  /** YYYY-MM-DD */
  date: string;
  hasTimes: boolean;
}

const part = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', ...options });

export function DayStrip({ days, value, onChange, today }: {
  days: readonly Day[]; value: string; onChange: (date: string) => void; today?: string;
}) {
  return (
    <div className="days" role="group" aria-label="Day">
      {days.map((d) => (
        <button key={d.date} type="button" className="day" aria-pressed={d.date === value} disabled={!d.hasTimes}
          // Begins with the words on the button, so saying them aloud presses it.
          aria-label={`${d.date === today ? 'Today' : part(d.date, { weekday: 'short' })} ${part(d.date, { day: 'numeric', month: 'long' })}${d.hasTimes ? '' : ', no times'}`}
          onClick={() => onChange(d.date)}>
          <span>{d.date === today ? 'Today' : part(d.date, { weekday: 'short' })}</span>{' '}<b>{part(d.date, { day: 'numeric' })}</b><i />
        </button>
      ))}
    </div>
  );
}

export function SlotGrid({ times, value, onChange }: { times: readonly string[]; value?: string; onChange: (time: string) => void }) {
  return (
    <div className="slots" role="group" aria-label="Time">
      {times.map((t) => <button key={t} type="button" className="slot" aria-pressed={t === value} onClick={() => onChange(t)}>{t}</button>)}
    </div>
  );
}

export function BookBar({ total, detail, onContinue }: { total?: number; detail: string; onContinue: () => void }) {
  return (
    <div className="bookbar">
      <div className="sum">
        <b className="num">{total === undefined ? 'Pick a service' : formatCedis(total)}</b>
        <span>{detail}</span>
      </div>
      <Button variant="primary" disabled={total === undefined} onClick={onContinue}>Choose a time</Button>
    </div>
  );
}
