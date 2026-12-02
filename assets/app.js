/* CONFIG (phone, email, payment links, form inbox) lives in assets/config.js */

document.documentElement.classList.remove("no-js");

/* customer accounts (CONFIG.cloud): add a "My sites" link to the menus */
if (CONFIG.cloud && CONFIG.cloud.url && CONFIG.cloud.key) {
  const signedIn = (() => { try { return !!localStorage.getItem("shs-session"); } catch (e) { return false; } })();
  const label = signedIn ? "My sites" : "Sign in", href = signedIn ? "dashboard.html" : "account.html";
  document.querySelectorAll(".links").forEach(n => { const a = document.createElement("a"); a.href = href; a.textContent = label; n.appendChild(a); });
  if ("serviceWorker" in navigator && location.protocol === "https:") addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
}

/* every page opens at the top (unless the link points at a section) */
if ("scrollRestoration" in history) history.scrollRestoration = "manual";
const toTop = () => { if (!location.hash) scrollTo({ top: 0, behavior: "instant" }); };
toTop(); addEventListener("pageshow", toTop);
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const money = n => "$" + Math.round(n).toLocaleString();

$$("[data-cfg]").forEach(el => el.textContent = CONFIG[el.dataset.cfg]);
$$('[data-href="tel"]').forEach(a => a.href = "tel:" + CONFIG.phone.replace(/[^\d+]/g, ""));
$$('[data-href="mail"]').forEach(a => a.href = "mailto:" + CONFIG.email);
$$(".yr").forEach(el => el.textContent = new Date().getFullYear());

/* the iPhone app: a "Get the app" band in every footer, and App Store buttons that use CONFIG.appStore */
const APPLE = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16.4 12.6c0-2.4 2-3.6 2.1-3.7-1.2-1.7-3-1.9-3.6-2-1.5-.2-3 .9-3.7.9-.8 0-2-.9-3.3-.8-1.7 0-3.2 1-4.1 2.5-1.8 3.1-.5 7.6 1.3 10.1.8 1.2 1.8 2.6 3.1 2.5 1.2 0 1.7-.8 3.2-.8 1.5 0 1.9.8 3.2.8 1.3 0 2.2-1.2 3-2.4.9-1.4 1.3-2.7 1.3-2.8 0 0-2.5-1-2.5-4.3zM14 5.4c.7-.8 1.1-1.9 1-3-1 0-2.1.7-2.8 1.5-.6.7-1.2 1.8-1 2.9 1.1.1 2.1-.6 2.8-1.4z"/></svg>';
/* a real App Store link has a numeric app id (id1234567890); anything else means "not listed yet" */
const appListed = () => /^https:\/\/apps\.apple\.com\/.*\/id[1-9]\d{5,}/.test(CONFIG.appStore || "");
const storeBadge = () => appListed()
  ? `<a class="as-badge" href="${CONFIG.appStore}" target="_blank" rel="noopener">${APPLE}<span><small>Download on the</small>App Store</span></a>`
  : pageName() === "app.html"
    ? `<span class="as-badge soon">${APPLE}<span><small>Coming soon to the</small>App Store</span></span>`
    : `<a class="as-badge soon" href="app.html">${APPLE}<span><small>Coming soon to the</small>App Store</span></a>`;
$$("[data-appstore]").forEach(el => el.outerHTML = storeBadge());
if (!appListed()) $$("[data-appstore-eyebrow]").forEach(el => { el.lastChild.textContent = "Coming soon to the App Store"; });
if (!document.documentElement.classList.contains("in-app") && pageName() !== "app.html") $$("footer > .wrap").forEach(w => {
  const band = document.createElement("div"); band.className = "f-app";
  band.innerHTML = `<a class="f-app-shot" href="app.html" aria-hidden="true" tabindex="-1"><img src="assets/app-home.jpg" alt="" loading="lazy" width="390" height="844"></a>
    <div class="f-app-copy"><h4>Get the app</h4><p>Edit your site, answer new messages and publish, right from your iPhone.</p></div>
    <div class="f-app-acts">${storeBadge()}<a class="f-app-more" href="app.html">See what it does</a></div>`;
  w.insertBefore(band, w.querySelector(".f-grid"));
  const col = w.querySelector(".f-grid > div:nth-child(2) ul"); if (col) col.insertAdjacentHTML("beforeend", '<li><a href="app.html">iPhone app</a></li>');
});

function toast(text) {
  let t = $(".toast");
  if (!t) { t = document.createElement("div"); t.className = "toast"; t.setAttribute("role", "status"); document.body.appendChild(t); }
  t.textContent = text; t.classList.add("on");
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("on"), 2600);
}

/* checkout buttons (data-pay) are handled by assets/pay.js */

