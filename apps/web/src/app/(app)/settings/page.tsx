import type { Metadata } from 'next';
import { Suspense } from 'react';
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

      <section aria-labelledby="this-browser" className="panel space-y-3 p-5 sm:p-6">
        <h2 id="this-browser" className="text-xl font-bold">
          This browser
        </h2>
        <p className="text-haze">
          There are no accounts. This browser is your player: your nickname, playlists and stats stay with it. Clearing this site’s data, using a
          private window or switching to another device starts a new player, and playlists made here won’t come along.
        </p>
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
