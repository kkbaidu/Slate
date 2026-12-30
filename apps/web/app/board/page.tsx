import type { Metadata } from 'next';
import Board from './board.tsx';
import '../staff/staff.css';
import './board.css';

export const metadata: Metadata = { title: 'Queue · Slate' };

export default function Page() {
  return <Board />;
}
