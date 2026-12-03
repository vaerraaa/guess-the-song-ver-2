// Finding an official 30-second preview for a song in Apple's iTunes catalogue. Shared by the game
// server's matching worker and by the browser helper on a playlist's page, so both search the same
// way. Uses only the keyless, official iTunes Search and Lookup APIs, which allow any website to
// call them. Nothing is downloaded or stored.

import { MATCH_ACCEPT, type MatchSubject, matchVerdict, scoreCandidate } from './importing.ts';
import { basicNormalize, coreTitle, primaryArtist, similarity } from './normalize.ts';

const SEARCH_URL = 'https://itunes.apple.com/search';
const LOOKUP_URL = 'https://itunes.apple.com/lookup';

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
  /** The main artist's iTunes id, when the result had one (used to look up their catalogue). */
  artistId?: string;
}

/** The iTunes API answered "slow down" (it allows roughly 20 calls a minute per address). */
export class RateLimitedError extends Error {}

interface ItunesItem {
  wrapperType?: string;
  kind?: string;
  trackId?: number;
  trackName?: string;
  artistId?: number;
  artistName?: string;
  collectionName?: string;
  trackTimeMillis?: number;
  previewUrl?: string;
  artworkUrl100?: string;
  releaseDate?: string;
  primaryGenreName?: string;
}

async function getItunes(url: string, what: string, fetchImpl: typeof fetch): Promise<ItunesItem[]> {
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(10_000), headers: { accept: 'application/json' } });
  if (res.status === 403 || res.status === 429 || res.status === 503) throw new RateLimitedError(`iTunes ${what} answered ${res.status}`);
  if (!res.ok) throw new Error(`iTunes ${what} answered ${res.status}`);
  return ((await res.json()) as { results?: ItunesItem[] }).results ?? [];
}

/** The songs among iTunes results, as match candidates. Only songs with a preview are kept. */
function toCandidates(items: ItunesItem[], storefront: string): ItunesCandidate[] {
  const out: ItunesCandidate[] = [];
  for (const r of items) {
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
      ...(r.artistId ? { artistId: String(r.artistId) } : {}),
    });
  }
  return out;
}

const store = (storefront: string) => encodeURIComponent(storefront.toLowerCase());

/** Songs in one iTunes storefront that match a search. Only results with a preview come back. */
export async function searchItunes(term: string, storefront: string, fetchImpl: typeof fetch = fetch): Promise<ItunesCandidate[]> {
  const url = `${SEARCH_URL}?term=${encodeURIComponent(term.slice(0, 200))}&media=music&entity=song&limit=15&country=${store(storefront)}`;
  return toCandidates(await getItunes(url, 'search', fetchImpl), storefront);
}

// Apple's song search leaves out explicit recordings: a song with no clean edit never comes back,
// only its covers and karaoke versions. An artist's own song list (the Lookup API) still has
// them, so matching falls back to that when search finds nothing certain.

/** Artists in one storefront whose name matches a search, best first. */
export async function searchItunesArtists(
  name: string,
  storefront: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ id: string; name: string }[]> {
  const url = `${SEARCH_URL}?term=${encodeURIComponent(name.slice(0, 100))}&media=music&entity=musicArtist&limit=5&country=${store(storefront)}`;
  return (await getItunes(url, 'artist search', fetchImpl)).flatMap((r) =>
    r.artistId && r.artistName ? [{ id: String(r.artistId), name: r.artistName }] : [],
  );
}

/** Up to 200 of an artist's songs in one storefront, explicit ones included. */
export async function lookupArtistSongs(artistId: string, storefront: string, fetchImpl: typeof fetch = fetch): Promise<ItunesCandidate[]> {
  if (!/^\d{1,20}$/.test(artistId)) return [];
  const url = `${LOOKUP_URL}?id=${artistId}&entity=song&limit=200&country=${store(storefront)}`;
  return toCandidates(await getItunes(url, 'artist lookup', fetchImpl), storefront);
}

/** Apple tracks by id in one storefront, in one call (up to 200 ids). Unknown ids are left out. */
export async function lookupItunesTracks(
  trackIds: readonly string[],
  storefront: string,
  fetchImpl: typeof fetch = fetch,
): Promise<Map<string, ItunesCandidate>> {
  const ids = [...new Set(trackIds.filter((id) => /^\d{1,20}$/.test(id)))].slice(0, 200);
  if (!ids.length) return new Map();
  const url = `${LOOKUP_URL}?id=${ids.join(',')}&entity=song&country=${store(storefront)}`;
  return new Map(toCandidates(await getItunes(url, 'lookup', fetchImpl), storefront).map((c) => [c.trackId, c]));
}

