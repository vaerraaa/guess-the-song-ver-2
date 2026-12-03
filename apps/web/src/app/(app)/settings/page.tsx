import { KeyRound, LogOut, ShieldCheck, UserRound } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { type ReactNode, Suspense } from 'react';
import { signOut } from '@/app/actions/auth';
import { ChangePasswordForm } from '@/components/AccountForms';
import { PageHeader, PageSkeleton } from '@/components/PageHeader';
import { ProfileForm } from '@/components/ProfileForm';
import { SetupNotice } from '@/components/SetupNotice';
import { requireUser } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/env';

export const metadata: Metadata = { title: 'Settings' };

function SettingsCard({ id, title, icon: Icon, children }: { id: string; title: string; icon: typeof UserRound; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="card space-y-5 p-6 sm:p-8">
      <h2 id={id} className="flex items-center gap-3 text-xl font-bold">
        <span className="grid size-9 place-items-center rounded-xl bg-surface-2 text-lime">
          <Icon aria-hidden className="size-4" />
        </span>
        {title}
      </h2>
      {children}
    </section>
  );
}

async function SettingsContent() {
  const user = await requireUser('/settings');
  return (
    <div className="space-y-5">
      <SettingsCard id="profile" title="Profile" icon={UserRound}>
        <ProfileForm username={user.username} avatarColor={user.avatarColor} />
      </SettingsCard>

      {user.hasAccount ? (
        <>
          <SettingsCard id="account" title="Account" icon={ShieldCheck}>
            <p className="text-muted">
              You’re signed in as <strong className="text-white">{user.username}</strong>. Your nickname is also your username, so changing it above
              changes how you sign in.
            </p>
            <form action={signOut} className="space-y-2">
              <button type="submit" className="btn btn-secondary">
                <LogOut aria-hidden className="size-4" />
                Sign out
              </button>
              <p className="field-hint">This browser then starts over as a new, unsaved player.</p>
            </form>
          </SettingsCard>
          <SettingsCard id="password-heading" title="Password" icon={KeyRound}>
            <ChangePasswordForm />
          </SettingsCard>
        </>
      ) : (
        <SettingsCard id="account" title="Account" icon={ShieldCheck}>
          <p className="text-muted">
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
        </SettingsCard>
      )}
    </div>
  );
}

export default function SettingsPage() {
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader eyebrow="You" title="Settings" />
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
