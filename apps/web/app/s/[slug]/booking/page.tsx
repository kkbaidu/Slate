import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { shopData } from '../../shop-data.ts';
import { Ticket } from './ticket.tsx';

export const metadata: Metadata = { title: 'Your booking', referrer: 'no-referrer', robots: { index: false } };

export default async function Page({ params, searchParams }: {
  params: Promise<{ slug: string }>; searchParams: Promise<{ new?: string }>;
}) {
  const shop = await shopData((await params).slug);
  if (!shop) notFound();
  return <Ticket shop={shop} fresh={(await searchParams).new === '1'} />;
}
