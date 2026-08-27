-- ============ enums ============
create type public.category_kind as enum ('essential','discretionary','health_risk');
create type public.friend_status as enum ('pending','accepted','declined','blocked');
create type public.share_level as enum ('full','summary');

-- ============ helpers ============
create or replace function public.set_updated_at() returns trigger
language plpgsql set search_path = public as $$
begin new.updated_at = now(); return new; end $$;

-- ============ profiles ============
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Saver',
  avatar_url text,
  anonymous_leaderboard boolean not null default false,
  currency text not null default 'USD',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant select, insert, update, delete on public.profiles to authenticated;
grant all on public.profiles to service_role;
alter table public.profiles enable row level security;
create policy "profiles readable by authenticated" on public.profiles for select to authenticated using (true);
create policy "own profile insert" on public.profiles for insert to authenticated with check (auth.uid() = id);
create policy "own profile update" on public.profiles for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);
create trigger profiles_updated before update on public.profiles for each row execute function public.set_updated_at();

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name, avatar_url)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'display_name', new.raw_user_meta_data->>'full_name', split_part(new.email,'@',1), 'Saver'),
    new.raw_user_meta_data->>'avatar_url'
  ) on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- ============ categories ============
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  name text not null,
  icon text not null default 'Circle',
  kind public.category_kind not null default 'discretionary',
  sort_order int not null default 100,
  created_at timestamptz not null default now()
);
create unique index categories_default_name on public.categories (lower(name)) where user_id is null;
create index categories_user_idx on public.categories(user_id);
grant select, insert, update, delete on public.categories to authenticated;
grant all on public.categories to service_role;
alter table public.categories enable row level security;
create policy "read defaults and own categories" on public.categories for select to authenticated using (user_id is null or user_id = auth.uid());
create policy "insert own categories" on public.categories for insert to authenticated with check (user_id = auth.uid());
create policy "update own categories" on public.categories for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "delete own categories" on public.categories for delete to authenticated using (user_id = auth.uid());

insert into public.categories (user_id, name, icon, kind, sort_order) values
  (null,'Food','UtensilsCrossed','essential',10),
  (null,'Transport','Bus','essential',20),
  (null,'Rent','Home','essential',30),
  (null,'Shopping','ShoppingBag','discretionary',40),
  (null,'Entertainment','Clapperboard','discretionary',50),
  (null,'Health','HeartPulse','essential',60),
  (null,'Alcohol','Wine','health_risk',70),
  (null,'Tobacco','Cigarette','health_risk',80),
  (null,'Subscriptions','Repeat','discretionary',90),
  (null,'Other','CircleDashed','discretionary',100);

-- ============ friendships ============
create table public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references auth.users(id) on delete cascade,
  addressee_id uuid not null references auth.users(id) on delete cascade,
  status public.friend_status not null default 'pending',
  requester_share public.share_level not null default 'summary',
  addressee_share public.share_level not null default 'summary',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint no_self_friend check (requester_id <> addressee_id),
  constraint uniq_pair unique (requester_id, addressee_id)
);
grant select, insert, update, delete on public.friendships to authenticated;
grant all on public.friendships to service_role;
alter table public.friendships enable row level security;
create policy "see own friendships" on public.friendships for select to authenticated using (auth.uid() in (requester_id, addressee_id));
create policy "send friend request" on public.friendships for insert to authenticated with check (auth.uid() = requester_id);
create policy "update own friendships" on public.friendships for update to authenticated using (auth.uid() in (requester_id, addressee_id)) with check (auth.uid() in (requester_id, addressee_id));
create policy "remove own friendships" on public.friendships for delete to authenticated using (auth.uid() in (requester_id, addressee_id));
create trigger friendships_updated before update on public.friendships for each row execute function public.set_updated_at();

create or replace function public.are_friends(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.friendships f
    where f.status = 'accepted'
      and ((f.requester_id = a and f.addressee_id = b) or (f.requester_id = b and f.addressee_id = a))
  )
$$;

-- can `viewer` see full detail of `owner`?
create or replace function public.can_view_detail(viewer uuid, owner uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.friendships f
    where f.status = 'accepted'
      and ((f.requester_id = owner and f.addressee_id = viewer and f.requester_share = 'full')
        or (f.addressee_id = owner and f.requester_id = viewer and f.addressee_share = 'full'))
  )
$$;

-- ============ groups ============
create table public.groups (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  category_id uuid references public.categories(id) on delete set null,
  limit_amount numeric(12,2) not null default 0,
  split_mode text not null default 'even',
  created_at timestamptz not null default now()
);
create table public.group_members (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  share numeric(6,3) not null default 1,
  primary key (group_id, user_id)
);
grant select, insert, update, delete on public.groups to authenticated;
grant select, insert, update, delete on public.group_members to authenticated;
grant all on public.groups to service_role;
grant all on public.group_members to service_role;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;

create or replace function public.is_group_member(gid uuid, uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.group_members m where m.group_id = gid and m.user_id = uid)
$$;

create policy "members read groups" on public.groups for select to authenticated using (owner_id = auth.uid() or public.is_group_member(id, auth.uid()));
create policy "create own groups" on public.groups for insert to authenticated with check (owner_id = auth.uid());
create policy "owner updates group" on public.groups for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "owner deletes group" on public.groups for delete to authenticated using (owner_id = auth.uid());

