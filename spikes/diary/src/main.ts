import { createCalendar, Interaction, ResourceTimeGrid, type Calendar } from '@event-calendar/core';
import '@event-calendar/core/index.css';
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/figtree';
import '@phosphor-icons/web/bold';
import '@phosphor-icons/web/fill';
import './style.css';
import { CLOSE, load, OPEN, SERVICES, type Booking } from './data.ts';
import { minExtra, minutesOf, refusal } from './rules.ts';

const params = new URLSearchParams(location.search);
const isFull = params.get('full') === '1';
const dark = params.get('dark') === '1';
const { staff, bookings } = load(isFull);
if (dark) document.documentElement.dataset.theme = 'dark';
if (params.get('accent')) document.documentElement.dataset.accent = params.get('accent')!;

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;
const narrow = matchMedia('(max-width: 699px)');
const LONG_PRESS = 350;
let day = 0;
let focus = staff[0]!.id;

const pad = (n: number) => String(n).padStart(2, '0');
const hm = (m: number) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
// Ghana is UTC+0, so today's UTC date is the shop's date.
const today = new Date().toISOString().slice(0, 10);
const dateOf = (d: number) => new Date(Date.parse(today) + d * 86_400_000).toISOString().slice(0, 10);
const dayFrom = (date: Date) => Math.round((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.parse(today)) / 86_400_000);

/** Builds elements without HTML strings, so client names are always plain text. */
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]) {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children);
  return el;
}

const LABEL = { confirmed: 'Booked', arrived: 'Arrived', in_service: 'In the chair', completed: 'Finished', noshow: 'Did not show' };
const ICON = { confirmed: '', arrived: 'hand-waving', in_service: 'scissors', completed: 'check-circle', noshow: 'x-circle' };

function toEvent(b: Booking) {
  return {
    id: b.id,
    resourceIds: [b.who],
    start: `${dateOf(b.day)}T${hm(b.start)}:00`,
    end: `${dateOf(b.day)}T${hm(b.start + minutesOf(b))}:00`,
    title: b.client,
    classNames: ['ev', `ev-${b.status}`, b.override ? 'ev-override' : ''],
    startEditable: b.status !== 'completed' && b.status !== 'noshow',
    durationEditable: b.status !== 'completed' && b.status !== 'noshow',
    styles: [`--c:${SERVICES[b.serviceId].color}`],
    extendedProps: { bookingId: b.id },
  };
}

function content(b: Booking) {
  const s = SERVICES[b.serviceId];
  const icon = b.override ? 'stack-plus' : ICON[b.status];
  const nodes: Node[] = [
    h('b', {}, ...(icon ? [h('i', { className: `ph-fill ph-${icon}`, ariaHidden: 'true' })] : []), b.client),
    h('span', { className: 'what num' }, `${hm(b.start)} · ${s.name}${b.override ? ' · squeezed in' : ''}`),
  ];
  let at = 0;
  for (const step of s.service.steps) {
    if (step.kind === 'processing') {
      const total = minutesOf(b);
      const gap = h('span', { className: 'gap' }, 'Colour developing');
      gap.style.top = `${(at / total) * 100}%`;
      gap.style.height = `${(step.minutes / total) * 100}%`;
      nodes.push(gap);
    }
    at += step.minutes;
  }
  return { domNodes: nodes };
}

/* ---------- toast ---------- */
let timer: ReturnType<typeof setTimeout>;
function toast(message: string, action?: { label: string; run: () => void }) {
  const box = $('#toast');
  box.replaceChildren(h('span', {}, message));
  if (action) box.append(h('button', { type: 'button', onclick: () => { box.classList.remove('on'); action.run(); } }, action.label));
  box.classList.add('on');
  clearTimeout(timer);
  timer = setTimeout(() => box.classList.remove('on'), action ? 6000 : 3000);
}

/* ---------- changes ---------- */
const find = (id: unknown) => bookings.find((b) => b.id === id)!;

function apply(b: Booking, change: Partial<Booking>, message: string) {
  const was = { who: b.who, start: b.start, extra: b.extra, override: b.override };
  Object.assign(b, change);
  refresh();
  toast(message, { label: 'Undo', run: () => { Object.assign(b, was); refresh(); } });
}

