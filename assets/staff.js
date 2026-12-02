/* =====================================================================
   SEASIDE HAVEN STUDIOS — staff tools (staff.html)
   One page for the whole team; the server (functions/staff) decides
   what each role may do, and this page only shows what fits:
     customer service  Members (find, look up, password reset, notes), Reports (read only)
     manager           + approve or take down sites, billing links, Quotes
     admin             + Team (add, change, remove staff) and Activity
   ===================================================================== */
(async () => {
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const say = (el, text, kind = "err") => { el.textContent = text; el.className = "msg " + kind; el.hidden = !text; };
  const ic = id => `<svg class="xi" viewBox="0 0 24 24" aria-hidden="true"><use href="#x-${id}"/></svg>`;
  const day = d => d ? new Date(d).toLocaleDateString(undefined, { month: "short", day: "numeric", year: new Date(d).getFullYear() === new Date().getFullYear() ? undefined : "numeric" }) : "never";
  const ago = d => { if (!d) return "never"; const m = Math.round((Date.now() - new Date(d)) / 60000); return m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " hr ago" : m < 10080 ? Math.round(m / 1440) + "d ago" : day(d); };
  const RANK = { support: 1, manager: 2, admin: 3 };
  const ROLE = { admin: "Admin", manager: "Manager", support: "Customer service" };
  const HELP = {
    support: "Customer service: finds members and their sites, sends password resets, leaves notes, and sees reports and quote requests.",
    manager: "Manager: everything customer service does, plus building and sending quotes, approving or taking down sites, and billing links.",
    admin: "Admin: everything, including adding and removing staff."
  };
  const PLAN = { free: "Free", monthly: "Monthly", owned: "Owned" };
  const REVIEW = { ok: ["Online", "live"], pending: ["Checking", "sea"], held: ["Held for review", "sun"], suspended: ["Taken down", "off"] };
  const REASONS = { phishing: "Asks for passwords or bank details", scam: "Scam or fraud", impersonation: "Pretends to be another business", malware: "Harmful downloads", illegal: "Illegal content", other: "Something else" };
  const msg = $("#sMsg");

  if (!Cloud.on) { say(msg, "Accounts aren't switched on yet.", "info"); return; }
  const user = await Cloud.user();
  if (!user) { location.replace("account.html?next=" + encodeURIComponent(pageName() + location.search)); return; }

  let role = null;
  try { role = (await Cloud.staff("whoami")).role; }
  catch (e) { say(msg, /not found|404|reach/i.test(e.message) ? "Staff tools aren't set up yet. Deploy the staff function in Supabase (see backend/README.md, \"Staff\")." : e.message); return; }
  if (!role) { say(msg, `Staff tools are for the Seaside Haven team. You're signed in as ${user.email}. Ask an admin to add this email on their Staff page.`, "info"); return; }
  const can = min => RANK[role] >= RANK[min];
  $("#sRole").textContent = ROLE[role]; $("#sRole").hidden = false;
  $("#sQuotes").hidden = false;
  document.querySelectorAll("[data-min]").forEach(el => el.hidden = !can(el.dataset.min));
  $("#sBody").hidden = false;

  /* ---------- tabs ---------- */
  let show = "members";
  const loaded = {};
  function tab(name) {
    show = name;
    document.querySelectorAll("[data-show]").forEach(b => b.setAttribute("aria-selected", b.dataset.show === name));
    document.querySelectorAll("[data-pane]").forEach(p => p.hidden = p.dataset.pane !== name);
    say(msg, "");
    if (!loaded[name]) { loaded[name] = true; ({ reports: loadReports, team: loadTeam, log: loadLog }[name] || (() => {}))(); }
    try { history.replaceState(null, "", "#" + name); } catch (e) { /* file:// */ }
  }
  document.querySelectorAll("[data-show]").forEach(b => b.addEventListener("click", () => tab(b.dataset.show)));

  /* ---------- members ---------- */
  let timer = null, lastQ = "";
  $("#sQ").addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(find, 350); });
  $("#sFind").addEventListener("submit", e => { e.preventDefault(); clearTimeout(timer); find(true); });
  async function find(force) {
    const q = $("#sQ").value.trim();
    if (q === lastQ && !force) return;
    lastQ = q;
    if (q.length < 2) return;
    $("#sMembers").innerHTML = `<div class="ax-sk" style="height:140px"></div>`;
    try {
      const { members } = await Cloud.staff("find", { q });
      if (q !== lastQ) return;
      $("#sMembers").innerHTML = members.length ? `<div class="ax-card ax-grp st-rows">${members.map(m => `
        <button type="button" data-member="${m.id}"><span class="st-av">${esc((m.email || "?")[0].toUpperCase())}</span>
          <span class="st-mid"><b>${esc(m.email)}</b><small>${m.sites == null ? "" : `${m.sites} site${m.sites == 1 ? "" : "s"}${m.paid ? ` · ${m.paid} paid` : ""} · `}last in ${ago(m.last_sign_in_at)}</small></span>${ic("right")}</button>`).join("")}</div>`
        : `<div class="ax-card ax-empty sm"><h2>No one found</h2><p>Nobody's email or site matches “${esc(q)}”.</p></div>`;
    } catch (e) { $("#sMembers").innerHTML = ""; say(msg, e.message); }
  }
  document.addEventListener("click", e => { const b = e.target.closest("[data-member]"); if (b) openMember(b.dataset.member); });

  let mem = null;
  async function openMember(id) {
    const dlg = $("#sMem");
    $("#sMemT").textContent = "Member"; say($("#sMemMsg"), "");
    $("#sMemBody").innerHTML = `<div class="ax-sk" style="height:320px"></div>`;
    if (!dlg.open) dlg.showModal();
    try { mem = await Cloud.staff("member", { id }); drawMember(); }
    catch (e) { $("#sMemBody").innerHTML = ""; say($("#sMemMsg"), e.message); }
  }
  function drawMember() {
    const { member: m, sites, notes, requests, quotes } = mem;
    $("#sMemT").textContent = m.email;
    const siteHtml = sites.length ? sites.map(s => {
      const [rl, rt] = REVIEW[s.review] || [s.review, ""];
      const live = s.plan === "monthly" || (s.plan === "free" && s.published_at);
      const acts = [];
      if (can("manager")) {
        if (s.review !== "suspended") acts.push(`<button class="ax-btn sm" type="button" data-review="suspended" data-site="${s.id}">Take down</button>`);
        if (s.review !== "ok") acts.push(`<button class="ax-btn sm pri" type="button" data-review="ok" data-site="${s.id}">Put online</button>`);
      }
      if (s.stripe) acts.push(`<a class="ax-btn sm" href="${esc(s.stripe)}" target="_blank" rel="noopener">${ic("card")}Billing</a>`);
      return `<article class="ax-card st-site">
        <div class="qa-rtop"><b>${esc(s.name)}</b><span class="ax-pill ${rt}">${live || s.review !== "ok" ? rl : "Not published"}</span></div>
        <a class="st-addr" href="https://${esc(s.address)}" target="_blank" rel="noopener">${ic("link")}${esc(s.address)}</a>
        <small class="st-meta">${PLAN[s.plan] || s.plan} plan${s.plan === "monthly" && s.tier === "pro" ? " (Pro)" : ""}${s.owned ? " · bought outright" : ""} · made ${day(s.created_at)} · edited ${ago(s.updated_at)}${s.published_at ? ` · published ${day(s.published_at)}` : ""}</small>
        ${s.reports || s.unread ? `<small class="st-meta">${s.reports ? `<span class="st-warn">${s.reports} report${s.reports === 1 ? "" : "s"} this month</span>` : ""}${s.reports && s.unread ? " · " : ""}${s.unread ? `${s.unread} unread form message${s.unread === 1 ? "" : "s"}` : ""}</small>` : ""}
        ${acts.length ? `<div class="ax-mact">${acts.join("")}</div>` : ""}
      </article>`;
    }).join("") : `<p class="st-none">No sites yet.</p>`;
    const qHtml = requests.length || quotes.length ? `<p class="ax-lbl">Quotes</p><div class="ax-card ax-grp st-rows">
      ${quotes.map(q => `<a href="quotes.html"><span class="st-mid"><b>#${q.number} · ${esc(q.title)}</b><small>${esc(q.status.replace("_", " "))} · $${(q.total_cents / 100).toLocaleString()} · ${day(q.created_at)}</small></span>${ic("right")}</a>`).join("")}
      ${requests.map(r => `<a href="quotes.html"><span class="st-mid"><b>Request${r.need ? ": " + esc(r.need) : ""}</b><small>${esc(r.status)} · ${day(r.created_at)}</small></span>${ic("right")}</a>`).join("")}</div>` : "";
    $("#sMemBody").innerHTML = `
      <div class="st-head"><span class="avatar lg" aria-hidden="true"><span>${esc((m.email || "?")[0].toUpperCase())}</span></span><div><b>${esc(m.email)}</b>
        <small>Joined ${day(m.created_at)} · last signed in ${ago(m.last_sign_in_at)}${m.confirmed ? "" : " · email not confirmed"}${m.staff ? ` · ${ROLE[m.staff]} on staff` : ""}</small></div></div>
      <div class="st-quick">
        <a class="ax-btn sm" href="mailto:${esc(m.email)}">${ic("mail")}Email</a>
        <button class="ax-btn sm" type="button" id="sReset">${ic("key")}Send password reset</button>
      </div>
      <p class="ax-lbl">Sites</p><div class="st-list">${siteHtml}</div>
      ${qHtml}
      <p class="ax-lbl">Notes</p>
      <form class="st-note f" id="sNote"><textarea name="body" rows="2" maxlength="4000" placeholder="Called about billing, sent a reset..." aria-label="New note"></textarea><button class="ax-btn sm pri" type="submit">Add note</button></form>
      <div class="st-notes">${notes.map(n => `<div class="ax-card st-n"><p>${esc(n.body)}</p><small>${esc(n.author)} · ${ago(n.created_at)}${n.author === (user.email || "").toLowerCase() || role === "admin" ? ` · <button class="linkish" type="button" data-delnote="${n.id}">Delete</button>` : ""}</small></div>`).join("") || `<p class="st-none">No notes yet. Notes are only seen by staff.</p>`}</div>`;
    $("#sReset").addEventListener("click", async ev => {
      const b = ev.currentTarget;
      if (!confirm(`Email ${m.email} a code to choose a new password?`)) return;
      b.disabled = true;
      try { await Cloud.staff("reset", { id: m.id }); say($("#sMemMsg"), `Password reset sent to ${m.email}. They type the code from that email on the sign-in page.`, "ok"); }
      catch (e) { say($("#sMemMsg"), e.message); }
      b.disabled = false;
    });
    $("#sNote").addEventListener("submit", async ev => {
      ev.preventDefault();
      const f = ev.currentTarget, body = f.elements.body.value.trim();
      if (!body) return;
      f.querySelector("button").disabled = true;
      try { const { note } = await Cloud.staff("note", { id: m.id, body }); mem.notes.unshift(note); drawMember(); }
      catch (e) { say($("#sMemMsg"), e.message); f.querySelector("button").disabled = false; }
    });
  }
  $("#sMemBody").addEventListener("click", async e => {
    const del = e.target.closest("[data-delnote]");
    if (del) {
      if (!confirm("Delete this note?")) return;
      try { await Cloud.staff("delNote", { id: del.dataset.delnote }); mem.notes = mem.notes.filter(n => n.id !== del.dataset.delnote); drawMember(); }
      catch (err) { say($("#sMemMsg"), err.message); }
      return;
    }
    const rv = e.target.closest("[data-review]");
    if (rv) {
      const ok = await decide(rv.dataset.site, rv.dataset.review, rv);
      if (ok) { say($("#sMemMsg"), rv.dataset.review === "ok" ? "Site is back online within a minute." : "Site is offline within a minute.", "ok"); openMember(mem.member.id); loaded.reports = false; }
    }
  });
  async function decide(site, review, btn) {
    const sure = review === "suspended" ? "Take this site down? It goes offline within a minute, and its owner can't bring it back by publishing again." : "Put this site online?";
    if (!confirm(sure)) return false;
    if (btn) btn.disabled = true;
    try { await Cloud.staff("review", { site, review }); return true; }
    catch (e) { say(show === "reports" ? msg : $("#sMemMsg"), e.message); if (btn) btn.disabled = false; return false; }
  }

  /* ---------- reports ---------- */
  async function loadReports() {
    const box = $("#sReports");
    box.innerHTML = `<div class="ax-sk" style="height:200px"></div>`;
    try {
      const { sites } = await Cloud.staff("reports");
      const waiting = sites.filter(s => s.review === "held").length;
      $("#sRepN").textContent = waiting || "";
      box.innerHTML = sites.length ? sites.map(s => {
        const [rl, rt] = REVIEW[s.review] || [s.review, ""];
        return `<article class="ax-card st-site st-rep ${s.review}">
          <div class="qa-rtop"><b>${esc(s.name)}</b><span class="ax-pill ${rt}">${rl}</span></div>
          <span class="st-addr">${ic("link")}${esc(s.address)}</span>
          <small class="st-meta">${PLAN[s.plan] || s.plan} plan · owner <button class="linkish" type="button" data-member="${s.owner}">${esc(s.owner_email || "unknown")}</button></small>
          ${s.reports.length ? `<ul class="st-reps">${s.reports.slice(0, 6).map(r => `<li><b>${esc(REASONS[r.reason] || r.reason)}</b> · ${ago(r.created_at)}${r.details ? `<br><span>${esc(r.details)}</span>` : ""}${r.reporter_email ? `<br><small>from ${esc(r.reporter_email)}</small>` : ""}</li>`).join("")}${s.reports.length > 6 ? `<li><small>and ${s.reports.length - 6} more</small></li>` : ""}</ul>` : ""}
          <div class="ax-mact">
            ${s.view ? `<a class="ax-btn sm" href="${esc(s.view.replace(/\/functions\/v1\/[^/?]+/, Cloud.fnUrl("safety").replace(/^https?:\/\/[^/]+/, "")))}" target="_blank" rel="noopener">${ic("eye")}Read page text</a>` : ""}
            ${can("manager") ? `${s.review !== "ok" ? `<button class="ax-btn sm pri" type="button" data-rep="ok" data-site="${s.id}">Approve: put online</button>` : ""}${s.review !== "suspended" ? `<button class="ax-btn sm danger" type="button" data-rep="suspended" data-site="${s.id}">Take down</button>` : ""}` : ""}
          </div>
        </article>`;
      }).join("") + (can("manager") ? "" : `<p class="ax-fine st-fine">A manager or admin approves or takes down sites. "Read page text" shows the page as plain text, so nothing on it can run.</p>`)
        : `<div class="ax-card ax-empty sm"><h2>All clear</h2><p>No sites are held, and nobody has reported a site in the last 30 days.</p></div>`;
    } catch (e) { box.innerHTML = ""; say(msg, e.message); }
  }
  $("#sReports").addEventListener("click", async e => {
    const b = e.target.closest("[data-rep]"); if (!b) return;
    if (await decide(b.dataset.site, b.dataset.rep, b)) { say(msg, b.dataset.rep === "ok" ? "Approved. It's online within a minute." : "Taken down. It's offline within a minute.", "ok"); loadReports(); }
  });

  /* ---------- team (admin) ---------- */
  const addForm = $("#sAdd");
  const roleHelp = () => $("#sRoleHelp").textContent = HELP[addForm.elements.role.value];
  addForm.elements.role.addEventListener("change", roleHelp); roleHelp();
  async function loadTeam() {
    const box = $("#sTeam");
    box.innerHTML = `<div class="ax-sk" style="height:160px"></div>`;
    try {
      const { staff } = await Cloud.staff("team");
      const me = (user.email || "").toLowerCase();
      box.innerHTML = `<p class="ax-lbl">On staff</p><div class="ax-card ax-grp st-rows st-team">${staff.map(s => `
        <div class="st-tm" data-email="${esc(s.email)}"><span class="st-av">${esc(s.email[0].toUpperCase())}</span>
          <span class="st-mid"><b>${esc(s.name || s.email)}</b><small>${s.name ? esc(s.email) + " · " : ""}${s.owner ? "Owner, set in Supabase" : s.email === me ? "You" : "Added " + day(s.created_at)}</small></span>
          ${s.owner || s.email === me ? `<span class="ax-pill sea">${ROLE[s.role]}</span>` : `<span class="st-ctl"><select aria-label="Role for ${esc(s.email)}" data-role>${Object.keys(ROLE).map(r => `<option value="${r}"${r === s.role ? " selected" : ""}>${ROLE[r]}</option>`).join("")}</select><button class="ax-ib" type="button" data-remove aria-label="Remove ${esc(s.email)}">${ic("x")}</button></span>`}
        </div>`).join("")}</div>
        <p class="ax-fine st-fine">People sign in with the email you add here. If they don't have an account yet, they create one with that email and their role starts working once it's confirmed.</p>`;
    } catch (e) { box.innerHTML = ""; say(msg, e.message); }
  }
  addForm.addEventListener("submit", async e => {
    e.preventDefault();
    const f = addForm.elements, email = f.email.value.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { say($("#sAddMsg"), "Type the email they sign in with."); f.email.focus(); return; }
    const btn = addForm.querySelector("button[type=submit]"); btn.disabled = true;
    try {
      const d = await Cloud.staff("addStaff", { email, name: f.name.value, role: f.role.value });
      say($("#sAddMsg"), `${email} is now ${ROLE[f.role.value]}.${d.emailed ? " We emailed them how to sign in." : " Let them know to sign in with that email."}`, "ok");
      addForm.reset(); roleHelp(); loadTeam(); loaded.log = false;
    } catch (err) { say($("#sAddMsg"), err.message); }
    btn.disabled = false;
  });
  $("#sTeam").addEventListener("change", async e => {
    const sel = e.target.closest("[data-role]"); if (!sel) return;
    const email = sel.closest("[data-email]").dataset.email;
    sel.disabled = true;
    try { await Cloud.staff("addStaff", { email, role: sel.value, notify: false }); say(msg, `${email} is now ${ROLE[sel.value]}.`, "ok"); loaded.log = false; }
    catch (err) { say(msg, err.message); loadTeam(); }
    sel.disabled = false;
  });
  $("#sTeam").addEventListener("click", async e => {
    const b = e.target.closest("[data-remove]"); if (!b) return;
    const email = b.closest("[data-email]").dataset.email;
    if (!confirm(`Remove ${email} from staff? Their account stays; they just lose staff tools.`)) return;
    b.disabled = true;
    try { await Cloud.staff("removeStaff", { email }); say(msg, `${email} was removed from staff.`, "ok"); loadTeam(); loaded.log = false; }
    catch (err) { say(msg, err.message); b.disabled = false; }
  });

  /* ---------- activity (admin) ---------- */
  async function loadLog() {
    const box = $("#sLog");
    box.innerHTML = `<div class="ax-sk" style="height:160px"></div>`;
    try {
      const { log } = await Cloud.staff("log");
      box.innerHTML = log.length ? log.map(l => `<div class="st-lg"><span class="st-mid"><b>${esc(l.action)}${l.target ? `: ${esc(l.target)}` : ""}</b><small>${esc(l.actor)} · ${ago(l.at)}${l.detail ? " · " + esc(l.detail) : ""}</small></span></div>`).join("")
        : `<div class="ax-empty sm"><h2>Nothing yet</h2><p>Staff changes, password resets and site decisions show up here.</p></div>`;
    } catch (e) { box.innerHTML = ""; say(msg, e.message); }
  }

  document.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", () => b.closest("dialog").close()));
  document.querySelectorAll("dialog").forEach(d => d.addEventListener("click", e => { if (e.target === d) d.close(); }));

  /* open on a tab from the address (#reports), and show the held count right away */
  const start = location.hash.slice(1);
  tab(["reports", "team", "log"].includes(start) && document.querySelector(`[data-show="${start}"]:not([hidden])`) ? start : "members");
  if (show !== "reports") Cloud.staff("reports").then(d => { const n = d.sites.filter(s => s.review === "held").length; $("#sRepN").textContent = n || ""; }).catch(() => {});
})();
