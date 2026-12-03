import { Headphones, Trophy, Zap } from 'lucide-react';
import Link from 'next/link';
import { Suspense } from 'react';
import { ActionCards, Hero, JoinCard } from '@/components/HomeHero';
import { Logo } from '@/components/Logo';
import { UserMenu, UserMenuFallback } from '@/components/UserMenu';

const ROUND_STEPS = [
  { icon: Headphones, title: 'Hear a clip', body: 'Everyone hears the same few seconds of a song at the same moment.' },
  { icon: Zap, title: 'Race to name it', body: 'Pick from four titles, or type it if your host turned on typed answers.' },
  { icon: Trophy, title: 'Climb the board', body: 'Right answers score, fast ones score more. Highest total wins.' },
];

export default function LandingPage() {
  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:h-[4.5rem] sm:px-6">
        <Logo />
        <div className="flex items-center gap-2">
          <Link href="/dashboard" className="btn btn-ghost btn-sm hidden sm:inline-flex">
            Home
          </Link>
          <Suspense fallback={<UserMenuFallback />}>
            <UserMenu />
          </Suspense>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-14 px-4 pt-8 sm:px-6 sm:pt-14">
        <section className="grid grid-cols-[minmax(0,1fr)] items-center gap-10 lg:grid-cols-[1.2fr_1fr] lg:gap-14">
          <Hero eyebrow="Bring your playlist. Challenge your friends." />
          <ActionCards />
        </section>

        <JoinCard />

        <section aria-labelledby="how" className="space-y-6 pb-6">
          <h2 id="how" className="text-2xl font-bold">
            How a round works
          </h2>
          <ol className="grid gap-4 sm:grid-cols-3">
            {ROUND_STEPS.map(({ icon: Icon, title, body }, i) => (
              <li key={title} className="card space-y-4 p-6">
                <div className="flex items-center justify-between">
                  <span className="grid size-11 place-items-center rounded-2xl bg-surface-2 text-lime">
                    <Icon aria-hidden className="size-5" />
                  </span>
                  <span className="font-display text-4xl leading-none font-bold text-surface-3 tabular-nums" aria-hidden>
                    0{i + 1}
                  </span>
                </div>
                <div className="space-y-1.5">
                  <h3 className="text-lg font-bold">{title}</h3>
                  <p className="text-muted">{body}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      </main>

      <footer className="mx-auto max-w-6xl border-t border-line/70 px-4 py-8 text-sm text-faint sm:px-6">
        Songs play as the free 30-second previews music stores publish. A personal, non-commercial project.
      </footer>
    </div>
  );
}
