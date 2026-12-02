import { DEFAULT_ROOM_SETTINGS } from '@gts/core';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { createRoomAction } from '@/app/actions/rooms';
import { GameSettingsForm } from '@/components/GameSettingsForm';
import { PageHeader, PageSkeleton } from '@/components/PageHeader';
import { SetupNotice } from '@/components/SetupNotice';
import { requireMember } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/env';
import { playlistOptions } from '@/lib/playlistOptions';

export const metadata: Metadata = { title: 'New game' };

async function CreateGame({ searchParams }: { searchParams: PageProps<'/play'>['searchParams'] }) {
  const [{ playlist }, user] = await Promise.all([searchParams, requireMember('/play')]);
  const options = await playlistOptions(user);
  return (
    <div className="panel p-5 sm:p-8">
      <GameSettingsForm
        action={createRoomAction}
        playlists={options}
        initial={DEFAULT_ROOM_SETTINGS}
        initialPlaylistId={typeof playlist === 'string' ? playlist : undefined}
        submitLabel="Create room"
        pendingLabel="Creating room…"
      />
    </div>
  );
}

export default function PlayPage(props: PageProps<'/play'>) {
  return (
    <div className="max-w-3xl">
      <PageHeader title="New game" description="Choose what to play and how. You’ll get a room code to share, and you can still change these in the lobby." />
      {isSupabaseConfigured() ? (
        <Suspense fallback={<PageSkeleton blocks={2} />}>
          <CreateGame searchParams={props.searchParams} />
        </Suspense>
      ) : (
        <SetupNotice />
      )}
    </div>
  );
}
