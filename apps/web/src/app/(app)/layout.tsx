import { Suspense } from 'react';
import { Logo } from '@/components/Logo';
import { BottomNav, TopNav } from '@/components/NavLinks';
import { UserMenu, UserMenuFallback } from '@/components/UserMenu';

// The signed-in area. The shell is static; the user menu streams in once the session is read.
export default function AppLayout({ children }: LayoutProps<'/'>) {
  return (
    <div className="min-h-dvh pb-24 md:pb-10">
      <header className="sticky top-0 z-20 border-b border-plum-line/60 bg-night/80 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Logo href="/dashboard" />
          <TopNav />
          <Suspense fallback={<UserMenuFallback />}>
            <UserMenu />
          </Suspense>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 pt-8 sm:px-6 sm:pt-10">{children}</main>
      <BottomNav />
    </div>
  );
}
