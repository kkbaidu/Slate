'use client';

/** The diary grid: EventCalendar (ADR 3), with our keyboard moves, swipe between people and look. */
import { createCalendar, destroyCalendar, Interaction, ResourceTimeGrid, TimeGrid, type Calendar } from '@event-calendar/core';
import { useEffect, useRef } from 'react';
import { LABEL, type Booking, type Day, type Person } from './types.ts';

const LONG_PRESS = 350;
const COLOURS = ['#e8590c', '#0b7a6e', '#b5215a', '#5f3dc4', '#1971c2', '#8f6b00'];
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
export const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const movable = (b: Booking) => b.status === 'confirmed' || b.status === 'arrived' || b.status === 'in_service';

export interface Change { personId: string; date: string; time: string; end?: string }

interface Props {
  day: Day;
  date: string;
  week: boolean;
  /** Columns to draw: everyone, or one person on a phone and in the week view. */
  people: Person[];
  canMove: boolean;
  onOpen: (booking: Booking) => void;
  /** Returns false to put the card back. */
  onMove: (booking: Booking, change: Change) => Promise<boolean>;
  onSwipe: (step: 1 | -1) => void;
}

/** Text goes in as text nodes, so a client's name is never read as HTML. */
function node(tag: string, className: string, ...children: (Node | string)[]) {
  const el = document.createElement(tag);
  el.className = className;
  el.append(...children);
  return el;
}