/* header and the phone menu */
(() => {
  const hdr = $("#hdr");
  const onScroll = () => hdr.classList.toggle("scrolled", scrollY > 20);
  addEventListener("scroll", onScroll, { passive: true }); onScroll();
  const mb = $("#menuBtn"), mm = $("#mobileMenu");
  if (!mb || !mm) return;

  const ic = d => `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const I = {
    home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
    tag: '<path d="M20.6 13.4l-7.2 7.2a2 2 0 01-2.8 0L3 13V3h10l7.6 7.6a2 2 0 010 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 015 .5c0 1.7-2.5 2-2.5 3.5M12 17h.01"/>',
    chat: '<path d="M21 12a8 8 0 01-11.6 7.1L4 20l1-4.6A8 8 0 1121 12z"/>',
    grid: '<path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"/>',
    pen: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/>',
    redo: '<path d="M21 12a9 9 0 11-3-6.7L21 8M21 3v5h-5"/>',
    lab: '<path d="M9 3h6M10 3v6L4 19a1 1 0 001 2h14a1 1 0 001-2l-6-10V3"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
    mobile: '<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M11 18h2"/>',
    phone: '<path d="M22 16.9v3a2 2 0 01-2.2 2 19.8 19.8 0 01-8.6-3.1 19.5 19.5 0 01-6-6A19.8 19.8 0 012.1 4.2 2 2 0 014.1 2h3a2 2 0 012 1.7c.1.9.4 1.8.7 2.7a2 2 0 01-.5 2.1L8 9.8a16 16 0 006 6l1.3-1.3a2 2 0 012.1-.4c.9.3 1.8.6 2.7.7a2 2 0 011.7 2z"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    chev: '<path d="M9 6l6 6-6 6"/>'
  };
  const here = pageName();
  const cur = h => h === here ? ' aria-current="page"' : "";
  const signedIn = (() => { try { return !!localStorage.getItem("shs-session"); } catch (e) { return false; } })();
  const cloud = CONFIG.cloud && CONFIG.cloud.url && CONFIG.cloud.key;
  const row = (h, i, t) => `<a class="mm-row" href="${h}"${cur(h)}><span class="mm-i">${ic(I[i])}</span><span>${t}</span>${ic(I.chev)}</a>`;
  const tile = (h, i, t, sub) => `<a class="mm-tile" href="${h}"${cur(h)}><span class="mm-i">${ic(I[i])}</span><b>${t}</b><small>${sub}</small></a>`;

  mm.innerHTML = `
    <div class="mm-sheet" role="dialog" aria-modal="true" aria-label="Menu">
      <div class="mm-top"><span class="mm-brand"><img src="assets/logo.svg" alt="" width="26" height="26">Menu</span>
        <button class="mm-x" type="button" aria-label="Close menu">${ic(I.x)}</button></div>
      <div class="mm-body">
        <div class="mm-cta">
          <a class="mm-main" href="contact.html">Get a free quote</a>
          <a class="mm-alt" href="editor.html">Or build it yourself from $${(CONFIG.editorPrice && CONFIG.editorPrice.monthly) || 5}/mo</a>
        </div>
        <p class="mm-h">Services</p>
        <div class="mm-tiles">
          ${tile("templates.html", "grid", "Templates", "54 designs")}
          ${tile("editor.html", "pen", "Site editor", "Free to try")}
          ${tile("revamp.html", "redo", "Revamp", "40% off")}
          ${tile("showcase.html", "lab", "Skills lab", "Live demos")}
        </div>
        <p class="mm-h">Explore</p>
        <div class="mm-list">
          ${row("index.html", "home", "Home")}
          ${row("pricing.html", "tag", "Pricing")}
          ${row("faq.html", "help", "Questions")}
          ${row("contact.html", "chat", "Contact us")}
          ${row("app.html", "mobile", "Get the app")}
        </div>
      </div>
      <div class="mm-foot">
        ${cloud ? `<a class="mm-acct" href="${signedIn ? "dashboard.html" : "account.html"}"><span class="mm-av">${ic(I.user)}</span><span><b>${signedIn ? "My sites" : "Sign in"}</b><small>${signedIn ? "Edit and publish your sites" : "Or create a free account"}</small></span>${ic(I.chev)}</a>` : ""}
        <a class="mm-call" data-href="tel" href="tel:${CONFIG.phone.replace(/[^\d+]/g, "")}">${ic(I.phone)}<span>${CONFIG.phone}</span></a>
      </div>
    </div>`;
  document.body.appendChild(mm);   /* out of the header, so it can cover the whole screen */

  const set = o => {
    mm.classList.toggle("open", o);
    mb.setAttribute("aria-expanded", o);
    document.documentElement.classList.toggle("mm-on", o);
    if (o) setTimeout(() => $(".mm-x", mm).focus(), 50); else mb.focus({ preventScroll: true });
  };
  mb.addEventListener("click", () => set(!mm.classList.contains("open")));
  $(".mm-x", mm).addEventListener("click", () => set(false));
  mm.addEventListener("click", e => { if (e.target === mm || e.target.closest("a")) set(false); });   /* tap outside, or follow a link */
  document.addEventListener("keydown", e => { if (e.key === "Escape" && mm.classList.contains("open")) set(false); });
  addEventListener("resize", () => { if (innerWidth > 1000 && mm.classList.contains("open")) set(false); });
})();

/* services dropdown: opens on hover (mouse) and click/keyboard (everyone) */
$$(".dd").forEach(dd => {
  const btn = $(".dd-btn", dd), set = o => { dd.classList.toggle("open", o); btn.setAttribute("aria-expanded", o); };
  btn.addEventListener("click", () => set(!dd.classList.contains("open")));
  if (matchMedia("(hover: hover)").matches) { dd.addEventListener("mouseenter", () => set(true)); dd.addEventListener("mouseleave", () => set(false)); }
  dd.addEventListener("keydown", e => { if (e.key === "Escape") { set(false); btn.focus(); } });
  document.addEventListener("click", e => { if (!dd.contains(e.target)) set(false); });
  dd.addEventListener("focusout", e => { if (!dd.contains(e.relatedTarget)) set(false); });
});

/* back-to-top button */
(() => {
  const b = document.createElement("button");
  b.type = "button"; b.className = "to-top"; b.setAttribute("aria-label", "Back to top");
  b.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7"/></svg>';
  b.addEventListener("click", () => scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" }));
  document.body.appendChild(b);
  /* On phones and tablets the button sits over the text, so it only appears while you scroll back up
     (the moment you'd want it) and tucks away again when you scroll down or stop for a few seconds.
     On wide screens it sits in the empty margin beside the page, so it just stays put. */
  const wide = matchMedia("(min-width: 1100px)");
  let lastY = scrollY, idle = 0;
  const hide = () => { if (!b.matches(":hover,:focus-visible")) b.classList.remove("on"); };
  const show = () => {
    const y = scrollY, up = y < lastY - 2, down = y > lastY + 2;
    if (y < 600) b.classList.remove("on");
    else if (wide.matches || up) b.classList.add("on");
    else if (down) b.classList.remove("on");
    if (y !== lastY) lastY = y;
    clearTimeout(idle);
    if (!wide.matches && b.classList.contains("on")) idle = setTimeout(hide, 2500);
  };
  addEventListener("scroll", show, { passive: true }); show();
})();

/* reveal on scroll */
(() => {
  const els = $$(".rv");
  if (reduce || !("IntersectionObserver" in window)) { els.forEach(e => e.classList.add("in")); return; }
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }), { rootMargin: "0px 0px -8% 0px" });
  els.forEach(e => io.observe(e));
})();

/* run a callback once when an element scrolls into view */
function onView(el, fn) {
  if (!el) return;
  if (!("IntersectionObserver" in window)) return fn();
  const io = new IntersectionObserver(es => { if (es[0].isIntersecting) { io.disconnect(); fn(); } }, { threshold: .35 });
  io.observe(el);
}

/* cursor spotlight on cards */
$$(".spot").forEach(el => el.addEventListener("pointermove", e => {
  const b = el.getBoundingClientRect();
  el.style.setProperty("--mx", e.clientX - b.left + "px"); el.style.setProperty("--my", e.clientY - b.top + "px");
}));

/* hero word rotator */
(() => {
  const r = $(".rotator"); if (!r || reduce) return;
  const words = $$("span", r); let i = 0;
  setInterval(() => {
    const cur = words[i]; i = (i + 1) % words.length;
    cur.classList.remove("on"); cur.classList.add("out");
    setTimeout(() => cur.classList.remove("out"), 500);
    words[i].classList.add("on");
  }, 2400);
})();

/* ---------- scaled template rendering ---------- */
const DEVICES = { desktop: 1280, tablet: 820, phone: 390 };
function mountScaled(box, t, pal, width = 1280, fill = false, pg = 0) {
  box.innerHTML = `<div class="scale" style="width:${width}px">${tpRender(t, pal, pg)}</div>`;
  const sc = box.firstElementChild, tp = sc.firstElementChild;
  const fit = () => {
    const s = box.clientWidth / width;
    sc.style.transform = `scale(${s})`;
    if (fill) box.style.height = Math.min(+box.dataset.maxh || Infinity, tp.offsetHeight * s) + "px";
    else box.style.setProperty("--scroll", Math.max(0, tp.offsetHeight - box.clientHeight / s) + "px");
  };
  fit();
  if (!box._ro && "ResizeObserver" in window) { box._ro = new ResizeObserver(() => box._fit && box._fit()); box._ro.observe(box); }
  box._fit = fit;
  if (document.fonts) document.fonts.ready.then(fit);
}
/* make a mounted template clickable: its menu, buttons and footer links switch pages */
function liveNav(box, onPage, scroller) {
  if (box._live) return; box._live = true;
  box.addEventListener("click", e => {
    const burger = e.target.closest("[data-burger]");
    if (burger) { burger.closest(".tp").classList.toggle("menu-open"); box._fit && box._fit(); return; }
    const a = e.target.closest("[data-pg]");
    if (a) { e.preventDefault(); onPage(+a.dataset.pg); (scroller || box).scrollTop = 0; }
  });
}
const tplById = id => typeof TEMPLATES !== "undefined" && tplGet(id);

/* hero stack + featured thumbs */
$$("[data-thumb]").forEach(el => { const t = tplById(el.dataset.thumb); if (t) mountScaled(el, t, +(el.dataset.pal || 0)); });

/* hero stack follows the cursor a little */
(() => {
  const st = $(".stack"); if (!st || reduce) return;
  const cards = $$(".sc", st), base = cards.map(c => getComputedStyle(c).transform);
  st.closest("section").addEventListener("pointermove", e => {
    const x = (e.clientX / innerWidth - .5) * 2, y = (e.clientY / innerHeight - .5) * 2;
    cards.forEach((c, i) => c.style.transform = `${base[i] === "none" ? "" : base[i]} translate3d(${x * (i + 1) * 6}px,${y * (i + 1) * 5}px,0)`);
  });
})();

/* ---------- template cards + gallery ---------- */
function cardHTML(t) {
  const pals = t.vname ? [tpPal(t)] : t.pal;
  return `<button class="tcard rv" type="button" data-id="${t.id}" aria-label="Preview the ${t.name} template${t.vname ? ", " + t.vname : ""}">
    <div class="mbar"><i></i><i></i><i></i></div>
    <div class="thumb" data-tid="${t.id}"></div>
    <div class="meta"><div class="top"><h3>${t.name}</h3><span class="chip">${t.industry}</span></div><p>${t.vname ? `<b class="vtag">${t.vname}</b>` : t.blurb}</p>
    <div class="sw">${pals.map(q => `<i style="background:linear-gradient(135deg,${q.bg} 50%,${q.ac} 50%)"></i>`).join("")}<span class="view">5-page live preview →</span></div></div>
  </button>`;
}
/* thumbnails are full live renders, so each one is drawn only when it scrolls near the screen */
const thumbIO = "IntersectionObserver" in window ? new IntersectionObserver(es => es.forEach(e => {
  if (!e.isIntersecting) return;
  thumbIO.unobserve(e.target); mountScaled(e.target, tplById(e.target.dataset.tid));
}), { rootMargin: "500px 0px" }) : null;
function fillGrid(grid, list, append = false) {
  if (!append) grid.innerHTML = "";
  const from = grid.children.length;
  grid.insertAdjacentHTML("beforeend", list.map(cardHTML).join(""));
  [...grid.children].slice(from).forEach(c => {
    const th = $(".thumb", c);
    thumbIO ? thumbIO.observe(th) : mountScaled(th, tplById(th.dataset.tid));
    c.addEventListener("click", () => openPreview(c.dataset.id));
    requestAnimationFrame(() => c.classList.add("in"));
  });
}
/* live counts anywhere on the site: data-count="designs|ready|combos" */
if (typeof TEMPLATES !== "undefined") {
  const st = tplStats();
  $$("[data-count]").forEach(el => { const n = st[el.dataset.count || "designs"]; el.textContent = el.dataset.round ? (Math.floor(n / 1000) * 1000).toLocaleString() + "+" : n.toLocaleString(); });
}
(() => {
  const feat = $("#tfeatured");
  if (feat) fillGrid(feat, feat.dataset.ids.split(",").map(tplById).filter(Boolean));
  const grid = $("#tgrid"); if (!grid) return;
  const PAGE = 24, fl = $("#filters"), q = $("#tsearch"), empty = $(".empty"), more = $("#tmore"), count = $("#tcount"), modes = $$("#tmode button");
  /* every ready-made look: the designs first, then one variation of each design per round */
  const everything = [...TEMPLATES];
  for (let r = 0; r < VARIANTS_PER_DESIGN; r++) TEMPLATES.forEach(t => everything.push(tplVariants(t)[r]));
  const hay = new Map(everything.map(t => [t.id, tplHay(t)]));
  const cats = ["All", ...new Set(TEMPLATES.map(t => t.cat))];
  fl.insertAdjacentHTML("afterbegin", cats.map((c, i) => `<button type="button" aria-pressed="${i === 0}" data-cat="${c}">${c}</button>`).join(""));
  let cat = "All", mode = "designs", found = [], shown = 0;
  const showMore = () => {
    fillGrid(grid, found.slice(shown, shown + PAGE), shown > 0); shown = Math.min(found.length, shown + PAGE);
    more.hidden = shown >= found.length;
    count.textContent = found.length ? `Showing ${shown.toLocaleString()} of ${found.length.toLocaleString()}` : "";
  };
  const apply = () => {
    /* every word must match; tplSearchWords() loosens them so "dentist" finds "Dental" */
    const words = tplSearchWords(q.value);
    found = (mode === "designs" ? TEMPLATES : everything).filter(t => (cat === "All" || t.cat === cat) && words.every(w => hay.get(t.id).includes(w)));
    shown = 0; showMore();
    empty.style.display = found.length ? "none" : "block";
  };
  $$("button", fl).forEach(b => b.addEventListener("click", () => { cat = b.dataset.cat; $$("button", fl).forEach(x => x.setAttribute("aria-pressed", x === b)); apply(); }));
  modes.forEach(b => b.addEventListener("click", () => { mode = b.dataset.mode; modes.forEach(x => x.setAttribute("aria-pressed", x === b)); apply(); }));
  more.addEventListener("click", showMore);
  let h; q.addEventListener("input", () => { clearTimeout(h); h = setTimeout(apply, 120); });
  apply();
  const want = new URLSearchParams(location.search).get("preview");
  if (want && tplById(want)) openPreview(want);
})();

/* ---------- preview modal ---------- */
function openPreview(id) {
  let dlg = $("#pv");
  if (!dlg) {
    document.body.insertAdjacentHTML("beforeend", `<dialog class="pv" id="pv" aria-labelledby="pvName">
      <div class="pv-bar">
        <div><h3 id="pvName"></h3><small id="pvInd"></small></div>
        <div class="seg" role="group" aria-label="Device">${Object.keys(DEVICES).map((d, i) => `<button type="button" data-dev="${d}" aria-pressed="${i === 0}">${d[0].toUpperCase() + d.slice(1)}</button>`).join("")}</div>
        <div class="pals" role="group" aria-label="Color palette" id="pvPals"></div>
        <label class="pv-page">Page <select id="pvPage"></select></label>
        <div class="pv-x"><a class="btn btn-ghost btn-sm" id="pvEdit" href="editor.html">Customize it</a><a class="btn btn-grad btn-sm" id="pvGo" href="contact.html">Start with this template</a><button class="icon-btn" type="button" id="pvClose" aria-label="Close preview"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
      </div>
      <div class="pv-stage"><div class="pv-device" id="pvDev"></div></div>
      <button class="to-top pv-top" id="pvTop" type="button" aria-label="Back to top of preview"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7"/></svg></button>
    </dialog>`);
    dlg = $("#pv");
    $("#pvClose").addEventListener("click", () => dlg.close());
    dlg.addEventListener("click", e => { if (e.target === dlg) dlg.close(); });
    $$("[data-dev]", dlg).forEach(b => b.addEventListener("click", () => { dlg._dev = b.dataset.dev; $$("[data-dev]", dlg).forEach(x => x.setAttribute("aria-pressed", x === b)); dlg._draw(); }));
    addEventListener("resize", () => dlg.open && dlg._draw());
    const stage = $(".pv-stage", dlg), top = $("#pvTop");
    const go = n => { dlg._pg = n; $("#pvPage").value = n; dlg._draw(); stage.scrollTop = 0; };
    stage.addEventListener("scroll", () => top.classList.toggle("on", stage.scrollTop > 500), { passive: true });
    top.addEventListener("click", () => stage.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" }));
    $("#pvPage").addEventListener("change", e => go(+e.target.value));
    liveNav($("#pvDev"), go, $(".pv-stage", dlg));
    $("#pvGo").addEventListener("click", async e => {
      if (typeof Pay === "undefined" || !Pay.on) return;
      e.preventDefault();
      const b = e.currentTarget, label = b.textContent; b.textContent = "Opening secure checkout…";
      try { await Pay.start("launch", { ref: b.dataset.ref, from: "templates.html", fallback: b.href }); }
      catch (err) { toast(err.message); }
      finally { b.textContent = label; }
    });
  }
  const t = tplById(id), allPals = tplAllPals(t); dlg._t = t; dlg._pal = t.p0 || 0; dlg._pg = 0; dlg._dev = dlg._dev || "desktop";
  $("#pvPage").innerHTML = ["Home", ...t.nav].map((n, i) => `<option value="${i}">${n}</option>`).join("");
  $("#pvName").textContent = t.name + " template" + (t.vname ? " · " + t.vname : "");
  $("#pvInd").textContent = t.industry + " · included in Launch, from $449";
  const pals = $("#pvPals");
  pals.innerHTML = allPals.map((q, i) => `<button type="button" aria-label="${q.n} palette" title="${q.n}" aria-pressed="${i === dlg._pal}" style="background:linear-gradient(135deg,${q.bg} 50%,${q.ac} 50%)"></button>`).join("");
  $$("button", pals).forEach((b, i) => b.addEventListener("click", () => { dlg._pal = i; $$("button", pals).forEach(x => x.setAttribute("aria-pressed", x === b)); dlg._draw(); }));
  function draw() {
    const dev = $("#pvDev"), stage = $(".pv-stage", dlg), w = DEVICES[dlg._dev];
    dev.className = "pv-device " + dlg._dev;
    const avail = stage.clientWidth - 48;
    dev.style.width = Math.min(avail, dlg._dev === "desktop" ? avail : dlg._dev === "tablet" ? 600 : 330) + "px";
    mountScaled(dev, dlg._t, allPals[dlg._pal], w, true, dlg._pg);
    const ref = `${dlg._t.id}-${allPals[dlg._pal].n}`.toLowerCase(), go = $("#pvGo");
    $("#pvEdit").href = `editor.html?t=${encodeURIComponent(dlg._t.id)}&p=${dlg._pal}`;
    go.href = `contact.html?template=${encodeURIComponent(dlg._t.id)}&palette=${encodeURIComponent(allPals[dlg._pal].n)}`;
    go.dataset.ref = ref;
    if (typeof Pay !== "undefined" && Pay.on) go.textContent = "Buy this template · $449";
  }
  dlg._draw = draw;
  dlg.showModal(); draw();
  $(".pv-stage", dlg).scrollTop = 0;
}

/* ---------- brand lab: restyle a live site ---------- */
(() => {
  const lab = $("#lab"); if (!lab) return;
  const frame = $("#labFrame"), box = $("#labBox");
  const st = { vibe: "harbor", pal: 0, accent: null, r: null, font: null, dev: "desktop", pg: 0 };
  box.classList.add("live");
  liveNav(box, n => { st.pg = n; draw(); });
  function draw() {
    const t = Object.assign({}, tplById(st.vibe));
    t.pal = t.pal.map(p => Object.assign({}, p));
    if (st.accent) { t.pal[st.pal].ac = st.accent; t.pal[st.pal].hi = st.accent; t.pal[st.pal].acfg = tpOn(st.accent); }
    if (st.r !== null) t.r = st.r;
    if (st.font) { t.fh = st.font[0]; t.hw = st.font[1]; t.up = false; }
    frame.style.maxWidth = { desktop: "100%", tablet: "560px", phone: "320px" }[st.dev];
    mountScaled(box, t, st.pal, DEVICES[st.dev], true, st.pg);
  }
  const group = (sel, fn) => $$(sel, lab).forEach(b => b.addEventListener("click", () => { $$(sel, lab).forEach(x => x.setAttribute("aria-pressed", x === b)); fn(b); draw(); }));
  group("[data-vibe]", b => { st.vibe = b.dataset.vibe; st.pal = 0; st.pg = 0; });
  group("[data-accent]", b => { st.accent = b.dataset.accent || null; });
  group("[data-font]", b => { st.font = b.dataset.font ? [b.dataset.font, +b.dataset.w] : null; });
  group("[data-ldev]", b => { st.dev = b.dataset.ldev; });
  $("#labR").addEventListener("input", e => { st.r = +e.target.value; $("#labRv").textContent = e.target.value + "px"; draw(); });
  $("#labTheme").addEventListener("click", e => { const b = e.currentTarget; const on = b.getAttribute("aria-pressed") !== "true"; b.setAttribute("aria-pressed", on); st.pal = on ? 2 : 0; draw(); });
  addEventListener("resize", draw);
  draw();
})();

/* ---------- before / after ---------- */
(() => {
  const ba = $("#ba"); if (!ba) return;
  const r = $("#baR"), url = $("#baUrl"), cap = $("#baCap");
  const meta = {
    rest:   ["tonystrattoria.com", "a menu PDF, a phone number and a visitor counter.", "online reservations, pickup orders and reviews up front."],
    law:    ["halewhitfield.law", "a wall of text and \"call during business hours.\"", "credibility in seconds and a secure consultation form."],
    clinic: ["lakeviewhealth.com", "printable PDF forms and phone-only scheduling.", "online booking with real open times and digital forms."]
  };
  const set = v => { v = Math.max(0, Math.min(100, v)); ba.style.setProperty("--pos", v + "%"); r.value = v; };
  r.addEventListener("input", () => set(+r.value));
  let drag = false, touched = false;
  const fromEvent = e => { const b = ba.getBoundingClientRect(); set(((e.clientX - b.left) / b.width) * 100); };
  ba.addEventListener("pointerdown", e => { drag = touched = true; ba.setPointerCapture(e.pointerId); fromEvent(e); });
  ba.addEventListener("pointermove", e => { if (drag) fromEvent(e); });
  ba.addEventListener("pointerup", () => drag = false);
  ba.addEventListener("pointercancel", () => drag = false);
  r.addEventListener("pointerdown", () => touched = true);
  const tabs = $$(".ba-tabs button");
  tabs.forEach(t => t.addEventListener("click", () => {
    const k = t.dataset.set;
    tabs.forEach(x => x.setAttribute("aria-selected", x === t));
    $$(".ba-set", ba).forEach(s => s.classList.toggle("on", s.dataset.set === k));
    url.textContent = meta[k][0];
    cap.innerHTML = `<span><b>Before:</b> ${meta[k][1]}</span><span><b>After:</b> ${meta[k][2]}</span>`;
    set(42);
  }));
  set(50);
  /* a gentle sweep the first time it comes into view, so people see it's draggable */
  if (!reduce) onView(ba, () => {
    let t0; const step = ts => { if (touched) return; t0 = t0 || ts; const p = (ts - t0) / 2200; if (p > 1) return set(42); set(50 + Math.sin(p * Math.PI * 2) * 30); requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
})();

/* ---------- price estimator ---------- */
(() => {
  const root = $("#est"); if (!root) return;
  const TIERS = [
    { max: 5,  name: "Launch",   base: 449,  incl: 5,  weeks: "about 1 week",   care: 19 },
    { max: 10, name: "Business", base: 1499, incl: 10, weeks: "3 to 4 weeks",  care: 39 },
    { max: 20, name: "Growth",   base: 2999, incl: 20, weeks: "5 to 7 weeks",  care: 99 },
    { max: 99, name: "Custom",   base: 5999, incl: 30, weeks: "8 to 12 weeks", care: 99 }
  ];
  const pages = $("#pages"), pv = $("#pagesVal"), feats = $$("#feats button"), rev = $("#revamp"), rush = $("#rush");
  function calc() {
    const p = +pages.value; pv.textContent = p >= 30 ? "30+" : p;
    const on = feats.filter(b => b.getAttribute("aria-pressed") === "true");
    let tier = TIERS.find(t => p <= t.max);
    if (on.some(b => b.dataset.tier === "growth") && tier.base < 2999) tier = TIERS[2];
    if (on.some(b => b.dataset.tier === "custom")) tier = TIERS[3];
    const extra = Math.max(0, p - tier.incl) * 69;
    let build = tier.base + extra;
    const add = on.reduce((s, b) => s + +b.dataset.v, 0);
    const isRev = rev.getAttribute("aria-pressed") === "true";
    const saved = isRev ? build * .4 : 0;
    let total = build - saved + add;
    if (rush.getAttribute("aria-pressed") === "true") total *= 1.25;
    $("#quote").textContent = (tier.name === "Custom" ? "from " : "") + money(Math.round(total / 50) * 50 - 1);
    $("#tierName").textContent = (isRev ? "Revamp · " : "") + tier.name;
    $("#weeks").textContent = tier.weeks;
    $("#monthly").textContent = "+ " + money(tier.care) + "/mo hosting & care (optional)";
    $("#saved").textContent = "You save " + money(saved) + " with revamp pricing";
    root.querySelector(".est-r").classList.toggle("rev", isRev);
  }
  feats.concat([rev, rush]).forEach(b => b.addEventListener("click", () => { b.setAttribute("aria-pressed", b.getAttribute("aria-pressed") !== "true"); calc(); }));
  pages.addEventListener("input", calc); calc();
})();

/* ---------- pricing tabs ---------- */
(() => {
  const tabs = $$(".ptabs [role=tab]"); if (!tabs.length) return;
  const pick = t => {
    tabs.forEach(x => { const on = x === t; x.setAttribute("aria-selected", on); x.tabIndex = on ? 0 : -1; $("#" + x.getAttribute("aria-controls")).hidden = !on; });
  };
  tabs.forEach((t, i) => {
    t.addEventListener("click", () => pick(t));
    t.addEventListener("keydown", e => { const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0; if (d) { const n = tabs[(i + d + tabs.length) % tabs.length]; pick(n); n.focus(); } });
  });
  $$("[data-tabjump]").forEach(a => a.addEventListener("click", e => { const t = $("#" + a.dataset.tabjump); if (t) { e.preventDefault(); pick(t); t.scrollIntoView({ block: "center" }); t.focus(); } }));
  const h = location.hash.slice(1), match = tabs.find(t => t.getAttribute("aria-controls") === "p-" + h);
  if (match) pick(match);
})();

/* ---------- booking demo ---------- */
(() => {
  const days = $("#days"); if (!days) return;
  const slots = $$("#slots button"), msg = $("#bookMsg");
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], mo = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  let day, slot;
  for (let n = 1; days.children.length < 5; n++) {
    const d = new Date(); d.setDate(d.getDate() + n);
    if (d.getDay() === 0 || d.getDay() === 6) continue;
    const b = document.createElement("button");
    b.type = "button"; b.setAttribute("aria-pressed", "false");
    b.innerHTML = wd[d.getDay()] + "<b>" + d.getDate() + "</b>";
    b.dataset.label = wd[d.getDay()] + ", " + mo[d.getMonth()] + " " + d.getDate();
    b.addEventListener("click", () => { day = b; [...days.children].forEach(x => x.setAttribute("aria-pressed", x === b)); msg.textContent = ""; });
    days.appendChild(b);
  }
  slots.forEach(s => s.addEventListener("click", () => { slot = s; slots.forEach(x => x.setAttribute("aria-pressed", x === s)); msg.textContent = ""; }));
  $("#book").addEventListener("click", () => {
    msg.style.color = day && slot ? "" : "#FFB49E";
    msg.textContent = day && slot ? "✓ Booked for " + day.dataset.label + " at " + slot.textContent + ". Confirmation texted." : "Choose a day and a time first.";
  });
})();

/* ---------- chat assistant demo ---------- */
(() => {
  const box = $("#chat"); if (!box) return;
  const form = $("#chatForm"), input = $("#chatIn");
  const A = [
    [/price|cost|much|cheap|budget/i, "Websites start at $449 for one of our templates customized to your brand. Fully custom sites start at $1,499, and online stores at $2,999. Want me to send the full price list?"],
    [/\bold\b|redo|revamp|refresh|redesign|existing|polish/i, "Yes! If you already have a site, our revamp pricing is 40% off a new build since we reuse your content. A quick polish starts at just $199."],
    [/fast|long|time|when|week/i, "Template sites launch in about a week. Custom builds take 3 to 4 weeks, and stores 5 to 7."],
    [/template|look|design|example/i, `We have ${typeof TEMPLATES !== "undefined" ? TEMPLATES.length : 54} original templates, from cafés to law firms, and you can restyle any of them yourself in our free site editor.`],
    [/book|call|talk|meet|schedule/i, "Happy to! I have openings Tuesday at 10:00 or Thursday at 2:30. Which works better?"],
    [/\b(tue|thu|tuesday|thursday|10|10:00|2:30)\b/i, "You're booked! You'll get a text confirmation and a calendar invite in a moment. 🎉"],
    [/host|domain|email|monthly/i, "Hosting & care starts at $19/month and covers hosting, SSL, backups, security and small edits. You always own your domain."],
    [/wix|squarespace|diy/i, "Wix and Squarespace are great DIY tools. We design and build it for you, and our prices start in the same range as hiring a pro on those platforms."],
    [/\b(hi|hello|hey)\b/i, "Hey there! 👋 I'm a demo of the chat assistant we can add to your site. Ask me about prices, timelines or revamps."]
  ];
  const add = (txt, who) => { const m = document.createElement("div"); m.className = "msg " + who; m.textContent = txt; box.appendChild(m); box.scrollTop = box.scrollHeight; return m; };
  function reply(q) {
    add(q, "me");
    const t = document.createElement("div"); t.className = "msg bot typing"; t.innerHTML = "<i></i><i></i><i></i>"; box.appendChild(t); box.scrollTop = box.scrollHeight;
    const hit = A.find(a => a[0].test(q));
    setTimeout(() => { t.remove(); add(hit ? hit[1] : "Good question! A real assistant would be trained on your business, but this demo knows about pricing, revamps, timelines and booking. Try one of those.", "bot"); }, 900);
  }
  $$("#quick button").forEach(b => b.addEventListener("click", () => reply(b.textContent)));
  form.addEventListener("submit", e => { e.preventDefault(); const v = input.value.trim(); if (v) { reply(v); input.value = ""; } });
  add("Hi! 👋 I'm a demo of the AI assistant we build into client sites. Ask me anything about our websites.", "bot");
})();

/* ---------- mini store demo ---------- */
(() => {
  const shop = $("#shop"); if (!shop) return;
  let n = 0, total = 0;
  const cn = $("#cartN"), ct = $("#cartT");
  $$("button", shop).forEach(b => b.addEventListener("click", () => {
    n++; total += +b.dataset.p;
    cn.textContent = n; ct.textContent = money(total);
    cn.classList.add("bump"); setTimeout(() => cn.classList.remove("bump"), 300);
    b.textContent = "Added ✓"; b.classList.add("added");
    setTimeout(() => { b.textContent = "Add to cart"; b.classList.remove("added"); }, 1200);
  }));
  $("#checkout").addEventListener("click", () => toast(n ? "Demo checkout: " + n + " item" + (n > 1 ? "s" : "") + ", " + money(total) : "Add something to the cart first"));
})();

/* ---------- micro-interactions ---------- */
(() => {
  $$(".magnet").forEach(m => {
    const p = m.parentElement;
    p.addEventListener("pointermove", e => { const b = m.getBoundingClientRect(); m.style.transform = `translate(${(e.clientX - b.left - b.width / 2) * .35}px,${(e.clientY - b.top - b.height / 2) * .35}px)`; });
    p.addEventListener("pointerleave", () => m.style.transform = "");
  });
  $$(".tilt").forEach(t => {
    const p = t.parentElement;
    p.addEventListener("pointermove", e => { const b = p.getBoundingClientRect(); const x = (e.clientX - b.left) / b.width - .5, y = (e.clientY - b.top) / b.height - .5; t.style.transform = `perspective(500px) rotateY(${x * 30}deg) rotateX(${-y * 30}deg)`; });
    p.addEventListener("pointerleave", () => t.style.transform = "");
  });
  $$(".ripple").forEach(b => b.addEventListener("click", e => {
    const r = b.getBoundingClientRect(), s = document.createElement("span"), d = Math.max(r.width, r.height);
    s.className = "rp"; s.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX - r.left - d / 2}px;top:${e.clientY - r.top - d / 2}px`;
    b.appendChild(s); setTimeout(() => s.remove(), 600);
  }));
  $$(".sw-toggle").forEach(b => b.addEventListener("click", () => {
    const on = b.getAttribute("aria-pressed") !== "true"; b.setAttribute("aria-pressed", on);
    const card = b.closest("[data-themed]"); if (card) card.style.background = on ? "#0A1A2F" : "#F4F1EA";
    if (card) card.style.color = on ? "#E7ECF7" : "#2B2420";
  }));
  $$(".scramble").forEach(el => {
    const final = el.textContent, chars = "!<>-_\\/[]{}=+*^?#", go = () => {
      if (reduce) return;
      let f = 0; clearInterval(el._i);
      el._i = setInterval(() => { el.textContent = final.split("").map((c, i) => i < f / 2 ? c : c === " " ? " " : chars[Math.random() * chars.length | 0]).join(""); if (++f > final.length * 2) { clearInterval(el._i); el.textContent = final; } }, 35);
    };
    el.parentElement.addEventListener("pointerenter", go); onView(el, go);
  });
  $$(".count").forEach(el => onView(el, () => {
    const to = +el.dataset.to, pre = el.dataset.pre || "", suf = el.dataset.suf || "", t0 = performance.now();
    const step = ts => { const p = Math.min(1, (ts - t0) / 1400), v = to * (1 - Math.pow(1 - p, 3)); el.textContent = pre + Math.round(v).toLocaleString() + suf; if (p < 1) requestAnimationFrame(step); };
    reduce ? el.textContent = pre + to.toLocaleString() + suf : requestAnimationFrame(step);
  }));
  $$(".ring").forEach(r => onView(r, () => {
    const to = +r.dataset.v, t0 = performance.now(), b = $("b", r);
    const step = ts => { const p = Math.min(1, (ts - t0) / 1300), v = Math.round(to * (1 - Math.pow(1 - p, 3))); r.style.setProperty("--p", v); b.textContent = v; if (p < 1) requestAnimationFrame(step); };
    reduce ? (r.style.setProperty("--p", to), b.textContent = to) : requestAnimationFrame(step);
  }));
})();

