-- No sign-in: every browser gets an anonymous Supabase session on its first visit, and that
-- anonymous identity is the player. It owns playlists, hosts rooms and earns stats like an
-- account used to. Email accounts are no longer offered, so "guest" no longer limits anything.
-- (profiles.is_guest stays, but nothing depends on it any more.)

-- New players get a friendlier default nickname than "guest_12345".
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  wanted text := new.raw_user_meta_data ->> 'username';
  candidate text;
  tries int := 0;
begin
  if wanted is null or wanted !~ '^[A-Za-z0-9_]{3,20}$' then
    wanted := 'player';
  end if;
  candidate := wanted;
  while candidate = 'player' or exists (select 1 from public.profiles p where lower(p.username) = lower(candidate)) loop
    tries := tries + 1;
    candidate := left(wanted, 14) || '_' || lpad((floor(random() * 100000))::int::text, 5, '0');
    if tries > 20 then
      candidate := 'player_' || left(replace(new.id::text, '-', ''), 12);
      exit;
    end if;
  end loop;
  insert into public.profiles (id, username, is_guest, avatar_color)
  values (new.id, candidate, coalesce(new.is_anonymous, false), floor(random() * 12)::smallint);
  return new;
end;
$$;

-- Anyone with a session may own playlists and send friend requests.
drop policy "Members create playlists" on public.playlists;
create policy "Players create playlists" on public.playlists for insert to authenticated
  with check (owner_id = (select auth.uid()));

drop policy "Send friend requests" on public.friendships;
create policy "Send friend requests" on public.friendships for insert to authenticated
  with check (requester_id = (select auth.uid()));

-- Everyone earns lifetime stats and appears on the leaderboard.
create or replace function public.record_game_stats(p_game_id uuid)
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
  where r.game_id = p_game_id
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

create or replace view public.leaderboard with (security_invoker = true) as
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
join public.profiles p on p.id = s.user_id;
