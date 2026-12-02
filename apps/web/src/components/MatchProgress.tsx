'use client';
// Live progress while the matching worker finds previews for a playlist's songs. Track rows
// change in the database; Supabase Realtime tells us, and the page re-renders from the server.

import { LoaderCircle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';

export function MatchProgress({
  playlistId,
  total,
  pending,
  queuedSince,
}: {
  playlistId: string;
  total: number;
  pending: number;
  /** When the job was queued, if no worker has picked it up yet. */
  queuedSince: string | null;
}) {
  const router = useRouter();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Only mention a sleeping matching service after a real wait, not in the first moments.
  const [stalledSince, setStalledSince] = useState<string | null>(null);
  const stalled = queuedSince !== null && stalledSince === queuedSince;
  useEffect(() => {
    if (!queuedSince) return;
    const wait = Math.max(0, Date.parse(queuedSince) + 20_000 - Date.now());
    const t = setTimeout(() => setStalledSince(queuedSince), wait);
    return () => clearTimeout(t);
  }, [queuedSince]);

  useEffect(() => {
    if (!pending) return;
    // Many rows change in a burst; refresh at most about once a second.
    const refresh = () => {
      if (timer.current) return;
      timer.current = setTimeout(() => {
        timer.current = null;
        router.refresh();
      }, 1_000);
    };
    const supabase = createClient();
    const channel = supabase
      .channel(`playlist:${playlistId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'playlist_tracks', filter: `playlist_id=eq.${playlistId}` }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'background_jobs', filter: `playlist_id=eq.${playlistId}` }, refresh)
      // Once listening, catch up on anything that changed before the subscription started.
      .subscribe((status: string) => {
        if (status === 'SUBSCRIBED') refresh();
      });
    // A slow fallback in case a realtime message is missed.
    const poll = setInterval(refresh, 10_000);
    return () => {
      clearInterval(poll);
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      void supabase.removeChannel(channel);
    };
  }, [playlistId, pending, router]);

  if (!pending) return null;
  const done = total - pending;
  const minutes = Math.max(1, Math.round((pending * 4) / 60));
  return (
    <div role="status" className="max-w-2xl space-y-3 rounded-2xl bg-violet/10 px-4 py-3.5 text-sm ring-1 ring-violet/25">
      <p className="flex items-center gap-2 font-semibold text-violet-soft">
        <LoaderCircle aria-hidden className="size-4 animate-spin" />
        Finding previews: {done} of {total} checked
      </p>
      <progress className="match-progress" max={total} value={done} aria-label="Songs checked" />
      <p className="text-haze">
        {stalled
          ? 'Waiting for the matching service to start. On the free plan it can take a minute to wake up.'
          : `About ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} to go. Each song is looked up in Apple’s catalogue of official 30-second previews. You can leave this page; it carries on.`}
      </p>
    </div>
  );
}
