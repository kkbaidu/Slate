'use client';

import { AddressBookIcon, CalendarDotsIcon, ChartLineUpIcon, UserCircleIcon, UsersThreeIcon } from '@phosphor-icons/react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api } from '../api.ts';

const LINKS = [
  { href: '/diary', label: 'Diary', icon: CalendarDotsIcon },
  { href: '/board', label: 'Queue', icon: UsersThreeIcon },
  { href: '/clients', label: 'Clients', icon: AddressBookIcon },
  { href: '/account', label: 'Account', icon: UserCircleIcon },
];

/** Staff without the whole diary have no queue or client list to open. */
export function StaffNav({ everyone = true }: { everyone?: boolean }) {
  const path = usePathname();
  const [manages, setManages] = useState(false);
  useEffect(() => { void api<{ role?: string }>('/me').then((res) => setManages(res.data.role === 'owner' || res.data.role === 'manager')); }, []);
  const links = manages ? [...LINKS.slice(0, 3), { href: '/owner', label: 'Owner', icon: ChartLineUpIcon }, LINKS[3]!] : LINKS;
  return (
    <nav className="staff-nav" aria-label="Staff">
      {links.filter((l) => everyone || l.href === '/diary' || l.href === '/account').map(({ href, label, icon: Icon }) => (
        <Link key={href} href={href} aria-current={path === href ? 'page' : undefined}><Icon weight="bold" aria-hidden /><span>{label}</span></Link>
      ))}
    </nav>
  );
}
