'use client';

import { CalendarDotsIcon, UserCircleIcon, UsersThreeIcon, AddressBookIcon } from '@phosphor-icons/react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const LINKS = [
  { href: '/diary', label: 'Diary', icon: CalendarDotsIcon },
  { href: '/board', label: 'Queue', icon: UsersThreeIcon },
  { href: '/clients', label: 'Clients', icon: AddressBookIcon },
  { href: '/account', label: 'Account', icon: UserCircleIcon },
];

/** Staff without the whole diary have no queue or client list to open. */
export function StaffNav({ everyone = true }: { everyone?: boolean }) {
  const path = usePathname();
  return (
    <nav className="staff-nav" aria-label="Staff">
      {LINKS.filter((l) => everyone || l.href === '/diary' || l.href === '/account').map(({ href, label, icon: Icon }) => (
        <Link key={href} href={href} aria-current={path === href ? 'page' : undefined}><Icon weight="bold" aria-hidden /><span>{label}</span></Link>
      ))}
    </nav>
  );
}
