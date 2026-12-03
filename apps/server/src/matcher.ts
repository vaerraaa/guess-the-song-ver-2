// Background matching: finds an official 30-second preview for every imported song.
//
// Jobs live in background_jobs (one per playlist). The worker claims a job, matches that
// playlist's pending tracks a few at a time, and writes each result as it goes, so the playlist
// page fills in live. Per song: reuse a match another playlist already found, then reuse one
// from a song with the same ISRC, then search the iTunes catalogue (each configured storefront
// in turn), falling back to the artist's own song list, and score the results with plain string
// similarity (packages/core scoreCandidate).
// No audio is downloaded or stored.

import {
  MATCH_ACCEPT,
  type MatchSubject,
  basicNormalize,
  cleanText,
  coreTitle,
  matchVerdict,
  primaryArtist,
  scoreCandidate,
  similarity,
  songKey,
  TEXT_LIMITS,
} from '@gts/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { type ItunesCandidate, lookupArtistSongs, RateLimitedError, searchItunes, searchItunesArtists } from './audio.ts';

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
  storefronts: string[],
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

interface TrackRow {
  id: string;
  playlist_id: string;
  swappable: boolean;
  song: { id: string; title: string; artist: string; album: string | null; duration_ms: number | null; isrc: string | null; artwork_url: string | null; release_year: number | null; genre: string | null };
}

interface JobRow {
  id: string;
  playlist_id: string;
}

const LOCK_SECONDS = 120;
const BATCH = 5;

export interface MatcherOptions {
  storefronts: string[];
  /** iTunes search calls per minute (the API allows about 20). */
  searchesPerMinute?: number;
  pollMs?: number;
  log?: (message: string, error?: unknown) => void;
  search?: SearchFn;
  /** Artist catalogue lookups; by default the iTunes API, sharing the search rate limit. */
  catalogue?: CatalogueFn;
}

export class Matcher {
  private timer: ReturnType<typeof setInterval> | null = null;
  private busy = false;
  private again = false;
  private stopped = false;
  private lastSweep = 0;
  /** When the worker last started or finished a song (this machine's clock). */
  private lastProgress = 0;
  private readonly limiter: RateLimiter;
  private readonly search: SearchFn;
  private readonly catalogue: CatalogueFn;
  private readonly log: (message: string, error?: unknown) => void;
  private readonly db: SupabaseClient;
  private readonly options: MatcherOptions;
  matched = 0;

  constructor(db: SupabaseClient, options: MatcherOptions) {
    this.db = db;
    this.options = options;
    this.limiter = new RateLimiter(options.searchesPerMinute ?? 20);
    this.log = options.log ?? ((m, e) => console.error(`[matcher] ${m}`, e ?? ''));
    const search = options.search ?? ((term: string, storefront: string) => searchItunes(term, storefront));
    this.search = (term, storefront) => this.limited(() => search(term, storefront));
    this.catalogue =
      options.catalogue ??
      createCatalogue(
        (name, storefront) => this.limited(() => searchItunesArtists(name, storefront)),
        (artistId, storefront) => this.limited(() => lookupArtistSongs(artistId, storefront)),
      );
  }

