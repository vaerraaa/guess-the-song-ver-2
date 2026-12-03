'use client';
// Live progress while the matching worker finds previews for a playlist's songs. Track rows
// change in the database; Supabase Realtime tells us, and the page re-renders from the server.

import { LoaderCircle, PauseCircle, Play } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import type { MatchState } from '@/lib/playlists';
import { createClient } from '@/lib/supabase/client';
import { useMatchHelper } from './useMatchHelper';

/** Songs matched per minute: Apple allows about 20 searches a minute, and a few songs need two. */
const SONGS_PER_MINUTE = 17;
/** What the owner's browser adds while it helps (it keeps to 18 calls a minute). */
const HELPER_SONGS_PER_MINUTE = 15;

export function MatchProgress({
  playlistId,
  total,
  pending,
  playable,
  minimum,
  state,
}: {
  playlistId: string;
  total: number;
  pending: number;
  playable: number;
  /** Playable songs a game needs with the default settings. */
  minimum: number;
  state: MatchState;
}) {
  const router = useRouter();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // While this page is open, this browser searches Apple too (see useMatchHelper).
  const helping = useMatchHelper(playlistId, pending > 0);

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
    // A slow fallback in case a realtime message is missed. It also re-checks whether matching
    // has paused, and notices when it starts again.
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
  const serverPaused = state.phase === 'offline' || state.phase === 'off';
  const paused = serverPaused && !helping;
  const perMinute = (serverPaused ? 0 : SONGS_PER_MINUTE) + (helping ? HELPER_SONGS_PER_MINUTE : 0);
  const minutes = Math.max(1, Math.ceil(pending / Math.max(1, perMinute)));
  const Icon = paused ? PauseCircle : LoaderCircle;

  return (
    <div
      role="status"
      className={`max-w-2xl space-y-3 rounded-2xl px-4 py-3.5 text-sm ring-1 ${paused ? 'bg-coral/10 ring-coral/30' : 'bg-violet/10 ring-violet/25'}`}
    >
      <p className={`flex items-center gap-2 font-semibold ${paused ? 'text-coral' : 'text-violet-soft'}`}>
        <Icon aria-hidden className={`size-4 ${paused ? '' : 'animate-spin'}`} />
        {paused ? 'Matching has paused' : 'Finding previews'}: {done} of {total} checked
      </p>
      <progress className="match-progress" max={total} value={done} aria-label="Songs checked" />
      <p className="text-haze">
        <Explanation state={state} minutes={minutes} />
      </p>
      {helping ? <p className="text-haze">Your browser is helping match songs while this page is open.</p> : null}
      {playable >= minimum ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-3">
          <p className="text-haze">
            <strong className="text-paper">{playable}</strong> songs are ready, enough to play now. Songs that finish later join your next game.
          </p>
          <Link href={`/play?playlist=${playlistId}`} className="btn btn-secondary btn-sm">
            <Play aria-hidden className="size-3.5 fill-current" />
            Host now
          </Link>
        </div>
      ) : null}
    </div>
  );
}

function Explanation({ state, minutes }: { state: MatchState; minutes: number }) {
  switch (state.phase) {
    case 'offline':
      return state.local ? (
        <>
          The game server finds the previews, and it isn’t running. Start it with <code className="text-paper">npm run dev</code>, which runs it
          together with the website. Matching picks up where it stopped.
        </>
      ) : (
        <>
          The game server finds the previews, and it isn’t answering. On free hosting it can take a minute to wake up. Matching picks up where it
          stopped.
        </>
      );
    case 'off':
      return (
        <>
          The game server is running with matching turned off (<code className="text-paper">MATCHING=off</code>). Restart it without that setting to
          finish these songs.
        </>
      );
    case 'slow':
      return <>Taking longer than usual. Apple sometimes asks for a pause of a minute or so; matching carries on by itself.</>;
    default:
      return (
        <>
          About {minutes} {minutes === 1 ? 'minute' : 'minutes'} to go. Each song is looked up in Apple’s catalogue of official 30-second previews.
          You can leave this page; it carries on.
        </>
      );
  }
}
