import { ListPlus } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { PageHeader, PageSkeleton } from '@/components/PageHeader';
import { PlaylistCard } from '@/components/PlaylistCard';
import { SetupNotice } from '@/components/SetupNotice';
import { requireMember } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/env';
import { listMyPlaylists, listThemePlaylists } from '@/lib/playlists';

export const metadata: Metadata = { title: 'Playlists' };

async function Library() {
  const user = await requireMember('/playlists');
  const [mine, themes] = await Promise.all([listMyPlaylists(user), listThemePlaylists()]);
  return (
    <div className="space-y-12">
      <section className="space-y-4" aria-labelledby="mine">
        <h2 id="mine" className="text-2xl font-bold">
          Yours <span className="text-base font-semibold text-dim">{mine.length}</span>
        </h2>
        {mine.length ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {mine.map((p) => (
              <PlaylistCard key={p.id} playlist={p} />
            ))}
          </div>
        ) : (
          <div className="panel border-dashed p-6 text-haze">
            Nothing here yet. Create a playlist and add songs by title and artist. Importing from YouTube, Deezer and CSV files is on the way.
          </div>
        )}
      </section>

      <section id="themes" className="scroll-mt-24 space-y-4" aria-labelledby="themes-title">
        <div className="space-y-1">
          <h2 id="themes-title" className="text-2xl font-bold">
            Theme playlists
          </h2>
          <p className="text-haze">Built in and ready to play. Every song is already matched to a preview.</p>
        </div>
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
        title="Playlists"
        description="Songs to play with. Green means ready to play."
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
