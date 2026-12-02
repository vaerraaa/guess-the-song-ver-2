-- Guess the Song v2: initial schema.
--
-- Who writes what:
--   • Users write their own profile fields, playlists (metadata), track order/removal and friendships,
--     all guarded by row-level security (RLS) below.
--   • Everything that decides a game or a match (songs, audio matches, jobs, rooms, rounds, answers,
--     results, stats) is written only by our server code using the secret key, which bypasses RLS.
--     Clients can read what they're allowed to see but can never write those tables directly.

-- ── Helpers ─────────────────────────────────────────────────────────────────────────────────────

create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- True for anonymous (guest) sessions. Guests may join games but not own playlists or host rooms.
create or replace function public.is_guest() returns boolean
language sql stable as $$
  select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false);
$$;

-- ── Profiles ────────────────────────────────────────────────────────────────────────────────────

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null check (username ~ '^[A-Za-z0-9_]{3,20}$'),
  avatar_url text check (avatar_url is null or avatar_url ~ '^https://'),
  avatar_color smallint not null default 0 check (avatar_color between 0 and 11),
  is_guest boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index profiles_username_key on public.profiles (lower(username));
create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

-- Create a profile for every new auth user. Uses the requested username if it's valid and free,
-- otherwise a generated one, so sign-up never fails on a name clash.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  wanted text := new.raw_user_meta_data ->> 'username';
  candidate text;
  guest boolean := coalesce(new.is_anonymous, false);
  tries int := 0;
begin
  if wanted is null or wanted !~ '^[A-Za-z0-9_]{3,20}$' then
    wanted := case when guest then 'guest' else 'player' end;
  end if;
  candidate := wanted;
  while exists (select 1 from public.profiles p where lower(p.username) = lower(candidate)) loop
    tries := tries + 1;
    candidate := left(wanted, 14) || '_' || lpad((floor(random() * 100000))::int::text, 5, '0');
    if tries > 20 then
      candidate := 'player_' || left(replace(new.id::text, '-', ''), 12);
      exit;
    end if;
  end loop;
  insert into public.profiles (id, username, is_guest, avatar_color)
  values (new.id, candidate, guest, floor(random() * 12)::smallint);
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- A guest who later signs up keeps their profile; mark it as a full account.
create or replace function public.handle_user_upgraded() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(old.is_anonymous, false) and not coalesce(new.is_anonymous, false) then
    update public.profiles set is_guest = false where id = new.id;
  end if;
  return new;
end;
$$;

create trigger on_auth_user_upgraded after update of is_anonymous on auth.users
  for each row execute function public.handle_user_upgraded();

-- ── Songs and audio ────────────────────────────────────────────────────────────────────────────

-- One row per real-world song, shared by every playlist that contains it.
create table public.songs (
  id uuid primary key default gen_random_uuid(),
  -- normalised "core title|main artist" (packages/core songKey) used to reuse records
  norm_key text not null unique check (length(norm_key) between 2 and 420),
  title text not null check (length(title) between 1 and 200),
  artist text not null check (length(artist) between 1 and 200),
  album text check (length(album) <= 200),
  artwork_url text check (artwork_url is null or artwork_url ~ '^https://'),
  duration_ms integer check (duration_ms > 0),
  release_year smallint check (release_year between 1900 and 2100),
  genre text check (length(genre) <= 60),
  isrc text check (isrc ~ '^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$'),
  aliases text[] not null default '{}' check (cardinality(aliases) <= 10),
  created_at timestamptz not null default now()
);
create index songs_isrc_idx on public.songs (isrc) where isrc is not null;

-- Ids a song has on other services (metadata only), for exact re-matching.
create table public.song_external_ids (
  provider text not null check (provider in ('itunes', 'deezer', 'youtube', 'spotify', 'apple_music', 'isrc')),
  external_id text not null check (length(external_id) between 1 and 100),
  song_id uuid not null references public.songs (id) on delete cascade,
  url text check (url is null or url ~ '^https://'),
  primary key (provider, external_id)
);
create index song_external_ids_song_idx on public.song_external_ids (song_id);

