'use client';

import { useGSAP } from '@gsap/react';
import { CalendarPlusIcon, LinkIcon, MapPinIcon, PhoneIcon } from '@phosphor-icons/react';
import { calendarFile, formatCedis } from '@slate/domain';
import { Button, Sheet, Skeleton, useToast } from '@slate/ui';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../../api.ts';
import { copy } from '../../copy.ts';
import { copyLink } from '../../copy-link.ts';
import { useShopLook } from '../../look.ts';
import { ripple } from '../../motion.ts';
import { TimePicker } from '../../time-picker.tsx';
import { inShop, type Booking, type Day, type ShopData } from '../../types.ts';

export function Ticket({ shop, fresh }: { shop: ShopData; fresh: boolean }) {
  useShopLook(shop.accent);
  const [token, setToken] = useState<string>();
  const [booking, setBooking] = useState<Booking | null>();
  const [problem, setProblem] = useState('');
  const [sheet, setSheet] = useState<'move' | 'cancel'>();
  const [days, setDays] = useState<Day[] | null>(null);
  const [toast, show] = useToast();
  const root = useRef<HTMLElement>(null);
  const base = `/public/${shop.slug}`;

  useEffect(() => {
    // The secret is after the # so it never reaches a server log.
    const secret = location.hash.slice(1);
    setToken(secret);
    void api<{ booking: Booking }>(`${base}/booking`, { token: secret }).then((res) => {
      if (res.status === 200) setBooking(res.data.booking);
      else if (res.status === 404 || res.status === 400) setBooking(null);
      else setProblem(copy.offline);
    });
  }, [base]);

  useGSAP(() => { if (booking && fresh) ripple([...root.current!.querySelectorAll('[data-part]')], { y: 30, stagger: 0.09, duration: 0.5 }); },
    { scope: root, dependencies: [Boolean(booking)] });

  const loadTimes = useCallback(async (from?: string) => {
    setDays(null);
    const res = await api<{ days: Day[] }>(`${base}/move-times`, { token, from });
    if (res.status === 200) setDays(res.data.days);
    else { setSheet(undefined); show({ message: res.status === 409 ? copy.tooLateToMove : copy.offline }); }
  }, [base, token, show]);

  async function change(path: 'move' | 'cancel', extra: object = {}) {
    const res = await api<{ booking: Booking }>(`${base}/${path}`, { token, ...extra });
    setSheet(undefined);
    if (res.status === 200) { setBooking(res.data.booking); if (path === 'move') show({ message: copy.moved }); }
    else show({ message: res.status === 409 ? copy.taken : copy.offline });
  }

  function addToCalendar(b: Booking) {
    const file = calendarFile({
      id: `${b.start}-${token!.slice(0, 8)}`, start: b.start, end: b.end,
      title: `${b.items.map((i) => i.name).join(' + ')} at ${shop.name}`, location: shop.address || undefined,
    }, Date.now());
    const url = URL.createObjectURL(new Blob([file], { type: 'text/calendar' }));
    Object.assign(document.createElement('a'), { href: url, download: 'booking.ics' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const heading = !booking ? copy.yours : booking.status === 'cancelled' ? copy.cancelled : booking.status === 'expired' ? copy.lapsed
    : fresh && booking.status === 'confirmed' ? copy.booked : copy.yours;
  const over = booking && (booking.status === 'cancelled' || booking.status === 'expired');

  return (
    <main ref={root} className="ticket-page mx-auto grid min-h-dvh max-w-md content-start justify-items-center gap-4 px-4 py-8">
      <h1 className="text-center" data-part>{heading}</h1>
      {booking === undefined && !problem && <Skeleton height={320} />}
      {problem && <p className="field-error" role="alert">{problem}</p>}
      {booking === null && <p className="muted text-center">{copy.notFound}</p>}
      {booking && (
        <>
          <div className={`ticket w-full ${over ? 'opacity-60' : ''}`} data-part>
            <div className="stub">
              <h2>{booking.items.map((i) => i.name).join(' + ')}</h2>
              <p className="muted">{shop.name}{shop.address ? `, ${shop.address}` : ''}</p>
            </div>
            <div className="tear" />
            <dl className="rest">
              <div className="big"><dt>{inShop(shop, booking.start, { weekday: 'long' })}</dt><dd>{inShop(shop, booking.start, { day: 'numeric', month: 'short' })}</dd></div>
              <div className="big"><dt>Time</dt><dd className="num">{inShop(shop, booking.start, { hour: '2-digit', minute: '2-digit' })}</dd></div>
              <div><dt>{copy.with}</dt><dd>{booking.person.name}</dd></div>
              <div><dt>{copy.forWhom}</dt><dd>{booking.name}</dd></div>
              <div><dt>{copy.total}</dt><dd className="num">{formatCedis(booking.price)}</dd></div>
              <div><dt>Pay</dt><dd>At the shop</dd></div>
            </dl>
          </div>
          {booking.status === 'confirmed' && (
            <>
              {fresh && <p className="muted text-center text-sm" data-part>{copy.keepLink}</p>}
              <div className="flex flex-wrap justify-center gap-2" data-part>
                <Button variant="dark" onClick={() => addToCalendar(booking)}><CalendarPlusIcon weight="bold" aria-hidden />{copy.addCalendar}</Button>
                <Button onClick={() => void copyLink(`${location.origin}${location.pathname}#${token}`, show, copy.copied)}>
                  <LinkIcon weight="bold" aria-hidden />{copy.copyLink}
                </Button>
                {shop.address && (
                  <a className="btn" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${shop.name}, ${shop.address}`)}`}>
                    <MapPinIcon weight="bold" aria-hidden />{copy.directions}
                  </a>
                )}
                {shop.phone && <a className="btn" href={`tel:${shop.phone.replace(/\s/g, '')}`}><PhoneIcon weight="bold" aria-hidden />{copy.call}</a>}
              </div>
              <div className="flex flex-wrap justify-center gap-2" data-part>
                {booking.canMove && <Button onClick={() => { setSheet('move'); void loadTimes(); }}>{copy.move}</Button>}
                {booking.canCancel && <Button onClick={() => setSheet('cancel')}>{copy.cancel}</Button>}
              </div>
              {booking.canCancel && !booking.canMove && <p className="muted text-center text-sm">{copy.tooLateToMove}</p>}
            </>
          )}
        </>
      )}
      <Link className="btn" href={`/s/${shop.slug}`}>{over ? copy.bookAgain : copy.backToShop}</Link>

      <Sheet open={sheet === 'move'} title={copy.move} onClose={() => setSheet(undefined)}>
        {sheet === 'move' && <TimePicker shop={shop} days={days} onChange={(t) => void change('move', { start: t.start })} onPage={loadTimes} />}
      </Sheet>
      <Sheet open={sheet === 'cancel'} title={copy.cancel} onClose={() => setSheet(undefined)}>
        <p className="muted">This frees your time for someone else.</p>
        <Button variant="primary" block onClick={() => void change('cancel')}>{copy.confirmCancel}</Button>
      </Sheet>
      {toast}
    </main>
  );
}
