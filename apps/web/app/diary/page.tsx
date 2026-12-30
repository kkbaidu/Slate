import type { Metadata } from 'next';
import Diary from './diary.tsx';
// The library's styles first, so ours win.
import '@event-calendar/core/index.css';
import '../staff/staff.css';
import './diary.css';

export const metadata: Metadata = { title: 'Diary · Slate' };

export default function Page() {
  return <Diary />;
}
