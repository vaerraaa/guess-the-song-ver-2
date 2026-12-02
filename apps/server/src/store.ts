// GameStore backed by Supabase. Uses the secret key (service_role), so it bypasses row-level
// security: every write here has already been checked by the engine.

import { normalizeRoomSettings } from '@gts/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { resolveItunesPreviews } from './audio.ts';
import type { EngineState, FinalResult, GameStore, PlayerRecord, PoolSong, PreparedRound, ResolvedAudio, RoomRecord, SavedAnswer } from './types.ts';

function check<T>(result: { data: T; error: { message: string } | null }, what: string): T {
  if (result.error) throw new Error(`${what}: ${result.error.message}`);
  return result.data;
}

const iso = (ms: number) => new Date(ms).toISOString();

/** Supabase's per-request row cap. */
const POOL_PAGE = 1000;
/** Matches the playlist safety ceiling (MAX_IMPORT_TRACKS in @gts/core). */
const MAX_POOL = 10_000;

export function createSupabaseStore(db: SupabaseClient): GameStore {
  return {
    async loadRoom(code) {
      const data = check(
        await db
          .from('game_rooms')
          .select('id, code, phase, host_user_id, settings, playlist_id, playlist:playlists(title)')
          .eq('code', code)
          .neq('phase', 'closed')
          .maybeSingle(),
        'load room',
      ) as null | { id: string; code: string; phase: RoomRecord['phase']; host_user_id: string; settings: unknown; playlist_id: string | null; playlist: { title: string } | null };
      if (!data) return null;
      return {
        id: data.id,
        code: data.code,
        phase: data.phase,
        hostUserId: data.host_user_id,
        settings: normalizeRoomSettings(data.settings),
        playlistId: data.playlist_id,
        playlistTitle: data.playlist?.title ?? null,
      };
    },

    async loadPlayers(roomId) {
      const rows = check(
        await db
          .from('game_players')
          .select('id, user_id, display_name, is_ready, profiles(avatar_color, is_guest)')
          .eq('room_id', roomId)
          .eq('status', 'active')
          .order('joined_at'),
        'load players',
      ) as unknown as { id: string; user_id: string; display_name: string; is_ready: boolean; profiles: { avatar_color: number; is_guest: boolean } | null }[];
      return rows.map(
        (r): PlayerRecord => ({
          id: r.id,
          userId: r.user_id,
          name: r.display_name,
          avatarColor: r.profiles?.avatar_color ?? 0,
          isReady: r.is_ready,
          isGuest: r.profiles?.is_guest ?? true,
        }),
      );
    },

    async loadSongPool(playlistId) {
      // Supabase returns at most 1,000 rows per request, so a big playlist loads page by page
      // (ordered by id, so pages never overlap or skip).
      const rows: unknown[] = [];
      for (let from = 0; ; from += POOL_PAGE) {
        const page = check(
          await db
            .from('playlist_tracks')
            .select(
              'song:songs(id, title, artist, album, artwork_url, genre, release_year, aliases, audio_matches(provider, provider_track_id, storefront, preview_url, status))',
            )
            .eq('playlist_id', playlistId)
            .eq('status', 'playable')
            .order('id')
            .range(from, from + POOL_PAGE - 1),
          'load songs',
        ) as unknown[];
        rows.push(...page);
        if (page.length < POOL_PAGE || rows.length >= MAX_POOL) break;
      }
      const songs = rows as {
        song: {
          id: string;
          title: string;
          artist: string;
          album: string | null;
          artwork_url: string | null;
          genre: string | null;
          release_year: number | null;
          aliases: string[];
          audio_matches: { provider: string; provider_track_id: string; storefront: string | null; preview_url: string | null; status: string }[];
        } | null;
      }[];
      const pool: PoolSong[] = [];
      for (const { song } of songs) {
        if (!song) continue;
        const match = song.audio_matches.find((m) => m.status === 'accepted');
        pool.push({
          id: song.id,
          title: song.title,
          artist: song.artist,
          album: song.album,
          artworkUrl: song.artwork_url,
          genre: song.genre,
          releaseYear: song.release_year,
          aliases: song.aliases,
          audio: match ? { provider: match.provider, trackId: match.provider_track_id, storefront: match.storefront, previewUrl: match.preview_url } : null,
        });
      }
      return pool;
    },

    async resolveAudio(songs) {
      const out = new Map<string, ResolvedAudio>();
      // Uploaded audio would carry its own stable URL; store-preview links are always looked up fresh.
      for (const s of songs) if (s.audio?.provider === 'upload' && s.audio.previewUrl) out.set(s.id, { url: s.audio.previewUrl, artworkUrl: null });
      for (const [id, audio] of await resolveItunesPreviews(songs)) out.set(id, audio);
      return out;
    },

    async beginGame(room) {
      const game = check(
        await db
          .from('games')
          .insert({ room_id: room.id, playlist_id: room.playlistId, playlist_title: room.playlistTitle, mode: room.settings.mode, settings: room.settings })
          .select('id')
          .single(),
        'create game',
      ) as { id: string };
      check(await db.from('game_rooms').update({ phase: 'playing' }).eq('id', room.id), 'mark room playing');
      return game.id;
    },

    async saveRound(gameId, round: PreparedRound, number, startsAt, endsAt, answers: SavedAnswer[]) {
      const row = check(
        await db
          .from('game_rounds')
          .insert({ game_id: gameId, number, song_id: round.songId, audio_provider: round.audioProvider, starts_at: iso(startsAt), ends_at: iso(endsAt) })
          .select('id')
          .single(),
        'save round',
      ) as { id: string };
      if (!answers.length) return;
      check(
        await db.from('player_answers').insert(
          answers.map((a) => ({
            round_id: row.id,
            player_id: a.playerId,
            choice: a.choice ?? null,
            guess: a.guess ?? null,
            correct: a.correct,
            elapsed_ms: a.elapsedMs,
            points: a.points,
          })),
        ),
        'save answers',
      );
    },

    async finishGame(gameId, roomId, results: FinalResult[]) {
      if (results.length) {
        check(
          await db.from('game_results').insert(
            results.map((r) => ({
              game_id: gameId,
              player_id: r.playerId,
              user_id: r.userId,
              display_name: r.name,
              final_score: r.score,
              rank: r.rank,
              won: r.won,
              correct_answers: r.correct,
              answers: r.answers,
              total_correct_ms: r.totalCorrectMs,
              best_streak: r.bestStreak,
            })),
          ),
          'save results',
        );
      }
      const winner = results.find((r) => r.won && r.rank === 1) ?? null;
      check(
        await db.from('games').update({ status: 'finished', finished_at: new Date().toISOString(), winner_player_id: winner?.playerId ?? null }).eq('id', gameId),
        'finish game',
      );
      check(await db.rpc('record_game_stats', { p_game_id: gameId }), 'record stats');
      check(await db.from('game_rooms').update({ phase: 'finished' }).eq('id', roomId).neq('phase', 'closed'), 'mark room finished');
    },

    async abandonGame(gameId) {
      check(await db.from('games').update({ status: 'abandoned', finished_at: new Date().toISOString() }).eq('id', gameId).eq('status', 'running'), 'abandon game');
    },

    async resetRoom(roomId, hostUserId) {
      check(await db.from('game_rooms').update({ phase: 'lobby' }).eq('id', roomId).neq('phase', 'closed'), 'reset room');
      check(await db.from('game_players').update({ is_ready: false }).eq('room_id', roomId).neq('user_id', hostUserId), 'reset ready');
      check(await db.from('game_snapshots').delete().eq('room_id', roomId), 'clear snapshot');
    },

    async saveSnapshot(roomId, state: EngineState | null) {
      if (!state) {
        check(await db.from('game_snapshots').delete().eq('room_id', roomId), 'clear snapshot');
        return;
      }
      check(await db.from('game_snapshots').upsert({ room_id: roomId, state, updated_at: new Date().toISOString() }), 'save snapshot');
    },

    async loadSnapshot(roomId) {
      const row = check(await db.from('game_snapshots').select('state').eq('room_id', roomId).maybeSingle(), 'load snapshot') as { state: EngineState } | null;
      return row?.state?.version === 1 ? row.state : null;
    },

    async listSnapshots() {
      const rows = check(
        await db.from('game_snapshots').select('state, room:game_rooms!inner(phase)').neq('room.phase', 'closed'),
        'list snapshots',
      ) as unknown as { state: EngineState }[];
      return rows.map((r) => r.state).filter((s) => s?.version === 1);
    },
  };
}
