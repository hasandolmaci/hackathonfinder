-- Hackfinder accounts: usernames, saved hackathons and friends.
-- Run once in the Supabase dashboard: SQL Editor > New query > paste this file > Run.
-- Safe to run again; it only creates what is missing and replaces the policies.

-- Profiles: one per account; the username is required and unique (lowercase a-z, 0-9, _; 3-20 chars).
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_]{3,20}$'),
  created_at timestamptz not null default now()
);

-- Saved hackathons. Events live in Hackfinder's own database, so a copy of the basics is kept here.
create table if not exists public.saved_events (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  event_url text not null check (length(event_url) <= 2000),
  title text not null check (length(title) <= 300),
  start_at timestamptz,
  end_at timestamptz,
  place text check (length(place) <= 300),
  format text check (length(format) <= 20),
  saved_at timestamptz not null default now(),
  primary key (user_id, event_url)
);

-- Friend requests. A pair is stored once, whoever asked first; status becomes 'accepted' when the
-- other person accepts. Declining, cancelling and unfriending delete the row.
create table if not exists public.friendships (
  requester uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  addressee uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (requester, addressee),
  check (requester <> addressee)
);
create unique index if not exists friendships_pair on public.friendships (least(requester, addressee), greatest(requester, addressee));

alter table public.profiles enable row level security;
alter table public.saved_events enable row level security;
alter table public.friendships enable row level security;

-- Signed-in people can look up usernames (to add friends); each person writes only their own profile.
drop policy if exists "profiles read" on public.profiles;
create policy "profiles read" on public.profiles for select to authenticated using (true);
drop policy if exists "profiles insert own" on public.profiles;
create policy "profiles insert own" on public.profiles for insert to authenticated with check (id = auth.uid());
drop policy if exists "profiles update own" on public.profiles;
create policy "profiles update own" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- Friends: true when the two accounts have an accepted friendship.
create or replace function public.are_friends(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  -- The caller must be one of the two people, so no one can probe the friendship graph of strangers.
  select auth.uid() in (a, b) and exists (select 1 from friendships where status = 'accepted'
    and ((requester = a and addressee = b) or (requester = b and addressee = a)));
$$;

-- Saved hackathons: you manage your own; accepted friends can see them.
drop policy if exists "saved read" on public.saved_events;
create policy "saved read" on public.saved_events for select to authenticated
  using (user_id = auth.uid() or public.are_friends(auth.uid(), user_id));
drop policy if exists "saved insert own" on public.saved_events;
create policy "saved insert own" on public.saved_events for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "saved delete own" on public.saved_events;
create policy "saved delete own" on public.saved_events for delete to authenticated using (user_id = auth.uid());

-- Friendships: both people see the row; only the requester creates it (as pending); only the
-- addressee accepts it; either person removes it.
drop policy if exists "friends read" on public.friendships;
create policy "friends read" on public.friendships for select to authenticated using (auth.uid() in (requester, addressee));
drop policy if exists "friends request" on public.friendships;
create policy "friends request" on public.friendships for insert to authenticated with check (requester = auth.uid() and status = 'pending');
drop policy if exists "friends accept" on public.friendships;
create policy "friends accept" on public.friendships for update to authenticated using (addressee = auth.uid()) with check (addressee = auth.uid() and status = 'accepted');
drop policy if exists "friends remove" on public.friendships;
create policy "friends remove" on public.friendships for delete to authenticated using (auth.uid() in (requester, addressee));

-- Username check for the sign-up form (works before the account exists).
create or replace function public.username_available(name text) returns boolean
language sql stable security definer set search_path = public as $$
  select name ~ '^[a-z0-9_]{3,20}$' and not exists (select 1 from profiles where username = name);
$$;

revoke all on function public.are_friends(uuid, uuid) from public, anon;
grant execute on function public.are_friends(uuid, uuid) to authenticated;
grant execute on function public.username_available(text) to anon, authenticated;
grant select, insert, update (username) on public.profiles to authenticated;
grant select, insert, delete on public.saved_events to authenticated;
grant select, insert, delete, update (status) on public.friendships to authenticated;

-- Make the new tables visible to the API right away.
notify pgrst, 'reload schema';
