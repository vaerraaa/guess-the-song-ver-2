import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { SignInForm } from '@/components/AccountForms';
import { PageHeader, PageSkeleton } from '@/components/PageHeader';
import { SetupNotice } from '@/components/SetupNotice';
import { Notice } from '@/components/ui/Notice';
import { getCurrentUser, safeNext } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/env';
import { listMyPlaylists } from '@/lib/playlists';

export const metadata: Metadata = { title: 'Sign in' };

async function SignIn({ searchParams }: { searchParams: PageProps<'/signin'>['searchParams'] }) {
  const { next, created } = await searchParams;
  const user = await getCurrentUser();
  if (user?.hasAccount) {
    return (
      <p className="card p-6 text-muted">
        You’re signed in as <strong className="text-white">{user.username}</strong>. To use a different account,{' '}
        <Link href="/settings" className="font-semibold text-lime underline-offset-4 hover:underline">
          sign out in Settings
        </Link>{' '}
        first.
      </p>
    );
  }
  // Signing in switches this browser to the account; the unsaved player's playlists stay behind.
  const leftBehind = user ? (await listMyPlaylists(user)).length : 0;
  return (
    <div className="space-y-5">
      {created ? (
        <Notice tone="success" role="status">
          Your account is ready. Sign in with your new username and password.
        </Notice>
      ) : null}
      {leftBehind ? (
        <Notice tone="warn">
          This browser’s unsaved player has {leftBehind} {leftBehind === 1 ? 'playlist' : 'playlists'}, and{' '}
          {leftBehind === 1 ? 'it stays' : 'they stay'} with that player when you sign in. To keep {leftBehind === 1 ? 'it' : 'them'},{' '}
          <Link href="/signup" className="font-semibold underline underline-offset-2">
            create an account from this player
          </Link>{' '}
          instead.
        </Notice>
      ) : null}
      <div className="card p-6 sm:p-8">
        <SignInForm next={safeNext(next, '/dashboard')} />
      </div>
      <p className="text-sm text-muted">
        No account?{' '}
        <Link href="/signup" className="font-semibold text-lime underline-offset-4 hover:underline">
          Create one
        </Link>{' '}
        from the player you’re using now. You don’t need an account to play.
      </p>
    </div>
  );
}

export default function SignInPage(props: PageProps<'/signin'>) {
  return (
    <div className="mx-auto max-w-md">
      <PageHeader eyebrow="Welcome back" title="Sign in" description="Use your username and password." />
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
