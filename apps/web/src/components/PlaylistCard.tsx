import { Globe, Link2, Lock, Sparkles } from 'lucide-react';
import Link from 'next/link';
import type { PlaylistSummary } from '@/lib/playlists';
import { Equalizer } from './ui/Equalizer';

const VISIBILITY = {
  private: { icon: Lock, label: 'Private' },
  unlisted: { icon: Link2, label: 'Anyone with the link' },
  public: { icon: Globe, label: 'Public' },
} as const;

/** A small number from the playlist id, so each cover's waveform is its own. */
function seedOf(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 997;
  return h;
}

/** Cover art: a still waveform, lime for your playlists and purple for the built-in themes. */
export function PlaylistCover({ id, theme, className = '' }: { id: string; theme: boolean; className?: string }) {
  return (
    <div aria-hidden className={`flex items-end overflow-hidden rounded-2xl bg-ink-2 px-4 pt-4 pb-3 ${className}`}>
      <Equalizer
        mode="shape"
        bars={22}
        seed={seedOf(id)}
        height="100%"
        barWidth="0.3rem"
        gap="0.22rem"
        bottom
        className="w-full justify-between"
        color={theme ? 'var(--color-lilac)' : 'var(--color-lime)'}
      />
    </div>
  );
}

/** Proportion of playable / to review / waiting / unusable tracks as one thin bar. */
export function AvailabilityBar({ playlist }: { playlist: PlaylistSummary }) {
  const total = Math.max(1, playlist.trackCount);
  const pct = (n: number) => `${(100 * n) / total}%`;
  return (
    <div className="flex h-1.5 gap-px overflow-hidden rounded-full bg-surface-3" aria-hidden>
      <span className="bg-lime transition-[width] duration-500" style={{ width: pct(playlist.playableCount) }} />
      <span className="bg-warn transition-[width] duration-500" style={{ width: pct(playlist.reviewCount) }} />
      <span className="bg-lilac/70 transition-[width] duration-500" style={{ width: pct(playlist.pendingCount) }} />
      <span className="bg-danger/80 transition-[width] duration-500" style={{ width: pct(playlist.unavailableCount) }} />
    </div>
  );
}

export function PlaylistCard({ playlist }: { playlist: PlaylistSummary }) {
  const vis = VISIBILITY[playlist.visibility];
  const isTheme = playlist.sourceProvider === 'builtin';
  return (
    <Link href={`/playlists/${playlist.id}`} className="group card flex flex-col gap-4 p-3 pb-5">
      <div className="relative">
        <PlaylistCover id={playlist.id} theme={isTheme} className="h-24" />
        <span className="absolute top-2.5 right-2.5 chip bg-ink/80 px-2 py-1 text-xs">
          {isTheme ? (
            <>
              <Sparkles aria-hidden className="size-3 text-lilac" /> Theme
            </>
          ) : (
            <>
              <vis.icon aria-hidden className="size-3" /> {vis.label === 'Anyone with the link' ? 'Unlisted' : vis.label}
            </>
          )}
        </span>
      </div>
      <div className="space-y-1 px-2">
        <h3 className="text-lg leading-tight font-bold transition-colors group-hover:text-lime">{playlist.title}</h3>
        {playlist.description ? <p className="line-clamp-2 text-sm text-muted">{playlist.description}</p> : null}
      </div>
      <div className="mt-auto space-y-2 px-2">
        <AvailabilityBar playlist={playlist} />
        <p className="text-sm text-muted">
          <strong className="font-semibold text-white tabular-nums">{playlist.playableCount}</strong> of {playlist.trackCount}{' '}
          {playlist.trackCount === 1 ? 'song' : 'songs'} playable
        </p>
      </div>
    </Link>
  );
}
