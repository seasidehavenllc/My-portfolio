// Staff tools (staff.html): customer service, site reports and the staff list.
//
// Roles (migration 0009). Each one can do everything the roles below it can:
//   admin     ADMIN_EMAIL, anyone in ADMIN_ACCOUNTS, and anyone added here as an admin.
//             Adds and removes staff, sees the activity log and Stripe links.
//   manager   approves or takes down sites; builds, sends and marks quotes paid (in the quotes function).
//   support   customer service: finds members and their sites, sends password resets, leaves notes,
//             sees reports and quote requests.
//
//   POST {action:"whoami"}                      {role, email} (role is null for everyone else)
//   support:  find {q}, member {id}, reset {id}, note {id, body}, delNote {id}, reports
//   manager:  review {site, review: ok | held | suspended}
//   admin:    team, addStaff {email, role, name}, removeStaff {email}, log
//
// Secrets: it uses the ones already set (ADMIN_EMAIL, ADMIN_ACCOUNTS, SAFETY_SECRET, RESEND_API_KEY,
// MAIL_FROM, SITE_URL, SITES_DOMAIN). SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
// Deploy with Verify JWT off (it checks the sign-in itself).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const SAFETY = Deno.env.get("SUPABASE_URL")!.replace(/\/$/, "") + "/functions/v1/safety";
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const fail = (error: string, status = 400) => json({ error }, status);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const clip = (v: unknown, n: number) => String(v ?? "").replace(/\u0000/g, "").trim().slice(0, n);
const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const SITE = (Deno.env.get("SITE_URL") || "https://studios.seasidehavenllc.com/").replace(/\/?$/, "/");
const DOMAIN = Deno.env.get("SITES_DOMAIN") || "seasidehavenllc.com";
const ROLES = ["support", "manager", "admin"] as const;
type Role = typeof ROLES[number];
const RANK: Record<Role, number> = { support: 1, manager: 2, admin: 3 };
const NAMES: Record<Role, string> = { admin: "Admin", manager: "Manager", support: "Customer service" };
const later = (p: Promise<unknown>) => {
  const w = p.catch(e => console.error("later", e));
  // deno-lint-ignore no-explicit-any
  (globalThis as any).EdgeRuntime?.waitUntil?.(w);
};

// ---------- who is calling, and what they may do ----------
// The same rules live in the quotes function; change both together.
const owners = () => [Deno.env.get("ADMIN_EMAIL") ?? "", Deno.env.get("ADMIN_ACCOUNTS") ?? ""].join(",")
  .split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
type User = { id: string; email?: string; email_confirmed_at?: string | null };
async function caller(req: Request): Promise<User | null> {
  const t = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!t || t.startsWith("sb_")) return null;
  const { data } = await db.auth.getUser(t);
  return (data?.user as User) ?? null;
}
async function roleOf(user: User | null): Promise<Role | null> {
  if (!user?.email || !user.email_confirmed_at) return null;
  const email = user.email.toLowerCase();
  if (owners().includes(email)) return "admin";
  const { data } = await db.from("staff").select("role").eq("email", email).maybeSingle();
  return (data?.role as Role) ?? null;
}
async function log(actor: string, action: string, target?: string | null, detail?: string | null) {
  const { error } = await db.from("staff_log").insert({ actor, action, target: target ?? null, detail: detail ?? null });
  if (error) console.error("staff_log", error);
}

// ---------- email (Resend), for welcoming new staff ----------
async function mail(to: string, subject: string, body: string) {
  const key = Deno.env.get("RESEND_API_KEY"), from = Deno.env.get("MAIL_FROM");
  if (!key || !from) { console.log("staff email (not sent, email not set up):", subject); return false; }
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST", signal: AbortSignal.timeout(6000),
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [to], subject, html: `<div style="font:15px/1.55 -apple-system,Segoe UI,sans-serif;color:#111;max-width:600px">${body}</div>` }),
  }).catch(e => { console.error("resend", e); return null; });
  if (r && !r.ok) console.error("resend", r.status, await r.text().catch(() => ""));
  return !!r?.ok;
}

