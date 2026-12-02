'use client';
import { House, ListMusic, LogIn, Play } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Suspense } from 'react';

const LINKS = [
  { href: '/dashboard', label: 'Home', icon: House },
  { href: '/playlists', label: 'Playlists', icon: ListMusic },
  { href: '/play', label: 'New game', icon: Play },
  { href: '/join', label: 'Join', icon: LogIn },
] as const;

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Top navigation on larger screens. The current page is highlighted once the URL is known. */
export function TopNav() {
  return (
    <Suspense fallback={<TopNavLinks pathname="" />}>
      <ActiveTopNav />
    </Suspense>
  );
}

function ActiveTopNav() {
  return <TopNavLinks pathname={usePathname()} />;
}

function TopNavLinks({ pathname }: { pathname: string }) {
  return (
    <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
      {LINKS.map(({ href, label }) => (
        <Link
          key={href}
          href={href}
          aria-current={isActive(pathname, href) ? 'page' : undefined}
          className="rounded-full px-3.5 py-2 text-sm font-semibold text-haze transition-colors hover:text-paper aria-[current=page]:bg-plum-raised aria-[current=page]:text-paper"
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}

/** Thumb-reachable tab bar on phones. */
export function BottomNav() {
  return (
    <Suspense fallback={<BottomNavLinks pathname="" />}>
      <ActiveBottomNav />
    </Suspense>
  );
}

function ActiveBottomNav() {
  return <BottomNavLinks pathname={usePathname()} />;
}

function BottomNavLinks({ pathname }: { pathname: string }) {
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-plum-line bg-night/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
    >
      {LINKS.map(({ href, label, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          aria-current={isActive(pathname, href) ? 'page' : undefined}
          className="flex flex-col items-center gap-1 py-2.5 text-xs font-semibold text-dim aria-[current=page]:text-amber"
        >
          <Icon aria-hidden className="size-5" />
          {label}
        </Link>
      ))}
    </nav>
  );
}
