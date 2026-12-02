-- Phase 4/5: playlist imports and the background matching queue.

-- Playlists can now come from Spotify and Apple Music exports too.
alter table public.playlists drop constraint playlists_source_provider_check;
alter table public.playlists add constraint playlists_source_provider_check
  check (source_provider in ('manual', 'csv', 'paste', 'deezer', 'youtube', 'spotify', 'apple_music', 'builtin'));

-- "A - B" from a video title or a pasted list might be "Artist - Title". The matcher tries both
-- readings and, if the swapped one wins, points the track at the right song.
alter table public.playlist_tracks add column swappable boolean not null default false;

-- Queue a matching job for a playlist, unless one is already queued or running.
create function public.enqueue_match_job(p_playlist_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.background_jobs (kind, playlist_id, owner_id, total)
  select 'match_playlist', p.id, p.owner_id,
         (select count(*) from public.playlist_tracks t where t.playlist_id = p.id and t.status = 'pending')
  from public.playlists p
  where p.id = p_playlist_id
  on conflict (playlist_id, kind) where status in ('queued', 'running') do update
    set total = excluded.total, last_error = null;
$$;

-- Hand the oldest ready job to a worker and lock it for a while. SKIP LOCKED lets several
-- workers share the queue. A job whose lock ran out (its worker died) is picked up again, and
-- the tracks that worker left half-done go back to pending.
create function public.claim_match_job(p_lock_seconds integer default 120)
returns setof public.background_jobs
language plpgsql
security definer
set search_path = ''
as $$
declare
  job public.background_jobs;
begin
  select * into job from public.background_jobs
  where kind = 'match_playlist'
    and status in ('queued', 'running')
    and (locked_until is null or locked_until < now())
  order by created_at
  for update skip locked
  limit 1;
  if not found then
    return;
  end if;
  if job.status = 'running' then
    update public.playlist_tracks set status = 'pending'
    where playlist_id = job.playlist_id and status = 'searching';
  end if;
  update public.background_jobs
  set status = 'running', attempts = attempts + 1,
      locked_until = now() + make_interval(secs => greatest(10, least(p_lock_seconds, 900)))
  where id = job.id
  returning * into job;
  return next job;
end;
$$;

-- Close a job, but only if nothing in its playlist still waits to be matched. Returns false
-- (and releases the lock) when songs were added meanwhile, so the next claim carries on.
create function public.finish_match_job(p_job_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  pl uuid;
begin
  select playlist_id into pl from public.background_jobs where id = p_job_id for update;
  if exists (select 1 from public.playlist_tracks where playlist_id = pl and status in ('pending', 'searching')) then
    update public.background_jobs set locked_until = null where id = p_job_id;
    return false;
  end if;
  update public.background_jobs set status = 'done', locked_until = null, finished_at = now()
  where id = p_job_id and status in ('queued', 'running');
  return true;
end;
$$;

-- Safety net: queue a job for any playlist with songs left pending for a minute and no job.
create function public.enqueue_stale_matches()
returns integer
language sql
security definer
set search_path = ''
as $$
  with stale as (
    select distinct t.playlist_id
    from public.playlist_tracks t
    where t.status = 'pending' and t.updated_at < now() - interval '1 minute'
      and not exists (
        select 1 from public.background_jobs j
        where j.playlist_id = t.playlist_id and j.kind = 'match_playlist' and j.status in ('queued', 'running')
      )
    limit 50
  ), queued as (
    insert into public.background_jobs (kind, playlist_id, owner_id)
    select 'match_playlist', s.playlist_id, p.owner_id
    from stale s join public.playlists p on p.id = s.playlist_id
    on conflict (playlist_id, kind) where status in ('queued', 'running') do nothing
    returning 1
  )
  select count(*)::int from queued;
$$;

revoke execute on function public.enqueue_match_job(uuid), public.claim_match_job(integer),
  public.finish_match_job(uuid), public.enqueue_stale_matches() from public, anon, authenticated;
grant execute on function public.enqueue_match_job(uuid), public.claim_match_job(integer),
  public.finish_match_job(uuid), public.enqueue_stale_matches() to service_role;
