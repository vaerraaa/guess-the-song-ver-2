import { Play } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { PageSkeleton } from '@/components/PageHeader';
import { AvailabilityBar } from '@/components/PlaylistCard';
import { AddTrackForm, DeletePlaylistButton, EditPlaylistForm, RemoveTrackButton } from '@/components/PlaylistForms';
import { TrackStatusBadge } from '@/components/TrackStatusBadge';
import { requireMember } from '@/lib/auth';
import { getPlaylist } from '@/lib/playlists';

export const metadata: Metadata = { title: 'Playlist' };

async function PlaylistDetail({ params }: { params: PageProps<'/playlists/[id]'>['params'] }) {
  const { id } = await params;
  const user = await requireMember(`/playlists/${id}`);
  const result = await getPlaylist(id);
  if (!result) notFound();
  const { playlist, tracks } = result;
  const isOwner = playlist.ownerId === user.id;
  const waiting = playlist.pendingCount > 0;

  return (
    <div className="space-y-10">
      <header className="space-y-5">
        <Link href="/playlists" className="text-sm font-semibold text-haze hover:text-paper">
          Playlists
        </Link>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl space-y-2">
            <h1 className="text-3xl font-extrabold sm:text-4xl">{playlist.title}</h1>
            {playlist.description ? <p className="text-haze">{playlist.description}</p> : null}
          </div>
          <Link href={`/play?playlist=${playlist.id}`} className={`btn btn-primary ${playlist.playableCount < 4 ? 'pointer-events-none opacity-50' : ''}`} aria-disabled={playlist.playableCount < 4}>
            <Play aria-hidden className="size-4 fill-current" />
            Host with this playlist
          </Link>
        </div>
        <div className="max-w-md space-y-2">
          <AvailabilityBar playlist={playlist} />
          <p className="text-sm text-haze">
            <strong className="text-paper">{playlist.playableCount}</strong> playable
            {playlist.pendingCount ? <>, {playlist.pendingCount} waiting</> : null}
            {playlist.reviewCount ? <>, {playlist.reviewCount} to review</> : null}
            {playlist.unavailableCount ? <>, {playlist.unavailableCount} unavailable</> : null}
            {' '}of {playlist.trackCount} {playlist.trackCount === 1 ? 'song' : 'songs'}
          </p>
        </div>
        {waiting ? (
          <p className="max-w-2xl rounded-xl bg-violet/10 px-4 py-3 text-sm text-violet-soft">
            Songs marked “Pending” are waiting to be matched to an authorised audio preview. Automatic matching is the next part being built; until
            it’s live, pending songs can’t be played. Songs someone has already matched, like everything in the theme playlists, play straight away.
          </p>
        ) : null}
      </header>

      {isOwner ? (
        <section aria-labelledby="add" className="panel space-y-4 p-5 sm:p-6">
          <h2 id="add" className="text-xl font-bold">
            Add a song
          </h2>
          <AddTrackForm playlistId={playlist.id} />
        </section>
      ) : null}

      <section aria-labelledby="songs" className="space-y-3">
        <h2 id="songs" className="text-xl font-bold">
          Songs
        </h2>
        {tracks.length ? (
          <ol className="panel divide-y divide-plum-line/70 overflow-hidden">
            {tracks.map((t, i) => (
              <li key={t.id} className="flex items-center gap-3 px-4 py-3 sm:gap-4">
                <span className="w-7 shrink-0 text-right text-sm text-dim tabular-nums">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{t.song.title}</p>
                  <p className="truncate text-sm text-haze">{t.song.artist}</p>
                </div>
                <TrackStatusBadge status={t.status} reason={t.statusReason} />
                {isOwner ? <RemoveTrackButton playlistId={playlist.id} trackId={t.id} title={t.song.title} /> : null}
              </li>
            ))}
          </ol>
        ) : (
          <p className="panel border-dashed p-6 text-haze">{isOwner ? 'No songs yet. Add the first one above.' : 'This playlist is empty.'}</p>
        )}
      </section>

      {isOwner ? (
        <section aria-labelledby="settings" className="panel space-y-5 p-5 sm:p-6">
          <h2 id="settings" className="text-xl font-bold">
            Playlist settings
          </h2>
          <EditPlaylistForm id={playlist.id} title={playlist.title} description={playlist.description ?? ''} visibility={playlist.visibility} />
          <div className="border-t border-plum-line pt-5">
            <DeletePlaylistButton id={playlist.id} title={playlist.title} />
          </div>
        </section>
      ) : null}
    </div>
  );
}

export default function PlaylistPage(props: PageProps<'/playlists/[id]'>) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <PlaylistDetail params={props.params} />
    </Suspense>
  );
}
