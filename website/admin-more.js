// Flairbary admin, more sections: editing the website (click any part of any page), look and banners, words
// everywhere. Uses the helpers admin.js puts on window.FBA.
(() => {
  "use strict";
  const A = window.FBA;
  const { esc } = A;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];

  const PAGES = [
    ["index.html", "Home"], ["how-it-works.html", "How it works"], ["parents.html", "For parents"],
    ["teachers.html", "For teachers"], ["schools.html", "For schools"], ["sample-report.html", "Sample report"],
    ["trust.html", "Accuracy and privacy"], ["about.html", "About us"], ["faq.html", "FAQ"], ["contact.html", "Contact"],
    ["paper-maker.html", "Paper Maker"], ["join.html", "Join a class"], ["terms.html", "Terms"],
    ["privacy.html", "Privacy"], ["refund.html", "Refunds"], ["delivery.html", "Delivery"],
  ];
  const pageName = (p) => (p === "*" ? "Every page" : (PAGES.find((x) => x[0] === p) || [p, p])[1]);
  const urlOf = (p) => (p === "index.html" ? "/" : `/${p.replace(/\.html$/, "")}`);

  /** The editor's state: every edit and setting row, and the releases. */
  const ST = { edits: [], settings: [], releases: [], page: "index.html", sel: null, mode: "edit", phone: false };
  async function loadState() {
    const r = await A.call("site_state");
    Object.assign(ST, r);
    publishCounts();
    return r;
  }
  const drafts = () => ST.edits.filter((e) => e.has_draft).length + ST.settings.filter((s) => s.has_draft).length;
  function publishCounts() {
    const n = drafts();
    $$("[data-publish]").forEach((b) => {
      b.textContent = n ? `Publish ${n} change${n === 1 ? "" : "s"}` : "Nothing to publish";
      b.disabled = !n;
    });
    $$(".side a[data-sec=website]").forEach((a) => {
      let c = $(".count", a);
      if (!n) { if (c) c.remove(); return; }
      if (!c) { c = document.createElement("span"); c.className = "count"; a.appendChild(c); }
      c.textContent = n;
      c.title = "Drafts waiting to be published";
    });
  }
  /** Publish every draft (website edits, look, banner, words, redirects, maintenance). */
  async function publishAll() {
    const note = prompt("A note for this release (optional), e.g. “New prices on the parents page”:", "");
    if (note === null) return;
    const r = await A.act("site_publish", { note }, "Published. It's live on flairbary.in within a minute.");
    await loadState();
    if (FBA.sections.website.loaded) { drawLists(); reloadFrame(); }
    if (FBA.sections.look.loaded) drawLook();
    if (FBA.sections.words.loaded) drawWords();
    return r;
  }
  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-publish]")) publishAll().catch(() => {});
  });
  const bar = (extra = "") => `<div class="card row" style="justify-content:space-between">
    <span class="muted">Changes are drafts until you publish. Publishing puts every draft live (website, look, banner, words) and can be undone from the releases list.</span>
    <span class="row">${extra}<button class="btn go" data-publish>Publish</button></span></div>`;

  // ---------- the website editor ----------
  const ED_CSS = `[data-e]{cursor:pointer}
    body.fb-editing [data-e]:hover{outline:2px dashed #1cc6d8;outline-offset:2px}
    .fb-sel{outline:3px solid #ffb21e !important;outline-offset:2px}
    [data-fb-hidden]{opacity:.35 !important;outline:2px dashed #de3b3b !important}
    [data-fb-draft]{box-shadow:0 0 0 2px #ffb21e inset}
    [contenteditable=true]{outline:3px solid #077b90 !important;cursor:text;background:#fffef3}`;
  const INLINE = new Set(["B", "STRONG", "I", "EM", "U", "S", "SMALL", "BR", "SPAN", "SUP", "SUB", "CODE", "MARK", "A"]);
  const KIND_NAMES = { text: "Words", html: "HTML", href: "Link", src: "Picture", alt: "Picture description", style: "Look", hide: "Hidden", content: "Description" };

  const frame = () => $("#ed-frame");
  const doc = () => { try { return frame().contentDocument; } catch { return null; } };
  const editsFor = (key) => ST.edits.filter((e) => e.key === key && (e.page === ST.page || e.page === "*"));
  const valueOf = (e) => (e.has_draft ? e.draft : e.live);

  /** What an element is, in words, for the panel and the list of changes. */
  function describe(el) {
    const t = el.tagName;
    const kind = t === "IMG" ? "Picture" : /^H[1-6]$/.test(t) ? "Heading" : t === "A" ? (el.className.includes("btn") ? "Button" : "Link")
      : t === "BUTTON" ? "Button" : t === "P" ? "Paragraph" : t === "LI" ? "List item" : /^(TD|TH)$/.test(t) ? "Table cell"
      : /^(SECTION|HEADER|FOOTER|MAIN|NAV|ARTICLE|DIV|UL|OL|TABLE|FIGURE|ASIDE)$/.test(t) ? "Box" : "Text";
    const words = (el.getAttribute("alt") || el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 60);
    return `${kind}${words ? `: ${words}` : ""}`;
  }
  const simple = (el) => [...el.querySelectorAll("*")].every((c) => INLINE.has(c.tagName));
  const innerClean = (el) => el.innerHTML.replace(/\sdata-e="[^"]*"/g, "").replace(/\s(class|data-fb-[a-z]+)="[^"]*"/g, (m, a) => (a === "class" ? m : ""));

  /** The same rules the worker uses, here for drafts in the preview. */
  function applyEdit(el, e) {
    const v = valueOf(e);
    el.setAttribute("data-fb-draft", "1");
    if (v === null || v === undefined) {
      if (e.original != null && (e.kind === "text" || e.kind === "html")) el.innerHTML = e.original;
      if (e.kind === "hide") el.removeAttribute("data-fb-hidden");
      return;
    }
    if (e.kind === "text" || e.kind === "html") el.innerHTML = v;
    else if (e.kind === "hide") el.setAttribute("data-fb-hidden", "1");
    else if (e.kind === "style") el.setAttribute("style", `${el.getAttribute("data-fb-style0") ?? (el.getAttribute("style") || "")};${v}`);
    else el.setAttribute(e.kind, v);
  }

  function setupFrame() {
    const d = doc();
    if (!d || !d.body) return;
    // Which page is showing (links can be followed in "Browse").
    const p = location.origin === d.location.origin ? (d.location.pathname.replace(/^\/+|\/+$/g, "") || "index") : "";
    const page = p.endsWith(".html") ? p : `${p}.html`;
    if (PAGES.some((x) => x[0] === page) && page !== ST.page) { ST.page = page; $("#ed-page").value = page; ST.sel = null; drawPanel(); }
    if (!d.getElementById("fb-ed-css")) {
      const st = d.createElement("style");
      st.id = "fb-ed-css";
      st.textContent = ED_CSS;
      d.head.appendChild(st);
    }
    d.body.classList.toggle("fb-editing", ST.mode === "edit");
    $$("[style]", d).forEach((el) => { if (!el.hasAttribute("data-fb-style0")) el.setAttribute("data-fb-style0", el.getAttribute("style")); });
    for (const e of ST.edits) {
      if (!e.has_draft || (e.page !== ST.page && e.page !== "*")) continue;
      const el = e.key === "title" || e.key === "description" ? null : d.querySelector(`[data-e="${e.key}"]`);
      if (el) applyEdit(el, e);
    }
    lookPreview(d);
    if (!d.body.dataset.fbBound) {
      d.body.dataset.fbBound = "1";
      d.addEventListener("click", (ev) => {
        if (ST.mode !== "edit") return;
        if (ev.target.closest("[contenteditable=true]")) return;
        ev.preventDefault();
        ev.stopPropagation();
        const el = ev.target.closest("[data-e]");
        if (el) select(el);
      }, true);
      d.addEventListener("submit", (ev) => { if (ST.mode === "edit") ev.preventDefault(); }, true);
    }
    drawLists();
  }
  function reloadFrame() {
    const f = frame();
    if (f) f.src = `${urlOf(ST.page)}?fb_edit=1&t=${Date.now()}`;
  }

  function select(el) {
    const d = doc();
    $$(".fb-sel", d).forEach((x) => x.classList.remove("fb-sel"));
    el.classList.add("fb-sel");
    ST.sel = el;
    drawPanel();
  }

  async function save(kind, value, opts = {}) {
    const el = ST.sel;
    const key = opts.key || el.getAttribute("data-e");
    const scope = $("#ed-scope") && $("#ed-scope").checked ? "*" : ST.page;
    const existing = ST.edits.find((e) => e.key === key && e.kind === kind && e.page === scope);
    const original = existing ? existing.original : kind === "text" || kind === "html" ? innerClean(el) : el.getAttribute(kind === "href" || kind === "src" || kind === "alt" ? kind : "style") || "";
    await A.act("site_edit_save", { page: scope, key, kind, value, original, label: opts.label || (el ? describe(el) : key) }, value === null ? "Back to the original (a draft until you publish)" : "Saved as a draft");
    await loadState();
    if (value === null) reloadFrame();
    else setupFrame();
    if (ST.sel && ST.sel.isConnected) drawPanel();
  }

  function drawPanel() {
    const box = $("#ed-panel");
    const el = ST.sel;
    if (!el || !el.isConnected) {
      box.innerHTML = `<h2>Click anything on the page</h2><p class="muted">Words, headings, buttons, links, pictures and whole boxes can be changed, restyled or hidden. Switch to <b>Browse</b> to follow links to other pages.</p>`;
      return;
    }
    const key = el.getAttribute("data-e");
    const tag = el.tagName;
    const mine = editsFor(key);
    const inHeaderFooter = Boolean(el.closest("header, footer"));
    const onEvery = mine.some((e) => e.page === "*") || (!mine.length && inHeaderFooter);
    const hidden = el.hasAttribute("data-fb-hidden");
    const status = mine.length ? mine.map((e) => `<span class="pill">${esc(KIND_NAMES[e.kind])}: ${e.has_draft ? (e.draft === null ? "back to original, draft" : "draft") : "live"}${e.page === "*" ? " · every page" : ""}</span>`).join(" ") : `<span class="muted">Not changed</span>`;
    const cs = getComputedStyle(el);
    const hex = (c) => { const m = c.match(/\d+/g); return m && m.length >= 3 ? `#${m.slice(0, 3).map((x) => Number(x).toString(16).padStart(2, "0")).join("")}` : "#000000"; };
    const parent = el.parentElement && el.parentElement.closest("[data-e]");
    box.innerHTML = `<h2 style="margin-bottom:4px">${esc(describe(el))}</h2>
      <p style="margin:0 0 8px">${status}</p>
      <label class="check" style="margin-bottom:10px"><input type="checkbox" id="ed-scope"${onEvery ? " checked" : ""}> Change it on every page${inHeaderFooter ? " (it's in the header or footer)" : ""}</label>
      ${tag === "IMG" ? `<h3>Picture</h3><img src="${esc(el.getAttribute("src"))}" alt="" style="max-width:100%;max-height:140px;border-radius:10px;background:#eee">
        <div class="row" style="margin-top:8px"><label class="btn alt" style="cursor:pointer">Replace the picture<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" id="ed-img" hidden></label></div>
        <label style="display:grid;gap:4px;margin-top:8px">Description (read aloud to blind visitors)<input id="ed-alt" value="${esc(el.getAttribute("alt") || "")}"></label>
        <button class="btn alt" data-ed="alt" style="margin-top:6px">Save description</button>`
      : `<h3>Words</h3>${simple(el)
        ? `<div class="row"><button class="btn" data-ed="type">Edit the words on the page</button></div>
           <div class="row" id="ed-typing" hidden style="margin-top:8px"><button class="btn alt" data-fmt="bold"><b>B</b></button><button class="btn alt" data-fmt="italic"><i>I</i></button><button class="btn alt" data-fmt="link">Link</button><button class="btn alt" data-fmt="unlink">No link</button><button class="btn go" data-ed="done">Done</button><button class="btn alt" data-ed="cancel">Cancel</button></div>`
        : `<p class="muted" style="margin:0">This box holds other parts: click one of them to change its words, or change the whole box as HTML below.</p>`}
        <details style="margin-top:8px"><summary class="muted" style="cursor:pointer">Edit as HTML (advanced)</summary><textarea id="ed-html" rows="7" style="margin-top:6px;font:13px ui-monospace,monospace">${esc(innerClean(el))}</textarea><button class="btn alt" data-ed="html" style="margin-top:6px">Save HTML</button></details>`}
      ${tag === "A" || el.hasAttribute("href") ? `<h3>Where it goes</h3><input id="ed-href" value="${esc(el.getAttribute("href") || "")}" style="width:100%" placeholder="/teachers.html or https://…"><button class="btn alt" data-ed="href" style="margin-top:6px">Save link</button>` : ""}
      <h3>Look</h3><div class="form" style="grid-template-columns:1fr 1fr">
        <label>Text colour<input type="color" id="ed-color" value="${hex(cs.color)}"></label>
        <label>Background<input type="color" id="ed-bg" value="${hex(cs.backgroundColor)}"></label>
        <label>Size (px)<input type="number" id="ed-size" min="8" max="120" value="${Math.round(parseFloat(cs.fontSize))}"></label>
        <label>Align<select id="ed-align"><option value="">as it is</option><option>left</option><option>center</option><option>right</option></select></label>
        <label class="check"><input type="checkbox" id="ed-bold"${Number(cs.fontWeight) >= 700 ? " checked" : ""}> Bold</label>
        <label class="check"><input type="checkbox" id="ed-usebg"> Use the background</label></div>
      <details><summary class="muted" style="cursor:pointer">More style (CSS)</summary><input id="ed-css" style="width:100%;margin-top:6px" placeholder="margin-top: 20px; border-radius: 12px" value="${esc((mine.find((e) => e.kind === "style") ? valueOf(mine.find((e) => e.kind === "style")) : "") || "")}"></details>
      <div class="row" style="margin-top:8px"><button class="btn alt" data-ed="style">Save look</button></div>
      <h3>On the page</h3><div class="row">
        <button class="btn ${hidden ? "alt" : "warn"}" data-ed="hide">${hidden ? "Show it again" : "Hide it on the live site"}</button>
        ${parent ? `<button class="btn alt" data-ed="parent">Select the box around it</button>` : ""}
        ${mine.length ? `<button class="btn alt" data-ed="original">Back to the original</button>` : ""}</div>
      <p class="muted" style="font-size:12.5px;margin-top:12px">Element ${esc(key)} · ${esc(tag.toLowerCase())}</p>`;
  }

  async function onPanel(e) {
    const b = e.target.closest("[data-ed], [data-fmt]");
    if (!b || !ST.sel) return;
    const el = ST.sel;
    const d = doc();
    const act = b.dataset.ed;
    if (b.dataset.fmt) {
      if (b.dataset.fmt === "link") {
        const u = prompt("Link to (https://… or /teachers.html):");
        if (u) d.execCommand("createLink", false, u);
      } else d.execCommand(b.dataset.fmt, false, null);
      return;
    }
    try {
      if (act === "type") {
        el.dataset.fbBefore = el.innerHTML;
        el.contentEditable = "true";
        el.focus();
        $("#ed-typing").hidden = false;
        b.hidden = true;
      } else if (act === "done") {
        el.contentEditable = "false";
        el.removeAttribute("contenteditable");
        await save("text", innerClean(el));
      } else if (act === "cancel") {
        el.innerHTML = el.dataset.fbBefore || el.innerHTML;
        el.removeAttribute("contenteditable");
        drawPanel();
      } else if (act === "html") {
        await save("html", $("#ed-html").value);
      } else if (act === "href") {
        await save("href", $("#ed-href").value.trim());
      } else if (act === "alt") {
        await save("alt", $("#ed-alt").value.trim());
      } else if (act === "style") {
        const parts = [`color: ${$("#ed-color").value}`, `font-size: ${$("#ed-size").value}px`, `font-weight: ${$("#ed-bold").checked ? 700 : 400}`];
        if ($("#ed-usebg").checked) parts.push(`background-color: ${$("#ed-bg").value}`);
        if ($("#ed-align").value) parts.push(`text-align: ${$("#ed-align").value}`);
        const more = $("#ed-css").value.trim();
        await save("style", [...parts, more].filter(Boolean).join("; "));
      } else if (act === "hide") {
        const hidden = el.hasAttribute("data-fb-hidden");
        await save("hide", hidden ? null : true);
      } else if (act === "parent") {
        select(el.parentElement.closest("[data-e]"));
      } else if (act === "original") {
        if (!A.confirmInline(b, "Click again: back to the original")) return;
        const key = el.getAttribute("data-e");
        for (const x of editsFor(key)) {
          await A.call("site_edit_save", { page: x.page, key, kind: x.kind, value: null });
        }
        A.toast("Back to the original (a draft until you publish)");
        await loadState();
        reloadFrame();
      }
    } catch { /* shown */ }
  }

  async function onImage(e) {
    const f = e.target.files[0];
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) return A.toast("Pictures up to 5 MB, please.", true);
    try {
      const up = await A.call("site_upload", { type: f.type });
      const res = await fetch(up.url, { method: "PUT", headers: { "content-type": f.type, "x-upsert": "true" }, body: f });
      if (!res.ok) throw new Error("The picture didn't upload. Try again.");
      await save("src", up.src);
    } catch (err) { A.toast(err.message, true); }
  }

  /** The list of changes on this page, the page's title and description, and the releases. */
  function drawLists() {
    const d = doc();
    const list = ST.edits.filter((e) => e.page === ST.page || e.page === "*").filter((e) => e.key !== "title" && e.key !== "description");
    $("#ed-list").innerHTML = list.length ? `<table><thead><tr><th>What</th><th>Change</th><th>State</th><th></th></tr></thead><tbody>${list.map((e) => {
      const found = !d || d.querySelector(`[data-e="${e.key}"]`);
      const v = valueOf(e);
      return `<tr><td>${esc(e.label || e.key)}${e.page === "*" ? ` <span class="pill">every page</span>` : ""}${found ? "" : `<br><span class="tag warn">no longer on the page</span>`}</td>
        <td>${esc(KIND_NAMES[e.kind])}${v != null && e.kind !== "hide" ? `<br><small class="muted">${esc(String(v).replace(/<[^>]+>/g, "").slice(0, 80))}</small>` : ""}</td>
        <td>${e.has_draft ? `<span class="tag warn">${e.draft === null ? "back to original, draft" : "draft"}</span>` : `<span class="tag">live</span>`}</td>
        <td><div class="row">${found ? `<button class="btn alt" data-show="${esc(e.key)}">Show</button>` : ""}<button class="btn alt" data-undo-edit="${esc(e.id)}">Back to original</button></div></td></tr>`;
    }).join("")}</tbody></table>` : `<p class="muted">No changes on this page yet.</p>`;
    // Page title and description.
    const te = ST.edits.find((e) => e.page === ST.page && e.key === "title");
    const de = ST.edits.find((e) => e.page === ST.page && e.key === "description");
    const title = te ? valueOf(te) : d ? d.title : "";
    const meta = d && d.querySelector('meta[name="description"]');
    const desc = de ? valueOf(de) : meta ? meta.getAttribute("content") : "";
    $("#ed-meta").innerHTML = `<div class="form" style="grid-template-columns:1fr"><label>Title (the browser tab and search results)<input id="ed-title" value="${esc(title == null ? "" : String(title).replace(/&amp;/g, "&").replace(/&lt;/g, "<"))}" maxlength="200"></label>
      <label>Description (under the title in search results)<textarea id="ed-desc" rows="2" maxlength="400">${esc(desc || "")}</textarea></label>
      <div class="row"><button class="btn alt" data-meta>Save title and description</button>${te || de ? ` <span class="pill">${(te || de).has_draft ? "draft" : "live"}</span>` : ""}</div></div>`;
    // Releases.
    $("#ed-releases").innerHTML = `<table><thead><tr><th>Release</th><th>When</th><th>Note</th><th></th></tr></thead><tbody>${ST.releases.map((r, i) =>
      `<tr><td>#${r.id}${i === 0 ? ` <span class="tag">live now</span>` : ""}</td><td>${esc(String(r.at).slice(0, 16).replace("T", " "))}</td><td>${esc(r.note || "")}${r.changes ? ` <small class="muted">(${r.changes} change${r.changes === 1 ? "" : "s"})</small>` : ""}</td>
       <td>${i === 0 ? "" : `<button class="btn alt" data-rollback="${r.id}">Go back to this</button>`}</td></tr>`).join("")}
      <tr><td colspan="3" class="muted">The site as built, with no edits</td><td><button class="btn alt" data-rollback="0">Go back to this</button></td></tr></tbody></table>`;
  }

  async function onLists(e) {
    const s = e.target.closest("[data-show]");
    if (s) {
      const el = doc().querySelector(`[data-e="${s.dataset.show}"]`);
      if (el) { el.scrollIntoView({ block: "center", behavior: "smooth" }); select(el); }
      return;
    }
    const u = e.target.closest("[data-undo-edit]");
    if (u) {
      const x = ST.edits.find((y) => y.id === u.dataset.undoEdit);
      if (!x || !A.confirmInline(u, "Click again")) return;
      await A.act("site_edit_save", { page: x.page, key: x.key, kind: x.kind, value: null }, "Back to the original (a draft until you publish)");
      await loadState();
      reloadFrame();
      return;
    }
    if (e.target.closest("[data-meta]")) {
      const title = $("#ed-title").value.trim();
      const desc = $("#ed-desc").value.trim();
      await A.call("site_edit_save", { page: ST.page, key: "title", kind: "text", value: title || null, label: "Page title" });
      await A.call("site_edit_save", { page: ST.page, key: "description", kind: "content", value: desc || null, label: "Page description" });
      A.toast("Saved as a draft");
      await loadState();
      drawLists();
      return;
    }
    const rb = e.target.closest("[data-rollback]");
    if (rb && A.confirmInline(rb, "Click again: this goes live")) {
      await A.act("site_rollback", { release: Number(rb.dataset.rollback) }, "Done. The live site changes within a minute; your drafts are kept.");
      await loadState();
      drawLists();
      reloadFrame();
    }
  }

  async function openWebsite() {
    const root = $("#sec-website");
    root.innerHTML = `<h1>Edit the website</h1><p class="lead">Click any part of any page to change its words, link, picture or look, or to hide it. Everything is a draft until you publish; each publish can be undone.</p>
      ${bar(`<button class="btn alt" id="ed-discard">Drop this page's drafts</button>`)}
      <div class="card row">
        <label>Page <select id="ed-page">${PAGES.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join("")}</select></label>
        <span class="row" role="group" aria-label="Mode"><button class="btn" data-mode="edit">Edit</button><button class="btn alt" data-mode="browse">Browse</button></span>
        <span class="row" role="group" aria-label="Screen"><button class="btn" data-view="pc">Computer</button><button class="btn alt" data-view="phone">Phone</button></span>
        <a class="btn alt" id="ed-open" target="_blank" rel="noopener">Open the live page</a>
      </div>
      <div style="display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:16px;align-items:start" id="ed-grid">
        <div class="card" style="padding:8px;overflow:hidden"><iframe id="ed-frame" title="Page being edited" style="width:100%;height:78vh;border:0;border-radius:12px;background:#fff;display:block;margin:0 auto"></iframe></div>
        <aside class="card" id="ed-panel" style="position:sticky;top:14px;max-height:84vh;overflow:auto"></aside>
      </div>
      <div class="card"><h2>Changes on this page</h2><div id="ed-list"></div></div>
      <div class="card"><h2>Title and description for search engines</h2><div id="ed-meta"></div></div>
      <div class="card"><h2>Releases</h2><p class="muted">Each publish is a release. Going back to an earlier one makes it live again; drafts are kept.</p><div id="ed-releases"></div></div>`;
    $("#ed-page").addEventListener("change", (e) => { ST.page = e.target.value; ST.sel = null; drawPanel(); reloadFrame(); $("#ed-open").href = urlOf(ST.page); });
    root.addEventListener("click", (e) => {
      const m = e.target.closest("[data-mode]");
      if (m) {
        ST.mode = m.dataset.mode;
        $$("[data-mode]", root).forEach((x) => x.classList.toggle("alt", x !== m));
        const d = doc();
        if (d && d.body) d.body.classList.toggle("fb-editing", ST.mode === "edit");
      }
      const v = e.target.closest("[data-view]");
      if (v) {
        ST.phone = v.dataset.view === "phone";
        $$("[data-view]", root).forEach((x) => x.classList.toggle("alt", x !== v));
        frame().style.width = ST.phone ? "390px" : "100%";
      }
    });
    $("#ed-discard").addEventListener("click", async (e) => {
      if (!A.confirmInline(e.target, "Click again to drop them")) return;
      await A.act("site_discard", { page: ST.page }, "Drafts on this page dropped");
      await loadState();
      reloadFrame();
    });
    $("#ed-panel").addEventListener("click", onPanel);
    $("#ed-panel").addEventListener("change", (e) => { if (e.target.id === "ed-img") onImage(e); });
    $("#ed-list").addEventListener("click", onLists);
    $("#ed-meta").addEventListener("click", onLists);
    $("#ed-releases").addEventListener("click", onLists);
    frame().addEventListener("load", setupFrame);
    $("#ed-open").href = urlOf(ST.page);
    await loadState();
    drawPanel();
    reloadFrame();
    FBA.sections.website.loaded = true;
  }

  // ---------- look and banners ----------
  const setting = (key) => ST.settings.find((s) => s.key === key);
  const settingNow = (key) => { const s = setting(key); return s ? (s.has_draft ? s.draft : s.live) : null; };

  /** The colours and fonts the site's styles use, read from the stylesheets. */
  async function cssVars() {
    const out = new Map();
    for (const f of ["/style.css", "/app.css"]) {
      const t = await fetch(f).then((r) => r.text()).catch(() => "");
      const root = (t.match(/:root\s*{([^}]*)}/) || [])[1] || "";
      for (const m of root.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);\s*(?:\/\*\s*([^*]*)\*\/)?/g)) {
        if (!out.has(m[1])) out.set(m[1], { value: m[2].trim(), note: (m[3] || "").trim() });
      }
    }
    return out;
  }
  const NAMES = { "--sea": "Deep sea (text, dark bands)", "--sea-2": "Deep sea, lighter", "--sea-3": "Deep sea, lightest", "--lagoon": "Aqua (the brand colour)",
    "--lagoon-ink": "Aqua for text and buttons", "--shallows": "Light aqua", "--foam": "Page background", "--sand": "Sand", "--mango": "Mango (highlights)",
    "--mango-ink": "Mango for text", "--redpen": "Red pen (marking)", "--redpen-ink": "Red pen for text", "--muted": "Quiet text", "--line": "Lines and borders", "--paper": "Cards" };
  const FONTS = ["", "Bricolage Grotesque", "Mukta", "Poppins", "Inter", "Nunito", "Baloo 2", "Hind", "Noto Sans", "Noto Serif", "Lora", "Merriweather", "Playfair Display", "Rubik", "Work Sans", "Tiro Devanagari Marathi", "Yatra One"];

  function lookPreview(d) {
    if (!d || !d.head) return;
    const look = settingNow("look") || {};
    const css = settingNow("css") || "";
    const vars = Object.entries(look.vars || {}).map(([k, v]) => `${k}:${v}`);
    const f = look.fonts || {};
    if (f.display) vars.push(`--display:"${f.display}",system-ui,sans-serif`);
    if (f.body) vars.push(`--body:"${f.body}",system-ui,sans-serif`);
    let st = d.getElementById("fb-look-draft");
    if (!st) { st = d.createElement("style"); st.id = "fb-look-draft"; d.head.appendChild(st); }
    st.textContent = `${vars.length ? `:root{${vars.join(";")}}` : ""}${css}`;
    const fonts = [f.display, f.body].filter(Boolean);
    let ln = d.getElementById("fb-font-draft");
    if (fonts.length) {
      if (!ln) { ln = d.createElement("link"); ln.id = "fb-font-draft"; ln.rel = "stylesheet"; d.head.appendChild(ln); }
      ln.href = `https://fonts.googleapis.com/css2?${fonts.map((x) => `family=${encodeURIComponent(x).replace(/%20/g, "+")}:wght@400;600;700;800`).join("&")}&display=swap`;
    } else if (ln) ln.remove();
    const b = settingNow("banner");
    const old = d.getElementById("fb-banner");
    if (old) old.remove();
    if (b && b.on && b.where !== "apps") {
      const div = d.createElement("div");
      div.id = "fb-banner";
      div.style.cssText = `position:relative;z-index:60;background:${b.bg};color:${b.fg};padding:10px 44px;text-align:center;font:600 15px/1.45 system-ui,sans-serif`;
      div.innerHTML = `${b.text}${b.link ? ` <a href="${esc(b.link)}" style="color:inherit;text-decoration:underline;font-weight:700">${esc(b.link_text || "Read more")}</a>` : ""}`;
      d.body.prepend(div);
    }
  }

  let VARS = null;
  async function drawLook() {
    const root = $("#sec-look");
    if (!VARS) VARS = await cssVars();
    const look = settingNow("look") || { vars: {}, fonts: {} };
    const banner = settingNow("banner") || { on: false, text: "", link: "", link_text: "", bg: "#ffb21e", fg: "#08313f", where: "site", dismissible: true };
    const maint = settingNow("maintenance") || { on: false, title: "We'll be back soon", text: "Flairbary is being updated. Please try again in a little while.", where: "site" };
    const redirects = settingNow("redirects") || [];
    const css = settingNow("css") || "";
    const st = (k) => { const s = setting(k); return s ? (s.has_draft ? `<span class="tag warn">draft</span>` : `<span class="tag">live</span>`) : ""; };
    const colors = [...VARS.entries()].filter(([, v]) => /^#[0-9a-f]{3,8}$/i.test(v.value));
    root.innerHTML = `<h1>Look and banners</h1><p class="lead">Colours and fonts of the whole site and the dashboards, your own CSS, a banner across the top, closing the site for maintenance, and moving pages. Drafts show in the website editor's preview until you publish.</p>
      ${bar(`<a class="btn alt" href="#/website">Preview in the editor</a>`)}
      <div class="card"><h2>Colours ${st("look")}</h2><div class="form">${colors.map(([k, v]) => `<label>${esc(NAMES[k] || v.note || k)}<span class="row"><input type="color" data-var="${k}" value="${esc((look.vars || {})[k] || v.value)}"><small class="muted">${esc(k)}</small>${(look.vars || {})[k] ? `<button class="btn alt" data-var-reset="${k}" title="Back to ${esc(v.value)}">↺</button>` : ""}</span></label>`).join("")}</div>
        <h3>Fonts</h3><div class="form"><label>Headings<select data-font="display">${FONTS.map((f) => `<option value="${esc(f)}"${(look.fonts || {}).display === f ? " selected" : ""}>${f || "As built (Bricolage Grotesque)"}</option>`).join("")}</select></label>
        <label>Text<select data-font="body">${FONTS.map((f) => `<option value="${esc(f)}"${(look.fonts || {}).body === f ? " selected" : ""}>${f || "As built (Mukta)"}</option>`).join("")}</select></label></div>
        <div class="row" style="margin-top:12px"><button class="btn" data-look="save">Save colours and fonts</button><button class="btn alt" data-look="reset">All back to as built</button></div></div>
      <div class="card"><h2>Banner across the top ${st("banner")}</h2><div class="form" id="bn">
        <label class="check"><input type="checkbox" name="on"${banner.on ? " checked" : ""}> Show the banner</label>
        <label style="grid-column:1/-1">Message<input name="text" value="${esc(banner.text)}" maxlength="400" placeholder="Board exams: free checking for every Std 10 copy this week"></label>
        <label>Link (optional)<input name="link" value="${esc(banner.link || "")}" placeholder="/parents.html"></label>
        <label>Link words<input name="link_text" value="${esc(banner.link_text || "")}" placeholder="See plans"></label>
        <label>Background<input type="color" name="bg" value="${esc(banner.bg)}"></label><label>Text colour<input type="color" name="fg" value="${esc(banner.fg)}"></label>
        <label>Where<select name="where"><option value="site"${banner.where === "site" ? " selected" : ""}>Website pages</option><option value="apps"${banner.where === "apps" ? " selected" : ""}>Dashboards and sign-in</option><option value="both"${banner.where === "both" ? " selected" : ""}>Everywhere</option></select></label>
        <label class="check"><input type="checkbox" name="dismissible"${banner.dismissible !== false ? " checked" : ""}> Visitors can close it</label>
        <button class="btn" data-set="banner">Save banner</button></div></div>
      <div class="card"><h2>Maintenance ${st("maintenance")}</h2><p class="muted">Closes the website for visitors with your message. The Admin page always stays open; WhatsApp keeps working.</p><div class="form" id="mt">
        <label class="check"><input type="checkbox" name="on"${maint.on ? " checked" : ""}> Close for maintenance</label>
        <label>Close<select name="where"><option value="site"${maint.where === "site" ? " selected" : ""}>Website pages only</option><option value="everything"${maint.where === "everything" ? " selected" : ""}>Dashboards and sign-in too</option></select></label>
        <label style="grid-column:1/-1">Heading<input name="title" value="${esc(maint.title)}" maxlength="80"></label>
        <label style="grid-column:1/-1">Message<textarea name="text" rows="3" maxlength="600">${esc(maint.text)}</textarea></label>
        <button class="btn" data-set="maintenance">Save maintenance</button></div></div>
      <div class="card"><h2>Move or close pages ${st("redirects")}</h2><p class="muted">Send visitors of one address to another, e.g. <code>/offer</code> → <code>/parents.html#pricing</code>. Use <b>Permanent</b> for pages that moved for good.</p>
        <table id="rd"><thead><tr><th>From</th><th>To</th><th>Kind</th><th></th></tr></thead><tbody>${[...redirects, { from: "", to: "", code: 301 }].map((r) => `<tr><td><input data-r="from" value="${esc(r.from)}" placeholder="/offer"></td><td><input data-r="to" value="${esc(r.to)}" placeholder="/parents.html"></td>
          <td><select data-r="code"><option value="301"${r.code !== 302 ? " selected" : ""}>Permanent</option><option value="302"${r.code === 302 ? " selected" : ""}>For now</option></select></td><td><button class="btn alt" data-rd-del>Remove</button></td></tr>`).join("")}</tbody></table>
        <div class="row" style="margin-top:8px"><button class="btn alt" data-rd-add>Add a row</button><button class="btn" data-set="redirects">Save</button></div></div>
      <div class="card"><h2>Your own CSS ${st("css")}</h2><p class="muted">For anything the editor doesn't cover, e.g. <code>.btn { border-radius: 6px }</code>. Applies to the website and the dashboards.</p>
        <textarea id="css" rows="10" style="font:13px ui-monospace,monospace">${esc(css)}</textarea><div class="row" style="margin-top:8px"><button class="btn" data-set="css">Save CSS</button></div></div>`;
    publishCounts();
  }
  async function onLook(e) {
    const b = e.target.closest("button");
    if (!b) return;
    const root = $("#sec-look");
    try {
      if (b.dataset.look === "save" || b.dataset.varReset) {
        const look = settingNow("look") || { vars: {}, fonts: {} };
        const vars = {};
        for (const i of $$("[data-var]", root)) {
          const base = VARS.get(i.dataset.var).value.toLowerCase();
          if (i.value.toLowerCase() !== base && i.dataset.var !== b.dataset.varReset) vars[i.dataset.var] = i.value;
        }
        const fonts = {};
        for (const s of $$("[data-font]", root)) if (s.value) fonts[s.dataset.font] = s.value;
        await A.act("site_setting_save", { key: "look", value: { ...look, vars, fonts } }, "Saved as a draft");
      } else if (b.dataset.look === "reset") {
        if (!A.confirmInline(b, "Click again")) return;
        await A.act("site_setting_save", { key: "look", value: { vars: {}, fonts: {} } }, "Back to as built (a draft until you publish)");
      } else if (b.dataset.set === "banner" || b.dataset.set === "maintenance") {
        const form = $(b.dataset.set === "banner" ? "#bn" : "#mt", root);
        const v = Object.fromEntries($$("[name]", form).map((i) => [i.name, i.type === "checkbox" ? i.checked : i.value]));
        await A.act("site_setting_save", { key: b.dataset.set, value: v }, "Saved as a draft");
      } else if (b.dataset.set === "redirects") {
        const rows = $$("#rd tbody tr", root).map((tr) => ({ from: $("[data-r=from]", tr).value.trim(), to: $("[data-r=to]", tr).value.trim(), code: Number($("[data-r=code]", tr).value) })).filter((r) => r.from);
        await A.act("site_setting_save", { key: "redirects", value: rows }, "Saved as a draft");
      } else if (b.dataset.set === "css") {
        await A.act("site_setting_save", { key: "css", value: $("#css", root).value }, "Saved as a draft");
      } else if (b.hasAttribute("data-rd-add")) {
        $("#rd tbody", root).insertAdjacentHTML("beforeend", `<tr><td><input data-r="from" placeholder="/offer"></td><td><input data-r="to" placeholder="/parents.html"></td><td><select data-r="code"><option value="301">Permanent</option><option value="302">For now</option></select></td><td><button class="btn alt" data-rd-del>Remove</button></td></tr>`);
        return;
      } else if (b.hasAttribute("data-rd-del")) {
        b.closest("tr").remove();
        return;
      } else return;
      await loadState();
      drawLook();
    } catch { /* shown */ }
  }

  // ---------- words everywhere ----------
  function drawWords() {
    const root = $("#sec-words");
    const words = settingNow("words") || [];
    const s = setting("words");
    root.innerHTML = `<h1>Words everywhere</h1><p class="lead">Change a word or phrase wherever it appears: website pages, dashboards, sign-in and scanner pages (not the Admin page, and not WhatsApp messages; those have their own section). Useful for a new phone number, a renamed plan or a spelling you prefer.</p>
      ${bar()}
      <div class="card"><h2>Changes ${s ? (s.has_draft ? `<span class="tag warn">draft</span>` : `<span class="tag">live</span>`) : ""}</h2>
        <table id="wd"><thead><tr><th>Find</th><th>Show instead</th><th>Where</th><th>Whole words only</th><th></th></tr></thead><tbody>
        ${[...words, { from: "", to: "", where: "both", whole: false }].map((w) => `<tr><td><input data-w="from" value="${esc(w.from)}" placeholder="Teacher Pro"></td><td><input data-w="to" value="${esc(w.to)}" placeholder="Teacher Plus"></td>
          <td><select data-w="where"><option value="both"${w.where === "both" ? " selected" : ""}>Everywhere</option><option value="site"${w.where === "site" ? " selected" : ""}>Website pages</option><option value="apps"${w.where === "apps" ? " selected" : ""}>Dashboards and sign-in</option></select></td>
          <td><input type="checkbox" data-w="whole"${w.whole ? " checked" : ""}></td><td><button class="btn alt" data-wd-del>Remove</button></td></tr>`).join("")}</tbody></table>
        <div class="row" style="margin-top:8px"><button class="btn alt" data-wd-add>Add a row</button><button class="btn" data-wd-save>Save</button></div>
        <p class="muted" style="font-size:14px">Exact capital letters are matched. Words inside links' addresses, scripts and pictures are not changed.</p></div>`;
    publishCounts();
  }
  async function onWords(e) {
    const b = e.target.closest("button");
    if (!b) return;
    const root = $("#sec-words");
    if (b.hasAttribute("data-wd-add")) {
      $("#wd tbody", root).insertAdjacentHTML("beforeend", `<tr><td><input data-w="from"></td><td><input data-w="to"></td><td><select data-w="where"><option value="both">Everywhere</option><option value="site">Website pages</option><option value="apps">Dashboards and sign-in</option></select></td><td><input type="checkbox" data-w="whole"></td><td><button class="btn alt" data-wd-del>Remove</button></td></tr>`);
    } else if (b.hasAttribute("data-wd-del")) {
      b.closest("tr").remove();
    } else if (b.hasAttribute("data-wd-save")) {
      const rows = $$("#wd tbody tr", root).map((tr) => ({ from: $("[data-w=from]", tr).value, to: $("[data-w=to]", tr).value, where: $("[data-w=where]", tr).value, whole: $("[data-w=whole]", tr).checked })).filter((r) => r.from.trim());
      try {
        await A.act("site_setting_save", { key: "words", value: rows }, "Saved as a draft");
        await loadState();
        drawWords();
      } catch { /* shown */ }
    }
  }

  FBA.sections.website = { open: openWebsite };
  FBA.sections.look = { open: async () => { await loadState(); await drawLook(); $("#sec-look").addEventListener("click", onLook); FBA.sections.look.loaded = true; } };
  FBA.sections.words = { open: async () => { await loadState(); drawWords(); $("#sec-words").addEventListener("click", onWords); FBA.sections.words.loaded = true; } };
  FBA.loadSiteState = loadState;
})();
