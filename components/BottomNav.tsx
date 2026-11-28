'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { MapPin, ScanLine, Wallet } from 'lucide-react';

const NAV_ITEMS = [
  { href: '/', label: 'Hotspots', icon: MapPin },
  { href: '/scan', label: 'Recycle', icon: ScanLine },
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
      className="fixed inset-x-0 bottom-0 z-40 border-t border-zinc-800/90 bg-zinc-950/90 backdrop-blur-xl"
    >
      <div className="mx-auto grid max-w-md grid-cols-3 px-2 py-1.5">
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
              className={`relative flex flex-col items-center justify-center gap-1 rounded-xl py-2 text-xs font-medium transition ${
                isActive
                  ? 'text-emerald-400'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {isActive && (
                <span className="absolute top-0.5 h-0.5 w-8 rounded-full bg-emerald-400" />
              )}
              <Icon
                className={`h-5 w-5 ${
                  isActive ? 'stroke-[2.3]' : 'stroke-[1.8]'
                }`}
              />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