/* ---------- website health check ---------- */
(() => {
  const qs = $("#qs"); if (!qs) return;
  const boxes = $$("input", qs), g = $("#gauge"), h = $("#verdict"), p = $("#verdictP"), cta = $("#verdictCta");
  function calc() {
    const hit = boxes.filter(b => b.checked).reduce((s, b) => s + +b.dataset.w, 0);
    const v = Math.max(5, 100 - hit);
    g.style.setProperty("--v", v); $("b", g).textContent = v;
    g.style.setProperty("--gc", v >= 80 ? "var(--green)" : v >= 55 ? "var(--sun)" : "var(--coral)");
    if (v >= 80) { h.textContent = "Looking healthy"; p.textContent = "A Polish ($199) will tighten up speed, mobile and SEO details."; cta.textContent = "Book a Polish"; cta.href = "contact.html?plan=Polish"; }
    else if (v >= 55) { h.textContent = "Ready for a refresh"; p.textContent = "A Revamp keeps your content and rebuilds the design. From $899, 40% off a new build."; cta.textContent = "Get a Revamp quote"; cta.href = "contact.html?plan=Revamp"; }
    else { h.textContent = "Costing you customers"; p.textContent = "Your site is likely losing visitors. A full Revamp, from $899, is the fastest fix."; cta.textContent = "Claim revamp pricing"; cta.href = "contact.html?plan=Revamp"; }
  }
  boxes.forEach(b => b.addEventListener("change", calc)); calc();
})();