// ── Choosing the best result ──────────────────────────────────────────────────────────────────

export interface SongToMatch extends MatchSubject {
  swappable: boolean;
}

export interface MatchOutcome {
  verdict: 'accepted' | 'review' | 'none';
  score: number;
  candidate: ItunesCandidate | null;
  /** True when "Artist - Title" read the other way round matched better. */
  swapped: boolean;
}

export type SearchFn = (term: string, storefront: string) => Promise<ItunesCandidate[]>;

/** The search words: the title without tags plus the main artist. */
export function searchTerm(title: string, artist: string): string {
  return `${coreTitle(title)} ${primaryArtist(artist)}`.trim();
}

/**
 * An artist's own song list in one storefront. `seen` are the search results so far: one of
 * them may already name the artist's id, which saves looking the artist up.
 */
export type CatalogueFn = (artist: string, storefront: string, seen: readonly ItunesCandidate[]) => Promise<ItunesCandidate[]>;

/**
 * Search each storefront until a result is good enough to accept, and return the best result.
 * One search covers both readings of a swappable "A - B", because it uses the same words.
 * If nothing is certain, go through the artist's own catalogue (see CatalogueFn): Apple's search
 * leaves out explicit recordings, so for many rap songs only covers and karaoke come back.
 */
export async function findBestMatch(
  song: SongToMatch,
  storefronts: readonly string[],
  search: SearchFn,
  rejected: ReadonlySet<string> = new Set(),
  catalogue?: CatalogueFn,
): Promise<MatchOutcome> {
  const readings: { subject: MatchSubject; swapped: boolean }[] = [{ subject: song, swapped: false }];
  if (song.swappable) readings.push({ subject: { title: song.artist, artist: song.title, durationMs: song.durationMs }, swapped: true });

  let best: MatchOutcome = { verdict: 'none', score: 0, candidate: null, swapped: false };
  const consider = (results: readonly ItunesCandidate[]) => {
    for (const candidate of results) {
      if (rejected.has(candidate.trackId)) continue;
      for (const { subject, swapped } of readings) {
        const score = scoreCandidate(subject, candidate);
        if (score > best.score) best = { verdict: matchVerdict(score), score, candidate, swapped };
      }
    }
  };

  const seen: ItunesCandidate[] = [];
  for (const storefront of storefronts) {
    const results = await search(searchTerm(song.title, song.artist), storefront);
    seen.push(...results);
    consider(results);
    if (best.score >= MATCH_ACCEPT) return best;
  }
  if (!catalogue) return best;
  const artists = [...new Set(readings.map((r) => r.subject.artist))];
  for (const storefront of storefronts) {
    for (const artist of artists) {
      consider(await catalogue(artist, storefront, seen));
      if (best.score >= MATCH_ACCEPT) return best;
    }
  }
  return best;
}

/**
 * Names to look an artist up by, best first: the lead credit as written ("Tyler, The Creator"),
 * then the part before its first comma ("Lil Nas X" from "Lil Nas X, Billy Ray Cyrus").
 */
export function artistNames(artist: string): string[] {
  const lead = artist.split(/\s*(?:;|\/|&|\+|\bfeat\.?|\bft\.?|\bfeaturing\b|\bwith\b|\bvs\.?)\s*/i)[0] ?? '';
  return [...new Set([basicNormalize(lead), basicNormalize(lead.split(',')[0] ?? '')].filter((n) => n.length >= 2))];
}

/** How long an artist's looked-up song list is reused, and how many are kept. */
const CATALOGUE_TTL_MS = 6 * 60 * 60_000;
const CATALOGUE_CACHE = 500;

/**
 * A CatalogueFn over the iTunes API calls given. Each artist is looked up once per storefront and
 * reused (a playlist often has many songs by one artist); an artist Apple doesn't have gives [].
 */
export function createCatalogue(
  searchArtists: (name: string, storefront: string) => Promise<{ id: string; name: string }[]>,
  lookupSongs: (artistId: string, storefront: string) => Promise<ItunesCandidate[]>,
  now: () => number = Date.now,
): CatalogueFn {
  const cache = new Map<string, { at: number; songs: ItunesCandidate[] }>();
  return async (artist, storefront, seen) => {
    const names = artistNames(artist);
    if (!names.length) return [];
    const key = `${storefront.toUpperCase()}:${names[0]}`;
    const hit = cache.get(key);
    if (hit && now() - hit.at < CATALOGUE_TTL_MS) return hit.songs;

    const isArtist = (name: string) => {
      const n = basicNormalize(name);
      return names.includes(n) || similarity(n, names[0]!) >= 0.9;
    };
    let id = seen.find((c) => c.artistId && c.storefront === storefront.toUpperCase() && isArtist(c.artist))?.artistId;
    for (const name of names) {
      if (id) break;
      id = (await searchArtists(name, storefront)).find((a) => isArtist(a.name))?.id;
    }
    const songs = id ? await lookupSongs(id, storefront) : [];

    cache.delete(key);
    cache.set(key, { at: now(), songs });
    if (cache.size > CATALOGUE_CACHE) cache.delete(cache.keys().next().value!);
    return songs;
  };
}

