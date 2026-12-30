'use client';

import { useGSAP } from '@gsap/react';
import { CaretLeftIcon, CaretRightIcon, LightningIcon, MoonIcon, SunHorizonIcon, SunIcon } from '@phosphor-icons/react';
import { Button, DayStrip, Skeleton, SlotGrid } from '@slate/ui';
import { useRef, useState } from 'react';
import { copy } from './copy.ts';
import { ripple } from './motion.ts';
import { dayName, type Day, type ShopData } from './types.ts';

const PERIODS = [
  { label: copy.morning, Icon: SunHorizonIcon, from: '00:00', to: '12:00' },
  { label: copy.afternoon, Icon: SunIcon, from: '12:00', to: '17:00' },
  { label: copy.evening, Icon: MoonIcon, from: '17:00', to: '24:00' },
];

/** The next free time first, then a day strip and that day's times. */
export function TimePicker({ shop, days, value, onChange, onPage }: {
  shop: ShopData; days: Day[] | null; value?: number; onChange: (time: Day['times'][number]) => void; onPage: (from: string | undefined) => void;
}) {
  const [picked, setPicked] = useState<string>();
  const [pages, setPages] = useState<string[]>([]);
  const root = useRef<HTMLDivElement>(null);
  const day = days?.find((d) => d.date === picked && d.times.length) ?? days?.find((d) => d.times.length) ?? days?.[0];
  useGSAP(() => ripple([...root.current!.querySelectorAll('.slot')]), { scope: root, dependencies: [day?.date, days] });

  const first = days?.flatMap((d) => d.times.map((t) => ({ ...t, date: d.date })))[0];
  const name = (id: string) => shop.people.find((p) => p.id === id)?.name ?? '';
  const today = new Date().toLocaleDateString('en-CA', { timeZone: shop.timeZone });
  const turn = (to: string[]) => { setPages(to); setPicked(undefined); onPage(to.at(-1)); };
  const nextPage = () => {
    const after = new Date(`${days!.at(-1)!.date}T00:00:00Z`);
    after.setUTCDate(after.getUTCDate() + 1);
    turn([...pages, after.toISOString().slice(0, 10)]);
  };

  return (
    <div ref={root} className="grid min-w-0 gap-3">
      {!days || !day ? <Skeleton height={720} label="Finding times" /> : (
        <>
          <div className="flex items-center justify-between gap-2">
            <h2>{dayName(day.date, { month: 'long', year: 'numeric' })}</h2>
            <div className="flex gap-2">
              <button type="button" className="icon-btn" aria-label={copy.earlier} disabled={!pages.length} onClick={() => turn(pages.slice(0, -1))}><CaretLeftIcon weight="bold" /></button>
              <button type="button" className="icon-btn" aria-label={copy.later} onClick={nextPage}><CaretRightIcon weight="bold" /></button>
            </div>
          </div>
          <DayStrip days={days.map((d) => ({ date: d.date, hasTimes: d.times.length > 0 }))} value={day.date} today={today} onChange={setPicked} />
          {first ? (
            <Button block className="next-free" onClick={() => { setPicked(first.date); onChange(first); }}>
              <LightningIcon weight="fill" aria-hidden />
              {copy.firstFree(`${first.date === today ? '' : `${dayName(first.date, { weekday: 'short', day: 'numeric' })}, `}${first.time}`, name(first.person))}
            </Button>
          ) : <p className="muted">{copy.noTimesAtAll}</p>}
          {PERIODS.map(({ label, Icon, from, to }) => {
            const times = day.times.filter((t) => t.time >= from && t.time < to);
            return times.length > 0 && (
              <div key={label} className="grid gap-2">
                <p className="muted flex items-center gap-2 font-bold"><Icon weight="bold" aria-hidden />{label}</p>
                <SlotGrid times={times.map((t) => t.time)} value={times.find((t) => t.start === value)?.time}
                  onChange={(time) => onChange(times.find((t) => t.time === time)!)} />
              </div>
            );
          })}
        </>
      )}
    </div>
  );
}
