-- Live Band Player: private library with PIN-gated Edge Function access.
-- Run this in Supabase SQL Editor. The Edge Function uses the service role server-side.
create extension if not exists pgcrypto;

create table if not exists public.tracks (
 id uuid primary key default gen_random_uuid(),
 title text not null,
 storage_path text not null unique,
 bpm integer not null default 120 check (bpm between 30 and 300),
 duration_seconds double precision not null default 0 check (duration_seconds >= 0),
 sort_order integer not null default 0,
 created_at timestamptz not null default now()
);
alter table public.tracks enable row level security;
-- Remove the previous public and authenticated policies used by earlier packages.
drop policy if exists "Anyone can view tracks" on public.tracks;
drop policy if exists "Anyone can add tracks" on public.tracks;
drop policy if exists "Anyone can edit tracks" on public.tracks;
drop policy if exists "Anyone can delete tracks" on public.tracks;
drop policy if exists "Authenticated users can view tracks" on public.tracks;
drop policy if exists "Authenticated users can add tracks" on public.tracks;
drop policy if exists "Authenticated users can edit tracks" on public.tracks;
drop policy if exists "Authenticated users can delete tracks" on public.tracks;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('backing-tracks','backing-tracks',false,104857600,array['audio/mpeg','audio/mp3','audio/wav','audio/x-wav','audio/aac','audio/mp4','audio/ogg'])
on conflict(id) do update set public=false,file_size_limit=104857600;
drop policy if exists "Anyone can read backing tracks" on storage.objects;
drop policy if exists "Anyone can upload backing tracks" on storage.objects;
drop policy if exists "Anyone can update backing tracks" on storage.objects;
drop policy if exists "Anyone can delete backing tracks" on storage.objects;
drop policy if exists "Authenticated users can read backing tracks" on storage.objects;
drop policy if exists "Authenticated users can upload backing tracks" on storage.objects;
drop policy if exists "Authenticated users can update backing tracks" on storage.objects;
drop policy if exists "Authenticated users can delete backing tracks" on storage.objects;

-- Persistent rate-limit state for PIN attempts. Only service_role can use the RPCs.
create table if not exists public.band_pin_attempts (
 ip_key text primary key,
 attempts integer not null default 0,
 window_started_at timestamptz not null default now(),
 blocked_until timestamptz
);
alter table public.band_pin_attempts enable row level security;

create or replace function public.band_pin_rate_status(p_ip_key text)
returns table(is_blocked boolean, retry_after_seconds integer)
language sql security definer set search_path = public as $$
 select coalesce(blocked_until > now(), false),
        greatest(0, ceil(extract(epoch from (blocked_until-now())))::integer)
 from public.band_pin_attempts where ip_key = p_ip_key
 union all
 select false, 0 where not exists (select 1 from public.band_pin_attempts where ip_key = p_ip_key)
 limit 1;
$$;

create or replace function public.band_pin_record_failure(p_ip_key text)
returns void language plpgsql security definer set search_path = public as $$
begin
 insert into public.band_pin_attempts as existing(ip_key,attempts,window_started_at,blocked_until)
 values(p_ip_key,1,now(),null)
 on conflict(ip_key) do update set
   attempts = case when existing.window_started_at < now()-interval '15 minutes' then 1 else existing.attempts+1 end,
   window_started_at = case when existing.window_started_at < now()-interval '15 minutes' then now() else existing.window_started_at end,
   blocked_until = case
     when (case when existing.window_started_at < now()-interval '15 minutes' then 1 else existing.attempts+1 end) >= 5
     then now()+interval '15 minutes' else existing.blocked_until end;
end; $$;

create or replace function public.band_pin_reset(p_ip_key text)
returns void language sql security definer set search_path = public as $$
 delete from public.band_pin_attempts where ip_key=p_ip_key;
$$;

revoke all on function public.band_pin_rate_status(text) from public, anon, authenticated;
revoke all on function public.band_pin_record_failure(text) from public, anon, authenticated;
revoke all on function public.band_pin_reset(text) from public, anon, authenticated;
grant execute on function public.band_pin_rate_status(text) to service_role;
grant execute on function public.band_pin_record_failure(text) to service_role;
grant execute on function public.band_pin_reset(text) to service_role;
revoke all on public.band_pin_attempts from anon, authenticated;