-- Authorised playable audio for a song. At most one accepted match per song; this table is
-- also the global match cache, so a song matched once is never searched again.
create table public.audio_matches (
  id uuid primary key default gen_random_uuid(),
  song_id uuid not null references public.songs (id) on delete cascade,
  provider text not null check (provider in ('itunes', 'deezer', 'upload')),
  provider_track_id text not null check (length(provider_track_id) between 1 and 200),
  storefront text check (storefront ~ '^[A-Z]{2}$'),
  -- Some providers' preview links expire; the server refreshes them from provider_track_id at play time.
  preview_url text check (preview_url is null or preview_url ~ '^https://'),
  status text not null default 'candidate' check (status in ('accepted', 'candidate', 'rejected')),
  score real check (score between 0 and 1),
  matched_title text check (length(matched_title) <= 200),
  matched_artist text check (length(matched_artist) <= 200),
  reason text check (length(reason) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (song_id, provider, provider_track_id)
);
create unique index audio_matches_one_accepted on public.audio_matches (song_id) where status = 'accepted';
create trigger audio_matches_updated_at before update on public.audio_matches
  for each row execute function public.set_updated_at();

-- ── Playlists ──────────────────────────────────────────────────────────────────────────────────

create table public.playlists (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references public.profiles (id) on delete cascade, -- null only for built-in playlists
  title text not null check (length(title) between 1 and 80),
  description text check (length(description) <= 300),
  source_provider text not null default 'manual'
    check (source_provider in ('manual', 'csv', 'paste', 'deezer', 'youtube', 'builtin')),
  source_url text check (source_url is null or source_url ~ '^https://'),
  tags text[] not null default '{}' check (cardinality(tags) <= 10),
  visibility text not null default 'private' check (visibility in ('private', 'unlisted', 'public')),
  artwork_url text check (artwork_url is null or artwork_url ~ '^https://'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (owner_id is not null or source_provider = 'builtin')
);
create index playlists_owner_idx on public.playlists (owner_id, updated_at desc);
create index playlists_tags_idx on public.playlists using gin (tags);
create trigger playlists_updated_at before update on public.playlists
  for each row execute function public.set_updated_at();

create table public.playlist_tracks (
  id uuid primary key default gen_random_uuid(),
  playlist_id uuid not null references public.playlists (id) on delete cascade,
  song_id uuid not null references public.songs (id) on delete restrict,
  position integer not null default 0,
  status text not null default 'pending'
    check (status in ('pending', 'searching', 'matched', 'playable', 'needs_review', 'unavailable', 'failed')),
  status_reason text check (length(status_reason) <= 300),
  added_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (playlist_id, song_id)
);
create index playlist_tracks_order_idx on public.playlist_tracks (playlist_id, position);
create index playlist_tracks_song_idx on public.playlist_tracks (song_id);
create index playlist_tracks_status_idx on public.playlist_tracks (playlist_id, status);
create trigger playlist_tracks_updated_at before update on public.playlist_tracks
  for each row execute function public.set_updated_at();

-- Touch the playlist when its tracks change, so "recently updated" sorting works.
create or replace function public.touch_playlist() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.playlists set updated_at = now() where id = coalesce(new.playlist_id, old.playlist_id);
  return null;
end;
$$;
create trigger playlist_tracks_touch after insert or delete on public.playlist_tracks
  for each row execute function public.touch_playlist();

-- Playlists with their track counts. security_invoker makes the view obey the caller's RLS.
create view public.playlist_summaries with (security_invoker = true) as
select
  p.*,
  count(t.id)::int as track_count,
  count(t.id) filter (where t.status = 'playable')::int as playable_count,
  count(t.id) filter (where t.status in ('pending', 'searching', 'matched'))::int as pending_count,
  count(t.id) filter (where t.status = 'needs_review')::int as review_count,
  count(t.id) filter (where t.status in ('unavailable', 'failed'))::int as unavailable_count
from public.playlists p
left join public.playlist_tracks t on t.playlist_id = p.id
group by p.id;

-- ── Background jobs (import matching) ──────────────────────────────────────────────────────────

create table public.background_jobs (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('match_playlist')),
  playlist_id uuid references public.playlists (id) on delete cascade,
  owner_id uuid references public.profiles (id) on delete cascade,
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed', 'cancelled')),
  total integer not null default 0,
  processed integer not null default 0,
  playable integer not null default 0,
  needs_review integer not null default 0,
  unavailable integer not null default 0,
  failed integer not null default 0,
  attempts integer not null default 0,
  locked_until timestamptz,
  last_error text check (length(last_error) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz
);
create index background_jobs_ready_idx on public.background_jobs (created_at) where status in ('queued', 'running');
create unique index background_jobs_one_active on public.background_jobs (playlist_id, kind) where status in ('queued', 'running');
create trigger background_jobs_updated_at before update on public.background_jobs
  for each row execute function public.set_updated_at();

-- ── Rooms and games ────────────────────────────────────────────────────────────────────────────

create table public.game_rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null check (code ~ '^[A-HJ-NP-Z]{5}$'),
  host_user_id uuid not null references public.profiles (id) on delete cascade,
  playlist_id uuid references public.playlists (id) on delete set null,
  settings jsonb not null,
  -- coarse phase; the game server keeps the fine-grained round state in `state`
  phase text not null default 'lobby' check (phase in ('lobby', 'playing', 'finished', 'closed')),
  state jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closed_at timestamptz
);
-- A code is unique among open rooms; closed rooms free their code.
create unique index game_rooms_open_code on public.game_rooms (code) where phase <> 'closed';
create index game_rooms_host_idx on public.game_rooms (host_user_id, created_at desc);
create trigger game_rooms_updated_at before update on public.game_rooms
  for each row execute function public.set_updated_at();

create table public.game_players (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.game_rooms (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  display_name text not null check (length(display_name) between 1 and 20),
  team smallint check (team between 1 and 4),
  is_ready boolean not null default false,
  status text not null default 'active' check (status in ('active', 'left', 'kicked')),
  joined_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (room_id, user_id)
);
create index game_players_user_idx on public.game_players (user_id, joined_at desc);
create trigger game_players_updated_at before update on public.game_players
  for each row execute function public.set_updated_at();

-- One finished or running game inside a room (a room can host several in a row).
create table public.games (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.game_rooms (id) on delete cascade,
  playlist_id uuid references public.playlists (id) on delete set null,
  playlist_title text,
  mode text not null,
  settings jsonb not null,
  status text not null default 'running' check (status in ('running', 'finished', 'abandoned')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  winner_player_id uuid references public.game_players (id) on delete set null,
  winning_team smallint
);
create index games_room_idx on public.games (room_id, started_at desc);

create table public.game_rounds (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games (id) on delete cascade,
  number smallint not null check (number > 0),
  song_id uuid not null references public.songs (id),
  audio_provider text,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  unique (game_id, number)
);

create table public.player_answers (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references public.game_rounds (id) on delete cascade,
  player_id uuid not null references public.game_players (id) on delete cascade,
  attempt smallint not null default 1 check (attempt between 1 and 20),
  choice smallint check (choice between 0 and 3),
  guess text check (length(guess) <= 120),
  correct boolean not null,
  elapsed_ms integer not null check (elapsed_ms >= 0),
  points integer not null default 0,
  submitted_at timestamptz not null default now(),
  unique (round_id, player_id, attempt)
);
create index player_answers_player_idx on public.player_answers (player_id);

create table public.game_results (
  game_id uuid not null references public.games (id) on delete cascade,
  player_id uuid not null references public.game_players (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  display_name text not null,
  team smallint,
  final_score integer not null default 0,
  rank smallint not null,
  won boolean not null default false,
  correct_answers integer not null default 0,
  answers integer not null default 0,
  total_correct_ms bigint not null default 0,
  best_streak integer not null default 0,
  primary key (game_id, player_id)
);
create index game_results_user_idx on public.game_results (user_id);

-- Lifetime totals, written only by the server when a game finishes.
create table public.player_stats (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  games_played integer not null default 0,
  games_won integer not null default 0,
  total_points bigint not null default 0,
  correct_answers integer not null default 0,
  answers integer not null default 0,
  total_correct_ms bigint not null default 0,
  best_score integer not null default 0,
  best_streak integer not null default 0,
  updated_at timestamptz not null default now()
);

create view public.leaderboard with (security_invoker = true) as
select
  s.user_id,
  p.username,
  p.avatar_url,
  p.avatar_color,
  s.games_played,
  s.games_won,
  s.total_points,
  s.best_score,
  s.best_streak,
  case when s.games_played > 0 then round(100.0 * s.games_won / s.games_played, 1) else 0 end as win_pct,
  case when s.answers > 0 then round(100.0 * s.correct_answers / s.answers, 1) else 0 end as accuracy_pct,
  case when s.correct_answers > 0 then (s.total_correct_ms / s.correct_answers)::int end as avg_response_ms
from public.player_stats s
join public.profiles p on p.id = s.user_id
where not p.is_guest;

create table public.friendships (
  requester_id uuid not null references public.profiles (id) on delete cascade,
  addressee_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (requester_id, addressee_id),
  check (requester_id <> addressee_id)
);
create index friendships_addressee_idx on public.friendships (addressee_id);

-- Room membership check used by RLS. security definer avoids RLS recursion on game_players.
create or replace function public.is_room_member(target_room uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.game_players gp
    where gp.room_id = target_room and gp.user_id = auth.uid() and gp.status <> 'kicked'
  ) or exists (
    select 1 from public.game_rooms r where r.id = target_room and r.host_user_id = auth.uid()
  );
$$;

create or replace function public.is_game_member(target_game uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.games g where g.id = target_game and public.is_room_member(g.room_id));
$$;

-- ── Privileges ─────────────────────────────────────────────────────────────────────────────────
-- Start from nothing, then grant exactly what each role needs. RLS then limits the rows.

revoke all on all tables in schema public from anon, authenticated;
grant usage on schema public to anon, authenticated;

grant select on public.profiles, public.songs, public.song_external_ids, public.audio_matches,
  public.playlists, public.playlist_tracks, public.playlist_summaries, public.player_stats, public.leaderboard
  to anon, authenticated;
grant select on public.background_jobs, public.game_rooms, public.game_players, public.games,
  public.game_rounds, public.player_answers, public.game_results, public.friendships
  to authenticated;

grant update (username, avatar_url, avatar_color) on public.profiles to authenticated;
grant insert (owner_id, title, description, tags, visibility) on public.playlists to authenticated;
grant update (title, description, tags, visibility) on public.playlists to authenticated;
grant delete on public.playlists to authenticated;
grant update (position) on public.playlist_tracks to authenticated;
grant delete on public.playlist_tracks to authenticated;
grant insert (requester_id, addressee_id) on public.friendships to authenticated;
grant update (status) on public.friendships to authenticated;
grant delete on public.friendships to authenticated;

revoke execute on function public.is_room_member(uuid), public.is_game_member(uuid) from public, anon;
grant execute on function public.is_room_member(uuid), public.is_game_member(uuid), public.is_guest() to authenticated;

-- ── Row-level security ─────────────────────────────────────────────────────────────────────────

alter table public.profiles enable row level security;
alter table public.songs enable row level security;
alter table public.song_external_ids enable row level security;
alter table public.audio_matches enable row level security;
alter table public.playlists enable row level security;
alter table public.playlist_tracks enable row level security;
alter table public.background_jobs enable row level security;
alter table public.game_rooms enable row level security;
alter table public.game_players enable row level security;
alter table public.games enable row level security;
alter table public.game_rounds enable row level security;
alter table public.player_answers enable row level security;
alter table public.game_results enable row level security;
alter table public.player_stats enable row level security;
alter table public.friendships enable row level security;

-- Public reference data.
create policy "Profiles are public" on public.profiles for select using (true);
create policy "Users edit their own profile" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy "Songs are public" on public.songs for select using (true);
create policy "External ids are public" on public.song_external_ids for select using (true);
create policy "Audio matches are public" on public.audio_matches for select using (true);
create policy "Stats are public" on public.player_stats for select using (true);

-- Playlists: public/unlisted ones are readable by anyone; owners manage their own.
create policy "Readable playlists" on public.playlists for select
  using (visibility <> 'private' or owner_id = (select auth.uid()));
create policy "Members create playlists" on public.playlists for insert to authenticated
  with check (owner_id = (select auth.uid()) and not public.is_guest());
create policy "Owners update playlists" on public.playlists for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "Owners delete playlists" on public.playlists for delete to authenticated
  using (owner_id = (select auth.uid()));

create policy "Tracks of readable playlists" on public.playlist_tracks for select
  using (exists (
    select 1 from public.playlists p
    where p.id = playlist_id and (p.visibility <> 'private' or p.owner_id = (select auth.uid()))
  ));
create policy "Owners reorder tracks" on public.playlist_tracks for update to authenticated
  using (exists (select 1 from public.playlists p where p.id = playlist_id and p.owner_id = (select auth.uid())))
  with check (exists (select 1 from public.playlists p where p.id = playlist_id and p.owner_id = (select auth.uid())));
create policy "Owners remove tracks" on public.playlist_tracks for delete to authenticated
  using (exists (select 1 from public.playlists p where p.id = playlist_id and p.owner_id = (select auth.uid())));

create policy "Owners see their jobs" on public.background_jobs for select to authenticated
  using (owner_id = (select auth.uid()));

-- Games: visible to the people in the room. All writes go through the server.
create policy "Members see rooms" on public.game_rooms for select to authenticated
  using (public.is_room_member(id));
create policy "Members see players" on public.game_players for select to authenticated
  using (public.is_room_member(room_id));
create policy "Members see games" on public.games for select to authenticated
  using (public.is_room_member(room_id));
create policy "Members see rounds" on public.game_rounds for select to authenticated
  using (public.is_game_member(game_id));
create policy "Members see answers" on public.player_answers for select to authenticated
  using (exists (select 1 from public.game_rounds r where r.id = round_id and public.is_game_member(r.game_id)));
create policy "Players see their results" on public.game_results for select to authenticated
  using (user_id = (select auth.uid()) or public.is_game_member(game_id));

create policy "See your friendships" on public.friendships for select to authenticated
  using ((select auth.uid()) in (requester_id, addressee_id));
create policy "Send friend requests" on public.friendships for insert to authenticated
  with check (requester_id = (select auth.uid()) and not public.is_guest());
create policy "Accept friend requests" on public.friendships for update to authenticated
  using (addressee_id = (select auth.uid())) with check (addressee_id = (select auth.uid()));
create policy "Remove friendships" on public.friendships for delete to authenticated
  using ((select auth.uid()) in (requester_id, addressee_id));

-- ── Realtime ───────────────────────────────────────────────────────────────────────────────────
-- Lobby updates and import progress stream to the browser. Realtime respects the RLS above.

alter publication supabase_realtime add table public.game_rooms, public.game_players,
  public.background_jobs, public.playlist_tracks;
