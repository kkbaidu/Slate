'use client';

import { formatCedis, toPesewas } from '@slate/domain';
import { Button, Card, Field } from '@slate/ui';
import { useState, type FormEvent } from 'react';
import { api, problem } from '../api.ts';
import { Check, PhotoField, Select, type Photo } from './parts.tsx';

export interface ShopProfile {
  name: string; slug: string; description: string; address: string; phone: string; accent: string;
  cover: string | null; coverUrl: string | null; cancelNoticeHours: number; published: boolean;
}
export interface Service {
  id: string; name: string; category: string; price: number; active: boolean; photo: string | null; photoUrl: string | null;
  minutes: number; waitingMinutes: number; finishMinutes: number; cleanupMinutes: number; needsChair: boolean;
  addOns: { name: string; price: number; minutes: number }[];
}
export interface Person {
  id: string; name: string; title: string; active: boolean; photo: string | null; photoUrl: string | null;
  serviceIds: string[]; days: { weekday: number; from: string; to: string }[];
}
export interface Setup { shop: ShopProfile; chairs: number; services: Service[]; people: Person[] }

type Saved = (message: string) => void;
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const cedis = (pesewas: number) => (pesewas % 100 ? (pesewas / 100).toFixed(2) : String(pesewas / 100));
const why = (status: number) => problem(status) ?? 'That could not be saved. Check the fields and try again.';

