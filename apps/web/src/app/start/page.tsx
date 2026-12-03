import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { StartButton } from '@/components/JoinForms';
import { Logo } from '@/components/Logo';
import { SetupNotice } from '@/components/SetupNotice';
import { Equalizer } from '@/components/ui/Equalizer';
import { safeNext } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/env';

export const metadata: Metadata = { title: 'Let’s play' };

// Players normally never see this page: the proxy starts a session on the first visit. It
// appears only if that failed (for example Supabase's limit on new anonymous players was hit).
async function Start({ searchParams }: { searchParams: PageProps<'/start'>['searchParams'] }) {
  const { next } = await searchParams;
  return <StartButton next={safeNext(next)} />;
}

export default function StartPage(props: PageProps<'/start'>) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="mx-auto flex h-16 w-full max-w-6xl items-center px-4 sm:h-[4.5rem] sm:px-6">
        <Logo />
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pt-6 pb-16 sm:pt-16">
        <div className="w-full max-w-md space-y-6">
          <Equalizer mode="wave" bars={20} height="3rem" barWidth="0.3rem" gap="0.25rem" />
          <h1 className="text-5xl font-bold">Let’s play</h1>
          <p className="text-lg text-muted">
            No account needed. This browser gets its own player, and your nickname and playlists stay with it. Clearing this site’s data, or switching
            to another device, starts a new player.
          </p>
          {isSupabaseConfigured() ? (
            <div className="card p-6">
              <Suspense fallback={<div className="h-14" />}>
                <Start searchParams={props.searchParams} />
              </Suspense>
            </div>
          ) : (
            <SetupNotice />
          )}
          <p className="text-sm text-muted">
            Have an account?{' '}
            <Link href="/signin" className="font-semibold text-lime underline-offset-4 hover:underline">
              Sign in
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}
