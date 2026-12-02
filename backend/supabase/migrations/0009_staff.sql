-- Staff roles: admins, managers and customer service.
-- Run once in the SQL Editor, after 0008. Then deploy the new `staff` function and redeploy `quotes`
-- (see backend/README.md, "Staff").
--
-- Who is staff is decided by the email someone signs in with (it must be confirmed):
--   admin     everything, including adding and removing staff. ADMIN_EMAIL (and anyone in ADMIN_ACCOUNTS)
--             is always an admin and can't be removed from here.
--   manager   quotes (build, send, mark paid), approving or taking down sites, and everything support does.
--   support   customer service: look up members and their sites, send password resets, add notes,
--             see reports and quote requests. Can't change prices or take sites down.
-- You can add someone before they make an account; their role starts working when they sign up
-- with that email. Only the staff and quotes functions (service role) read these tables.

create table if not exists public.staff (
  email text primary key check (email = lower(email) and email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' and char_length(email) <= 320),
  role text not null check (role in ('admin', 'manager', 'support')),
  name text check (name is null or char_length(name) <= 120),
  added_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.staff enable row level security;
revoke all on public.staff from anon, authenticated;

-- Notes staff leave on a member's account ("called about billing, sent reset").
create table if not exists public.member_notes (
  id uuid primary key default gen_random_uuid(),
  member uuid not null references auth.users (id) on delete cascade,
  author text not null,
  body text not null check (char_length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index if not exists member_notes_member_idx on public.member_notes (member, created_at desc);
alter table public.member_notes enable row level security;
revoke all on public.member_notes from anon, authenticated;

-- What staff did, newest first (admins see it on the Staff page).
create table if not exists public.staff_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor text not null,
  action text not null,
  target text,
  detail text
);
create index if not exists staff_log_at_idx on public.staff_log (at desc);
alter table public.staff_log enable row level security;
revoke all on public.staff_log from anon, authenticated;

-- Find members by email, or by a site's name, address or domain. Only the staff function may call it.
create or replace function public.staff_find_members(q text) returns table (
  id uuid, email text, created_at timestamptz, last_sign_in_at timestamptz, sites bigint, paid bigint
)
language sql stable security definer set search_path = '' as $$
  with term as (select lower(trim(q)) as t)
  select u.id, u.email::text, u.created_at, u.last_sign_in_at,
    (select count(*) from public.sites s where s.owner = u.id),
    (select count(*) from public.sites s where s.owner = u.id and s.plan <> 'free')
  from auth.users u, term
  where char_length(term.t) >= 2 and (
    lower(u.email) like '%' || term.t || '%'
    or exists (select 1 from public.sites s where s.owner = u.id
               and (lower(s.name) like '%' || term.t || '%' or s.slug like '%' || term.t || '%' or s.custom_domain like '%' || term.t || '%')))
  order by u.last_sign_in_at desc nulls last
  limit 30
$$;
revoke all on function public.staff_find_members(text) from public, anon, authenticated;
grant execute on function public.staff_find_members(text) to service_role;
