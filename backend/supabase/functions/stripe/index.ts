// Card payments for the whole site, through Stripe. This one function:
//   - opens Stripe's card checkout for any package or plan (POST {action:"checkout"})
//   - switches a site's plan on the moment the customer lands back on the site (POST {action:"confirm"})
//   - opens Stripe's billing page so customers can change their card or cancel (POST {action:"portal"})
//   - receives Stripe's payment and cancellation events (Stripe posts them here directly)
//   - deletes a customer's account when they ask (POST {action:"deleteAccount"}): cancels their
//     monthly plans, then removes the account, which removes their sites and messages with it
//   - takes the deposit and the final balance on custom quotes (POST {action:"quotePay", token}).
//     The amount always comes from the quote in the database (see the quotes function), and a
//     monthly care plan the client picked starts with their last payment.
//
// The only setup is one secret (Supabase dashboard, Edge Functions, Secrets):
//   STRIPE_SECRET_KEY   from Stripe, Developers, API keys (sk_live_... or sk_test_...)
// Prices live in PRICES below, so there are no products or payment links to create in Stripe.
// The first checkout registers this function as a Stripe webhook by itself, and every event is
// checked by fetching it back from Stripe, so no webhook signing secret is needed either.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

type Price = { name: string; cents: number; monthly?: boolean; site?: "monthly" | "owned"; tier?: "website" | "pro"; desc?: string };
// Keep these in step with the prices shown on the site (CONFIG.editorPrice and the pricing pages).
const PRICES: Record<string, Price> = {
  editorMonthly: { name: "Website plan", cents: 500, monthly: true, site: "monthly", tier: "website", desc: "Your site online at your own address. Cancel any time." },
  editorPro: { name: "Pro plan", cents: 1500, monthly: true, site: "monthly", tier: "pro", desc: "Your site online with every integration: analytics, chat, buy buttons, newsletter and more. Cancel any time." },
  editorBuy: { name: "Website, bought outright", cents: 4900, site: "owned", desc: "Download your finished site and host it anywhere." },
  launch: { name: "Launch: template website", cents: 44900, desc: "One of our templates customized to your brand, live in about a week." },
  business: { name: "Business website, 50% deposit", cents: 75000, desc: "Deposit on a $1,499 custom website. The rest is due at launch." },
  growth: { name: "Growth website, 50% deposit", cents: 150000, desc: "Deposit on a $2,999 store or booking website. The rest is due at launch." },
  polish: { name: "Polish: website refresh", cents: 19900, desc: "We make your current site look and work like new." },
  revamp: { name: "Revamp, 50% deposit", cents: 45000, desc: "Deposit on an $899 redesign. The rest is due at launch." },
  revampPlus: { name: "Revamp Plus, 50% deposit", cents: 90000, desc: "Deposit on a $1,799 redesign with store or booking. The rest is due at launch." },
  careHost: { name: "Host plan", cents: 1900, monthly: true, desc: "Hosting, SSL, backups and 30 minutes of edits a month." },
  careCare: { name: "Care plan", cents: 3900, monthly: true, desc: "Everything in Host plus 2 hours of edits a month." },
  careGrow: { name: "Grow plan", cents: 9900, monthly: true, desc: "Everything in Care plus 5 hours of edits and SEO work a month." },
};
const EVENTS = ["checkout.session.completed", "customer.subscription.updated", "customer.subscription.deleted"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const fail = (error: string, status = 400) => json({ error }, status);

const KEY = () => Deno.env.get("STRIPE_SECRET_KEY") ?? "";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const SELF = Deno.env.get("SUPABASE_URL")!.replace(/\/$/, "") + "/functions/v1/stripe";

// Stripe's API takes form fields with nested keys, e.g. line_items[0][price_data][currency]=usd
function form(o: Record<string, unknown>, pre = "", out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(o)) {
    if (v === undefined || v === null) continue;
    const key = pre ? `${pre}[${k}]` : k;
    if (typeof v === "object") form(v as Record<string, unknown>, key, out);
    else out.append(key, String(v));
  }
  return out;
}
async function stripe(path: string, body?: Record<string, unknown>, method?: string) {
  const r = await fetch("https://api.stripe.com/v1/" + path, {
    method: method ?? (body ? "POST" : "GET"),
    headers: { Authorization: "Bearer " + KEY(), "Content-Type": "application/x-www-form-urlencoded" },
    body: body ? form(body) : undefined,
  });
  const data = await r.json();
  if (!r.ok) throw new Error(data?.error?.message ?? "Stripe error");
  return data;
}