// a safe, text-only view of a site's page (the safety function serves it); signed so it can't be guessed
async function viewLink(site: string) {
  const secret = Deno.env.get("SAFETY_SECRET") ?? "";
  if (secret.length < 16) return null;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(site + ":view"));
  return `${SAFETY}?view=${site}&sig=${[...new Uint8Array(mac)].map(b => b.toString(16).padStart(2, "0")).join("")}`;
}

type Site = { id: string; owner: string; name: string; slug: string; custom_domain: string | null; plan: string; tier?: string; review: string; owned?: boolean; published_at: string | null; created_at: string; updated_at: string; stripe_customer?: string | null };
const addr = (s: Pick<Site, "slug" | "custom_domain">) => s.custom_domain || `${s.slug}.${DOMAIN}`;
const SITE_COLS = "id, owner, name, slug, custom_domain, plan, tier, review, owned, published_at, created_at, updated_at, stripe_customer";

// ---------- customer service ----------
async function find(b: Record<string, unknown>) {
  const q = clip(b.q, 120);
  if (q.length < 2) return json({ members: [] });
  if (UUID.test(q)) {
    const { data } = await db.auth.admin.getUserById(q);
    const u = data?.user;
    return json({ members: u ? [{ id: u.id, email: u.email, created_at: u.created_at, last_sign_in_at: u.last_sign_in_at, sites: null, paid: null }] : [] });
  }
  const { data, error } = await db.rpc("staff_find_members", { q });
  if (error) { console.error(error); return fail("Couldn't search. Has migration 0009 been run?", 500); }
  return json({ members: data ?? [] });
}

async function member(b: Record<string, unknown>, role: Role) {
  const id = String(b.id ?? "");
  if (!UUID.test(id)) return fail("Missing member");
  const { data: got } = await db.auth.admin.getUserById(id);
  const u = got?.user;
  if (!u) return fail("That account was deleted.", 404);
  const email = (u.email ?? "").toLowerCase();
  const [sites, notes, reqs, quotes] = await Promise.all([
    db.from("sites").select(SITE_COLS).eq("owner", id).order("created_at", { ascending: false }),
    db.from("member_notes").select("id, author, body, created_at").eq("member", id).order("created_at", { ascending: false }).limit(100),
    db.from("quote_requests").select("id, created_at, need, status, message").eq("email", email).order("created_at", { ascending: false }).limit(20),
    db.from("quotes").select("id, number, title, status, total_cents, created_at").eq("client_email", email).order("created_at", { ascending: false }).limit(20),
  ]);
  const list = (sites.data ?? []) as Site[];
  const ids = list.map(s => s.id);
  const month = new Date(Date.now() - 30 * 86400_000).toISOString();
  const [reports, unread] = ids.length ? await Promise.all([
    db.from("site_reports").select("site").in("site", ids).gte("created_at", month),
    db.from("form_messages").select("site").in("site", ids).eq("read", false),
  ]) : [{ data: [] }, { data: [] }];
  const count = (rows: { site: string }[] | null, site: string) => (rows ?? []).filter(r => r.site === site).length;
  const manager = RANK[role] >= RANK.manager;
  return json({
    member: {
      id: u.id, email: u.email, created_at: u.created_at, last_sign_in_at: u.last_sign_in_at,
      confirmed: !!u.email_confirmed_at, staff: owners().includes(email) ? "admin" : (await db.from("staff").select("role").eq("email", email).maybeSingle()).data?.role ?? null,
    },
    sites: list.map(s => ({
      id: s.id, name: s.name, address: addr(s), plan: s.plan, tier: s.tier, review: s.review, owned: s.owned,
      published_at: s.published_at, created_at: s.created_at, updated_at: s.updated_at,
      reports: count(reports.data as { site: string }[], s.id), unread: count(unread.data as { site: string }[], s.id),
      // billing details only for managers and admins
      stripe: manager && s.stripe_customer ? `https://dashboard.stripe.com/customers/${s.stripe_customer}` : null,
    })),
    notes: notes.data ?? [], requests: reqs.data ?? [], quotes: quotes.data ?? [],
  });
}

async function reset(b: Record<string, unknown>, me: string) {
  const id = String(b.id ?? "");
  if (!UUID.test(id)) return fail("Missing member");
  const { data } = await db.auth.admin.getUserById(id);
  const email = data?.user?.email;
  if (!email) return fail("That account has no email.", 404);
  const { error } = await db.auth.resetPasswordForEmail(email, { redirectTo: SITE + "account.html" });
  if (error) { console.error(error); return fail(/rate|seconds/i.test(error.message) ? "A reset was just sent. Please wait a minute before sending another." : "Couldn't send the reset email.", 500); }
  await log(me, "Sent password reset", email);
  return json({ ok: true, email });
}

