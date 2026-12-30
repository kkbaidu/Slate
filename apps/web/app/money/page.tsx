import type { Metadata } from 'next';
import Money from './money.tsx';
import '../staff/staff.css';
import '../diary/diary.css';

export const metadata: Metadata = { title: 'Deposits · Slate' };

export default function Page() {
  return <Money />;
}
