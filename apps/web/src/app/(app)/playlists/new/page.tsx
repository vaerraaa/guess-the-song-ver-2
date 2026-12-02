import type { Metadata } from 'next';
import { Suspense } from 'react';
import { NewPlaylistForm } from '@/components/PlaylistForms';
import { PageHeader } from '@/components/PageHeader';
import { requireMember } from '@/lib/auth';

export const metadata: Metadata = { title: 'New playlist' };

async function Gate() {
  await requireMember('/playlists/new');
  return <NewPlaylistForm />;
}

export default function NewPlaylistPage() {
  return (
    <div className="max-w-xl">
      <PageHeader title="New playlist" description="Name it now, then add songs by title and artist." />
      <div className="panel p-6">
        <Suspense fallback={<div className="h-56" />}>
          <Gate />
        </Suspense>
      </div>
    </div>
  );
}
