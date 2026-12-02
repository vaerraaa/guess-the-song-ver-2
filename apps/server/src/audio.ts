// Fresh preview links from the official, keyless iTunes Lookup API (up to 200 ids per call).
// Nothing is downloaded or stored: browsers stream the 30-second preview straight from Apple.

import type { PoolSong, ResolvedAudio } from './types.ts';

const LOOKUP_URL = 'https://itunes.apple.com/lookup';
const BATCH = 200;

interface ItunesResult {
  trackId?: number;
  previewUrl?: string;
  artworkUrl100?: string;
}

export async function resolveItunesPreviews(songs: PoolSong[], fetchImpl: typeof fetch = fetch): Promise<Map<string, ResolvedAudio>> {
  const out = new Map<string, ResolvedAudio>();
  // Group by storefront: a track id only resolves in a store that sells it.
  const groups = new Map<string, PoolSong[]>();
  for (const song of songs) {
    if (song.audio?.provider !== 'itunes') continue;
    const store = (song.audio.storefront ?? 'US').toLowerCase();
    groups.set(store, [...(groups.get(store) ?? []), song]);
  }

  for (const [store, group] of groups) {
    for (let i = 0; i < group.length; i += BATCH) {
      const batch = group.slice(i, i + BATCH);
      const ids = batch.map((s) => s.audio!.trackId).filter((id) => /^\d{1,20}$/.test(id));
      if (!ids.length) continue;
      const url = `${LOOKUP_URL}?id=${ids.join(',')}&country=${encodeURIComponent(store)}&entity=song`;
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(8_000), headers: { accept: 'application/json' } });
      if (!res.ok) throw new Error(`iTunes lookup answered ${res.status}`);
      const body = (await res.json()) as { results?: ItunesResult[] };
      const byId = new Map<string, ItunesResult>();
      for (const r of body.results ?? []) if (r.trackId) byId.set(String(r.trackId), r);
      for (const song of batch) {
        const hit = byId.get(song.audio!.trackId);
        if (hit?.previewUrl?.startsWith('https://')) {
          out.set(song.id, {
            url: hit.previewUrl,
            artworkUrl: hit.artworkUrl100?.startsWith('https://') ? hit.artworkUrl100.replace('100x100bb', '400x400bb') : null,
          });
        }
      }
    }
  }
  return out;
}

// ── Search, for matching imported songs ─────────────────────────────────────────────────────────

const SEARCH_URL = 'https://itunes.apple.com/search';

export interface ItunesCandidate {
  trackId: string;
  title: string;
  artist: string;
  album: string | null;
  durationMs: number | null;
  previewUrl: string;
  artworkUrl: string | null;
  releaseYear: number | null;
  genre: string | null;
  storefront: string;
}

/** The iTunes API answered "slow down" (it allows roughly 20 calls a minute). */
export class RateLimitedError extends Error {}

/** Songs in one iTunes storefront that match a search. Only results with a preview come back. */
export async function searchItunes(term: string, storefront: string, fetchImpl: typeof fetch = fetch): Promise<ItunesCandidate[]> {
  const url = `${SEARCH_URL}?term=${encodeURIComponent(term.slice(0, 200))}&media=music&entity=song&limit=15&country=${encodeURIComponent(storefront.toLowerCase())}`;
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(10_000), headers: { accept: 'application/json' } });
  if (res.status === 403 || res.status === 429 || res.status === 503) throw new RateLimitedError(`iTunes search answered ${res.status}`);
  if (!res.ok) throw new Error(`iTunes search answered ${res.status}`);
  const body = (await res.json()) as {
    results?: {
      kind?: string;
      trackId?: number;
      trackName?: string;
      artistName?: string;
      collectionName?: string;
      trackTimeMillis?: number;
      previewUrl?: string;
      artworkUrl100?: string;
      releaseDate?: string;
      primaryGenreName?: string;
    }[];
  };
  const out: ItunesCandidate[] = [];
  for (const r of body.results ?? []) {
    if (r.kind !== 'song' || !r.trackId || !r.trackName || !r.artistName || !r.previewUrl?.startsWith('https://')) continue;
    const year = r.releaseDate ? Number(r.releaseDate.slice(0, 4)) : NaN;
    out.push({
      trackId: String(r.trackId),
      title: r.trackName,
      artist: r.artistName,
      album: r.collectionName ?? null,
      durationMs: r.trackTimeMillis && r.trackTimeMillis > 0 ? r.trackTimeMillis : null,
      previewUrl: r.previewUrl,
      artworkUrl: r.artworkUrl100?.startsWith('https://') ? r.artworkUrl100.replace('100x100bb', '400x400bb') : null,
      releaseYear: year >= 1900 && year <= 2100 ? year : null,
      genre: r.primaryGenreName?.slice(0, 60) ?? null,
      storefront: storefront.toUpperCase(),
    });
  }
  return out;
}
