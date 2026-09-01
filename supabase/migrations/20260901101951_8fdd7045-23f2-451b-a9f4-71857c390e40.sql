
-- privacy mode enum
do $$ begin
  create type public.privacy_mode as enum ('public','friends','private');
exception when duplicate_object then null; end $$;

alter table public.profiles
  add column if not exists username text,
  add column if not exists privacy privacy_mode not null default 'public',
  add column if not exists bio text,
  add column if not exists username_changes int not null default 0,
  add column if not exists username_period_start timestamptz not null default now();

-- backfill usernames
update public.profiles p
set username = sub.u
from (
  select id,
         left(
           regexp_replace(lower(coalesce(nullif(display_name,''),'saver')), '[^a-z0-9_]', '', 'g') || '_' || substr(replace(id::text,'-',''), 1, 6),
           20) as u
  from public.profiles
) sub
where p.id = sub.id and (p.username is null or p.username = '');

alter table public.profiles alter column username set not null;

create unique index if not exists profiles_username_key on public.profiles (lower(username));
do $$ begin
  alter table public.profiles add constraint profiles_username_format
    check (username ~ '^[a-z0-9_]{3,20}$');
exception when duplicate_object then null; end $$;

-- blocks
create table if not exists public.blocks (
  id uuid primary key default gen_random_uuid(),
  blocker_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

grant select, insert, delete on public.blocks to authenticated;
grant all on public.blocks to service_role;
alter table public.blocks enable row level security;

drop policy if exists "see own blocks" on public.blocks;
create policy "see own blocks" on public.blocks for select to authenticated
  using (blocker_id = auth.uid());
drop policy if exists "create own blocks" on public.blocks;
create policy "create own blocks" on public.blocks for insert to authenticated
  with check (blocker_id = auth.uid());
drop policy if exists "remove own blocks" on public.blocks;
create policy "remove own blocks" on public.blocks for delete to authenticated
  using (blocker_id = auth.uid());

create or replace function public.is_blocked(a uuid, b uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (
    select 1 from public.blocks x
    where (x.blocker_id = a and x.blocked_id = b)
       or (x.blocker_id = b and x.blocked_id = a)
  )
$$;

-- profile visibility helper
create or replace function public.can_view_profile(viewer uuid, owner uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select viewer = owner
      or (not public.is_blocked(viewer, owner)
          and ( (select privacy from public.profiles where id = owner) = 'public'
                or public.are_friends(viewer, owner) ))
$$;

-- profiles RLS: replace open read with privacy-aware read
do $$ declare r record; begin
  for r in select policyname from pg_policies where schemaname='public' and tablename='profiles' and cmd='SELECT'
  loop execute format('drop policy %I on public.profiles', r.policyname); end loop;
end $$;

create policy "read visible profiles" on public.profiles for select to authenticated
  using (id = auth.uid() or public.can_view_profile(auth.uid(), id));

-- friend requests cannot be sent to/from blocked users
drop policy if exists "send friend request" on public.friendships;
create policy "send friend request" on public.friendships for insert to authenticated
  with check (auth.uid() = requester_id and not public.is_blocked(requester_id, addressee_id));

-- expenses/budgets already gated by can_view_detail; also deny blocked
create or replace function public.can_view_detail(viewer uuid, owner uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select not public.is_blocked(viewer, owner) and exists (
    select 1 from public.friendships f
    where f.status = 'accepted'
      and ((f.requester_id = owner and f.addressee_id = viewer and f.requester_share = 'full')
        or (f.addressee_id = owner and f.requester_id = viewer and f.addressee_share = 'full'))
  )
$$;

-- username availability
create or replace function public.username_available(u text)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select lower(coalesce(u,'')) ~ '^[a-z0-9_]{3,20}$'
     and not exists (select 1 from public.profiles p where lower(p.username) = lower(u) and p.id <> auth.uid())
$$;

-- username change with yearly limit (3 per year)
create or replace function public.set_username(u text)
returns text language plpgsql security definer set search_path to 'public' as $$
declare cur record; nu text := lower(trim(u));
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if nu !~ '^[a-z0-9_]{3,20}$' then
    raise exception 'Username must be 3-20 characters: letters, numbers or underscore';
  end if;
  select * into cur from public.profiles where id = auth.uid();
  if cur.username = nu then return nu; end if;
  if exists (select 1 from public.profiles where lower(username) = nu and id <> auth.uid()) then
    raise exception 'That username is already taken';
  end if;
  if cur.username_period_start < now() - interval '1 year' then
    update public.profiles set username_changes = 0, username_period_start = now() where id = auth.uid();
    cur.username_changes := 0;
  end if;
  if cur.username_changes >= 3 then
    raise exception 'You have used all 3 username changes for this year';
  end if;
  update public.profiles
     set username = nu, username_changes = cur.username_changes + 1
   where id = auth.uid();
  return nu;
end $$;

-- search by username or display name, blocked-aware
drop function if exists public.search_people(text);
create or replace function public.search_people(q text)
returns table(id uuid, username text, display_name text, avatar_url text, privacy privacy_mode, friend_status text)
language sql stable security definer set search_path to 'public' as $$
  select p.id, p.username, p.display_name, p.avatar_url, p.privacy,
    coalesce((
      select case when f.status::text = 'accepted' then 'friends'
                  when f.status::text = 'pending' and f.requester_id = auth.uid() then 'sent'
                  when f.status::text = 'pending' then 'incoming'
                  else f.status::text end
      from public.friendships f
      where (f.requester_id = auth.uid() and f.addressee_id = p.id)
         or (f.addressee_id = auth.uid() and f.requester_id = p.id)
      limit 1
    ), 'none') as friend_status
  from public.profiles p
  where p.id <> auth.uid()
    and length(coalesce(q,'')) >= 2
    and not public.is_blocked(auth.uid(), p.id)
    and (p.username ilike '%' || q || '%' or p.display_name ilike '%' || q || '%')
  order by (p.username ilike q || '%') desc, p.username
  limit 20;
$$;

revoke all on function public.search_people(text) from public, anon;
grant execute on function public.search_people(text) to authenticated;
revoke all on function public.username_available(text) from public, anon;
grant execute on function public.username_available(text) to authenticated;
revoke all on function public.set_username(text) from public, anon;
grant execute on function public.set_username(text) to authenticated;
revoke all on function public.is_blocked(uuid,uuid) from public, anon;
revoke all on function public.can_view_profile(uuid,uuid) from public, anon;

-- leaderboard hides blocked users
create or replace function public.friends_leaderboard(period text)
returns table(user_id uuid, display_name text, avatar_url text, points bigint, is_self boolean)
language sql stable security definer set search_path to 'public' as $$
  with me as (select auth.uid() as uid),
  circle as (
    select (select uid from me) as uid
    union
    select case when f.requester_id = (select uid from me) then f.addressee_id else f.requester_id end
    from public.friendships f
    where f.status = 'accepted' and (select uid from me) in (f.requester_id, f.addressee_id)
  ),
  since as (
    select case when period = 'weekly'
      then date_trunc('week', now() at time zone 'utc')::date
      when period = 'all' then '1970-01-01'::date
      else date_trunc('month', now() at time zone 'utc')::date end as d
  )
  select c.uid,
         case when p.anonymous_leaderboard and c.uid <> (select uid from me) then 'Anonymous' else p.display_name end,
         case when p.anonymous_leaderboard and c.uid <> (select uid from me) then null else p.avatar_url end,
         coalesce(sum(pl.points), 0)::bigint,
         c.uid = (select uid from me)
  from circle c
  join public.profiles p on p.id = c.uid
  left join public.points_log pl on pl.user_id = c.uid and pl.earned_on >= (select d from since)
  where not public.is_blocked((select uid from me), c.uid)
  group by c.uid, p.display_name, p.avatar_url, p.anonymous_leaderboard
  order by 4 desc;
$$;
revoke all on function public.friends_leaderboard(text) from public, anon;
grant execute on function public.friends_leaderboard(text) to authenticated;

-- new signups get a generated unique username
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare base text; candidate text; n int := 0;
begin
  base := left(regexp_replace(lower(coalesce(new.raw_user_meta_data->>'username',
            split_part(new.email,'@',1), 'saver')), '[^a-z0-9_]', '', 'g'), 14);
  if length(base) < 3 then base := 'saver'; end if;
  candidate := base;
  while exists (select 1 from public.profiles where lower(username) = candidate) loop
    n := n + 1;
    candidate := left(base, 14) || n::text;
  end loop;
  insert into public.profiles (id, display_name, avatar_url, username)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'display_name', new.raw_user_meta_data->>'full_name', split_part(new.email,'@',1), 'Saver'),
    new.raw_user_meta_data->>'avatar_url',
    candidate
  ) on conflict (id) do nothing;
  return new;
end $$;
