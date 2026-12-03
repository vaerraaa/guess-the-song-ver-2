import 'server-only';
import { type ImportRow, MAX_IMPORT_TRACKS, type SourceProvider, TEXT_LIMITS, type TrackStatus, cleanText, songKey } from '@gts/core';
import { after } from 'next/server';
import type { CurrentUser } from '@/lib/auth';
import { GAME_SERVER_URL } from '@/lib/env';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/** A safety ceiling only (see MAX_IMPORT_TRACKS); playlists are otherwise unlimited. */
export const MAX_TRACKS_PER_PLAYLIST = MAX_IMPORT_TRACKS;
/** Supabase returns at most this many rows per request, so bigger reads go page by page. */
const PAGE_ROWS = 1000;
export const MAX_PLAYLISTS_PER_USER = 100;

export type Visibility = 'private' | 'unlisted' | 'public';

export interface PlaylistSummary {
  id: string;
  ownerId: string | null;
  title: string;
  description: string | null;
  sourceProvider: string;
  sourceUrl: string | null;
  tags: string[];
  visibility: Visibility;
  updatedAt: string;
  trackCount: number;
  playableCount: number;
  pendingCount: number;
  reviewCount: number;
  unavailableCount: number;
}

export interface PlaylistTrack {
  id: string;
  position: number;
  status: TrackStatus;
  statusReason: string | null;
  song: { id: string; title: string; artist: string; album: string | null; artworkUrl: string | null };
}

export class PlaylistError extends Error {}

const SUMMARY_COLUMNS =
  'id, owner_id, title, description, source_provider, source_url, tags, visibility, updated_at, track_count, playable_count, pending_count, review_count, unavailable_count';

type SummaryRow = {
  id: string;
  owner_id: string | null;
  title: string;
  description: string | null;
  source_provider: string;
  source_url: string | null;
  tags: string[];
  visibility: Visibility;
  updated_at: string;
  track_count: number;
  playable_count: number;
  pending_count: number;
  review_count: number;
  unavailable_count: number;
};

function toSummary(r: SummaryRow): PlaylistSummary {
  return {
    id: r.id,
    ownerId: r.owner_id,
    title: r.title,
    description: r.description,
    sourceProvider: r.source_provider,
    sourceUrl: r.source_url,
    tags: r.tags ?? [],
    visibility: r.visibility,
    updatedAt: r.updated_at,
    trackCount: r.track_count,
    playableCount: r.playable_count,
    pendingCount: r.pending_count,
    reviewCount: r.review_count,
    unavailableCount: r.unavailable_count,
  };
}

export async function listMyPlaylists(user: CurrentUser): Promise<PlaylistSummary[]> {
  const supabase = await createClient();
  const { data } = await supabase.from('playlist_summaries').select(SUMMARY_COLUMNS).eq('owner_id', user.id).order('updated_at', { ascending: false });
  return ((data ?? []) as SummaryRow[]).map(toSummary);
}

export async function listThemePlaylists(): Promise<PlaylistSummary[]> {
  const supabase = await createClient();
  const { data } = await supabase.from('playlist_summaries').select(SUMMARY_COLUMNS).eq('source_provider', 'builtin').order('title');
  const list = ((data ?? []) as SummaryRow[]).map(toSummary);
  // Global Mix first, then the rest alphabetically.
  return list.sort((a, b) => Number(b.title === 'Global Mix') - Number(a.title === 'Global Mix'));
}

export async function getPlaylist(id: string): Promise<{ playlist: PlaylistSummary; tracks: PlaylistTrack[] } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const supabase = await createClient();
  const { data: summary } = await supabase.from('playlist_summaries').select(SUMMARY_COLUMNS).eq('id', id).maybeSingle();
  if (!summary) return null;
  // Every track, a page at a time (the id breaks ties so pages never overlap or skip).
  const total = Math.min((summary as SummaryRow).track_count ?? 0, MAX_TRACKS_PER_PLAYLIST);
  const pages = await Promise.all(
    Array.from({ length: Math.ceil(total / PAGE_ROWS) }, (_, page) =>
      supabase
        .from('playlist_tracks')
        .select('id, position, status, status_reason, song:songs(id, title, artist, album, artwork_url)')
        .eq('playlist_id', id)
        .order('position')
        .order('added_at')
        .order('id')
        .range(page * PAGE_ROWS, page * PAGE_ROWS + PAGE_ROWS - 1),
    ),
  );
  const tracks = pages.flatMap((p) => p.data ?? []);
  return {
    playlist: toSummary(summary as SummaryRow),
    tracks: ((tracks ?? []) as unknown as {
      id: string;
      position: number;
      status: TrackStatus;
      status_reason: string | null;
      song: { id: string; title: string; artist: string; album: string | null; artwork_url: string | null };
    }[]).map((t) => ({
      id: t.id,
      position: t.position,
      status: t.status,
      statusReason: t.status_reason,
      song: { id: t.song.id, title: t.song.title, artist: t.song.artist, album: t.song.album, artworkUrl: t.song.artwork_url },
    })),
  };
}

