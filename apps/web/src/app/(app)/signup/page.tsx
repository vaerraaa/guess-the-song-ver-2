import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { SignUpForm } from '@/components/AccountForms';
import { PageHeader, PageSkeleton } from '@/components/PageHeader';
import { SetupNotice } from '@/components/SetupNotice';
import { requireUser, safeNext } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/env';

export const metadata: Metadata = { title: 'Create an account' };

async function SignUp({ searchParams }: { searchParams: PageProps<'/signup'>['searchParams'] }) {
  const { next } = await searchParams;
  const user = await requireUser('/signup');
  if (user.hasAccount) {
    return (
      <p className="text-haze">
        You’re signed in as <strong className="text-paper">{user.username}</strong>. To make another account,{' '}
        <Link href="/settings" className="text-paper underline underline-offset-2">
          sign out in Settings
        </Link>{' '}
        first.
      </p>
    );
  }
  return (
    <div className="space-y-6">
      <ul className="list-disc space-y-1.5 pl-5 text-haze">
        <li>Sign in with your username and password on any device. No email needed.</li>
        <li>This browser’s playlists, stats and colour come with you.</li>
        <li>There’s no email, so a forgotten password can’t be reset. Keep it somewhere safe, like a password manager.</li>
      </ul>
      <div className="panel p-5 sm:p-6">
        <SignUpForm next={safeNext(next, '/dashboard')} defaultUsername={user.username} />
      </div>
      <p className="text-sm text-haze">
        Already have an account?{' '}
        <Link href="/signin" className="text-paper underline underline-offset-2">
          Sign in
        </Link>
      </p>
    </div>
  );
}

export default function SignUpPage(props: PageProps<'/signup'>) {
  return (
    <div className="max-w-xl">
      <PageHeader title="Create an account" description="Keep this player and use it anywhere." />
      {isSupabaseConfigured() ? (
        <Suspense fallback={<PageSkeleton blocks={1} />}>
          <SignUp searchParams={props.searchParams} />
        </Suspense>
      ) : (
        <SetupNotice />
      )}
    </div>
  );
}