/** Returns false if refused; the caller puts the event back. */
function change(b: Booking, to: Partial<Booking>): boolean {
  const next = { ...b, override: false, ...to };
  if (next.who === b.who && next.start === b.start && next.extra === b.extra) return true;
  const name = staff.find((s) => s.id === next.who)!.name;
  const done = next.extra === b.extra ? `Moved to ${hm(next.start)} with ${name}` : `Now ${minutesOf(next)} minutes`;
  const no = refusal(next, staff, bookings);
  if (!no) {
    apply(b, next, done);
    return true;
  }
  toast(no.reason, no.canSqueeze ? { label: 'Squeeze in', run: () => apply(b, { ...next, override: true }, `${done}, squeezed in`) } : undefined);
  return false;
}

/* ---------- calendar ---------- */
function visibleStaff() {
  return narrow.matches ? staff.filter((s) => s.id === focus) : staff;
}

const resources = () =>
  visibleStaff().map((p) => ({ id: p.id, title: p.name, extendedProps: { role: p.role, img: p.img } }));

/** Columns share the width until they would be thinner than a finger can use; then they scroll. */
const columnWidth = () => (!narrow.matches && staff.length * 150 > $('#calendar').clientWidth ? '150px' : undefined);

const events = () => bookings.filter((b) => b.day === day).map(toEvent);