  /** One iTunes call, kept under the rate limit, waiting and retrying when told to slow down. */
  private async limited<T>(call: () => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      await this.limiter.take();
      try {
        return await call();
      } catch (error) {
        if (!(error instanceof RateLimitedError) || attempt >= 3 || this.stopped) throw error;
        this.log('iTunes asked us to slow down; waiting a minute');
        this.limiter.pause(60_000);
      }
    }
  }

  start() {
    this.timer = setInterval(() => this.poke(), this.options.pollMs ?? 5_000);
    this.poke();
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
  }

  get running() {
    return this.busy;
  }

  /**
   * For /health: whether the worker is busy, how long since it last finished a song, and how
   * long Apple's "slow down" pause has left. Measured here, so other machines' clocks don't matter.
   */
  status() {
    return { busy: this.busy, quietMs: this.busy ? Date.now() - this.lastProgress : 0, pausedForMs: this.limiter.pausedForMs };
  }

  /** Look for work now (the web app calls this after an import). */
  poke() {
    if (this.stopped) return;
    if (this.busy) {
      this.again = true;
      return;
    }
    this.busy = true;
    this.lastProgress = Date.now();
    void this.work()
      .catch((error) => this.log('matching loop failed', error))
      .finally(() => {
        this.busy = false;
        if (this.again && !this.stopped) {
          this.again = false;
          this.poke();
        }
      });
  }

  private async work() {
    if (Date.now() - this.lastSweep > 60_000) {
      this.lastSweep = Date.now();
      const { error } = await this.db.rpc('enqueue_stale_matches');
      if (error) this.log('sweep failed', error.message);
    }
    for (;;) {
      if (this.stopped) return;
      const { data, error } = await this.db.rpc('claim_match_job', { p_lock_seconds: LOCK_SECONDS });
      if (error) throw new Error(`claim job: ${error.message}`);
      const job = (data as JobRow[] | null)?.[0];
      if (!job) return;
      await this.runJob(job);
    }
  }

  private async runJob(job: JobRow) {
    for (;;) {
      if (this.stopped) return;
      const { data, error } = await this.db
        .from('playlist_tracks')
        .select('id, playlist_id, swappable, song:songs(id, title, artist, album, duration_ms, isrc, artwork_url, release_year, genre)')
        .eq('playlist_id', job.playlist_id)
        .eq('status', 'pending')
        .order('position')
        .limit(BATCH);
      if (error) throw new Error(`load tracks: ${error.message}`);
      const tracks = (data ?? []) as unknown as TrackRow[];
      if (!tracks.length) {
        const { data: finished, error: finishError } = await this.db.rpc('finish_match_job', { p_job_id: job.id });
        if (finishError) throw new Error(`finish job: ${finishError.message}`);
        await this.updateCounts(job);
        if (finished) return;
        continue;
      }
      for (const track of tracks) {
        if (this.stopped) return;
        await this.db.from('playlist_tracks').update({ status: 'searching', status_reason: null }).eq('id', track.id).eq('status', 'pending');
        try {
          await this.matchTrack(track);
        } catch (error) {
          this.log(`track ${track.id} failed`, error);
          const reason = error instanceof RateLimitedError ? 'The preview service is busy. Try again in a few minutes.' : 'Something went wrong while matching. Try again.';
          await this.setTrack(track.id, 'failed', reason);
        }
        this.lastProgress = Date.now();
      }
      // Still alive: keep the lock, and show progress.
      await this.db
        .from('background_jobs')
        .update({ locked_until: new Date(Date.now() + LOCK_SECONDS * 1000).toISOString() })
        .eq('id', job.id);
      await this.updateCounts(job);
    }
  }

  private async updateCounts(job: JobRow) {
    const { data } = await this.db
      .from('playlist_summaries')
      .select('track_count, playable_count, pending_count, review_count, unavailable_count')
      .eq('id', job.playlist_id)
      .maybeSingle();
    if (!data) return;
    const d = data as { track_count: number; playable_count: number; pending_count: number; review_count: number; unavailable_count: number };
    await this.db
      .from('background_jobs')
      .update({ processed: d.track_count - d.pending_count, playable: d.playable_count, needs_review: d.review_count, unavailable: d.unavailable_count })
      .eq('id', job.id);
  }

  private async setTrack(id: string, status: string, reason: string | null) {
    await this.db.from('playlist_tracks').update({ status, status_reason: reason }).eq('id', id);
  }

  /** Every track of this song, in any playlist, becomes playable. */
  private async markSongPlayable(songId: string) {
    await this.db.from('playlist_tracks').update({ status: 'playable', status_reason: null }).eq('song_id', songId).neq('status', 'playable');
    this.matched++;
  }

  private async matchTrack(track: TrackRow) {
    const song = track.song;

    // 1. Already matched (by another playlist, or a moment ago).
    const { data: existing } = await this.db.from('audio_matches').select('id').eq('song_id', song.id).eq('status', 'accepted').maybeSingle();
    if (existing) return this.markSongPlayable(song.id);

    // 2. The same recording (ISRC) under another song record.
    if (song.isrc) {
      const { data: twins } = await this.db
        .from('songs')
        .select('id, audio_matches!inner(provider, provider_track_id, storefront, preview_url, score, matched_title, matched_artist)')
        .eq('isrc', song.isrc)
        .neq('id', song.id)
        .eq('audio_matches.status', 'accepted')
        .limit(1);
      const twin = (twins as { audio_matches: Record<string, unknown>[] }[] | null)?.[0]?.audio_matches[0];
      if (twin) {
        await this.db.from('audio_matches').upsert({ ...twin, song_id: song.id, status: 'accepted', reason: 'Same recording (ISRC) as a matched song.' }, { onConflict: 'song_id,provider,provider_track_id' });
        return this.markSongPlayable(song.id);
      }
    }

    // 3. Search the iTunes catalogue.
    const { data: rejectedRows } = await this.db.from('audio_matches').select('provider_track_id').eq('song_id', song.id).eq('status', 'rejected');
    const rejected = new Set(((rejectedRows ?? []) as { provider_track_id: string }[]).map((r) => r.provider_track_id));
    const outcome = await findBestMatch(
      { title: song.title, artist: song.artist, durationMs: song.duration_ms, isrc: song.isrc, swappable: track.swappable },
      this.options.storefronts,
      this.search,
      rejected,
      this.catalogue,
    );
    const found = outcome.candidate;
    if (!found || outcome.verdict === 'none') {
      return this.setTrack(track.id, 'unavailable', found ? `No close match. The nearest preview was “${clip(found.title)}” by ${clip(found.artist)}.` : 'No official preview found for this song.');
    }

    // "Artist - Title" was the other way round: point the track at the right song.
    const songId = outcome.swapped ? await this.repoint(track, song.artist, song.title) : song.id;
    if (!songId) return; // the playlist already had the right song; this duplicate was removed

    const accepted = outcome.verdict === 'accepted';
    const { error } = await this.db.from('audio_matches').upsert(
      {
        song_id: songId,
        provider: 'itunes',
        provider_track_id: found.trackId,
        storefront: found.storefront,
        preview_url: found.previewUrl,
        status: accepted ? 'accepted' : 'candidate',
        score: outcome.score,
        matched_title: clip(found.title, TEXT_LIMITS.title),
        matched_artist: clip(found.artist, TEXT_LIMITS.artist),
        reason: accepted ? null : 'Close but not certain.',
      },
      { onConflict: 'song_id,provider,provider_track_id' },
    );
    // 23505 on the one-accepted index: another worker matched this song first. That's fine.
    if (error && error.code !== '23505') throw new Error(`save match: ${error.message}`);

    if (accepted) {
      await this.fillSongDetails(songId, song, found);
      return this.markSongPlayable(songId);
    }
    return this.setTrack(track.id, 'needs_review', `Is it “${clip(found.title)}” by ${clip(found.artist)}?`);
  }

  /** Fill gaps in the song record (artwork, length, album…) from the matched catalogue entry. */
  private async fillSongDetails(songId: string, song: TrackRow['song'], found: ItunesCandidate) {
    if (songId !== song.id) return; // a freshly created swapped song: keep it simple
    const patch: Record<string, unknown> = {};
    if (!song.artwork_url && found.artworkUrl) patch.artwork_url = found.artworkUrl;
    if (!song.duration_ms && found.durationMs) patch.duration_ms = found.durationMs;
    if (!song.album && found.album) patch.album = clip(found.album, TEXT_LIMITS.album);
    if (!song.release_year && found.releaseYear) patch.release_year = found.releaseYear;
    if (!song.genre && found.genre) patch.genre = found.genre;
    if (Object.keys(patch).length) await this.db.from('songs').update(patch).eq('id', songId);
  }

  /** Move a track to the song with this title and artist. Returns the song id, or null if the playlist already had it. */
  private async repoint(track: TrackRow, title: string, artist: string): Promise<string | null> {
    const key = songKey(title, artist);
    await this.db.from('songs').upsert({ norm_key: key, title: clip(title, TEXT_LIMITS.title), artist: clip(artist, TEXT_LIMITS.artist) }, { onConflict: 'norm_key', ignoreDuplicates: true });
    const { data: target } = await this.db.from('songs').select('id').eq('norm_key', key).single();
    if (!target) throw new Error('repoint: song missing');
    const { error } = await this.db.from('playlist_tracks').update({ song_id: target.id, swappable: false }).eq('id', track.id);
    if (error?.code === '23505') {
      await this.db.from('playlist_tracks').delete().eq('id', track.id);
      return null;
    }
    if (error) throw new Error(`repoint: ${error.message}`);
    return target.id as string;
  }
}

function clip(text: string, max = 80): string {
  return cleanText(text, max);
}
