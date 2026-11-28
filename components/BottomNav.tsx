'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { MapPin, ScanLine, Wallet } from 'lucide-react';

const NAV_ITEMS = [
  { href: '/', label: 'Bins', icon: MapPin },
  { href: '/scan', label: 'Scan', icon: ScanLine },
  { href: '/wallet', label: 'Wallet', icon: Wallet },
] as const;

export function BottomNav() {
  const pathname = usePathname();

  if (pathname.startsWith('/bin-display') || pathname.startsWith('/admin')) {
    return null;
  }

  return (
    <nav
      aria-label="Primary navigation"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-zinc-800 bg-zinc-950/95 backdrop-blur-md"
    >
      <div className="mx-auto grid max-w-md grid-cols-3 px-2 py-1">
        {NAV_ITEMS.map((item) => {
          const isActive =
            item.href === '/'
              ? pathname === '/'
              : pathname.startsWith(item.href);
          const Icon = item.icon;

          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex flex-col items-center justify-center gap-1 rounded-lg py-2 text-[11px] font-medium transition ${
                isActive
                  ? 'text-emerald-400'
                  : 'text-zinc-500 hover:text-zinc-200'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
