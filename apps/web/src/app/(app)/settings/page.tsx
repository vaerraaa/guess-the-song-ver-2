import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { signOut } from '@/app/actions/auth';
import { ChangePasswordForm } from '@/components/AccountForms';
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

      {user.hasAccount ? (
        <>
          <section aria-labelledby="account" className="panel space-y-4 p-5 sm:p-6">
            <h2 id="account" className="text-xl font-bold">
              Account
            </h2>
            <p className="text-haze">
              You’re signed in as <strong className="text-paper">{user.username}</strong>. Your nickname is also your username, so changing it above
              changes how you sign in.
            </p>
            <form action={signOut} className="space-y-2">
              <button type="submit" className="btn btn-secondary">
                Sign out
              </button>
              <p className="text-sm text-dim">This browser then starts over as a new, unsaved player.</p>
            </form>
          </section>
          <section aria-labelledby="password-heading" className="panel space-y-5 p-5 sm:p-6">
            <h2 id="password-heading" className="text-xl font-bold">
              Password
            </h2>
            <ChangePasswordForm />
          </section>
        </>
      ) : (
        <section aria-labelledby="account" className="panel space-y-4 p-5 sm:p-6">
          <h2 id="account" className="text-xl font-bold">
            Account
          </h2>
          <p className="text-haze">
            You’re playing as an unsaved player in this browser. Your nickname, playlists and stats stay here, and clearing this site’s data or using
            another device starts over. Create an account with a username and password (no email) to keep them and sign in anywhere.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link href="/signup?next=/settings" className="btn btn-primary">
              Create account
            </Link>
            <Link href="/signin?next=/settings" className="btn btn-secondary">
              Sign in
            </Link>
          </div>
        </section>
      )}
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
