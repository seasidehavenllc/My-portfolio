-- Safety: keep scam pages off customer sites.
-- Run once in the SQL Editor, after 0006, and only AFTER deploying the new `safety` function
-- (see backend/README.md, "Safety"). Free sites wait for that function's check before they go live.
--
-- Every site gets a review state:
--   ok         served normally (every existing site starts here)
--   pending    just published on the Free plan; the safety function checks it within seconds
--   held       the page looks like a scam (asks for passwords, bank or card details...) or was reported
--              several times; offline until you approve it from the email you get
--   suspended  taken down by you or by Google Safe Browsing; republishing doesn't bring it back
-- Customers can read their site's state (the dashboard shows it) but never change it.

alter table public.sites add column if not exists review text not null default 'ok'
  check (review in ('ok', 'pending', 'held', 'suspended'));
grant select (review) on public.sites to authenticated;

-- Reports from "Report this site". Only the safety function (service role) reads and writes them.
create table if not exists public.site_reports (
  id uuid primary key default gen_random_uuid(),
  site uuid not null references public.sites (id) on delete cascade,
  reason text not null check (char_length(reason) between 1 and 40),
  details text check (details is null or char_length(details) <= 2000),
  reporter_email text check (reporter_email is null or char_length(reporter_email) <= 320),
  ip_hash text,
  created_at timestamptz not null default now()
);
create index if not exists site_reports_site_idx on public.site_reports (site, created_at desc);
create index if not exists site_reports_ip_idx on public.site_reports (ip_hash, created_at desc);
alter table public.site_reports enable row level security;
revoke all on public.site_reports from anon, authenticated;

-- Words a site address may not use: well-known brands people impersonate, and the words scam pages use.
create or replace function public.lookalike_slug(slug text) returns boolean
language sql immutable set search_path = '' as $$
  select
    -- a brand on its own, or as one part of the address (paypal, paypal-help, my-chase)
    exists (select 1 from unnest(string_to_array(lower(slug), '-')) part
            where part = any (array['paypal','apple','icloud','itunes','google','gmail','microsoft','outlook','office365',
              'hotmail','amazon','aws','netflix','facebook','instagram','whatsapp','meta','chase','wellsfargo','bankofamerica',
              'citi','citibank','usbank','capitalone','amex','americanexpress','venmo','cashapp','zelle','coinbase',
              'binance','kraken','metamask','trustwallet','irs','usps','fedex','ups','dhl','walmart','ebay',
              'steam','roblox','docusign','dropbox','adobe','att','verizon','tmobile','comcast','xfinity','geico',
              'seasidehaven','seasidehavenllc']))
    -- a scam word anywhere in it (secure-login, verifyaccount, wallet-recovery)
    or lower(slug) ~ '(log-?in|sign-?in|verif|secure-?(login|account|pay|bank|update)|wallet|passw|2fa|kyc|refund-?claim|account-?(update|locked|suspend)|support-?team|helpdesk|billing-?update|airdrop|giveaway)'
$$;

-- Does a published page look like a scam? Looks at the words on the page, not the design.
create or replace function public.page_looks_unsafe(html text) returns boolean
language sql immutable set search_path = '' as $$
  select lower(coalesce(html, '')) ~ (
    'verify your (account|identity|payment)|confirm your (account|identity|billing|payment)|'
    'your account (has been|was|is) (suspended|locked|limited|disabled|restricted)|unusual (sign-?in )?activity|'
    'social security number|routing number|card number|cvv|security code on the back|'
    'seed phrase|recovery phrase|secret phrase|private key|connect your wallet|wallet connect|'
    'enter your password|re-?enter your password|update your payment|claim your (prize|reward|refund)|'
    'gift ?card (code|number)|wire transfer.{0,40}(urgent|immediately)'
  )
$$;

create or replace function public.sites_safety() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  confirmed timestamptz;
  made_today int;
begin
  -- look-alike addresses
  if (tg_op = 'INSERT' or new.slug is distinct from old.slug) and public.lookalike_slug(new.slug) then
    raise exception 'That address is reserved. Please pick another.';
  end if;

  -- brand-new accounts: a few new sites a day (this only applies to customers, not to the studio's
  -- own functions, which run without a signed-in user)
  if tg_op = 'INSERT' and (select auth.uid()) is not null then
    select count(*) into made_today from public.sites s where s.owner = new.owner and s.created_at > now() - interval '1 day';
    if made_today >= 3 then
      raise exception 'You can make 3 new sites a day. Please try again tomorrow, or edit one of your sites.';
    end if;
  end if;

  -- publishing (a new or changed page that is online)
  if new.html is not null and new.published_at is not null
     and (tg_op = 'INSERT' or new.html is distinct from old.html or new.published_at is distinct from old.published_at) then
    if (select auth.uid()) is not null then
      select u.email_confirmed_at into confirmed from auth.users u where u.id = new.owner;
      if confirmed is null then
        raise exception 'Please confirm your email first. Check your inbox for our code, then publish again.';
      end if;
    end if;
    if tg_op = 'UPDATE' and old.review = 'suspended' then
      new.review := 'suspended';  -- a taken-down site stays down until the studio brings it back
    elsif public.page_looks_unsafe(new.html) then
      new.review := 'held';
    elsif new.plan = 'free' then
      new.review := 'pending';    -- the safety function checks it and switches it on within seconds
    else
      new.review := case when tg_op = 'UPDATE' and old.review = 'held' then 'held' else 'ok' end;
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.sites_safety() from anon, authenticated, public;

drop trigger if exists sites_safety on public.sites;
-- runs after sites_guard (triggers run in name order), so the Free plan checks come first
create trigger sites_safety before insert or update on public.sites
  for each row execute function public.sites_safety();

-- The publishing service now only serves sites whose review is 'ok'.
create or replace function public.site_html(sub text default null, domain text default null) returns text
language sql stable security definer set search_path = '' as $$
  select case when s.plan = 'free' then s.html || coalesce(public.free_limits()->>'badge', '') else s.html end
  from public.sites s
  where s.html is not null and s.review = 'ok'
    and ((s.plan = 'monthly' and ((sub is not null and s.slug = lower(sub)) or (domain is not null and s.custom_domain = lower(domain))))
      or (s.plan = 'free' and s.published_at is not null and sub is not null and s.slug = lower(sub)))
  limit 1
$$;
revoke all on function public.site_html(text, text) from public;
grant execute on function public.site_html(text, text) to anon, authenticated;

-- The free badge now also has a small "Report" link (it opens the studio's report page).
create or replace function public.free_limits() returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'sites', 1,
    'templates', jsonb_build_array('harbor', 'ember', 'velvet', 'pulse', 'counsel', 'bloom', 'tide', 'saltwater', 'driftwood'),
    'badge', '<div style="position:fixed;right:12px;bottom:12px;z-index:2147483647;display:inline-flex;align-items:center;gap:2px;padding:4px;border-radius:999px;background:#05080C;border:1px solid rgba(255,255,255,.16);box-shadow:0 6px 18px rgba(0,0,0,.35);font:600 12px/1 system-ui,-apple-system,Segoe UI,sans-serif;letter-spacing:0"><a href="https://studios.seasidehavenllc.com/?ref=badge" target="_blank" rel="noopener" style="padding:5px 9px;color:#F4F7F8;text-decoration:none">Made with Seaside Haven Studios</a><a href="/__report" rel="nofollow" style="padding:5px 9px;border-radius:999px;color:#A9B4BC;text-decoration:none;font-weight:500">Report</a></div>'
  )
$$;
revoke all on function public.free_limits() from public;
grant execute on function public.free_limits() to anon, authenticated;
