import { Check, KeyRound, MonitorSmartphone } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { SignUpForm } from '@/components/AccountForms';
import { PageHeader, PageSkeleton } from '@/components/PageHeader';
import { SetupNotice } from '@/components/SetupNotice';
import { requireUser, safeNext } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/env';

export const metadata: Metadata = { title: 'Create an account' };

const PERKS = [
  { icon: MonitorSmartphone, text: 'Sign in with your username and password on any device. No email needed.' },
  { icon: Check, text: 'This browser’s playlists, stats and colour come with you.' },
  { icon: KeyRound, text: 'There’s no email, so a forgotten password can’t be reset. Keep it somewhere safe, like a password manager.' },
];

async function SignUp({ searchParams }: { searchParams: PageProps<'/signup'>['searchParams'] }) {
  const { next } = await searchParams;
  const user = await requireUser('/signup');
  if (user.hasAccount) {
    return (
      <p className="card p-6 text-muted">
        You’re signed in as <strong className="text-white">{user.username}</strong>. To make another account,{' '}
        <Link href="/settings" className="font-semibold text-lime underline-offset-4 hover:underline">
          sign out in Settings
        </Link>{' '}
        first.
      </p>
    );
  }
  return (
    <div className="space-y-5">
      <ul className="space-y-3">
        {PERKS.map(({ icon: Icon, text }) => (
          <li key={text} className="flex items-start gap-3 text-muted">
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-surface-2 text-lime">
              <Icon aria-hidden className="size-3.5" />
            </span>
            <span className="pt-0.5">{text}</span>
          </li>
        ))}
      </ul>
      <div className="card p-6 sm:p-8">
        <SignUpForm next={safeNext(next, '/dashboard')} defaultUsername={user.username} />
      </div>
      <p className="text-sm text-muted">
        Already have an account?{' '}
        <Link href="/signin" className="font-semibold text-lime underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}

export default function SignUpPage(props: PageProps<'/signup'>) {
  return (
    <div className="mx-auto max-w-md">
      <PageHeader eyebrow="Optional" title="Create an account" description="Keep this player and use it anywhere." />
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
