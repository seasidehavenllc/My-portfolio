// Custom quotes for studio clients. One function for both sides:
//
// Anyone (website and app, no account needed):
//   POST {action:"request", name, email, ...}   "Get a quote": saves the request and emails you
//   POST {action:"view", token}                 the client's quote page (quote.html?q=<token>)
//   POST {action:"accept", token, name, care}   the client accepts, typing their name as a signature
//   POST {action:"decline", token, reason}      the client says no thanks
// Paying the deposit and the balance happens in the `stripe` function (action "quotePay").
//
// Staff only (roles from migration 0009, the same rules as the staff function):
//   customer service: list, requestStatus (see requests and quotes, close or reopen a request)
//   manager, admin:   save, send, requestBalance, markPaid, cancel, remove
//   whoami tells the page which of those the signed-in person has.
//
// Secrets (Supabase, Edge Functions, Secrets):
//   ADMIN_EMAIL      already set for the safety function: new requests and accepted quotes are emailed here,
//                    and an account signed in with this email is always an admin.
//   ADMIN_ACCOUNTS   optional: other sign-in emails that are always admins, separated by commas.
//                    Everyone else is added on the Staff page (staff.html).
//   RESEND_API_KEY, MAIL_FROM   the same ones the forms function uses. Without them nothing is emailed,
//                    but every request still lands in quotes.html and you can send quote links yourself.
//   SITE_URL         optional, default https://studios.seasidehavenllc.com/ (where quote links point)
//   SAFETY_SECRET    already set; used here to hash visitors' IP addresses for the flood limit.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase. Deploy with Verify JWT off.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const fail = (error: string, status = 400) => json({ error }, status);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TOKEN = /^[A-Za-z0-9_-]{32,80}$/;
const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const clip = (v: unknown, n: number) => String(v ?? "").replace(/\u0000/g, "").trim().slice(0, n);
const orNull = (v: string) => v || null;
const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const money = (c: number) => "$" + (c / 100).toLocaleString("en-US", { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 });
const SITE = (Deno.env.get("SITE_URL") || "https://studios.seasidehavenllc.com/").replace(/\/?$/, "/");
const link = (token: string) => `${SITE}quote.html?q=${token}`;

// ---------- email (Resend) ----------
async function mail(to: string, subject: string, body: string, replyTo?: string) {
  const key = Deno.env.get("RESEND_API_KEY"), from = Deno.env.get("MAIL_FROM");
  if (!key || !from || !to) { console.log("quote email (not sent, email not set up):", subject); return false; }
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST", signal: AbortSignal.timeout(6000),
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [to], subject, reply_to: replyTo, html: `<div style="font:15px/1.55 -apple-system,Segoe UI,sans-serif;color:#111;max-width:600px">${body}</div>` }),
  }).catch(e => { console.error("resend", e); return null; });
  if (r && !r.ok) console.error("resend", r.status, await r.text().catch(() => ""));
  return !!r?.ok;
}
const button = (href: string, text: string) => `<p style="margin:22px 0"><a href="${esc(href)}" style="display:inline-block;background:#0B8FA6;color:#fff;padding:12px 20px;border-radius:999px;text-decoration:none;font-weight:600">${esc(text)}</a></p>`;
const adminTo = () => (Deno.env.get("ADMIN_EMAIL") ?? "").split(",")[0].trim();
const later = (p: Promise<unknown>) => {
  const w = p.catch(e => console.error("email", e));
  // deno-lint-ignore no-explicit-any
  (globalThis as any).EdgeRuntime?.waitUntil?.(w);
};