// Register this function as the Stripe webhook the first time a checkout opens.
let hooked = false;
async function ensureWebhook() {
  if (hooked) return;
  const list = await stripe("webhook_endpoints?limit=100");
  const have = list.data.find((w: { url: string }) => w.url === SELF);
  if (!have) await stripe("webhook_endpoints", { url: SELF, enabled_events: EVENTS, description: "Site builder plans (added automatically)" });
  hooked = true;
}

// Who is calling, from their sign-in token (null when signed out).
async function caller(req: Request) {
  const t = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!t || t.startsWith("sb_")) return null;
  const { data } = await db.auth.getUser(t);
  return data?.user ?? null;
}
// Only plain web addresses may be used to send people back after paying.
function backTo(u: unknown) {
  try {
    const x = new URL(String(u));
    if (x.protocol === "https:" || (x.protocol === "http:" && ["localhost", "127.0.0.1"].includes(x.hostname))) return x.origin + x.pathname.replace(/[^/]*$/, "");
  } catch (_) { /* fall through */ }
  return null;
}

// ---------- custom quotes (quote.html) ----------
const money = (c: number) => "$" + (c / 100).toLocaleString("en-US", { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 });
const escHtml = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
async function tellAdmin(subject: string, html: string) {
  const key = Deno.env.get("RESEND_API_KEY"), from = Deno.env.get("MAIL_FROM"), to = (Deno.env.get("ADMIN_EMAIL") ?? "").split(",")[0].trim();
  if (!key || !from || !to) return;
  await fetch("https://api.resend.com/emails", {
    method: "POST", signal: AbortSignal.timeout(6000),
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [to], subject, html: `<div style="font:15px/1.55 -apple-system,Segoe UI,sans-serif;color:#111;max-width:600px">${html}</div>` }),
  }).catch(e => console.error("resend", e));
}

// Open card checkout for the next payment on a quote: the deposit once it's accepted, the balance once
// you've asked for it. The client needs no account; the quote's secret token is their key.
async function quotePay(b: Record<string, any>) {
  const token = String(b.token ?? "");
  if (!/^[A-Za-z0-9_-]{32,80}$/.test(token)) return fail("Missing quote");
  const { data: q } = await db.from("quotes").select("*").eq("token", token).maybeSingle();
  if (!q) return fail("This quote isn't available.", 404);
  const back = backTo(b.back);
  if (!back) return fail("Missing return address");
  let part: "deposit" | "balance", cents: number, label: string;
  if (q.status === "accepted") {
    part = "deposit"; cents = q.deposit_cents;
    label = q.deposit_pct >= 100 ? `${q.title} (quote #${q.number})` : `${q.title}: ${q.deposit_pct}% deposit (quote #${q.number})`;
  } else if (q.status === "balance_due") {
    part = "balance"; cents = q.total_cents - q.deposit_cents;
    label = `${q.title}: final balance (quote #${q.number})`;
  } else if (q.status === "deposit_paid") return fail("Thanks, your deposit is paid. We'll send the balance when your site is ready.", 409);
  else if (q.status === "paid") return fail("This quote is paid in full. Thank you!", 409);
  else return fail("Please accept the quote first.", 409);
  if (cents < 50) return fail("There's nothing to pay on this quote.", 409);
  // a monthly care plan they picked starts with their last payment
  const last = part === "balance" || q.deposit_pct >= 100;
  const care = last && q.care_chosen && q.care?.cents >= 100 ? q.care : null;
  const line_items: Record<string, unknown>[] = [{ quantity: 1, price_data: { currency: "usd", unit_amount: cents, product_data: { name: label.slice(0, 250) } } }];
  if (care) line_items.push({ quantity: 1, price_data: { currency: "usd", unit_amount: care.cents, recurring: { interval: "month" }, product_data: { name: String(care.name).slice(0, 250), description: care.desc ? String(care.desc).slice(0, 500) : undefined } } });
  try { await ensureWebhook(); } catch (e) { console.error("webhook setup", e); /* the instant confirm still works */ }
  const s = await stripe("checkout/sessions", {
    mode: care ? "subscription" : "payment",
    line_items,
    success_url: `${back}quote.html?q=${token}&paid={CHECKOUT_SESSION_ID}`,
    cancel_url: `${back}quote.html?q=${token}`,
    client_reference_id: q.id,
    customer: q.stripe_customer ?? undefined,
    customer_email: q.stripe_customer ? undefined : (q.client_email ?? undefined),
    customer_creation: !q.stripe_customer && !care ? "always" : undefined,
    metadata: { quote: q.id, part },
    subscription_data: care ? { metadata: { quote: q.id } } : undefined,
    payment_intent_data: care ? undefined : { description: label.slice(0, 250), metadata: { quote: q.id, part } },
    billing_address_collection: "auto",
  });
  return json({ url: s.url });
}

