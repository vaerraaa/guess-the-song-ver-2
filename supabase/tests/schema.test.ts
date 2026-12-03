// Runs every migration against an in-memory Postgres (PGlite) with a minimal stand-in for
// Supabase's auth schema and roles, then checks the row-level security rules from each role's view.
//   npm run test:db
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';

const MIGRATIONS = new URL('../migrations/', import.meta.url);

// Just enough of Supabase for the migrations to run: roles, auth.users, auth.uid()/jwt(), realtime publication.
const SUPABASE_STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  grant usage on schema auth to anon, authenticated, service_role;
  create table auth.users (
    id uuid primary key,
    email text,
    raw_user_meta_data jsonb default '{}'::jsonb,
    is_anonymous boolean not null default false
  );
  create function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
  $$;
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(auth.jwt() ->> 'sub', '')::uuid
  $$;
  grant execute on function auth.jwt(), auth.uid() to anon, authenticated, service_role;
  create publication supabase_realtime;
`;

const ALICE = '00000000-0000-0000-0000-00000000000a';
const BOB = '00000000-0000-0000-0000-00000000000b';
const GUEST = '00000000-0000-0000-0000-00000000000c';

let db: PGlite;

/** Run SQL as a role, the way PostgREST does: SET ROLE plus the JWT claims. */
async function as<T = Record<string, unknown>>(who: 'anon' | typeof ALICE | typeof BOB | typeof GUEST, sql: string, params: unknown[] = []) {
  const role = who === 'anon' ? 'anon' : 'authenticated';
  const claims = who === 'anon' ? { role } : { sub: who, role, is_anonymous: who === GUEST };
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
    await tx.query(`set local role ${role}`);
    return tx.query<T>(sql, params);
  });
}

async function fails(promise: Promise<unknown>) {
  await expect(promise).rejects.toThrow();
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_STUB);
  for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(new URL(file, MIGRATIONS), 'utf8'));
  }
  await db.query(`insert into auth.users (id, raw_user_meta_data) values ($1, '{"username":"alice"}'), ($2, '{"username":"Alice"}')`, [ALICE, BOB]);
  await db.query(`insert into auth.users (id, is_anonymous) values ($1, true)`, [GUEST]);
}, 60_000);

describe('migrations', () => {
  it('create profiles on sign-up without failing on a taken username', async () => {
    const { rows } = await db.query<{ id: string; username: string; is_guest: boolean }>(`select id, username, is_guest from public.profiles order by id`);
    expect(rows[0]).toMatchObject({ id: ALICE, username: 'alice', is_guest: false });
    expect(rows[1]?.username).toMatch(/^Alice_\d{5}$/); // case-insensitive clash got a suffix
    expect(rows[2]).toMatchObject({ is_guest: true });
    expect(rows[2]?.username).toMatch(/^player_\d{5}$/); // anonymous players get a numbered nickname
  });

  it('seed 15 built-in public playlists with playable tracks', async () => {
    const { rows } = await as<{ title: string; track_count: number; playable_count: number }>(
      'anon',
      `select title, track_count, playable_count from public.playlist_summaries where source_provider = 'builtin' order by title`,
    );
    expect(rows).toHaveLength(15);
    const mix = rows.find((r) => r.title === 'Global Mix');
    expect(mix?.track_count).toBe(310);
    expect(mix?.playable_count).toBe(298);
  });

  it('let the server (service_role) write the tables users cannot', async () => {
    // Supabase no longer grants this on its own; the admin client depends on the migration.
    await db.transaction(async (tx) => {
      await tx.query(`set local role service_role`);
      const { rows } = await tx.query<{ id: string }>(
        `insert into public.songs (norm_key, title, artist) values ('probe|probe', 'Probe', 'Probe') returning id`,
      );
      await tx.query(`select count(*) from public.game_rooms`);
      await tx.query(`select count(*) from public.playlist_summaries`);
      await tx.query(`delete from public.songs where id = $1`, [rows[0]!.id]);
    });
  });

  it('mark a guest as a full account when they sign up', async () => {
    const extra = '00000000-0000-0000-0000-0000000000ee';
    await db.query(`insert into auth.users (id, is_anonymous) values ($1, true)`, [extra]);
    await db.query(`update auth.users set is_anonymous = false where id = $1`, [extra]);
    const { rows } = await db.query<{ is_guest: boolean }>(`select is_guest from public.profiles where id = $1`, [extra]);
    expect(rows[0]?.is_guest).toBe(false);
  });
});

describe('row-level security', () => {
  let alicePlaylist = '';

  it('lets members create and manage their own playlists', async () => {
    const { rows } = await as<{ id: string }>(ALICE, `insert into public.playlists (owner_id, title) values ($1, 'Road trip') returning id`, [ALICE]);
    alicePlaylist = rows[0]!.id;
    await as(ALICE, `update public.playlists set title = 'Road trip 2' where id = $1`, [alicePlaylist]);
    const check = await db.query<{ title: string }>(`select title from public.playlists where id = $1`, [alicePlaylist]);
    expect(check.rows[0]?.title).toBe('Road trip 2');
  });

  it('stops users creating playlists for someone else, or as built-in', async () => {
    await fails(as(BOB, `insert into public.playlists (owner_id, title) values ($1, 'Fake') returning id`, [ALICE]));
    await fails(as(ALICE, `insert into public.playlists (owner_id, title, source_provider) values ($1, 'X', 'builtin')`, [ALICE]));
  });

  it('lets anonymous (no sign-in) players own playlists, but only their own', async () => {
    const { rows } = await as<{ id: string }>(GUEST, `insert into public.playlists (owner_id, title) values ($1, 'Browser list') returning id`, [GUEST]);
    expect(rows).toHaveLength(1);
    await fails(as(GUEST, `insert into public.playlists (owner_id, title) values ($1, 'Not mine')`, [ALICE]));
    expect((await as(ALICE, `update public.playlists set title = 'Hijacked' where id = $1 returning id`, [rows[0]!.id])).rows).toHaveLength(0);
  });

  it('hides private playlists from other users and visitors', async () => {
    expect((await as(BOB, `select id from public.playlists where id = $1`, [alicePlaylist])).rows).toHaveLength(0);
    expect((await as('anon', `select id from public.playlists where id = $1`, [alicePlaylist])).rows).toHaveLength(0);
    const bobUpdate = await as(BOB, `update public.playlists set title = 'Hacked' where id = $1 returning id`, [alicePlaylist]);
    expect(bobUpdate.rows).toHaveLength(0);
    const bobDelete = await as(BOB, `delete from public.playlists where id = $1 returning id`, [alicePlaylist]);
    expect(bobDelete.rows).toHaveLength(0);
  });

  it('shows unlisted playlists to anyone with the id', async () => {
    await as(ALICE, `update public.playlists set visibility = 'unlisted' where id = $1`, [alicePlaylist]);
    expect((await as(BOB, `select id from public.playlists where id = $1`, [alicePlaylist])).rows).toHaveLength(1);
  });

  it('keeps songs, matches and track statuses server-only', async () => {
    await fails(as(ALICE, `insert into public.songs (norm_key, title, artist) values ('x|y', 'X', 'Y')`));
    await fails(as(ALICE, `insert into public.audio_matches (song_id, provider, provider_track_id) select id, 'itunes', '1' from public.songs limit 1`));
    await fails(as(ALICE, `insert into public.playlist_tracks (playlist_id, song_id) select $1, id from public.songs limit 1`, [alicePlaylist]));
    // The service role adds a track; the owner may reorder it but not mark it playable.
    await db.query(`insert into public.playlist_tracks (playlist_id, song_id) select $1, id from public.songs limit 1`, [alicePlaylist]);
    await as(ALICE, `update public.playlist_tracks set position = 5 where playlist_id = $1`, [alicePlaylist]);
    await fails(as(ALICE, `update public.playlist_tracks set status = 'playable' where playlist_id = $1`, [alicePlaylist]));
  });

  it('stops anyone editing stats or another user’s profile', async () => {
    await fails(as(ALICE, `insert into public.player_stats (user_id, games_won) values ($1, 999)`, [ALICE]));
    await fails(as(ALICE, `update public.player_stats set games_won = 999`));
    await fails(as(ALICE, `update public.profiles set is_guest = true where id = $1`, [ALICE]));
    const other = await as(ALICE, `update public.profiles set username = 'pwned' where id = $1 returning id`, [BOB]);
    expect(other.rows).toHaveLength(0);
    await as(ALICE, `update public.profiles set username = 'alice_2' where id = $1`, [ALICE]);
  });

  it('shows rooms and players only to people in the room, and keeps room writes server-only', async () => {
    const { rows } = await db.query<{ id: string }>(
      `insert into public.game_rooms (code, host_user_id, settings) values ('ABCDE', $1, '{}') returning id`,
      [ALICE],
    );
    const room = rows[0]!.id;
    await db.query(`insert into public.game_players (room_id, user_id, display_name) values ($1, $2, 'alice')`, [room, ALICE]);
    expect((await as(ALICE, `select id from public.game_players where room_id = $1`, [room])).rows).toHaveLength(1);
    expect((await as(BOB, `select id from public.game_players where room_id = $1`, [room])).rows).toHaveLength(0);
    expect((await as(BOB, `select id from public.game_rooms where id = $1`, [room])).rows).toHaveLength(0);
    await fails(as(BOB, `insert into public.game_players (room_id, user_id, display_name) values ($1, $2, 'bob')`, [room, BOB]));
    await fails(as(ALICE, `update public.game_rooms set phase = 'finished' where id = $1`, [room]));
  });

  it('allows only one open room per code', async () => {
    await fails(db.query(`insert into public.game_rooms (code, host_user_id, settings) values ('ABCDE', $1, '{}')`, [BOB]));
    await db.query(`update public.game_rooms set phase = 'closed' where code = 'ABCDE'`);
    await db.query(`insert into public.game_rooms (code, host_user_id, settings) values ('ABCDE', $1, '{}')`, [BOB]);
  });

  it('lets users send and accept friend requests, but not accept their own', async () => {
    await as(ALICE, `insert into public.friendships (requester_id, addressee_id) values ($1, $2)`, [ALICE, BOB]);
    const self = await as(ALICE, `update public.friendships set status = 'accepted' where requester_id = $1 returning status`, [ALICE]);
    expect(self.rows).toHaveLength(0);
    const accepted = await as(BOB, `update public.friendships set status = 'accepted' where requester_id = $1 returning status`, [ALICE]);
    expect(accepted.rows).toHaveLength(1);
    await as(GUEST, `insert into public.friendships (requester_id, addressee_id) values ($1, $2)`, [GUEST, ALICE]);
    await fails(as(GUEST, `insert into public.friendships (requester_id, addressee_id) values ($1, $2)`, [BOB, ALICE]));
  });

  it('serves the public leaderboard, anonymous players included', async () => {
    await db.query(`insert into public.player_stats (user_id, games_played, games_won, answers, correct_answers, total_correct_ms) values ($1, 4, 1, 40, 30, 90000), ($2, 1, 1, 10, 10, 10000)`, [ALICE, GUEST]);
    const { rows } = await as<{ user_id: string; username: string; win_pct: string; accuracy_pct: string; avg_response_ms: number }>('anon', `select user_id, username, win_pct, accuracy_pct, avg_response_ms from public.leaderboard`);
    expect(rows).toHaveLength(2);
    const alice = rows.find((r) => r.user_id === ALICE);
    expect(alice).toMatchObject({ username: 'alice_2', avg_response_ms: 3000 });
    expect(Number(alice?.win_pct)).toBe(25);
    expect(Number(alice?.accuracy_pct)).toBe(75);
  });
});

describe('game engine storage', () => {
  it('keeps live game snapshots (which hold the answers) away from every user role', async () => {
    await fails(as(ALICE, `select * from public.game_snapshots`));
    await fails(as('anon', `select * from public.game_snapshots`));
    await fails(as(ALICE, `insert into public.game_snapshots (room_id, state) values (gen_random_uuid(), '{}')`));
  });

  it('only lets the server record stats, and adds each game on top of the totals', async () => {
    await fails(as(ALICE, `select public.record_game_stats(gen_random_uuid())`));
    // Earlier tests may have written stats rows already: compare before and after.
    const statsOf = async () => {
      const { rows } = await db.query<{ user_id: string; games_played: number; games_won: number; total_points: string; best_score: number }>(
        `select user_id, games_played, games_won, total_points, best_score from public.player_stats`,
      );
      return Object.fromEntries(rows.map(({ user_id, total_points, ...r }) => [user_id, { ...r, total_points: Number(total_points) }]));
    };
    const before = await statsOf();

    const room = await db.query<{ id: string }>(
      `insert into public.game_rooms (code, host_user_id, settings) values ('STATS', $1, '{}') returning id`,
      [ALICE],
    );
    const roomId = room.rows[0]!.id;
    const players = await db.query<{ id: string; user_id: string }>(
      `insert into public.game_players (room_id, user_id, display_name) values ($1, $2, 'Alice'), ($1, $3, 'Guest') returning id, user_id`,
      [roomId, ALICE, GUEST],
    );
    const pid = (u: string) => players.rows.find((p) => p.user_id === u)!.id;

    for (const [score, won] of [
      [500, true],
      [300, false],
    ] as const) {
      const game = await db.query<{ id: string }>(`insert into public.games (room_id, mode, settings) values ($1, 'classic', '{}') returning id`, [roomId]);
      const gameId = game.rows[0]!.id;
      await db.query(
        `insert into public.game_results (game_id, player_id, user_id, display_name, final_score, rank, won, correct_answers, answers, best_streak)
         values ($1, $2, $3, 'Alice', $5, 1, $6, 4, 5, 3), ($1, $4, $7, 'Guest', 100, 2, false, 1, 5, 1)`,
        [gameId, pid(ALICE), ALICE, pid(GUEST), score, won, GUEST],
      );
      await db.transaction(async (tx) => {
        await tx.query(`set local role service_role`);
        await tx.query(`select public.record_game_stats($1)`, [gameId]);
      });
    }

    const after = await statsOf();
    expect(after[ALICE]).toEqual({
      games_played: (before[ALICE]?.games_played ?? 0) + 2,
      games_won: (before[ALICE]?.games_won ?? 0) + 1,
      total_points: (before[ALICE]?.total_points ?? 0) + 800,
      best_score: Math.max(before[ALICE]?.best_score ?? 0, 500),
    });
    // Anonymous players earn stats too (there are no accounts any more).
    expect(after[GUEST]?.games_played).toBe((before[GUEST]?.games_played ?? 0) + 2);
    expect(after[GUEST]?.total_points).toBe((before[GUEST]?.total_points ?? 0) + 200);
  });
});

describe('matching queue', () => {
  async function asServer<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
    return db.transaction(async (tx) => {
      await tx.query(`set local role service_role`);
      return tx.query<T>(sql, params);
    });
  }

  it('queues one job per playlist, hands it to one worker, and only closes it when nothing is pending', async () => {
    const pl = (await db.query<{ id: string }>(`insert into public.playlists (owner_id, title, source_provider) values ($1, 'Imported', 'spotify') returning id`, [ALICE])).rows[0]!.id;
    const song = (await db.query<{ id: string }>(`insert into public.songs (norm_key, title, artist) values ('queue test|band', 'Queue test', 'Band') returning id`)).rows[0]!.id;
    const track = (await db.query<{ id: string }>(`insert into public.playlist_tracks (playlist_id, song_id, swappable) values ($1, $2, true) returning id`, [pl, song])).rows[0]!.id;

    await asServer(`select public.enqueue_match_job($1)`, [pl]);
    await asServer(`select public.enqueue_match_job($1)`, [pl]); // no second job
    const jobs = await db.query<{ id: string; total: number }>(`select id, total from public.background_jobs where playlist_id = $1`, [pl]);
    expect(jobs.rows).toHaveLength(1);
    expect(jobs.rows[0]!.total).toBe(1);

    const claimed = await asServer<{ id: string; status: string; attempts: number }>(`select * from public.claim_match_job(60)`);
    expect(claimed.rows[0]).toMatchObject({ id: jobs.rows[0]!.id, status: 'running', attempts: 1 });
    expect((await asServer(`select * from public.claim_match_job(60)`)).rows.filter((r) => (r as { id: string }).id === jobs.rows[0]!.id)).toHaveLength(0); // locked

    // A worker that died mid-track: its lock runs out, the job is claimed again and the track resets.
    await db.query(`update public.playlist_tracks set status = 'searching' where id = $1`, [track]);
    await db.query(`update public.background_jobs set locked_until = now() - interval '1 second' where id = $1`, [jobs.rows[0]!.id]);
    const again = await asServer<{ attempts: number }>(`select * from public.claim_match_job(60)`);
    expect(again.rows[0]!.attempts).toBe(2);
    expect((await db.query<{ status: string }>(`select status from public.playlist_tracks where id = $1`, [track])).rows[0]!.status).toBe('pending');

    expect((await asServer<{ f: boolean }>(`select public.finish_match_job($1) as f`, [jobs.rows[0]!.id])).rows[0]!.f).toBe(false);
    await db.query(`update public.playlist_tracks set status = 'unavailable' where id = $1`, [track]);
    expect((await asServer<{ f: boolean }>(`select public.finish_match_job($1) as f`, [jobs.rows[0]!.id])).rows[0]!.f).toBe(true);
    expect((await db.query<{ status: string }>(`select status from public.background_jobs where id = $1`, [jobs.rows[0]!.id])).rows[0]!.status).toBe('done');

    // The safety net queues a playlist whose pending songs have no job.
    await db.query(`update public.playlist_tracks set status = 'pending', updated_at = now() - interval '5 minutes' where id = $1`, [track]);
    await db.query(`alter table public.playlist_tracks disable trigger playlist_tracks_updated_at`);
    await db.query(`update public.playlist_tracks set updated_at = now() - interval '5 minutes' where id = $1`, [track]);
    await db.query(`alter table public.playlist_tracks enable trigger playlist_tracks_updated_at`);
    expect((await asServer<{ n: number }>(`select public.enqueue_stale_matches() as n`)).rows[0]!.n).toBeGreaterThanOrEqual(1);
    expect((await db.query(`select 1 from public.background_jobs where playlist_id = $1 and status = 'queued'`, [pl])).rows).toHaveLength(1);
  });

  it('keeps the queue functions away from users', async () => {
    await fails(as(ALICE, `select * from public.claim_match_job(60)`));
    await fails(as(ALICE, `select public.enqueue_stale_matches()`));
    await fails(as('anon', `select public.enqueue_match_job(gen_random_uuid())`));
    await fails(as(ALICE, `update public.playlist_tracks set swappable = false`));
  });
});

describe('browser helpers', () => {
  async function asServer<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
    return db.transaction(async (tx) => {
      await tx.query(`set local role service_role`);
      return tx.query<T>(sql, params);
    });
  }
  type Claimed = { track_id: string; song_id: string; title: string; rejected: string[] };
  const claim = (pl: string, user: string, limit = 5) => asServer<Claimed>(`select * from public.claim_helper_tracks($1, $2, $3, 120)`, [pl, user, limit]);

  let pl = '';
  const tracks: string[] = [];
  const songs: string[] = [];

  beforeAll(async () => {
    pl = (await db.query<{ id: string }>(`insert into public.playlists (owner_id, title, source_provider) values ($1, 'Helped', 'csv') returning id`, [ALICE])).rows[0]!.id;
    for (let i = 0; i < 14; i++) {
      const song = (await db.query<{ id: string }>(`insert into public.songs (norm_key, title, artist) values ($1, $2, 'Helper Band') returning id`, [`helper ${i}|helper band`, `Helper ${i}`])).rows[0]!.id;
      songs.push(song);
      tracks.push((await db.query<{ id: string }>(`insert into public.playlist_tracks (playlist_id, song_id, position) values ($1, $2, $3) returning id`, [pl, song, i])).rows[0]!.id);
    }
    // One "A - B" line the server must handle, and one song the owner already turned a match down for.
    await db.query(`update public.playlist_tracks set swappable = true where id = $1`, [tracks[13]]);
    await db.query(`insert into public.audio_matches (song_id, provider, provider_track_id, status) values ($1, 'itunes', '999', 'rejected')`, [songs[0]]);
  });

  it('lends pending songs only to the owner, in order, with what they rejected', async () => {
    expect((await claim(pl, BOB)).rows).toHaveLength(0);
    const first = await claim(pl, ALICE);
    expect(first.rows.map((r) => r.track_id)).toEqual(tracks.slice(0, 5));
    expect(first.rows[0]).toMatchObject({ song_id: songs[0], title: 'Helper 0', rejected: ['999'] });
    expect(first.rows[1]!.rejected).toEqual([]);
    // Leased songs aren't lent twice.
    expect((await claim(pl, ALICE)).rows.map((r) => r.track_id)).toEqual(tracks.slice(5, 10));
  });

  it('caps how many songs one player holds, and skips "A - B" lines', async () => {
    expect((await claim(pl, ALICE)).rows).toHaveLength(0); // already holding 10
    await asServer(`select public.release_helper_tracks($1, $2, false)`, [ALICE, tracks.slice(5, 10)]);
    const rest = await claim(pl, ALICE, 10);
    expect(rest.rows.map((r) => r.track_id)).toEqual([...tracks.slice(5, 10)]); // 5 free slots
    await asServer(`select public.release_helper_tracks($1, $2, false)`, [ALICE, tracks.slice(5, 10)]);
    const more = await claim(pl, ALICE, 10);
    expect(more.rows.map((r) => r.track_id)).not.toContain(tracks[13]);
  });

  it('reports only live leases of the owner, and hands expired ones back', async () => {
    const leased = await asServer<{ id: string; song: { title: string } }>(`select * from public.helper_leased_tracks($1, $2)`, [ALICE, [tracks[0], tracks[1]]]);
    expect(leased.rows.map((r) => r.id).sort()).toEqual([tracks[0], tracks[1]].sort());
    expect(leased.rows.find((r) => r.id === tracks[0])!.song.title).toBe('Helper 0');
    expect((await asServer(`select * from public.helper_leased_tracks($1, $2)`, [BOB, [tracks[0]]])).rows).toHaveLength(0);

    await db.query(`update public.playlist_tracks set helper_until = now() - interval '1 second' where id = $1`, [tracks[0]]);
    expect((await asServer(`select * from public.helper_leased_tracks($1, $2)`, [ALICE, [tracks[0]]])).rows).toHaveLength(0);
    // Not pending any more (the server took it, or it was matched): not the browser's to report.
    await db.query(`update public.playlist_tracks set status = 'searching' where id = $1`, [tracks[1]]);
    expect((await asServer(`select * from public.helper_leased_tracks($1, $2)`, [ALICE, [tracks[1]]])).rows).toHaveLength(0);
    await db.query(`update public.playlist_tracks set status = 'pending' where id = $1`, [tracks[1]]);

    // The expired lease can be claimed again; a song a browser already tried cannot.
    await asServer(`select public.release_helper_tracks($1, $2, true)`, [ALICE, [tracks[2]]]);
    await asServer(`select public.release_helper_tracks($1, $2, false)`, [ALICE, tracks]);
    const again = await claim(pl, ALICE);
    expect(again.rows.map((r) => r.track_id)).toContain(tracks[0]);
    expect(again.rows.map((r) => r.track_id)).not.toContain(tracks[2]);
    await asServer(`select public.release_helper_tracks($1, $2, false)`, [ALICE, tracks]);
  });

  it('keeps a job open, but locked, while only borrowed songs are left', async () => {
    await db.query(`update public.playlist_tracks set status = 'unavailable' where playlist_id = $1 and id <> $2`, [pl, tracks[3]]);
    await asServer(`select public.enqueue_match_job($1)`, [pl]);
    const job = (await db.query<{ id: string }>(`select id from public.background_jobs where playlist_id = $1 and status = 'queued'`, [pl])).rows[0]!.id;
    expect((await claim(pl, ALICE)).rows.map((r) => r.track_id)).toEqual([tracks[3]]);

    expect((await asServer<{ f: boolean }>(`select public.finish_match_job($1) as f`, [job])).rows[0]!.f).toBe(false);
    const locked = await db.query<{ ahead: boolean }>(`select locked_until > now() + interval '60 seconds' as ahead from public.background_jobs where id = $1`, [job]);
    expect(locked.rows[0]!.ahead).toBe(true);

    await db.query(`update public.playlist_tracks set status = 'playable' where id = $1`, [tracks[3]]);
    expect((await asServer<{ f: boolean }>(`select public.finish_match_job($1) as f`, [job])).rows[0]!.f).toBe(true);
  });

  it('keeps all of it away from browsers', async () => {
    await fails(as(ALICE, `select * from public.claim_helper_tracks($1, $2, 5, 120)`, [pl, ALICE]));
    await fails(as(ALICE, `select * from public.helper_leased_tracks($1, $2)`, [ALICE, tracks]));
    await fails(as(ALICE, `select public.release_helper_tracks($1, $2, false)`, [ALICE, tracks]));
    await fails(as('anon', `select * from public.claim_helper_tracks($1, $2, 5, 120)`, [pl, ALICE]));
    await fails(as(ALICE, `select public.finish_match_job(gen_random_uuid())`));
    // Owners can't lease, mark, match or change the status of their own tracks.
    await fails(as(ALICE, `update public.playlist_tracks set helper_id = $1, helper_until = now() + interval '1 hour' where playlist_id = $2`, [ALICE, pl]));
    await fails(as(ALICE, `update public.playlist_tracks set helper_checked = true where playlist_id = $1`, [pl]));
    await fails(as(ALICE, `update public.playlist_tracks set status = 'playable' where playlist_id = $1`, [pl]));
    await fails(as(ALICE, `insert into public.audio_matches (song_id, provider, provider_track_id, status) values ($1, 'itunes', '1', 'accepted')`, [songs[1]]));
    await fails(as(ALICE, `update public.audio_matches set status = 'accepted' where song_id = $1`, [songs[0]]));
  });
});