async function requireOwnedPlaylist(user: CurrentUser, playlistId: string) {
  const supabase = await createClient();
  const { data } = await supabase.from('playlists').select('id, owner_id').eq('id', playlistId).maybeSingle();
  if (!data || data.owner_id !== user.id) throw new PlaylistError('You can only change your own playlists.');
}

export async function createPlaylist(user: CurrentUser, input: { title: string; description: string }): Promise<string> {
  const supabase = await createClient();
  const { count } = await supabase.from('playlists').select('id', { count: 'exact', head: true }).eq('owner_id', user.id);
  if ((count ?? 0) >= MAX_PLAYLISTS_PER_USER) throw new PlaylistError(`You can have up to ${MAX_PLAYLISTS_PER_USER} playlists. Delete one to make room.`);
  const title = cleanText(input.title, TEXT_LIMITS.playlistTitle);
  if (!title) throw new PlaylistError('Give the playlist a name.');
  const { data, error } = await supabase
    .from('playlists')
    .insert({ owner_id: user.id, title, description: cleanText(input.description, TEXT_LIMITS.playlistDescription) || null })
    .select('id')
    .single();
  if (error || !data) throw new PlaylistError('Couldn’t create the playlist. Try again.');
  return data.id as string;
}

export async function updatePlaylist(user: CurrentUser, id: string, input: { title: string; description: string; visibility: string }) {
  const title = cleanText(input.title, TEXT_LIMITS.playlistTitle);
  if (!title) throw new PlaylistError('Give the playlist a name.');
  const visibility: Visibility = (['private', 'unlisted', 'public'] as const).includes(input.visibility as Visibility) ? (input.visibility as Visibility) : 'private';
  const supabase = await createClient();
  const { data } = await supabase
    .from('playlists')
    .update({ title, description: cleanText(input.description, TEXT_LIMITS.playlistDescription) || null, visibility })
    .eq('id', id)
    .eq('owner_id', user.id)
    .select('id');
  if (!data?.length) throw new PlaylistError('You can only change your own playlists.');
}

export async function deletePlaylist(user: CurrentUser, id: string) {
  const supabase = await createClient();
  const { data } = await supabase.from('playlists').delete().eq('id', id).eq('owner_id', user.id).select('id');
  if (!data?.length) throw new PlaylistError('You can only delete your own playlists.');
}

/**
 * Add a song by title and artist. The song record is shared across playlists (found by its
 * normalised key), so a song someone already matched is immediately playable here too.
 */
export async function addTrack(user: CurrentUser, playlistId: string, input: { title: string; artist: string; album: string }) {
  await requireOwnedPlaylist(user, playlistId);
  const title = cleanText(input.title, TEXT_LIMITS.title);
  const artist = cleanText(input.artist, TEXT_LIMITS.artist);
  if (!title || !artist) throw new PlaylistError('Enter both the song title and the artist.');
  const album = cleanText(input.album, TEXT_LIMITS.album) || null;
  const key = songKey(title, artist);
  if (key.length < 3) throw new PlaylistError('That title and artist are too short to identify a song.');

  const admin = createAdminClient();
  const { count } = await admin.from('playlist_tracks').select('id', { count: 'exact', head: true }).eq('playlist_id', playlistId);
  if ((count ?? 0) >= MAX_TRACKS_PER_PLAYLIST) throw new PlaylistError(`Playlists hold up to ${MAX_TRACKS_PER_PLAYLIST} songs.`);

  await admin.from('songs').upsert({ norm_key: key, title, artist, album }, { onConflict: 'norm_key', ignoreDuplicates: true });
  const { data: song } = await admin.from('songs').select('id, title, artist').eq('norm_key', key).single();
  if (!song) throw new PlaylistError('Couldn’t save that song. Try again.');

  const [{ data: match }, { data: last }] = await Promise.all([
    admin.from('audio_matches').select('id').eq('song_id', song.id).eq('status', 'accepted').maybeSingle(),
    admin.from('playlist_tracks').select('position').eq('playlist_id', playlistId).order('position', { ascending: false }).limit(1).maybeSingle(),
  ]);
  const { error } = await admin.from('playlist_tracks').insert({
    playlist_id: playlistId,
    song_id: song.id,
    position: (last?.position ?? -1) + 1,
    status: match ? 'playable' : 'pending',
    status_reason: match ? null : 'Waiting to be matched to an audio preview.',
  });
  if (error?.code === '23505') throw new PlaylistError(`“${song.title}” by ${song.artist} is already in this playlist.`);
  if (error) throw new PlaylistError('Couldn’t add that song. Try again.');
  if (!match) await queueMatching(playlistId);
  return { title: song.title as string, artist: song.artist as string, playable: Boolean(match) };
}