const calendar: Calendar = createCalendar($('#calendar'), [ResourceTimeGrid, Interaction], {
  view: 'resourceTimeGridDay',
  date: today,
  timeZone: 'Africa/Accra',
  headerToolbar: { start: '', center: '', end: '' },
  allDaySlot: false,
  height: '100%',
  slotMinTime: `${hm(OPEN)}:00`,
  slotMaxTime: `${hm(CLOSE)}:00`,
  slotDuration: '01:00:00',
  slotHeight: 90,
  snapDuration: '00:15:00',
  slotLabelFormat: { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' },
  nowIndicator: true,
  scrollTime: isFull ? `${hm(OPEN)}:00` : '09:30:00',
  resources: resources(),
  columnWidth: columnWidth(),
  events: events(),
  // The default is one second, which feels broken. Long enough not to fire while scrolling.
  eventLongPressDelay: LONG_PRESS,
  resourceLabelContent: ({ resource }) => ({
    domNodes: [
      h('img', { src: String(resource.extendedProps?.img), alt: '' }),
      h('span', {}, String(resource.title), h('small', {}, String(resource.extendedProps?.role))),
    ],
  }),
  eventContent: ({ event }) => content(find(event.extendedProps?.bookingId)),
  eventClick: ({ event }) => {
    const b = find(event.extendedProps?.bookingId);
    toast(`${b.client}: ${SERVICES[b.serviceId].name}, ${hm(b.start)}–${hm(b.start + minutesOf(b))}, ${LABEL[b.status].toLowerCase()}`);
  },
  eventDidMount: ({ el, event }) => {
    const b = find(event.extendedProps?.bookingId);
    el.dataset.id = b.id;
    el.setAttribute('aria-label', `${b.client}, ${SERVICES[b.serviceId].name}, ${hm(b.start)}, ${LABEL[b.status]}${b.override ? ', squeezed in' : ''}`);
    // The library has no keyboard drag, so: Alt + arrows move, Alt + Shift + up or down stretches.
    el.onkeydown = (e) => {
      if (!e.altKey || b.status === 'completed' || b.status === 'noshow') return;
      const vertical = { ArrowUp: -15, ArrowDown: 15 }[e.key];
      const sideways = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (!vertical && !sideways) return;
      e.preventDefault();
      if (vertical && e.shiftKey) change(b, { extra: Math.max(minExtra(b), b.extra + vertical) });
      else if (vertical) change(b, { start: b.start + vertical });
      else {
        const person = staff[staff.findIndex((s) => s.id === b.who) + sideways!];
        if (person) change(b, { who: person.id });
      }
      // The card is redrawn after a change, so wait a frame before focusing it again.
      requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-id="${b.id}"]`)?.focus());
    };
  },
  eventDrop: ({ event, newResource, revert }) => {
    const b = find(event.extendedProps?.bookingId);
    const start = event.start.getHours() * 60 + event.start.getMinutes();
    if (!change(b, { start, day: dayFrom(event.start), who: newResource?.id ? String(newResource.id) : b.who })) revert();
  },
  eventResize: ({ event, revert }) => {
    const b = find(event.extendedProps?.bookingId);
    const minutes = Math.round((event.end.getTime() - event.start.getTime()) / 60_000);
    const extra = Math.max(minExtra(b), b.extra + minutes - minutesOf(b));
    if (!change(b, { extra })) revert();
    else refresh();
  },
});

function refresh() {
  calendar.setOption('events', events());
  summary();
}

function summary() {
  const list = bookings.filter((b) => b.day === day);
  const chip = (value: string | number, label: string) => h('span', { className: 'chip' }, h('b', { className: 'num' }, String(value)), label);
  const finished = list.filter((b) => b.status === 'completed').reduce((t, b) => t + SERVICES[b.serviceId].price, 0);
  $('#stats').replaceChildren(
    chip(list.length, 'bookings'),
    chip(list.filter((b) => b.status === 'in_service').length, 'in the chair'),
    chip(list.filter((b) => b.status === 'arrived').length, 'waiting'),
    chip(`GH₵${finished.toLocaleString('en-GB')}`, 'finished'),
  );
  $('#title').textContent = new Date(dateOf(day)).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
}

/* ---------- people (phone) and days ---------- */
function show() {
  calendar.setOption('date', dateOf(day));
  calendar.setOption('resources', resources());
  calendar.setOption('columnWidth', columnWidth());
  $('#who').replaceChildren(
    ...(narrow.matches ? staff : []).map((p) =>
      h('button', { type: 'button', ariaPressed: String(p.id === focus), onclick: () => { focus = p.id; show(); } }, h('img', { src: p.img, alt: '' }), p.name)),
  );
  $('#who [aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  refresh();
}

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-step]')) {
  button.onclick = () => { day += Number(button.dataset.step); show(); };
}
const link = $<HTMLAnchorElement>('#load');
link.textContent = isFull ? 'Sample day' : 'Full day test';
link.href = isFull ? '?' : '?full=1';
narrow.addEventListener('change', show);

// On a phone, swipe sideways between people. A flick over a booking counts too: dragging one
// needs the finger to rest first, so a finger that moves early is not dragging.
// A booking already held keeps the gesture.
let from: { x: number; y: number; at: number; onCard: boolean; movedAt: number } | null = null;
$('.board').addEventListener('touchstart', (e) => {
  const t = e.touches[0]!;
  const target = e.target as Element;
  from = narrow.matches && e.touches.length === 1 && !target.closest('.ec-selected')
    ? { x: t.clientX, y: t.clientY, at: e.timeStamp, onCard: target.closest('.ec-event') !== null, movedAt: Infinity } : null;
}, { passive: true });
$('.board').addEventListener('touchmove', (e) => {
  const t = e.touches[0]!;
  if (from && from.movedAt === Infinity && Math.hypot(t.clientX - from.x, t.clientY - from.y) > 10) from.movedAt = e.timeStamp;
}, { passive: true });
$('.board').addEventListener('touchend', (e) => {
  if (!from) return;
  const t = e.changedTouches[0]!;
  const [dx, dy] = [t.clientX - from.x, t.clientY - from.y];
  const quick = e.timeStamp - from.at < 800 && (!from.onCard || from.movedAt - from.at < LONG_PRESS);
  from = null;
  if (!quick || Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 2) return;
  const person = staff[staff.findIndex((s) => s.id === focus) + (dx < 0 ? 1 : -1)];
  if (person) { focus = person.id; show(); }
}, { passive: true });

show();

// Accra is UTC+0.
const tick = () => $('#calendar').style.setProperty('--now-label', `"${new Date().toISOString().slice(11, 16)}"`);
tick();
setInterval(tick, 30_000);
