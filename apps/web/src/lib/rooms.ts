import 'server-only';
import { randomInt } from 'node:crypto';
import { connection } from 'next/server';
import { ROOM_LIMITS, type RoomSettings, TEXT_LIMITS, cleanText, minimumTracksFor, normalizeRoomSettings, parseRoomCode, roomCode } from '@gts/core';
import type { CurrentUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

// Room rules live here and run only on the server. Rooms and players are written with the admin
// client after these checks, because row-level security makes those tables read-only to users.

export class RoomError extends Error {}

export type RoomPhase = 'lobby' | 'playing' | 'finished' | 'closed';

export interface RoomPlayer {
  id: string;
  userId: string;
  displayName: string;
  avatarColor: number;
  isReady: boolean;
  isHost: boolean;
  team: number | null;
  joinedAt: string;
}

export interface RoomView {
  id: string;
  code: string;
  phase: RoomPhase;
  hostUserId: string;
  settings: RoomSettings;
  playlist: { id: string; title: string; trackCount: number; playableCount: number } | null;
  players: RoomPlayer[];
  you: RoomPlayer | null;
}

/** Playable track count for a playlist the user can see, or an error explaining why not. */
async function checkPlaylist(playlistId: string, settings: RoomSettings) {
  const supabase = await createClient();
  const { data } = await supabase
    .from('playlist_summaries')
    .select('id, title, playable_count')
    .eq('id', playlistId)
    .maybeSingle();
  if (!data) throw new RoomError('That playlist doesn’t exist or isn’t shared with you.');
  const needed = minimumTracksFor(settings);
  if (data.playable_count < needed) {
    throw new RoomError(`“${data.title}” has ${data.playable_count} playable ${data.playable_count === 1 ? 'song' : 'songs'}. These settings need at least ${needed}.`);
  }
  return data as { id: string; title: string; playable_count: number };
}

async function openRoomByCode(code: string) {
  const parsed = parseRoomCode(code);
  if (!parsed) throw new RoomError('Room codes are 5 letters.');
  const admin = createAdminClient();
  const { data } = await admin.from('game_rooms').select('*').eq('code', parsed).neq('phase', 'closed').maybeSingle();
  if (!data) throw new RoomError('No open room has that code. Check it with the host.');
  return data as { id: string; code: string; host_user_id: string; phase: RoomPhase; settings: unknown; playlist_id: string | null };
}

/** Pick a display name nobody else in the room is using ("Sam", "Sam 2", …). */
function uniqueName(wanted: string, taken: string[]): string {
  const lower = new Set(taken.map((n) => n.toLowerCase()));
  if (!lower.has(wanted.toLowerCase())) return wanted;
  for (let n = 2; n < 100; n++) {
    const candidate = `${wanted.slice(0, TEXT_LIMITS.displayName - 3)} ${n}`;
    if (!lower.has(candidate.toLowerCase())) return candidate;
  }
  return wanted;
}

export async function createRoom(user: CurrentUser, input: { playlistId: string; settings: unknown }): Promise<string> {
  if (user.isGuest) throw new RoomError('Create a free account to host games.');
  const settings = normalizeRoomSettings(input.settings);
  const playlist = await checkPlaylist(input.playlistId, settings);
  const admin = createAdminClient();

  // A host runs one lobby at a time: close any earlier lobby they left open.
  await admin
    .from('game_rooms')
    .update({ phase: 'closed', closed_at: new Date().toISOString() })
    .eq('host_user_id', user.id)
    .eq('phase', 'lobby');

  for (let attempt = 0; attempt < 6; attempt++) {
    const code = roomCode(randomInt);
    const { data, error } = await admin
      .from('game_rooms')
      .insert({ code, host_user_id: user.id, playlist_id: playlist.id, settings })
      .select('id, code')
      .single();
    if (error?.code === '23505') continue; // code already in use by an open room; try another
    if (error || !data) throw new RoomError('Couldn’t create the room. Try again.');
    const { error: playerError } = await admin
      .from('game_players')
      .insert({ room_id: data.id, user_id: user.id, display_name: user.username.slice(0, TEXT_LIMITS.displayName), is_ready: true });
    if (playerError) throw new RoomError('Couldn’t create the room. Try again.');
    return data.code as string;
  }
  throw new RoomError('Couldn’t find a free room code. Try again.');
}

export async function joinRoom(user: CurrentUser, codeInput: string, nameInput: string): Promise<string> {
  const room = await openRoomByCode(codeInput);
  const admin = createAdminClient();
  const { data: players } = await admin.from('game_players').select('id, user_id, display_name, status').eq('room_id', room.id);
  const list = (players ?? []) as { id: string; user_id: string; display_name: string; status: string }[];
  const mine = list.find((p) => p.user_id === user.id);

  if (mine?.status === 'kicked') throw new RoomError('The host removed you from this room.');
  if (mine?.status === 'active') return room.code; // already in: just go back to the room

  const active = list.filter((p) => p.status === 'active');
  if (active.length >= ROOM_LIMITS.maxPlayers) throw new RoomError(`This room is full (${ROOM_LIMITS.maxPlayers} players).`);
  if (room.phase === 'finished') throw new RoomError('That game has finished. Ask the host for a new room.');

  const wanted = cleanText(nameInput, TEXT_LIMITS.displayName) || user.username.slice(0, TEXT_LIMITS.displayName);
  const name = uniqueName(
    wanted,
    active.filter((p) => p.user_id !== user.id).map((p) => p.display_name),
  );

  const { error } = mine
    ? await admin.from('game_players').update({ status: 'active', display_name: name, is_ready: false }).eq('id', mine.id)
    : await admin.from('game_players').insert({ room_id: room.id, user_id: user.id, display_name: name });
  if (error) throw new RoomError('Couldn’t join the room. Try again.');
  return room.code;
}

async function requireMembership(user: CurrentUser, code: string) {
  const room = await openRoomByCode(code);
  const admin = createAdminClient();
  const { data } = await admin
    .from('game_players')
    .select('id, status')
    .eq('room_id', room.id)
    .eq('user_id', user.id)
    .maybeSingle();
  if (!data || data.status !== 'active') throw new RoomError('You’re not in this room.');
  return { room, playerId: data.id as string, admin };
}

export async function leaveRoom(user: CurrentUser, code: string): Promise<void> {
  const { room, playerId, admin } = await requireMembership(user, code);
  await admin.from('game_players').update({ status: 'left', is_ready: false }).eq('id', playerId);
  if (room.host_user_id !== user.id) return;

  // The host left: hand the room to whoever joined first, or close it if nobody is left.
  const { data: next } = await admin
    .from('game_players')
    .select('user_id, profiles!inner(is_guest)')
    .eq('room_id', room.id)
    .eq('status', 'active')
    .eq('profiles.is_guest', false)
    .order('joined_at')
    .limit(1)
    .maybeSingle();
  if (next) await admin.from('game_rooms').update({ host_user_id: next.user_id }).eq('id', room.id);
  else await admin.from('game_rooms').update({ phase: 'closed', closed_at: new Date().toISOString() }).eq('id', room.id);
}

export async function kickPlayer(user: CurrentUser, code: string, playerId: string): Promise<void> {
  const { room, playerId: selfId, admin } = await requireMembership(user, code);
  if (room.host_user_id !== user.id) throw new RoomError('Only the host can remove players.');
  if (playerId === selfId) throw new RoomError('You can’t remove yourself. Leave the room instead.');
  const { data } = await admin
    .from('game_players')
    .update({ status: 'kicked', is_ready: false })
    .eq('id', playerId)
    .eq('room_id', room.id)
    .select('id');
  if (!data?.length) throw new RoomError('That player isn’t in this room.');
}

export async function setReady(user: CurrentUser, code: string, ready: boolean): Promise<void> {
  const { room, playerId, admin } = await requireMembership(user, code);
  if (room.phase !== 'lobby') throw new RoomError('The game has already started.');
  await admin.from('game_players').update({ is_ready: ready }).eq('id', playerId);
}

export async function updateRoom(user: CurrentUser, code: string, input: { playlistId: string; settings: unknown }): Promise<void> {
  const { room, admin } = await requireMembership(user, code);
  if (room.host_user_id !== user.id) throw new RoomError('Only the host can change the game.');
  if (room.phase !== 'lobby') throw new RoomError('Change settings between games.');
  const settings = normalizeRoomSettings(input.settings);
  const playlist = await checkPlaylist(input.playlistId, settings);
  await admin.from('game_rooms').update({ settings, playlist_id: playlist.id }).eq('id', room.id);
  // New settings: everyone confirms again (the host is always ready).
  await admin.from('game_players').update({ is_ready: false }).eq('room_id', room.id).neq('user_id', user.id);
}

/** Everything the lobby shows, for a member of the room. Null if the user isn't in it. */
export async function getRoomView(user: CurrentUser, codeInput: string): Promise<RoomView | null> {
  const code = parseRoomCode(codeInput);
  if (!code) return null;
  const supabase = await createClient(); // RLS: only members can read the room and its players
  const { data: room } = await supabase
    .from('game_rooms')
    .select('id, code, phase, host_user_id, settings, playlist_id')
    .eq('code', code)
    .neq('phase', 'closed')
    .maybeSingle();
  if (!room) return null;

  const [{ data: players }, { data: playlist }] = await Promise.all([
    supabase
      .from('game_players')
      .select('id, user_id, display_name, is_ready, team, joined_at, profiles(avatar_color)')
      .eq('room_id', room.id)
      .eq('status', 'active')
      .order('joined_at'),
    room.playlist_id
      ? supabase.from('playlist_summaries').select('id, title, track_count, playable_count').eq('id', room.playlist_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const list: RoomPlayer[] = ((players ?? []) as unknown as {
    id: string;
    user_id: string;
    display_name: string;
    is_ready: boolean;
    team: number | null;
    joined_at: string;
    profiles: { avatar_color: number } | null;
  }[]).map((p) => ({
    id: p.id,
    userId: p.user_id,
    displayName: p.display_name,
    avatarColor: p.profiles?.avatar_color ?? 0,
    isReady: p.is_ready || p.user_id === room.host_user_id,
    isHost: p.user_id === room.host_user_id,
    team: p.team,
    joinedAt: p.joined_at,
  }));
  const you = list.find((p) => p.userId === user.id) ?? null;
  if (!you) return null;

  return {
    id: room.id,
    code: room.code,
    phase: room.phase,
    hostUserId: room.host_user_id,
    settings: normalizeRoomSettings(room.settings),
    playlist: playlist
      ? { id: playlist.id, title: playlist.title, trackCount: playlist.track_count, playableCount: playlist.playable_count }
      : null,
    players: list,
    you,
  };
}

/** Public preview of a room for the join screen (code, host, playlist, player count). */
export async function getRoomPreview(codeInput: string) {
  await connection(); // live data: never prerender
  const code = parseRoomCode(codeInput);
  if (!code) return null;
  const admin = createAdminClient();
  const { data: room } = await admin
    .from('game_rooms')
    .select('id, code, phase, settings, host:profiles!game_rooms_host_user_id_fkey(username), playlist:playlists(title)')
    .eq('code', code)
    .neq('phase', 'closed')
    .maybeSingle();
  if (!room) return null;
  const { count } = await admin.from('game_players').select('id', { count: 'exact', head: true }).eq('room_id', room.id).eq('status', 'active');
  const r = room as unknown as { code: string; phase: RoomPhase; settings: unknown; host: { username: string } | null; playlist: { title: string } | null };
  return {
    code: r.code,
    phase: r.phase,
    hostName: r.host?.username ?? 'Someone',
    playlistTitle: r.playlist?.title ?? null,
    settings: normalizeRoomSettings(r.settings),
    playerCount: count ?? 0,
    full: (count ?? 0) >= ROOM_LIMITS.maxPlayers,
  };
}
