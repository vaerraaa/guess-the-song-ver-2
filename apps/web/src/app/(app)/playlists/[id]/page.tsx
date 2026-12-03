import { DEFAULT_ROOM_SETTINGS, minimumTracksFor, type TrackStatus } from '@gts/core';
import { ArrowLeft, ExternalLink, Music2, Play, RotateCcw } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { retryTracksAction } from '@/app/actions/playlists';
import { ImportPanel } from '@/components/ImportPanel';
import { MatchProgress } from '@/components/MatchProgress';
import { PageSkeleton } from '@/components/PageHeader';
import { AvailabilityBar, PlaylistCover } from '@/components/PlaylistCard';
import { AddTrackForm, DeletePlaylistButton, EditPlaylistForm, RemoveTrackButton, RetryTrackButton, ReviewButtons } from '@/components/PlaylistForms';
import { TrackFilter, type TrackGroup } from '@/components/TrackFilter';
import { TrackStatusBadge } from '@/components/TrackStatusBadge';
import { Notice } from '@/components/ui/Notice';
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

function Stat({ value, label, tone }: { value: number; label: string; tone: string }) {
  return (
    <div className="min-w-24">
      <p className={`font-display text-3xl font-bold tabular-nums ${tone}`}>{value.toLocaleString('en-US')}</p>
      <p className="text-sm text-muted">{label}</p>
    </div>
  );
}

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
  const isTheme = playlist.sourceProvider === 'builtin';

  return (
    <div className="space-y-10">
      <header className="space-y-6">
        <Link href="/playlists" className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted transition-colors hover:text-white">
          <ArrowLeft aria-hidden className="size-4" />
          Playlists
        </Link>
        <div className="flex flex-col gap-6 sm:flex-row sm:items-end">
          <PlaylistCover id={playlist.id} theme={isTheme} className="size-36 shrink-0 sm:size-44" />
          <div className="min-w-0 flex-1 space-y-3">
            <p className="eyebrow">{isTheme ? 'Theme playlist' : 'Playlist'}</p>
            <h1 className="text-4xl font-bold break-words sm:text-5xl">{playlist.title}</h1>
            {playlist.description ? <p className="max-w-2xl text-muted">{playlist.description}</p> : null}
            {source ? (
              <p className="text-sm text-muted">
                Imported from{' '}
                {playlist.sourceUrl ? (
                  <a
                    href={playlist.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-white underline-offset-4 hover:text-lime hover:underline"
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
            className={`btn btn-primary btn-lg self-start sm:self-end ${playlist.playableCount < minimum ? 'pointer-events-none opacity-45' : ''}`}
            aria-disabled={playlist.playableCount < minimum}
          >
            <Play aria-hidden className="size-5 fill-current" />
            Host with this playlist
          </Link>
        </div>

        <div className="card space-y-4 p-5 sm:p-6">
          <div className="flex flex-wrap gap-x-10 gap-y-4">
            <Stat value={playlist.playableCount} label="playable" tone="text-lime" />
            {playlist.pendingCount ? <Stat value={playlist.pendingCount} label="waiting" tone="text-lilac-soft" /> : null}
            {playlist.reviewCount ? <Stat value={playlist.reviewCount} label="to review" tone="text-warn" /> : null}
            {playlist.unavailableCount ? <Stat value={playlist.unavailableCount} label="unavailable" tone="text-danger" /> : null}
            <Stat value={playlist.trackCount} label={playlist.trackCount === 1 ? 'song in all' : 'songs in all'} tone="text-white" />
          </div>
          <AvailabilityBar playlist={playlist} />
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
          <Notice tone="warn" className="max-w-2xl">
            {playlist.reviewCount === 1 ? 'One song has' : `${playlist.reviewCount} songs have`} a possible preview that might be a different version.
            Choose <strong>Needs review</strong> above the song list to see just those, then pick <strong>Use it</strong> or <strong>Not it</strong>.
          </Notice>
        ) : null}
      </header>

      {isOwner ? (
        <section aria-labelledby="add" className="card space-y-5 p-5 sm:p-7">
          <h2 id="add" className="text-2xl font-bold">
            Add songs
          </h2>
          <ImportPanel playlistId={playlist.id} tabs={['one', 'link', 'file', 'list']} extra={<AddTrackForm playlistId={playlist.id} />} />
        </section>
      ) : null}

      <section aria-labelledby="songs" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="songs" className="text-2xl font-bold">
            Songs
          </h2>
          {isOwner && (playlist.unavailableCount || playlist.reviewCount) ? (
            <form action={retryAll}>
              <button type="submit" className="btn btn-secondary btn-sm">
                <RotateCcw aria-hidden className="size-4" />
                Look again for unmatched songs
              </button>
            </form>
          ) : null}
        </div>
        {tracks.length ? (
          <TrackFilter total={playlist.trackCount} review={playlist.reviewCount} unavailable={playlist.unavailableCount}>
            <ol className="card divide-y divide-line overflow-hidden">
              {tracks.map((t, i) => (
                // content-visibility lets the browser skip laying out rows that are off screen, so
                // a playlist with thousands of songs still scrolls smoothly.
                <li
                  key={t.id}
                  data-group={groupOf(t.status)}
                  className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-3 transition-colors [contain-intrinsic-size:auto_4.5rem] [content-visibility:auto] hover:bg-white/[0.02] sm:flex-nowrap sm:gap-4 sm:px-4"
                >
                  <span className="w-7 shrink-0 text-right text-sm text-faint tabular-nums">{i + 1}</span>
                  {t.song.artworkUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element -- artwork from the preview provider's CDN
                    <img
                      src={t.song.artworkUrl}
                      alt=""
                      width={44}
                      height={44}
                      loading="lazy"
                      decoding="async"
                      className="size-11 shrink-0 rounded-lg bg-surface-2 object-cover"
                    />
                  ) : (
                    <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-lg bg-surface-2 text-faint">
                      <Music2 className="size-4" />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{t.song.title}</p>
                    <p className="truncate text-sm text-muted">{t.song.artist}</p>
                    {isOwner && t.statusReason && (t.status === 'needs_review' || t.status === 'unavailable' || t.status === 'failed') ? (
                      <p className="mt-0.5 text-sm text-faint">{t.statusReason}</p>
                    ) : null}
                  </div>
                  <div className="ml-[5.5rem] flex flex-wrap items-center gap-2 sm:ml-0 sm:flex-nowrap">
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
          <p className="card card-dashed p-6 text-muted">{isOwner ? 'No songs yet. Add some above.' : 'This playlist is empty.'}</p>
        )}
      </section>

      {isOwner ? (
        <section aria-labelledby="settings" className="card space-y-6 p-5 sm:p-7">
          <h2 id="settings" className="text-2xl font-bold">
            Playlist settings
          </h2>
          <EditPlaylistForm id={playlist.id} title={playlist.title} description={playlist.description ?? ''} visibility={playlist.visibility} />
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-6">
            <p className="text-sm text-muted">Deleting removes the playlist and its song list for good.</p>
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
