'use client';
// The owner's browser helps match their playlist while its page is open. Apple's catalogue
// search allows each address about 20 calls a minute, and this browser has its own address, so
// helping roughly doubles the speed. It borrows a few songs at a time from the game server,
// searches exactly as the server's matcher does (packages/core findBestMatch), and reports only
// which Apple track it found. The server checks every find with Apple itself before saving it.
//
// It runs only in a visible tab, in one tab at a time, and stops when the page closes or nothing
// is left to borrow. Everything happens in the background, between the browser's other work.

import {
  type HelperClaim,
  type HelperResult,
  HELPER_CALLS_PER_MINUTE,
  HELPER_LEASE_SECONDS,
  HELPER_PAUSE_MS,
  RateLimitedError,
  RateLimiter,
  createCatalogue,
  findBestMatch,
  lookupArtistSongs,
  searchItunes,
  searchItunesArtists,
} from '@gts/core';
import { useEffect, useState } from 'react';
import { GAME_SERVER_URL } from '@/lib/env';
import { createClient } from '@/lib/supabase/client';

const HELPER_URL = GAME_SERVER_URL.replace(/^ws/, 'http');
/** When there's nothing to borrow (or the server can't be reached), look again after this long. */
const IDLE_MS = 60_000;
const LOCK = 'gts-match-helper';

// Shared by every mount in this tab, so the allowance and the artist cache outlive page changes.
const limiter = new RateLimiter(HELPER_CALLS_PER_MINUTE);
let stopSignal: AbortSignal | null = null;

class Stopped extends Error {}

/** One Apple call, under this browser's own limit. */
async function apple<T>(call: () => Promise<T>): Promise<T> {
  const signal = stopSignal;
  await Promise.race([limiter.take(), signal ? untilAborted(signal) : new Promise(() => {})]);
  if (signal?.aborted) throw new Stopped();
  try {
    return await call();
  } catch (error) {
    // 403/429/503, or a failed request: Apple's "slow down" often arrives without CORS headers,
    // so the browser only sees a network error. Anything else is odd too. Either way, wait a minute.
    if (!signal?.aborted) limiter.pause(error instanceof RateLimitedError || error instanceof TypeError ? HELPER_PAUSE_MS : HELPER_PAUSE_MS / 2);
    throw error;
  }
}

const search = (term: string, storefront: string) => apple(() => searchItunes(term, storefront));
const catalogue = createCatalogue(
  (name, storefront) => apple(() => searchItunesArtists(name, storefront)),
  (artistId, storefront) => apple(() => lookupArtistSongs(artistId, storefront)),
);

/** Whether this browser is helping right now. `active`: the playlist still has songs waiting. */
export function useMatchHelper(playlistId: string, active: boolean): boolean {
  const [helping, setHelping] = useState(false);

  useEffect(() => {
    if (!active || typeof navigator === 'undefined' || !navigator.locks) return;
    const controller = new AbortController();
    const { signal } = controller;
    const supabase = createClient();

    async function post<T>(path: string, body: unknown): Promise<{ status: number; data: T | null; retryAfter: number }> {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) return { status: 401, data: null, retryAfter: 0 };
      try {
        const res = await fetch(`${HELPER_URL}${path}`, {
          method: 'POST',
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
          body: JSON.stringify(body),
          signal,
          cache: 'no-store',
        });
        const json = res.ok ? ((await res.json()) as T) : null;
        return { status: res.status, data: json, retryAfter: Number(res.headers.get('retry-after')) || 0 };
      } catch {
        return { status: 0, data: null, retryAfter: 0 };
      }
    }

    async function work() {
      while (!signal.aborted) {
        if (document.visibilityState !== 'visible') {
          setHelping(false);
          await untilVisible(signal);
          continue;
        }
        if (limiter.pausedForMs) {
          // Apple asked for a pause: don't hold on to songs the server could be matching meanwhile.
          setHelping(false);
          await sleep(limiter.pausedForMs, signal);
          continue;
        }
        const claim = await post<HelperClaim>('/helper/claim', { playlistId });
        if (signal.aborted) return;
        if (claim.status === 401 || claim.status === 403) return setHelping(false); // not signed in, or not this site
        if (!claim.data?.songs.length) {
          // Nothing to borrow right now (or the server is asleep): look again in a while.
          setHelping(false);
          await sleep(claim.status === 429 ? claim.retryAfter * 1000 : IDLE_MS, signal);
          continue;
        }
        setHelping(true);
        // Report before the lease runs out; anything unfinished by then goes back to the server.
        const deadline = Date.now() + (HELPER_LEASE_SECONDS - 20) * 1000;
        const results: HelperResult[] = [];
        for (const song of claim.data.songs) {
          if (signal.aborted || document.visibilityState !== 'visible' || Date.now() > deadline) break;
          try {
            const outcome = await findBestMatch({ ...song, swappable: false }, claim.data.storefronts, search, new Set(song.rejected), catalogue);
            const found = outcome.verdict === 'none' ? null : outcome.candidate;
            results.push(
              found
                ? { trackId: song.trackId, appleId: found.trackId, storefront: found.storefront, score: outcome.score }
                : { trackId: song.trackId },
            );
          } catch {
            // Stopped, or Apple asked for a pause. Songs not reported go back to the server when
            // their lease runs out.
            break;
          }
        }
        if (results.length) await post('/helper/submit', { results });
      }
    }

    void navigator.locks
      .request(LOCK, { signal }, async () => {
        stopSignal = signal;
        try {
          await work();
        } finally {
          if (stopSignal === signal) stopSignal = null;
        }
      })
      .catch(() => undefined); // aborted while waiting for another tab's turn

    return () => {
      controller.abort();
      setHelping(false);
    };
  }, [playlistId, active]);

  return helping;
}

function untilAborted(signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) resolve();
    else signal.addEventListener('abort', () => resolve(), { once: true });
  });
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

function untilVisible(signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const check = () => {
      if (document.visibilityState === 'visible' || signal.aborted) {
        document.removeEventListener('visibilitychange', check);
        resolve();
      }
    };
    document.addEventListener('visibilitychange', check);
    signal.addEventListener('abort', check, { once: true });
  });
}
