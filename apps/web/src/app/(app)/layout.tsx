import { Suspense } from 'react';
import { Logo } from '@/components/Logo';
import { BottomNav, TopNav } from '@/components/NavLinks';
import { UserMenu, UserMenuFallback } from '@/components/UserMenu';

// The signed-in area. The shell is static; the user menu streams in once the session is read.
export default function AppLayout({ children }: LayoutProps<'/'>) {
  return (
    <div className="min-h-dvh pb-28 md:pb-16">
      <header className="sticky top-0 z-20 border-b border-line/70 bg-ink/95">
        <div className="mx-auto grid h-16 max-w-6xl grid-cols-[1fr_auto] items-center gap-4 px-4 sm:px-6 md:h-[4.5rem] md:grid-cols-[1fr_auto_1fr]">
          <Logo href="/dashboard" />
          <TopNav />
          <div className="flex justify-end">
            <Suspense fallback={<UserMenuFallback />}>
              <UserMenu />
            </Suspense>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 pt-8 sm:px-6 sm:pt-12">{children}</main>
      <BottomNav />
    </div>
  );
}
