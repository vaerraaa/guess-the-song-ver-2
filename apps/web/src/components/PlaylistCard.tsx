import { Globe, Link2, Lock } from 'lucide-react';
import Link from 'next/link';
import type { PlaylistSummary } from '@/lib/playlists';

const VISIBILITY = {
  private: { icon: Lock, label: 'Private' },
  unlisted: { icon: Link2, label: 'Anyone with the link' },
  public: { icon: Globe, label: 'Public' },
} as const;

/** Proportion of playable / waiting / unusable tracks as one thin bar. */
export function AvailabilityBar({ playlist }: { playlist: PlaylistSummary }) {
  const total = Math.max(1, playlist.trackCount);
  const pct = (n: number) => `${(100 * n) / total}%`;
  return (
    <div className="flex h-1.5 overflow-hidden rounded-full bg-plum-line" aria-hidden>
      <span className="bg-mint" style={{ width: pct(playlist.playableCount) }} />
      <span className="bg-amber" style={{ width: pct(playlist.reviewCount) }} />
      <span className="bg-violet/60" style={{ width: pct(playlist.pendingCount) }} />
      <span className="bg-coral/70" style={{ width: pct(playlist.unavailableCount) }} />
    </div>
  );
}

export function PlaylistCard({ playlist }: { playlist: PlaylistSummary }) {
  const vis = VISIBILITY[playlist.visibility];
  const isTheme = playlist.sourceProvider === 'builtin';
  return (
    <Link
      href={`/playlists/${playlist.id}`}
      className="group panel flex flex-col gap-4 p-5 transition-colors hover:border-violet/60 hover:bg-plum-raised/70"
    >
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-lg leading-tight font-bold group-hover:text-amber">{playlist.title}</h3>
        {isTheme ? null : <vis.icon aria-label={vis.label} className="mt-1 size-4 shrink-0 text-dim" />}
      </div>
      {playlist.description ? <p className="line-clamp-2 text-sm text-haze">{playlist.description}</p> : null}
      <div className="mt-auto space-y-2">
        <AvailabilityBar playlist={playlist} />
        <p className="text-sm text-haze">
          <strong className="font-semibold text-paper">{playlist.playableCount}</strong> of {playlist.trackCount} {playlist.trackCount === 1 ? 'song' : 'songs'} playable
        </p>
      </div>
    </Link>
  );
}