// A finished quote checkout: record the payment. Runs from both the webhook and the instant confirm,
// and only moves a quote forward once, so the admin email goes out once.
async function applyQuote(s: Record<string, any>) {
  const id = String(s.metadata?.quote ?? ""), part = s.metadata?.part;
  if (!UUID.test(id) || s.status !== "complete" || s.payment_status === "unpaid") return;
  const { data: q } = await db.from("quotes").select("number, title, client_name, client_biz, deposit_pct, total_cents, deposit_cents, care, care_chosen").eq("id", id).maybeSingle();
  if (!q) return;
  const now = new Date().toISOString(), full = part === "balance" || q.deposit_pct >= 100;
  const change: Record<string, unknown> = { status: full ? "paid" : "deposit_paid", stripe_customer: s.customer ?? null };
  if (s.subscription) change.care_subscription = s.subscription;
  if (part === "deposit") { change.deposit_paid_at = now; change.deposit_session = s.id; }
  else { change.balance_session = s.id; }
  if (full) change.paid_at = now;
  const from = part === "deposit" ? ["accepted", "sent", "viewed"] : ["deposit_paid", "balance_due"];
  const { data: moved, error } = await db.from("quotes").update(change).eq("id", id).in("status", from).select("id");
  if (error) throw error;
  if (!moved?.length) return; // already recorded
  const paid = part === "deposit" ? q.deposit_cents : q.total_cents - q.deposit_cents;
  await tellAdmin(`Paid ${money(paid)}: quote #${q.number}, ${q.client_biz || q.client_name}`,
    `<h2 style="margin:0 0 6px">${part === "deposit" && !full ? "Deposit paid" : "Paid in full"}</h2><p>${escHtml(q.client_name)} paid <b>${money(paid)}</b> on quote #${q.number}, <b>${escHtml(q.title)}</b>.</p>` +
    (!full ? `<p>The balance of ${money(q.total_cents - q.deposit_cents)} is due at launch. Send it from quotes.html when the site is ready.</p>` : "") +
    (s.subscription && q.care ? `<p>Their ${escHtml(q.care.name)} (${money(q.care.cents)} a month) has started.</p>` : ""));
}

// A finished checkout: switch the site on. Used by both the webhook and the instant confirm.
async function applySession(s: Record<string, any>) {
  if (s.metadata?.quote) return await applyQuote(s);
  const site = String(s.client_reference_id ?? s.metadata?.site ?? "");
  if (!UUID.test(site) || s.payment_status === "unpaid" || s.status !== "complete") return;
  const item = PRICES[String(s.metadata?.item ?? "")];
  if (!item?.site) return;
  const change: Record<string, unknown> = { stripe_customer: s.customer ?? null };
  const { data: before } = await db.from("sites").select("plan, stripe_subscription").eq("id", site).maybeSingle();
  if (item.site === "monthly") { change.plan = "monthly"; change.tier = item.tier ?? "website"; change.stripe_subscription = s.subscription ?? null; }
  else {
    // buying outright never switches off a running monthly plan, and is remembered for good (owned)
    change.owned = true;
    if (before && before.plan !== "monthly") change.plan = "owned";
  }
  let { error } = await db.from("sites").update(change).eq("id", site);
  // the database doesn't have the owned flag until 0006 has run: save the rest as before
  if (error && "owned" in change && /owned/.test(error.message ?? "")) {
    delete change.owned;
    ({ error } = await db.from("sites").update(change).eq("id", site));
  }
  if (error) throw error;
  // Switching between the Website and Pro plans is a new checkout, so the site's old subscription is
  // cancelled here, with the unused days credited to the customer's next invoice. This runs after the
  // site points at the new subscription, so the old one's cancellation event leaves the site alone.
  const old = before?.stripe_subscription;
  if (item.site === "monthly" && old && s.subscription && old !== s.subscription) {
    try { await stripe("subscriptions/" + encodeURIComponent(old) + "?prorate=true", undefined, "DELETE"); }
    catch (e) { console.error("cancel old plan", old, e); /* already cancelled: nothing to do */ }
  }
}

