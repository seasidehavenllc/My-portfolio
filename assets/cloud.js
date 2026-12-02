/* =====================================================================
   SEASIDE HAVEN STUDIOS — customer accounts (Supabase), no libraries.
   Used by account.html, dashboard.html and the editor. Turned on by
   CONFIG.cloud in assets/config.js; with it empty, Cloud.on is false
   and the rest of the site works exactly as before.
   ===================================================================== */
const Cloud = (() => {
  const C = (typeof CONFIG !== "undefined" && CONFIG.cloud) || {};
  const on = !!(C.url && C.key), base = (C.url || "").replace(/\/$/, "");
  /* a function's address: Supabase can give a function a different web address from its name (CONFIG.cloud.fn) */
  const fnPath = name => "/functions/v1/" + ((C.fn && C.fn[name]) || name);
  /* "Keep me signed in" (the default, and always in the app) keeps the session in localStorage;
     otherwise it lives only until the browser is closed (sessionStorage). */
  const SK = "shs-session";
  let session = null;
  try { session = JSON.parse(sessionStorage.getItem(SK) || localStorage.getItem(SK)); } catch (e) { session = null; }
  let remember = (() => { try { return !sessionStorage.getItem(SK); } catch (e) { return true; } })();
  const keep = s => {
    session = s;
    try {
      localStorage.removeItem(SK); sessionStorage.removeItem(SK);
      if (s) (remember ? localStorage : sessionStorage).setItem(SK, JSON.stringify(s));
    } catch (e) { /* private mode: signed in for this page only */ }
  };
  const stamp = s => s && s.access_token ? Object.assign({}, s, { expires_at: s.expires_at || Math.floor(Date.now() / 1000) + (+s.expires_in || 3600) }) : null;

  /* the password rules for new passwords (sign up, reset, change), in one place */
  const PW_RULES = [
    ["len", "At least 6 characters", p => p.length >= 6],
    ["upper", "A capital letter", p => /[A-Z]/.test(p)],
    ["num", "A number", p => /[0-9]/.test(p)],
    ["sym", "A special character, like ! ? # or @", p => /[^A-Za-z0-9\s]/.test(p)]
  ];
  const PW_HINT = "at least 6 characters with a capital letter, a number and a special character";
  /* friendlier words for the errors people actually hit */
  function nice(msg, status) {
    const m = String(msg || "");
    if (/invalid login|invalid_credentials/i.test(m)) return "That email and password don't match.";
    if (/already registered|already exists|user_already_exists/i.test(m)) return "There's already an account with that email. Try signing in.";
    if (/email not confirmed/i.test(m)) return "Please confirm your email first. Check your inbox for our code.";
    if (/token has expired|otp_expired|invalid.*(otp|token)/i.test(m)) return "That code didn't work or has expired. Check it, or send a new one.";
    if (/password.*(at least|short|weak|should contain)|weak_password/i.test(m)) return "Please choose a stronger password: at least 6 characters with a capital and a lowercase letter, a number and a special character.";
    if (/sites_slug_key|duplicate key.*slug/i.test(m)) return "That address is taken. Please pick another.";
    if (/sites_custom_domain_key|duplicate key.*custom_domain/i.test(m)) return "That domain is already connected to another site.";
    if (/sites_slug_check/i.test(m)) return "Addresses use 3 to 40 lowercase letters, numbers or dashes.";
    if (/sites_custom_domain_check/i.test(m)) return "That doesn't look like a domain. Use something like yourbusiness.com.";
    if (/rate limit|too many/i.test(m) || status === 429) return "Too many tries. Please wait a minute and try again.";
    if (/reserved|limit of 20|paid plan|Free plan|one-time plan|in your account|a day\.|confirm your email/i.test(m)) return m;
    return m || "Something went wrong. Please try again.";
  }
  async function call(path, opt = {}, auth = true) {
    if (!on) throw new Error("Accounts aren't set up yet.");
    const h = Object.assign({ apikey: C.key, "Content-Type": "application/json" }, opt.headers || {});
    if (auth) { const t = await token(); if (!t) throw new Error("Please sign in again."); h.Authorization = "Bearer " + t; }
    let r;
    try { r = await fetch(base + path, Object.assign({}, opt, { headers: h })); }
    catch (e) { throw new Error("Can't reach the server. Check your connection and try again."); }
    const text = await r.text();
    let data = null; try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
    if (!r.ok) {
      if (r.status === 401 && auth) keep(null);
      const err = new Error(nice(data && (data.msg || data.message || data.error_description || data.error_code || data.error), r.status));
      err.status = r.status; throw err;
    }
    return data;
  }
  async function token() {
    if (!session) return null;
    if (session.expires_at - 60 > Date.now() / 1000) return session.access_token;
    try {
      const s = await call("/auth/v1/token?grant_type=refresh_token", { method: "POST", body: JSON.stringify({ refresh_token: session.refresh_token }) }, false);
      keep(stamp(s)); return session.access_token;
    } catch (e) {
      /* only a rejected refresh token signs you out; no signal or a server hiccup keeps you signed in */
      if (e.status === 400 || e.status === 401 || e.status === 403) keep(null);
      return null;
    }
  }
  /* email links must point at the website, also when this runs inside the phone app */
  const web = /^https?:$/.test(location.protocol), site = (typeof CONFIG !== "undefined" && CONFIG.siteUrl) || "";
  const here = p => (web || !site ? location.href.replace(/[^/]*([?#].*)?$/, "") : site.replace(/\/?$/, "/")) + p;

  /* links in our emails come back with the session in the address (#access_token=...) */
  let linkType = null;
  if (on && /access_token=/.test(location.hash)) {
    const q = new URLSearchParams(location.hash.slice(1));
    keep(stamp({ access_token: q.get("access_token"), refresh_token: q.get("refresh_token"), expires_in: q.get("expires_in"), expires_at: +q.get("expires_at") || 0 }));
    linkType = q.get("type");
    history.replaceState(null, "", location.pathname + location.search);
  }

  const api = {
    on, domain: (C.domain || "").toLowerCase(), portal: C.portal || "", linkType: () => linkType,
    signedIn: () => !!session, token,
    /* [{id, text, ok}] for each rule, and the first unmet rule's sentence (or "") */
    passwordRules: p => PW_RULES.map(([id, text, test]) => ({ id, text, ok: test(p || "") })),
    passwordProblem(p) {
      return PW_RULES.every(([, , test]) => test(p || "")) ? "" : "Your password needs " + PW_HINT + ".";
    },
    async user() {
      if (!session) return null;
      try { return await call("/auth/v1/user"); } catch (e) { return null; }
    },
    async signUp(email, password) {
      const s = await call("/auth/v1/signup?redirect_to=" + encodeURIComponent(here(web ? "dashboard.html" : "confirmed.html")), { method: "POST", body: JSON.stringify({ email, password }) }, false);
      if (s && s.access_token) { keep(stamp(s)); return "in"; }
      return "confirm"; // email confirmation is on: they finish from the link we email
    },
    /* remember the email for next time, and whether to stay signed in */
    lastEmail() { try { return localStorage.getItem("shs-last-email") || ""; } catch (e) { return ""; } },
    remember(on, email) {
      remember = on !== false;
      try { if (email) localStorage.setItem("shs-last-email", email); } catch (e) { /* private mode */ }
    },
    async signIn(email, password) {
      keep(stamp(await call("/auth/v1/token?grant_type=password", { method: "POST", body: JSON.stringify({ email, password }) }, false)));
    },
    async signOut() { try { await call("/auth/v1/logout", { method: "POST" }); } catch (e) { /* signing out locally is what matters */ } keep(null); },
    /* email codes: sign-up confirmation and password reset happen with a 6-digit code typed in
       the app or site, so nobody is sent away to a browser */
    async verifyCode(email, token, type) {
      keep(stamp(await call("/auth/v1/verify", { method: "POST", body: JSON.stringify({ type, email, token }) }, false)));
    },
    async resendCode(email) { await call("/auth/v1/resend", { method: "POST", body: JSON.stringify({ type: "signup", email }) }, false); },
    async resetPassword(email) { await call("/auth/v1/recover?redirect_to=" + encodeURIComponent(here("account.html")), { method: "POST", body: JSON.stringify({ email }) }, false); },
    async setPassword(password) { await call("/auth/v1/user", { method: "PUT", body: JSON.stringify({ password }) }); },
    /* the safety check after publishing (backend/supabase/functions/safety): it switches a new free
       site on, or keeps a page that looks like a scam offline for review. Returns ok, pending, held or suspended. */
    async safetyCheck(site) {
      try { const r = await call(fnPath("safety"), { method: "POST", body: JSON.stringify({ action: "check", site }) }); return (r && r.review) || "ok"; }
      catch (e) { return null; /* not set up yet, or no signal: the site keeps its current state */ }
    },
    /* "Report this site" (report.html); works signed out */
    report: body => call(fnPath("safety"), { method: "POST", headers: { Authorization: "Bearer " + C.key }, body: JSON.stringify(Object.assign({ action: "report" }, body)) }, false),
    /* delete the account for good: the server cancels any monthly plans, then removes the account,
       its sites and their messages (backend/supabase/functions/stripe, action deleteAccount) */
    async deleteAccount() {
      await call(fnPath("stripe"), { method: "POST", body: JSON.stringify({ action: "deleteAccount", confirm: "DELETE" }) });
      keep(null);
      try { localStorage.removeItem("shs-last-email"); } catch (e) { /* private mode */ }
    },
    /* custom quotes (backend/supabase/functions/quotes): "Get a quote" requests and the client's quote
       page work signed out; building quotes (quotes.html) needs the studio's own account */
    async quotes(action, body = {}) {
      const t = session ? await token() : null;
      return call(fnPath("quotes"), { method: "POST", headers: { Authorization: "Bearer " + (t || C.key) }, body: JSON.stringify(Object.assign({ action }, body)) }, false);
    },
    /* staff tools (backend/supabase/functions/staff): whoami tells the menu and staff.html which role
       (admin, manager, support) the signed-in person has; null for everyone else */
    fnUrl: name => base + fnPath(name),
    staff: (action, body = {}) => call(fnPath("staff"), { method: "POST", body: JSON.stringify(Object.assign({ action }, body)) }),
    async setEmail(email) { await call("/auth/v1/user?redirect_to=" + encodeURIComponent(here("dashboard.html")), { method: "PUT", body: JSON.stringify({ email }) }); },

    /* sites (the database only ever shows people their own) */
    async listSites() {
      const cols = "id,name,slug,custom_domain,plan,published_at,updated_at,created_at,tpl:design->>src";
      /* tier (Website or Pro) arrives with the integrations update; until the database has it, list without it */
      /* owned (bought outright, kept when a monthly plan ends) arrives with migration 0006 */
      /* review (the safety check: ok, pending, held, suspended) arrives with migration 0007 */
      for (const extra of [",tier,owned,review,form:integrations->form->>on", ",tier,owned,form:integrations->form->>on", ",tier,form:integrations->form->>on", ""]) {
        try { return await call("/rest/v1/sites?select=" + cols + extra + "&order=updated_at.desc"); }
        catch (e) { if (e.status !== 400 || !extra) throw e; }
      }
    },
    /* every column but the published page (html): that only comes from downloadSite, for sites bought outright */
    async getSite(id) {
      const q = "/rest/v1/sites?id=eq." + encodeURIComponent(id) + "&select=id,name,slug,custom_domain,design,published_at,plan,created_at,updated_at";
      try { const r = await call(q + ",tier,integrations"); return r && r[0]; }
      catch (e) { if (e.status !== 400) throw e; const r = await call(q); return r && r[0]; }
    },
    /* the finished page as one file. The server only hands it over for sites on the Owned plan. */
    downloadSite: site => call("/rest/v1/rpc/site_download", { method: "POST", body: JSON.stringify({ site }) }),
    async createSite(row) { const r = await call("/rest/v1/sites?select=id,slug", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify(row) }); return r && r[0]; },
    saveSite: (id, patch) => call("/rest/v1/sites?id=eq." + encodeURIComponent(id), { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify(patch) }),
    deleteSite: id => call("/rest/v1/sites?id=eq." + encodeURIComponent(id), { method: "DELETE" }),
    /* contact form inbox (messages visitors sent through a site's contact form) */
    messages: site => call("/rest/v1/form_messages?site=eq." + encodeURIComponent(site) + "&select=id,name,email,message,read,created_at&order=created_at.desc&limit=200"),
    unread: () => call("/rest/v1/form_messages?read=is.false&select=site&limit=1000"),
    markRead: site => call("/rest/v1/form_messages?site=eq." + encodeURIComponent(site) + "&read=is.false", { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ read: true }) }),
    deleteMessage: id => call("/rest/v1/form_messages?id=eq." + encodeURIComponent(id), { method: "DELETE" }),
    slugFree: wanted => call("/rest/v1/rpc/slug_free", { method: "POST", body: JSON.stringify({ wanted }) }),
    address: site => site.custom_domain || (site.slug + "." + (C.domain || "yourdomain.com")),
    cleanSlug: s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40),
    cleanDomain: s => String(s || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, "")
  };
  return api;
})();

/* installable app: works offline for the pages people already opened */
if ("serviceWorker" in navigator && location.protocol === "https:") addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
