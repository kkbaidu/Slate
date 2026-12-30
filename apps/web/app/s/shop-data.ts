/** Read on the server, so the page arrives with its content. */
import type { ShopData } from './types.ts';

export async function shopData(slug: string): Promise<ShopData | null> {
  if (!/^[a-z0-9-]{2,60}$/.test(slug)) return null;
  const res = await fetch(`${process.env.API_URL ?? 'http://127.0.0.1:5201'}/api/public/${slug}`, { cache: 'no-store' });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`The shop could not be loaded (${res.status}).`);
  return res.json();
}
