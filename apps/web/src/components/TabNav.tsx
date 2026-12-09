'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

export const TABS = [
  { href: '/', label: 'Today' },
  { href: '/plan', label: 'Plan' },
  { href: '/shop', label: 'Shop' },
  { href: '/progress', label: 'Progress' },
  { href: '/family', label: 'Family' },
] as const;

export function TabNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="tabnav">
      <ul>
        {TABS.map((tab) => {
          const current = tab.href === '/' ? pathname === '/' : pathname.startsWith(tab.href);
          return (
            <li key={tab.href}>
              <Link href={tab.href} aria-current={current ? 'page' : undefined}>
                {tab.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
