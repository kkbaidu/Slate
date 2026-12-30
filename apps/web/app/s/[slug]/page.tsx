import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { shopData } from '../shop-data.ts';
import { ShopPage } from './shop-page.tsx';

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const shop = await shopData((await params).slug);
  return shop ? { title: `${shop.name} · book online`, description: shop.description || `Book at ${shop.name}.` } : {};
}

export default async function Page({ params }: Props) {
  const shop = await shopData((await params).slug);
  if (!shop) notFound();
  return <ShopPage shop={shop} />;
}
