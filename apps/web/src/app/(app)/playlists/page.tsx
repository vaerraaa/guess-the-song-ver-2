import { ListPlus } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { PageHeader, PageSkeleton, SectionHeader } from '@/components/PageHeader';
import { PlaylistCard } from '@/components/PlaylistCard';
import { SetupNotice } from '@/components/SetupNotice';
import { requireUser } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/env';
import { listMyPlaylists, listThemePlaylists } from '@/lib/playlists';

export const metadata: Metadata = { title: 'Playlists' };

async function Library() {
  const user = await requireUser('/playlists');
  const [mine, themes] = await Promise.all([listMyPlaylists(user), listThemePlaylists()]);
  return (
    <div className="space-y-14">
      <section className="space-y-5" aria-labelledby="mine">
        <SectionHeader id="mine" title="Yours" count={mine.length} />
        {mine.length ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {mine.map((p) => (
              <PlaylistCard key={p.id} playlist={p} />
            ))}
          </div>
        ) : (
          <div className="card card-dashed flex flex-wrap items-center justify-between gap-4 p-6">
            <p className="text-muted">Nothing here yet. Make a playlist from a link, an exported file or a list of songs.</p>
            <Link href="/playlists/new" className="btn btn-secondary">
              <ListPlus aria-hidden className="size-4" />
              New playlist
            </Link>
          </div>
        )}
      </section>

      <section id="themes" className="scroll-mt-28 space-y-5" aria-labelledby="themes-title">
        <SectionHeader
          id="themes-title"
          title="Theme playlists"
          count={themes.length}
          description="Built in and ready to play. Every song is already matched to a preview."
        />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {themes.map((p) => (
            <PlaylistCard key={p.id} playlist={p} />
          ))}
        </div>
      </section>
    </div>
  );
}

export default function PlaylistsPage() {
  return (
    <>
      <PageHeader
        eyebrow="Library"
        title="Playlists"
        description="Songs to play with. Lime means ready to play."
        actions={
          <Link href="/playlists/new" className="btn btn-primary">
            <ListPlus aria-hidden className="size-4" />
            New playlist
          </Link>
        }
      />
      {isSupabaseConfigured() ? (
        <Suspense fallback={<PageSkeleton blocks={2} />}>
          <Library />
        </Suspense>
      ) : (
        <SetupNotice />
      )}
    </>
  );
}
