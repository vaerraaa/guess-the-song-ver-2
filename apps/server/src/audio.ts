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