export async function removeTrack(user: CurrentUser, playlistId: string, trackId: string) {
  const supabase = await createClient();
  // RLS only lets the playlist's owner delete its tracks.
  const { data } = await supabase.from('playlist_tracks').delete().eq('id', trackId).eq('playlist_id', playlistId).select('id');
  if (!data?.length) throw new PlaylistError('You can only change your own playlists.');
}

// ── Importing and matching ──────────────────────────────────────────────────────────────────────

/** The game server's HTTP address (it also runs the matching worker). */
const MATCHER_URL = GAME_SERVER_URL.replace(/^ws/, 'http');

/** Tell the matching worker there's work (and wake a sleeping free instance). Best effort. */
function wakeMatcher() {
  after(async () => {
    await fetch(`${MATCHER_URL}/poke`, { method: 'POST', signal: AbortSignal.timeout(3_000), cache: 'no-store' }).catch(() => undefined);
  });
}

/** Queue background matching for a playlist's pending songs. */
export async function queueMatching(playlistId: string) {
  const admin = createAdminClient();
  const { error } = await admin.rpc('enqueue_match_job', { p_playlist_id: playlistId });
  if (error) console.error('enqueue_match_job', error.message);
  wakeMatcher();
}

export interface ImportResult {
  added: number;
  playable: number;
  pending: number;
  /** Already in the playlist, or the same song twice. */
  duplicates: number;
  /** Over the playlist size limit. */
  overLimit: number;
}

function chunk<T>(list: T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));
}

/**
 * Add many songs at once. `trusted` rows come from a link this server read itself; rows from the
 * browser (files, pasted lists) are untrusted: their ids, ISRCs and artwork are ignored, because
 * song records are shared and those would steer matches for everyone.
 */
