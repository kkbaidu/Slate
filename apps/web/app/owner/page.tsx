import type { Metadata } from 'next';
import Owner from './owner.tsx';
import '../staff/staff.css';
import './owner.css';

export const metadata: Metadata = { title: 'Takings · Slate' };

export default function Page() {
  return <Owner />;
}
