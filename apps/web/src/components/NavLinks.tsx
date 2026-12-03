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
    <nav aria-label="Main" className="hidden items-center gap-1 rounded-full bg-ink-2 p-1 ring-1 ring-line md:flex">
      {LINKS.map(({ href, label, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          aria-current={isActive(pathname, href) ? 'page' : undefined}
          className="flex items-center gap-2 rounded-full px-4 py-2 font-display text-sm font-bold text-muted transition-colors hover:text-white aria-[current=page]:bg-lime aria-[current=page]:text-ink"
        >
          <Icon aria-hidden className="size-4" />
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
      className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-line bg-ink-2 pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      {LINKS.map(({ href, label, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          aria-current={isActive(pathname, href) ? 'page' : undefined}
          className="group flex flex-col items-center gap-1 pt-2 pb-2.5 font-display text-[0.7rem] font-bold text-faint transition-colors aria-[current=page]:text-white"
        >
          <span className="grid h-7 w-12 place-items-center rounded-full transition-colors group-aria-[current=page]:bg-lime group-aria-[current=page]:text-ink">
            <Icon aria-hidden className="size-[1.125rem]" />
          </span>
          {label}
        </Link>
      ))}
    </nav>
  );
}