create policy "read group members" on public.group_members for select to authenticated using (user_id = auth.uid() or public.is_group_member(group_id, auth.uid()));
create policy "owner adds members" on public.group_members for insert to authenticated with check (exists (select 1 from public.groups g where g.id = group_id and g.owner_id = auth.uid()));
create policy "owner updates members" on public.group_members for update to authenticated using (exists (select 1 from public.groups g where g.id = group_id and g.owner_id = auth.uid())) with check (true);
create policy "leave or remove member" on public.group_members for delete to authenticated using (user_id = auth.uid() or exists (select 1 from public.groups g where g.id = group_id and g.owner_id = auth.uid()));

-- ============ expenses ============
create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category_id uuid not null references public.categories(id) on delete restrict,
  group_id uuid references public.groups(id) on delete set null,
  amount numeric(12,2) not null check (amount > 0),
  note text,
  spent_on date not null default (now() at time zone 'utc')::date,
  created_at timestamptz not null default now()
);
create index expenses_user_date_idx on public.expenses(user_id, spent_on desc);
create index expenses_group_idx on public.expenses(group_id);
grant select, insert, update, delete on public.expenses to authenticated;
grant all on public.expenses to service_role;
alter table public.expenses enable row level security;
create policy "read own or shared expenses" on public.expenses for select to authenticated using (
  user_id = auth.uid()
  or (group_id is not null and public.is_group_member(group_id, auth.uid()))
  or public.can_view_detail(auth.uid(), user_id)
);
create policy "insert own expenses" on public.expenses for insert to authenticated with check (user_id = auth.uid());
create policy "update own expenses" on public.expenses for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "delete own expenses" on public.expenses for delete to authenticated using (user_id = auth.uid());

-- ============ budgets ============
create table public.budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category_id uuid not null references public.categories(id) on delete cascade,
  month date not null,
  limit_amount numeric(12,2) not null check (limit_amount >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, category_id, month)
);
grant select, insert, update, delete on public.budgets to authenticated;
grant all on public.budgets to service_role;
alter table public.budgets enable row level security;
create policy "read own budgets" on public.budgets for select to authenticated using (user_id = auth.uid() or public.can_view_detail(auth.uid(), user_id));
create policy "insert own budgets" on public.budgets for insert to authenticated with check (user_id = auth.uid());
create policy "update own budgets" on public.budgets for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "delete own budgets" on public.budgets for delete to authenticated using (user_id = auth.uid());
create trigger budgets_updated before update on public.budgets for each row execute function public.set_updated_at();

-- ============ points ============
create table public.points_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  points int not null,
  reason text not null,
  earned_on date not null default (now() at time zone 'utc')::date,
  created_at timestamptz not null default now()
);
create index points_user_idx on public.points_log(user_id, earned_on desc);
grant select, insert, update, delete on public.points_log to authenticated;
grant all on public.points_log to service_role;
alter table public.points_log enable row level security;
create policy "read own or friends points" on public.points_log for select to authenticated using (user_id = auth.uid() or public.are_friends(auth.uid(), user_id));
create policy "insert own points" on public.points_log for insert to authenticated with check (user_id = auth.uid());
create policy "delete own points" on public.points_log for delete to authenticated using (user_id = auth.uid());

-- ============ reactions ============
create table public.reactions (
  id uuid primary key default gen_random_uuid(),
  from_user uuid not null references auth.users(id) on delete cascade,
  to_user uuid not null references auth.users(id) on delete cascade,
  kind text not null default 'cheer',
  message text,
  created_at timestamptz not null default now(),
  constraint reaction_positive check (kind in ('cheer','clap','fire','heart'))
);
grant select, insert, update, delete on public.reactions to authenticated;
grant all on public.reactions to service_role;
alter table public.reactions enable row level security;
create policy "read reactions involving me" on public.reactions for select to authenticated using (auth.uid() in (from_user, to_user));
create policy "send reactions to friends" on public.reactions for insert to authenticated with check (from_user = auth.uid() and public.are_friends(auth.uid(), to_user));
create policy "delete own reactions" on public.reactions for delete to authenticated using (from_user = auth.uid());

-- ============ report cache ============
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  period_type text not null check (period_type in ('weekly','monthly')),
  period_start date not null,
  period_end date not null,
  summary jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (user_id, period_type, period_start)
);
grant select, insert, update, delete on public.reports to authenticated;
grant all on public.reports to service_role;
alter table public.reports enable row level security;
create policy "read own reports" on public.reports for select to authenticated using (user_id = auth.uid());
create policy "write own reports" on public.reports for insert to authenticated with check (user_id = auth.uid());
create policy "update own reports" on public.reports for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "delete own reports" on public.reports for delete to authenticated using (user_id = auth.uid());

-- ============ leaderboard (summary-safe, no amounts) ============
create or replace function public.friends_leaderboard(period text)
returns table (user_id uuid, display_name text, avatar_url text, points bigint, is_self boolean)
language sql stable security definer set search_path = public as $$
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
  group by c.uid, p.display_name, p.avatar_url, p.anonymous_leaderboard
  order by 4 desc;
$$;
grant execute on function public.friends_leaderboard(text) to authenticated;

-- find people to add as friends by exact display name / partial search
create or replace function public.search_people(q text)
returns table (id uuid, display_name text, avatar_url text)
language sql stable security definer set search_path = public as $$
  select p.id, p.display_name, p.avatar_url
  from public.profiles p
  where p.id <> auth.uid() and length(coalesce(q,'')) >= 2 and p.display_name ilike '%' || q || '%'
  limit 20;
$$;
grant execute on function public.search_people(text) to authenticated;