async function note(b: Record<string, unknown>, me: string) {
  const id = String(b.id ?? ""), body = clip(b.body, 4000);
  if (!UUID.test(id)) return fail("Missing member");
  if (!body) return fail("Write a note first.");
  const { data, error } = await db.from("member_notes").insert({ member: id, author: me, body }).select("id, author, body, created_at").single();
  if (error) { console.error(error); return fail("Couldn't save the note. Has migration 0009 been run?", 500); }
  return json({ note: data });
}

async function delNote(b: Record<string, unknown>, me: string, role: Role) {
  const id = String(b.id ?? "");
  if (!UUID.test(id)) return fail("Missing note");
  const { data: n } = await db.from("member_notes").select("author").eq("id", id).maybeSingle();
  if (!n) return json({ ok: true });
  if (n.author !== me && role !== "admin") return fail("Only the person who wrote a note (or an admin) can delete it.", 403);
  await db.from("member_notes").delete().eq("id", id);
  return json({ ok: true });
}

// sites waiting for a decision, and what people reported in the last 30 days
async function reports() {
  const month = new Date(Date.now() - 30 * 86400_000).toISOString();
  const [held, recent] = await Promise.all([
    db.from("sites").select(SITE_COLS).in("review", ["held", "pending", "suspended"]).order("updated_at", { ascending: false }).limit(100),
    db.from("site_reports").select("id, site, reason, details, reporter_email, created_at").gte("created_at", month).order("created_at", { ascending: false }).limit(300),
  ]);
  if (held.error || recent.error) { console.error(held.error ?? recent.error); return fail("Couldn't load reports.", 500); }
  const ids = [...new Set([...(held.data ?? []).map(s => s.id), ...(recent.data ?? []).map(r => r.site)])];
  const { data: sites } = ids.length ? await db.from("sites").select(SITE_COLS).in("id", ids) : { data: [] };
  const owners = [...new Set((sites ?? []).map(s => s.owner))];
  const emails: Record<string, string> = {};
  await Promise.all(owners.map(async o => { const { data } = await db.auth.admin.getUserById(o); emails[o] = data?.user?.email ?? ""; }));
  const out = await Promise.all(((sites ?? []) as Site[]).map(async s => ({
    id: s.id, name: s.name, address: addr(s), plan: s.plan, review: s.review, owner: s.owner, owner_email: emails[s.owner] ?? "",
    updated_at: s.updated_at, view: await viewLink(s.id),
    reports: (recent.data ?? []).filter(r => r.site === s.id).map(({ site: _s, ...r }) => r),
  })));
  // waiting for a decision first, then the most reported
  const order: Record<string, number> = { held: 0, pending: 1, ok: 2, suspended: 3 };
  out.sort((a, b) => (order[a.review] - order[b.review]) || (b.reports.length - a.reports.length));
  return json({ sites: out });
}

async function review(b: Record<string, unknown>, me: string) {
  const site = String(b.site ?? ""), to = String(b.review ?? "");
  if (!UUID.test(site) || !["ok", "held", "suspended"].includes(to)) return fail("Bad request");
  const { data, error } = await db.from("sites").update({ review: to }).eq("id", site).select("name, slug, custom_domain").maybeSingle();
  if (error || !data) return fail("Couldn't find that site. It may have been deleted.", 404);
  await log(me, to === "ok" ? "Put a site online" : to === "held" ? "Held a site for review" : "Took a site down", addr(data), clip(b.why, 300) || null);
  return json({ ok: true });
}

// ---------- admin: the staff list ----------
async function team() {
  const { data, error } = await db.from("staff").select("email, role, name, added_by, created_at").order("created_at");
  if (error) { console.error(error); return fail("Couldn't load staff. Has migration 0009 been run?", 500); }
  const fixed = owners();
  return json({
    staff: [
      ...fixed.map(email => ({ email, role: "admin", name: null, owner: true })),
      ...(data ?? []).filter(s => !fixed.includes(s.email)),
    ],
  });
}

