// Browser helpers: while a playlist's owner has its page open, their browser searches Apple's
// catalogue too (from its own address, so with its own allowance) and reports what it found.
//
//   POST /helper/claim   { playlistId }  → { storefronts, songs }   lends up to 5 pending songs for 2 minutes
//   POST /helper/submit  { results }     → { accepted, review, released }
//
// Nothing a browser says is trusted. Results count only for songs lent to that player, still
// pending, in a playlist they own. Every Apple id is looked up again here (one call per
// storefront for the whole batch), scored against the song as stored in our database, and saved
// through the matcher's own code: 0.85 and up accepted, 0.6 to 0.85 kept for the owner to review,
// anything else handed back to the server's matcher. Browsers never write to the database.

import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  HELPER_BATCH,
  HELPER_LEASE_SECONDS,
  type HelperClaim,
  type HelperResult,
  type ItunesCandidate,
  type MatchOutcome,
  judgeHelperFind,
  parseHelperResults,
} from '@gts/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { TrackRow } from './matcher.ts';

/** The database side, injectable so tests can run without Supabase. */
export interface HelperStore {
  claim(playlistId: string, userId: string, limit: number, leaseSeconds: number): Promise<HelperClaim['songs']>;
  /** Of these tracks, the ones lent to this player right now, still pending, in a playlist they own. */
  leased(userId: string, trackIds: string[]): Promise<TrackRow[]>;
  /** Apple ids the owner ruled out, per song. */
  rejected(songIds: string[]): Promise<Map<string, Set<string>>>;
  release(userId: string, trackIds: string[], checked: boolean): Promise<void>;
}

export interface HelperOptions {
  store: HelperStore;
  storefronts: string[];
  /** One Lookup call for up to 200 ids in a storefront (the matcher's, sharing its rate limit). */
  lookup: (ids: string[], storefront: string) => Promise<Map<string, ItunesCandidate>>;
  save: (track: TrackRow, outcome: MatchOutcome & { candidate: ItunesCandidate; verdict: 'accepted' | 'review' }) => Promise<void>;
  /** Requests per player per minute. */
  claimsPerMinute?: number;
  submitsPerMinute?: number;
  now?: () => number;
  log?: (message: string, error?: unknown) => void;
}

