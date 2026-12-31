// Flairbary app: the signed-in website for teachers, parents, Principals and Heads of Department.
// This file holds the frame (sign-in check, roles, navigation, routing), the drawing helpers (charts in SVG,
// tooltips, drawers) and the API client. Views live in app-teacher.js and app-family.js.
// Everything shown comes from the person's own account; text from the server is always escaped.
(() => {
  "use strict";
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const KEY = "fb_user";
  const ROLE_KEY = "fb_role";
  // An admin looking at someone's account (Admin page → Open as a user, "#va=<token>"): that session lives in this
  // tab only, and never replaces the person's own sign-in on this device.
  const VIEW = "fb_view";
  try {
    const va = (location.hash.match(/^#va=([0-9a-f]{48})$/) || [])[1];
    if (va) { sessionStorage.setItem(VIEW, va); history.replaceState(null, "", `${location.pathname}#/today`); }
  } catch { /* private mode */ }
  const viewing = (() => { try { return Boolean(sessionStorage.getItem(VIEW)); } catch { return false; } })();
  const box = viewing ? sessionStorage : null;
  const store = {
    get(k = KEY) { try { return box ? box.getItem(k === KEY ? VIEW : `${VIEW}:${k}`) : localStorage.getItem(k); } catch { return null; } },
    set(v, k = KEY) {
      try {
        const name = box && k === KEY ? VIEW : box ? `${VIEW}:${k}` : k;
        const s = box || localStorage;
        v ? s.setItem(name, v) : s.removeItem(name);
      } catch { /* private mode */ }
    },
  };

  // ---------- small helpers ----------
  const SUBJECTS = { science: "Science", maths: "Maths", english: "English", hindi: "Hindi", marathi: "Marathi", sanskrit: "Sanskrit", history: "History", geography: "Geography" };
  const subjectName = (s) => SUBJECTS[s] || s || "Test";
  const BOARDS = { STATE: "State board", CBSE: "CBSE", ICSE: "ICSE" };
  const dt = (iso, o = { day: "numeric", month: "short" }) => (iso ? new Date(iso.length === 10 ? iso + "T12:00:00" : iso).toLocaleDateString("en-IN", o) : "");
  const plural = (n, w, ws = w + "s") => `${n} ${n === 1 ? w : ws}`;
  const initials = (name) => (name || "?").trim().split(/\s+/).slice(0, 2).map((x) => x[0]).join("").toUpperCase();
  /** Solid colour for a percentage, in the result-sheet bands (75+, 50–74, 35–49, below 35). */
  const col = (p) => (p == null ? "#c6d6da" : p < 35 ? "#de3b3b" : p < 50 ? "#f0a12a" : p < 75 ? "#1cc6d8" : "#077b90");
  /** The same bands as text colours that are readable on white. */
  const tcol = (p) => (p == null ? "#4d6670" : p < 35 ? "#b42323" : p < 50 ? "#8a5600" : p < 75 ? "#077b90" : "#08313f");
  const n = (v) => Number(v).toLocaleString("en-IN");
  /** Light tint for a fraction of marks (heat cells). */
  function tint(f) {
    if (f == null) return "#eef4f5";
    const stops = [[0, [248, 203, 203]], [0.5, [255, 232, 178]], [1, [178, 236, 242]]];
    let a = stops[0], b = stops[2];
    if (f <= 0.5) b = stops[1]; else a = stops[1];
    const t = (f - a[0]) / (b[0] - a[0] || 1);
    const c = a[1].map((v, i) => Math.round(v + (b[1][i] - v) * Math.max(0, Math.min(1, t))));
    return `rgb(${c.join(",")})`;
  }
  const greet = () => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"; };

  // ---------- icons (24px stroke) ----------
  const P = {
    today: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
    papers: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/><path d="M10 13h6M10 17h4"/>',
    scan: '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><path d="M4 12h16"/>',
    students: '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="17" cy="9" r="2.4"/><path d="M15.8 14.2c2.3.2 4 1.8 4.6 4.6"/>',
    planner: '<path d="M4 5.5C6.5 4 9.5 4 12 5.5 14.5 4 17.5 4 20 5.5V19c-2.5-1.5-5.5-1.5-8 0-2.5-1.5-5.5-1.5-8 0z"/><path d="M12 5.5V19"/>',
    plan: '<path d="M12 3.5 14.6 9l5.9.6-4.4 4 1.3 5.9L12 16.6 6.6 19.5l1.3-5.9-4.4-4L9.4 9z"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 0 0-.1-1.2l2-1.5-2-3.4-2.3.9a7 7 0 0 0-2.1-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2.1 1.2l-2.3-.9-2 3.4 2 1.5a7 7 0 0 0 0 2.4l-2 1.5 2 3.4 2.3-.9a7 7 0 0 0 2.1 1.2L10 21h4l.5-2.6a7 7 0 0 0 2.1-1.2l2.3.9 2-3.4-2-1.5c.1-.4.1-.8.1-1.2z"/>',
    child: '<circle cx="12" cy="7.5" r="3.5"/><path d="M5 20c.8-4 3.6-6.5 7-6.5s6.2 2.5 7 6.5"/>',
    school: '<path d="M3 10 12 5l9 5"/><path d="M5 10v9h14v-9"/><path d="M9 19v-5h6v5"/>',
    divisions: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    staff: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="17" cy="9.5" r="2.4"/><path d="M15.8 14.2c2.4.1 4.2 1.7 4.7 4.8"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    lock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
    camera: '<path d="M4 8h3l2-2.5h6L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
    upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v4h16v-4"/>',
    print: '<path d="M7 9V3h10v6"/><rect x="4" y="9" width="16" height="8" rx="1.5"/><path d="M7 14h10v7H7z"/>',
    wa: '<path d="M4 20l1.3-4A8 8 0 1 1 8 18.7z"/><path d="M9 9.5c.3 1.8 2.2 3.8 4.5 4.5l1.3-1.2 1.7.8-.3 1.6c-3.5.4-7.8-3.6-8.2-7.4l1.6-.4.8 1.7z"/>',
    out: '<path d="M14 4h5v16h-5"/><path d="M10 8l-4 4 4 4M6 12h10"/>',
  };
  const icon = (n, extra = "") => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${extra}>${P[n] || ""}</svg>`;

  // ---------- toast, tooltip ----------
  function toast(text, bad = false) {
    $$(".toast").forEach((t) => t.remove());
    const t = document.createElement("div");
    t.className = `toast${bad ? " bad" : ""}`;
    t.setAttribute("role", "status");
    t.textContent = text;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 3400);
  }
  const tipEl = document.createElement("div");
  tipEl.className = "tip";
  tipEl.hidden = true;
  tipEl.setAttribute("role", "tooltip");
  document.addEventListener("DOMContentLoaded", () => document.body.appendChild(tipEl));
  function tip(html, x, y) {
    tipEl.innerHTML = html;
    tipEl.hidden = false;
    const w = tipEl.offsetWidth;
    const left = Math.max(w / 2 + 8, Math.min(window.innerWidth - w / 2 - 8, x));
    tipEl.style.left = `${left}px`;
    tipEl.style.top = `${Math.max(tipEl.offsetHeight + 16, y)}px`;
  }
  const untip = () => (tipEl.hidden = true);
  /** Hover and keyboard tips for elements with data-tip inside root. */
  function tips(root) {
    const show = (e) => {
      const t = e.target.closest("[data-tip]");
      if (!t || !root.contains(t)) return;
      const r = t.getBoundingClientRect();
      tip(t.dataset.tip, r.left + r.width / 2, r.top);
    };
    root.addEventListener("pointerover", show);
    root.addEventListener("focusin", show);
    root.addEventListener("pointerout", untip);
    root.addEventListener("focusout", untip);
  }

  // ---------- drawer ----------
  let drawerClose = null;
  function drawer(title, html, onClose) {
    closeDrawer();
    const scrim = document.createElement("div");
    scrim.className = "scrim";
    const d = document.createElement("aside");
    d.className = "drawer";
    d.setAttribute("role", "dialog");
    d.setAttribute("aria-modal", "true");
    d.setAttribute("aria-label", title.replace(/<[^>]+>/g, ""));
    d.innerHTML = `<header><h2>${title}</h2><button class="btn quiet x" data-close aria-label="Close">${icon("x")}</button></header><div class="body">${html}</div>`;
    const before = document.activeElement;
    const close = () => {
      scrim.remove();
      d.remove();
      document.removeEventListener("keydown", onKey);
      drawerClose = null;
      if (onClose) onClose();
      if (before && before.focus) before.focus();
    };
    const onKey = (e) => { if (e.key === "Escape") close(); };
    scrim.addEventListener("click", close);
    d.addEventListener("click", (e) => { if (e.target.closest("[data-close]")) close(); });
    document.addEventListener("keydown", onKey);
    document.body.append(scrim, d);
    $("[data-close]", d).focus();
    drawerClose = close;
    return d;
  }
  function closeDrawer() { if (drawerClose) drawerClose(); }

  // ---------- API ----------
  let token = store.get();
  async function api(action, body = {}) {
    let res;
    try {
      res = await fetch("/api/account", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ s: token, action, ...body }),
      });
    } catch {
      throw new Error("No internet connection. Please try again.");
    }
    const j = await res.json().catch(() => ({}));
    if (res.status === 401 && j.error === "signin") {
      store.set(null);
      location.replace(`/login.html?next=${encodeURIComponent(location.hash || "#/today")}`);
      throw new Error("signin");
    }
    if (!res.ok) throw new Error(j.error || "Something went wrong. Please try again.");
    return j;
  }
  /** api() with a toast on failure; returns null when it failed. */
  async function act(action, body, ok) {
    try {
      const r = await api(action, body);
      if (ok) toast(ok);
      return r;
    } catch (e) {
      if (e.message !== "signin") toast(e.message, true);
      return null;
    }
  }

  // ---------- live updates ----------
  // The page keeps one question open with the server: "has anything on this page changed?" The server holds it for up
  // to 40 seconds and answers as soon as something changes (a question paper, an answer key or a scan sent on
  // WhatsApp, a copy checked). The page is then drawn again out of sight and swapped in, keeping the scroll. While a
  // drawer or a page viewer is open, or a form has changes, a small "New updates" button waits instead. Nothing is
  // asked while the tab is hidden or nobody has touched the page for 20 minutes.
  const LIVE = { stamp: null, role: null, on: false, pending: false, busy: false, again: false, last: Date.now(), quick: true, wait: 40 };
  const IDLE_MS = 20 * 60e3;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const touched = () => {
    if (Date.now() - LIVE.last > IDLE_MS) LIVE.quick = true; // back after a pause: ask at once
    LIVE.last = Date.now();
  };
  ["pointerdown", "keydown", "touchstart", "wheel"].forEach((ev) => addEventListener(ev, touched, { passive: true, capture: true }));
  document.addEventListener("visibilitychange", () => { if (!document.hidden) LIVE.quick = true; });
  /** Routes of the current role that redraw by themselves. */
  const liveHere = () => {
    const def = FB.views[FB.role];
    const route = (location.hash.replace(/^#\/?/, "") || "today").split("/")[0].split("?")[0];
    return Boolean(def && (def.live || []).includes(route));
  };
  function liveDot(state) {
    const el = $("#live");
    if (!el) return;
    el.hidden = state !== "on" || !liveHere();
  }
  async function liveLoop() {
    if (LIVE.on) return;
    LIVE.on = true;
    let fails = 0;
    for (;;) {
      if (document.hidden || Date.now() - LIVE.last > IDLE_MS || !FB.role) { liveDot("paused"); await sleep(1500); continue; }
      const role = FB.role;
      if (LIVE.role !== role) { LIVE.role = role; LIVE.stamp = null; }
      let r;
      const wait = LIVE.stamp && !LIVE.quick ? LIVE.wait : 0;
      const t0 = Date.now();
      try {
        LIVE.quick = false;
        r = await api("pulse", { role, since: LIVE.stamp || "", wait });
        fails = 0;
      } catch (e) {
        if (e.message === "signin") return;
        fails++;
        // A connection cut while waiting (some networks drop quiet requests): wait less next time.
        if (wait && Date.now() - t0 > 15000) LIVE.wait = 20;
        liveDot("paused");
        await sleep(Math.min(60000, 3000 * 2 ** Math.min(fails, 5)));
        continue;
      }
      // An answer that came back at once with nothing new (the server didn't wait): don't ask again straight away.
      if (wait && r && r.stamp === LIVE.stamp && Date.now() - t0 < 2000) await sleep(5000);
      if (role !== FB.role) continue; // switched to another role meanwhile
      if (!r || !r.stamp) { liveDot("off"); await sleep(60000); continue; } // nothing to watch on this side
      liveDot("on");
      if (FB.liveCounts) FB.liveCounts(r);
      const changed = Boolean(LIVE.stamp) && r.stamp !== LIVE.stamp;
      LIVE.stamp = r.stamp;
      if (changed) changedNow();
    }
  }
  /** A form on the page with something typed, ticked or chosen that isn't saved. */
  function formChanged(root) {
    return $$("input, textarea, select", root).some((el) => {
      if (el.type === "search" || el.type === "hidden" || el.disabled || el.dataset.live === "skip") return false;
      if (el.type === "file") return el.files && el.files.length > 0;
      if (el.type === "checkbox" || el.type === "radio") return el.checked !== el.defaultChecked;
      if (el.tagName === "SELECT") return [...el.options].some((o) => o.selected !== o.defaultSelected);
      return el.value !== el.defaultValue;
    });
  }
  function liveBlocked() {
    if (document.querySelector(".drawer, .viewer")) return true;
    const a = document.activeElement;
    if (a && a.closest && a.closest("#view") && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.type !== "search") return true;
    const view = $("#view");
    if (view && formChanged(view)) return true;
    return Boolean(FB.busy && FB.busy());
  }
  function pill(show) {
    let el = $("#live-pill");
    if (!show) { if (el) el.remove(); return; }
    if (el) return;
    el = document.createElement("button");
    el.id = "live-pill";
    el.className = "live-pill";
    el.type = "button";
    el.innerHTML = `<i></i>New updates · Show`;
    el.onclick = () => { closeDrawer(); $$(".viewer").forEach((v) => v.remove()); LIVE.pending = false; pill(false); softRefresh(true); };
    document.body.appendChild(el);
  }
  function changedNow() {
    if (!liveHere()) return;
    if (liveBlocked()) { LIVE.pending = true; pill(true); return; }
    softRefresh();
  }
  // While something holds the redraw back, try again every 2 seconds (the drawer was closed, the form saved).
  setInterval(() => { if (LIVE.pending && liveHere() && !liveBlocked()) softRefresh(); }, 2000);
  /** Draws the current page again out of sight and swaps it in, keeping the scroll position. */
  async function softRefresh(force = false) {
    if (LIVE.busy) { LIVE.again = true; return; }
    LIVE.busy = true;
    LIVE.pending = false;
    pill(false);
    try {
      const parts = (location.hash.replace(/^#\/?/, "") || "today").split("/");
      const def = FB.views[FB.role];
      const fn = def && (def.routes[parts[0]] || def.routes.today);
      const old = $("#view");
      if (!fn || !old) return;
      const hash = location.hash;
      const y = window.scrollY;
      const fresh = old.cloneNode(false);
      fresh.style.cssText = `position:absolute;left:-99999px;top:0;width:${old.getBoundingClientRect().width}px;visibility:hidden;box-sizing:border-box`;
      fresh.setAttribute("aria-hidden", "true");
      // Placed before the old page, so the page's own lookups by id find the new one while it is drawn.
      old.before(fresh);
      const head = [$("#title").textContent, $("#subtitle").innerHTML, $("#acts").innerHTML];
      FB.soft = true;
      try {
        await fn(fresh, parts.slice(1));
      } catch {
        fresh.remove();
        [$("#title").textContent, $("#subtitle").innerHTML, $("#acts").innerHTML] = head;
        return;
      } finally {
        FB.soft = false;
      }
      if (location.hash !== hash || !old.isConnected || (!force && liveBlocked())) {
        fresh.remove();
        if (location.hash === hash && old.isConnected) { LIVE.pending = true; pill(true); }
        return;
      }
      fresh.removeAttribute("style");
      fresh.removeAttribute("aria-hidden");
      old.remove();
      window.scrollTo(0, y);
      const dot = $("#live");
      if (dot) { dot.classList.remove("flash"); void dot.offsetWidth; dot.classList.add("flash"); }
    } finally {
      LIVE.busy = false;
      if (LIVE.again) { LIVE.again = false; setTimeout(changedNow, 300); }
    }
  }

  // ---------- pages one at a time: question paper, answer key, answer pages ----------
  const FILE_WORDS = { pdf: "PDF file", word: "Word file" };
  /**
   * One page at a time inside `el`, with ‹ › buttons, swipe and the arrow keys. files: [{url, kind}] (image, pdf, word).
   * draw(i) may add marks over a photo (the copy's red pen). Returns {go(i), index()}.
   */
  function pager(el, files, { start = 0, onChange = null, draw = null, keys = true, labelOf = null } = {}) {
    let i = Math.max(0, Math.min(files.length - 1, start));
    const n = files.length;
    const label = labelOf || ((k) => `Page ${k + 1} of ${n}`);
    el.classList.add("pager");
    el.innerHTML = `<div class="pg-stage"><button class="pg-nav prev" aria-label="Previous page">‹</button><div class="pg-page" aria-live="polite"></div><button class="pg-nav next" aria-label="Next page">›</button></div>
      <div class="pg-foot"><span class="pg-pos"></span>${n > 1 ? `<span class="faint pg-hint">swipe or use the arrows</span>` : ""}<a class="pg-open" target="_blank" rel="noopener">Open alone</a></div>
      ${n > 1 ? `<div class="pg-strip" role="tablist">${files.map((f, k) => `<button role="tab" data-k="${k}" aria-label="${esc(label(k))}">${f.kind === "image" && f.url ? `<img src="${esc(f.url)}" alt="" loading="lazy">` : `<span>${k + 1}</span>`}</button>`).join("")}</div>` : ""}`;
    const page = $(".pg-page", el);
    const show = () => {
      const f = files[i] || {};
      if (!f.url) page.innerHTML = `<div class="pg-file"><b>This page is no longer kept</b><span class="muted">Photos are deleted after a while, as the privacy policy says.</span></div>`;
      else if (f.kind === "image") page.innerHTML = `<figure class="rp pg-fig"><img src="${esc(f.url)}" alt="${esc(label(i))}"></figure>`;
      else page.innerHTML = `<div class="pg-file"><span class="pg-ext">${f.kind === "pdf" ? "PDF" : "DOCX"}</span><b>${FILE_WORDS[f.kind] || "File"}</b>
        <a class="btn small" href="${esc(f.url)}" target="_blank" rel="noopener">${f.kind === "pdf" ? "Open the PDF" : "Download the Word file"}</a></div>`;
      if (draw && f.kind === "image" && f.url) draw(i, $(".pg-fig", page));
      $(".pg-pos", el).textContent = n ? label(i) : "No pages";
      const open = $(".pg-open", el);
      open.hidden = !f.url || f.kind !== "image";
      if (f.url) open.href = f.url;
      $(".prev", el).disabled = i <= 0;
      $(".next", el).disabled = i >= n - 1;
      $$(".pg-strip button", el).forEach((b) => b.setAttribute("aria-selected", String(Number(b.dataset.k) === i)));
      // Keep the current page's thumbnail in view, scrolling only the strip (never the page itself).
      const strip = $(".pg-strip", el);
      const cur = $(`.pg-strip button[data-k="${i}"]`, el);
      if (strip && cur) {
        const s = strip.getBoundingClientRect(), b = cur.getBoundingClientRect();
        if (b.left < s.left || b.right > s.right) strip.scrollLeft += b.left - s.left - (s.width - b.width) / 2;
      }
      // The next and previous photos load in the background, so turning pages is instant.
      [i - 1, i + 1].forEach((k) => { if (files[k] && files[k].kind === "image" && files[k].url) new Image().src = files[k].url; });
      if (onChange) onChange(i);
    };
    const go = (k) => { if (k >= 0 && k < n && k !== i) { i = k; show(); } };
    $(".prev", el).onclick = () => go(i - 1);
    $(".next", el).onclick = () => go(i + 1);
    el.addEventListener("click", (e) => { const b = e.target.closest(".pg-strip button"); if (b) go(Number(b.dataset.k)); });
    let x0 = null, y0 = 0;
    page.addEventListener("touchstart", (e) => { if (e.touches.length === 1) { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; } else x0 = null; }, { passive: true });
    page.addEventListener("touchend", (e) => {
      if (x0 === null) return;
      const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
      x0 = null;
      if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy) * 1.4) go(i + (dx < 0 ? 1 : -1));
    }, { passive: true });
    if (keys) {
      const onKey = (e) => {
        if (!el.isConnected) { document.removeEventListener("keydown", onKey); return; }
        if (/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || "")) return;
        if (e.key === "ArrowLeft") { e.preventDefault(); go(i - 1); }
        if (e.key === "ArrowRight") { e.preventDefault(); go(i + 1); }
      };
      document.addEventListener("keydown", onKey);
    }
    show();
    return { go, index: () => i, redraw: show };
  }
  /** The pages full screen (question paper, answer key). Escape or ✕ closes. */
  function viewer(files, start = 0, title = "") {
    $$(".viewer").forEach((v) => v.remove());
    const v = document.createElement("div");
    v.className = "viewer";
    v.setAttribute("role", "dialog");
    v.setAttribute("aria-modal", "true");
    v.setAttribute("aria-label", title || "Pages");
    v.innerHTML = `<header><b>${esc(title)}</b><button class="btn quiet x" aria-label="Close">${icon("x")}</button></header><div class="viewer-body"></div>`;
    const before = document.activeElement;
    const close = () => { v.remove(); document.removeEventListener("keydown", onKey); if (before && before.focus) before.focus(); };
    const onKey = (e) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    $(".x", v).onclick = close;
    document.body.appendChild(v);
    pager($(".viewer-body", v), files, { start });
    $(".x", v).focus();
    return v;
  }

  // ---------- charts ----------
  const NS = "http://www.w3.org/2000/svg";
  const chart = {
    /** Line over time: points [{label, y, tip}], y in 0–100. A dashed reference line (the 35% pass mark). */
    line(el, points, { height = 220, ref = 35, refLabel = "35% pass mark", color = "#077b90" } = {}) {
      const W = Math.max(300, Math.round(el.clientWidth || 640)), H = Math.min(height, Math.round(W * 0.55) + 40), L = 34, R = 12, T = 14, B = 28;
      if (!points.length) { el.innerHTML = `<p class="muted">Nothing to show yet.</p>`; return; }
      const xs = (i) => L + (points.length === 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (points.length - 1));
      const ys = (v) => T + (1 - v / 100) * (H - T - B);
      const path = points.map((p, i) => `${i ? "L" : "M"}${xs(i).toFixed(1)},${ys(p.y).toFixed(1)}`).join("");
      const area = `${path}L${xs(points.length - 1).toFixed(1)},${ys(0)}L${xs(0).toFixed(1)},${ys(0)}Z`;
      const every = Math.max(1, Math.ceil(points.length / 7));
      el.innerHTML = `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(el.dataset.label || "Chart")}">
        <defs><linearGradient id="lg${H}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".18"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
        <g class="grid">${[0, 25, 50, 75, 100].map((v) => `<line x1="${L}" x2="${W - R}" y1="${ys(v)}" y2="${ys(v)}"/>`).join("")}</g>
        <g class="axis">${[0, 50, 100].map((v) => `<text x="${L - 8}" y="${ys(v) + 4}" text-anchor="end">${v}%</text>`).join("")}
          ${points.map((p, i) => (i % every === 0 || i === points.length - 1) ? `<text x="${xs(i)}" y="${H - 8}" text-anchor="middle">${esc(p.label)}</text>` : "").join("")}</g>
        ${ref != null ? `<line x1="${L}" x2="${W - R}" y1="${ys(ref)}" y2="${ys(ref)}" stroke="#de3b3b" stroke-dasharray="4 5" stroke-width="1.2" opacity=".7"/><text x="${W - R}" y="${ys(ref) - 6}" text-anchor="end" font-size="11.5" fill="#b42323">${esc(refLabel)}</text>` : ""}
        <path d="${area}" fill="url(#lg${H})"/>
        <path d="${path}" fill="none" stroke="${color}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>
        ${points.map((p, i) => `<circle cx="${xs(i)}" cy="${ys(p.y)}" r="4.5" fill="#fff" stroke="${color}" stroke-width="2.4"/>
          <circle class="hit" cx="${xs(i)}" cy="${ys(p.y)}" r="16" tabindex="0" data-tip="${esc(p.tip || `<b>${p.y}%</b> <span>${esc(p.label)}</span>`)}"/>`).join("")}
      </svg></div>`;
      tips(el);
    },

    /** Every student of one test as a dot on 0–100%, with the result-sheet bands behind. */
    strip(el, dots, { avg = null, onPick = null, animate = true } = {}) {
      const W = Math.max(300, Math.round(el.clientWidth || 720)), L = 10, R = 10;
      const x = (p) => L + (p / 100) * (W - L - R);
      // Stack dots that would overlap, alternating above and below the middle line.
      const placed = [];
      const step = 15;
      for (const d of dots) {
        let k = 0;
        for (;;) {
          const off = k === 0 ? 0 : (k % 2 ? 1 : -1) * Math.ceil(k / 2);
          const y = off * step;
          if (!placed.some((q) => Math.abs(q.cx - x(d.pct)) < 13 && q.off === y)) { placed.push({ ...d, cx: x(d.pct), off: y }); break; }
          k++;
          if (k > 12) { placed.push({ ...d, cx: x(d.pct), off: y }); break; }
        }
      }
      const spread = Math.max(1, ...placed.map((p) => Math.abs(p.off) / step));
      const mid = 26 + spread * step;
      const H = mid * 2 + 22;
      const bands = [[0, 35, "#fdecec"], [35, 50, "#fff4dc"], [50, 75, "#ebf8fa"], [75, 100, "#dcf2f5"]];
      el.innerHTML = `<div class="strip"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(dots.length)} students by percentage">
        ${bands.map(([a, b, c]) => `<rect x="${x(a)}" y="6" width="${x(b) - x(a)}" height="${H - 28}" fill="${c}"/>`).join("")}
        ${[0, 35, 50, 75, 100].map((v) => `<text x="${x(v)}" y="${H - 6}" text-anchor="${v === 0 ? "start" : v === 100 ? "end" : "middle"}" font-size="12" fill="#7d939b">${v}%</text>`).join("")}
        ${avg != null ? `<line x1="${x(avg)}" x2="${x(avg)}" y1="2" y2="${H - 24}" stroke="#08313f" stroke-width="1.5" stroke-dasharray="3 4"/><text x="${x(avg) + 6}" y="16" font-size="12.5" font-weight="600" fill="#08313f">average ${avg}%</text>` : ""}
        ${placed.map((p, i) => `<circle class="dot${animate ? " drop" : ""}" style="animation-delay:${Math.min(i * 18, 700)}ms" cx="${p.cx.toFixed(1)}" cy="${mid + p.off}" r="7" fill="${col(p.pct)}" stroke="#fff" stroke-width="2"
          tabindex="0" role="button" data-i="${dots.indexOf(p) >= 0 ? dots.indexOf(p) : i}" aria-label="Roll ${esc(p.roll)} ${esc(p.name || "")}, ${p.pct}%"
          data-tip="${esc(`<b>Roll ${esc(p.roll)}${p.name ? ` · ${esc(p.name)}` : ""}</b><br><span>${p.pct}%${p.total != null ? ` · ${p.total} marks` : ""}</span>`)}"/>`).join("")}
      </svg></div>`;
      tips(el);
      if (onPick) {
        const pick = (e) => {
          const c = e.target.closest("circle.dot");
          if (!c) return;
          const d = placed.find((p) => Math.abs(p.cx - Number(c.getAttribute("cx"))) < 0.2 && mid + p.off === Number(c.getAttribute("cy")));
          if (d) onPick(d);
        };
        el.addEventListener("click", pick);
        el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(e); } });
      }
    },

    /** Tiny trend line for a table cell. */
    spark(values) {
      if (!values || values.length < 2) return values && values.length ? `<span class="faint">one test</span>` : "";
      const W = 96, H = 26, n = values.length;
      const pts = values.map((v, i) => [2 + (i * (W - 4)) / (n - 1), 3 + (1 - v / 100) * (H - 6)]);
      const last = pts[n - 1];
      return `<svg class="spark" viewBox="0 0 ${W} ${H}" aria-hidden="true"><polyline points="${pts.map((p) => p.map((v) => v.toFixed(1)).join(",")).join(" ")}" fill="none" stroke="#7fb3bd" stroke-width="1.8" stroke-linejoin="round"/><circle cx="${last[0]}" cy="${last[1]}" r="3" fill="${col(values[n - 1])}"/></svg>`;
    },

    /** Vertical bars, one per question: average share of marks. */
    qbars(el, items) {
      if (!items.length) { el.innerHTML = `<p class="muted">Nothing to show yet.</p>`; return; }
      const W = Math.max(Math.round(el.clientWidth || 360), items.length * 46), H = 220, L = 40, B = 40, T = 12;
      const bw = Math.min(30, ((W - L) / items.length) * 0.62);
      const x = (i) => L + ((i + 0.5) * (W - L)) / items.length;
      const y = (v) => T + (1 - v / 100) * (H - T - B);
      el.innerHTML = `<div class="chart" style="overflow-x:auto"><svg viewBox="0 0 ${W} ${H}" style="min-width:${Math.min(W, 900)}px" role="img" aria-label="Average marks per question">
        <g class="grid">${[0, 50, 100].map((v) => `<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/>`).join("")}</g>
        <g class="axis">${[0, 50, 100].map((v) => `<text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v}%</text>`).join("")}</g>
        ${items.map((it, i) => `<rect x="${x(i) - bw / 2}" y="${y(it.pct)}" width="${bw}" height="${Math.max(2, y(0) - y(it.pct))}" rx="4" fill="${col(it.pct)}"/>
          <text x="${x(i)}" y="${H - 22}" text-anchor="middle" font-size="12.5" font-weight="700" fill="#08313f">${esc(it.label)}</text>
          <text x="${x(i)}" y="${H - 7}" text-anchor="middle" font-size="11" fill="#7d939b">${it.pct}%</text>
          <rect class="hit" x="${x(i) - (W - L) / items.length / 2}" y="${T}" width="${(W - L) / items.length}" height="${H - T - B}" tabindex="0" data-tip="${esc(it.tip)}"/>`).join("")}
      </svg></div>`;
      tips(el);
    },

    /** Horizontal bars with labels (topics). */
    hbars(items, { onPickAttr = "" } = {}) {
      return `<div class="bars">${items.map((it) => `<div class="bar-row"${onPickAttr ? ` role="button" tabindex="0" style="cursor:pointer" ${onPickAttr}="${esc(it.key ?? it.label)}"` : ""} data-tip="${esc(it.tip || "")}">
        <span class="label">${esc(it.label)}</span>
        <span class="track2"><i style="width:${Math.max(2, it.pct)}%;background:${col(it.pct)}"></i></span>
        <span class="pct" style="color:${tcol(it.pct)}">${it.pct}%</span></div>`).join("")}</div>`;
    },
  };

  /** The examiner's red-pen score, circled by hand. */
  function redmark(value, cap, small = "%") {
    return `<div class="redmark" aria-label="${esc(value)}${esc(small)} ${esc(cap)}">
      <svg class="ring" viewBox="0 0 190 128" aria-hidden="true"><path d="M30 70C24 36 70 14 112 16s66 26 62 54-40 46-84 44S34 98 30 70c-2-14 6-30 22-40" fill="none" stroke="#de3b3b" stroke-width="3.5" stroke-linecap="round"/></svg>
      <span class="score">${esc(value)}<small>${esc(small)}</small></span><span class="cap">${esc(cap)}</span></div>`;
  }

  // ---------- red-pen corrections on the photos of a copy ----------
  const KINDS = { concept: "Idea missing or wrong", steps: "Step missing", calculation: "Calculation slip", units: "Unit or notation",
    incomplete: "Answer left short", language: "Spelling or grammar", presentation: "Diagram or presentation" };
  /** Photos with a red tick for full marks, and a circle with the marks and what was missing elsewhere. */
  function redpen(pages, pens) {
    if (!pages || !pages.length) return "";
    const pct = (v) => `${(v / 10).toFixed(2)}%`;
    return `<div class="rp-pages">${pages.map((u, i) => {
      const mine = (pens || []).filter((p) => p.page === i + 1);
      return `<figure class="rp"><img src="${esc(u)}" alt="Page ${i + 1}" loading="lazy">${mine.map((p) => {
        const [t, l, b, r] = p.box;
        if (p.ok) return `<span class="rp-tick" style="top:${pct(t)};left:min(${pct(r)},92%)" title="Q${esc(p.q)}: full marks">✓</span>`;
        return `<span class="rp-ring" style="top:${pct(t)};left:${pct(l)};width:${pct(r - l)};height:${pct(b - t)}"></span>
          <span class="rp-score" style="top:${pct(t)};left:min(${pct(r)},86%)">${esc(p.awarded)}/${esc(p.max)}</span>
          ${p.note ? `<span class="rp-note" style="top:min(${pct(b)},92%);left:${pct(Math.min(l, 600))}">${esc(p.note)}</span>` : ""}`;
      }).join("")}<figcaption>Page ${i + 1}</figcaption></figure>`;
    }).join("")}</div>`;
  }
  /** One question's marks step by step: ✓ or ✗, what the step was, and its marks. */
  function steps(list) {
    if (!list || !list.length) return "";
    return `<ol class="steps-list">${list.map((s) => `<li class="${s.awarded >= s.max ? "ok" : s.awarded > 0 ? "part" : "no"}"><span>${s.awarded >= s.max ? "✓" : s.awarded > 0 ? "½" : "✗"}</span>${esc(s.step)}<b>${esc(s.awarded)}/${esc(s.max)}</b></li>`).join("")}</ol>`;
  }

  // ---------- frame and routing ----------
  const FB = {
    $, $$, esc, api, act, toast, tip, untip, tips, drawer, closeDrawer, chart, redmark, icon, col, tcol, n, tint, dt, plural, initials, greet, redpen, steps, KINDS,
    pager, viewer, softRefresh, soft: false, busy: null, liveCounts: null,
    SUBJECTS, subjectName, BOARDS, views: {}, me: null, role: null,
    /** Header of the current view. */
    head(title, sub = "", acts = "") {
      $("#title").textContent = title;
      $("#subtitle").innerHTML = sub;
      $("#acts").innerHTML = acts;
      document.title = `${title} – Flairbary`;
    },
    go(hash) { if (location.hash === hash) route(); else location.hash = hash; },
    refreshNav() { frame(); },
  };
  window.FB = FB;

  function frame() {
    const me = FB.me;
    const role = FB.role;
    const def = FB.views[role];
    // Role switch, for someone who is both (a teacher who is also a parent).
    const roles = me.roles.filter((r) => FB.views[r]);
    $("#roles").hidden = roles.length < 2;
    $("#roles").innerHTML = roles.map((r) => `<button data-role="${r}" aria-pressed="${r === role}">${FB.views[r].short}</button>`).join("");
    $("#ident").innerHTML = def.ident(me);
    const cur = (location.hash.split("/")[1] || "today").split("?")[0];
    const counts = def.counts ? def.counts() : {};
    $("#nav").innerHTML = def.nav.map((n) => `<a href="#/${n.id}"${n.id === cur ? ' aria-current="page"' : ""}>${icon(n.icon)}<span>${esc(n.label)}</span>${counts[n.id] ? `<span class="count">${counts[n.id]}</span>` : ""}</a>`).join("");
    $("#tabbar").innerHTML = (def.tabs || def.nav.slice(0, 4)).map((n) => n.fab
      ? `<a class="fab" href="${n.href}" ${n.attrs || ""}><i>${icon(n.icon)}</i><span>${esc(n.label)}</span></a>`
      : `<a href="#/${n.id}"${n.id === cur ? ' aria-current="page"' : ""}>${icon(n.icon)}<span>${esc(n.label)}</span>${counts[n.id] ? `<span class="count">${counts[n.id]}</span>` : ""}</a>`).join("");
    $("#me").innerHTML = `<span class="avatar">${esc(initials(me.name))}</span><div><b>${esc(me.name || "You")}</b><button id="signout">Sign out</button></div>`;
    $("#mme").textContent = initials(me.name);
    $("#mtitle").innerHTML = def.mobileTitle(me);
  }

  async function route() {
    closeDrawer();
    untip();
    const parts = (location.hash.replace(/^#\/?/, "") || "today").split("/");
    const def = FB.views[FB.role];
    const fn = def.routes[parts[0]] || def.routes.today;
    frame();
    // A fresh page area each time, so click handlers from the page before don't stay attached (they would
    // open drawers twice, or act on a page that's no longer shown).
    const old = $("#view");
    const view = old.cloneNode(false);
    old.replaceWith(view);
    view.innerHTML = `<div class="loading"><span class="spin"></span>Loading…</div>`;
    try {
      await fn(view, parts.slice(1));
    } catch (e) {
      if (e.message === "signin") return;
      view.innerHTML = `<div class="sheet empty"><h3>That didn't open</h3><p>${esc(e.message)}</p><button class="btn" onclick="location.reload()">Try again</button></div>`;
    }
    if (document.activeElement === document.body) $("#title").focus({ preventScroll: true });
    LIVE.pending = false;
    pill(false);
    liveDot(LIVE.stamp ? "on" : "off");
  }

  function noRole() {
    FB.head("Your account", "");
    $(".side").style.visibility = "hidden";
    $("#view").innerHTML = `<div class="sheet empty"><h3>Your account isn't linked to a class yet</h3>
      <p>Ask your teacher or school to add you, or write to us and we'll set it up.</p>
      <p><a class="btn" href="mailto:help@flairbary.in">help@flairbary.in</a> <button class="btn ghost" id="signout2">Sign out</button></p></div>`;
  }

  async function signOut(everywhere = false) {
    try { await api("signout", { everywhere }); } catch { /* already gone */ }
    store.set(null);
    location.replace("/login.html?out=1");
  }
  FB.signOut = signOut;
  /** Saves a file made in the page (a list to open in a spreadsheet). */
  FB.download = (name, blob) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.append(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  };
  // After deleting the profile: the session is gone with it.
  FB.gone = () => {
    store.set(null);
    location.replace("/login.html?deleted=1");
  };

  document.addEventListener("click", (e) => {
    if (e.target.closest("#signout, #signout2")) { e.preventDefault(); signOut(); }
    const r = e.target.closest("[data-role]");
    if (r && r.closest("#roles")) {
      FB.role = r.dataset.role;
      LIVE.stamp = null;
      LIVE.quick = true;
      store.set(FB.role, ROLE_KEY);
      location.hash = "#/today";
      route();
    }
    if (e.target.closest("#mme")) location.hash = "#/settings";
  });

  async function start() {
    if (!token) {
      location.replace(`/login.html?next=${encodeURIComponent(location.hash || "#/today")}`);
      return;
    }
    try {
      FB.me = await api("me");
    } catch (e) {
      if (e.message !== "signin") $("#view").innerHTML = `<div class="sheet empty"><h3>Flairbary didn't open</h3><p>${esc(e.message)}</p><button class="btn" onclick="location.reload()">Try again</button></div>`;
      return;
    }
    if (viewing) {
      const bar = document.createElement("div");
      bar.setAttribute("role", "status");
      bar.style.cssText = "position:sticky;top:0;z-index:80;background:#ffb21e;color:#08313f;padding:9px 16px;font:600 15px/1.4 system-ui,sans-serif;display:flex;gap:12px;align-items:center;justify-content:center;flex-wrap:wrap";
      bar.innerHTML = `<span>You're looking at ${esc(FB.me.name || "this person")}'s account as an admin. View only: nothing can be changed.</span><button type="button" style="border:0;border-radius:999px;padding:5px 14px;font-weight:700;background:#08313f;color:#fff;cursor:pointer">Close</button>`;
      bar.querySelector("button").onclick = async () => {
        try { await api("signout"); } catch { /* ended anyway */ }
        try { sessionStorage.removeItem(VIEW); } catch { /* none */ }
        window.close();
        location.replace("/admin.html");
      };
      document.body.prepend(bar);
    }
    const roles = FB.me.roles.filter((r) => FB.views[r]);
    if (!roles.length) return noRole();
    const saved = store.get(ROLE_KEY);
    FB.role = roles.includes(saved) ? saved : roles[0];
    window.addEventListener("hashchange", route);
    await route();
    liveLoop();
  }
  document.addEventListener("DOMContentLoaded", start);
})();
