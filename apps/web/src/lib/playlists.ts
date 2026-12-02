import 'server-only';
import { TEXT_LIMITS, type TrackStatus, cleanText, songKey } from '@gts/core';
import type { CurrentUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

export const MAX_TRACKS_PER_PLAYLIST = 500;
export const MAX_PLAYLISTS_PER_USER = 100;

export type Visibility = 'private' | 'unlisted' | 'public';

export interface PlaylistSummary {
  id: string;
  ownerId: string | null;
  title: string;
  description: string | null;
  sourceProvider: string;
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
  'id, owner_id, title, description, source_provider, tags, visibility, updated_at, track_count, playable_count, pending_count, review_count, unavailable_count';

type SummaryRow = {
  id: string;
  owner_id: string | null;
  title: string;
  description: string | null;
  source_provider: string;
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
  const [{ data: summary }, { data: tracks }] = await Promise.all([
    supabase.from('playlist_summaries').select(SUMMARY_COLUMNS).eq('id', id).maybeSingle(),
    supabase
      .from('playlist_tracks')
      .select('id, position, status, status_reason, song:songs(id, title, artist, album, artwork_url)')
      .eq('playlist_id', id)
      .order('position')
      .order('added_at')
      .limit(MAX_TRACKS_PER_PLAYLIST),
  ]);
  if (!summary) return null;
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
  if (user.isGuest) throw new PlaylistError('Create a free account to make playlists.');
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
  return { title: song.title as string, artist: song.artist as string, playable: Boolean(match) };
}

export async function removeTrack(user: CurrentUser, playlistId: string, trackId: string) {
  const supabase = await createClient();
  // RLS only lets the playlist's owner delete its tracks.
  const { data } = await supabase.from('playlist_tracks').delete().eq('id', trackId).eq('playlist_id', playlistId).select('id');
  if (!data?.length) throw new PlaylistError('You can only change your own playlists.');
}