export default function DiaryCalendar(props: Props) {
  const host = useRef<HTMLDivElement>(null);
  const calendar = useRef<Calendar | null>(null);
  const live = useRef(props);
  live.current = props;

  useEffect(() => {
    const element = host.current!;
    const find = (id: unknown) => live.current.day.bookings.find((b) => b.id === id)!;
    const colourOf = (b: Booking) => {
      const at = live.current.day.services.findIndex((s) => s.name === b.services[0]);
      return COLOURS[Math.max(0, at) % COLOURS.length];
    };
    const move = async (b: Booking, change: Partial<Change>, revert?: () => void) => {
      if (!(await live.current.onMove(b, { personId: b.personId, date: b.date, time: b.time, ...change }))) revert?.();
    };

    calendar.current = createCalendar(element, [ResourceTimeGrid, TimeGrid, Interaction], {
      view: 'resourceTimeGridDay',
      headerToolbar: { start: '', center: '', end: '' },
      allDaySlot: false,
      height: '100%',
      slotDuration: '01:00:00',
      slotHeight: 120,
      snapDuration: '00:15:00',
      slotLabelFormat: { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' },
      dayHeaderFormat: { weekday: 'short', day: 'numeric' },
      nowIndicator: true,
      eventLongPressDelay: LONG_PRESS,
      resourceLabelContent: ({ resource }) => {
        const person = live.current.people.find((p) => p.id === resource.id);
        const avatar = person?.photo
          ? Object.assign(document.createElement('img'), { src: person.photo, alt: '' })
          : node('i', 'avatar', String(resource.title).slice(0, 1));
        return { domNodes: [avatar, node('span', '', String(resource.title), node('small', '', person?.title ?? ''))] };
      },
      eventContent: ({ event }) => {
        const b = find(event.extendedProps?.bookingId);
        if (!b) return { domNodes: [] };
        const nodes: Node[] = [
          node('b', '', b.client ?? 'Walk-in'),
          node('span', 'what num', `${b.time} · ${b.services.join(', ') || 'Booking'}${b.override ? ' · squeezed in' : ''}`),
          ...(b.status === 'confirmed' ? [] : [node('span', 'state', LABEL[b.status])]),
        ];
        for (const gap of b.gaps) {
          const el = node('span', 'gap', 'Free while it develops');
          el.style.top = `${(gap.from / b.minutes) * 100}%`;
          el.style.height = `${((gap.to - gap.from) / b.minutes) * 100}%`;
          nodes.push(el);
        }
        return { domNodes: nodes };
      },
      eventClick: ({ event }) => live.current.onOpen(find(event.extendedProps?.bookingId)),
      eventDidMount: ({ el, event }) => {
        const b = find(event.extendedProps?.bookingId);
        if (!b) return;
        el.dataset.id = b.id;
        el.style.setProperty('--c', colourOf(b)!);
        el.tabIndex = 0;
        el.setAttribute('role', 'button');
        // Says what the card shows, in the same order, so voice control can press it.
        const shown = `${b.client ?? 'Walk-in'}, ${b.time} · ${b.services.join(', ') || 'Booking'}${b.override ? ' · squeezed in' : ''}`;
        el.setAttribute('aria-label', `${shown}, ${LABEL[b.status]}${b.gaps.map(() => ', Free while it develops').join('')}`);
        // The library has no keyboard drag, so: Alt + arrows move, Alt + Shift + up or down stretches.
        el.onkeydown = (e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); live.current.onOpen(b); return; }
          if (!e.altKey || !movable(b) || !live.current.canMove) return;
          const vertical = { ArrowUp: -15, ArrowDown: 15 }[e.key];
          const sideways = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
          if (!vertical && !sideways) return;
          e.preventDefault();
          if (vertical && e.shiftKey) void move(b, { end: clock(minutes(b.endTime) + vertical) });
          else if (vertical) void move(b, { time: clock(minutes(b.time) + vertical) });
          else {
            const { people } = live.current.day;
            const person = people[people.findIndex((p) => p.id === b.personId) + sideways!];
            if (person) void move(b, { personId: person.id });
          }
        };
      },
      eventDrop: ({ event, newResource, revert }) => {
        const start = event.start;
        const date = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`;
        void move(find(event.extendedProps?.bookingId), {
          date, time: clock(start.getHours() * 60 + start.getMinutes()), ...(newResource?.id ? { personId: String(newResource.id) } : {}),
        }, revert);
      },
      eventResize: ({ event, revert }) =>
        void move(find(event.extendedProps?.bookingId), { end: clock(event.end.getHours() * 60 + event.end.getMinutes()) }, revert),
    });

    // On a phone, swipe sideways between people. Dragging a card needs the finger to rest first,
    // so a finger that moves early is swiping.
    let from: { x: number; y: number; at: number; onCard: boolean; movedAt: number } | null = null;
    const start = (e: TouchEvent) => {
      const t = e.touches[0]!;
      const target = e.target as Element;
      from = e.touches.length === 1 && !target.closest('.ec-selected')
        ? { x: t.clientX, y: t.clientY, at: e.timeStamp, onCard: target.closest('.ec-event') !== null, movedAt: Infinity } : null;
    };
    const during = (e: TouchEvent) => {
      const t = e.touches[0]!;
      if (from && from.movedAt === Infinity && Math.hypot(t.clientX - from.x, t.clientY - from.y) > 10) from.movedAt = e.timeStamp;
    };
    const end = (e: TouchEvent) => {
      if (!from) return;
      const t = e.changedTouches[0]!;
      const [dx, dy] = [t.clientX - from.x, t.clientY - from.y];
      const quick = e.timeStamp - from.at < 800 && (!from.onCard || from.movedAt - from.at < LONG_PRESS);
      from = null;
      if (quick && Math.abs(dx) >= 60 && Math.abs(dx) >= Math.abs(dy) * 2) live.current.onSwipe(dx < 0 ? 1 : -1);
    };
    element.addEventListener('touchstart', start, { passive: true });
    element.addEventListener('touchmove', during, { passive: true });
    element.addEventListener('touchend', end, { passive: true });
    return () => {
      element.removeEventListener('touchstart', start);
      element.removeEventListener('touchmove', during);
      element.removeEventListener('touchend', end);
      void destroyCalendar(calendar.current!);
      calendar.current = null;
    };
  }, []);

  const { day, date, week, people, canMove } = props;
  useEffect(() => {
    const cal = calendar.current!;
    const last = new Date(Date.parse(`${date}T00:00:00Z`) + 6 * 86_400_000).toISOString().slice(0, 10);
    const shown = new Set(people.map((p) => p.id));
    cal.setOption('timeZone', day.timeZone);
    cal.setOption('view', week ? 'timeGridWeek' : 'resourceTimeGridDay');
    cal.setOption('date', date);
    // The week starts on the chosen day.
    cal.setOption('firstDay', new Date(`${date}T00:00:00Z`).getUTCDay() as 0);
    cal.setOption('slotMinTime', `${day.opens.slice(0, 2)}:00:00`);
    cal.setOption('slotMaxTime', `${clock(Math.min(24 * 60, Math.ceil(minutes(day.closes) / 60) * 60))}:00`);
    cal.setOption('scrollTime', date === day.today ? `${clock(Math.max(0, minutes(day.now) - 60))}:00` : `${day.opens}:00`);
    cal.setOption('resources', week ? [] : people.map((p) => ({ id: p.id, title: p.name })));
    const width = host.current!.clientWidth;
    cal.setOption('columnWidth', !week && people.length > 1 && people.length * 160 > width ? '160px' : undefined);
    cal.setOption('events', day.bookings
      .filter((b) => b.status !== 'no_show' && shown.has(b.personId) && (week ? b.date >= date && b.date <= last : b.date === date))
      .map((b) => ({
        id: `${b.id}:${b.personId}`, resourceIds: [b.personId], title: b.client ?? 'Walk-in',
        start: `${b.date}T${b.time}:00`, end: `${b.date}T${b.endTime}:00`,
        classNames: ['ev', `ev-${b.status}`, b.override ? 'ev-override' : ''],
        startEditable: canMove && movable(b), durationEditable: canMove && movable(b),
        extendedProps: { bookingId: b.id },
      })));
    host.current!.style.setProperty('--now-label', `"${day.now}"`);
  }, [day, date, week, people, canMove]);

  return <div ref={host} className="diary-grid" />;
}
