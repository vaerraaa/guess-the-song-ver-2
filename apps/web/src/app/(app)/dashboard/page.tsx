import { ListPlus, LogIn, Play } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { PageSkeleton } from '@/components/PageHeader';
import { PlaylistCard } from '@/components/PlaylistCard';
import { SetupNotice } from '@/components/SetupNotice';
import { requireUser } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/env';
import { listMyPlaylists, listThemePlaylists } from '@/lib/playlists';

export const metadata: Metadata = { title: 'Home' };

async function Dashboard() {
  const user = await requireUser('/dashboard');
  const [mine, themes] = await Promise.all([user.isGuest ? Promise.resolve([]) : listMyPlaylists(user), listThemePlaylists()]);

  return (
    <div className="space-y-12">
      <section className="space-y-6">
        <h1 className="text-3xl font-extrabold sm:text-4xl">Hey {user.username}, ready to play?</h1>
        <div className="grid gap-4 sm:grid-cols-2">
          <Link href="/play" className="panel group flex items-center gap-4 border-amber/30 bg-amber/[0.07] p-6 hover:border-amber/70">
            <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-amber text-night shadow-[0_4px_0_var(--color-amber-deep)]">
              <Play aria-hidden className="size-6 fill-current" />
            </span>
            <span>
              <span className="block font-display text-xl font-bold">Host a game</span>
              <span className="text-sm text-haze">Pick a playlist, set the rules, share the code.</span>
            </span>
          </Link>
          <Link href="/join" className="panel group flex items-center gap-4 p-6 hover:border-violet/60">
            <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-plum-raised text-violet-soft">
              <LogIn aria-hidden className="size-6" />
            </span>
            <span>
              <span className="block font-display text-xl font-bold">Join with a code</span>
              <span className="text-sm text-haze">A friend is hosting? Enter their 5-letter code.</span>
            </span>
          </Link>
        </div>
      </section>

      {user.isGuest ? (
        <section className="panel flex flex-wrap items-center justify-between gap-4 p-6">
          <div className="space-y-1">
            <h2 className="text-xl font-bold">You’re playing as a guest</h2>
            <p className="text-haze">Create a free account to host games, build playlists and keep your stats.</p>
          </div>
          <Link href="/signup" className="btn btn-primary">
            Create account
          </Link>
        </section>
      ) : (
        <section className="space-y-4">
          <div className="flex items-end justify-between gap-4">
            <h2 className="text-2xl font-bold">Your playlists</h2>
            <Link href="/playlists" className="btn btn-ghost btn-sm">
              See all
            </Link>
          </div>
          {mine.length ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {mine.slice(0, 3).map((p) => (
                <PlaylistCard key={p.id} playlist={p} />
              ))}
            </div>
          ) : (
            <div className="panel flex flex-wrap items-center justify-between gap-4 border-dashed p-6">
              <p className="text-haze">No playlists yet. Build one from the songs you and your friends love.</p>
              <Link href="/playlists/new" className="btn btn-secondary">
                <ListPlus aria-hidden className="size-4" />
                New playlist
              </Link>
            </div>
          )}
        </section>
      )}

      <section className="space-y-4">
        <div className="space-y-1">
          <h2 className="text-2xl font-bold">Theme playlists</h2>
          <p className="text-haze">Ready to play right now: genres, decades, Bollywood and film songs.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {themes.slice(0, 6).map((p) => (
            <PlaylistCard key={p.id} playlist={p} />
          ))}
        </div>
        {themes.length > 6 ? (
          <Link href="/playlists#themes" className="btn btn-secondary btn-sm">
            All {themes.length} themes
          </Link>
        ) : null}
      </section>
    </div>
  );
}

export default function DashboardPage() {
  if (!isSupabaseConfigured()) return <SetupNotice />;
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Dashboard />
    </Suspense>
  );
}
