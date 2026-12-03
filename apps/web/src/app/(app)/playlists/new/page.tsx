import { FileUp, Link2, ListMusic, Music2 } from 'lucide-react';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ImportPanel } from '@/components/ImportPanel';
import { PageHeader } from '@/components/PageHeader';
import { NewPlaylistForm } from '@/components/PlaylistForms';
import { LoadingBars } from '@/components/ui/Equalizer';
import { requireUser } from '@/lib/auth';

export const metadata: Metadata = { title: 'New playlist' };

const WAYS = [
  { icon: Link2, title: 'Link', body: 'YouTube, YouTube Music and Deezer playlists, or Deezer and Apple Music albums.' },
  { icon: FileUp, title: 'File', body: 'Spotify’s own export, a CSV from an export tool, or an Apple Music playlist export.' },
  { icon: ListMusic, title: 'List', body: 'Paste songs as “Title - Artist”, one per line.' },
  { icon: Music2, title: 'Empty', body: 'Start with a name and add songs one by one.' },
];

async function Gate() {
  await requireUser('/playlists/new');
  return <ImportPanel playlistId={null} tabs={['link', 'file', 'list', 'empty']} extra={<NewPlaylistForm />} />;
}

export default function NewPlaylistPage() {
  return (
    <>
      <PageHeader
        eyebrow="Library"
        title="New playlist"
        description="Bring one from YouTube Music, Deezer, Apple Music or Spotify, paste a list of songs, or start empty and add them one by one."
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_18rem] lg:items-start">
        <div className="card p-5 sm:p-7">
          <Suspense fallback={<LoadingBars />}>
            <Gate />
          </Suspense>
        </div>
        <aside aria-label="Ways to add songs" className="space-y-4 lg:pt-2">
          <p className="eyebrow">Four ways in</p>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
            {WAYS.map(({ icon: Icon, title, body }) => (
              <li key={title} className="flex items-start gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface text-lime">
                  <Icon aria-hidden className="size-4" />
                </span>
                <span className="text-sm">
                  <span className="block font-display font-bold">{title}</span>
                  <span className="text-muted">{body}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted">
            Every song is matched to an official 30-second preview in the background. You can play as soon as a few are ready.
          </p>
        </aside>
      </div>
    </>
  );
}