/** Waits so calls stay under `perMinute`. */
export class RateLimiter {
  private next = 0;
  private pausedUntil = 0;
  private readonly gapMs: number;
  private readonly now: () => number;
  constructor(perMinute: number, now: () => number = Date.now) {
    this.gapMs = 60_000 / perMinute;
    this.now = now;
  }
  async take(): Promise<void> {
    const t = this.now();
    const at = Math.max(t, this.next);
    this.next = at + this.gapMs;
    if (at > t) await new Promise((r) => setTimeout(r, at - t));
  }
  /** Stop for a while after the provider said "too many requests". */
  pause(ms: number) {
    this.pausedUntil = Math.max(this.pausedUntil, this.now() + ms);
    this.next = Math.max(this.next, this.pausedUntil);
  }
  /** How much longer a pause asked for by the provider lasts (0 when there is none). */
  get pausedForMs(): number {
    return Math.max(0, this.pausedUntil - this.now());
  }
}

// ── Browser helpers ───────────────────────────────────────────────────────────────────────────
// The owner's browser, while their playlist's page is open, searches Apple too: it has its own
// address and so its own allowance, which roughly doubles the speed. It borrows a few songs at a
// time (a lease), and sends back only which Apple track it found. The game server never trusts
// that: it fetches the track from Apple itself and scores it against its own song record, because
// an accepted match is shared by every player.

/** Songs a browser borrows at a time. */
export const HELPER_BATCH = 5;
/** How long a borrowed song stays reserved for that browser before the server may take it back. */
export const HELPER_LEASE_SECONDS = 120;
/** Apple calls a browser makes per minute: just under Apple's ~20, since it's a guest there. */
export const HELPER_CALLS_PER_MINUTE = 18;
/** How long a browser waits after Apple says "slow down" (or the request fails outright). */
export const HELPER_PAUSE_MS = 60_000;
/** Results accepted in one submission. */
export const HELPER_MAX_RESULTS = 10;

/** A song lent to a browser. `rejected` are Apple tracks the owner ruled out for it. */
export interface HelperSong {
  trackId: string;
  title: string;
  artist: string;
  durationMs: number | null;
  rejected: string[];
}

export interface HelperClaim {
  storefronts: string[];
  songs: HelperSong[];
}

/** What a browser reports for one borrowed song: the Apple track it found, if any. */
export interface HelperResult {
  trackId: string;
  appleId?: string;
  storefront?: string;
  /** The browser's own score. Informational only: the server scores again. */
  score?: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Read a browser's submission. Anything malformed is dropped; null if it isn't a list at all. */
export function parseHelperResults(input: unknown): HelperResult[] | null {
  const list = (input && typeof input === 'object' ? (input as { results?: unknown }).results : null) as unknown;
  if (!Array.isArray(list)) return null;
  const out: HelperResult[] = [];
  const seen = new Set<string>();
  for (const item of list.slice(0, HELPER_MAX_RESULTS)) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (typeof r.trackId !== 'string' || !UUID.test(r.trackId) || seen.has(r.trackId)) continue;
    seen.add(r.trackId);
    const result: HelperResult = { trackId: r.trackId.toLowerCase() };
    if (typeof r.appleId === 'string' && /^\d{1,20}$/.test(r.appleId) && typeof r.storefront === 'string' && /^[A-Z]{2}$/.test(r.storefront)) {
      result.appleId = r.appleId;
      result.storefront = r.storefront;
    }
    if (typeof r.score === 'number' && Number.isFinite(r.score)) result.score = Math.min(1, Math.max(0, r.score));
    out.push(result);
  }
  return out;
}

/**
 * The server's own verdict on a browser's find: `found` is the track as Apple returned it to the
 * server (undefined when Apple doesn't know the id), scored against the song as we store it.
 */
export function judgeHelperFind(
  song: MatchSubject,
  found: ItunesCandidate | undefined,
  rejected: ReadonlySet<string>,
): { verdict: MatchOutcome['verdict']; score: number } {
  if (!found || rejected.has(found.trackId)) return { verdict: 'none', score: 0 };
  const score = scoreCandidate(song, found);
  return { verdict: matchVerdict(score), score };
}
