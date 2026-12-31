// Flairbary check-and-fix page: copies sorted from a scan, the few that need a look, and one tap to move a page.
(() => {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const hash = new URLSearchParams(location.hash.slice(1));
  const TOKEN = hash.get("t") || "";
  const API = `${(hash.get("api") || "").replace(/\/$/, "")}/scan`;
  let D = null; // review data
  let changed = false;

  async function call(action, body = {}) {
    const res = await fetch(API, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ t: TOKEN, action, ...body }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error || `HTTP ${res.status}`);
    return j;
  }
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  function toast(text) {
    const t = document.createElement("div");
    t.className = "toast";
    t.textContent = text;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 2200);
  }
  function fail(msg) {
    $("#main").innerHTML = `<div class="err">${esc(msg)}</div>`;
    $("#bar").hidden = true;
  }

  const WHY = {
    no_first_page: "These pages came before any front page, so we cannot tell whose they are.",
    unreadable: "The name and roll number at the top could not be read.",
    unsure: "The roll number was not clear enough to be sure.",
    name_mismatch: "The roll number belongs to one student, but the name looks like another student's.",
    roll_not_in_class: "This roll number is not in the class list, but the name matches a student.",
    duplicate: "This student already has a copy in this scan. Is this a supplement sheet, or someone else's copy?",
  };
  const student = (id) => D.roster.find((r) => r.id === id);
  const pageOf = (seq) => D.pages.find((p) => p.seq === seq);
  const rollNum = (r) => {
    const n = parseInt(String(r).replace(/\D/g, ""), 10);
    return Number.isNaN(n) ? 1e9 : n;
  };

  function thumbs(seqs) {
    return `<div class="row">${
      seqs.map((s) => {
        const p = pageOf(s);
        return `<button class="pg${p?.first_page ? " first" : ""}" data-seq="${s}" aria-label="Page ${s}"><img loading="lazy" alt="" src="${
          esc(p?.thumb || "")
        }"><span>Page ${s}</span></button>`;
      }).join("")
    }</div>`;
  }

  function render() {
    const s = D.sort;
    $("#label").textContent = D.label;
    const pages = D.pages.filter((p) => !p.removed && !p.not_page).length;
    $("#stats").innerHTML = [
      `<span class="stat"><b>${pages}</b>pages</span>`,
      `<span class="stat"><b>${s.copies.length}</b>copies</span>`,
      s.doubts.length ? `<span class="stat warn"><b>${s.doubts.length}</b>need a look</span>` : "",
      s.missing.length ? `<span class="stat"><b>${s.missing.length}</b>no copy</span>` : "",
    ].join("");
    let h = "";
    if (s.doubts.length) {
      h += `<h2>Needs a look <small>tap the right student; tap a page to move just that page</small></h2>`;
      for (const d of s.doubts) {
        const sug = d.suggestion ? student(d.suggestion) : null;
        const said = d.read_roll || d.read_name
          ? `Top of the page says: ${d.read_roll ? `roll ${esc(d.read_roll)}` : ""}${d.read_roll && d.read_name ? " · " : ""}${esc(d.read_name || "")}`
          : "Nothing readable at the top.";
        h += `<div class="card doubt" data-seqs="${d.seqs.join(",")}">
          <p class="why">${esc(WHY[d.reason] || "We could not place these pages for certain.")}</p>
          <p class="said">${said} · ${d.seqs.length} ${d.seqs.length === 1 ? "page" : "pages"}</p>
          ${thumbs(d.seqs)}
          <div class="acts">
            ${sug ? `<button class="btn sug" data-act="assign" data-student="${sug.id}">It's roll ${esc(sug.roll)}${sug.name ? ` · ${esc(sug.name)}` : ""}</button>` : ""}
            <button class="btn alt" data-act="choose">Choose the student</button>
            <button class="btn alt" data-act="remove">Not an answer page</button>
          </div></div>`;
      }
    }
    if (s.missing.length) {
      h += `<h2>No copy found <small>absent, or a copy not scanned yet</small></h2><div class="chips">${
        s.missing.sort((a, b) => rollNum(a.roll) - rollNum(b.roll)).map((m) =>
          `<span class="chip">Roll ${esc(m.roll)}${m.name ? ` · ${esc(m.name)}` : ""}</span>`
        ).join("")
      }</div>`;
    }
    if (s.pending.length) {
      h += `<h2>Still being read <small>${s.pending.length} pages</small></h2><p class="empty">These pages are still on their way. This page updates by itself.</p>`;
    }
    h += `<h2>Copies <small>${s.copies.length}, in the order they were scanned</small></h2>`;
    if (!s.copies.length) h += `<p class="empty">No copies yet.</p>`;
    for (const c of s.copies) {
      const sent = c.seqs.every((q) => pageOf(q)?.in_copy);
      h += `<div class="card copy" data-seqs="${c.seqs.join(",")}">
        <div class="who"><b>Roll ${esc(c.roll ?? "?")}</b><span>${esc(c.name || "")}</span>
        ${c.new_student ? `<span class="tag new">new student</span>` : ""}
        ${sent ? `<span class="tag">sent for marking</span>` : `<span class="tag new">waiting</span>`}</div>
        ${thumbs(c.seqs)}</div>`;
    }
    if (s.dropped.length) {
      h += `<h2>Left out <small>photos that did not look like answer pages</small></h2>
        <div class="card" data-seqs="${s.dropped.join(",")}">${thumbs(s.dropped)}
        <p class="note">Tap a photo to bring it back if it is an answer page.</p></div>`;
    }
    $("#main").innerHTML = h;
    $("#bar").hidden = false;
    const waiting = s.copies.filter((c) => !c.seqs.every((q) => pageOf(q)?.in_copy)).length;
    $("#send").disabled = !changed && !waiting;
    $("#barText").textContent = s.doubts.length
      ? `${s.doubts.length} still ${s.doubts.length === 1 ? "needs" : "need"} a look. You can send the rest now.`
      : (changed || waiting ? "All placed. Send your changes for marking." : "Everything is sorted and sent for marking.");
    follow();
  }

  // While the scan is still being sorted or pages are still being read, the page updates by itself every few seconds
  // (not while a page is open full size, or the tab is hidden).
  let followTimer = null;
  function follow() {
    clearTimeout(followTimer);
    if (D.status === "sorted" && !D.sort.pending.length) return;
    followTimer = setTimeout(async () => {
      if (document.hidden || document.querySelector(".shade")) return follow();
      try {
        D = await call("review");
        render();
      } catch {
        follow();
      }
    }, 6000);
  }

  async function assign(seqs, body, msg) {
    try {
      D = await call("assign", { seqs, ...body });
      changed = true;
      render();
      if (msg) toast(msg);
    } catch (e) {
      toast(e.message === "expired" ? "This link has expired." : e.message);
    }
  }

  // ---------- sheets ----------
  function closeSheet() {
    document.querySelector(".shade")?.remove();
  }
  function openSheet(html) {
    closeSheet();
    const shade = document.createElement("div");
    shade.className = "shade";
    shade.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${html}</div>`;
    shade.addEventListener("click", (e) => e.target === shade && closeSheet());
    document.body.appendChild(shade);
    return shade.querySelector(".sheet");
  }
  function chooser(seqs, title, suggestion, after) {
    const roster = [...D.roster].sort((a, b) => rollNum(a.roll) - rollNum(b.roll));
    const el = openSheet(`<h3>${esc(title)}</h3>
      <input class="search" type="search" placeholder="Search roll number or name" aria-label="Search roll number or name">
      <div class="list"></div>
      <p class="note">Not in the list? Add the student:</p>
      <div class="newst"><input placeholder="Roll" aria-label="Roll number" inputmode="text"><input placeholder="Name (optional)" aria-label="Name">
      <button class="btn">Add</button></div>
      <button class="btn alt" data-close>Cancel</button>`);
    const list = el.querySelector(".list");
    const draw = (q = "") => {
      const k = q.trim().toLowerCase();
      list.innerHTML = roster
        .filter((r) => !k || String(r.roll).toLowerCase().includes(k) || (r.name || "").toLowerCase().includes(k))
        .map((r) =>
          `<button data-id="${r.id}" class="${r.id === suggestion ? "sug" : ""}"><b>${esc(r.roll)}</b> ${esc(r.name || "")}</button>`
        ).join("") || `<p class="note">No student matches.</p>`;
    };
    draw();
    el.querySelector(".search").addEventListener("input", (e) => draw(e.target.value));
    list.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-id]");
      if (!b) return;
      const r = student(b.dataset.id);
      closeSheet();
      assign(seqs, { student_id: r.id }, `Moved to roll ${r.roll}`).then(() => after && after());
    });
    const [roll, name] = el.querySelectorAll(".newst input");
    el.querySelector(".newst .btn").addEventListener("click", () => {
      if (!roll.value.trim()) return roll.focus();
      closeSheet();
      assign(seqs, { roll: roll.value.trim(), name: name.value.trim() }, `Added roll ${roll.value.trim()}`)
        .then(() => after && after());
    });
    el.querySelector("[data-close]").addEventListener("click", () => (after ? after(true) : closeSheet()));
  }
  // One page at a time, in the order they were scanned: swipe (or ‹ ›, or the arrow keys) to the next or previous
  // page without closing; move or remove it right here.
  const fulls = new Map(); // seq -> full-size image link
  async function fullOf(seq) {
    if (!fulls.has(seq)) fulls.set(seq, call("full", { seq }).then((r) => r.url).catch(() => null));
    return await fulls.get(seq);
  }
  function order() {
    return D.pages.filter((p) => p.uploaded !== false).map((p) => p.seq).sort((a, b) => a - b);
  }
  function pageSheet(seq) {
    const el = openSheet(`<div class="pgnav"><button class="nav prev" aria-label="Previous page">‹</button><h3 class="pgtitle"></h3><button class="nav next" aria-label="Next page">›</button></div>
      <div class="swipe"><img class="big" alt=""></div><p class="pos"></p><div class="acts"></div>`);
    let cur = seq;
    const show = (s) => {
      const list = order();
      if (!list.includes(s)) return;
      cur = s;
      const i = list.indexOf(s);
      const p = pageOf(s);
      const owner = p?.student_id ? student(p.student_id) : null;
      const dropped = D.sort.dropped.includes(s) || p?.removed;
      el.querySelector(".pgtitle").textContent = `Page ${s}${owner ? ` · roll ${owner.roll}` : dropped ? " · left out" : ""}`;
      const img = el.querySelector(".big");
      img.alt = `Page ${s}`;
      img.src = p?.thumb || "";
      fullOf(s).then((u) => { if (u && cur === s) img.src = u; });
      // The neighbours load in the background, so the next swipe is instant.
      [list[i - 1], list[i + 1]].filter((x) => x != null).forEach((x) => fullOf(x));
      el.querySelector(".pos").textContent = `${i + 1} of ${list.length} · swipe for the next page`;
      el.querySelector(".prev").disabled = i === 0;
      el.querySelector(".next").disabled = i === list.length - 1;
      el.querySelector(".acts").innerHTML = `${dropped ? `<button class="btn" data-a="restore">Bring back</button>` : `<button class="btn" data-a="move">Move to another student</button><button class="btn alt" data-a="remove">Remove this page</button>`}
        <button class="btn alt" data-close>Close</button>`;
    };
    const step = (d) => {
      const list = order();
      const n = list[list.indexOf(cur) + d];
      if (n != null) show(n);
    };
    el.querySelector(".prev").addEventListener("click", () => step(-1));
    el.querySelector(".next").addEventListener("click", () => step(1));
    el.querySelector(".acts").addEventListener("click", async (e) => {
      const a = e.target.closest("button")?.dataset;
      if (!a) return;
      if (a.close !== undefined) return closeSheet();
      // After moving, back to the pages: the next one (or the same one if cancelled).
      if (a.a === "move") {
        const s = cur, list = order();
        const next = list[list.indexOf(s) + 1];
        return chooser([s], `Whose page is page ${s}?`, null, (cancelled) => pageSheet(cancelled || next == null ? s : next));
      }
      if (a.a === "remove" || a.a === "restore") {
        const s = cur;
        await assign([s], a.a === "remove" ? { remove: true } : { restore: true }, a.a === "remove" ? "Page removed" : "Page brought back");
        // Stay on the sheet, on the next page, so the teacher can keep going.
        if (!document.querySelector(".shade")) pageSheet(s);
        if (a.a === "remove") step(1);
        else show(s);
      }
    });
    // Swipe: a mostly sideways drag of 40 px or more.
    let x0 = null, y0 = null;
    const sw = el.querySelector(".swipe");
    sw.addEventListener("touchstart", (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
    sw.addEventListener("touchend", (e) => {
      if (x0 == null) return;
      const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
      x0 = null;
      if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
    });
    const keys = (e) => {
      if (!document.body.contains(el)) return document.removeEventListener("keydown", keys);
      if (e.key === "ArrowRight") step(1);
      else if (e.key === "ArrowLeft") step(-1);
      else if (e.key === "Escape") closeSheet();
    };
    document.addEventListener("keydown", keys);
    show(seq);
  }

  $("#main").addEventListener("click", (e) => {
    const pg = e.target.closest(".pg");
    if (pg) return pageSheet(Number(pg.dataset.seq));
    const b = e.target.closest("button[data-act]");
    if (!b) return;
    const seqs = b.closest("[data-seqs]").dataset.seqs.split(",").map(Number);
    if (b.dataset.act === "assign") {
      const r = student(b.dataset.student);
      assign(seqs, { student_id: r.id }, `Placed with roll ${r.roll}`);
    } else if (b.dataset.act === "choose") {
      const d = D.sort.doubts.find((x) => x.seqs[0] === seqs[0]);
      chooser(seqs, `Whose ${seqs.length === 1 ? "page is this" : "pages are these"}?`, d?.suggestion);
    } else if (b.dataset.act === "remove") assign(seqs, { remove: true }, "Removed");
  });
  $("#send").addEventListener("click", async () => {
    $("#send").disabled = true;
    try {
      await call("send");
      changed = false;
      $("#barText").textContent = "Sent. Copies are being marked; reports go out as usual.";
      toast("Sent for marking");
      setTimeout(load, 4000);
    } catch (e) {
      $("#send").disabled = false;
      toast(e.message);
    }
  });

  async function load() {
    if (!/^[0-9a-f]{48}$/.test(TOKEN) || !hash.get("api")) return fail("This link is not complete. Open it again from where you got it.");
    try {
      D = await call("review");
      render();
    } catch (e) {
      fail(
        e.message === "expired"
          ? "This check-and-fix link has expired. Open a new one from your class page, or correct marks on WhatsApp with “fix”."
          : "Could not load. Check the internet and refresh the page.",
      );
    }
  }
  load();
})();
