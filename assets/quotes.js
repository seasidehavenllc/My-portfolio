/* =====================================================================
   SEASIDE HAVEN STUDIOS — quotes for studio clients (quotes.html)
   For staff (roles on staff.html): managers and admins build and send
   quotes; customer service sees requests and quotes and can close a
   request, but can't change prices. Shows "Get a quote" requests from the website
   and the app, builds priced quotes from the price list or custom lines,
   and sends the client a private link (quote.html) where they accept
   and pay the deposit by card. Works the same in the app.
   ===================================================================== */
(async () => {
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const money = c => (c < 0 ? "−" : "") + "$" + (Math.abs(c) / 100).toLocaleString("en-US", { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 });
  const say = (el, text, kind = "err") => { el.textContent = text; el.className = "msg " + kind; el.hidden = !text; };
  const ic = id => `<svg class="xi" viewBox="0 0 24 24" aria-hidden="true"><use href="#x-${id}"/></svg>`;
  const day = d => d ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(d) ? d + "T12:00:00" : d).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "";
  const ago = d => { const m = Math.round((Date.now() - new Date(d)) / 60000); return m < 1 ? "now" : m < 60 ? m + " min" : m < 1440 ? Math.round(m / 60) + " hr" : m < 10080 ? Math.round(m / 1440) + "d" : day(d); };
  const site = (CONFIG.siteUrl || location.href.replace(/[^/]*([?#].*)?$/, "")).replace(/\/?$/, "/");
  const linkOf = q => site + "quote.html?q=" + q.token;

  /* The price list, the same as pricing.html. Change a price there and here together. */
  const CATALOG = [
    ["Packages", [
      ["Launch: template website", 44900, "One of our templates customized to your brand, up to 5 pages, contact form, Google Maps, basic SEO and 1 round of revisions."],
      ["Business: custom website", 149900, "A fully custom design, up to 10 pages, booking or quote forms, local SEO and Google Business setup, copywriting help and 2 rounds of revisions."],
      ["Growth: store or booking website", 299900, "Everything in Business, up to 20 pages, online store or booking with payments, AI chat assistant, email signup and 3 rounds of revisions."],
      ["Custom platform", 599900, "Portals, memberships, dashboards and integrations, scoped to your project."],
      ["Polish: website refresh", 19900, "Mobile layout fixes, speed tune-up, fonts, colors and spacing refresh, broken links and forms fixed, SEO titles. Up to 5 pages."],
      ["Revamp: full redesign", 89900, "A brand-new custom design that reuses your content, up to 10 pages, redirects to keep your Google rankings, booking or quote forms, moved to fast hosting, 2 rounds of revisions."],
      ["Revamp Plus", 179900, "Everything in Revamp, up to 20 pages, online store or booking with payments, AI chat assistant, email signup and automations, product or service migration, 3 rounds of revisions."]
    ]],
    ["Add-ons", [
      ["Extra page", 6900, ""], ["Logo design", 14900, "3 concepts, 2 revisions."], ["Online booking", 19900, "Calendar, reminders and deposits."],
      ["Online store setup", 34900, "Up to 25 products, with payments."], ["AI chat assistant", 27900, "Trained on your business."], ["Copywriting", 4900, "Written for you, per page."],
      ["Local SEO pack", 17900, "Service-area pages and local citations."], ["Google Business setup", 9900, "Profile, photos and categories."], ["Email newsletter", 9900, "Signup form and welcome email."],
      ["Photo editing and stock", 6900, "Up to 20 images."], ["Domain and email setup", 4900, "Professional email on your domain."], ["Rush delivery", "rush", "We move your project to the front of the queue."]
    ]],
    ["Other", [["Discount", "discount", ""]]]
  ];
  const CARE = [["Host plan", 1900, "Hosting, SSL, daily backups, monitoring and 30 minutes of edits a month."], ["Care plan", 3900, "Everything in Host, plus 2 hours of edits a month, a monthly traffic report and phone support."], ["Grow plan", 9900, "Everything in Care, plus 5 hours of edits, a monthly blog or SEO page and Google Business posts."]];
  const TERMS = "The deposit starts the work and holds your spot on our calendar. The balance is due when your site is ready to launch, before it goes live.\n\nAnything beyond this quote is agreed with you in writing first. Monthly care is optional and can be cancelled any time.";
  const STATUS = { draft: ["Draft", ""], sent: ["Sent", "sea"], viewed: ["Viewed", "sea"], accepted: ["Accepted", "sun"], deposit_paid: ["Deposit paid", "live"], balance_due: ["Balance due", "sun"], paid: ["Paid", "live"], declined: ["Declined", "off"], cancelled: ["Withdrawn", "off"] };

  const msg = $("#qMsg");
  if (!Cloud.on) { say(msg, "Accounts aren't switched on yet.", "info"); return; }
  const user = await Cloud.user();
  if (!user) { location.replace("account.html?next=" + encodeURIComponent(pageName() + location.search)); return; }

  let requests = [], quotes = [], show = "requests", canEdit = true;
  try { const w = await Cloud.quotes("whoami"); canEdit = !!(w && w.admin); } catch (e) { /* the list call below explains */ }
  if (!canEdit) { $("#qNew").hidden = true; say(msg, "You can see requests and quotes, and close requests. A manager or admin builds, sends and changes quotes.", "info"); }
  try { await reload(); }
  catch (e) {
    $("#qList").innerHTML = "";
    say(msg, e.status === 403 ? `Quotes are for Seaside Haven staff. You're signed in as ${user.email}. Ask an admin to add this email on the Staff page.` : e.message, e.status === 403 ? "info" : "err");
    $("#qNew").hidden = true; return;
  }
  async function reload() {
    const d = await Cloud.quotes("list");
    requests = d.requests || []; quotes = d.quotes || [];
    render();
  }

  /* ---------- lists ---------- */
  document.querySelectorAll("[data-show]").forEach(b => b.addEventListener("click", () => { show = b.dataset.show; render(); }));
  function stats() {
    const sum = (list, f) => list.reduce((s, q) => s + f(q), 0);
    const waiting = quotes.filter(q => q.status === "sent" || q.status === "viewed");
    const won = quotes.filter(q => ["accepted", "deposit_paid", "balance_due", "paid"].includes(q.status));
    const got = sum(quotes, q => (q.deposit_paid_at ? q.deposit_cents : 0) + (q.paid_at && q.deposit_pct < 100 ? q.total_cents - q.deposit_cents : 0));
    $("#qStats").innerHTML = `<div class="ax-card"><small>Waiting</small><b>${money(sum(waiting, q => q.total_cents))}</b><span>${waiting.length} quote${waiting.length === 1 ? "" : "s"}</span></div>
      <div class="ax-card"><small>Accepted</small><b>${money(sum(won, q => q.total_cents))}</b><span>${won.length} project${won.length === 1 ? "" : "s"}</span></div>
      <div class="ax-card"><small>Collected</small><b>${money(got)}</b><span>so far</span></div>`;
  }
  function render() {
    stats();
    const fresh = requests.filter(r => r.status === "new").length;
    $("#qReqN").textContent = fresh ? fresh : "";
    $("#qQuoteN").textContent = quotes.length ? quotes.length : "";
    document.querySelectorAll("[data-show]").forEach(b => b.setAttribute("aria-selected", b.dataset.show === show));
    $("#qList").innerHTML = show === "requests" ? reqHtml() : quoteHtml();
  }
  function reqHtml() {
    if (!requests.length) return `<div class="ax-card ax-empty sm"><h2>No requests yet</h2><p>When someone sends "Get a quote" on the website or in the app, it shows up here${CONFIG.email ? " and in your email" : ""}.</p></div>`;
    return requests.map(r => {
      const bits = [r.biz, r.need, r.timeline, r.source === "app" ? "from the app" : ""].filter(Boolean).map(esc).join(" · ");
      const made = quotes.filter(q => q.request === r.id);
      return `<article class="ax-card qa-req ${r.status}" data-req="${r.id}">
        <div class="qa-rtop"><b>${esc(r.name)}</b><time>${ago(r.created_at)}</time></div>
        ${bits ? `<small class="qa-bits">${bits}</small>` : ""}
        ${r.message ? `<p>${esc(r.message)}</p>` : ""}
        ${r.details ? `<details><summary>Design details</summary><pre>${esc(r.details)}</pre></details>` : ""}
        <div class="qa-contact"><a href="mailto:${esc(r.email)}">${ic("mail")}${esc(r.email)}</a>${r.phone ? `<a href="tel:${esc(r.phone.replace(/[^\d+]/g, ""))}">${ic("phone")}${esc(r.phone)}</a>` : ""}${r.website ? `<a href="${/^https?:/i.test(r.website) ? "" : "https://"}${esc(r.website)}" target="_blank" rel="noopener">${ic("link")}${esc(r.website)}</a>` : ""}</div>
        ${made.length ? `<small class="qa-made">${made.map(q => `Quote #${q.number} · ${STATUS[q.status][0]}`).join(" · ")}</small>` : ""}
        <div class="ax-mact">${canEdit ? `<button class="ax-btn sm pri" type="button" data-act="fromReq">${ic("quote")}Make a quote</button>` : ""}${r.status === "closed" ? `<button class="ax-btn sm" type="button" data-act="reopen">Reopen</button>${canEdit ? `<button class="ax-btn sm" type="button" data-act="delReq">Delete</button>` : ""}` : `<button class="ax-btn sm" type="button" data-act="close">Close</button>`}</div>
      </article>`;
    }).join("");
  }
  function quoteHtml() {
    if (!quotes.length) return `<div class="ax-card ax-empty sm"><h2>No quotes yet</h2>${canEdit ? `<p>Make one from a request, or start fresh with New quote.</p><button class="ax-btn pri" type="button" data-act="new">${ic("plus")}New quote</button>` : `<p>Quotes a manager sends show up here.</p>`}</div>`;
    return quotes.map(q => {
      const [label, tone] = STATUS[q.status] || [q.status, ""];
      const expired = q.expires_on && ["sent", "viewed"].includes(q.status) && new Date(q.expires_on + "T23:59:59") < new Date();
      const trail = [["Sent", q.sent_at], ["Viewed", q.viewed_at], ["Accepted", q.accepted_at], ["Deposit", q.deposit_paid_at], ["Balance asked", q.balance_requested_at], ["Paid", q.paid_at], ["Declined", q.declined_at]].filter(([, d]) => d).map(([t, d]) => `${t} ${day(d)}`).join(" · ");
      const bal = q.total_cents - q.deposit_cents;
      let acts = {
        draft: [["send", "Send", "pri"], ["edit", "Edit"], ["preview", "Preview"], ["del", "Delete"]],
        sent: [["share", "Share link", "pri"], ["edit", "Edit"], ["preview", "Preview"], ["cancel", "Withdraw"]],
        viewed: [["share", "Share link", "pri"], ["edit", "Edit"], ["preview", "Preview"], ["cancel", "Withdraw"]],
        accepted: [["share", "Share link", "pri"], ["paidDeposit", "Mark deposit paid"], ["preview", "Preview"], ["cancel", "Withdraw"]],
        deposit_paid: q.deposit_pct >= 100 ? [["preview", "Preview"]] : [["balance", "Ask for balance · " + money(bal), "pri"], ["preview", "Preview"]],
        balance_due: [["share", "Share link", "pri"], ["paidBalance", "Mark balance paid"], ["preview", "Preview"]],
        paid: [["preview", "Preview"], ["copy", "Copy as new"]],
        declined: [["edit", "Edit and resend"], ["copy", "Copy as new"], ["del", "Delete"]],
        cancelled: [["copy", "Copy as new"], ["del", "Delete"]]
      }[q.status] || [];
      if (!canEdit) acts = acts.filter(([a]) => a === "share" || a === "preview").map(([a, t]) => [a, t]);
      return `<article class="ax-card qa-q" data-quote="${q.id}">
        <div class="qa-rtop"><span class="qa-no">#${q.number} · ${esc(q.client_biz || q.client_name)}</span><span class="ax-pill ${tone}">${expired ? "Expired" : label}</span></div>
        <b class="qa-qt">${esc(q.title)}</b>
        <div class="qa-amt"><b>${money(q.total_cents)}</b>${q.deposit_pct < 100 ? `<span>${money(q.deposit_cents)} deposit · ${money(bal)} at launch</span>` : `<span>paid up front</span>`}${q.care ? `<span>+ ${esc(q.care.name)} ${money(q.care.cents)}/mo${q.care_chosen ? " ✓" : ["accepted", "deposit_paid", "balance_due", "paid"].includes(q.status) ? " (not taken)" : " (optional)"}</span>` : ""}</div>
        ${trail ? `<small class="qa-trail">${trail}</small>` : ""}
        ${q.decline_reason ? `<p class="qa-why">“${esc(q.decline_reason)}”</p>` : ""}
        <div class="ax-mact">${acts.map(([a, t, c]) => `<button class="ax-btn sm ${c || ""}" type="button" data-act="${a}">${esc(t)}</button>`).join("")}</div>
      </article>`;
    }).join("");
  }

  $("#qList").addEventListener("click", async e => {
    const b = e.target.closest("[data-act]"); if (!b) return;
    const act = b.dataset.act, rEl = b.closest("[data-req]"), qEl = b.closest("[data-quote]");
    const r = rEl && requests.find(x => x.id === rEl.dataset.req), q = qEl && quotes.find(x => x.id === qEl.dataset.quote);
    const run = async (fn, okText) => {
      b.disabled = true;
      try { await fn(); await reload(); if (okText) say(msg, okText, "ok"); }
      catch (err) { say(msg, err.message); b.disabled = false; }
    };
    if (act === "new") return edit(null);
    if (act === "fromReq") return edit(null, r);
    if (act === "close" || act === "reopen") return run(() => Cloud.quotes("requestStatus", { id: r.id, status: act === "close" ? "closed" : "new" }));
    if (act === "delReq") { if (confirm(`Delete the request from ${r.name}?`)) run(() => Cloud.quotes("remove", { id: r.id, kind: "request" })); return; }
    if (act === "edit") return edit(q);
    if (act === "copy") return edit(Object.assign({}, q, { id: null, status: "draft", expires_on: null }));
    if (act === "preview") return window.open(linkOf(q) + "&preview=1", "_blank", "noopener");
    if (act === "send") return send(q, b);
    if (act === "share") return share(q, false);
    if (act === "cancel") { if (confirm(`Withdraw quote #${q.number}? The client's link will say it's no longer available.`)) run(() => Cloud.quotes("cancel", { id: q.id }), `Quote #${q.number} withdrawn.`); return; }
    if (act === "del") { if (confirm(`Delete quote #${q.number}?`)) run(() => Cloud.quotes("remove", { id: q.id })); return; }
    if (act === "paidDeposit") { if (confirm(`Mark the ${money(q.deposit_cents)} deposit on #${q.number} as paid another way (cash, check or transfer)?`)) run(() => Cloud.quotes("markPaid", { id: q.id, part: "deposit" }), "Deposit marked as paid."); return; }
    if (act === "paidBalance") { if (confirm(`Mark the ${money(q.total_cents - q.deposit_cents)} balance on #${q.number} as paid another way?`)) run(() => Cloud.quotes("markPaid", { id: q.id, part: "balance" }), "Marked as paid in full."); return; }
    if (act === "balance") {
      b.disabled = true;
      try { const d = await Cloud.quotes("requestBalance", { id: q.id }); await reload(); share(quotes.find(x => x.id === q.id) || q, d.emailed, true); }
      catch (err) { say(msg, err.message); b.disabled = false; }
    }
  });

  /* ---------- send and share ---------- */
  async function send(q, btn) {
    if (btn) btn.disabled = true;
    try { const d = await Cloud.quotes("send", { id: q.id }); await reload(); share(quotes.find(x => x.id === q.id) || q, d.emailed); }
    catch (err) { say(msg, err.message); if (btn) btn.disabled = false; }
  }
  function share(q, emailed, balance) {
    const url = linkOf(q), first = String(q.client_name || "").split(" ")[0] || "there";
    const amt = balance ? money(q.total_cents - q.deposit_cents) : q.deposit_pct >= 100 ? money(q.total_cents) : money(q.deposit_cents);
    const text = balance
      ? `Hi ${first}, your site is ready to launch! Here's the link to pay the balance of ${amt}: ${url}`
      : `Hi ${first}, here's your quote from Seaside Haven Studios for ${q.title}: ${money(q.total_cents)}. You can accept it and pay the ${q.deposit_pct >= 100 ? "total" : "deposit"} (${amt}) by card here: ${url}`;
    const subject = balance ? `Your site is ready: final payment for ${q.title}` : `Your quote from Seaside Haven Studios: ${q.title}`;
    $("#qShareT").textContent = balance ? "Ask for the balance" : `Send quote #${q.number}`;
    $("#qShareLead").textContent = emailed
      ? `Emailed to ${q.client_email}. You can also send the link yourself:`
      : `Send ${q.client_name} this private link. ${balance ? "They pay the balance" : "They can accept and pay"} by card from it, no account needed.`;
    $("#qShareUrl").value = url;
    $("#qShrMail").href = `mailto:${encodeURIComponent(q.client_email || "")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text.replace(/: (https?:\S+)$/, ":\n\n$1") + "\n\nThanks,\nSeaside Haven Studios\n" + CONFIG.phone)}`;
    $("#qShrText").href = `sms:${(q.client_phone || "").replace(/[^\d+]/g, "")}?&body=${encodeURIComponent(text)}`;
    $("#qShrView").href = url + "&preview=1";
    $("#qShrNative").hidden = !navigator.share;
    $("#qShrNative").onclick = () => navigator.share({ title: subject, text, url }).catch(() => {});
    $("#qShare").showModal();
  }
  $("#qCopy").addEventListener("click", async () => {
    const i = $("#qShareUrl");
    try { await navigator.clipboard.writeText(i.value); } catch (e) { i.select(); document.execCommand("copy"); }
    $("#qCopy").textContent = "Copied"; setTimeout(() => $("#qCopy").textContent = "Copy", 1600);
  });

  /* ---------- the quote builder ---------- */
  const form = $("#qForm"), pick = $("#qPick"), careSel = $("#qCare");
  pick.insertAdjacentHTML("beforeend", CATALOG.map(([g, list], gi) => `<optgroup label="${g}">${list.map(([n, c], i) => `<option value="${gi}:${i}">${esc(n)}${typeof c === "number" ? " · " + money(c) : c === "rush" ? " · +25%" : ""}</option>`).join("")}</optgroup>`).join(""));
  careSel.insertAdjacentHTML("beforeend", CARE.map(([n, c], i) => `<option value="${i}">${n} · ${money(c)}/mo</option>`).join(""));
  let items = [], editing = null;
  const subtotal = () => items.reduce((s, i) => s + i.cents * i.qty, 0);
  function drawItems() {
    $("#qItems").innerHTML = items.length ? items.map((i, n) => `<div class="qa-item" data-i="${n}">
        <div class="qa-irow"><input aria-label="Item" data-f="name" value="${esc(i.name)}" maxlength="200" placeholder="What it is"><label class="qa-price"><span>$</span><input aria-label="Price" data-f="price" inputmode="decimal" value="${i.cents ? (i.cents / 100).toString() : ""}" placeholder="0"></label><label class="qa-qty"><span>×</span><input aria-label="Quantity" data-f="qty" inputmode="numeric" value="${i.qty}"></label><button class="ax-ib" type="button" data-rm aria-label="Remove">${ic("x")}</button></div>
        <textarea aria-label="Details" data-f="desc" rows="2" maxlength="600" placeholder="Details the client sees (optional)">${esc(i.desc)}</textarea></div>`).join("")
      : `<p class="qa-noitems">Add the package and any add-ons from the price list, or a custom line.</p>`;
    sum();
  }
  function sum() {
    const t = Math.max(0, subtotal()), pct = +form.elements.deposit_pct.value, dep = Math.round(t * pct / 100);
    const care = careSel.value !== "" ? CARE[+careSel.value] : null;
    $("#qSum").innerHTML = `<div><span>Total</span><b>${money(t)}</b></div>${pct < 100 ? `<div><span>Deposit ${pct}%</span><b>${money(dep)}</b></div><div><span>At launch</span><b>${money(t - dep)}</b></div>` : `<div><span>Paid up front</span><b>${money(t)}</b></div>`}${care ? `<div><span>Optional ${care[0]}</span><b>${money(care[1])}/mo</b></div>` : ""}`;
  }
  $("#qItems").addEventListener("input", e => {
    const el = e.target, row = el.closest("[data-i]"); if (!row) return;
    const i = items[+row.dataset.i], f = el.dataset.f;
    if (f === "name" || f === "desc") i[f] = el.value;
    else if (f === "price") { const v = parseFloat(el.value.replace(/[^\d.-]/g, "")); i.cents = Number.isFinite(v) ? Math.round(v * 100) : 0; }
    else if (f === "qty") i.qty = Math.max(1, Math.min(100, parseInt(el.value, 10) || 1));
    sum();
  });
  $("#qItems").addEventListener("click", e => { const b = e.target.closest("[data-rm]"); if (b) { items.splice(+b.closest("[data-i]").dataset.i, 1); drawItems(); } });
  pick.addEventListener("change", () => {
    if (!pick.value) return;
    const [g, i] = pick.value.split(":").map(Number), [name, c, desc] = CATALOG[g][1][i];
    if (c === "rush") items.push({ name, desc, cents: Math.round(Math.max(0, items.filter(x => x.cents > 0).reduce((s, x) => s + x.cents * x.qty, 0)) * .25), qty: 1 });
    else if (c === "discount") items.push({ name, desc: "", cents: 0, qty: 1 });
    else items.push({ name, desc, cents: c, qty: 1 });
    pick.value = ""; drawItems();
    const rows = document.querySelectorAll(".qa-item"); const last = rows[rows.length - 1];
    if (c === "discount" && last) { const p = last.querySelector('[data-f="price"]'); p.value = "-"; p.focus(); }
  });
  $("#qCustom").addEventListener("click", () => { items.push({ name: "", desc: "", cents: 0, qty: 1 }); drawItems(); const r = document.querySelectorAll(".qa-item"); r[r.length - 1].querySelector("input").focus(); });
  form.elements.deposit_pct.addEventListener("change", sum);
  careSel.addEventListener("change", sum);

  function edit(q, req) {
    editing = q && q.id ? q : null;
    const src = q || {};
    const plus30 = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
    $("#qEdT").textContent = editing ? `Quote #${q.number}` : "New quote";
    form.reset();
    const set = (n, v) => { form.elements[n].value = v == null ? "" : v; };
    set("client_name", src.client_name || (req && req.name)); set("client_biz", src.client_biz || (req && req.biz));
    set("client_email", src.client_email || (req && req.email)); set("client_phone", src.client_phone || (req && req.phone));
    set("title", src.title || (req ? (req.biz ? `Website for ${req.biz}` : "Website project") : ""));
    set("intro", src.intro || ""); set("terms", src.terms != null ? src.terms : TERMS);
    set("deposit_pct", String(src.deposit_pct || 50)); set("expires_on", src.expires_on || plus30);
    if (![...form.elements.deposit_pct.options].some(o => o.value === String(src.deposit_pct || 50))) form.elements.deposit_pct.insertAdjacentHTML("beforeend", `<option value="${src.deposit_pct}">${src.deposit_pct}% now</option>`), set("deposit_pct", String(src.deposit_pct));
    const ci = src.care ? CARE.findIndex(([n]) => n === src.care.name) : -1;
    careSel.value = ci >= 0 ? String(ci) : "";
    items = (src.items || []).map(i => Object.assign({}, i));
    /* from a request: start with the package they asked for */
    if (req && !items.length && req.need) {
      const want = req.need.toLowerCase().replace(/\s*\(.*$/, "").split(":")[0].trim();
      CATALOG[0][1].forEach(([name, c, desc]) => { if (!items.length && name.toLowerCase().split(":")[0].trim() === want) items.push({ name, desc, cents: c, qty: 1 }); });
    }
    form.dataset.request = req ? req.id : (src.request || "");
    const locked = editing && !["draft", "sent", "viewed", "declined"].includes(editing.status);
    form.querySelectorAll("input,select,textarea,button").forEach(el => el.disabled = !!locked);
    $("#qLocked").hidden = !locked;
    say($("#qEdMsg"), "");
    drawItems();
    $("#qEd").showModal();
  }
  $("#qNew").addEventListener("click", () => edit(null));
  form.addEventListener("submit", async e => {
    e.preventDefault();
    const how = e.submitter ? e.submitter.value : "save", f = form.elements;
    if (!f.client_name.value.trim()) { say($("#qEdMsg"), "Add the client's name."); f.client_name.focus(); return; }
    const clean = items.filter(i => i.name.trim());
    if (how === "send" && !clean.some(i => i.cents > 0)) { say($("#qEdMsg"), "Add at least one priced line before sending."); return; }
    const care = careSel.value !== "" ? CARE[+careSel.value] : null;
    const quote = {
      id: editing && editing.id, request: form.dataset.request || null,
      client_name: f.client_name.value, client_biz: f.client_biz.value, client_email: f.client_email.value, client_phone: f.client_phone.value,
      title: f.title.value, intro: f.intro.value, terms: f.terms.value, items: clean, deposit_pct: +f.deposit_pct.value,
      care: care ? { name: care[0], cents: care[1], desc: care[2] } : null, expires_on: f.expires_on.value
    };
    form.querySelectorAll("button").forEach(b => b.disabled = true);
    try {
      const d = await Cloud.quotes("save", { quote });
      $("#qEd").close(); show = "quotes";
      if (how === "send") await send(d.quote); else { await reload(); say(msg, `Quote #${d.quote.number} saved as a draft.`, "ok"); }
    } catch (err) { say($("#qEdMsg"), err.message); }
    finally { form.querySelectorAll("button").forEach(b => b.disabled = false); }
  });

  document.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", () => b.closest("dialog").close()));
  document.querySelectorAll("dialog").forEach(d => d.addEventListener("click", e => { if (e.target === d) d.close(); }));

  /* from the "Make a quote" button in a request email */
  const want = new URLSearchParams(location.search).get("request");
  if (want && canEdit) { const r = requests.find(x => x.id === want); if (r) edit(null, r); }
})();
