import { Headphones, Trophy, Users } from 'lucide-react';
import Link from 'next/link';
import { Suspense } from 'react';
import { JoinCodeForm } from '@/components/CodeInput';
import { Logo } from '@/components/Logo';
import { UserMenu, UserMenuFallback } from '@/components/UserMenu';

const ROUND_STEPS = [
  { icon: Headphones, title: 'Hear a clip', body: 'Everyone hears the same few seconds of a song at the same moment.' },
  { icon: Users, title: 'Race to name it', body: 'Pick from four titles, or type it if your host turned on typed answers.' },
  { icon: Trophy, title: 'Climb the board', body: 'Right answers score, fast ones score more. Highest total wins.' },
];

export default function LandingPage() {
  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Logo />
        <Suspense fallback={<UserMenuFallback />}>
          <UserMenu />
        </Suspense>
      </header>

      <main className="mx-auto max-w-6xl px-4 sm:px-6">
        <section className="grid items-center gap-12 py-12 sm:py-20 lg:grid-cols-[1.1fr_1fr] lg:gap-16">
          <div className="space-y-6">
            <h1 className="text-5xl leading-[0.95] font-extrabold sm:text-6xl lg:text-7xl">Name that tune before your friends do.</h1>
            <p className="max-w-lg text-lg text-haze">
              Bring your playlist, challenge your friends, guess the song. Make a room, share the code and play together from any phone or
              laptop.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link href="/play" className="btn btn-primary">
                Host a game
              </Link>
              <Link href="/playlists/new" className="btn btn-secondary">
                Make a playlist
              </Link>
            </div>
          </div>

          <div className="panel relative p-6 sm:p-8">
            <h2 className="mb-1 text-2xl font-bold">Got a code?</h2>
            <p className="mb-6 text-sm text-haze">Type it, or paste the invite link your host sent.</p>
            <JoinCodeForm />
          </div>
        </section>

        <section aria-labelledby="how" className="border-t border-plum-line/60 py-14">
          <h2 id="how" className="mb-8 text-2xl font-bold">
            How a round works
          </h2>
          <ol className="grid gap-8 sm:grid-cols-3">
            {ROUND_STEPS.map(({ icon: Icon, title, body }, i) => (
              <li key={title} className="flex gap-4">
                <span className="w-7 shrink-0 font-display text-4xl leading-none font-extrabold text-plum-line tabular-nums" aria-hidden>
                  {i + 1}
                </span>
                <div className="space-y-1.5">
                  <h3 className="flex items-center gap-2 text-lg font-bold">
                    <Icon aria-hidden className="size-5 text-amber" />
                    {title}
                  </h3>
                  <p className="text-haze">{body}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      </main>

      <footer className="mx-auto max-w-6xl px-4 pb-10 text-sm text-dim sm:px-6">
        Songs play as the free 30-second previews music stores publish. A personal, non-commercial project.
      </footer>
    </div>
  );
}
