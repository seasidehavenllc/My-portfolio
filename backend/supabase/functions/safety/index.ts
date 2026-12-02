// Safety checks for customer sites. One function, three jobs:
//
//   POST {action:"check", site}     the editor calls this right after a customer publishes. It checks
//                                   every link on the page against Google Safe Browsing, then switches a
//                                   new free site on (review 'pending' -> 'ok'). A page the database held
//                                   as a possible scam stays offline, and you get an email to approve it.
//   POST {action:"report", site, reason, details, email}
//                                   "Report this site" (report.html). Saves the report and emails you.
//                                   Three reports in a day take a free site offline until you decide.
//   GET  ?decide=ok|suspended&site=…&sig=…
//                                   the Approve and Take down buttons in those emails. Signed, so only
//                                   links from your own emails work.
//
// Secrets (Supabase, Edge Functions, Secrets):
//   SAFETY_SECRET        any long random text; signs the Approve / Take down links. Required.
//   ADMIN_EMAIL          where held sites and reports are sent, e.g. info@seasidehavenllc.com. Required for emails.
//   RESEND_API_KEY, MAIL_FROM   the same ones the forms function uses, to send those emails.
//   SAFE_BROWSING_KEY    optional: a Google Safe Browsing API key (free). Without it links aren't checked,
//                        but the page wording checks in the database still apply.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase. Deploy with Verify JWT off.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
// this function's own web address, for the Approve / Take down links. Supabase may give a function an address
// that isn't its name (like /quick-task), so it's read from each request; "safety" until the first one.
let SELF = Deno.env.get("SUPABASE_URL")!.replace(/\/$/, "") + "/functions/v1/safety";
function learnSelf(req: Request) {
  const seg = new URL(req.url).pathname.split("/").filter(Boolean);
  const name = seg.includes("v1") ? seg[seg.indexOf("v1") + 1] : seg[0];
  if (name && /^[a-z0-9_-]+$/i.test(name)) SELF = Deno.env.get("SUPABASE_URL")!.replace(/\/$/, "") + "/functions/v1/" + name;
}
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const fail = (error: string, status = 400) => json({ error }, status);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const REASONS: Record<string, string> = { phishing: "Asks for passwords or bank details", scam: "Scam or fraud", impersonation: "Pretends to be another business", malware: "Harmful downloads", illegal: "Illegal content", other: "Something else" };

async function sha(text: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, "0")).join("");
}
async function sign(site: string, decide: string) {
  const secret = Deno.env.get("SAFETY_SECRET") ?? "";
  if (secret.length < 16) return null;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(site + ":" + decide));
  return [...new Uint8Array(mac)].map(b => b.toString(16).padStart(2, "0")).join("");
}
async function decideLinks(site: string) {
  const ok = await sign(site, "ok"), down = await sign(site, "suspended");
  if (!ok || !down) return "";
  const u = (d: string, s: string) => `${SELF}?decide=${d}&site=${site}&sig=${s}`;
  return `<p><a href="${u("ok", ok)}" style="display:inline-block;background:#0B8FA6;color:#fff;padding:10px 16px;border-radius:999px;text-decoration:none;font-weight:600">Approve: put it online</a>
  &nbsp; <a href="${u("suspended", down)}" style="display:inline-block;background:#B42318;color:#fff;padding:10px 16px;border-radius:999px;text-decoration:none;font-weight:600">Take it down</a></p>`;
}

async function emailAdmin(subject: string, html: string) {
  const key = Deno.env.get("RESEND_API_KEY"), from = Deno.env.get("MAIL_FROM"), to = Deno.env.get("ADMIN_EMAIL");
  if (!key || !from || !to) { console.log("safety email (not sent, email not set up):", subject); return; }
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST", signal: AbortSignal.timeout(6000),
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [to], subject, html: `<div style="font:15px/1.5 -apple-system,Segoe UI,sans-serif;color:#111;max-width:600px">${html}</div>` }),
  }).catch(e => { console.error("resend", e); return null; });
  if (r && !r.ok) console.error("resend", r.status, await r.text().catch(() => ""));
}

type Site = { id: string; owner: string; name: string; slug: string; custom_domain: string | null; plan: string; review: string; html: string | null };
const domain = Deno.env.get("SITES_DOMAIN") || "seasidehavenllc.com";
const addr = (s: Site) => s.custom_domain || `${s.slug}.${domain}`;
async function ownerEmail(owner: string) { const { data } = await db.auth.admin.getUserById(owner); return data?.user?.email ?? "(unknown)"; }