// Take the sites on a subscription off the monthly plan: owned sites (bought outright earlier) go
// back to 'owned', the rest to 'free'. Before migration 0006 there is no owned flag, so all go to 'free'.
async function endPlan(sub: string, extra: Record<string, unknown>) {
  const owned = await db.from("sites").update({ ...extra, plan: "owned" }).eq("stripe_subscription", sub).eq("owned", true);
  if (owned.error && !/owned/.test(owned.error.message ?? "")) return owned.error;
  const { error } = await db.from("sites").update({ ...extra, plan: "free" }).eq("stripe_subscription", sub).neq("plan", "owned");
  return error;
}

async function onEvent(body: string) {
  // Never trust the posted body: fetch the event back from Stripe by its id.
  const id = JSON.parse(body)?.id;
  if (typeof id !== "string" || !id.startsWith("evt_")) return fail("Not a Stripe event");
  const event = await stripe("events/" + encodeURIComponent(id));
  const o = event.data?.object ?? {};
  let error = null;
  if (event.type === "checkout.session.completed") await applySession(o);
  else if (event.type === "customer.subscription.deleted") {
    // the plan ended: a site bought outright goes back to Owned (download kept), any other to Free
    error = await endPlan(o.id, { tier: "website", stripe_subscription: null });
  } else if (event.type === "customer.subscription.updated") {
    // unpaid or paused subscriptions take the site offline; paying again brings it back
    const live = ["active", "trialing", "past_due"].includes(o.status);
    if (live) ({ error } = await db.from("sites").update({ plan: "monthly" }).eq("stripe_subscription", o.id));
    else error = await endPlan(o.id, {});
  }
  if (error) return fail("Database error", 500); // Stripe retries on a 500
  return json({ received: true });
}

async function checkout(req: Request, b: Record<string, any>) {
  const item = PRICES[String(b.item)];
  if (!item) return fail("Unknown package");
  const back = backTo(b.back);
  if (!back) return fail("Missing return address");
  const user = await caller(req);
  let site: string | null = null, customer: string | null = null;
  if (item.site) {
    if (!user) return fail("Please sign in first.", 401);
    site = String(b.site ?? "");
    const { data } = await db.from("sites").select("id, owner, plan, tier").eq("id", site).maybeSingle();
    if (!UUID.test(site) || !data || data.owner !== user.id) return fail("That site isn't in your account.", 403);
    if (item.site === "monthly" && data.plan === "monthly" && (data.tier ?? "website") === item.tier) return fail("This site is already on that plan.");
    // reuse their Stripe customer so every plan shows up on one billing page
    const { data: prev } = await db.from("sites").select("stripe_customer").eq("owner", user.id).not("stripe_customer", "is", null).limit(1);
    customer = prev?.[0]?.stripe_customer ?? null;
  }
  try { await ensureWebhook(); } catch (e) { console.error("webhook setup", e); /* the instant confirm still works */ }
  // the phone app shows checkout in a sheet, so it lands on a small page that says "tap Done"
  const done = item.site && b.app ? `${back}paid.html?session={CHECKOUT_SESSION_ID}` : item.site ? `${back}dashboard.html?paid={CHECKOUT_SESSION_ID}` : `${back}welcome.html?paid={CHECKOUT_SESSION_ID}&item=${b.item}`;
  const cancel = item.site ? `${back}dashboard.html` : `${back}${b.from && /^[a-z]+\.html$/.test(b.from) ? b.from : "pricing.html"}`;
  const ref = String(b.ref ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 120);
  const s = await stripe("checkout/sessions", {
    mode: item.monthly ? "subscription" : "payment",
    line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: item.cents, product_data: { name: item.name, description: item.desc }, recurring: item.monthly ? { interval: "month" } : undefined } }],
    success_url: done, cancel_url: cancel,
    client_reference_id: site ?? (ref || undefined),
    customer: customer ?? undefined,
    customer_email: customer ? undefined : (user?.email ?? undefined),
    customer_creation: !customer && !item.monthly ? "always" : undefined,
    metadata: { item: b.item, site: site ?? undefined, ref: ref || undefined },
    subscription_data: item.monthly ? { metadata: { item: b.item, site: site ?? undefined } } : undefined,
    allow_promotion_codes: "true",
    billing_address_collection: "auto",
  });
  return json({ url: s.url });
}

