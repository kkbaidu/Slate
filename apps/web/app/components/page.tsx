'use client';

import { CalendarBlankIcon, ShareNetworkIcon } from '@phosphor-icons/react';
import {
  BookBar, Button, Card, Chip, DayStrip, EmptyState, Field, IconButton, PersonPicker, Pills, ServiceCard, Sheet, Skeleton, SlotGrid,
  StatTile, useToast,
} from '@slate/ui';
import { useEffect, useState, type ReactNode } from 'react';

const photo = (id: string) => `https://images.unsplash.com/photo-${id}?w=200&h=200&fit=crop&crop=faces&auto=format&q=70`;
const SERVICES = [
  { id: 'fade', name: 'Haircut and fade', minutes: 45, price: 6000, deposit: 0, image: photo('1567894340315-735d7c361db0') },
  { id: 'knotless', name: 'Knotless braids', minutes: 240, price: 35000, deposit: 10000, image: photo('1572955304332-bf714bd49add') },
];
const PEOPLE = [
  { id: 'kojo', name: 'Kojo', image: photo('1684860078704-5b07ac577c2e') },
  { id: 'ama', name: 'Ama', image: photo('1764265150663-e58dcfc03252') },
];
const DAYS = Array.from({ length: 10 }, (_, i) => ({ date: `2027-01-${String(4 + i).padStart(2, '0')}`, hasTimes: i !== 6 }));
const ACCENTS = ['tangerine', 'teal', 'berry'] as const;
const LOOKS = ['light', 'dark'] as const;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid min-w-0 content-start gap-3" aria-label={title}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

export default function Components() {
  const [accent, setAccent] = useState<(typeof ACCENTS)[number]>('tangerine');
  const [look, setLook] = useState<(typeof LOOKS)[number]>('light');
  const [filter, setFilter] = useState<'All' | 'Barber' | 'Braids'>('All');
  const [cart, setCart] = useState<string[]>([]);
  const [who, setWho] = useState('any');
  const [day, setDay] = useState(DAYS[0]!.date);
  const [time, setTime] = useState<string>();
  const [sheet, setSheet] = useState(false);
  const [toast, show] = useToast();

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.accent = accent;
    root.dataset.theme = look;
    return () => { delete root.dataset.accent; delete root.dataset.theme; };
  }, [accent, look]);

  const chosen = SERVICES.filter((s) => cart.includes(s.id));
  const toggle = (id: string) => setCart((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));

  return (
    <main className="mx-auto grid max-w-5xl grid-cols-[minmax(0,1fr)] gap-8 p-4 pb-28">
      <header className="flex flex-wrap items-center gap-3">
        <div className="mr-auto">
          <h1>Components</h1>
          <p className="muted">Sample content. Nothing here is saved or sent.</p>
        </div>
        <Pills label="Shop colour" options={ACCENTS} value={accent} onChange={setAccent} />
        <Pills label="Light or dark" options={LOOKS} value={look} onChange={setLook} />
      </header>

      <Section title="Buttons and labels">
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary">Confirm booking</Button>
          <Button variant="dark">Add to calendar</Button>
          <Button>Move or cancel</Button>
          <Button variant="primary" disabled>No time picked</Button>
          <IconButton label="Share this page"><ShareNetworkIcon weight="bold" aria-hidden /></IconButton>
          <Chip tone="open">Open until 19:00</Chip>
          <Chip>Oxford Street, Osu</Chip>
        </div>
      </Section>

      <Section title="Services">
        <Pills label="Kind of service" options={['All', 'Barber', 'Braids']} value={filter} onChange={setFilter} />
        <div className="grid gap-3 md:grid-cols-2">
          {SERVICES.filter((s) => filter === 'All' || (filter === 'Barber') === (s.id === 'fade')).map((s) => (
            <ServiceCard key={s.id} {...s} selected={cart.includes(s.id)} onToggle={() => toggle(s.id)} />
          ))}
        </div>
      </Section>

      <Section title="Who and when">
        <PersonPicker people={PEOPLE} value={who} onChange={setWho} />
        <DayStrip days={DAYS} value={day} onChange={setDay} />
        <SlotGrid times={['09:00', '09:15', '09:30', '10:45', '11:00', '14:00', '16:30']} value={time} onChange={setTime} />
      </Section>

      <div className="grid gap-8 md:grid-cols-2">
        <Section title="Forms">
          <Card className="grid gap-4 p-5">
            <Field label="Your name" name="name" autoComplete="off" />
            <Field label="Phone number" name="phone" type="tel" defaultValue="024" error="Enter a 10-digit phone number." />
          </Card>
        </Section>
        <Section title="Panels and messages">
          <div className="flex flex-wrap gap-3">
            <Button onClick={() => setSheet(true)}>Open a panel</Button>
            <Button onClick={() => show({ message: 'Moved to 14:00', undo: () => show({ message: 'Put back' }) })}>Show a message</Button>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <StatTile value="16" label="bookings today" />
            <StatTile value="GH₵420" label="finished" />
          </div>
        </Section>
        <Section title="Nothing to show">
          <EmptyState icon={<CalendarBlankIcon aria-hidden />} title="No times today" action={<Button variant="primary">See tomorrow</Button>}>
            The next free day is Tuesday.
          </EmptyState>
        </Section>
        <Section title="Loading">
          <Skeleton height={96} />
          <Skeleton height={48} />
        </Section>
      </div>

      <div className="fixed inset-x-3 bottom-3 z-20 mx-auto max-w-xl">
        <BookBar total={chosen.length ? chosen.reduce((t, s) => t + s.price, 0) : undefined}
          detail={chosen.length ? chosen.map((s) => s.name).join(', ') : 'Tap the ones you want'}
          onContinue={() => show({ message: 'This is a sample.' })} />
      </div>
      <Sheet open={sheet} title="Kwame B." onClose={() => setSheet(false)}>
        <p className="muted">Haircut and fade, 11:00 to 11:45.</p>
        <Button variant="primary" block>Mark arrived</Button>
      </Sheet>
      {toast}
    </main>
  );
}
