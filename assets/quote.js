/* =====================================================================
   SEASIDE HAVEN STUDIOS — a client's quote (quote.html?q=<token>)
   The client opens the private link we send them, no account needed:
   they read the quote, accept it by typing their name, and pay the
   deposit by card (Stripe). When the site is ready we ask for the
   balance and the same page takes it. Amounts always come from the
   server (backend/supabase/functions/quotes and stripe).
   ===================================================================== */
(async () => {
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const money = c => "$" + (c / 100).toLocaleString("en-US", { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 });
  const day = d => d ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(d) ? d + "T12:00:00" : d).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : "";
  const para = t => esc(t).split(/\n{2,}/).map(p => `<p>${p.replace(/\n/g, "<br>")}</p>`).join("");
  document.querySelectorAll("[data-cfg]").forEach(el => el.textContent = CONFIG[el.dataset.cfg]);
  document.querySelectorAll('[data-href="tel"]').forEach(a => a.href = "tel:" + CONFIG.phone.replace(/[^\d+]/g, ""));
  document.querySelectorAll(".yr").forEach(el => el.textContent = new Date().getFullYear());

  const qp = new URLSearchParams(location.search), token = qp.get("q") || "", preview = qp.get("preview") === "1";
  const state = $("#qtState"), doc = $("#qtDoc");
  const stop = (title, text) => { state.innerHTML = `<div class="qt-msg"><h1>${esc(title)}</h1><p>${text}</p></div>`; };
  if (!Cloud.on) return stop("Quotes aren't switched on yet", `Please call us at <a href="tel:${CONFIG.phone.replace(/[^\d+]/g, "")}">${esc(CONFIG.phone)}</a> or email <a href="mailto:${CONFIG.email}">${esc(CONFIG.email)}</a>.`);
  if (!/^[A-Za-z0-9_-]{32,80}$/.test(token)) return stop("This link isn't complete", `Please open the link from your email again, or ask us to resend it at <a href="mailto:${CONFIG.email}">${esc(CONFIG.email)}</a>.`);

  /* back from card checkout: record the payment straight away (the Stripe webhook does it too) */
  const paid = qp.get("paid");
  if (paid && /^cs_[A-Za-z0-9_]+$/.test(paid)) {
    try { await Pay.confirm(paid); } catch (e) { /* the webhook catches up within seconds */ }
    qp.delete("paid"); history.replaceState(null, "", location.pathname + "?" + qp.toString());
  }

  let q;
  async function load() {
    try { q = (await Cloud.quotes("view", { token, preview })).quote; }
    catch (e) { stop(e.status === 404 ? "This quote isn't available" : "Couldn't open your quote", e.status === 404 ? `It may have been replaced with a newer one. Please contact us at <a href="mailto:${CONFIG.email}">${esc(CONFIG.email)}</a> or <a href="tel:${CONFIG.phone.replace(/[^\d+]/g, "")}">${esc(CONFIG.phone)}</a>.` : esc(e.message)); return false; }
    return true;
  }
  if (!await load()) return;
  render(!!paid);

  function render(justPaid) {
    document.title = `Quote #${q.number} · Seaside Haven Studios`;
    const items = q.items || [], bal = q.total_cents - q.deposit_cents, full = q.deposit_pct >= 100;
    const care = q.care && q.care.cents ? q.care : null;
    const open = ["sent", "viewed"].includes(q.status) && !q.expired;
    const rows = items.map(i => `<tr><td><b>${esc(i.name)}</b>${i.desc ? `<small>${esc(i.desc)}</small>` : ""}</td><td class="n">${i.qty > 1 ? i.qty + " × " + money(i.cents) : ""}</td><td class="n${i.cents < 0 ? " neg" : ""}">${i.cents < 0 ? "−" + money(-i.cents * i.qty) : money(i.cents * i.qty)}</td></tr>`).join("");
    const sched = full ? `<div class="qt-pay"><div><span>Due when you accept</span><b>${money(q.total_cents)}</b></div></div>`
      : `<div class="qt-pay"><div class="${q.deposit_paid_at ? "done" : ""}"><span>${q.deposit_pct}% deposit to start${q.deposit_paid_at ? " · paid " + day(q.deposit_paid_at) : ""}</span><b>${money(q.deposit_cents)}</b></div><div class="${q.paid_at ? "done" : ""}"><span>${100 - q.deposit_pct}% at launch${q.paid_at ? " · paid " + day(q.paid_at) : ""}</span><b>${money(bal)}</b></div></div>`;
    const careBox = !care ? "" : open
      ? `<label class="qt-care"><input type="checkbox" id="qtCare"><span><b>Add the ${esc(care.name)}, ${money(care.cents)}/month</b><small>${esc(care.desc || "Hosting, updates and edits after launch.")} Starts at launch. Cancel any time.</small></span></label>`
      : q.care_chosen ? `<div class="qt-care on"><span><b>${esc(care.name)}, ${money(care.cents)}/month</b><small>${q.paid_at ? "Active since launch." : "Starts at launch, with your final payment. Cancel any time."}</small></span></div>` : "";

    let act = "";
    const tel = `<a href="tel:${CONFIG.phone.replace(/[^\d+]/g, "")}">${esc(CONFIG.phone)}</a>`;
    if (preview && q.status === "draft") act = `<div class="qt-note">Preview of a draft. The client sees the accept and pay buttons here once you send it.</div>`;
    else if (q.status === "cancelled") act = `<div class="qt-note">This quote was withdrawn. Please contact us for an up-to-date one.</div>`;
    else if (q.expired) act = `<div class="qt-note">This quote expired on ${day(q.expires_on)}. Call ${tel} or reply to our email and we'll refresh it.</div>`;
    else if (open) act = `<form class="qt-accept" id="qtAccept" novalidate>
        <h2>Ready to start?</h2>
        <p>Type your name to accept this quote. Next you'll pay the ${full ? "total" : "deposit"} of <b>${money(full ? q.total_cents : q.deposit_cents)}</b> by card on Stripe's secure page.</p>
        <label>Your full name<input name="name" autocomplete="name" required maxlength="200" value="${esc(q.client_name || "")}"></label>
        <label class="qt-agree"><input type="checkbox" name="agree" required><span>I accept this quote and Seaside Haven Studios' <a href="terms.html" target="_blank" rel="noopener">terms of service</a>.</span></label>
        <div class="qt-err" id="qtErr" role="alert" hidden></div>
        <button class="btn btn-grad qt-go" type="submit">Accept and pay ${full ? "" : "deposit "}· ${money(full ? q.total_cents : q.deposit_cents)}</button>
        <p class="qt-fine">Cards, Apple Pay and Google Pay. <button type="button" class="qt-link" id="qtNo">Not right for you? Decline</button></p>
      </form>`;
    else if (q.status === "accepted") act = `<div class="qt-accept"><h2>Accepted${q.accepted_name ? " by " + esc(q.accepted_name) : ""}. Thank you!</h2><p>Pay the ${full ? "total" : "deposit"} to get your project on our calendar.</p><div class="qt-err" id="qtErr" role="alert" hidden></div><button class="btn btn-grad qt-go" id="qtPay" type="button">Pay ${full ? "" : "deposit "}· ${money(full ? q.total_cents : q.deposit_cents)}</button><p class="qt-fine">Cards, Apple Pay and Google Pay, on Stripe's secure page.</p></div>`;
    else if (q.status === "deposit_paid") act = `<div class="qt-done"><h2>${justPaid ? "Payment received. We're on it!" : "Deposit paid. We're on it!"}</h2><p>We'll be in touch within one business day to get started. The balance of ${money(bal)} is due at launch, and we'll send you a link right here when your site is ready.</p></div>`;
    else if (q.status === "balance_due") act = `<div class="qt-accept"><h2>Your site is ready</h2><p>Pay the balance of <b>${money(bal)}</b> and we'll put it live.${care && q.care_chosen ? ` Your ${esc(care.name)} (${money(care.cents)}/month) starts with this payment.` : ""}</p><div class="qt-err" id="qtErr" role="alert" hidden></div><button class="btn btn-grad qt-go" id="qtPay" type="button">Pay balance · ${money(bal)}</button><p class="qt-fine">Cards, Apple Pay and Google Pay, on Stripe's secure page.</p></div>`;
    else if (q.status === "paid") act = `<div class="qt-done"><h2>${justPaid ? "Payment received. Thank you!" : "Paid in full. Thank you!"}</h2><p>Your receipt is on its way from Stripe. It's been a pleasure working with you.</p></div>`;
    else if (q.status === "declined") act = `<div class="qt-note">You declined this quote. Changed your mind? Call ${tel} and we'll send a fresh one.</div>`;

    const stamp = { accepted: "Accepted", deposit_paid: "Deposit paid", balance_due: "Balance due", paid: "Paid", declined: "Declined", cancelled: "Withdrawn" }[q.status] || (q.expired ? "Expired" : "");
    doc.innerHTML = `
      <article class="qt-paper">
        <div class="qt-band"></div>
        <div class="qt-head">
          <div class="qt-from"><img src="assets/logo.svg" alt="" class="qt-logo"><div><b>Seaside Haven Studios</b><small>A Seaside Haven LLC company<br>${esc(CONFIG.email)} · ${esc(CONFIG.phone)}</small></div></div>
          <div class="qt-meta"><span class="qt-kind">Quote</span><b>#${q.number}</b><small>${day(q.sent_at || q.created_at)}${q.expires_on ? `<br>Valid until ${day(q.expires_on)}` : ""}</small>${stamp ? `<span class="qt-stamp s-${q.status}">${stamp}</span>` : ""}</div>
        </div>
        <div class="qt-for"><span>Prepared for</span><b>${esc(q.client_name)}</b>${q.client_biz ? `<small>${esc(q.client_biz)}</small>` : ""}</div>
        <h1 class="qt-title">${esc(q.title)}</h1>
        ${q.intro ? `<div class="qt-intro">${para(q.intro)}</div>` : ""}
        <table class="qt-items"><thead><tr><th>What's included</th><th class="n"></th><th class="n">Price</th></tr></thead><tbody>${rows}</tbody>
          <tfoot><tr><td>Total</td><td></td><td class="n">${money(q.total_cents)}</td></tr></tfoot></table>
        ${sched}
        ${careBox}
        ${q.terms ? `<div class="qt-terms"><h3>Good to know</h3>${para(q.terms)}</div>` : ""}
      </article>
      <section class="qt-act">${act}</section>
      <p class="qt-tools"><button type="button" class="qt-link" id="qtPrint">Print or save as PDF</button></p>`;
    state.hidden = true; doc.hidden = false;
    wire();
  }

  function err(text) { const e = $("#qtErr"); if (e) { e.textContent = text; e.hidden = !text; } }
  async function pay(btn) {
    const label = btn.textContent; btn.disabled = true; btn.textContent = "Opening secure checkout…"; err("");
    try { await Pay.quote(token); }
    catch (e) { err(e.status === 503 ? `Card payments aren't switched on yet. Please call us at ${CONFIG.phone} and we'll take it from there.` : e.message); btn.disabled = false; btn.textContent = label; }
  }
  function wire() {
    $("#qtPrint").addEventListener("click", () => print());
    const f = $("#qtAccept");
    if (f) f.addEventListener("submit", async e => {
      e.preventDefault();
      const name = f.elements.name.value.trim(), btn = f.querySelector(".qt-go");
      if (name.length < 2) { err("Please type your full name."); f.elements.name.focus(); return; }
      if (!f.elements.agree.checked) { err("Please tick the box to accept."); return; }
      btn.disabled = true; err("");
      try {
        await Cloud.quotes("accept", { token, name, care: !!($("#qtCare") && $("#qtCare").checked) });
        await load(); render(false);
        const p = $("#qtPay"); if (p) pay(p);
      } catch (e2) { err(e2.message); btn.disabled = false; }
    });
    const p = $("#qtPay"); if (p) p.addEventListener("click", () => pay(p));
    const no = $("#qtNo"); if (no) no.addEventListener("click", () => $("#qtDecline").showModal());
  }
  $("#qtDeclineForm").addEventListener("submit", async e => {
    if (e.submitter && e.submitter.value !== "go") return;
    try { await Cloud.quotes("decline", { token, reason: e.target.elements.reason.value }); await load(); render(false); }
    catch (e2) { err(e2.message); }
  });
})();