// ---------- who is calling ----------
async function caller(req: Request) {
  const t = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!t || t.startsWith("sb_")) return null;
  const { data } = await db.auth.getUser(t);
  return data?.user ?? null;
}
// The same rules live in the staff function; change both together.
type Role = "support" | "manager" | "admin";
const RANK: Record<Role, number> = { support: 1, manager: 2, admin: 3 };
async function roleOf(user: { email?: string; email_confirmed_at?: string | null } | null): Promise<Role | null> {
  if (!user?.email || !user.email_confirmed_at) return null;
  const email = user.email.toLowerCase();
  const owners = [Deno.env.get("ADMIN_EMAIL") ?? "", Deno.env.get("ADMIN_ACCOUNTS") ?? ""].join(",")
    .split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
  if (owners.includes(email)) return "admin";
  const { data, error } = await db.from("staff").select("role").eq("email", email).maybeSingle();
  if (error) return null; // migration 0009 not run yet: only the owner accounts above
  return (data?.role as Role) ?? null;
}
async function sha(text: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, "0")).join("");
}
function newToken() {
  const b = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// ---------- quote amounts: always worked out here ----------
type Item = { name: string; desc: string; cents: number; qty: number };
function cleanItems(raw: unknown): Item[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 40).map(r => {
    const o = (r ?? {}) as Record<string, unknown>;
    const cents = Math.round(Number(o.cents));
    const qty = Math.round(Number(o.qty ?? 1));
    return { name: clip(o.name, 200), desc: clip(o.desc, 600), cents: Number.isFinite(cents) ? Math.max(-5_000_000, Math.min(5_000_000, cents)) : 0, qty: Number.isFinite(qty) ? Math.max(1, Math.min(100, qty)) : 1 };
  }).filter(i => i.name);
}
function cleanCare(raw: unknown) {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>, cents = Math.round(Number(o.cents));
  const name = clip(o.name, 120);
  if (!name || !Number.isFinite(cents) || cents < 100 || cents > 100_000) return null;
  return { name, desc: clip(o.desc, 400), cents };
}
function totals(items: Item[], pct: number) {
  const total = Math.max(0, items.reduce((s, i) => s + i.cents * i.qty, 0));
  return { total_cents: total, deposit_cents: Math.round(total * pct / 100) };
}

// What the client sees. Never includes the request, Stripe ids or anything internal.
const PUBLIC = "number, token, status, client_name, client_biz, title, intro, terms, items, deposit_pct, care, care_chosen, expires_on, total_cents, deposit_cents, created_at, sent_at, accepted_at, accepted_name, deposit_paid_at, balance_requested_at, paid_at, declined_at";
const expired = (q: { expires_on: string | null; status: string }) =>
  !!q.expires_on && ["sent", "viewed"].includes(q.status) && new Date(q.expires_on + "T23:59:59Z").getTime() < Date.now();
async function byToken(token: unknown, cols = PUBLIC) {
  const t = String(token ?? "");
  if (!TOKEN.test(t)) return null;
  const { data } = await db.from("quotes").select(cols).eq("token", t).maybeSingle();
  return data as Record<string, any> | null;
}