// every web address on the page (links, pictures, anything with http)
function links(html: string) {
  const out = new Set<string>();
  for (const m of html.matchAll(/https?:\/\/[^\s"'<>()\\]{3,500}/gi)) {
    try { const u = new URL(m[0]); if (!/(^|\.)(googleapis|gstatic)\.com$/.test(u.hostname)) out.add(u.href); } catch (_) { /* not a link */ }
    if (out.size >= 400) break;
  }
  return [...out];
}
// Google Safe Browsing: which of these addresses are known phishing or malware (empty when not set up)
async function unsafeLinks(urls: string[]) {
  const key = Deno.env.get("SAFE_BROWSING_KEY");
  if (!key || !urls.length) return [];
  const r = await fetch("https://safebrowsing.googleapis.com/v4/threatMatches:find?key=" + encodeURIComponent(key), {
    method: "POST", signal: AbortSignal.timeout(6000), headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client: { clientId: "seaside-haven-studios", clientVersion: "1.0" },
      threatInfo: { threatTypes: ["MALWARE", "SOCIAL_ENGINEERING", "UNWANTED_SOFTWARE", "POTENTIALLY_HARMFUL_APPLICATION"], platformTypes: ["ANY_PLATFORM"], threatEntryTypes: ["URL"], threatEntries: urls.map(url => ({ url })) },
    }),
  });
  if (!r.ok) throw new Error("Safe Browsing " + r.status);
  const d = await r.json();
  return [...new Set((d.matches ?? []).map((m: { threat: { url: string } }) => m.threat.url))] as string[];
}

async function caller(req: Request) {
  const t = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!t || t.startsWith("sb_")) return null;
  const { data } = await db.auth.getUser(t);
  return data?.user ?? null;
}

async function check(req: Request, b: Record<string, unknown>) {
  const user = await caller(req);
  if (!user) return fail("Please sign in again.", 401);
  const id = String(b.site ?? "");
  if (!UUID.test(id)) return fail("Unknown site");
  const { data: s } = await db.from("sites").select("id, owner, name, slug, custom_domain, plan, review, html").eq("id", id).maybeSingle<Site>();
  if (!s || s.owner !== user.id) return fail("That site isn't in your account.", 403);
  if (!s.html || s.review === "suspended") return json({ review: s.review });

  let bad: string[] = [];
  try { bad = await unsafeLinks(links(s.html)); }
  catch (e) {
    // Safe Browsing is down: a paid site stays as it is; a new free site waits, and the customer can publish again
    console.error(e);
    return json({ review: s.review });
  }
  if (bad.length) {
    await db.from("sites").update({ review: "suspended" }).eq("id", s.id);
    await emailAdmin(`Taken down: ${addr(s)} links to known scam sites`, `<h2>A site was taken down automatically</h2>
<p><b>${esc(s.name)}</b> at ${esc(addr(s))} (${esc(s.plan)} plan, owner ${esc(await ownerEmail(s.owner))}) links to addresses Google Safe Browsing lists as phishing or malware:</p>
<ul>${bad.slice(0, 20).map(u => `<li>${esc(u)}</li>`).join("")}</ul><p>If this is a mistake, you can put it back online:</p>${await decideLinks(s.id)}`);
    return json({ review: "suspended" });
  }
  if (s.review === "held") {
    await emailAdmin(`Please review: ${addr(s)}`, `<h2>A site is waiting for your review</h2>
<p><b>${esc(s.name)}</b> at ${esc(addr(s))} (${esc(s.plan)} plan, owner ${esc(await ownerEmail(s.owner))}) was just published, and its wording looks like it may ask visitors for passwords, payment or account details. It stays offline until you decide.</p>
<p>Open the page to look at it: <a href="${SELF}?view=${s.id}&sig=${await sign(s.id, "view")}">view the page</a></p>${await decideLinks(s.id)}`);
    return json({ review: "held" });
  }
  if (s.review === "pending") { await db.from("sites").update({ review: "ok" }).eq("id", s.id).eq("review", "pending"); return json({ review: "ok" }); }
  return json({ review: s.review });
}

