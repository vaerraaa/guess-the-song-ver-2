import { ArrowUpRight, Hash, ListPlus, Play } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { JoinCodeForm } from './CodeInput';
import { Equalizer } from './ui/Equalizer';

/** The big question, a line of explanation, and a waveform that sways under it. */
export function Hero({ eyebrow, children }: { eyebrow?: ReactNode; children?: ReactNode }) {
  return (
    <div className="min-w-0 space-y-6">
      {eyebrow ? (
        <p className="eyebrow">
          <span className="pulse-dot" aria-hidden />
          {eyebrow}
        </p>
      ) : null}
      <h1 className="text-5xl leading-[0.95] font-bold sm:text-6xl lg:text-7xl">
        How well do you know <span className="text-lime">your music?</span>
      </h1>
      <p className="max-w-lg text-lg text-muted">
        {children ??
          'Everyone hears the same few seconds of a song at the same moment. Name it first to score the most. Bring your own playlist, share a code, and play from any phone or laptop.'}
      </p>
      <Equalizer mode="wave" bars={44} height="4.5rem" barWidth="0.3rem" gap="0.28rem" className="max-w-full overflow-hidden" />
    </div>
  );
}

/** The two main things to do: host a game, or make a playlist. */
export function ActionCards() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
      <Link
        href="/play"
        className="group relative flex min-h-44 flex-col justify-between gap-6 overflow-hidden rounded-[var(--radius-card)] bg-lime p-6 text-ink transition-transform duration-300 ease-[var(--ease-spring)] hover:-translate-y-1 active:scale-[0.99] sm:p-7"
      >
        <span className="flex items-start justify-between">
          <span className="grid size-14 place-items-center rounded-2xl bg-ink text-lime transition-transform duration-300 ease-[var(--ease-spring)] group-hover:scale-110">
            <Play aria-hidden className="size-6 translate-x-0.5 fill-current" />
          </span>
          <ArrowUpRight aria-hidden className="size-6 transition-transform duration-300 group-hover:translate-x-1 group-hover:-translate-y-1" />
        </span>
        <span>
          <span className="block font-display text-3xl font-bold tracking-tight">Host a game</span>
          <span className="mt-1 block font-medium text-ink/70">Pick a playlist, set the rules, share the code.</span>
        </span>
      </Link>
      <Link href="/playlists/new" className="card group flex min-h-44 flex-col justify-between gap-6 p-6 sm:p-7">
        <span className="flex items-start justify-between">
          <span className="grid size-14 place-items-center rounded-2xl bg-lilac/15 text-lilac transition-transform duration-300 ease-[var(--ease-spring)] group-hover:scale-110">
            <ListPlus aria-hidden className="size-6" />
          </span>
          <ArrowUpRight
            aria-hidden
            className="size-6 text-muted transition-transform duration-300 group-hover:translate-x-1 group-hover:-translate-y-1 group-hover:text-white"
          />
        </span>
        <span>
          <span className="block font-display text-3xl font-bold tracking-tight">Create a playlist</span>
          <span className="mt-1 block text-muted">From a link, an exported file or a list of songs.</span>
        </span>
      </Link>
    </div>
  );
}

/** "Got a code?" strip with the room-code tiles and a Join button. */
export function JoinCard() {
  return (
    <section aria-labelledby="join-title" className="card flex flex-col gap-5 p-6 sm:p-7 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex items-start gap-4">
        <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-surface-2 text-lime">
          <Hash aria-hidden className="size-5" />
        </span>
        <div className="space-y-1">
          <h2 id="join-title" className="text-2xl font-bold">
            Got a room code?
          </h2>
          <p className="text-muted">Type the 5 letters your host shared, or paste their invite link.</p>
        </div>
      </div>
      <JoinCodeForm inline />
    </section>
  );
}