export function ShopForm({ shop, onSaved }: { shop: ShopProfile; onSaved: Saved }) {
  const [form, setForm] = useState(shop);
  const [cover, setCover] = useState<Photo>({ url: shop.coverUrl });
  const [error, setError] = useState<{ field: string; message: string }>();
  const set = (patch: Partial<ShopProfile>) => setForm((f) => ({ ...f, ...patch }));
  const at = (field: string) => (error?.field === field ? error.message : undefined);

  async function save(event: FormEvent) {
    event.preventDefault();
    const { name, slug, description, address, phone, accent, cancelNoticeHours } = form;
    const res = await api<{ error?: string; fields?: string[] }>('/setup/shop',
      { name, slug, description, address, phone, accent, cancelNoticeHours, cover: cover.key }, 'PUT');
    if (res.status === 200) { setError(undefined); onSaved('Shop saved'); }
    else if (res.data.error === 'slug_taken') setError({ field: 'slug', message: 'Another shop has this address. Try another.' });
    else setError({ field: res.data.fields?.[0] ?? 'name', message: why(res.status) });
  }

  return (
    <Card className="p-5">
      <form onSubmit={save} className="grid gap-4">
        <Field label="Shop name" value={form.name} onChange={(e) => set({ name: e.target.value })} required maxLength={60} error={at('name')} />
        <Field label="Page address" value={form.slug} onChange={(e) => set({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') })}
          required maxLength={60} error={at('slug')} />
        <p className="muted -mt-2 text-sm break-all">/s/{form.slug}{shop.published && form.slug !== shop.slug ? '. Changing it breaks links you have shared and customers’ booking links.' : ''}</p>
        <Field label="One line about you" value={form.description} onChange={(e) => set({ description: e.target.value })} maxLength={300} error={at('description')} />
        <Field label="Where you are" value={form.address} onChange={(e) => set({ address: e.target.value })} maxLength={160} error={at('address')} />
        <Field label="Shop phone" type="tel" value={form.phone} onChange={(e) => set({ phone: e.target.value })} maxLength={30} error={at('phone')} />
        <Select label="Colour" value={form.accent} onChange={(e) => set({ accent: e.target.value })}>
          <option value="tangerine">Tangerine</option><option value="teal">Teal</option><option value="berry">Berry</option>
        </Select>
        <Select label="Customers can move a booking until" value={form.cancelNoticeHours} onChange={(e) => set({ cancelNoticeHours: Number(e.target.value) })}>
          {[0, 1, 2, 6, 12, 24, 48].map((h) => <option key={h} value={h}>{h ? `${h} hours before` : 'it starts'}</option>)}
        </Select>
        <PhotoField label="Cover photo" value={cover} onChange={setCover} />
        <Button type="submit" variant="primary">Save shop</Button>
      </form>
    </Card>
  );
}

export function ServiceForm({ service, onSaved, onClose }: { service?: Service; onSaved: Saved; onClose: () => void }) {
  const [name, setName] = useState(service?.name ?? '');
  const [category, setCategory] = useState(service?.category ?? '');
  const [price, setPrice] = useState(service ? cedis(service.price) : '');
  const [times, setTimes] = useState({
    minutes: service?.minutes ?? 30, waitingMinutes: service?.waitingMinutes ?? 0,
    finishMinutes: service?.finishMinutes ?? 0, cleanupMinutes: service?.cleanupMinutes ?? 0,
  });
  const [needsChair, setNeedsChair] = useState(service?.needsChair ?? true);
  const [active, setActive] = useState(service?.active ?? true);
  const [photo, setPhoto] = useState<Photo>({ url: service?.photoUrl ?? null });
  const [addOns, setAddOns] = useState((service?.addOns ?? []).map((a) => ({ ...a, price: cedis(a.price) })));
  const [error, setError] = useState('');

  async function save(event: FormEvent) {
    event.preventDefault();
    const amount = toPesewas(price);
    const extras = addOns.map((a) => ({ name: a.name, price: toPesewas(a.price), minutes: a.minutes }));
    if (amount === null || extras.some((a) => a.price === null)) return setError('Enter each price in cedis, such as 60 or 60.50.');
    if (times.finishMinutes && !times.waitingMinutes) return setError('Finishing time comes after waiting time. Add the waiting time or clear it.');
    const res = await api(service ? `/setup/services/${service.id}` : '/setup/services',
      { name, category, price: amount, ...times, needsChair, active, photo: photo.key, addOns: extras }, service ? 'PUT' : 'POST');
    if (res.status === 200) { onSaved('Service saved'); onClose(); }
    else setError(why(res.status));
  }

  const length = (key: keyof typeof times, label: string) => (
    <Field label={label} type="number" min={key === 'minutes' ? 5 : 0} max={720} step={5} value={times[key]}
      onChange={(e) => setTimes((t) => ({ ...t, [key]: Number(e.target.value) }))} />
  );

  return (
    <Card className="p-5">
      <form onSubmit={save} className="grid gap-4">
        <h2>{service ? service.name : 'New service'}</h2>
        <Field label="Service name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} />
        <Field label="Group" placeholder="Barber, Braids, Nails" value={category} onChange={(e) => setCategory(e.target.value)} required maxLength={60} />
        <Field label="Price (GH₵)" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} required />
        {length('minutes', 'Minutes of work')}
        <details>
          <summary className="min-h-11 cursor-pointer font-semibold">Waiting and clean-up time</summary>
          <div className="grid gap-4 pt-2">
            {length('waitingMinutes', 'Waiting minutes (colour developing)')}
            {length('finishMinutes', 'Finishing minutes after the wait')}
            {length('cleanupMinutes', 'Clean-up minutes')}
          </div>
        </details>
        <Check label="Uses a chair" checked={needsChair} onChange={setNeedsChair} />
        <fieldset className="grid gap-3">
          <legend className="font-semibold">Extras customers can add</legend>
          {addOns.map((a, i) => {
            const change = (patch: Partial<typeof a>) => setAddOns((list) => list.map((x, j) => (j === i ? { ...x, ...patch } : x)));
            return (
              <div key={i} className="grid gap-2 rounded-2xl bg-[var(--tint)] p-3">
                <Field label="Extra" value={a.name} onChange={(e) => change({ name: e.target.value })} required />
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Price" inputMode="decimal" value={a.price} onChange={(e) => change({ price: e.target.value })} required />
                  <Field label="Minutes" type="number" min={0} max={240} value={a.minutes} onChange={(e) => change({ minutes: Number(e.target.value) })} />
                </div>
                <Button onClick={() => setAddOns((list) => list.filter((_, j) => j !== i))}>Remove extra</Button>
              </div>
            );
          })}
          <Button onClick={() => setAddOns((list) => [...list, { name: '', price: '', minutes: 10 }])}>Add an extra</Button>
        </fieldset>
        <PhotoField label="Photo" value={photo} onChange={setPhoto} />
        {service && <Check label="Customers can book it" checked={active} onChange={setActive} />}
        {error && <p className="field-error" role="alert">{error}</p>}
        <div className="flex gap-2"><Button type="submit" variant="primary">Save service</Button><Button onClick={onClose}>Close</Button></div>
      </form>
    </Card>
  );
}

export function PersonForm({ person, services, onSaved, onClose }: { person?: Person; services: Service[]; onSaved: Saved; onClose: () => void }) {
  const [name, setName] = useState(person?.name ?? '');
  const [title, setTitle] = useState(person?.title ?? '');
  const [active, setActive] = useState(person?.active ?? true);
  const [photo, setPhoto] = useState<Photo>({ url: person?.photoUrl ?? null });
  const [does, setDoes] = useState<string[]>(person?.serviceIds ?? services.map((s) => s.id));
  const [days, setDays] = useState(DAYS.map((_, i) => {
    const found = person?.days.find((d) => d.weekday === i + 1);
    return { on: person ? Boolean(found) : i < 6, from: found?.from ?? '08:00', to: found?.to ?? '19:00' };
  }));
  const [error, setError] = useState('');

  async function save(event: FormEvent) {
    event.preventDefault();
    const working = days.map((d, i) => ({ ...d, weekday: i + 1 })).filter((d) => d.on);
    if (working.some((d) => d.to <= d.from)) return setError('Each day must end after it starts.');
    const res = await api(person ? `/setup/people/${person.id}` : '/setup/people',
      { name, title, active, photo: photo.key, serviceIds: does, days: working.map(({ weekday, from, to }) => ({ weekday, from, to })) },
      person ? 'PUT' : 'POST');
    if (res.status === 200) { onSaved('Saved'); onClose(); }
    else setError(why(res.status));
  }

  return (
    <Card className="p-5">
      <form onSubmit={save} className="grid gap-4">
        <h2>{person ? person.name : 'New person'}</h2>
        <Field label="Name customers see" value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} />
        <Field label="What they do" placeholder="Barber" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={40} />
        <PhotoField label="Photo" value={photo} onChange={setPhoto} />
        <fieldset>
          <legend className="font-semibold">Services they do</legend>
          {services.map((s) => (
            <Check key={s.id} label={`${s.name} · ${formatCedis(s.price)}`} checked={does.includes(s.id)}
              onChange={(on) => setDoes((list) => (on ? [...list, s.id] : list.filter((x) => x !== s.id)))} />
          ))}
        </fieldset>
        <fieldset className="grid gap-2">
          <legend className="font-semibold">Working hours</legend>
          {days.map((d, i) => {
            const change = (patch: Partial<typeof d>) => setDays((list) => list.map((x, j) => (j === i ? { ...x, ...patch } : x)));
            return (
              <div key={DAYS[i]} className="flex flex-wrap items-center gap-2">
                <div className="w-36"><Check label={DAYS[i]!} checked={d.on} onChange={(on) => change({ on })} /></div>
                {d.on && (
                  <div className="field !flex items-center gap-2">
                    <input type="time" aria-label={`${DAYS[i]} from`} className="!w-32" value={d.from} onChange={(e) => change({ from: e.target.value })} required />
                    <input type="time" aria-label={`${DAYS[i]} to`} className="!w-32" value={d.to} onChange={(e) => change({ to: e.target.value })} required />
                  </div>
                )}
              </div>
            );
          })}
        </fieldset>
        {person && <Check label="Takes bookings" checked={active} onChange={setActive} />}
        {error && <p className="field-error" role="alert">{error}</p>}
        <div className="flex gap-2"><Button type="submit" variant="primary">Save person</Button><Button onClick={onClose}>Close</Button></div>
      </form>
    </Card>
  );
}
