import type { Metadata } from 'next';
import QueuePage from './queue-page.tsx';

export const metadata: Metadata = { title: 'Join the queue', referrer: 'no-referrer', robots: { index: false } };

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  return <QueuePage slug={(await params).slug} />;
}
