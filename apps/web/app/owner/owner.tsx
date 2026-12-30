'use client';

import { formatCedis } from '@slate/domain';
import { Button, Card, EmptyState, Skeleton } from '@slate/ui';
import { ChartLineUpIcon } from '@phosphor-icons/react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { api, problem } from '../api.ts';
import { StaffNav } from '../staff/nav.tsx';
import { Chart } from './chart.tsx';

interface Group { name: string; count: number; takings: number }
interface Report {
  today: { takings: number; booked: number; visits: number; noShows: number };
  month: {
    takings: number; visits: number; noShows: number; daily: { date: string; takings: number }[];
    services: Group[]; people: Group[]; busy: { weekday: number; hour: number; minutes: number }[];
  };
  depositsHeld: number;
  refunds: { id: string; status: string; method: string; amount: number; reference: string; client: string | null }[];
  texts: { sent: number; parts: number; failed: number };
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const shortDate = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' });
const cedis = (value: number) => formatCedis(Math.round(value));

export default function Owner() {
  const router = useRouter();
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const res = await api<Report>('/reports');
    if (res.status === 401) return router.replace('/sign-in');
    if (res.status === 403) return router.replace('/account');
    if (res.status !== 200) return setError(problem(res.status) ?? 'The figures could not be loaded.');
    setReport(res.data);
  }, [router]);
  useEffect(() => { void load(); }, [load]);

  const settle = async (id: string, what: 'retry' | 'done') => { await api(`/money/refunds/${id}/${what}`, {}); await load(); };

  const hours = [...new Set(report?.month.busy.map((b) => b.hour))].sort((a, b) => a - b);
  const range = hours.length ? Array.from({ length: hours.at(-1)! - hours[0]! + 1 }, (_, i) => hours[0]! + i) : [];
  // Bottom row first, so Monday reads at the top.
  const heat = [...DAYS].reverse().map((name) => ({
    name,
    data: range.map((hour) => ({
      x: `${String(hour).padStart(2, '0')}:00`,
      y: Math.round((report!.month.busy.find((b) => DAYS[b.weekday - 1] === name && b.hour === hour)?.minutes ?? 0) / 6) / 10,
    })),
  }));

  return (
    <div className="staff">
      <StaffNav />
      <main className="staff-work">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1>Today at a glance</h1>
          <Link className="btn" href="/money">Deposits and texts</Link>
        </div>
        {error && <p className="field-error" role="alert">{error}</p>}
        {!report && !error && <Skeleton height={320} />}
        {report && (
          <div className="owner">
            <Card className="panel s5">
              <p className="muted">Finished so far</p>
              <div className="hero-num num">{formatCedis(report.today.takings)}</div>
              <p className="muted num">{formatCedis(report.today.booked)} booked for the whole day</p>
            </Card>
            <div className="minis s7">
              <Card className="panel mini"><b className="num">{report.today.visits}</b><span className="muted">{report.today.visits === 1 ? 'visit' : 'visits'} today</span></Card>
              <Card className="panel mini"><b className="num">{report.today.noShows}</b><span className="muted">did not show today</span></Card>
              <Card className="panel mini"><b className="num">{formatCedis(report.depositsHeld)}</b><span className="muted">deposits held</span></Card>
              <Card className="panel mini"><b className="num">{report.texts.sent}</b><span className="muted">{report.texts.sent === 1 ? 'text' : 'texts'} this month{report.texts.failed ? `, ${report.texts.failed} did not go` : ''}</span></Card>
            </div>

            {report.refunds.length > 0 && (
              <Card className="panel s12">
                <h2>Money to give back</h2>
                {report.refunds.map((r) => (
                  <div key={r.id} className="flex flex-wrap items-center gap-3 border-b border-[var(--line)] py-2">
                    <span className="min-w-0 flex-1">
                      <b className="num">{formatCedis(r.amount)}</b> to {r.client ?? 'a client'}
                      <span className="muted block break-all">{r.status === 'refunding' ? 'Asked Paystack to return it. Check it arrived.' : r.method === 'momo' ? 'Send it by MoMo.' : 'Paystack did not accept it.'} {r.reference}</span>
                    </span>
                    {r.status === 'refund_due' && r.method === 'paystack' && <Button onClick={() => settle(r.id, 'retry')}>Try again</Button>}
                    <Button onClick={() => settle(r.id, 'done')}>It is returned</Button>
                  </div>
                ))}
              </Card>
            )}

            {report.month.visits === 0 ? (
              <div className="s12">
                <EmptyState icon={<ChartLineUpIcon aria-hidden />} title="No finished visits yet">Charts appear once visits are marked finished.</EmptyState>
              </div>
            ) : (
              <>
                <Card className="panel s8">
                  <h2>Takings, last 30 days</h2>
                  <p className="muted num">{formatCedis(report.month.takings)} from {report.month.visits} {report.month.visits === 1 ? 'visit' : 'visits'}. {report.month.noShows} did not show.</p>
                  <Chart label={`Takings by day, ${formatCedis(report.month.takings)} in all`} options={{
                    chart: { type: 'area', height: 250 },
                    series: [{ name: 'Takings', data: report.month.daily.map((d) => d.takings) }],
                    stroke: { curve: 'smooth', width: 3 },
                    fill: { type: 'gradient', gradient: { opacityFrom: 0.4, opacityTo: 0.02 } },
                    xaxis: { categories: report.month.daily.map((d) => shortDate(d.date)), tickAmount: 6, labels: { rotate: 0, hideOverlappingLabels: true }, tooltip: { enabled: false } },
                    yaxis: { min: 0, labels: { formatter: cedis } },
                  }} />
                </Card>
                <Card className="panel s4">
                  <h2>What sells</h2>
                  <Chart label={report.month.services.map((s) => `${s.name} ${formatCedis(s.takings)}`).join(', ')} options={{
                    chart: { type: 'donut', height: 300 },
                    series: report.month.services.map((s) => s.takings),
                    labels: report.month.services.map((s) => s.name),
                    colors: ['#ff6b35', '#0b7a6e', '#b5215a', '#c98a00', '#4d5bd1', '#6d625c'],
                    stroke: { width: 0 }, legend: { position: 'bottom' },
                    tooltip: { y: { formatter: cedis } },
                  }} />
                </Card>
              </>
            )}
            {report.month.visits > 0 && range.length > 0 && (
              <Card className="panel s7">
                <h2>Busy hours, last 30 days</h2>
                <Chart label="Hours booked by day of the week and time of day" options={{
                  chart: { type: 'heatmap', height: 260 }, series: heat, grid: { show: false }, legend: { show: false },
                  plotOptions: { heatmap: { radius: 8, shadeIntensity: 0.9 } },
                  tooltip: { y: { formatter: (v: number) => `${v} hours booked` } },
                }} />
              </Card>
            )}
            {report.month.people.length > 0 && (
              <Card className="panel s5">
                <h2>Who did it</h2>
                {report.month.people.map((p) => (
                  <div key={p.name} className="flex justify-between gap-3 border-b border-[var(--line)] py-3">
                    <span><b className="block">{p.name}</b><small className="muted">{p.count} {p.count === 1 ? 'visit' : 'visits'}</small></span>
                    <b className="num">{formatCedis(p.takings)}</b>
                  </div>
                ))}
              </Card>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
