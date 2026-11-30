-- Two fixes. Run once in the SQL Editor, after 0005 (see backend/README.md, "Update of December 2026").
--
-- 1. A site bought outright stays bought.
--    Until now "bought outright" was only the plan 'owned'. If an owned site later took a monthly plan
--    and then cancelled it, the cancellation set the plan to 'free' and the customer lost the download
--    they had paid for. From here a separate `owned` flag remembers the purchase for good:
--      * the Stripe function sets it when the one-time "Own it" payment goes through
--      * cancelling a monthly plan puts an owned site back on 'owned', not 'free'
--      * site_download() lets owners of an owned site download it whatever plan it is on now
--
-- 2. The free-plan badge links to the studio site's real address (it still pointed at the old
--    github.io address).

alter table public.sites add column if not exists owned boolean not null default false;
update public.sites set owned = true where plan = 'owned' and not owned;

-- customers can read the flag (the dashboard shows Download), never change it
grant select (owned) on public.sites to authenticated;

create or replace function public.site_download(site uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  p text;
  o boolean;
  h text;
begin
  select s.plan, s.owned, s.html into p, o, h from public.sites s where s.id = site and s.owner = (select auth.uid());
  if not found then
    raise exception 'That site isn''t in your account.';
  end if;
  if p <> 'owned' and not o then
    raise exception 'Downloading your site comes with Own it, the one-time plan. Buy this site outright to download it.';
  end if;
  return h;
end $$;
revoke all on function public.site_download(uuid) from public;
revoke execute on function public.site_download(uuid) from anon;
grant execute on function public.site_download(uuid) to authenticated;

create or replace function public.free_limits() returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'sites', 1,
    'templates', jsonb_build_array('harbor', 'ember', 'velvet', 'pulse', 'counsel', 'bloom', 'tide', 'saltwater', 'driftwood'),
    'badge', '<a href="https://studios.seasidehavenllc.com/?ref=badge" target="_blank" rel="noopener" style="position:fixed;right:12px;bottom:12px;z-index:2147483647;display:inline-flex;align-items:center;padding:8px 13px;border-radius:999px;background:#05080C;color:#F4F7F8;font:600 12px/1 system-ui,-apple-system,Segoe UI,sans-serif;letter-spacing:0;text-decoration:none;border:1px solid rgba(255,255,255,.16);box-shadow:0 6px 18px rgba(0,0,0,.35)">Made with Seaside Haven Studios</a>'
  )
$$;
revoke all on function public.free_limits() from public;
grant execute on function public.free_limits() to anon, authenticated;
