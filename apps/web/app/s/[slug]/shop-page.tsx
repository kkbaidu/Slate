'use client';

import Link from 'next/link';
import { MapPinIcon, PhoneIcon, ShareNetworkIcon } from '@phosphor-icons/react';
import { formatCedis } from '@slate/domain';
import { BookBar, Card, Chip, duration, IconButton, Pills, ServiceCard, useToast } from '@slate/ui';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { copy } from '../copy.ts';
import { copyLink } from '../copy-link.ts';
import { useShopLook } from '../look.ts';
import { fly } from '../motion.ts';
import type { ShopData } from '../types.ts';

const DAY = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function ShopPage({ shop }: { shop: ShopData }) {
  useShopLook(shop.accent);
  const router = useRouter();
  const [category, setCategory] = useState('All');
  const [cart, setCart] = useState<string[]>([]);
  const [openNow, setOpenNow] = useState<string>();
  const [toast, show] = useToast();
  const bar = useRef<HTMLDivElement>(null);
  const categories = ['All', ...new Set(shop.services.map((s) => s.category))];
  const chosen = shop.services.filter((s) => cart.includes(s.id));

  // Worked out in the browser, so a cached page cannot claim the wrong thing.
  useEffect(() => {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: shop.timeZone, weekday: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date());
    const get = (type: string) => parts.find((p) => p.type === type)!.value;
    const today = shop.hours[DAY.indexOf(get('weekday'))];
    const time = `${get('hour')}:${get('minute')}`;
    setOpenNow(today?.from && today.to && time >= today.from && time < today.to ? copy.openUntil(today.to) : copy.closedNow);
  }, [shop]);

  function toggle(id: string, button: Element) {
    if (cart.includes(id)) return setCart(cart.filter((x) => x !== id));
    const next = [...cart, id];
    if (!shop.people.some((p) => next.every((s) => p.serviceIds.includes(s)))) return show({ message: copy.noTogether });
    setCart(next);
    fly(button.querySelector('img'), bar.current);
  }

  async function share() {
    const data = { title: shop.name, url: location.href };
    if (navigator.share) return void navigator.share(data).catch(() => {});
    await copyLink(data.url, show, copy.copied);
  }

  return (
    <main className="mx-auto max-w-5xl pb-32 md:px-6 md:pt-5">
      <div className="relative">
        {shop.cover ? <img className="h-80 w-full object-cover md:rounded-[32px]" src={shop.cover} alt="" fetchPriority="high" /> : <div className="shop-wash h-52 md:rounded-[32px]" />}
        <IconButton label="Share this page" className="!absolute right-4 top-4" onClick={share}><ShareNetworkIcon weight="bold" aria-hidden /></IconButton>
      </div>
      <Card className="relative z-10 mx-3.5 -mt-11 p-5 md:ml-7 md:max-w-xl">
        <h1>{shop.name}</h1>
        {shop.description && <p className="muted mt-2">{shop.description}</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          {openNow && <Chip tone={openNow === copy.closedNow ? undefined : 'open'}>{openNow}</Chip>}
          {shop.address && <Chip><MapPinIcon weight="bold" aria-hidden />{shop.address}</Chip>}
          {shop.phone && <a className="chip min-h-11" href={`tel:${shop.phone.replace(/\s/g, '')}`}><PhoneIcon weight="bold" aria-hidden />{shop.phone}</a>}
        </div>
      </Card>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-7 px-3.5 pt-7 md:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] md:px-0">
        <section className="grid min-w-0 content-start gap-3" aria-labelledby="services">
          <h2 id="services">{copy.services}</h2>
          {!shop.services.length && <p className="muted">{copy.noServices}</p>}
          {categories.length > 2 && <Pills label="Kind of service" options={categories} value={category} onChange={setCategory} />}
          {shop.services.filter((s) => category === 'All' || s.category === category).map((s) => (
            <ServiceCard key={s.id} name={s.name} minutes={s.minutes} price={s.price} image={s.photo} selected={cart.includes(s.id)} deposit={s.deposit}
              onToggle={(button) => toggle(s.id, button)} />
          ))}
        </section>
        <aside className="grid min-w-0 content-start gap-7">
          {shop.people.length > 0 && (
            <section className="grid gap-3" aria-labelledby="team">
              <h2 id="team">{copy.team}</h2>
              <div className="grid grid-cols-2 gap-3">
                {shop.people.map((p) => (
                  <figure key={p.id}>
                    {p.photo ? <img className="aspect-[4/5] w-full rounded-[22px] object-cover" src={p.photo} alt="" loading="lazy" />
                      : <div className="shop-wash grid aspect-[4/5] place-items-center rounded-[22px]"><span className="display text-5xl" aria-hidden>{p.name.slice(0, 1)}</span></div>}
                    <figcaption className="px-1 pt-2 font-bold">{p.name}<span className="muted block text-sm font-normal">{p.title}</span></figcaption>
                  </figure>
                ))}
              </div>
            </section>
          )}
          <Card className="p-5">
            <h2>{copy.hours}</h2>
            <dl className="mt-3 grid grid-cols-[1fr_auto] gap-x-4 gap-y-2">
              {shop.hours.map((h) => (
                <div key={h.weekday} className="contents">
                  <dt>{DAY[h.weekday - 1]}</dt>
                  <dd className="num text-right font-semibold">{h.from ? `${h.from} – ${h.to}` : copy.closed}</dd>
                </div>
              ))}
            </dl>
            <p className="muted mt-3 text-sm">{copy.freeToChange(shop.cancelNoticeHours)}</p>
            {shop.queue && <Link className="btn mt-3" href={`/s/${shop.slug}/queue`}>{copy.joinQueue}</Link>}
          </Card>
        </aside>
      </div>
      {shop.sample && <p className="muted px-3.5 py-6 text-sm md:px-0">{copy.sample}</p>}

      <div ref={bar} className="fixed inset-x-3 bottom-[calc(12px+env(safe-area-inset-bottom))] z-20 mx-auto max-w-xl">
        <BookBar total={chosen.length ? chosen.reduce((t, s) => t + s.price, 0) : undefined}
          detail={chosen.length ? `${duration(chosen.reduce((t, s) => t + s.minutes, 0))} · ${chosen.map((s) => s.name).join(', ')}` : copy.tapWanted}
          onContinue={() => router.push(`/s/${shop.slug}/book?services=${cart.join(',')}`)} />
      </div>
      {toast}
    </main>
  );
}
