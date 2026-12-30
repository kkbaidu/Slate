import { notFound } from 'next/navigation';
import { shopData } from '../../shop-data.ts';
import { BookFlow } from './book-flow.tsx';

export default async function Page({ params, searchParams }: {
  params: Promise<{ slug: string }>; searchParams: Promise<{ services?: string }>;
}) {
  const shop = await shopData((await params).slug);
  if (!shop) notFound();
  const wanted = String((await searchParams).services ?? '').split(',');
  const services = shop.services.filter((s) => wanted.includes(s.id)).map((s) => s.id);
  return <BookFlow shop={shop} services={services.length ? services : shop.services.slice(0, 1).map((s) => s.id)} />;
}
