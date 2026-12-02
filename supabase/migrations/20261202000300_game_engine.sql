-- Phase 3: storage for the game server.

-- The live game's full state, including the songs still to come and the right answers.
-- The game server snapshots it on every change and reloads it after a restart. Players must
-- never read it, so it gets no user grants and no policies: only service_role can touch it.
-- (game_rooms.state stays unused: game_rooms is readable by every member of the room.)
create table public.game_snapshots (
  room_id uuid primary key references public.game_rooms (id) on delete cascade,
  state jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.game_snapshots enable row level security;
revoke all on public.game_snapshots from anon, authenticated;
grant all on public.game_snapshots to service_role;

-- Adds a finished game's results to each account's lifetime stats in one statement, so two
-- games finishing at once can't overwrite each other's totals. Guests get no stats.
create function public.record_game_stats(p_game_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.player_stats as s (
    user_id, games_played, games_won, total_points, correct_answers, answers,
    total_correct_ms, best_score, best_streak, updated_at
  )
  select r.user_id, 1, r.won::int, r.final_score, r.correct_answers, r.answers,
         r.total_correct_ms, r.final_score, r.best_streak, now()
  from public.game_results r
  join public.profiles p on p.id = r.user_id
  where r.game_id = p_game_id and not p.is_guest
  on conflict (user_id) do update set
    games_played = s.games_played + 1,
    games_won = s.games_won + excluded.games_won,
    total_points = s.total_points + excluded.total_points,
    correct_answers = s.correct_answers + excluded.correct_answers,
    answers = s.answers + excluded.answers,
    total_correct_ms = s.total_correct_ms + excluded.total_correct_ms,
    best_score = greatest(s.best_score, excluded.best_score),
    best_streak = greatest(s.best_streak, excluded.best_streak),
    updated_at = now();
$$;
revoke execute on function public.record_game_stats(uuid) from public, anon, authenticated;
grant execute on function public.record_game_stats(uuid) to service_role;