async function report(req: Request, b: Record<string, unknown>) {
  const host = String(b.site ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[/?#].*$/, "").replace(/^www\./, "");
  if (!/^[a-z0-9.-]{3,253}$/.test(host)) return fail("Please enter the site's address.");
  const reason = String(b.reason ?? "");
  if (!REASONS[reason]) return fail("Please pick a reason.");
  const details = String(b.details ?? "").trim().slice(0, 2000) || null;
  const email = String(b.email ?? "").trim().slice(0, 320);
  const ip = await sha((req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() + (Deno.env.get("SAFETY_SECRET") ?? ""));
  const since = new Date(Date.now() - 3600_000).toISOString();
  const { count: mine } = await db.from("site_reports").select("id", { count: "exact", head: true }).eq("ip_hash", ip).gte("created_at", since);
  if ((mine ?? 0) >= 10) return fail("Thanks, we have your reports. Please try again later.", 429);

  const q = db.from("sites").select("id, owner, name, slug, custom_domain, plan, review, html");
  const { data: s } = await (host.endsWith("." + domain) ? q.eq("slug", host.slice(0, -(domain.length + 1))) : q.eq("custom_domain", host)).maybeSingle<Site>();
  // say thanks either way, so the form can't be used to find out which addresses exist
  if (!s) return json({ ok: true });
  await db.from("site_reports").insert({ site: s.id, reason, details, reporter_email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null, ip_hash: ip });

  const day = new Date(Date.now() - 86400_000).toISOString();
  const { data: recent } = await db.from("site_reports").select("ip_hash").eq("site", s.id).gte("created_at", day);
  const people = new Set((recent ?? []).map((r: { ip_hash: string }) => r.ip_hash)).size;
  let heldNow = false;
  if (people >= 3 && s.plan === "free" && s.review === "ok") { await db.from("sites").update({ review: "held" }).eq("id", s.id); heldNow = true; }
  await emailAdmin(`${heldNow ? "Taken offline after reports" : "Site reported"}: ${addr(s)}`, `<h2>${heldNow ? "A free site was taken offline after several reports" : "Someone reported a site"}</h2>
<p><b>${esc(s.name)}</b> at <a href="https://${esc(addr(s))}">${esc(addr(s))}</a> (${esc(s.plan)} plan, owner ${esc(await ownerEmail(s.owner))}, now ${heldNow ? "offline" : esc(s.review)}).</p>
<p><b>Reason:</b> ${esc(REASONS[reason])}${details ? `<br><b>Details:</b> ${esc(details)}` : ""}${email ? `<br><b>From:</b> ${esc(email)}` : ""}</p>
<p>${people} ${people === 1 ? "person has" : "different people have"} reported it in the last day.</p>${await decideLinks(s.id)}`);
  return json({ ok: true });
}

// Supabase shows web pages from functions as plain text, so these answers are plain sentences
const htmlPage = (title: string, text: string, status = 200) => new Response(`${title}\n\n${text}\n`, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

async function decide(u: URL) {
  const site = u.searchParams.get("site") ?? "", d = u.searchParams.get("decide") ?? "", sig = u.searchParams.get("sig") ?? "";
  if (!UUID.test(site) || !["ok", "suspended"].includes(d)) return htmlPage("That link doesn't work", "Please use the buttons in the email.", 400);
  const want = await sign(site, d);
  if (!want || want !== sig) return htmlPage("That link doesn't work", "Please use the buttons in the email.", 403);
  const { data, error } = await db.from("sites").update({ review: d }).eq("id", site).select("name, slug, custom_domain").maybeSingle();
  if (error || !data) return htmlPage("Couldn't find that site", "It may have been deleted.", 404);
  const where = data.custom_domain || `${data.slug}.${domain}`;
  return htmlPage(d === "ok" ? "It's online" : "It's taken down", d === "ok" ? `${data.name} (${where}) is online again within a minute.` : `${data.name} (${where}) is offline within a minute. Its owner can't bring it back by publishing again.`);
}
// view a held page safely: shown as plain text, so nothing on it runs or can collect anything
async function view(u: URL) {
  const site = u.searchParams.get("view") ?? "", sig = u.searchParams.get("sig") ?? "";
  if (!UUID.test(site) || (await sign(site, "view")) !== sig) return htmlPage("That link doesn't work", "Please use the link in the email.", 403);
  const { data } = await db.from("sites").select("html").eq("id", site).maybeSingle();
  const text = String(data?.html ?? "").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return new Response(text.slice(0, 20000) || "(empty page)", { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  learnSelf(req);
  try {
    if (req.method === "GET") {
      const u = new URL(req.url);
      if (u.searchParams.has("decide")) return await decide(u);
      if (u.searchParams.has("view")) return await view(u);
      return htmlPage("Nothing here", "", 404);
    }
    if (req.method !== "POST") return fail("Method not allowed", 405);
    const b = await req.json().catch(() => ({}));
    if (b.action === "check") return await check(req, b);
    if (b.action === "report") return await report(req, b);
    return fail("Unknown action");
  } catch (e) {
    console.error(e);
    return fail("Something went wrong. Please try again.", 500);
  }
});