export interface HelperReply {
  status: number;
  body: unknown;
  retryAfter?: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class Helpers {
  private readonly options: HelperOptions;
  private readonly now: () => number;
  private readonly log: (message: string, error?: unknown) => void;
  /** Recent request times per player and kind, for the per-minute limits. */
  private readonly recent = new Map<string, number[]>();

  constructor(options: HelperOptions) {
    this.options = options;
    this.now = options.now ?? Date.now;
    this.log = options.log ?? ((m, e) => console.error(`[helpers] ${m}`, e ?? ''));
  }

  async claim(userId: string, body: unknown): Promise<HelperReply> {
    const limited = this.limit(`claim:${userId}`, this.options.claimsPerMinute ?? 12);
    if (limited) return limited;
    const playlistId = body && typeof body === 'object' ? (body as { playlistId?: unknown }).playlistId : null;
    if (typeof playlistId !== 'string' || !UUID.test(playlistId)) return { status: 400, body: { error: 'playlistId' } };
    const songs = await this.options.store.claim(playlistId.toLowerCase(), userId, HELPER_BATCH, HELPER_LEASE_SECONDS);
    const reply: HelperClaim = { storefronts: this.options.storefronts, songs };
    return { status: 200, body: reply };
  }

  async submit(userId: string, body: unknown): Promise<HelperReply> {
    const limited = this.limit(`submit:${userId}`, this.options.submitsPerMinute ?? 8);
    if (limited) return limited;
    const results = parseHelperResults(body);
    if (!results) return { status: 400, body: { error: 'results' } };
    if (!results.length) return { status: 200, body: { accepted: 0, review: 0, released: 0 } };

    // Only songs lent to this player, still pending, in their own playlist. Everything else is ignored.
    const tracks = await this.options.store.leased(
      userId,
      results.map((r) => r.trackId),
    );
    const byId = new Map(tracks.map((t) => [t.id, t]));
    const mine = results.filter((r) => byId.has(r.trackId));
    if (!mine.length) return { status: 200, body: { accepted: 0, review: 0, released: 0 } };

    const found = await this.verify(mine);
    const rejected = await this.options.store.rejected([...new Set(tracks.map((t) => t.song.id))]);

    let accepted = 0;
    let review = 0;
    const saved: string[] = [];
    const unsure: string[] = [];
    for (const result of mine) {
      const track = byId.get(result.trackId)!;
      const candidate = found.get(result.trackId);
      const song = track.song;
      const judged = judgeHelperFind(
        { title: song.title, artist: song.artist, durationMs: song.duration_ms, isrc: song.isrc },
        candidate,
        rejected.get(song.id) ?? new Set(),
      );
      if (!candidate || judged.verdict === 'none') {
        unsure.push(track.id);
        continue;
      }
      try {
        await this.options.save(track, { verdict: judged.verdict, score: judged.score, candidate, swapped: false });
        saved.push(track.id);
        if (judged.verdict === 'accepted') accepted++;
        else review++;
      } catch (error) {
        // Leave it to the server's matcher rather than marking it tried.
        this.log(`saving track ${track.id} failed`, error);
        await this.options.store.release(userId, [track.id], false);
      }
    }
    if (saved.length) await this.options.store.release(userId, saved, false);
    if (unsure.length) await this.options.store.release(userId, unsure, true);
    return { status: 200, body: { accepted, review, released: unsure.length } };
  }

  /** Look up every submitted Apple id ourselves: one call per storefront. Keyed by playlist track id. */
  private async verify(results: HelperResult[]): Promise<Map<string, ItunesCandidate>> {
    const wanted = new Map<string, HelperResult[]>();
    for (const r of results) {
      if (!r.appleId || !r.storefront || !this.options.storefronts.includes(r.storefront)) continue;
      const list = wanted.get(r.storefront) ?? [];
      list.push(r);
      wanted.set(r.storefront, list);
    }
    const out = new Map<string, ItunesCandidate>();
    for (const [storefront, list] of wanted) {
      let apple: Map<string, ItunesCandidate>;
      try {
        apple = await this.options.lookup([...new Set(list.map((r) => r.appleId!))], storefront);
      } catch (error) {
        // Can't check, so can't accept. These songs go back to the server's matcher.
        this.log(`lookup in ${storefront} failed`, error);
        continue;
      }
      for (const r of list) {
        const candidate = apple.get(r.appleId!);
        if (candidate) out.set(r.trackId, candidate);
      }
    }
    return out;
  }

  /** A sliding one-minute window per key. Returns a 429 reply when over. */
  private limit(key: string, perMinute: number): HelperReply | null {
    const now = this.now();
    const times = (this.recent.get(key) ?? []).filter((t) => now - t < 60_000);
    if (times.length >= perMinute) {
      this.recent.set(key, times);
      return { status: 429, body: { error: 'slow down' }, retryAfter: Math.ceil((60_000 - (now - times[0]!)) / 1000) };
    }
    times.push(now);
    this.recent.set(key, times);
    if (this.recent.size > 5_000) this.sweep(now);
    return null;
  }

  private sweep(now: number) {
    for (const [key, times] of this.recent) if (!times.some((t) => now - t < 60_000)) this.recent.delete(key);
  }
}

/** HelperStore on Supabase, through the service-role-only functions in 20261204000000_match_helpers.sql. */
export function createHelperStore(db: SupabaseClient): HelperStore {
  return {
    async claim(playlistId, userId, limit, leaseSeconds) {
      const { data, error } = await db.rpc('claim_helper_tracks', {
        p_playlist_id: playlistId,
        p_user_id: userId,
        p_limit: limit,
        p_lease_seconds: leaseSeconds,
      });
      if (error) throw new Error(`claim: ${error.message}`);
      return ((data ?? []) as { track_id: string; title: string; artist: string; duration_ms: number | null; rejected: string[] | null }[]).map(
        (r) => ({
          trackId: r.track_id,
          title: r.title,
          artist: r.artist,
          durationMs: r.duration_ms,
          rejected: r.rejected ?? [],
        }),
      );
    },
    async leased(userId, trackIds) {
      const { data, error } = await db.rpc('helper_leased_tracks', { p_user_id: userId, p_track_ids: trackIds });
      if (error) throw new Error(`leased: ${error.message}`);
      return (data ?? []) as TrackRow[];
    },
    async rejected(songIds) {
      const out = new Map<string, Set<string>>();
      if (!songIds.length) return out;
      const { data, error } = await db
        .from('audio_matches')
        .select('song_id, provider_track_id')
        .in('song_id', songIds)
        .eq('provider', 'itunes')
        .eq('status', 'rejected');
      if (error) throw new Error(`rejected: ${error.message}`);
      for (const row of (data ?? []) as { song_id: string; provider_track_id: string }[]) {
        const set = out.get(row.song_id) ?? new Set<string>();
        set.add(row.provider_track_id);
        out.set(row.song_id, set);
      }
      return out;
    },
    async release(userId, trackIds, checked) {
      const { error } = await db.rpc('release_helper_tracks', { p_user_id: userId, p_track_ids: trackIds, p_checked: checked });
      if (error) throw new Error(`release: ${error.message}`);
    },
  };
}

/** Read a small JSON body. Null if it's too big or not JSON. */
export function readJson(req: IncomingMessage, maxBytes: number): Promise<unknown> {
  return new Promise((resolve) => {
    let size = 0;
    const chunks: Buffer[] = [];
    let done = false;
    const finish = (value: unknown) => {
      if (done) return;
      done = true;
      resolve(value);
    };
    if (Number(req.headers['content-length'] ?? 0) > maxBytes) finish(null);
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes)
        finish(null); // keep draining so a reply can still be sent
      else chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        finish(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        finish(null);
      }
    });
    req.on('error', () => finish(null));
  });
}

export function sendJson(res: ServerResponse, reply: HelperReply) {
  const headers: Record<string, string> = { 'content-type': 'application/json', 'cache-control': 'no-store' };
  if (reply.retryAfter) headers['retry-after'] = String(reply.retryAfter);
  res.writeHead(reply.status, headers).end(JSON.stringify(reply.body));
}
