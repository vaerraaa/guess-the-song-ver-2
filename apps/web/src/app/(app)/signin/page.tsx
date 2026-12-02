import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { SignInForm } from '@/components/AccountForms';
import { PageHeader, PageSkeleton } from '@/components/PageHeader';
import { SetupNotice } from '@/components/SetupNotice';
import { getCurrentUser, safeNext } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/env';
import { listMyPlaylists } from '@/lib/playlists';

export const metadata: Metadata = { title: 'Sign in' };

async function SignIn({ searchParams }: { searchParams: PageProps<'/signin'>['searchParams'] }) {
  const { next, created } = await searchParams;
  const user = await getCurrentUser();
  if (user?.hasAccount) {
    return (
      <p className="text-haze">
        You’re signed in as <strong className="text-paper">{user.username}</strong>. To use a different account,{' '}
        <Link href="/settings" className="text-paper underline underline-offset-2">
          sign out in Settings
        </Link>{' '}
        first.
      </p>
    );
  }
  // Signing in switches this browser to the account; the unsaved player's playlists stay behind.
  const leftBehind = user ? (await listMyPlaylists(user)).length : 0;
  return (
    <div className="space-y-6">
      {created ? (
        <p role="status" className="rounded-xl bg-mint/10 px-3 py-2.5 text-sm text-mint">
          Your account is ready. Sign in with your new username and password.
        </p>
      ) : null}
      {leftBehind ? (
        <p className="rounded-xl bg-amber/10 px-4 py-3 text-sm text-amber">
          This browser’s unsaved player has {leftBehind} {leftBehind === 1 ? 'playlist' : 'playlists'}, and{' '}
          {leftBehind === 1 ? 'it stays' : 'they stay'} with that player when you sign in. To keep {leftBehind === 1 ? 'it' : 'them'},{' '}
          <Link href="/signup" className="underline underline-offset-2">
            create an account from this player
          </Link>{' '}
          instead.
        </p>
      ) : null}
      <div className="panel p-5 sm:p-6">
        <SignInForm next={safeNext(next, '/dashboard')} />
      </div>
      <p className="text-sm text-haze">
        No account?{' '}
        <Link href="/signup" className="text-paper underline underline-offset-2">
          Create one
        </Link>{' '}
        from the player you’re using now. You don’t need an account to play.
      </p>
    </div>
  );
}

export default function SignInPage(props: PageProps<'/signin'>) {
  return (
    <div className="max-w-xl">
      <PageHeader title="Sign in" description="Use your username and password." />
      {isSupabaseConfigured() ? (
        <Suspense fallback={<PageSkeleton blocks={1} />}>
          <SignIn searchParams={props.searchParams} />
        </Suspense>
      ) : (
        <SetupNotice />
      )}
    </div>
  );
}