export async function importTracks(user: CurrentUser, playlistId: string, input: ImportRow[], trusted: boolean): Promise<ImportResult> {
  await requireOwnedPlaylist(user, playlistId);
  const admin = createAdminClient();
  const { count } = await admin.from('playlist_tracks').select('id', { count: 'exact', head: true }).eq('playlist_id', playlistId);
  const room = Math.max(0, MAX_TRACKS_PER_PLAYLIST - (count ?? 0));

  // One row per song key, in order.
  const byKey = new Map<string, ImportRow>();
  let duplicates = 0;
  for (const raw of input) {
    const title = cleanText(raw.title, TEXT_LIMITS.title);
    const artist = cleanText(raw.artist, TEXT_LIMITS.artist);
    if (!title || !artist) continue;
    const key = songKey(title, artist);
    if (key.length < 3) continue;
    if (byKey.has(key)) {
      duplicates++;
      continue;
    }
    const row: ImportRow = { title, artist, swappable: Boolean(raw.swappable) };
    const album = cleanText(raw.album ?? '', TEXT_LIMITS.album);
    if (album) row.album = album;
    if (raw.durationMs && Number.isInteger(raw.durationMs) && raw.durationMs > 0 && raw.durationMs < 86_400_000) row.durationMs = raw.durationMs;
    if (trusted) {
      if (raw.isrc && /^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$/.test(raw.isrc)) row.isrc = raw.isrc;
      if (raw.artworkUrl?.startsWith('https://')) row.artworkUrl = raw.artworkUrl;
      if (raw.sourceId) row.sourceId = raw.sourceId;
    }
    byKey.set(key, row);
  }
  const all = [...byKey.entries()];
  const entries = all.slice(0, room);
  const overLimit = all.length - entries.length;
  if (!entries.length) return { added: 0, playable: 0, pending: 0, duplicates, overLimit };

  // Songs are shared: create the ones nobody has added before, then look all of them up.
  const songIds = new Map<string, string>();
  for (const part of chunk(entries, 50)) {
    const { error } = await admin.from('songs').upsert(
      part.map(([key, r]) => ({
        norm_key: key,
        title: r.title,
        artist: r.artist,
        album: r.album ?? null,
        duration_ms: r.durationMs ?? null,
        isrc: r.isrc ?? null,
        artwork_url: r.artworkUrl ?? null,
      })),
      { onConflict: 'norm_key', ignoreDuplicates: true },
    );
    if (error) throw new PlaylistError('Couldn’t save those songs. Try again.');
    const { data } = await admin.from('songs').select('id, norm_key').in('norm_key', part.map(([key]) => key));
    for (const s of (data ?? []) as { id: string; norm_key: string }[]) songIds.set(s.norm_key, s.id);
  }

  // Which of them can already play?
  const playable = new Set<string>();
  for (const part of chunk([...songIds.values()], 100)) {
    const { data } = await admin.from('audio_matches').select('song_id').eq('status', 'accepted').in('song_id', part);
    for (const m of (data ?? []) as { song_id: string }[]) playable.add(m.song_id);
  }

  // Trusted links can bring their own match (an Apple Music album's tracks) and ids.
  const matches: { song_id: string; [column: string]: unknown }[] = [];
  const externalIds: Record<string, unknown>[] = [];
  for (const [key, r] of entries) {
    const songId = songIds.get(key);
    if (!songId || !r.sourceId) continue;
    if (r.sourceId.provider === 'itunes' && !playable.has(songId)) {
      matches.push({
        song_id: songId,
        provider: 'itunes',
        provider_track_id: r.sourceId.id,
        storefront: r.sourceId.storefront ?? 'US',
        status: 'accepted',
        score: 1,
        matched_title: r.title,
        matched_artist: r.artist,
        reason: 'Imported from an Apple Music album.',
      });
      playable.add(songId);
    }
    externalIds.push({ provider: r.sourceId.provider, external_id: r.sourceId.id, song_id: songId });
  }
  for (const part of chunk(matches, 100)) {
    const { error } = await admin.from('audio_matches').upsert(part, { onConflict: 'song_id,provider,provider_track_id', ignoreDuplicates: true });
    if (error) {
      console.error('import matches', error.message);
      for (const m of part) playable.delete(m.song_id);
    }
  }
  for (const part of chunk(externalIds, 100)) {
    await admin.from('song_external_ids').upsert(part, { onConflict: 'provider,external_id', ignoreDuplicates: true });
  }

  const { data: last } = await admin.from('playlist_tracks').select('position').eq('playlist_id', playlistId).order('position', { ascending: false }).limit(1).maybeSingle();
  let position = (last?.position ?? -1) + 1;
  let added = 0;
  let addedPlayable = 0;
  for (const part of chunk(entries, 200)) {
    const rows = part.flatMap(([key, r]) => {
      const songId = songIds.get(key);
      if (!songId) return [];
      const ready = playable.has(songId);
      return [
        {
          playlist_id: playlistId,
          song_id: songId,
          position: position++,
          status: ready ? 'playable' : 'pending',
          status_reason: ready ? null : 'Waiting to be matched to an audio preview.',
          swappable: Boolean(r.swappable) && !ready,
        },
      ];
    });
    const { data, error } = await admin.from('playlist_tracks').upsert(rows, { onConflict: 'playlist_id,song_id', ignoreDuplicates: true }).select('status');
    if (error) throw new PlaylistError('Couldn’t add those songs. Try again.');
    const inserted = (data ?? []) as { status: string }[];
    added += inserted.length;
    addedPlayable += inserted.filter((t) => t.status === 'playable').length;
    duplicates += rows.length - inserted.length;
  }

  const pending = added - addedPlayable;
  if (pending > 0) await queueMatching(playlistId);
  return { added, playable: addedPlayable, pending, duplicates, overLimit };
}

/** A new playlist for an import, labelled with where it came from. */
export async function createImportedPlaylist(
  user: CurrentUser,
  meta: { title: string; description?: string; provider: SourceProvider; sourceUrl?: string; artworkUrl?: string },
): Promise<string> {
  const id = await createPlaylist(user, { title: meta.title || 'Imported playlist', description: meta.description ?? '' });
  const admin = createAdminClient();
  await admin
    .from('playlists')
    .update({
      source_provider: meta.provider,
      source_url: meta.sourceUrl?.startsWith('https://') ? meta.sourceUrl.slice(0, 500) : null,
      artwork_url: meta.artworkUrl?.startsWith('https://') ? meta.artworkUrl.slice(0, 500) : null,
    })
    .eq('id', id);
  return id;
}