/* ---------- contact form ---------- */
(() => {
  const form = $("#form"); if (!form) return;
  const qp = new URLSearchParams(location.search), tid = qp.get("template"), plan = qp.get("plan");
  if (tid && typeof TEMPLATES !== "undefined" && tplById(tid)) {
    const t = tplById(tid), pal = qp.get("palette") || "1";
    $(".picked").classList.add("on");
    $(".picked span").textContent = `${t.name} template (${t.industry})${t.vname ? ", " + t.vname : ""}, ${/^\d+$/.test(pal) ? "palette " + pal : pal + " palette"}`;
    form.elements.need.value = "Launch: template site ($449)";
    form.elements.tpl.value = `${t.name}${t.vname ? " (" + t.vname + ")" : ""}, palette ${pal}`;
  }
  /* arriving from the site editor: describe the visitor's own design so the studio can rebuild it */
  if (qp.get("design") && form.elements.tpl) {
    try {
      const d = JSON.parse(localStorage.getItem("shs-editor-v1")), t = d.t, P = d.P;
      const src = typeof TEMPLATES !== "undefined" && tplById(d.src);
      const summary = [`Custom design from the site editor, based on ${src ? src.name : d.src}`, `Business: ${t.brand}`,
        `Colors: background ${P.bg}, text ${P.fg}, buttons ${P.ac}, highlights ${P.hi}`, `Fonts: ${t.fh.split("'")[1]} / ${t.fb.split("'")[1]}`,
        `Layout: ${t.layout}, corners ${t.r}px`, `Home sections: ${(t.sections || []).join(", ")}`, `Menu: ${t.nav.join(", ")}`, `Photos uploaded: ${Object.keys(t.imgs || {}).length}`].join("\n");
      const label = `Your design from the site editor${src ? " (based on " + src.name + ")" : ""}`, hidden = form.elements.tpl.type === "hidden";
      if ($(".picked")) { $(".picked").classList.add("on"); $(".picked span").textContent = label; }
      const hosted = [...form.elements.need.options].find(o => o.dataset.edprice === "monthly");
      form.elements.need.value = !plan && hosted && form.dataset.kind === "onboarding" ? hosted.text : "Launch: template site ($449)";
      form.elements.tpl.value = hidden ? summary : label;
      if (form.elements.biz && !form.elements.biz.value) form.elements.biz.value = t.brand;
      /* the design itself lives in this browser, so give the visitor a file to send along */
      const raw = localStorage.getItem("shs-editor-v1");
      form.insertAdjacentHTML("afterbegin", `<div class="design-note"><b>One more step: send us your design.</b> Save your design file, then email it to <a href="mailto:${CONFIG.email}">${CONFIG.email}</a> so we can put your site online exactly as you built it. <button class="btn btn-ghost btn-sm" type="button" id="saveDesign">Save my design file</button></div>`);
      $("#saveDesign").addEventListener("click", () => {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([raw], { type: "application/json" })); a.download = "my-site-design.json";
        document.body.appendChild(a); a.click(); a.remove();
      });
      if (CONFIG.formEndpoint) { const h = document.createElement("input"); h.type = "hidden"; h.name = "design_summary"; h.value = summary; form.appendChild(h); }
    } catch (e) { /* no saved design in this browser: the form still works without it */ }
  }
  $$("[data-edprice]").forEach(o => { o.textContent = o.textContent.replace(/\$\d+/, "$" + CONFIG.editorPrice[o.dataset.edprice]); });
  if (plan) { const o = [...form.elements.need.options].find(o => o.text.toLowerCase().startsWith(plan.toLowerCase())); if (o) form.elements.need.value = o.text; }
  /* back from card checkout: pick what they just bought */
  const bought = { launch: "Launch", business: "Business", growth: "Growth", polish: "Polish", revamp: "Revamp:", revampPlus: "Revamp Plus", careHost: "Hosting", careCare: "Hosting", careGrow: "Hosting" }[qp.get("item")];
  if (bought) { const o = [...form.elements.need.options].find(o => o.text.startsWith(bought)); if (o) form.elements.need.value = o.text; }
  if (CONFIG.formEndpoint) $$("[data-formnote]").forEach(n => n.textContent = "We reply within one business day.");
  form.addEventListener("submit", async e => {
    e.preventDefault();
    const f = new FormData(form), kind = form.dataset.kind === "onboarding" ? "New client onboarding" : "New website inquiry";
    const subject = `${kind}: ${f.get("biz") || f.get("name")}`;
    /* quote requests go straight to the studio's Quotes page (quotes.html) and inbox; if that isn't
       set up yet, the form falls back to the form endpoint or the visitor's email app as before */
    if (form.dataset.kind !== "onboarding" && typeof Cloud !== "undefined" && Cloud.on) {
      const btn = $("button[type=submit]", form);
      if (!form.checkValidity()) { form.reportValidity(); return; }
      btn.disabled = true;
      try {
        const g = k => String(f.get(k) || "").trim();
        await Cloud.quotes("request", {
          name: g("name"), biz: g("biz"), email: g("email"), phone: g("phone"), website: g("site"), need: g("need"), timeline: g("when"),
          message: g("msg"), details: [g("tpl"), g("design_summary")].filter(Boolean).join("\n"), hp: g("hp"),
          source: document.documentElement.classList.contains("in-app") ? "app" : "web"
        });
        form.innerHTML = `<div class="sent-ok"><h2>Got it, thank you!</h2><p>We'll reply within one business day with ideas and a fixed price. Want to talk sooner? Call or text <a href="tel:${CONFIG.phone.replace(/[^\d+]/g, "")}">${CONFIG.phone}</a>.</p></div>`;
        return;
      } catch (err) {
        btn.disabled = false;
        /* a real problem with what they typed: say so. Otherwise use the old way below. */
        if (err.status === 400 || err.status === 429) { toast(err.message); return; }
      }
    }
    if (CONFIG.formEndpoint) {
      f.append("_subject", subject);
      const btn = $("button[type=submit]", form); btn.disabled = true;
      try {
        const r = await fetch(CONFIG.formEndpoint, { method: "POST", body: f, headers: { Accept: "application/json" } });
        if (!r.ok) throw 0;
        form.innerHTML = `<div style="text-align:center;padding:40px 10px"><h2 style="font-size:2rem">Got it, thank you!</h2><p style="margin-top:12px">We'll be in touch within one business day.</p></div>`;
      } catch { btn.disabled = false; toast("Couldn't send. Please call or email us instead."); }
      return;
    }
    const body = [...form.querySelectorAll("input:not([type=hidden]),select,textarea")].filter(el => el.value.trim())
      .map(el => `${el.closest("label")?.firstChild.textContent.trim() || el.name}: ${el.value}`).join("\n");
    const tpl = f.get("tpl") && form.elements.tpl.type === "hidden" ? `\nTemplate: ${f.get("tpl")}` : "";
    location.href = `mailto:${CONFIG.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body + tpl)}`;
  });
})();

/* footer wordmark: scale so it spans the full width */
(() => {
  const el = $(".f-big"); if (!el) return;
  const fit = () => {
    el.style.fontSize = "100px";
    const r = document.createRange(); r.selectNodeContents(el);
    const w = r.getBoundingClientRect().width;
    if (w) el.style.fontSize = (100 * el.clientWidth * .97 / w) + "px";
  };
  fit(); addEventListener("resize", fit);
  if (document.fonts) document.fonts.ready.then(fit);
})();
