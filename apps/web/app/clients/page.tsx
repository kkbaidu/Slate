import type { Metadata } from 'next';
import { Suspense } from 'react';
import Clients from './clients.tsx';
import '../staff/staff.css';
import '../diary/diary.css';

export const metadata: Metadata = { title: 'Clients · Slate' };

export default function Page() {
  return <Suspense><Clients /></Suspense>;
}
