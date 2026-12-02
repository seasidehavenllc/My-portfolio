// Contact form inbox for customer sites.
//
// When a customer switches on the "Contact form" integration, the publishing service (Cloudflare
// Worker) turns the form on their Contact page into a real form. Visitors' messages are posted to the
// Worker at /__form, and the Worker passes them here. This function:
//   - checks the site is live and has the contact form switched on
//   - keeps out spam bots (a hidden field) and floods (30 messages an hour per site)
//   - saves the message, so the customer reads it under Messages in their dashboard or the app
//   - emails the site owner that a new message arrived (once an email sender is set up, see below)
//   - Pro plan: also sends it to the customer's own Zapier, Make or webhook address, if they added one
//
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase. For the new-message emails, add
// these secrets (Supabase, Edge Functions, Secrets); until RESEND_API_KEY is there, no emails are sent
// and messages still land in the inbox:
//   RESEND_API_KEY   from resend.com, API keys (the same Resend account can send the sign-in emails)
//   MAIL_FROM        the sender, on a domain verified in Resend, e.g. Seaside Haven Studios <hello@mail.seasidehavenllc.com>
//   DASHBOARD_URL    optional, where "Open your inbox" goes. Default https://studios.seasidehavenllc.com/dashboard.html#inbox
// Deploy with JWT verification off (the Worker calls it with the project's publishable key).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const clip = (v: unknown, n: number) => String(v ?? "").replace(/\u0000/g, "").trim().slice(0, n);
const PER_HOUR = 30;

// only plain https web addresses on the public internet may receive messages
function hookUrl(u: unknown) {
  try {
    const x = new URL(String(u));
    if (x.protocol !== "https:" || x.username || x.password || x.port) return null;
    if (/^(localhost|.*\.local|.*\.internal|\d+\.\d+\.\d+\.\d+|\[.*\])$/i.test(x.hostname)) return null;
    return x.href;
  } catch (_) { return null; }
}

const escHtml = (v: string) => v.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

// "New message from your website" to the site owner's account email, through Resend.
async function notifyOwner(site: { owner: string; name: string; slug: string }, m: { name: string; email: string; message: string }) {
  const key = Deno.env.get("RESEND_API_KEY"), from = Deno.env.get("MAIL_FROM");
  if (!key || !from) return;
  const { data } = await db.auth.admin.getUserById(site.owner);
  const to = data?.user?.email;
  if (!to) return;
  const inbox = Deno.env.get("DASHBOARD_URL") || "https://studios.seasidehavenllc.com/dashboard.html#inbox";
  const who = m.name || m.email || "Someone";
  const replyTo = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(m.email) ? m.email : undefined;
  const short = m.message.length > 1500 ? m.message.slice(0, 1500) + "…" : m.message;
  const html = `<div style="font:16px/1.5 -apple-system,Segoe UI,sans-serif;color:#111;max-width:560px">
<h2 style="margin:0 0 6px">New message from your website</h2>
<p style="margin:0 0 18px;color:#555">${escHtml(site.name)} · ${escHtml(site.slug)}</p>
<p style="margin:0 0 4px"><b>From:</b> ${escHtml(m.name || "(no name)")}${m.email ? " · " + escHtml(m.email) : ""}</p>
<blockquote style="margin:12px 0 22px;padding:12px 16px;background:#f4f6f7;border-radius:10px;white-space:pre-wrap">${escHtml(short)}</blockquote>
<p><a href="${escHtml(inbox)}" style="display:inline-block;background:#0B8FA6;color:#fff;padding:11px 18px;border-radius:999px;text-decoration:none;font-weight:600">Open your inbox</a></p>
<p style="color:#777;font-size:13px">${replyTo ? "Reply to this email to answer them directly. " : ""}You get this because the contact form is switched on for your site at Seaside Haven Studios.</p></div>`;
  const text = `New message from your website (${site.name})\n\nFrom: ${m.name || "(no name)"}${m.email ? " <" + m.email + ">" : ""}\n\n${short}\n\nOpen your inbox: ${inbox}`;
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST", signal: AbortSignal.timeout(5000),
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [to], subject: `New message from ${who.slice(0, 60)} on ${site.name}`, html, text, reply_to: replyTo }),
  });
  if (!r.ok) console.error("resend", r.status, await r.text().catch(() => ""));
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  let b: Record<string, unknown>;
  try { b = await req.json(); } catch (_) { return json({ error: "Bad request" }, 400); }

  // a hidden field people never see: bots fill it in. Pretend it worked.
  if (clip(b.website, 200)) return json({ ok: true });

  const message = clip(b.message, 5000), name = clip(b.name, 200), email = clip(b.email, 320);
  if (!message) return json({ error: "Please write a message." }, 400);

  const sub = typeof b.sub === "string" ? b.sub.toLowerCase() : null, domain = typeof b.domain === "string" ? b.domain.toLowerCase() : null;
  if (!sub && !domain) return json({ error: "Unknown site" }, 400);
  let q = db.from("sites").select("id, owner, name, slug, plan, tier, integrations").eq("plan", "monthly");
  q = sub ? q.eq("slug", sub) : q.eq("custom_domain", domain!);
  const { data: site } = await q.maybeSingle();
  const I = (site?.integrations ?? {}) as Record<string, Record<string, unknown>>;
  if (!site || I.form?.on !== true) return json({ error: "This form isn't taking messages right now." }, 404);

  const since = new Date(Date.now() - 3600_000).toISOString();
  const { count } = await db.from("form_messages").select("id", { count: "exact", head: true }).eq("site", site.id).gte("created_at", since);
  if ((count ?? 0) >= PER_HOUR) return json({ error: "This site has had a lot of messages. Please try again in a little while." }, 429);

  const { error } = await db.from("form_messages").insert({ site: site.id, name: name || null, email: email || null, message });
  if (error) { console.error(error); return json({ error: "Couldn't send your message. Please try again." }, 500); }

  // let the owner know, without making the visitor wait for the email
  const alert = notifyOwner(site, { name, email, message }).catch(e => console.error("alert email", e));
  // deno-lint-ignore no-explicit-any
  (globalThis as any).EdgeRuntime?.waitUntil?.(alert);

  // Pro: pass it on to Zapier, Make or the customer's own app
  const hook = site.tier === "pro" && I.zapier?.on === true ? hookUrl(I.zapier.url) : null;
  if (hook) {
    try {
      await fetch(hook, {
        method: "POST", headers: { "Content-Type": "application/json" }, redirect: "manual", signal: AbortSignal.timeout(5000),
        body: JSON.stringify({ site: site.name, address: site.slug, name, email, message, received_at: new Date().toISOString() }),
      });
    } catch (e) { console.error("webhook", e); /* the message is saved either way */ }
  }
  return json({ ok: true });
});