/**
 * How matching is going while a playlist has songs waiting. The game server runs the matching
 * worker, so this asks it directly; it measures time on its own clock, because the computer
 * running the website can disagree with the database's clock by a minute or more.
 * - `working`: the worker is on it, or has just been asked to start.
 * - `offline`: the game server doesn't answer. `local` says whether it's this computer's own.
 * - `off`: the game server answers but was started with MATCHING=off.
 * - `slow`: Apple asked the worker to wait, or it hasn't finished a song for a while.
 */
export type MatchState = { phase: 'working' } | { phase: 'offline'; local: boolean } | { phase: 'off' } | { phase: 'slow' };

/** A batch of 5 songs, a few needing a second search, takes well under this. */
const SLOW_AFTER_SEC = 90;

export async function getMatchState(): Promise<MatchState> {
  let health: { matching?: string; matchingQuietSec?: number; matchingPausedSec?: number };
  try {
    const res = await fetch(`${MATCHER_URL}/health`, { signal: AbortSignal.timeout(2_500), cache: 'no-store' });
    if (!res.ok) throw new Error(`health answered ${res.status}`);
    health = (await res.json()) as typeof health;
  } catch {
    return { phase: 'offline', local: /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(MATCHER_URL) };
  }
  if (health.matching === 'off') return { phase: 'off' };
  if ((health.matchingPausedSec ?? 0) > 0) return { phase: 'slow' };
  if (health.matching === 'busy') return (health.matchingQuietSec ?? 0) > SLOW_AFTER_SEC ? { phase: 'slow' } : { phase: 'working' };
  // Up but idle while songs wait: nudge the worker. A job queued during an outage, or songs left
  // without one, get picked up (its sweep requeues stray songs within a minute).
  wakeMatcher();
  return { phase: 'working' };
}

/**
 * The owner decides on an uncertain match. "Use it" makes the song playable everywhere it
 * appears; "Not it" rules that preview out for this song.
 */
export async function reviewTrack(user: CurrentUser, playlistId: string, trackId: string, accept: boolean) {
  await requireOwnedPlaylist(user, playlistId);
  const admin = createAdminClient();
  const { data: track } = await admin.from('playlist_tracks').select('id, song_id, status').eq('id', trackId).eq('playlist_id', playlistId).maybeSingle();
  if (!track || track.status !== 'needs_review') throw new PlaylistError('That song no longer needs a decision.');
  const { data: candidate } = await admin
    .from('audio_matches')
    .select('id')
    .eq('song_id', track.song_id)
    .eq('status', 'candidate')
    .order('score', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (accept) {
    if (candidate) {
      const { error } = await admin.from('audio_matches').update({ status: 'accepted', reason: 'Confirmed by a playlist owner.' }).eq('id', candidate.id);
      if (error && error.code !== '23505') throw new PlaylistError('Couldn’t save that. Try again.');
    }
    await admin.from('playlist_tracks').update({ status: 'playable', status_reason: null }).eq('song_id', track.song_id).neq('status', 'playable');
    return;
  }
  if (candidate) await admin.from('audio_matches').update({ status: 'rejected', reason: 'Ruled out by a playlist owner.' }).eq('id', candidate.id);
  await admin.from('playlist_tracks').update({ status: 'unavailable', status_reason: 'You said the closest preview was a different song.' }).eq('id', trackId);
}

/**
 * Look again for songs that couldn't be matched, or only matched uncertainly (one, or all of
 * them): matching improves over time, so a second search may find the real recording. Previews
 * the owner ruled out stay ruled out.
 */
export async function retryTracks(user: CurrentUser, playlistId: string, trackId?: string) {
  await requireOwnedPlaylist(user, playlistId);
  const admin = createAdminClient();
  let query = admin
    .from('playlist_tracks')
    // Browsers may help with these again (helper_checked marks songs a browser already tried).
    .update({ status: 'pending', status_reason: 'Waiting to be matched to an audio preview.', helper_checked: false, helper_id: null, helper_until: null })
    .eq('playlist_id', playlistId)
    .in('status', ['unavailable', 'failed', 'needs_review']);
  if (trackId) query = query.eq('id', trackId);
  const { data } = await query.select('id');
  if (data?.length) await queueMatching(playlistId);
  return data?.length ?? 0;
}
