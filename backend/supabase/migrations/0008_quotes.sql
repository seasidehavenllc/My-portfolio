-- Custom quotes for studio clients.
-- Run once in the SQL Editor (see backend/README.md, "Custom quotes"). Safe to run again.
--
-- Two tables, both private: only the `quotes` and `stripe` functions (service role) read or write them.
-- Nobody can reach them from a browser directly, not even signed-in customers.
--
--   quote_requests   what visitors send from "Get a quote" on the website or in the app
--   quotes           the priced quotes you build in quotes.html. Each has a long random token; the
--                    client opens quote.html?q=<token> (no account needed), accepts it and pays by card.
--
-- A quote's life: draft -> sent -> viewed -> accepted -> deposit_paid -> balance_due -> paid
-- (or declined / cancelled). Amounts are in cents and are worked out by the quotes function, never
-- taken from the browser.

create table if not exists public.quote_requests (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  user_id uuid references auth.users (id) on delete set null,
  name text not null check (char_length(name) between 1 and 200),
  biz text check (biz is null or char_length(biz) <= 200),
  email text not null check (char_length(email) between 3 and 320),
  phone text check (phone is null or char_length(phone) <= 60),
  website text check (website is null or char_length(website) <= 300),
  need text check (need is null or char_length(need) <= 200),
  timeline text check (timeline is null or char_length(timeline) <= 100),
  message text check (message is null or char_length(message) <= 5000),
  details text check (details is null or char_length(details) <= 5000),
  source text check (source is null or char_length(source) <= 20),
  status text not null default 'new' check (status in ('new', 'quoted', 'closed')),
  ip_hash text
);
create index if not exists quote_requests_created_idx on public.quote_requests (created_at desc);
create index if not exists quote_requests_ip_idx on public.quote_requests (ip_hash, created_at desc);

create sequence if not exists public.quote_number_seq start 1001;

create table if not exists public.quotes (
  id uuid primary key default gen_random_uuid(),
  number integer not null unique default nextval('public.quote_number_seq'),
  token text not null unique check (char_length(token) >= 32),
  request uuid references public.quote_requests (id) on delete set null,
  status text not null default 'draft'
    check (status in ('draft', 'sent', 'viewed', 'accepted', 'deposit_paid', 'balance_due', 'paid', 'declined', 'cancelled')),
  client_name text not null check (char_length(client_name) between 1 and 200),
  client_biz text check (client_biz is null or char_length(client_biz) <= 200),
  client_email text check (client_email is null or char_length(client_email) <= 320),
  client_phone text check (client_phone is null or char_length(client_phone) <= 60),
  title text not null default 'Website project' check (char_length(title) between 1 and 200),
  intro text check (intro is null or char_length(intro) <= 4000),
  terms text check (terms is null or char_length(terms) <= 4000),
  -- [{ "name": "Revamp Plus", "desc": "...", "cents": 179900, "qty": 1 }]
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  deposit_pct integer not null default 50 check (deposit_pct between 10 and 100),
  -- an optional monthly care plan, { "name": "Care plan", "desc": "...", "cents": 3900 }
  care jsonb check (care is null or jsonb_typeof(care) = 'object'),
  care_chosen boolean not null default false,
  expires_on date,
  total_cents integer not null default 0 check (total_cents >= 0),
  deposit_cents integer not null default 0 check (deposit_cents >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  sent_at timestamptz,
  viewed_at timestamptz,
  accepted_at timestamptz,
  accepted_name text check (accepted_name is null or char_length(accepted_name) <= 200),
  declined_at timestamptz,
  decline_reason text check (decline_reason is null or char_length(decline_reason) <= 2000),
  deposit_paid_at timestamptz,
  balance_requested_at timestamptz,
  paid_at timestamptz,
  deposit_session text,
  balance_session text,
  stripe_customer text,
  care_subscription text
);
create index if not exists quotes_created_idx on public.quotes (created_at desc);

alter table public.quote_requests enable row level security;
alter table public.quotes enable row level security;
revoke all on public.quote_requests, public.quotes from anon, authenticated;
revoke all on sequence public.quote_number_seq from anon, authenticated;