// ---------- anyone ----------
async function request(req: Request, b: Record<string, unknown>) {
  if (clip(b.hp, 200)) return json({ ok: true }); // a hidden field only bots fill in
  const name = clip(b.name, 200), email = clip(b.email, 320).toLowerCase();
  if (!name) return fail("Please add your name.");
  if (!EMAIL.test(email)) return fail("Please add an email address we can reply to.");
  const ip = await sha((req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() + (Deno.env.get("SAFETY_SECRET") ?? "quotes"));
  const hour = new Date(Date.now() - 3600_000).toISOString();
  const [{ count: mine }, { count: same }, { count: all }] = await Promise.all([
    db.from("quote_requests").select("id", { count: "exact", head: true }).eq("ip_hash", ip).gte("created_at", hour),
    db.from("quote_requests").select("id", { count: "exact", head: true }).eq("email", email).gte("created_at", hour),
    db.from("quote_requests").select("id", { count: "exact", head: true }).gte("created_at", hour),
  ]);
  if ((mine ?? 0) >= 5 || (same ?? 0) >= 3 || (all ?? 0) >= 100) return fail("We've had a lot of requests from you just now. Please email or call us instead.", 429);
  const user = await caller(req);
  const row = {
    user_id: user?.id ?? null, name, email, ip_hash: ip,
    biz: orNull(clip(b.biz, 200)), phone: orNull(clip(b.phone, 60)), website: orNull(clip(b.website, 300)),
    need: orNull(clip(b.need, 200)), timeline: orNull(clip(b.timeline, 100)), message: orNull(clip(b.message, 5000)),
    details: orNull(clip(b.details, 5000)), source: b.source === "app" ? "app" : "web",
  };
  const { data, error } = await db.from("quote_requests").insert(row).select("id").single();
  if (error) { console.error(error); return fail("Couldn't send your request. Please try again, or email us.", 500); }
  // "Contact us" in the app sends help and general questions here too, so they land in the same list
  const help = row.need === "App or site help" || row.need === "General question";
  const lines = [[help ? "Site" : "Business", row.biz], ["Email", email], ["Phone", row.phone], ["Website", row.website], ["Needs", row.need], ["Timeline", row.timeline]]
    .filter(([, v]) => v).map(([k, v]) => `<b>${k}:</b> ${esc(v)}`).join("<br>");
  later(mail(adminTo(), help ? `${row.need === "General question" ? "Question" : "Help request"}: ${name}` : `Quote request: ${row.biz || name}`,
    `<h2 style="margin:0 0 6px">${help ? (row.need === "General question" ? "New question" : "New help request") : "New quote request"}</h2><p style="margin:0 0 14px;color:#555">${esc(name)}${row.source === "app" ? " · from the app" : ""}</p><p>${lines}</p>` +
    (row.message ? `<blockquote style="margin:14px 0;padding:12px 16px;background:#f4f6f7;border-radius:10px;white-space:pre-wrap">${esc(row.message)}</blockquote>` : "") +
    (row.details ? `<pre style="white-space:pre-wrap;font:13px/1.5 ui-monospace,monospace;color:#444">${esc(row.details)}</pre>` : "") +
    button(`${SITE}quotes.html?request=${data.id}`, help ? "Open in Quotes" : "Make a quote"), email));
  return json({ ok: true });
}

async function view(req: Request, b: Record<string, unknown>) {
  const q = await byToken(b.token);
  // you can preview your own drafts from quotes.html, and doing so doesn't count as the client viewing it
  const preview = b.preview === true && !!(await roleOf(await caller(req)));
  if (!q || (!preview && (q.status === "draft" || q.status === "cancelled"))) return fail("This quote isn't available. Please contact us for an up-to-date one.", 404);
  if (q.status === "sent" && !preview) {
    const now = new Date().toISOString();
    await db.from("quotes").update({ status: "viewed", viewed_at: now }).eq("token", q.token).eq("status", "sent");
    q.status = "viewed";
  }
  return json({ quote: { ...q, expired: expired(q as any) } });
}

async function accept(b: Record<string, unknown>) {
  const q = await byToken(b.token, "id, number, token, status, expires_on, client_name, client_biz, client_email, title, total_cents, deposit_cents, care");
  if (!q || !["sent", "viewed"].includes(q.status)) return fail("This quote can't be accepted any more. Please contact us.", 409);
  if (expired(q as any)) return fail("This quote has expired. Please contact us for an up-to-date one.", 409);
  const name = clip(b.name, 200);
  if (name.length < 2) return fail("Please type your full name to accept.");
  const care = !!q.care && b.care === true;
  const { error } = await db.from("quotes").update({ status: "accepted", accepted_at: new Date().toISOString(), accepted_name: name, care_chosen: care, updated_at: new Date().toISOString() })
    .eq("id", q.id).in("status", ["sent", "viewed"]);
  if (error) { console.error(error); return fail("Couldn't save. Please try again.", 500); }
  later(mail(adminTo(), `Quote #${q.number} accepted: ${q.client_biz || q.client_name}`,
    `<h2 style="margin:0 0 6px">Quote #${q.number} was accepted</h2><p><b>${esc(name)}</b> accepted <b>${esc(q.title)}</b> for ${money(q.total_cents)}${care ? ", with the " + esc(q.care.name) : ""}.</p><p>The deposit of ${money(q.deposit_cents)} is next; you'll get another email when it's paid.</p>` +
    button(`${SITE}quotes.html`, "Open quotes"), q.client_email ?? undefined));
  return json({ ok: true });
}

async function decline(b: Record<string, unknown>) {
  const q = await byToken(b.token, "id, number, status, client_name, client_biz, title");
  if (!q || !["sent", "viewed"].includes(q.status)) return fail("This quote can't be changed any more.", 409);
  const reason = clip(b.reason, 2000);
  await db.from("quotes").update({ status: "declined", declined_at: new Date().toISOString(), decline_reason: orNull(reason) }).eq("id", q.id);
  later(mail(adminTo(), `Quote #${q.number} declined: ${q.client_biz || q.client_name}`,
    `<h2 style="margin:0 0 6px">Quote #${q.number} was declined</h2><p>${esc(q.client_name)} said no thanks to <b>${esc(q.title)}</b>.</p>` + (reason ? `<blockquote style="margin:14px 0;padding:12px 16px;background:#f4f6f7;border-radius:10px;white-space:pre-wrap">${esc(reason)}</blockquote>` : "")));
  return json({ ok: true });
}

// ---------- admin ----------
async function list() {
  const [r, q] = await Promise.all([
    db.from("quote_requests").select("id, created_at, name, biz, email, phone, website, need, timeline, message, details, source, status").order("created_at", { ascending: false }).limit(300),
    db.from("quotes").select("*").order("created_at", { ascending: false }).limit(300),
  ]);
  if (r.error || q.error) { console.error(r.error ?? q.error); return fail("Couldn't load quotes. Has migration 0008 been run?", 500); }
  return json({ requests: r.data, quotes: q.data, site: SITE });
}

async function save(b: Record<string, unknown>) {
  const o = (b.quote ?? {}) as Record<string, unknown>;
  const items = cleanItems(o.items);
  const pct = Math.max(10, Math.min(100, Math.round(Number(o.deposit_pct) || 50)));
  const exp = clip(o.expires_on, 10);
  const row: Record<string, unknown> = {
    client_name: clip(o.client_name, 200), client_biz: orNull(clip(o.client_biz, 200)),
    client_email: orNull(clip(o.client_email, 320).toLowerCase()), client_phone: orNull(clip(o.client_phone, 60)),
    title: clip(o.title, 200) || "Website project", intro: orNull(clip(o.intro, 4000)), terms: orNull(clip(o.terms, 4000)),
    items, deposit_pct: pct, care: cleanCare(o.care), expires_on: /^\d{4}-\d{2}-\d{2}$/.test(exp) ? exp : null,
    ...totals(items, pct), updated_at: new Date().toISOString(),
  };
  if (!row.client_name) return fail("Add the client's name.");
  if (row.client_email && !EMAIL.test(String(row.client_email))) return fail("That client email doesn't look right.");
  const req = String(o.request ?? "");
  if (UUID.test(req)) row.request = req;
  const id = String(o.id ?? "");
  if (UUID.test(id)) {
    const { data: cur } = await db.from("quotes").select("status").eq("id", id).maybeSingle();
    if (!cur) return fail("That quote was deleted.", 404);
    // once the client has accepted, the price is locked: make a new quote instead
    if (!["draft", "sent", "viewed", "declined"].includes(cur.status)) return fail("This quote was accepted, so its price is locked. Make a new quote for changes.", 409);
    if (cur.status === "declined") row.status = "draft";
    const { data, error } = await db.from("quotes").update(row).eq("id", id).select("*").single();
    if (error) { console.error(error); return fail("Couldn't save the quote.", 500); }
    return json({ quote: data });
  }
  row.token = newToken();
  const { data, error } = await db.from("quotes").insert(row).select("*").single();
  if (error) { console.error(error); return fail("Couldn't save the quote. Has migration 0008 been run?", 500); }
  if (row.request) await db.from("quote_requests").update({ status: "quoted" }).eq("id", row.request).eq("status", "new");
  return json({ quote: data });
}

async function send(b: Record<string, unknown>) {
  const id = String(b.id ?? "");
  if (!UUID.test(id)) return fail("Missing quote");
  const { data: q } = await db.from("quotes").select("*").eq("id", id).maybeSingle();
  if (!q) return fail("That quote was deleted.", 404);
  if (!["draft", "sent", "viewed"].includes(q.status)) return fail("This quote has already been answered.", 409);
  if (q.total_cents < 100) return fail("Add at least one priced line before sending.");
  if (q.status === "draft") await db.from("quotes").update({ status: "sent", sent_at: new Date().toISOString() }).eq("id", id);
  let emailed = false;
  if (b.email !== false && q.client_email) {
    const first = String(q.client_name).split(" ")[0];
    emailed = await mail(q.client_email, `Your quote from Seaside Haven Studios: ${q.title}`,
      `<h2 style="margin:0 0 10px">Hi ${esc(first)},</h2><p>Thanks for talking with us. Your quote for <b>${esc(q.title)}</b> is ready: <b>${money(q.total_cents)}</b>${q.deposit_pct < 100 ? `, with ${money(q.deposit_cents)} (${q.deposit_pct}%) to get started` : ""}.</p>` +
      button(link(q.token), "View your quote") +
      `<p style="color:#555">You can accept it and pay the deposit by card from that page. No account needed.${q.expires_on ? ` The price is held until ${new Date(q.expires_on + "T12:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}.` : ""}</p><p style="color:#555">Questions? Just reply to this email.</p>`,
      adminTo() || undefined);
  }
  return json({ url: link(q.token), emailed });
}

async function requestBalance(b: Record<string, unknown>) {
  const id = String(b.id ?? "");
  const { data: q } = await db.from("quotes").select("*").eq("id", UUID.test(id) ? id : "00000000-0000-0000-0000-000000000000").maybeSingle();
  if (!q) return fail("That quote was deleted.", 404);
  if (!["deposit_paid", "balance_due"].includes(q.status)) return fail("The deposit hasn't been paid yet.", 409);
  await db.from("quotes").update({ status: "balance_due", balance_requested_at: new Date().toISOString() }).eq("id", id);
  const balance = q.total_cents - q.deposit_cents;
  let emailed = false;
  if (b.email !== false && q.client_email) {
    emailed = await mail(q.client_email, `Your site is ready: final payment for ${q.title}`,
      `<h2 style="margin:0 0 10px">Hi ${esc(String(q.client_name).split(" ")[0])},</h2><p>Your project is ready to launch. The remaining balance is <b>${money(balance)}</b>.</p>` +
      button(link(q.token), "Pay the balance") + (q.care && q.care_chosen ? `<p style="color:#555">Your ${esc(q.care.name)} (${money(q.care.cents)} a month) starts with this payment.</p>` : "") +
      `<p style="color:#555">Questions? Just reply to this email.</p>`, adminTo() || undefined);
  }
  return json({ url: link(q.token), emailed });
}

// money that arrived another way (cash, check, bank transfer)
async function markPaid(b: Record<string, unknown>) {
  const id = String(b.id ?? "");
  const { data: q } = await db.from("quotes").select("status, deposit_pct, accepted_at").eq("id", UUID.test(id) ? id : "00000000-0000-0000-0000-000000000000").maybeSingle();
  if (!q) return fail("That quote was deleted.", 404);
  const now = new Date().toISOString();
  if (b.part === "deposit" && ["sent", "viewed", "accepted"].includes(q.status)) {
    const full = q.deposit_pct === 100;
    await db.from("quotes").update({ status: full ? "paid" : "deposit_paid", deposit_paid_at: now, paid_at: full ? now : null, accepted_at: q.accepted_at ?? now }).eq("id", id);
  } else if (b.part === "balance" && ["deposit_paid", "balance_due"].includes(q.status)) {
    await db.from("quotes").update({ status: "paid", paid_at: now }).eq("id", id);
  } else return fail("That doesn't fit where this quote is.", 409);
  return json({ ok: true });
}

async function admin(req: Request, b: Record<string, unknown>) {
  const user = await caller(req);
  const role = await roleOf(user);
  // admin: may build and send quotes (manager or admin). role: what the page shows.
  if (b.action === "whoami") return json({ admin: !!role && RANK[role] >= RANK.manager, role });
  if (!user) return fail("Please sign in again.", 401);
  if (!role) return fail("Quotes are for Seaside Haven staff only.", 403);
  if (!["list", "requestStatus"].includes(String(b.action)) && RANK[role] < RANK.manager)
    return fail("Customer service can see quotes and close requests. Ask a manager to build, send or change a quote.", 403);
  switch (b.action) {
    case "list": return await list();
    case "save": return await save(b);
    case "send": return await send(b);
    case "requestBalance": return await requestBalance(b);
    case "markPaid": return await markPaid(b);
    case "requestStatus": {
      const id = String(b.id ?? ""), s = String(b.status ?? "");
      if (!UUID.test(id) || !["new", "quoted", "closed"].includes(s)) return fail("Bad request");
      await db.from("quote_requests").update({ status: s }).eq("id", id);
      return json({ ok: true });
    }
    case "cancel": {
      const id = String(b.id ?? "");
      if (!UUID.test(id)) return fail("Bad request");
      await db.from("quotes").update({ status: "cancelled" }).eq("id", id).in("status", ["draft", "sent", "viewed", "accepted", "declined"]);
      return json({ ok: true });
    }
    case "remove": {
      // drafts, cancelled and declined quotes can be deleted; paid ones are kept as a record
      const id = String(b.id ?? "");
      if (!UUID.test(id)) return fail("Bad request");
      if (b.kind === "request") await db.from("quote_requests").delete().eq("id", id);
      else await db.from("quotes").delete().eq("id", id).in("status", ["draft", "cancelled", "declined"]);
      return json({ ok: true });
    }
  }
  return fail("Unknown action");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return fail("Method not allowed", 405);
  let b: Record<string, unknown>;
  try { b = await req.json(); } catch (_) { return fail("Bad request"); }
  try {
    switch (b.action) {
      case "request": return await request(req, b);
      case "view": return await view(req, b);
      case "accept": return await accept(b);
      case "decline": return await decline(b);
      default: return await admin(req, b);
    }
  } catch (e) {
    console.error(e);
    return fail("Something went wrong. Please try again.", 500);
  }
});
