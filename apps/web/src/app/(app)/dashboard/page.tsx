import { ArrowRight, ListPlus } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { ActionCards, Hero, JoinCard } from '@/components/HomeHero';
import { SectionHeader } from '@/components/PageHeader';
import { PlaylistCard } from '@/components/PlaylistCard';
import { SetupNotice } from '@/components/SetupNotice';
import { requireUser } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/env';
import { listMyPlaylists, listThemePlaylists } from '@/lib/playlists';

export const metadata: Metadata = { title: 'Home' };

async function Greeting() {
  const user = await requireUser('/dashboard');
  return <>Hey {user.username}, ready to play?</>;
}

async function Playlists() {
  const user = await requireUser('/dashboard');
  const [mine, themes] = await Promise.all([listMyPlaylists(user), listThemePlaylists()]);

  return (
    <>
      <section className="space-y-5" aria-labelledby="yours">
        <SectionHeader
          id="yours"
          title="Your playlists"
          count={mine.length || undefined}
          action={
            mine.length ? (
              <Link href="/playlists" className="btn btn-ghost btn-sm">
                See all
                <ArrowRight aria-hidden className="size-4" />
              </Link>
            ) : null
          }
        />
        {mine.length ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {mine.slice(0, 3).map((p) => (
              <PlaylistCard key={p.id} playlist={p} />
            ))}
          </div>
        ) : (
          <div className="card card-dashed flex flex-wrap items-center justify-between gap-4 p-6">
            <p className="text-muted">No playlists yet. Build one from the songs you and your friends love.</p>
            <Link href="/playlists/new" className="btn btn-secondary">
              <ListPlus aria-hidden className="size-4" />
              New playlist
            </Link>
          </div>
        )}
      </section>

      <section className="space-y-5" aria-labelledby="themes">
        <SectionHeader
          id="themes"
          title="Theme playlists"
          description="Ready to play right now: genres, decades, Bollywood and film songs."
          action={
            themes.length > 6 ? (
              <Link href="/playlists#themes" className="btn btn-ghost btn-sm">
                All {themes.length} themes
                <ArrowRight aria-hidden className="size-4" />
              </Link>
            ) : null
          }
        />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {themes.slice(0, 6).map((p) => (
            <PlaylistCard key={p.id} playlist={p} />
          ))}
        </div>
      </section>
    </>
  );
}

function PlaylistsSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading playlists" className="space-y-5">
      <div className="skeleton h-8 w-56 rounded-xl" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="skeleton h-56 rounded-[var(--radius-card)]" style={{ animationDelay: `${i * 120}ms` }} />
        ))}
      </div>
    </div>
  );
}

export default function DashboardPage() {
  if (!isSupabaseConfigured()) return <SetupNotice />;
  return (
    <div className="space-y-14">
      <section className="grid grid-cols-[minmax(0,1fr)] items-center gap-10 lg:grid-cols-[1.2fr_1fr] lg:gap-14">
        <Hero
          eyebrow={
            <Suspense fallback="Ready to play?">
              <Greeting />
            </Suspense>
          }
        />
        <ActionCards />
      </section>
      <JoinCard />
      <Suspense fallback={<PlaylistsSkeleton />}>
        <Playlists />
      </Suspense>
    </div>
  );
}
