import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { signOut } from '@/app/actions/auth';
import { PageHeader, PageSkeleton } from '@/components/PageHeader';
import { ProfileForm } from '@/components/ProfileForm';
import { SetupNotice } from '@/components/SetupNotice';
import { requireUser } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/env';

export const metadata: Metadata = { title: 'Settings' };

async function SettingsContent() {
  const user = await requireUser('/settings');
  return (
    <div className="space-y-6">
      <section aria-labelledby="profile" className="panel space-y-5 p-5 sm:p-6">
        <h2 id="profile" className="text-xl font-bold">
          Profile
        </h2>
        <ProfileForm username={user.username} avatarColor={user.avatarColor} />
      </section>

      <section aria-labelledby="account" className="panel space-y-4 p-5 sm:p-6">
        <h2 id="account" className="text-xl font-bold">
          Account
        </h2>
        {user.isGuest ? (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className="text-haze">You’re a guest. Create an account to keep your name, host games and save stats.</p>
            <Link href="/signup?next=/settings" className="btn btn-primary">
              Create account
            </Link>
          </div>
        ) : (
          <p className="text-haze">
            Signed in as <strong className="text-paper">{user.email ?? user.username}</strong>.
          </p>
        )}
        <form action={signOut}>
          <button type="submit" className="btn btn-secondary">
            Sign out
          </button>
        </form>
      </section>
    </div>
  );
}

export default function SettingsPage() {
  return (
    <div className="max-w-2xl">
      <PageHeader title="Settings" />
      {isSupabaseConfigured() ? (
        <Suspense fallback={<PageSkeleton blocks={2} />}>
          <SettingsContent />
        </Suspense>
      ) : (
        <SetupNotice />
      )}
    </div>
  );
}
