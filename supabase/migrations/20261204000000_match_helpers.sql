-- Browser helpers. While a playlist's owner has its page open, their browser searches Apple's
-- catalogue too: it has its own address, so its own allowance, which roughly doubles the speed.
-- It borrows a few pending songs at a time under a short lease, and the server's matcher skips
-- leased songs. Browsers never write any of this: the game server claims, checks and releases
-- songs through these functions with the secret key, and verifies every find with Apple itself.

alter table public.playlist_tracks
  -- Which player's browser has borrowed the song, and until when (the database's clock).
  add column helper_id uuid references public.profiles (id) on delete set null,
  add column helper_until timestamptz,
  -- A browser already looked and found nothing certain: leave the song to the server's matcher.
  add column helper_checked boolean not null default false;

create index playlist_tracks_helper_idx on public.playlist_tracks (helper_id) where helper_id is not null;

-- Lend up to p_limit pending songs of a playlist to its owner's browser. Skipped: songs already
-- lent and still within their lease, songs a browser already tried, "A - B" lines that might be
-- the other way round (only the server can fix those), and songs that already have a match. A
-- player holds at most 10 songs at a time, across tabs and playlists.
create function public.claim_helper_tracks(p_playlist_id uuid, p_user_id uuid, p_limit integer default 5, p_lease_seconds integer default 120)
returns table (track_id uuid, song_id uuid, title text, artist text, duration_ms integer, rejected text[])
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  held integer;
begin
  if not exists (select 1 from public.playlists p where p.id = p_playlist_id and p.owner_id = p_user_id) then
    return;
  end if;
  select count(*) into held from public.playlist_tracks t
  where t.helper_id = p_user_id and t.helper_until > now() and t.status = 'pending';

  return query
  with picked as (
    select t.id from public.playlist_tracks t
    where t.playlist_id = p_playlist_id
      and t.status = 'pending'
      and not t.swappable
      and not t.helper_checked
      and (t.helper_until is null or t.helper_until < now())
      and not exists (select 1 from public.audio_matches m where m.song_id = t.song_id and m.status = 'accepted')
    order by t.position
    limit greatest(0, least(greatest(p_limit, 1), 10 - held))
    for update of t skip locked
  ), leased as (
    update public.playlist_tracks t
    set helper_id = p_user_id,
        helper_until = now() + make_interval(secs => greatest(30, least(p_lease_seconds, 600)))
    from picked
    where t.id = picked.id
    returning t.id, t.song_id, t.position
  )
  select l.id, s.id, s.title, s.artist, s.duration_ms,
         coalesce((select array_agg(m.provider_track_id) from public.audio_matches m
                   where m.song_id = s.id and m.provider = 'itunes' and m.status = 'rejected'), '{}')
  from leased l
  join public.songs s on s.id = l.song_id
  order by l.position;
end;
$$;

-- The songs among p_track_ids that are lent to this player right now, still pending, in a
-- playlist they own: the only ones whose results the server will look at.
create function public.helper_leased_tracks(p_user_id uuid, p_track_ids uuid[])
returns table (id uuid, playlist_id uuid, swappable boolean, song jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id, t.playlist_id, t.swappable,
         jsonb_build_object('id', s.id, 'title', s.title, 'artist', s.artist, 'album', s.album, 'duration_ms', s.duration_ms,
                            'isrc', s.isrc, 'artwork_url', s.artwork_url, 'release_year', s.release_year, 'genre', s.genre)
  from public.playlist_tracks t
  join public.playlists p on p.id = t.playlist_id and p.owner_id = p_user_id
  join public.songs s on s.id = t.song_id
  where t.id = any(p_track_ids)
    and t.helper_id = p_user_id
    and t.helper_until > now()
    and t.status = 'pending';
$$;

-- Hand songs back. `p_checked` marks that the browser looked and found nothing certain, so no
-- browser borrows them again and the server's matcher takes over.
create function public.release_helper_tracks(p_user_id uuid, p_track_ids uuid[], p_checked boolean)
returns integer
language sql
security definer
set search_path = ''
as $$
  with released as (
    update public.playlist_tracks
    set helper_id = null, helper_until = null, helper_checked = helper_checked or p_checked
    where id = any(p_track_ids) and helper_id = p_user_id
    returning 1
  )
  select count(*)::int from released;
$$;

-- A job is finished only when nothing is pending. If the only songs left are lent to browsers,
-- keep the job but lock it until the first lease runs out, so the worker doesn't ask in a loop.
create or replace function public.finish_match_job(p_job_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  pl uuid;
  next_free timestamptz;
begin
  select playlist_id into pl from public.background_jobs where id = p_job_id for update;
  if exists (
    select 1 from public.playlist_tracks
    where playlist_id = pl
      and (status = 'searching' or (status = 'pending' and (helper_until is null or helper_until < now())))
  ) then
    update public.background_jobs set locked_until = null where id = p_job_id;
    return false;
  end if;
  select min(helper_until) into next_free from public.playlist_tracks where playlist_id = pl and status = 'pending';
  if next_free is not null then
    update public.background_jobs set locked_until = next_free where id = p_job_id;
    return false;
  end if;
  update public.background_jobs set status = 'done', locked_until = null, finished_at = now()
  where id = p_job_id and status in ('queued', 'running');
  return true;
end;
$$;

revoke execute on function public.claim_helper_tracks(uuid, uuid, integer, integer), public.helper_leased_tracks(uuid, uuid[]),
  public.release_helper_tracks(uuid, uuid[], boolean), public.finish_match_job(uuid) from public, anon, authenticated;
grant execute on function public.claim_helper_tracks(uuid, uuid, integer, integer), public.helper_leased_tracks(uuid, uuid[]),
  public.release_helper_tracks(uuid, uuid[], boolean), public.finish_match_job(uuid) to service_role;
