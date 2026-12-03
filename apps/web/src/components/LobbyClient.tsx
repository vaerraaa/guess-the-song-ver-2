'use client';
import { Check, Copy, Share2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { SITE_URL } from '@/lib/env';
import { createClient } from '@/lib/supabase/client';

/**
 * Keeps the lobby current: refreshes the server-rendered page whenever this room or its
 * players change (Supabase Realtime, filtered by row-level security), with a slow poll as backup.
 */
export function LobbyLive({ roomId }: { roomId: string }) {
  const router = useRouter();
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const refresh = () => {
      if (pending.current) return;
      pending.current = setTimeout(() => {
        pending.current = null;
        router.refresh();
      }, 150);
    };
    const supabase = createClient();
    const channel = supabase
      .channel(`room:${roomId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'game_players', filter: `room_id=eq.${roomId}` }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'game_rooms', filter: `id=eq.${roomId}` }, refresh)
      .subscribe();
    const poll = setInterval(refresh, 15_000);
    const onVisible = () => document.visibilityState === 'visible' && refresh();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(poll);
      document.removeEventListener('visibilitychange', onVisible);
      if (pending.current) clearTimeout(pending.current);
      supabase.removeChannel(channel);
    };
  }, [roomId, router]);
  return null;
}

const subscribeNoop = () => () => {};

/** Invite link with copy (and the native share sheet on phones). */
export function InviteLink({ code }: { code: string }) {
  // The server renders the configured site URL; the browser swaps in the address actually in use.
  const origin = useSyncExternalStore(subscribeNoop, () => window.location.origin, () => SITE_URL);
  const link = `${origin}/join/${code}`;
  const [copied, setCopied] = useState(false);
  const canShare = useSyncExternalStore(subscribeNoop, () => typeof navigator.share === 'function', () => false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="space-y-2">
      <label htmlFor="invite" className="field-label block">
        Invite link
      </label>
      <div className="flex gap-2">
        <input id="invite" readOnly value={link} className="input min-w-0 flex-1 text-sm text-muted" onFocus={(e) => e.currentTarget.select()} />
        <button type="button" onClick={copy} className={`btn shrink-0 ${copied ? 'btn-secondary text-lime' : 'btn-primary'}`} aria-live="polite">
          {copied ? <Check aria-hidden className="pop-in size-4" /> : <Copy aria-hidden className="size-4" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
        {canShare ? (
          <button
            type="button"
            className="btn btn-secondary btn-icon w-11 shrink-0"
            aria-label="Share invite"
            onClick={() => navigator.share({ title: 'Join my Guess the Song game', text: `Room code ${code}`, url: link }).catch(() => {})}
          >
            <Share2 aria-hidden className="size-4" />
          </button>
        ) : null}
      </div>
    </div>
  );
}