async function addStaff(b: Record<string, unknown>, me: string) {
  const email = clip(b.email, 320).toLowerCase(), role = String(b.role ?? "") as Role, name = clip(b.name, 120) || null;
  if (!EMAIL.test(email)) return fail("That email doesn't look right.");
  if (!ROLES.includes(role)) return fail("Pick a role.");
  if (owners().includes(email)) return fail("That's an owner account (ADMIN_EMAIL or ADMIN_ACCOUNTS in Supabase). It's always an admin.", 409);
  if (email === me) return fail("You can't change your own role. Ask another admin.", 409);
  const { data: cur } = await db.from("staff").select("role").eq("email", email).maybeSingle();
  const { error } = await db.from("staff").upsert({ email, role, name, added_by: cur ? undefined : me, updated_at: new Date().toISOString() }, { onConflict: "email" });
  if (error) { console.error(error); return fail("Couldn't save. Has migration 0009 been run?", 500); }
  await log(me, cur ? `Changed role to ${NAMES[role]}` : `Added as ${NAMES[role]}`, email);
  let emailed = false;
  if (!cur && b.notify !== false) {
    emailed = await mail(email, "You've been added to the Seaside Haven Studios team",
      `<h2 style="margin:0 0 10px">Welcome${name ? ", " + esc(name.split(" ")[0]) : ""}!</h2><p>You've been added to the Seaside Haven Studios team as <b>${NAMES[role]}</b>.</p>` +
      `<p>Sign in with this email address (${esc(email)}) on the website or in the app. If you don't have an account yet, create one with this email. Then open <b>Account</b> and tap <b>Staff tools</b>.</p>` +
      `<p style="margin:22px 0"><a href="${SITE}account.html?next=staff.html" style="display:inline-block;background:#0B8FA6;color:#fff;padding:12px 20px;border-radius:999px;text-decoration:none;font-weight:600">Sign in</a></p>`);
  }
  return json({ ok: true, emailed });
}

async function removeStaff(b: Record<string, unknown>, me: string) {
  const email = clip(b.email, 320).toLowerCase();
  if (owners().includes(email)) return fail("That's an owner account. Change ADMIN_EMAIL or ADMIN_ACCOUNTS in Supabase to remove it.", 409);
  if (email === me) return fail("You can't remove yourself. Ask another admin.", 409);
  await db.from("staff").delete().eq("email", email);
  await log(me, "Removed from staff", email);
  return json({ ok: true });
}

async function activity() {
  const { data, error } = await db.from("staff_log").select("at, actor, action, target, detail").order("at", { ascending: false }).limit(200);
  if (error) { console.error(error); return fail("Couldn't load activity.", 500); }
  return json({ log: data ?? [] });
}

// ---------- routing ----------
const NEEDS: Record<string, Role> = {
  find: "support", member: "support", reset: "support", note: "support", delNote: "support", reports: "support",
  review: "manager",
  team: "admin", addStaff: "admin", removeStaff: "admin", log: "admin",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return fail("Method not allowed", 405);
  let b: Record<string, unknown>;
  try { b = await req.json(); } catch (_) { return fail("Bad request"); }
  try {
    const user = await caller(req);
    const role = await roleOf(user);
    if (b.action === "whoami") return json({ role, email: user?.email ?? null });
    const need = NEEDS[String(b.action)];
    if (!need) return fail("Unknown action");
    if (!user) return fail("Please sign in again.", 401);
    if (!role || RANK[role] < RANK[need]) return fail(role ? `That needs the ${NAMES[need]} role or higher.` : "This is for Seaside Haven staff only.", 403);
    const me = user.email!.toLowerCase();
    switch (b.action) {
      case "find": return await find(b);
      case "member": return await member(b, role);
      case "reset": return await reset(b, me);
      case "note": return await note(b, me);
      case "delNote": return await delNote(b, me, role);
      case "reports": return await reports();
      case "review": return await review(b, me);
      case "team": return await team();
      case "addStaff": return await addStaff(b, me);
      case "removeStaff": return await removeStaff(b, me);
      case "log": return await activity();
    }
    return fail("Unknown action");
  } catch (e) {
    console.error(e);
    return fail("Something went wrong. Please try again.", 500);
  }
});