async function confirm(b: Record<string, any>) {
  const id = String(b.session ?? "");
  if (!/^cs_[A-Za-z0-9_]+$/.test(id)) return fail("Missing checkout");
  const s = await stripe("checkout/sessions/" + id);
  await applySession(s);
  return json({ paid: s.status === "complete" && s.payment_status !== "unpaid", item: s.metadata?.item ?? null });
}

async function portal(req: Request, b: Record<string, any>) {
  const user = await caller(req);
  if (!user) return fail("Please sign in first.", 401);
  const { data } = await db.from("sites").select("stripe_customer").eq("owner", user.id).not("stripe_customer", "is", null).limit(1);
  const customer = data?.[0]?.stripe_customer;
  if (!customer) return fail("You don't have any paid plans yet.", 404);
  // Stripe's billing page needs a settings record; make one the first time.
  const conf = await stripe("billing_portal/configurations?is_default=true&active=true&limit=1");
  let configuration: string | undefined;
  if (!conf.data.length) {
    configuration = (await stripe("billing_portal/configurations", {
      features: {
        customer_update: { enabled: "true", allowed_updates: ["email", "address"] },
        payment_method_update: { enabled: "true" },
        invoice_history: { enabled: "true" },
        subscription_cancel: { enabled: "true", mode: "at_period_end" },
      },
    })).id;
  }
  const back = backTo(b.back);
  const s = await stripe("billing_portal/sessions", { customer, configuration, return_url: back ? back + "dashboard.html" : undefined });
  return json({ url: s.url });
}

// Delete the signed-in customer's account for good (the App Store requires this in the app).
// Monthly plans are cancelled first so nobody is billed for a site that no longer exists; if one
// can't be cancelled, nothing is deleted and the customer is told to try again. Removing the account
// removes its sites and their contact form messages with it (on delete cascade in the database).
async function deleteAccount(req: Request, b: Record<string, any>) {
  const user = await caller(req);
  if (!user) return fail("Please sign in again.", 401);
  if (b.confirm !== "DELETE") return fail("Please confirm that you want to delete your account.");
  const { data: rows, error } = await db.from("sites").select("stripe_subscription").eq("owner", user.id).not("stripe_subscription", "is", null);
  if (error) return fail("Couldn't delete your account. Please try again.", 500);
  const subs = [...new Set((rows ?? []).map((r: { stripe_subscription: string }) => r.stripe_subscription))];
  if (subs.length && !KEY()) return fail("Your plans can't be cancelled right now, so your account wasn't deleted. Please try again later or contact us.", 503);
  for (const sub of subs) {
    try { await stripe("subscriptions/" + encodeURIComponent(sub), undefined, "DELETE"); }
    catch (e) {
      // already cancelled or gone: fine. Anything else: stop before deleting anything.
      if (!/no such subscription|canceled|cancelled/i.test(e instanceof Error ? e.message : "")) {
        console.error("cancel on delete", sub, e);
        return fail("We couldn't cancel one of your plans, so your account wasn't deleted. Please try again or contact us.", 502);
      }
    }
  }
  const { error: del } = await db.auth.admin.deleteUser(user.id);
  if (del) { console.error("delete user", del); return fail("Couldn't delete your account. Please try again.", 500); }
  return json({ deleted: true });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return fail("Method not allowed", 405);
  const body = await req.text();
  // deleting an account works even before card payments are switched on
  if (!req.headers.get("stripe-signature")) {
    let b: Record<string, any> = {};
    try { b = JSON.parse(body || "{}"); } catch (_) { /* handled below */ }
    if (b.action === "deleteAccount") {
      try { return await deleteAccount(req, b); }
      catch (e) { console.error(e); return fail("Couldn't delete your account. Please try again.", 500); }
    }
  }
  if (!KEY()) return fail("Card payments aren't switched on yet.", 503);
  try {
    if (req.headers.get("stripe-signature")) return await onEvent(body);
    const b = JSON.parse(body || "{}");
    if (b.object === "event") return await onEvent(body);
    if (b.action === "checkout") return await checkout(req, b);
    if (b.action === "confirm") return await confirm(b);
    if (b.action === "portal") return await portal(req, b);
    if (b.action === "quotePay") return await quotePay(b);
    return fail("Unknown action");
  } catch (e) {
    console.error(e);
    return fail(e instanceof Error ? e.message : "Something went wrong", 500);
  }
});
