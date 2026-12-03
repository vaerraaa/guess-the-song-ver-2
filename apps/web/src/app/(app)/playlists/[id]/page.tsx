import { DEFAULT_ROOM_SETTINGS, minimumTracksFor, type TrackStatus } from '@gts/core';
import { ExternalLink, Play, RotateCcw } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { retryTracksAction } from '@/app/actions/playlists';
import { ImportPanel } from '@/components/ImportPanel';
import { MatchProgress } from '@/components/MatchProgress';
import { PageSkeleton } from '@/components/PageHeader';
import { AvailabilityBar } from '@/components/PlaylistCard';
import { AddTrackForm, DeletePlaylistButton, EditPlaylistForm, RemoveTrackButton, RetryTrackButton, ReviewButtons } from '@/components/PlaylistForms';
import { TrackFilter, type TrackGroup } from '@/components/TrackFilter';
import { TrackStatusBadge } from '@/components/TrackStatusBadge';
import { requireUser } from '@/lib/auth';
import { getMatchState, getPlaylist } from '@/lib/playlists';

export const metadata: Metadata = { title: 'Playlist' };

/** Which filter a song belongs to (see TrackFilter); everything else only shows under All. */
function groupOf(status: TrackStatus): TrackGroup | 'other' {
  if (status === 'needs_review') return 'review';
  if (status === 'unavailable' || status === 'failed') return 'unavailable';
  return 'other';
}

const SOURCE_LABEL: Record<string, string> = {
  deezer: 'Deezer',
  youtube: 'YouTube',
  spotify: 'a Spotify export',
  apple_music: 'Apple Music',
  csv: 'a file',
  paste: 'a pasted list',
};

async function PlaylistDetail({ params }: { params: PageProps<'/playlists/[id]'>['params'] }) {
  const { id } = await params;
  const user = await requireUser(`/playlists/${id}`);
  const result = await getPlaylist(id);
  if (!result) notFound();
  const { playlist, tracks } = result;
  const isOwner = playlist.ownerId === user.id;
  const matchState = isOwner && playlist.pendingCount > 0 ? await getMatchState() : null;
  const minimum = minimumTracksFor(DEFAULT_ROOM_SETTINGS);
  const source = SOURCE_LABEL[playlist.sourceProvider];
  const retryAll = retryTracksAction.bind(null, playlist.id, undefined);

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
            {source ? (
              <p className="text-sm text-dim">
                Imported from{' '}
                {playlist.sourceUrl ? (
                  <a
                    href={playlist.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-haze underline-offset-2 hover:text-paper hover:underline"
                  >
                    {source}
                    <ExternalLink aria-hidden className="size-3" />
                  </a>
                ) : (
                  source
                )}
              </p>
            ) : null}
          </div>
          <Link
            href={`/play?playlist=${playlist.id}`}
            className={`btn btn-primary ${playlist.playableCount < minimum ? 'pointer-events-none opacity-50' : ''}`}
            aria-disabled={playlist.playableCount < minimum}
          >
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
            {playlist.unavailableCount ? <>, {playlist.unavailableCount} unavailable</> : null} of {playlist.trackCount}{' '}
            {playlist.trackCount === 1 ? 'song' : 'songs'}
          </p>
        </div>
        {matchState ? (
          <MatchProgress
            playlistId={playlist.id}
            total={playlist.trackCount}
            pending={playlist.pendingCount}
            playable={playlist.playableCount}
            minimum={minimum}
            state={matchState}
          />
        ) : null}
        {isOwner && playlist.reviewCount ? (
          <p className="max-w-2xl rounded-xl bg-amber/10 px-4 py-3 text-sm text-amber">
            {playlist.reviewCount === 1 ? 'One song has' : `${playlist.reviewCount} songs have`} a possible preview that might be a different version.
            Choose <strong>Needs review</strong> above the song list to see just those, then pick <strong>Use it</strong> or <strong>Not it</strong>.
          </p>
        ) : null}
      </header>

      {isOwner ? (
        <section aria-labelledby="add" className="panel space-y-4 p-5 sm:p-6">
          <h2 id="add" className="text-xl font-bold">
            Add songs
          </h2>
          <ImportPanel playlistId={playlist.id} tabs={['one', 'link', 'file', 'list']} extra={<AddTrackForm playlistId={playlist.id} />} />
        </section>
      ) : null}

      <section aria-labelledby="songs" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="songs" className="text-xl font-bold">
            Songs
          </h2>
          {isOwner && (playlist.unavailableCount || playlist.reviewCount) ? (
            <form action={retryAll}>
              <button type="submit" className="btn btn-ghost btn-sm">
                <RotateCcw aria-hidden className="size-4" />
                Look again for unmatched songs
              </button>
            </form>
          ) : null}
        </div>
        {tracks.length ? (
          <TrackFilter total={playlist.trackCount} review={playlist.reviewCount} unavailable={playlist.unavailableCount}>
            <ol className="panel divide-y divide-plum-line/70 overflow-hidden">
              {tracks.map((t, i) => (
                // content-visibility lets the browser skip laying out rows that are off screen, so
                // a playlist with thousands of songs still scrolls smoothly.
                <li
                  key={t.id}
                  data-group={groupOf(t.status)}
                  className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 [contain-intrinsic-size:auto_4.5rem] [content-visibility:auto] sm:flex-nowrap sm:gap-4"
                >
                  <span className="w-7 shrink-0 text-right text-sm text-dim tabular-nums">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{t.song.title}</p>
                    <p className="truncate text-sm text-haze">{t.song.artist}</p>
                    {isOwner && t.statusReason && (t.status === 'needs_review' || t.status === 'unavailable' || t.status === 'failed') ? (
                      <p className="mt-0.5 text-sm text-dim">{t.statusReason}</p>
                    ) : null}
                  </div>
                  <div className="ml-10 flex items-center gap-2 sm:ml-0">
                    {isOwner && t.status === 'needs_review' ? <ReviewButtons playlistId={playlist.id} trackId={t.id} title={t.song.title} /> : null}
                    {isOwner && (t.status === 'unavailable' || t.status === 'failed') ? (
                      <RetryTrackButton playlistId={playlist.id} trackId={t.id} title={t.song.title} />
                    ) : null}
                    <TrackStatusBadge status={t.status} reason={t.statusReason} />
                    {isOwner ? <RemoveTrackButton playlistId={playlist.id} trackId={t.id} title={t.song.title} /> : null}
                  </div>
                </li>
              ))}
            </ol>
          </TrackFilter>
        ) : (
          <p className="panel border-dashed p-6 text-haze">{isOwner ? 'No songs yet. Add some above.' : 'This playlist is empty.'}</p>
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
