/* ======================= CONFIG — edit these ======================= */
const CONFIG = {
  email: "info@seasidehavenllc.com",   // your studio email
  phone: "(434) 233-0231",              // your studio phone

  /* Card checkout. Every Buy, Subscribe and plan button opens Stripe's secure card page
     (credit and debit cards, Apple Pay, Google Pay). Prices are set in
     backend/supabase/functions/stripe/index.ts, and the only setup is pasting your Stripe
     secret key into Supabase (see backend/README.md). Until then, buttons fall back to the
     quote form. Set to false to turn checkout off. */
  cardCheckout: true,

  /* The Seaside Studios iPhone app's App Store link, e.g. "https://apps.apple.com/us/app/seaside-studios/id1234567890"
     (App Store Connect, your app, App Information, "View on App Store"). Every App Store button on the
     site uses it. Until a real link is here, those buttons say "Coming soon to the App Store" and open
     the app page instead of a dead App Store link. */
  appStore: "",

  /* Your website's address. The phone app sends people here after they pay. */
  siteUrl: "https://studios.seasidehavenllc.com/",

  /* Site editor prices. Designing is always free; these are what a visitor pays to keep the site.
     Change a number and it changes everywhere on the site. Change the same price in
     backend/supabase/functions/stripe/index.ts so checkout charges the new amount.
     Set below every major builder (checked November 2026):
       Wix Light $17/month yearly ($24 month to month), Squarespace Basic $19 ($25), GoDaddy $9.99 ($16.99),
       Hostinger $2.99 intro that renews at $10.99, WordPress.com Personal $4 yearly ($5 after year one).
       monthly: we host their site. 5 is under a third of Wix's cheapest plan, with no yearly contract.
       buy:     they pay once and download the site file. 49 is less than three months of Wix Light.
                Set buy to 0 to make the download free.
       pro:     the Pro plan: hosting plus every integration (analytics, live chat, buy buttons,
                newsletter, custom embeds, Zapier). Wix's plans with these start at $29 a month.
                The Website plan includes the basic integrations (contact form inbox, maps, booking).
                Which integrations each plan includes is decided in the database
                (backend/supabase/migrations/0004_integrations.sql) and listed in assets/integrations.js. */
  editorPrice: { monthly: 5, pro: 15, buy: 49 },

  /* The Free plan. Every site starts free and can be published without paying, within these limits.
     Paying lifts them: every design, no badge, your own domain, more sites.
       sites:      how many free sites one account can have online at once
       templates:  the starter designs a free site can be published with (ids from assets/templates.js).
                   Every other design shows a "Paid" tag: free to try in the editor, paid to publish.
       badge:      free sites show a small "Made with Seaside Haven Studios" badge
     These control what the screens say. The limits are enforced in the database, so change the same
     values in free_limits() in backend/supabase/migrations/0003_free_plan.sql (see backend/README.md). */
  free: { sites: 1, templates: ["harbor", "ember", "velvet", "pulse", "counsel", "bloom", "tide", "saltwater", "driftwood"], badge: true },

  /* Customer accounts and automatic publishing (see backend/README.md).
     Leave url empty and the site works without accounts, exactly as before.
       url:     your Supabase project URL, https://<project>.supabase.co
       key:     that project's publishable key (safe to put here; it is meant for browsers)
       domain:  the domain customer sites live under, e.g. "example.com" gives joesbakery.example.com
       portal:  optional. Leave empty: the Billing button opens Stripe's billing page by itself
       fn:      the web address Supabase gave a function, when it isn't the function's own name
                (Edge Functions, the URL column ends in /functions/v1/<this>). Missing = same as the name. */
  cloud: { url: "https://sspihydntrcmdaxjxjnu.supabase.co", key: "sb_publishable_oDyJG7fyu7TK4SmQs8sOdw_IIdUUdT6", domain: "seasidehavenllc.com", portal: "",
    fn: { staff: "hyper-worker", safety: "quick-task" } },

  /* Form inbox. Paste a form endpoint (for example from Formspree) to receive the
     quote and onboarding forms automatically. Empty = opens the visitor's email app. */
  formEndpoint: "",

  /* Website statistics for this site (not customer sites). Paste the token from Cloudflare,
     Analytics & Logs, Web Analytics, Add a site (studios.seasidehavenllc.com), "JS snippet": the value of
     "token" in it. Cloudflare Web Analytics is free, uses no cookies and needs no cookie banner, which is
     what the privacy policy promises. Empty = no statistics. Never runs inside the phone app. */
  analytics: { cloudflare: "" }
};
/* =================================================================== */

/* website statistics (see CONFIG.analytics): only on the public website, never in the app */
(() => {
  const t = CONFIG.analytics && CONFIG.analytics.cloudflare;
  if (!t || !/^[a-f0-9]{32}$/i.test(t) || location.protocol !== "https:") return;
  const s = document.createElement("script");
  s.defer = true; s.src = "https://static.cloudflareinsights.com/beacon.min.js";
  s.setAttribute("data-cf-beacon", JSON.stringify({ token: t }));
  document.head.appendChild(s);
})();

/* The Free plan, for every page: Free.ok("harbor") says whether a design can be published free.
   Anything marked data-free="templates" or data-free="sites" is filled with the numbers above. */
const Free = (() => {
  const F = CONFIG.free || {}, list = Array.isArray(F.templates) ? F.templates : [];
  return { sites: +F.sites || 1, templates: list, badge: F.badge !== false, ok: id => list.includes(String(id || "").split("~")[0]) };
})();
document.addEventListener("DOMContentLoaded", () => document.querySelectorAll("[data-free]").forEach(el => { el.textContent = el.dataset.free === "sites" ? Free.sites : Free.templates.length; }));

