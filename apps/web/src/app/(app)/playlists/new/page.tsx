import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ImportPanel } from '@/components/ImportPanel';
import { PageHeader } from '@/components/PageHeader';
import { NewPlaylistForm } from '@/components/PlaylistForms';
import { requireMember } from '@/lib/auth';

export const metadata: Metadata = { title: 'New playlist' };

async function Gate() {
  await requireMember('/playlists/new');
  return <ImportPanel playlistId={null} tabs={['link', 'file', 'list', 'empty']} extra={<NewPlaylistForm />} />;
}

export default function NewPlaylistPage() {
  return (
    <div className="max-w-2xl">
      <PageHeader
        title="New playlist"
        description="Bring one from YouTube Music, Deezer, Apple Music or Spotify, paste a list of songs, or start empty and add them one by one."
      />
      <div className="panel p-5 sm:p-6">
        <Suspense fallback={<div className="h-56" />}>
          <Gate />
        </Suspense>
      </div>
    </div>
  );
}
