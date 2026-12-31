// Flairbary app, teacher views: Today, Papers (upload, marking scheme, scan, results, question analysis),
// Students, Planner (lesson plans, chapters taught, tests), Plan, Settings.
(() => {
  "use strict";
  const FB = window.FB;
  const { $, $$, esc, api, act, toast, icon, chart, col, tcol, n, tint, dt, plural, subjectName } = FB;
  const T = { home: null, info: null, results: {}, poll: null };
  const plan = () => (FB.me.teacher && FB.me.teacher.plan) || { kind: "free" };
  const pro = () => ["pro", "trial", "institution"].includes(plan().kind);
  const school = () => plan().kind === "institution";
  const WA = "919820543299";
  const waLink = (text) => `https://wa.me/${WA}?text=${encodeURIComponent(text)}`;
  // The class being worked on: a tuition batch's name, a school division's standard, or the class's standards.
  const stdLabel = (t) => (t.batch_name && (t.batches || []).length > 1 ? t.batch_name : t.standard ? `Std ${t.standard}` : (t.standards || []).length ? `Std ${t.standards.join(", ")}` : "");
  /** The classes a teacher can switch between: tuition batches or school divisions (only when there are 2 or more). */
  const classesOf = (t) => (t.institution ? (t.divisions || []).map((d) => ({ id: d.id, label: d.label, key: "division_id", on: d.id === t.division_id }))
    : (t.batches || []).map((b) => ({ id: b.id, label: b.name, key: "batch_id", on: b.id === t.batch_id })));
  function switcher(t, cls = "") {
    const list = classesOf(t);
    if (list.length < 2) return "";
    return `<label class="cls-switch ${cls}"><span class="sr-only">Class you're working on</span><select data-cls-switch aria-label="Class you're working on">${list.map((c) => `<option value="${esc(c.key)}:${esc(c.id)}"${c.on ? " selected" : ""}>${esc(c.label)}</option>`).join("")}</select></label>`;
  }
  // Switching class reloads the page for the new class (every page follows it: Today, Papers, Students, Planner).
  document.addEventListener("change", async (e) => {
    const sel = e.target.closest("[data-cls-switch]");
    if (!sel) return;
    const [key, id] = sel.value.split(":");
    sel.disabled = true;
    if (await act("t_class_switch", { [key]: id })) {
      FB.me = await api("me");
      T.home = null; T.info = null; T.results = {};
      FB.refreshNav();
      window.dispatchEvent(new HashChangeEvent("hashchange"));
      toast(`Now working on ${sel.options[sel.selectedIndex].textContent}`);
    }
    sel.disabled = false;
  });

  function stopPoll() { if (T.poll) { clearInterval(T.poll); T.poll = null; } }
  // Live updates: the count beside Papers follows the copies waiting for a check, on any page; and the page isn't
  // drawn again while the questions are being edited.
  FB.liveCounts = (r) => {
    if (FB.role !== "teacher" || r.to_confirm == null) return;
    // Opened straight from a WhatsApp link: the count comes from here until Today is opened.
    if (!T.home) T.home = { to_confirm: null };
    if (T.home.to_confirm === r.to_confirm) return;
    T.home.to_confirm = r.to_confirm;
    FB.refreshNav();
  };
  FB.busy = () => Boolean(T.dirty);
  window.addEventListener("hashchange", stopPoll);

  async function loadInfo() { T.info = await api("info"); return T.info; }

  /** A Teacher Pro preview panel in place of a chart. */
  function lockPanel(title, text) {
    return `<div class="empty" style="padding:26px 12px"><span class="chip mango">${icon("lock", ' style="width:14px;height:14px"')} Teacher Pro</span>
      <h3 style="margin-top:10px">${esc(title)}</h3><p>${esc(text)}</p><a class="btn ghost small" href="#/plan">See Teacher Pro</a></div>`;
  }

  // ---------- opening the scanner ----------
  async function openScanner(paperId) {
    // The scanner opens in a new tab; the tab is opened straight away so phones don't block it.
    let win = null;
    let info = T.info;
    if (!info) {
      win = window.open("", "_blank");
      info = await loadInfo().catch(() => null);
      if (!info) { if (win) win.close(); toast("Flairbary didn't answer. Please try again.", true); return; }
    }
    const stop = (msg, hash) => { if (win) win.close(); toast(msg, true); if (hash) FB.go(hash); };
    if (!info.students.length) {
      return school() ? stop("This division has no roll list yet. Ask the office to add it.")
        : stop("Add your roll list first, so the scanner knows the roll numbers.", "#/students/add");
    }
    const p = info.papers.find((x) => x.id === paperId) || info.papers[0];
    if (!p) return stop("Add the question paper first, so copies can be marked.", "#/papers/new");
    if (p.scheme && !p.scheme_approved && !confirm("The questions and marks aren't approved yet. Scan anyway? Copies are checked with them as Flairbary read them; if you change a mark later, the copies can be checked again in one tap.")) {
      if (win) win.close();
      return;
    }
    if (!win) win = window.open("", "_blank");
    const r = await act("scan_start", { paper_id: p.id });
    if (!r) { if (win) win.close(); return; }
    if (win) win.location.href = r.link; else location.href = r.link;
    toast(`Scanner opened for ${r.label}. You can send its link to a helper.`);
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-scan]");
    if (b && FB.role === "teacher") { e.preventDefault(); openScanner(b.dataset.scan || null); }
  });
  const scanBtn = (paperId = "") => `<button class="btn scan" data-scan="${esc(paperId)}">${icon("camera")}Scan copies</button>`;

  // ---------- Today ----------
  async function today(view) {
    const h = await api("t_home");
    T.home = h;
    FB.me.teacher = { ...FB.me.teacher, ...h.class };
    FB.refreshNav();
    const c = h.class;
    // School, college or class staff: access first, then their 2 subjects.
    if (h.staff_gate) return staffGate(view, c);
    if (c.staff && c.staff.active && !c.staff.subjects.length) return chooseSubjectsView(view, c);
    const first = (c.teacher_name || FB.me.name || "").split(" ")[0];
    FB.head(`${FB.greet()}${first ? `, ${first}` : ""}`, [c.class_name, stdLabel(c), FB.BOARDS[c.board]].filter(Boolean).map(esc).join(" · "), scanBtn());

    const s = h.steps;
    const latestPaper = h.papers[0];
    const stepDefs = [
      { done: s.roll_list > 0, title: "Roll list", text: s.roll_list ? `${plural(s.roll_list, "student")} added` : school() ? "Your school adds the roll list" : "Type the roll numbers, or a range like 1-40", btn: school() ? "" : `<a class="btn small" href="#/students/add">Add students</a>` },
      { done: s.papers > 0, title: "Question paper", text: s.papers ? `${plural(s.papers, "paper")} added` : "Photograph the paper, and the answer key if you have it", btn: `<a class="btn small" href="#/papers/new">Upload paper</a>` },
      { done: s.scheme_approved, title: "Questions and marks", text: s.scheme_approved ? "Approved" : s.papers ? "Check what Flairbary read, then approve" : "Comes after the paper", btn: s.papers ? `<a class="btn small" href="#/papers/${esc(latestPaper ? latestPaper.id : "")}/scheme">Check questions</a>` : "" },
      { done: s.scanned, title: "Scan the copies", text: s.scanned ? "Copies are coming in" : s.roll_list && s.papers ? "Turn the pages under your phone" : "Needs the roll list and the paper first", btn: s.roll_list && s.papers ? `<button class="btn small scan" data-scan="">Open scanner</button>` : "" },
    ];
    const nextIdx = stepDefs.findIndex((x) => !x.done);
    const track = nextIdx === -1 ? "" : `<div class="track" aria-label="Getting your class ready">${stepDefs.map((x, i) => `<div class="st${x.done ? " done" : ""}${i === nextIdx ? " next" : ""}">
      <span class="n">${x.done ? icon("check", ' style="width:16px;height:16px"') : i + 1}</span><b>${x.title}</b><p>${x.text}</p>${!x.done && i === nextIdx ? x.btn : ""}</div>`).join("")}</div>`;

    const L = h.latest;
    const bandsOf = (dots) => [
      ["75% and above", dots.filter((d) => d.pct >= 75).length, "#077b90"],
      ["50–74%", dots.filter((d) => d.pct >= 50 && d.pct < 75).length, "#1cc6d8"],
      ["35–49%", dots.filter((d) => d.pct >= 35 && d.pct < 50).length, "#f0a12a"],
      ["below 35%", dots.filter((d) => d.pct < 35).length, "#de3b3b"],
    ];
    const pulse = L
      ? `<section class="sheet"><header><h2>${esc(subjectName(L.subject))} test · ${esc(dt(L.created_at))}</h2><span class="side-note">${plural(L.dots.length, "copy", "copies")} marked · tap a dot to open the student</span></header>
          <div class="pulse">${FB.redmark(L.average_pct, "class average")}<div><div id="strip"></div>
          <div class="bands">${bandsOf(L.dots).map(([k, n, c]) => `<span><i style="background:${c}"></i><b>${n}</b> ${k}</span>`).join("")}
          <a href="#/papers/${esc(L.id)}" style="margin-left:auto">Open the result sheet</a></div></div></div></section>`
      : `<section class="sheet empty"><h3>Your class's results will appear here</h3><p>After the first copies are marked you'll see every student on one line, from lowest to highest, with the class average.</p></section>`;

    const p = c.plan;
    const usedPct = p.copies_allowed ? Math.round((p.copies_used / p.copies_allowed) * 100) : 0;
    const ledger = `<div class="ledger">
      <div><div class="v">${n(p.copies_used)}<small> / ${n(p.copies_allowed)}</small></div><div class="k">copies this month${(c.batches || []).length > 1 ? ", all your classes" : ""}${p.kind === "free" ? ", checked within 24 hours" : ""}</div>
        <div class="meter${usedPct >= 100 ? " full" : usedPct >= 80 ? " warn" : ""}"><i style="width:${Math.min(100, usedPct)}%"></i></div></div>
      <div class="${h.to_confirm ? "red" : ""}"><a href="${h.to_check && h.to_check.length ? `#/check/${esc(h.to_check[0].copy_id)}` : "#/papers"}"><div class="v">${h.to_confirm}</div><div class="k">${h.to_confirm === 1 ? "copy waits" : "copies wait"} for your check</div></a></div>
      <div><div class="v">${h.checking}</div><div class="k">${h.checking === 1 ? "copy is" : "copies are"} being checked now</div></div>
      ${h.roster
        ? `<div class="${h.needs_help.length ? "red" : ""}"><a href="#/students/low"><div class="v">${h.needs_help.length}<small> / ${h.roster}</small></div><div class="k">students below 35% on their last test</div></a></div>`
        : `<div><div class="v">–</div><div class="k">students below 35%: add the roll list first</div></div>`}
    </div>`;

    const trendBox = pro()
      ? `<div id="trend" data-label="Class average by week"></div>`
      : lockPanel("Your class over the weeks", "See the class average week by week, and whether re-teaching worked.");
    const topicBox = !h.topics.length
      ? `<p class="muted">Topics appear when your marking schemes have topics, after the first marked copies.</p>`
      : pro()
        ? `${chart.hbars([...h.topics].sort((a, b) => a.score_pct - b.score_pct).map((t) => ({ label: t.topic, key: t.topic, pct: t.score_pct, tip: `<b>${esc(t.topic)}</b><br><span>class scored ${t.score_pct}% · ${t.marks_lost} marks lost over ${plural(t.questions, "question")}</span>` })), { onPickAttr: "data-topic" })}
           <p class="faint" style="margin:12px 0 0;font-size:13.5px">Tap a topic to plan a lesson on it.</p>`
        : lockPanel("Where your class lost marks", "Every topic, ranked by the marks the class lost on it, from your own marking schemes.");
    const help = h.needs_help.length
      ? `<div class="people">${[...h.needs_help].sort((a, b) => a.pct - b.pct).slice(0, 6).map((x) => `<button data-student="${esc(x.id || "")}"><span class="roll">${esc(x.roll)}</span><span>${esc(x.name || `Roll ${x.roll}`)}</span><span class="pct red num">${x.pct}%</span></button>`).join("")}</div>
         ${h.needs_help.length > 6 ? `<p style="margin:10px 0 0"><a href="#/students/low">See all ${h.needs_help.length}</a></p>` : ""}`
      : `<p class="muted">${h.students.length ? "Nobody is below 35% on their last test." : "Students appear here after their copies are marked."}</p>`;
    const tests = h.tests.length
      ? `<div class="people">${h.tests.map((x) => `<a href="#/planner"><span class="roll" style="font-size:12px;line-height:1.1;text-align:center">${esc(dt(x.test_on, { day: "numeric" }))}<br>${esc(dt(x.test_on, { month: "short" }))}</span><span><b>${esc(subjectName(x.subject_key))}</b>${x.standard ? ` <small class="muted">· Std ${esc(x.standard)}</small>` : ""}<br><small class="muted">${esc((x.chapters || []).join(", ") || "Chapters not added")}</small></span><span class="faint">${esc(dt(x.test_on, { weekday: "short" }))}</span></a>`).join("")}</div>`
      : `<p class="muted">No test logged. Logging the next test lets Flairbary send parents the right practice questions before it.</p><a class="btn ghost small" href="#/planner">Log a test</a>`;

    // Copies with answers Flairbary wasn't sure about: each opens with the answer page beside its marks.
    const qs = (list) => list.map((q) => `Q${String(q).replace(/^q\.?\s*/i, "")}`).join(", ");
    const waitBox = h.to_check && h.to_check.length
      ? `<section class="sheet attn" style="margin-bottom:18px"><header><h2>Waiting for your check</h2><span class="side-note">answers Flairbary wasn't sure about</span></header>
          <div class="waitlist">${h.to_check.map((x) => `<a href="#/check/${esc(x.copy_id)}"><span class="roll">${esc(x.roll)}</span>
            <span><b>${esc(x.name || `Roll ${x.roll}`)}</b><br><small class="muted">${esc(subjectName(x.subject))} test${x.date ? ` of ${esc(dt(x.date))}` : ""} · ${esc(qs(x.questions))}</small></span><span class="btn small">Check</span></a>`).join("")}</div>
          ${h.to_confirm > h.to_check.length ? `<p class="muted" style="margin:10px 0 0">${plural(h.to_confirm - h.to_check.length, "more copy", "more copies")} after these: each check opens the next.</p>` : ""}</section>`
      : "";
    view.innerHTML = `${track}${waitBox}${pulse}${ledger}
      <div class="grid g-2"><section class="sheet"><header><h2>Class average by week</h2><span class="side-note">last 4 months</span></header>${trendBox}</section>
        <section class="sheet"><header><h2>Where marks were lost</h2><span class="side-note">score by topic</span></header>${topicBox}</section></div>
      <div class="grid g-2e" style="margin-top:18px"><section class="sheet"><header><h2>Students who need help</h2><span class="side-note">below 35% on the last test</span></header>${help}</section>
        <section class="sheet"><header><h2>Tests coming up</h2></header>${tests}</section></div>`;

    if (L) chart.strip($("#strip"), L.dots, { avg: L.average_pct, animate: !FB.soft, onPick: (d) => d.student_id && studentDrawer(d.student_id) });
    if (pro() && $("#trend")) {
      chart.line($("#trend"), h.trend.map((w) => ({ label: dt(w.week), y: w.average_pct, tip: `<b>${w.average_pct}%</b> week of ${esc(dt(w.week))}<br><span>${plural(w.copies, "copy", "copies")}</span>` })));
    }
    view.addEventListener("click", (e) => {
      const st = e.target.closest("[data-student]");
      if (st && st.dataset.student) studentDrawer(st.dataset.student);
      const tp = e.target.closest("[data-topic]");
      if (tp) FB.go(`#/planner/${encodeURIComponent(tp.dataset.topic)}`);
    });
    view.addEventListener("keydown", (e) => {
      const tp = e.target.closest("[data-topic]");
      if (tp && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); FB.go(`#/planner/${encodeURIComponent(tp.dataset.topic)}`); }
    });
    FB.tips(view);
  }

  // ---------- Papers ----------
  async function papers(view, params) {
    stopPoll();
    stopPoll();
    T.dirty = false;
    const info = await loadInfo();
    // Keep the "to check" count beside Papers in step with what's on this page.
    if (T.home) { T.home.to_confirm = info.papers.reduce((n, x) => n + (x.copies.to_confirm || 0), 0); FB.refreshNav(); }
    const id = params[0];
    const tab = params[1] || "";
    FB.head("Papers", `${plural(info.papers.length, "question paper")} · ${plural(info.students.length, "student")} on the roll list`,
      `<a class="btn ghost" href="#/papers/new">${icon("plus")}New paper</a>${scanBtn(id && id !== "new" ? id : "")}`);
    const sel = id === "new" ? null : info.papers.find((p) => p.id === id) || (id ? null : info.papers[0]);
    const list = `<div class="plist" aria-label="Question papers">${info.papers.map((p) => `<button data-paper="${p.id}" aria-current="${sel && sel.id === p.id}">
        <b>${esc(subjectName(p.subject))}</b><span class="line2"><small>${esc(dt(p.created_at, { day: "numeric", month: "short", year: "numeric" }))}</small>${statusChip(p)}</span></button>`).join("")}
      <button data-paper="new" aria-current="${id === "new" || !info.papers.length}"><b>${icon("plus", ' style="width:16px;height:16px;vertical-align:-3px"')} New paper</b><small>Photos, a PDF or a Word file</small></button></div>`;
    view.innerHTML = info.papers.length ? `<div class="split">${list}<div id="pane"></div></div>` : `<div id="pane"></div>`;
    (view.querySelector(".plist") || document.createElement("div")).addEventListener("click", (e) => {
      const b = e.target.closest("[data-paper]");
      if (b) FB.go(`#/papers/${b.dataset.paper}`);
    });
    const pane = $("#pane");
    if (!sel) return newPaper(pane, info);
    // The page follows papers, pages, keys, scans and marks as they come in (app.js, live updates).
    await paperPane(pane, sel, tab, info);
  }
  function statusChip(p) {
    if (!p.scheme) return `<span class="chip">Reading…</span>`;
    if (!p.scheme_approved) return `<span class="chip mango">Approve marks</span>`;
    if (p.copies.to_confirm) return `<span class="chip red">${p.copies.to_confirm} to check</span>`;
    if (p.copies.checking) return `<span class="chip">${p.copies.checking} checking</span>`;
    if (p.copies.to_send) return `<span class="chip mango">${p.copies.to_send} to send</span>`;
    return p.copies.all ? `<span class="chip ok">${p.copies.done} marked</span>` : `<span class="chip">No copies yet</span>`;
  }

  function newPaper(pane, info) {
    const opts = Object.entries(FB.SUBJECTS).map(([k, v]) => `<option value="${k}">${v}</option>`).join("");
    pane.innerHTML = `<section class="sheet"><div class="ph"><div class="grow"><h2>Add a question paper</h2>
      <p class="muted" style="margin:4px 0 0">Flairbary reads the paper and suggests the marks for each question. You check them, then scan the copies.</p></div></div>
      ${!info.students.length && !school() ? `<div class="notice"><p>Tip: add your roll list too, so the scanner can sort copies by roll number.</p><a class="btn small ghost" href="#/students/add">Add students</a></div>` : ""}
      <div class="form" style="max-width:620px">
        <div class="row2"><label class="field">Subject<select id="np-subject">${opts}<option value="other">Another subject…</option></select></label>
          <label class="field" id="np-other-w" hidden>Subject name<input id="np-other" maxlength="40" placeholder="Economics"></label></div>
        <div class="drop-zone"><label class="field">Question paper <small>photos (1 to 12, in order), or a PDF or Word file</small><input id="np-q" type="file" accept="${PAPER_ACCEPT}" multiple></label></div>
        <div class="drop-zone"><label class="field">Answer key or model answers <small>optional; photos, a PDF or a Word file. Marking follows it closely</small><input id="np-k" type="file" accept="${PAPER_ACCEPT}" multiple></label></div>
        <div class="progress" id="np-bar" hidden><i></i></div>
        <div><button class="btn" id="np-go">${icon("upload")}Upload the paper</button></div>
      </div></section>`;
    $("#np-subject").addEventListener("change", (e) => ($("#np-other-w").hidden = e.target.value !== "other"));
    $("#np-go").addEventListener("click", async (e) => {
      const q = [...$("#np-q").files];
      const k = [...$("#np-k").files];
      if (!q.length) return toast("Choose the question paper: photos, a PDF or a Word file.", true);
      if (q.length > 12 || k.length > 12) return toast("Up to 12 files each.", true);
      let qKinds, kKinds;
      try { qKinds = q.map(kindOfFile); kKinds = k.map(kindOfFile); } catch (err) { return toast(err.message, true); }
      const v = $("#np-subject").value;
      const subject = v === "other" ? $("#np-other").value.trim() : v;
      if (!subject) return toast("Type the subject name.", true);
      const btn = e.currentTarget;
      btn.disabled = true;
      const bar = $("#np-bar");
      bar.hidden = false;
      let r = null;
      try {
        r = await api("paper_new", { subject, question_files: qKinds, key_files: kKinds });
        await uploadAll([...q, ...k], [...qKinds, ...kKinds], [...r.question_urls, ...r.key_urls], bar);
        await api("paper_ready", { paper_id: r.paper_id });
        toast("Paper uploaded. Reading it now; this takes about a minute.");
        FB.go(`#/papers/${r.paper_id}/scheme`);
      } catch (err) {
        // A paper whose photos didn't all upload would wait for ever: take it away, so the teacher simply tries again.
        if (r) await api("paper_remove", { paper_id: r.paper_id }).catch(() => null);
        if (err.message !== "signin") toast(err.message, true);
        btn.disabled = false;
        bar.hidden = true;
        $("i", bar).style.width = "0";
      }
    });
  }
  async function shrink(file) {
    let bmp;
    try { bmp = await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { throw new Error(`Couldn't open ${file.name}. Use JPG or PNG photos.`); }
    const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    const g = c.getContext("2d");
    // White under see-through parts (a PNG logo), which JPEG would otherwise turn black.
    g.fillStyle = "#fff";
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.85));
  }
  async function put(url, blob, type = "image/jpeg") {
    const r = await fetch(url, { method: "PUT", headers: { "content-type": type, "x-upsert": "true" }, body: blob });
    if (!r.ok) throw new Error("A file didn't upload. Check your internet and try again.");
  }
  // Question papers and answer keys: photos (made smaller here), PDFs and Word files, as sent on WhatsApp.
  const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  const PAPER_ACCEPT = `image/*,application/pdf,.pdf,.docx,${DOCX}`;
  function kindOfFile(f) {
    const name = (f.name || "").toLowerCase();
    if (f.type === "application/pdf" || name.endsWith(".pdf")) {
      if (f.size > 15e6) throw new Error(`${f.name} is larger than 15 MB. Send a smaller PDF or photos.`);
      return "pdf";
    }
    if (f.type === DOCX || name.endsWith(".docx")) {
      if (f.size > 15e6) throw new Error(`${f.name} is larger than 15 MB.`);
      return "docx";
    }
    if (name.endsWith(".doc")) throw new Error(`${f.name} is an old Word file. Save it as .docx or PDF, or send photos.`);
    if ((f.type || "").startsWith("image/") || /\.(jpe?g|png|heic|webp)$/.test(name)) return "jpg";
    throw new Error(`${f.name} can't be read. Use photos, a PDF or a Word (.docx) file.`);
  }
  async function uploadAll(files, kinds, urls, bar) {
    let n = 0;
    for (let i = 0; i < files.length; i++) {
      const k = kinds[i];
      if (k === "jpg") await put(urls[i], await shrink(files[i]));
      else await put(urls[i], files[i], k === "pdf" ? "application/pdf" : DOCX);
      if (bar) $("i", bar).style.width = `${Math.round((++n / files.length) * 100)}%`;
    }
  }

  function paperPane(pane, p, tab, info) {
    const has = p.copies.all > 0;
    const t = tab || (!p.scheme_approved ? "scheme" : has ? "results" : "scan");
    const tabs = [["results", "Results"], ["questions", "Question analysis"], ["scheme", "Questions and marks"], ["paper", "Paper and key"], ["scan", "Scans"]];
    const scanBlocked = !info.students.length ? (school() ? "This division has no roll list yet." : "Add the roll list first.") : "";
    pane.innerHTML = `<div class="ph"><div class="grow"><h2>${esc(subjectName(p.subject))} test</h2>
        <p class="muted" style="margin:4px 0 0">${esc(dt(p.created_at, { weekday: "short", day: "numeric", month: "short", year: "numeric" }))}${p.scheme_total ? ` · out of ${p.scheme_total} marks` : ""} · <a href="#/papers/${p.id}/paper">${p.question_pages} ${p.question_pages === 1 ? "file" : "files"}${p.key_pages ? ` + answer key` : ""}</a></p></div>
        ${statusChip(p)}</div>
      ${!p.scheme ? `<div class="wait"><span class="spin"></span><span>Reading your question paper and working out the marks for each question. This takes about a minute; this page updates by itself.${Date.now() - new Date(p.created_at).getTime() > 6 * 60e3 ? ` Taking too long? <button class="btn quiet small" id="pp-reread">Read it again</button>` : ""}</span></div>` : ""}
      ${p.copies.to_confirm ? `<div class="notice red"><p><b>${plural(p.copies.to_confirm, "copy", "copies")}</b> ${p.copies.to_confirm === 1 ? "has an answer" : "have answers"} Flairbary wasn't sure about. Check them so parents get the marks.</p><a class="btn small" href="${p.copies.first_check ? `#/check/${p.copies.first_check}` : `#/papers/${p.id}/results`}">Check now</a></div>` : ""}
      ${p.copies.to_send ? `<div class="notice"><p><b>${plural(p.copies.to_send, "report")}</b> ${p.copies.to_send === 1 ? "is" : "are"} ready. Parents get the marks and the checked copy after you send them.${p.copies.held_check ? ` ${plural(p.copies.held_check, "copy", "copies")} still ${p.copies.held_check === 1 ? "needs" : "need"} your check and will wait.` : ""}</p><button class="btn small" id="pp-send">Send to parents</button></div>` : ""}
      <div class="tabs" role="tablist">${tabs.map(([k, v]) => `<button role="tab" aria-selected="${k === t}" data-tab="${k}">${v}${k === "questions" && !pro() ? ` ${icon("lock", ' style="width:13px;height:13px;vertical-align:-1px"')}` : ""}</button>`).join("")}</div>
      <div id="tabbody"></div>`;
    pane.querySelector(".tabs").addEventListener("click", (e) => {
      const b = e.target.closest("[data-tab]");
      if (b) FB.go(`#/papers/${p.id}/${b.dataset.tab}`);
    });
    const send = $("#pp-send", pane);
    if (send) send.addEventListener("click", async () => {
      send.disabled = true;
      const r = await act("send_reports", { paper_id: p.id });
      if (r) {
        toast(r.sent ? `Sent ${plural(r.sent, "report")} to parents` : "Nothing was ready to send");
        await papers($("#view"), [p.id, tab || "results"]);
      } else send.disabled = false;
    });
    if (!has) {
      // A paper with no copies yet can be taken away (added by mistake, or the wrong photos).
      pane.insertAdjacentHTML("beforeend", `<p class="pp-remove"><button class="btn quiet small" id="pp-remove">Remove this paper</button></p>`);
      $("#pp-remove", pane).addEventListener("click", async () => {
        if (!confirm(`Remove the ${subjectName(p.subject)} paper of ${dt(p.created_at)}? It has no copies yet.`)) return;
        if (await act("paper_remove", { paper_id: p.id }, "Paper removed")) FB.go("#/papers");
      });
    }
    const rr = $("#pp-reread", pane);
    if (rr) rr.addEventListener("click", async () => { if (await act("paper_ready", { paper_id: p.id }, "Reading the paper again…")) FB.go(`#/papers/${p.id}/scheme`); });
    const body = $("#tabbody");
    if (t === "scheme") return schemeTab(body, p);
    if (t === "scan") return scanTab(body, p, info, scanBlocked);
    if (t === "paper") return paperTab(body, p);
    if (t === "questions") return questionsTab(body, p);
    return resultsTab(body, p);
  }

  // ---------- questions, marks and how each is marked ----------
  let KINDS = null;
  async function kinds() { return KINDS || (KINDS = await api("question_kinds")); }
  const byLabel = (list, key) => (list.find((x) => x.key === key) || {}).label || key;

  async function schemeTab(body, p) {
    if (!p.scheme) { body.innerHTML = `<p class="muted">The questions appear here once the paper is read.</p>`; return; }
    const K = await kinds();
    let items = p.scheme.map((x) => ({ ...x, points: [...(x.points || [])] }));
    let rules = null;
    try { rules = await api("rules", { paper_id: p.id }); } catch { /* shown without rules */ }
    const typeOpts = (v) => K.types.map((t) => `<option value="${t.key}"${t.key === v ? " selected" : ""}>${esc(t.label)}</option>`).join("");
    const byOpts = (v) => K.mark_by.map((t) => `<option value="${t.key}"${t.key === v ? " selected" : ""}>${esc(t.label)}</option>`).join("");
    const total = () => {
      let t = 0;
      const groups = {};
      for (const i of items) {
        if (i.group && i.attempt) (groups[i.group] = groups[i.group] || { n: i.attempt, m: [] }).m.push(Number(i.max) || 0);
        else t += Number(i.max) || 0;
      }
      for (const g of Object.values(groups)) t += g.m.sort((a, b) => b - a).slice(0, g.n).reduce((a, b) => a + b, 0);
      return Math.round(t * 2) / 2;
    };
    const card = (i, k) => `<details class="qcard" data-k="${k}"${i._open ? " open" : ""}>
      <summary><span class="ql">${esc(i.q)}</span><span class="qk">${esc(byLabel(K.types, i.type))}</span>
        <span class="qb ${i.mark_by}">${esc(byLabel(K.mark_by, i.mark_by))}</span><span class="qm num">${i.max} mark${i.max === 1 ? "" : "s"}</span>
        <span class="qt">${esc(i.question || (i.points || [])[0] || "")}</span></summary>
      <div class="qgrid">
        <label class="field">Label<input data-f="q" value="${esc(i.q)}" maxlength="12"></label>
        <label class="field">Kind of question<select data-f="type">${typeOpts(i.type)}</select></label>
        <label class="field">Marks<input data-f="max" type="number" min="0.5" max="100" step="0.5" value="${i.max}"></label>
        <label class="field">How it's marked<select data-f="mark_by">${byOpts(i.mark_by)}</select></label>
      </div>
      <p class="qhelp">${esc((K.mark_by.find((x) => x.key === i.mark_by) || {}).text || "")}</p>
      <label class="field">Question<textarea data-f="question" rows="2" maxlength="600">${esc(i.question || "")}</textarea></label>
      <div class="qgrid2">
        <label class="field">Correct answer <small>option, word or pairs; leave empty if it varies</small><input data-f="answer" value="${esc(i.answer || "")}" maxlength="300" placeholder="${i.type === "mcq" ? "(b) 7.5 cm" : i.type === "match" ? "a-3, b-1, c-4, d-2" : i.type === "true_false" ? "False" : ""}"></label>
        ${i.mark_by === "each" ? `<label class="field">Parts <small>blanks, pairs or labels</small><input data-f="items" type="number" min="1" max="40" value="${i.items || ""}"></label>
          <label class="field">Marks for each part<input data-f="per_item" type="number" min="0.5" step="0.5" value="${i.per_item || ""}"></label>` : ""}
        ${["word_limit", "long", "short", "essay", "comprehension"].includes(i.type) ? `<label class="field">Word limit <small>optional</small><input data-f="word_limit" type="number" min="5" max="2000" value="${i.word_limit || ""}"></label>` : ""}
      </div>
      <label class="field">What earns the marks <small>one per line, with its marks, e.g. "Correct formula (1)"</small><textarea data-f="points" rows="3">${esc((i.points || []).join("\n"))}</textarea></label>
      <div class="qgrid2">
        <label class="field">Topic or chapter<input data-f="topic" value="${esc(i.topic || "")}" maxlength="60"></label>
        <label class="field">Choice group <small>e.g. Q3, for "answer any 4"</small><input data-f="group" value="${esc(i.group || "")}" maxlength="20"></label>
        <label class="field">Answers that count in the group<input data-f="attempt" type="number" min="1" max="20" value="${i.attempt || ""}"></label>
      </div>
      <p class="qacts"><button class="btn quiet small" data-move="-1">Move up</button><button class="btn quiet small" data-move="1">Move down</button>
        <button class="btn quiet small" data-add>Add a question below</button><button class="btn danger small" data-del>Delete</button></p></details>`;
    const rulesLine = () => {
      if (!rules) return "";
      const mine = rules.paper == null;
      const on = (mine ? rules.teacher : rules.paper);
      return `<div class="notice" style="background:#f3fbfc;border-color:#cdebef"><p><b>Rules for checking:</b> ${mine ? "your own rules" : "rules for this paper only"} · ${on.on.length + on.custom.length} on</p><button class="btn small ghost" id="sc-rules">See or change</button></div>`;
    };
    const draw = () => {
      body.innerHTML = `${rulesLine()}<section class="sheet">
        <p class="muted">Check what Flairbary read from the paper. Open a question to change its kind, marks, how it's marked, the answer or what earns the marks. Students answer in their own words wherever a question is marked by ideas.
          <button type="button" class="btn quiet small" id="sc-paper" style="padding:0 4px;min-height:0">Open the question paper</button></p>
        <div class="qlist">${items.map(card).join("")}</div>
        <p style="margin:12px 0 0"><button class="btn ghost small" id="sc-add">${icon("plus")}Add a question</button></p>
        <div class="qsave"><span class="muted" id="sc-total">Out of <b class="num">${total()}</b> marks · ${plural(items.length, "question")}</span>
          <span class="qsp" style="flex:1"></span><button class="btn ghost" id="sc-re">Read the paper again</button><button class="btn" id="sc-ok">${p.scheme_approved ? "Save changes" : "Approve the questions"}</button></div></section>`;
    };
    draw();
    const read = (el) => {
      const k = Number(el.dataset.k);
      const i = items[k];
      el.querySelectorAll("[data-f]").forEach((f) => {
        const key = f.dataset.f;
        let v = f.value;
        if (["max", "items", "per_item", "word_limit", "attempt"].includes(key)) v = v === "" ? null : Number(v);
        if (key === "points") v = f.value.split("\n").map((x) => x.trim()).filter(Boolean);
        i[key] = v;
      });
      i._open = el.open;
    };
    const readAll = () => $$(".qcard", body).forEach(read);
    body.addEventListener("change", (e) => {
      const el = e.target.closest(".qcard");
      if (!el) return;
      T.dirty = true;
      read(el);
      const f = e.target.dataset.f;
      if (f === "type") {
        const kind = K.types.find((t) => t.key === items[Number(el.dataset.k)].type);
        if (kind) items[Number(el.dataset.k)].mark_by = kind.by;
      }
      if (f === "type" || f === "mark_by") { readAll(); draw(); }
      else $("#sc-total").innerHTML = `Out of <b class="num">${total()}</b> marks · ${plural(items.length, "question")}`;
    });
    body.addEventListener("input", (e) => {
      const el = e.target.closest(".qcard");
      if (el) T.dirty = true;
      if (el && ["max", "group", "attempt"].includes(e.target.dataset.f)) { read(el); $("#sc-total").innerHTML = `Out of <b class="num">${total()}</b> marks · ${plural(items.length, "question")}`; }
    });
    body.addEventListener("toggle", (e) => { const el = e.target.closest && e.target.closest(".qcard"); if (el) items[Number(el.dataset.k)]._open = el.open; }, true);
    body.addEventListener("click", async (e) => {
      const el = e.target.closest(".qcard");
      const k = el ? Number(el.dataset.k) : -1;
      const nextLabel = () => { const last = items[items.length - 1]; const n = parseInt(String(last ? last.q : "0").replace(/\D+/g, ""), 10); return String((Number.isFinite(n) ? n : items.length) + 1); };
      if (e.target.closest("[data-move]")) {
        readAll();
        const to = k + Number(e.target.closest("[data-move]").dataset.move);
        if (to < 0 || to >= items.length) return;
        [items[k], items[to]] = [items[to], items[k]];
        T.dirty = true;
        draw();
      } else if (e.target.closest("[data-del]")) {
        if (!confirm(`Delete question ${items[k].q}?`)) return;
        readAll();
        items.splice(k, 1);
        T.dirty = true;
        draw();
      } else if (e.target.closest("[data-add]") || e.target.closest("#sc-add")) {
        readAll();
        const at = k >= 0 ? k + 1 : items.length;
        items.splice(at, 0, { q: nextLabel(), max: 1, type: "short", mark_by: "points", points: [], _open: true });
        T.dirty = true;
        draw();
      } else if (e.target.closest("#sc-ok")) {
        readAll();
        const r = await act("scheme_edit", { paper_id: p.id, items: items.map(({ _open, ...x }) => x) });
        if (!r) return;
        T.dirty = false;
        toast(`Saved · out of ${r.total} marks`);
        if (r.marked && confirm(`${plural(r.marked, "copy has", "copies have")} already been marked. Mark ${r.marked === 1 ? "it" : "them"} again with these changes? (The pages are not read again.)`)) {
          const q = await act("remark", { paper_id: p.id });
          if (q) toast(`Marking ${plural(q.queued, "copy", "copies")} again; new marks appear in a minute or two.`);
        }
        FB.go(`#/papers/${p.id}/${p.copies.all ? "results" : "scan"}`);
      } else if (e.target.closest("#sc-paper")) {
        // The paper beside the questions as read, full screen (the key's pages follow the paper's).
        const f = await act("paper_files", { paper_id: p.id });
        if (f) FB.viewer([...f.question, ...f.key], 0, `${subjectName(p.subject)} · question paper${f.key.length ? " and answer key" : ""}`);
      } else if (e.target.closest("#sc-re")) {
        if (!confirm("Read the question paper again? Your changes to the questions will be replaced.")) return;
        if (await act("paper_ready", { paper_id: p.id }, "Reading the paper again…")) FB.go(`#/papers/${p.id}/scheme`);
      } else if (e.target.closest("#sc-rules")) {
        // Only the rules line changes; questions being edited stay as they are.
        rulesDrawer(p, async () => {
          readAll();
          rules = await api("rules", { paper_id: p.id }).catch(() => rules);
          draw();
        });
      }
    });
  }

  /** The rules for checking: the teacher's own set, or a set for one paper. */
  async function rulesDrawer(p, after) {
    const r = await api("rules", p ? { paper_id: p.id } : {});
    const mineNow = !p || r.paper == null;
    const cur = mineNow ? r.teacher : r.paper;
    const on = new Set(cur.on);
    const groups = [...new Set(r.rules.map((x) => x.group))];
    const d = FB.drawer(p ? "Rules for checking this paper" : "Your rules for checking", `
      <p class="muted">Copies are checked by these rules. Tick the ones you follow; add your own at the end.${p ? " Changes here apply to this paper only." : " They apply to all your papers, unless a paper has its own."}</p>
      ${p ? `<div class="seg" role="group" style="margin:0"><button data-mode="mine" aria-selected="${mineNow}">Use my rules</button><button data-mode="paper" aria-selected="${!mineNow}">Rules for this paper</button></div>` : ""}
      <div id="rl">${groups.map((g) => `<section class="sheet"><header><h2>${esc(g)}</h2></header><div class="rules">${r.rules.filter((x) => x.group === g).map((x) =>
        `<label class="check"><input type="checkbox" value="${x.id}"${on.has(x.id) ? " checked" : ""}><span>${esc(x.text)}</span></label>`).join("")}</div></section>`).join("")}
        <section class="sheet"><header><h2>Your own rules</h2></header><label class="field">One rule per line<textarea id="rl-custom" rows="4" placeholder="A diagram drawn in pen loses half a mark">${esc(cur.custom.join("\n"))}</textarea></label></section></div>
      <p style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn" id="rl-save">${p ? "Save for this paper" : "Save my rules"}</button>${p ? `<button class="btn ghost" id="rl-mine">Save as my rules for all papers</button>` : ""}<button class="btn quiet" id="rl-reset">Back to the usual rules</button></p>`);
    let mode = mineNow ? "mine" : "paper";
    const setMode = (m) => {
      mode = m;
      $$("[data-mode]", d).forEach((b) => b.setAttribute("aria-selected", String(b.dataset.mode === m)));
      $("#rl", d).style.opacity = p && m === "mine" ? ".45" : "1";
      $$("#rl input, #rl textarea", d).forEach((x) => (x.disabled = Boolean(p && m === "mine")));
      if (p) {
        // The buttons say what saving will do in each mode.
        $("#rl-save", d).textContent = m === "mine" ? "Use my rules for this paper" : "Save for this paper";
        $("#rl-mine", d).hidden = m === "mine";
        $("#rl-reset", d).hidden = m === "mine";
      }
    };
    const chosen = () => ({ on: $$("#rl input[type=checkbox]:checked", d).map((x) => x.value), custom: $("#rl-custom", d).value.split("\n").map((x) => x.trim()).filter(Boolean) });
    setMode(mode);
    const start = JSON.stringify([mode, chosen()]);
    d.addEventListener("click", async (e) => {
      const m = e.target.closest("[data-mode]");
      if (m) return setMode(m.dataset.mode);
      if (e.target.closest("#rl-reset")) {
        const def = new Set(r.rules.filter((x) => x.on).map((x) => x.id));
        $$("#rl input[type=checkbox]", d).forEach((x) => (x.checked = def.has(x.value)));
        $("#rl-custom", d).value = "";
        if (p) setMode("paper");
        return;
      }
      if (e.target.closest("#rl-save")) {
        const body = p ? { paper_id: p.id, use_mine: mode === "mine", rules: chosen() } : { rules: chosen() };
        const out = await act("rules_save", body, "Rules saved");
        if (!out) return;
        FB.closeDrawer();
        const changed = JSON.stringify([mode, chosen()]) !== start;
        if (changed && p && p.copies && (p.copies.done || p.copies.to_confirm) && confirm("Mark this paper's copies again with these rules? (The pages are not read again.)")) {
          const q = await act("remark", { paper_id: p.id });
          if (q) toast(`Marking ${plural(q.queued, "copy", "copies")} again.`);
        }
        if (after) after();
      }
      if (e.target.closest("#rl-mine")) {
        if (await act("rules_save", { rules: chosen() }, "Saved as your rules for all papers")) {
          await act("rules_save", { paper_id: p.id, use_mine: true, rules: {} });
          FB.closeDrawer();
          if (after) after();
        }
      }
    });
  }
  FB.rulesDrawer = rulesDrawer;

  function scanTab(body, p, info, blocked) {
    const scans = info.scans.filter((s) => s.paper_id === p.id);
    body.innerHTML = `<div class="grid g-2"><section class="sheet"><header><h2>Scan this test's copies</h2></header>
        <p>Open the scanner on your phone and turn the pages of each copy under it. Pages are photographed by themselves and sorted by roll number. You can send the scanner link to a helper.</p>
        ${blocked ? `<div class="notice"><p>${esc(blocked)} The scanner needs it to sort copies by roll number.</p>${school() ? "" : `<a class="btn small" href="#/students/add">Add students</a>`}</div>` : ""}
        <p style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn scan" data-scan="${p.id}"${blocked ? " disabled" : ""}>${icon("camera")}Open the scanner</button>
        <a class="btn ghost" href="/how-it-works.html" target="_blank" rel="noopener">How scanning works</a></p>
        ${!p.scheme_approved && p.scheme ? `<p class="muted" style="font-size:14px">The questions and marks aren't approved yet. Copies are checked with them as Flairbary read them; if you change a mark later, the copies can be checked again in one tap.</p>` : ""}</section>
      <section class="sheet"><header><h2>Scans of this test</h2></header>${scans.length
        ? `<div>${scans.map((s) => `<div class="scanrow">
            <span><b>${esc(s.label)}</b><br><small class="muted">${esc(dt(s.created_at, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }))} · ${s.open
              ? `<span class="spin"></span>scanning${s.pages ? ` · ${plural(s.pages, "page")} so far` : ""}`
              : s.status === "sorted"
              ? `sorted${s.copies != null ? ` into ${plural(s.copies, "copy", "copies")}` : ""}${s.pages ? ` from ${plural(s.pages, "page")}` : ""}`
              : `<span class="spin"></span>sorting${s.pages ? ` ${plural(s.pages, "page")}` : ""}…`}</small></span>
            ${s.open ? "" : `<button class="btn ghost small" data-review="${s.id}">Check the sorting</button>`}</div>`).join("")}</div>`
        : `<p class="muted">No scans yet.</p>`}</section></div>`;
    body.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-review]");
      if (!b) return;
      const win = window.open("", "_blank");
      const r = await act("review_link", { session_id: b.dataset.review });
      if (!r) { if (win) win.close(); return; }
      if (win) win.location.href = r.link; else location.href = r.link;
    });
  }

  // ---------- the question paper and answer key, as they were sent (WhatsApp or here) ----------
  async function paperTab(body, p) {
    body.innerHTML = `<div class="loading"><span class="spin"></span>Opening the paper…</div>`;
    const f = await api("paper_files", { paper_id: p.id });
    const word = (x) => (x.kind === "pdf" ? "PDF file" : x.kind === "word" ? "Word file" : "");
    const tiles = (list, what) => list.map((x, i) => `<button data-f="${what}" data-i="${i}" aria-label="${what === "q" ? "Question paper" : "Answer key"}, file ${i + 1}">
        ${x.kind === "image" && x.url ? `<img src="${esc(x.url)}" alt="" loading="lazy">` : `<span class="ft"><span class="pg-ext">${x.kind === "pdf" ? "PDF" : x.kind === "word" ? "DOCX" : "–"}</span></span>`}
        <small>${x.url ? (word(x) || `Page ${i + 1}`) : "No longer kept"}</small></button>`).join("");
    body.innerHTML = `<div class="grid g-2">
      <section class="sheet"><header><h2>Question paper</h2><span class="side-note">${plural(f.question.length, "file")} · tap one to open it</span></header>
        ${f.question.length ? `<div class="files">${tiles(f.question, "q")}</div>` : `<p class="muted">No pages yet.</p>`}
        ${!p.scheme ? `<p class="muted" style="margin:12px 0 0;font-size:14px">Flairbary is reading it; the questions and marks appear under <a href="#/papers/${p.id}/scheme">Questions and marks</a>.</p>` : ""}</section>
      <section class="sheet"><header><h2>Answer key</h2><span class="side-note">${f.key.length ? plural(f.key.length, "file") : "optional"}</span></header>
        ${f.key.length ? `<div class="files">${tiles(f.key, "k")}</div>` : `<p class="muted">No answer key. With one, marking follows your answers closely; it's kept with this paper only.</p>`}
        <div class="drop-zone" style="margin-top:12px"><label class="field">${f.key.length ? "Add more pages to the key" : "Add the answer key"} <small>photos, or a PDF or Word file</small>
          <input id="pk-files" type="file" accept="${PAPER_ACCEPT}" multiple></label></div>
        <div class="progress" id="pk-bar" hidden><i></i></div>
        <p style="margin:10px 0 0"><button class="btn small" id="pk-go" disabled>${icon("upload")}Upload the key</button></p></section></div>`;
    body.addEventListener("click", (e) => {
      const b = e.target.closest("[data-f]");
      if (!b) return;
      const list = b.dataset.f === "q" ? f.question : f.key;
      FB.viewer(list, Number(b.dataset.i), `${subjectName(p.subject)} · ${b.dataset.f === "q" ? "question paper" : "answer key"}`);
    });
    const input = $("#pk-files", body);
    const go = $("#pk-go", body);
    const bar = $("#pk-bar", body);
    input.addEventListener("change", () => (go.disabled = !input.files.length));
    go.addEventListener("click", async () => {
      const files = [...input.files];
      if (!files.length) return;
      let kinds;
      try { kinds = files.map(kindOfFile); } catch (err) { return toast(err.message, true); }
      // Approved questions and marks stay unless the teacher wants the paper read again with the key.
      const again = !p.scheme_approved || confirm("You've approved the questions and marks. Read the paper again with this key? Your changes to the questions would be replaced. (Cancel keeps them and only adds the key.)");
      go.disabled = true;
      bar.hidden = false;
      const up = await act("key_add", { paper_id: p.id, files: kinds });
      if (!up) { go.disabled = false; bar.hidden = true; return; }
      try {
        await uploadAll(files, kinds, up.urls, bar);
      } catch (err) {
        toast(err.message, true);
        go.disabled = false;
        bar.hidden = true;
        return;
      }
      const r = await act("key_save", { paper_id: p.id, paths: up.paths, read_again: again });
      if (!r) { go.disabled = false; return; }
      input.value = "";
      toast(r.reading ? "Answer key added. Reading the paper again with it; this takes about a minute." : "Answer key added.");
      FB.go(`#/papers/${p.id}/${r.reading ? "scheme" : "paper"}`);
    });
  }

  /** "Q3", "q 3" and "3" are the same question. */
  const nqOf = (q) => String(q).trim().toLowerCase().replace(/^q\.?\s*/, "");

  async function resultsOf(p) {
    const r = await api("results", { paper_id: p.id });
    T.results[p.id] = r;
    return r;
  }

  async function resultsTab(body, p) {
    body.innerHTML = `<div class="loading"><span class="spin"></span>Loading the result sheet…</div>`;
    const r = await resultsOf(p);
    if (!r.rows.length) {
      body.innerHTML = `<div class="sheet empty"><h3>No copies yet</h3><p>Scan the copies of this test and the marks appear here, usually within minutes${plan().kind === "free" ? " (within 24 hours on the free plan)" : ""}.</p>
        <button class="btn scan" data-scan="${p.id}">${icon("camera")}Open the scanner</button></div>`;
      return;
    }
    const qs = (p.scheme || []).map((s) => s.q);
    // The search, filter and sort stay while the teacher fixes copies one after another.
    T.rs = T.rs || {};
    const state = T.rs[p.id] = T.rs[p.id] || { q: "", filter: "all", sort: "roll", dir: 1 };
    if (state.filter === "check" && !r.rows.some((x) => x.to_confirm)) state.filter = "all";
    const pctOf = (x) => (x.total != null && x.max_total ? Math.round((x.total / x.max_total) * 100) : null);
    // The paper's questions, then any a copy was marked on that the paper no longer has (questions edited later).
    const cellsOf = (x) => {
      const known = new Set(qs.map(nqOf));
      return [...qs, ...x.marks.map((m) => m.q).filter((q) => !known.has(nqOf(q)))];
    };
    // "1(A)(ii)" → "1A ii": short enough for a cell, still telling sub-questions apart.
    const shortQ = (q) => String(q).replace(/^q\.?\s*/i, "").replace(/\(([^)]*)\)/g, " $1").replace(/\s+/g, " ").trim().replace(/^(\d+) ([A-Z])\b/, "$1$2").slice(0, 6);
    body.innerHTML = `${r.missing.length ? `<div class="notice"><p><b>No copy yet from ${plural(r.missing.length, "roll number")}:</b> ${esc(r.missing.slice(0, 30).join(", "))}${r.missing.length > 30 ? " …" : ""}</p></div>` : ""}
      <div class="toolbar"><input type="search" id="rs-q" placeholder="Search roll or name" aria-label="Search roll or name" value="${esc(state.q)}">
        <div class="seg" role="group" aria-label="Show" style="margin:0">${[["all", "All"], ["check", `To check (${r.rows.filter((x) => x.to_confirm).length})`], ["low", "Below 35%"]].map(([k, v]) => `<button data-f="${k}" aria-selected="${k === state.filter}">${v}</button>`).join("")}</div>
        <span class="grow"></span><span class="muted">Class average <b class="num">${r.average_pct ?? "–"}%</b></span></div>
      <div class="table-wrap"><table class="data"><thead><tr><th${state.sort === "roll" ? ` aria-sort="${state.dir === 1 ? "ascending" : "descending"}"` : ""} data-sort="roll"><button>Roll</button></th><th>Name</th><th data-sort="pct"${state.sort === "pct" ? ` aria-sort="${state.dir === 1 ? "ascending" : "descending"}"` : ""}><button>Score</button></th>
        <th>Questions <span class="legend" style="display:inline-flex;margin-left:6px"><span><i style="background:${tint(0)}"></i>lost</span><span><i style="background:${tint(1)}"></i>full</span></span></th><th>Status</th></tr></thead><tbody id="rs-body"></tbody></table></div>`;
    const draw = () => {
      let rows = r.rows.filter((x) => !state.q || x.roll.toLowerCase().includes(state.q) || (x.name || "").toLowerCase().includes(state.q));
      if (state.filter === "check") rows = rows.filter((x) => x.to_confirm);
      if (state.filter === "low") rows = rows.filter((x) => (pctOf(x) ?? 100) < 35);
      rows.sort((a, b) => state.sort === "pct" ? ((pctOf(a) ?? -1) - (pctOf(b) ?? -1)) * state.dir : a.roll.localeCompare(b.roll, undefined, { numeric: true }) * state.dir);
      T.rsRows = rows.map((x) => x.id);
      $("#rs-body").innerHTML = rows.map((x) => {
        const pc = pctOf(x);
        const byQ = new Map(x.marks.map((m) => [nqOf(m.q), m]));
        return `<tr data-copy="${x.id}" tabindex="0"><td><b>${esc(x.roll)}</b></td><td>${esc(x.name || "")}</td>
          <td>${pc == null ? `<span class="muted">${esc(statusText(x.status))}</span>` : `<div class="scorebar"><span class="track2"><i style="width:${pc}%;background:${col(pc)}"></i></span><b>${x.total}/${x.max_total}</b></div>`}</td>
          <td><div class="qcells">${cellsOf(x).map((q) => { const m = byQ.get(nqOf(q)); return `<i style="background:${m ? tint(m.max ? m.awarded / m.max : null) : "#eef4f5"};${m && m.flagged ? "outline:2px solid #de3b3b;outline-offset:-2px" : ""}" title="Q${esc(String(q).replace(/^q/i, ""))}${m ? `: ${m.awarded}/${m.max}` : ""}">${esc(shortQ(q))}</i>`; }).join("")}</div></td>
          <td>${x.to_confirm ? `<span class="chip red">Check</span>` : x.held && x.status === "done" ? `<span class="chip mango">Not sent yet</span>` : x.status === "done" ? `<span class="chip ok">Sent</span>` : `<span class="chip">${esc(statusText(x.status))}</span>`}</td></tr>`;
      }).join("") || `<tr><td colspan="5" class="muted" style="text-align:center;padding:24px">No copies match.</td></tr>`;
    };
    draw();
    $("#rs-q").addEventListener("input", (e) => { state.q = e.target.value.trim().toLowerCase(); draw(); });
    body.querySelector(".seg").addEventListener("click", (e) => {
      const b = e.target.closest("[data-f]");
      if (!b) return;
      state.filter = b.dataset.f;
      $$("[data-f]", body).forEach((x) => x.setAttribute("aria-selected", String(x === b)));
      draw();
    });
    body.querySelector("thead").addEventListener("click", (e) => {
      const th = e.target.closest("[data-sort]");
      if (!th) return;
      state.dir = state.sort === th.dataset.sort ? -state.dir : 1;
      state.sort = th.dataset.sort;
      $$("th[data-sort]", body).forEach((x) => x.removeAttribute("aria-sort"));
      th.setAttribute("aria-sort", state.dir === 1 ? "ascending" : "descending");
      draw();
    });
    const open = (e) => {
      const tr = e.target.closest("tr[data-copy]");
      if (!tr) return;
      const x = r.rows.find((y) => y.id === tr.dataset.copy);
      // A copy waiting for a check opens with its answer pages beside the marks; the others in the drawer.
      if (x && x.to_confirm) FB.go(`#/check/${x.id}`);
      else if (x) copyDrawer(p, x);
    };
    $("#rs-body").addEventListener("click", open);
    $("#rs-body").addEventListener("keydown", (e) => { if (e.key === "Enter") open(e); });
  }
  const statusText = (s) => ({ received: "Received", queued: "Waiting", reading: "Reading", marking: "Marking", batch_wait: "Within 24 hours", photo_rejected: "Photo unclear", over_limit: "Monthly limit reached", needs_teacher: "Check", done: "Sent" })[s] || s;

  function copyDrawer(p, x) {
    const pc = x.total != null && x.max_total ? Math.round((x.total / x.max_total) * 100) : null;
    const html = `${pc != null ? `<div style="display:flex;align-items:center;gap:16px">${FB.redmark(`${x.total}/${x.max_total}`, `${pc}% · ${subjectName(p.subject)}`, "")}
        <div style="display:grid;gap:8px">${x.weakest_topic ? `<span class="chip mango">Needs practice: ${esc(x.weakest_topic)}</span>` : ""}${x.to_confirm ? `<span class="chip red">Waiting for your check</span>` : ""}</div></div>`
        : `<div class="wait">${esc(statusText(x.status))}</div>`}
      ${x.to_confirm ? `<div class="notice red"><p>Flairbary wasn't sure about the answers marked in red. Change a mark if it's wrong, or accept them all.</p><button class="btn small" data-ok>Marks are right</button></div>` : ""}
      <p style="margin:0"><a class="btn ghost small" href="#/check/${esc(x.id)}">${icon("papers")}Open the copy with its pages</a></p>
      <section class="sheet"><header><h2>Marks</h2><span class="side-note">tap Change to fix a mark</span></header><div class="marks">${x.marks.map((m) => `<div class="mk${m.flagged ? " flag" : ""}">
        <span class="q">Q${esc(String(m.q).replace(/^q/i, ""))}</span>
        <div><p>${m.flagged && m.why ? `<b style="color:#b42323">${esc(m.why)}</b><br>` : ""}${m.lost ? esc(m.lost) : m.good ? esc(m.good) : ""}${m.kind && FB.KINDS[m.kind] ? `<span class="kind">${esc(FB.KINDS[m.kind])}</span>` : ""}</p>${FB.steps(m.steps)}
          <div class="fixrow" hidden><input type="number" min="0" max="${m.max}" step="0.5" value="${m.awarded}" aria-label="New marks for Q${esc(m.q)}"><input type="text" placeholder="Why (optional, helps Flairbary learn)" aria-label="Reason"><button class="btn small" data-fix="${esc(m.q)}">Save</button></div>
          <button class="btn quiet small" data-edit style="padding:0;min-height:28px">Change</button></div>
        <span class="m${m.awarded === m.max ? " full" : ""}">${m.awarded}/${m.max}</span></div>`).join("") || `<p class="muted">Not marked yet.</p>`}</div></section>
      <section class="sheet"><header><h2>The copy</h2></header><div class="pages" id="pages"><button class="btn ghost" data-pages>${icon("papers")}Show the pages</button></div></section>`;
    const d = FB.drawer(`Roll ${esc(x.roll)}${x.name ? ` · ${esc(x.name)}` : ""}`, html);
    d.addEventListener("click", async (e) => {
      if (e.target.closest("[data-edit]")) {
        const b = e.target.closest("[data-edit]");
        b.hidden = true;
        b.previousElementSibling.hidden = false;
        b.previousElementSibling.querySelector("input").focus();
      } else if (e.target.closest("[data-fix]")) {
        const b = e.target.closest("[data-fix]");
        const row = b.parentElement;
        const r = await act("copy_fix", { copy_id: x.id, q: b.dataset.fix, mark: Number(row.querySelector("input[type=number]").value), reason: row.querySelector("input[type=text]").value }, "Mark saved");
        if (r) refreshAfterFix(p, x.id, !r.to_confirm && x.to_confirm);
      } else if (e.target.closest("[data-ok]")) {
        if (await act("copy_ok", { copy_id: x.id }, x.held ? "Marks accepted" : "Marks accepted; the parent gets them now")) refreshAfterFix(p, x.id, true);
      } else if (e.target.closest("[data-pages]")) {
        const r = await act("copy_pages", { copy_id: x.id });
        if (r) $("#pages", d).innerHTML = (r.checked ? `<p><a class="btn small" href="${esc(r.checked)}" target="_blank" rel="noopener">${icon("papers")}Open the checked copy (PDF)</a> <span class="muted">what ${x.held ? "parents will get" : "parents got"}</span></p>` : "") +
          (r.pages.length ? FB.redpen(r.pages, r.pens) : `<p class="muted">The photos of this copy are no longer kept.</p>`);
      }
    });
  }
  /**
   * After a mark is changed or a copy accepted: the whole paper (counts, chips, the result sheet) is drawn again.
   * When the copy has just been settled, the next copy waiting for a check opens, so the teacher can go down the list.
   */
  async function refreshAfterFix(p, copyId, settled = false) {
    const before = T.rsRows || [];
    FB.closeDrawer();
    await papers($("#view"), [p.id, "results"]);
    const r = T.results[p.id];
    if (!r) return;
    const fresh = (T.info.papers || []).find((y) => y.id === p.id) || p;
    if (settled) {
      const order = [...before.slice(before.indexOf(copyId) + 1), ...before.slice(0, before.indexOf(copyId))];
      const next = order.map((id) => r.rows.find((y) => y.id === id)).find((y) => y && y.to_confirm) ||
        r.rows.find((y) => y.to_confirm);
      if (next) { toast(`Next copy to check: roll ${next.roll}`); return copyDrawer(fresh, next); }
      return toast("All copies of this test are checked.");
    }
    const x = r.rows.find((y) => y.id === copyId);
    if (x) copyDrawer(fresh, x);
  }

  async function questionsTab(body, p) {
    if (!pro()) { body.innerHTML = `<section class="sheet">${lockPanel("Question by question", "See which questions the class lost marks on, the topic behind each, and what to re-teach first.")}</section>`; return; }
    body.innerHTML = `<div class="loading"><span class="spin"></span>Working out the questions…</div>`;
    const r = await resultsOf(p);
    const marked = r.rows.filter((x) => x.marks.length);
    if (!marked.length) { body.innerHTML = `<div class="sheet empty"><h3>Nothing to analyse yet</h3><p>This appears after copies are marked.</p></div>`; return; }
    // "Q3" on the paper and "3" in a copy's marks are the same question.
    const nq = (q) => String(q).trim().toLowerCase().replace(/^q\.?\s*/, "");
    const scheme = new Map((p.scheme || []).map((s) => [nq(s.q), s]));
    const agg = new Map();
    for (const x of marked) for (const m of x.marks) {
      const a = agg.get(nq(m.q)) || { got: 0, max: 0, zero: 0, n: 0 };
      a.got += m.awarded; a.max += m.max; a.n++; if (m.awarded === 0) a.zero++;
      agg.set(nq(m.q), a);
    }
    const items = [...agg.entries()].map(([q, a]) => {
      const pct = a.max ? Math.round((a.got / a.max) * 100) : 0;
      const topic = scheme.get(q) && scheme.get(q).topic;
      return { q, label: `Q${String(q).replace(/^q/i, "")}`, pct, topic, zero: a.zero, n: a.n,
        tip: `<b>Q${esc(String(q).replace(/^q/i, ""))}${topic ? ` · ${esc(topic)}` : ""}</b><br><span>class scored ${pct}% · ${a.zero} of ${a.n} got nothing</span>` };
    });
    const order = (p.scheme || []).map((s) => nq(s.q));
    items.sort((a, b) => (order.indexOf(a.q) - order.indexOf(b.q)) || a.q.localeCompare(b.q, undefined, { numeric: true }));
    const worst = [...items].sort((a, b) => a.pct - b.pct).slice(0, 3);
    const topics = new Map();
    for (const it of items) if (it.topic) { const t = topics.get(it.topic) || { got: 0, n: 0 }; t.got += it.pct; t.n++; topics.set(it.topic, t); }
    const dots = r.rows.filter((x) => x.total != null && x.max_total).map((x) => ({ roll: x.roll, name: x.name, pct: Math.round((x.total / x.max_total) * 100), total: x.total, copy: x }))
      .sort((a, b) => a.pct - b.pct);
    body.innerHTML = `<div class="grid g-2"><section class="sheet"><header><h2>Average marks per question</h2><span class="side-note">hover a bar for the topic</span></header><div id="qb"></div></section>
        <section class="sheet"><header><h2>Re-teach first</h2></header><div class="people">${worst.map((w) => `<div style="display:grid;grid-template-columns:44px minmax(0,1fr) auto;gap:12px;align-items:center;padding:10px 0;border-bottom:1px solid var(--line-2)">
          <span class="roll">${esc(w.label)}</span><span>${w.topic ? `<b>${esc(w.topic)}</b><br>` : ""}<small class="muted">${w.zero} of ${w.n} got no marks</small></span><span class="num" style="font-weight:700;color:${tcol(w.pct)}">${w.pct}%</span></div>`).join("")}</div>
          ${topics.size ? `<p style="margin:14px 0 0"><a class="btn ghost small" href="#/planner/${encodeURIComponent(worst.find((w) => w.topic) ? worst.find((w) => w.topic).topic : "")}">${icon("planner")}Plan a lesson on it</a></p>` : ""}</section></div>
      <section class="sheet" style="margin-top:18px"><header><h2>Every student on this test</h2><span class="side-note">tap a dot to open the copy</span></header><div id="qs"></div></section>
      ${topics.size ? `<section class="sheet" style="margin-top:18px"><header><h2>By topic</h2></header>${chart.hbars([...topics.entries()].map(([t, v]) => ({ label: t, pct: Math.round(v.got / v.n), tip: `<b>${esc(t)}</b><br><span>${plural(v.n, "question")}</span>` })).sort((a, b) => a.pct - b.pct))}</section>` : ""}`;
    chart.qbars($("#qb"), items);
    chart.strip($("#qs"), dots, { avg: r.average_pct, onPick: (d) => copyDrawer(p, d.copy), animate: false });
    FB.tips(body);
  }

  // ---------- Students ----------
  async function students(view, params) {
    // Fresh scores every time: copies may have been marked since Today was opened.
    const [info, home, fam] = await Promise.all([loadInfo(), api("t_home"), api("parents").catch(() => null)]);
    T.home = home;
    T.parents = fam;
    const scores = new Map(home.students.filter((s) => s.id).map((s) => [s.id, s]));
    const pars = new Map(((fam && fam.students) || []).map((s) => [s.id, s.parents]));
    const rows = info.students.map((s) => {
      const sc = scores.get(s.id);
      return { id: s.id, roll_no: s.roll, display_name: s.name, latest: sc ? sc.latest_pct : null, change: sc ? sc.change : null, series: sc ? sc.scores.map((x) => x.pct) : [], parents: pars.get(s.id) || [] };
    });
    const me = FB.me.teacher;
    const batch = (me.batches || []).find((b) => b.id === me.batch_id);
    FB.head("Students", `${plural(rows.length, "student")} on the roll list${batch && me.batches.length > 1 ? ` of ${batch.name}` : ""}`, school() ? "" : `${batch ? `<button class="btn ghost" id="st-invite">${icon("wa")}Parents' link</button>` : ""}<button class="btn ghost" id="st-add">${icon("plus")}Add students</button>`);
    setTimeout(() => { const b = document.getElementById("st-invite"); if (b) b.addEventListener("click", () => inviteDrawer(batch)); });
    // "low": opened from Today's "students who need help", so the lowest last-test scores come first.
    const state = { q: "", sort: params[0] === "low" ? "latest" : "roll", dir: 1, fam: params[0] === "parents" ? "no" : "all" };
    const sum = fam && fam.summary;
    // Which students' parents have joined: the class's parents' link or a request we approved.
    const famBox = sum && sum.students ? `<section class="sheet fam-sum"><div class="fam-top"><div>
        <h2>${sum.with_parent} of ${plural(sum.students, "student")} have a parent on Flairbary</h2>
        <p class="muted">${plural(sum.parents, "parent")} joined${sum.parents ? `: ${sum.via_link} through your parents' link${sum.via_request ? `, ${sum.via_request} after asking us to link their child` : ""}` : ""}. Tap a student for their parents' numbers.</p></div>
        <span class="grow"></span>${sum.parents ? `<button class="btn ghost small" id="st-csv">${icon("papers")}Download the list</button>` : ""}</div>
        <div class="scorebar" style="margin-top:8px"><span class="track2"><i style="width:${Math.round((sum.with_parent / sum.students) * 100)}%;background:#077b90"></i></span><b>${Math.round((sum.with_parent / sum.students) * 100)}%</b></div></section>` : "";
    view.innerHTML = rows.length
      ? `${famBox}<div class="toolbar"><input type="search" id="st-q" placeholder="Search roll or name" aria-label="Search roll or name">
          ${sum ? `<div class="seg" role="group" aria-label="Parents"><button data-fam="all" aria-pressed="${state.fam === "all"}">All</button><button data-fam="yes" aria-pressed="${state.fam === "yes"}">Parent joined</button><button data-fam="no" aria-pressed="${state.fam === "no"}">No parent yet</button></div>` : ""}<span class="grow"></span>
          <span class="legend">${[["75%+", "#077b90"], ["50–74%", "#1cc6d8"], ["35–49%", "#f0a12a"], ["below 35%", "#de3b3b"]].map(([k, c]) => `<span><i style="background:${c}"></i>${k}</span>`).join("")}</span></div>
        <div class="table-wrap"><table class="data"><thead><tr><th data-sort="roll"${state.sort === "roll" ? ' aria-sort="ascending"' : ""}><button>Roll</button></th><th data-sort="name"><button>Name</button></th>
          <th data-sort="parents"><button>Parents</button></th>
          <th>${pro() ? "Trend" : `Trend ${icon("lock", ' style="width:12px;height:12px;vertical-align:-1px"')}`}</th><th data-sort="latest" class="r"${state.sort === "latest" ? ' aria-sort="ascending"' : ""}><button>Last test</button></th><th data-sort="change" class="r"><button>Change</button></th></tr></thead><tbody id="st-body"></tbody></table></div>`
      : `<section class="sheet empty"><h3>No students yet</h3><p>${school() ? "Your school adds the roll list for this division." : "Add the roll numbers of your class. Names are optional."}</p>${school() ? "" : `<button class="btn" id="st-add2">${icon("plus")}Add students</button>`}</section>`;
    const draw = () => {
      let list = rows.filter((x) => (!state.q || x.roll_no.toLowerCase().includes(state.q) || (x.display_name || "").toLowerCase().includes(state.q))
        && (state.fam === "all" || (state.fam === "yes") === (x.parents.length > 0)));
      const key = { roll: (x) => x.roll_no, name: (x) => x.display_name || "", latest: (x) => x.latest, change: (x) => x.change, parents: (x) => x.parents.length }[state.sort];
      list.sort((a, b) => {
        const A = key(a), B = key(b);
        // Students with no marked copy yet stay at the bottom whichever way the column is sorted.
        if (A == null || B == null) return (A == null) - (B == null);
        return (typeof A === "number" ? A - B : String(A).localeCompare(String(B), undefined, { numeric: true })) * state.dir;
      });
      $("#st-body").innerHTML = list.map((x) => `<tr data-student="${x.id}" tabindex="0"><td><b>${esc(x.roll_no)}</b></td><td>${esc(x.display_name || "")}</td>
        <td>${x.parents.length ? `<span class="chip ok" title="${esc(x.parents.map((p) => [p.name, p.phone].filter(Boolean).join(" · ")).join(", "))}">${x.parents.length === 1 ? "1 parent" : `${x.parents.length} parents`}</span>` : '<span class="faint">Not yet</span>'}</td>
        <td>${pro() ? chart.spark(x.series) : ""}</td>
        <td class="r">${x.latest == null ? '<span class="faint">–</span>' : `<b style="color:${x.latest < 35 ? "#b42323" : "inherit"}">${x.latest}%</b>`}</td>
        <td class="r">${x.change == null ? '<span class="faint">–</span>' : `<span class="${x.change > 0 ? "up" : x.change < 0 ? "down" : ""}">${x.change > 0 ? "+" : ""}${x.change}</span>`}</td></tr>`).join("")
        || `<tr><td colspan="6" class="muted" style="text-align:center;padding:24px">No students match.</td></tr>`;
    };
    if (rows.length) {
      draw();
      $("#st-q").addEventListener("input", (e) => { state.q = e.target.value.trim().toLowerCase(); draw(); });
      const seg = view.querySelector(".seg");
      if (seg) seg.addEventListener("click", (e) => {
        const b = e.target.closest("[data-fam]");
        if (!b) return;
        state.fam = b.dataset.fam;
        $$("[data-fam]", seg).forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
        draw();
      });
      const csv = $("#st-csv", view);
      if (csv) csv.addEventListener("click", () => FB.download(`Parents ${(batch && batch.name) || stdLabel(me)}.csv`.replace(/[^\w .-]/g, ""), parentsCsv(rows)));
      view.querySelector("thead").addEventListener("click", (e) => {
        const th = e.target.closest("[data-sort]");
        if (!th) return;
        state.dir = state.sort === th.dataset.sort ? -state.dir : 1;
        state.sort = th.dataset.sort;
        $$("th[data-sort]", view).forEach((x) => x.removeAttribute("aria-sort"));
        th.setAttribute("aria-sort", state.dir === 1 ? "ascending" : "descending");
        draw();
      });
      const open = (e) => { const tr = e.target.closest("tr[data-student]"); if (tr) studentDrawer(tr.dataset.student); };
      $("#st-body").addEventListener("click", open);
      $("#st-body").addEventListener("keydown", (e) => { if (e.key === "Enter") open(e); });
    }
    const add = () => addStudents(view, params);
    ($("#st-add") || {}).onclick = add;
    ($("#st-add2") || {}).onclick = add;
    if (params[0] === "add" && !school()) add();
  }

  /** A parent's name, number (tap to call or WhatsApp) and how they joined. */
  function parentLine(p) {
    const digits = p.phone.replace(/\D/g, "");
    return `<div class="parent-line"><div><b>${esc(p.name || "Parent")}</b><br><span class="muted">${esc(p.phone)} · joined ${esc(dt(p.joined_at))}${p.via === "link" ? " through your parents' link" : p.via === "request" ? " after asking us to link their child" : ""}</span></div>
      <span class="grow"></span><a class="btn ghost small" href="tel:+${digits}">Call</a><a class="btn ghost small" href="https://wa.me/${digits}" target="_blank" rel="noopener">${icon("wa")}WhatsApp</a></div>`;
  }

  /** The roll list with each parent's name and number, for a spreadsheet. */
  function parentsCsv(rows) {
    const q = (v) => `"${String(v == null ? "" : v).replace(/"/g, '""')}"`;
    const how = (v) => (v === "link" ? "Parents' link" : v === "request" ? "Asked us to link" : "");
    const lines = [["Roll", "Student", "Parent", "Mobile", "Joined", "How"].map(q).join(",")];
    for (const x of [...rows].sort((a, b) => a.roll_no.localeCompare(b.roll_no, undefined, { numeric: true }))) {
      if (!x.parents.length) lines.push([x.roll_no, x.display_name, "", "", "", ""].map(q).join(","));
      for (const p of x.parents) lines.push([x.roll_no, x.display_name, p.name, p.phone, (p.joined_at || "").slice(0, 10), how(p.via)].map(q).join(","));
    }
    return new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv" });
  }

  function addStudents() {
    const d = FB.drawer("Add students", `<p class="muted">One student per line: the roll number, then the name if you like (<b>12 Riya</b>). Or a range: <b>1-40</b>. A roll number that's already there gets the new name.</p>
      <label class="field">Roll list<textarea id="as-text" rows="10" placeholder="1 Aarav&#10;2 Riya&#10;3 Sana"></textarea></label>
      <p><button class="btn" id="as-go">Save roll list</button></p>
      <details style="margin-top:22px"><summary style="cursor:pointer;font-weight:600">Remove roll numbers added by mistake</summary>
        <p class="muted">Type them with commas or a range: <b>39, 40</b> or <b>39-40</b>. Students who already have copies or a parent linked stay on the list.</p>
        <div style="display:flex;gap:8px"><input id="as-rm" placeholder="39, 40" aria-label="Roll numbers to remove"><button class="btn ghost" id="as-rm-go">Remove</button></div></details>`);
    $("#as-text", d).focus();
    $("#as-go", d).addEventListener("click", async () => {
      const text = $("#as-text", d).value;
      if (!text.trim()) return toast("Type the roll numbers first.", true);
      const r = await act("students_save", { text });
      if (r) { toast(`${plural(r.saved, "student")} saved`); FB.closeDrawer(); T.home = null; reloadStudents(); }
    });
    $("#as-rm-go", d).addEventListener("click", async () => {
      const want = new Set(rollsOf($("#as-rm", d).value));
      if (!want.size) return toast("Type the roll numbers to remove.", true);
      const ids = ((T.info && T.info.students) || []).filter((x) => want.has(String(x.roll).toUpperCase())).map((x) => x.id);
      if (!ids.length) return toast("None of those roll numbers are on this roll list.", true);
      if (!confirm(`Remove ${plural(ids.length, "roll number")} from the roll list?`)) return;
      const r = await act("students_remove", { ids });
      if (!r) return;
      FB.closeDrawer();
      toast([r.removed.length ? `${plural(r.removed.length, "roll number")} removed` : "", r.kept.length ? `Kept ${r.kept.join(", ")}: they have copies or a parent` : ""].filter(Boolean).join(". "), Boolean(r.kept.length && !r.removed.length));
      reloadStudents();
    });
  }
  /** "39, 40", "39-41" or one per line → roll numbers. */
  function rollsOf(text) {
    const out = [];
    for (const part of String(text).split(/[\s,;]+/).filter(Boolean)) {
      const m = part.match(/^(\d{1,4})(?:-|–)(\d{1,4})$/);
      if (m && Number(m[2]) >= Number(m[1]) && Number(m[2]) - Number(m[1]) < 300) for (let i = Number(m[1]); i <= Number(m[2]); i++) out.push(String(i));
      else out.push(part.toUpperCase());
    }
    return out;
  }
  /** Draws the Students page again after the roll list changed (not the "add" address, which reopens the panel). */
  const reloadStudents = () => FB.go("#/students");

  async function studentDrawer(id) {
    const d = FB.drawer("Student", `<div class="loading"><span class="spin"></span>Loading…</div>`);
    let r;
    try { r = await api("t_student", { student_id: id }); } catch (e) { $(".body", d).innerHTML = `<p class="muted">${esc(e.message)}</p>`; return; }
    $("h2", d).textContent = `Roll ${r.student.roll}${r.student.name ? ` · ${r.student.name}` : ""}`;
    const marked = r.results.filter((x) => x.pct != null);
    const fam = ((T.parents && T.parents.students) || []).find((x) => x.id === id);
    const last = marked[0];
    $(".body", d).innerHTML = `${last ? `<div style="display:flex;align-items:center;gap:16px;flex-wrap:wrap">${FB.redmark(last.pct, `last test · ${subjectName(last.subject)}`)}
        <div style="display:grid;gap:8px">${r.weak_topics.slice(0, 3).map((t) => `<span class="chip mango">${esc(t.topic)}${t.times > 1 ? ` · ${t.times} tests` : ""}</span>`).join("")}</div></div>` : `<p class="muted">No marked copies yet.</p>`}
      ${fam ? `<section class="sheet"><header><h2>Parents on Flairbary</h2></header>${fam.parents.length ? fam.parents.map((p) => parentLine(p)).join("") : `<p class="muted">No parent has joined yet. Share your parents' link with this student's family.</p>`}</section>` : ""}
      ${marked.length > 1 ? `<section class="sheet"><header><h2>Over the tests</h2></header>${pro() ? `<div id="sd-line" data-label="Scores over the tests"></div>` : lockPanel("Progress over the tests", "See this student's scores test by test.")}</section>` : ""}
      <section class="sheet"><header><h2>Tests</h2></header>${r.results.length ? r.results.map((x) => `<details style="border-bottom:1px solid var(--line-2);padding:10px 0">
        <summary style="display:flex;gap:10px;align-items:center;cursor:pointer;list-style:none"><b style="flex:1">${esc(subjectName(x.subject))} <small class="muted" style="font-weight:400">${esc(dt(x.date))}</small></b>
          ${x.to_confirm ? `<span class="chip red">Check</span>` : ""}${x.pct == null ? `<span class="chip">${esc(statusText(x.status))}</span>` : `<b class="num" style="color:${tcol(x.pct)}">${x.total}/${x.max_total}</b>`}</summary>
        <div class="qcells" style="flex-wrap:wrap;margin-top:10px">${x.marks.map((m) => `<i style="width:auto;padding:0 6px;background:${tint(m.max ? m.awarded / m.max : null)}" title="${esc(m.lost || "")}">Q${esc(String(m.q).replace(/^q/i, ""))} ${m.awarded}/${m.max}</i>`).join("")}</div>
        ${x.weakest_topic ? `<p class="muted" style="margin:8px 0 0;font-size:14px">Needs practice: ${esc(x.weakest_topic)}</p>` : ""}
        <p style="margin:8px 0 0"><a href="#/papers/${esc(x.paper_id)}/results">Open the result sheet</a></p></details>`).join("") : `<p class="muted">No copies yet.</p>`}</section>
      ${school() ? "" : `<section class="sheet"><header><h2>Name</h2></header><div style="display:flex;gap:8px"><input id="sd-name" maxlength="40" value="${esc(r.student.name || "")}" placeholder="Optional" aria-label="Name"><button class="btn ghost" id="sd-name-go">Save</button></div></section>`}
      ${!r.results.length && !school() ? `<p class="pp-remove"><button class="btn quiet small" id="sd-remove">Remove from the roll list</button></p>` : ""}`;
    const nm = $("#sd-name-go", d);
    if (nm) nm.addEventListener("click", async () => {
      const name = $("#sd-name", d).value.trim().replace(/\s+/g, " ");
      if (!name) return toast("Type the name.", true);
      if (!(await act("students_save", { text: `${r.student.roll} ${name}` }, "Name saved"))) return;
      $("h2", d).textContent = `Roll ${r.student.roll} · ${name}`;
      if (location.hash.startsWith("#/students")) { const row = document.querySelector(`tr[data-student="${CSS.escape(id)}"] td:nth-child(2)`); if (row) row.textContent = name; }
    });
    const rm = $("#sd-remove", d);
    if (rm) rm.addEventListener("click", async () => {
      if (!confirm(`Remove roll ${r.student.roll} from the roll list?`)) return;
      const out = await act("students_remove", { ids: [id] });
      if (!out) return;
      if (out.kept.length) return toast("This student has a parent linked, so stays on the roll list.", true);
      FB.closeDrawer();
      toast(`Roll ${r.student.roll} removed`);
      reloadStudents();
    });
    if (pro() && $("#sd-line", d)) {
      chart.line($("#sd-line", d), [...marked].reverse().map((x) => ({ label: dt(x.date), y: x.pct, tip: `<b>${x.pct}%</b> ${esc(subjectName(x.subject))}<br><span>${esc(dt(x.date))} · ${x.total}/${x.max_total}</span>` })), { height: 200 });
    }
  }

  // ---------- Planner ----------
  // Lesson plans, chapters taught and tests coming up, for the class the teacher is working on (a tuition batch or a
  // school division; switch at the top left). Each section loads on its own, so a slow chapter list never blocks the rest.
  async function planner(view, params) {
    const pick = params[0] ? decodeURIComponent(params[0]) : "";
    FB.head("Planner", "Lesson plans, chapters taught and tests coming up");
    const me = FB.me.teacher || {};
    const which = classesOf(me).length > 1 ? stdLabel(me) : me.standard ? `Std ${me.standard}` : "";
    const canPlan = plan().lesson_planner;
    const withStd = (body = {}) => body;
    // The teacher may leave the page (or switch standard) while chapters are still loading.
    let page = null;
    const gone = () => !page || !page.isConnected;
    const failed = (msg, retry) => `<div class="notice"><p>${esc(msg)} <button class="btn ghost small" data-retry="${retry}">Try again</button></p></div>`;

    view.innerHTML = `<div class="planner-page">
      <section class="sheet"><header><h2>Lesson plan${which ? ` · ${esc(which)}` : ""}</h2><span class="side-note">${canPlan ? "for the chapter you'll teach next, tested or not" : ""}</span></header>
        ${canPlan ? `<div class="form-row"><label class="field">Subject<select id="lp-subject"><option>Loading…</option></select></label><label class="field">Chapter<select id="lp-chapter"><option value="">Loading chapters…</option></select></label>
          <label class="field">Period<select id="lp-min"><option value="30">30 min</option><option value="35">35 min</option><option value="40" selected>40 min</option><option value="45">45 min</option><option value="60">60 min</option></select></label>
          <button class="btn" id="lp-go">${icon("planner")}Make the plan</button></div>
          <label class="field" id="lp-other-w" hidden style="margin-top:12px;max-width:420px">Chapter name<input id="lp-other" maxlength="80" placeholder="Type the chapter"></label>
          <div id="lp-out" style="margin-top:18px"></div>`
        : `<div class="locked"><div><span class="chip mango">${icon("lock", ' style="width:14px;height:14px"')} Add-on</span><h3 style="margin:10px 0 6px">A plan for every period, built from your class's own copies</h3>
            <p class="muted">Choose the chapter you'll teach next. Once it has been tested, the plan starts from the mistakes your own students made: who needs support, which questions to ask, what to put on the board.</p>
            <a class="btn" href="${waLink("I'd like the Flairbary lesson planner")}" target="_blank" rel="noopener">${icon("wa")}Ask us to switch it on</a></div>
          <div class="sheet" style="background:var(--foam)"><b>Topics your class found hardest</b>${T.home && T.home.topics.length ? chart.hbars(T.home.topics.slice(0, 4).map((t) => ({ label: t.topic, pct: t.score_pct }))) : `<p class="muted">Appear after the first marked copies.</p>`}</div></div>`}
      </section>
      <div class="grid g-2e" style="margin-top:18px">
        <section class="sheet"><header><h2>Chapters taught</h2><span class="side-note">parents' practice follows these</span></header>
          <label class="field" style="max-width:260px">Subject<select id="tt-subject"><option>Loading…</option></select></label>
          <div class="ticks" id="tt-list" style="margin-top:12px"><p class="muted"><span class="spin"></span>Loading chapters…</p></div>
          <div style="display:flex;gap:8px;margin-top:12px"><input id="tt-new" placeholder="Another chapter" maxlength="60" aria-label="Another chapter"><button class="btn ghost" id="tt-add">Add</button></div></section>
        <section class="sheet"><header><h2>Tests coming up</h2><span class="side-note">parents get a countdown</span></header>
          <div class="form"><div class="row2"><label class="field">Subject<select id="tx-subject"><option>Loading…</option></select></label><label class="field">Date<input type="date" id="tx-date"></label></div>
            <label class="field">Chapters <small>separate with commas</small><input id="tx-ch" list="tx-ch-list" placeholder="e.g. Ratio, Percentages"></label><datalist id="tx-ch-list"></datalist>
            <div><button class="btn ghost" id="tx-add">Add the test</button></div></div>
          <div id="tx-list" style="margin-top:14px"></div></section></div></div>`;

    page = view.firstElementChild;

    // One chapter list per subject, shared by every section (the first look-up of a subject can take a few seconds).
    const chCache = {};
    const chaptersOf = (subject) => {
      if (!chCache[subject]) {
        chCache[subject] = (canPlan ? api("lesson_chapters", withStd({ subject })) : api("syllabus", withStd({ subject })).then((r) => ({ chapters: r.topics || [], tested: [] })))
          .catch(() => ({ chapters: [], tested: [], failed: true }));
      }
      return chCache[subject];
    };
    const fill = (sel, subjects, value) => {
      sel.innerHTML = subjects.map((x) => `<option value="${esc(x.key)}">${esc(subjectName(x.key))}${x.copies ? ` (${x.copies} checked)` : ""}</option>`).join("");
      if (value && subjects.some((x) => x.key === value)) sel.value = value;
    };

    // ----- chapters taught and tests -----
    let taught = null;
    const ticks = async () => {
      const subject = $("#tt-subject").value;
      $("#tt-list").innerHTML = `<p class="muted"><span class="spin"></span>Loading chapters…</p>`;
      const { chapters } = await chaptersOf(subject);
      if (gone() || $("#tt-subject").value !== subject) return;
      const done = taught.taught.filter((x) => x.subject_key === subject);
      const all = [...chapters];
      for (const x of done) if (!all.some((a) => a.toLowerCase() === x.topic.toLowerCase())) all.push(x.topic);
      $("#tt-list").innerHTML = all.length ? all.map((t) => `<label><input type="checkbox" data-topic="${esc(t)}"${done.some((x) => x.topic.toLowerCase() === t.toLowerCase()) ? " checked" : ""}>${esc(t)}</label>`).join("") : `<p class="muted">No chapters yet. Add the ones your class has done.</p>`;
    };
    const suggest = async () => {
      const subject = $("#tx-subject").value;
      const { chapters } = await chaptersOf(subject);
      if (!gone() && $("#tx-subject").value === subject) $("#tx-ch-list").innerHTML = chapters.map((c) => `<option value="${esc(c)}">`).join("");
    };
    const tests = () => {
      $("#tx-list").innerHTML = taught.tests.length ? `<div class="people">${taught.tests.map((x) => `<div style="display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;align-items:center;padding:10px 0;border-bottom:1px solid var(--line-2)">
          <span><b>${esc(subjectName(x.subject_key))}</b> · ${esc(dt(x.test_on, { weekday: "short", day: "numeric", month: "short" }))}<br><small class="muted">${esc((x.chapters || []).join(", ") || "Chapters not added")}</small></span>
          <button class="btn danger small" data-test="${x.id}">Remove</button></div>`).join("")}</div>` : `<p class="muted">No test logged.</p>`;
    };
    const loadTaught = async () => {
      try {
        taught = await api("taught", withStd());
      } catch (err) {
        if (err.message === "signin" || gone()) return;
        $("#tt-list").innerHTML = failed("Couldn't load the chapters taught.", "taught");
        $("#tx-list").innerHTML = "";
        return;
      }
      if (gone()) return;
      const subs = taught.subjects.map((k) => ({ key: k }));
      fill($("#tt-subject"), subs, $("#tt-subject").value);
      fill($("#tx-subject"), subs, $("#tx-subject").value);
      tests();
      await Promise.all([ticks(), suggest()]);
    };
    $("#tx-date").min = new Date().toISOString().slice(0, 10);
    $("#tt-subject").addEventListener("change", ticks);
    $("#tx-subject").addEventListener("change", suggest);
    $("#tt-list").addEventListener("change", async (e) => {
      const b = e.target.closest("[data-topic]");
      if (!b) return;
      if (!(await act("taught_set", withStd({ subject: $("#tt-subject").value, topic: b.dataset.topic, taught: b.checked }), b.checked ? "Marked as taught" : "Removed"))) { b.checked = !b.checked; return; }
      taught = await api("taught", withStd());
    });
    const addTaught = async () => {
      const topic = $("#tt-new").value.trim();
      if (!topic) return toast("Type the chapter name.", true);
      if (await act("taught_set", withStd({ subject: $("#tt-subject").value, topic, taught: true }), "Marked as taught")) { $("#tt-new").value = ""; taught = await api("taught", withStd()); ticks(); }
    };
    $("#tt-add").addEventListener("click", addTaught);
    $("#tt-new").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addTaught(); } });
    $("#tx-add").addEventListener("click", async (e) => {
      if (!$("#tx-date").value) return toast("Choose the test date.", true);
      const btn = e.currentTarget;
      btn.disabled = true;
      if (await act("test_add", withStd({ subject: $("#tx-subject").value, date: $("#tx-date").value, chapters: $("#tx-ch").value }), "Test added")) {
        $("#tx-ch").value = "";
        $("#tx-date").value = "";
        taught = await api("taught", withStd());
        T.home = null;
        tests();
        if ($("#tt-subject").value === $("#tx-subject").value) ticks();
      }
      btn.disabled = false;
    });
    $("#tx-list").addEventListener("click", async (e) => {
      const b = e.target.closest("[data-test]");
      if (b && (await act("test_remove", withStd({ id: b.dataset.test }), "Test removed"))) { taught = await api("taught", withStd()); T.home = null; tests(); }
    });
    page.addEventListener("click", (e) => {
      const r = e.target.closest("[data-retry]");
      if (r && r.dataset.retry === "taught") loadTaught();
      if (r && r.dataset.retry === "lesson") loadLesson();
    });

    // ----- lesson plan -----
    let picked = false;
    const chapters = async () => {
      const subject = $("#lp-subject").value;
      const sel = $("#lp-chapter");
      sel.disabled = true;
      sel.innerHTML = `<option value="">Loading chapters…</option>`;
      const { chapters: all, tested, failed: bad } = await chaptersOf(subject);
      if (gone() || $("#lp-subject").value !== subject) return;
      sel.disabled = false;
      const fresh = all.filter((c) => !tested.some((x) => x.topic.toLowerCase() === c.toLowerCase()));
      sel.innerHTML = `<option value="">Choose the chapter</option>${tested.length ? `<optgroup label="Tested in this class">${tested.map((x) => `<option value="${esc(x.topic)}">${esc(x.topic)} (class scored ${x.score_pct}%)</option>`).join("")}</optgroup>` : ""}
        ${fresh.length ? `<optgroup label="Syllabus">${fresh.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}</optgroup>` : ""}
        <option value="__other">${all.length || tested.length ? "Another chapter (type it)" : bad ? "Type the chapter (the list didn't load)" : "Type the chapter"}</option>${tested.length ? `<option value="__weak">Topics the class found hardest</option>` : ""}`;
      $("#lp-other-w").hidden = true;
      if (pick && !picked) {
        picked = true;
        const hit = [...sel.options].find((o) => o.value.toLowerCase() === pick.toLowerCase());
        if (hit) sel.value = hit.value;
        else { sel.value = "__other"; $("#lp-other-w").hidden = false; $("#lp-other").value = pick; }
      } else if (!all.length && !tested.length) {
        sel.value = "__other";
        $("#lp-other-w").hidden = false;
      }
    };
    const loadLesson = async () => {
      if (!canPlan) return;
      let ls;
      try {
        ls = await api("lesson_subjects", withStd());
      } catch (err) {
        if (err.message !== "signin" && !gone()) $("#lp-out").innerHTML = failed("Couldn't load your subjects.", "lesson");
        return;
      }
      if (gone()) return;
      const best = (ls.subjects.find((x) => x.copies) || ls.subjects[0] || {}).key;
      fill($("#lp-subject"), ls.subjects, best);
      await chapters();
    };
    if (canPlan) {
      $("#lp-subject").addEventListener("change", () => { $("#lp-out").innerHTML = ""; chapters(); });
      $("#lp-chapter").addEventListener("change", (e) => {
        $("#lp-other-w").hidden = e.target.value !== "__other";
        if (e.target.value === "__other") $("#lp-other").focus();
      });
      $("#lp-go").addEventListener("click", async (e) => {
        const v = $("#lp-chapter").value;
        const chapter = v === "__other" ? $("#lp-other").value.trim() : v === "__weak" ? "" : v;
        if (!chapter && v !== "__weak") return toast("Choose the chapter you'll teach, or type it.", true);
        const b = e.currentTarget;
        b.disabled = true;
        b.innerHTML = `<span class="spin" style="border-color:rgba(255,255,255,.4);border-top-color:#fff"></span>Making the plan…`;
        try {
          const lp = await api("lesson_plan", withStd({ subject: $("#lp-subject").value, chapter, minutes: Number($("#lp-min").value) }));
          const sheet = window.FlairbaryLesson.render(lp);
          const out = $("#lp-out");
          out.replaceChildren(sheet);
          if (!lp.empty_reason) {
            const pr = document.createElement("button");
            pr.className = "btn ghost";
            pr.style.marginTop = "12px";
            pr.innerHTML = `${icon("print")}Print or save as PDF`;
            pr.addEventListener("click", () => window.FlairbaryLesson.print(sheet));
            out.append(pr);
          }
          sheet.scrollIntoView({ behavior: "smooth", block: "start" });
        } catch (err) {
          if (err.message !== "signin") toast(err.message, true);
        }
        b.disabled = false;
        b.innerHTML = `${icon("planner")}Make the plan`;
      });
    }

    // Both halves load side by side; the lesson plan's subject decides which chapter list is fetched first.
    await Promise.all([loadLesson(), loadTaught()]);
  }

  // ---------- Plan ----------
  async function planView(view) {
    const p = plan();
    FB.head("Your plan", "");
    const used = p.copies_allowed ? Math.round((p.copies_used / p.copies_allowed) * 100) : 0;
    const yes = (t) => `<li>${icon("check", ' style="color:#0f8a5f"')}<span>${t}</span></li>`;
    const no = (t) => `<li class="no">${icon("lock")}<span>${t}</span></li>`;
    if (school()) {
      view.innerHTML = `<section class="sheet"><div class="plan-hero"><div><span class="chip dark">School plan</span><div class="big" style="margin-top:8px">${esc(p.name)}</div>
        <p class="muted">Your school's plan covers your division. Copies of students whose parents have a plan are always unlimited.</p></div>
        <div><b>${n(p.copies_used)} of ${n(p.copies_allowed)}</b> copies this month for students without a plan<div class="meter${used >= 100 ? " full" : used >= 80 ? " warn" : ""}"><i style="width:${Math.min(100, used)}%"></i></div>
        <p class="muted" style="margin-top:10px;font-size:14.5px">The limit grows by 100 for every paying parent in the division.</p></div></div></section>`;
      return;
    }
    const isPro = p.kind === "pro" || p.kind === "trial";
    view.innerHTML = `<section class="sheet"><div class="plan-hero"><div><span class="chip ${isPro ? "dark" : ""}">${esc(p.name)}</span>
        <div class="big" style="margin-top:8px">${p.kind === "trial" ? "Free trial of Teacher Pro" : esc(p.name)}</div>
        <p class="muted">${p.until ? `Until ${esc(dt(p.until, { day: "numeric", month: "long", year: "numeric" }))}.` : p.kind === "free" ? "Free for as long as you like." : ""}</p></div>
        <div><b>${n(p.copies_used)} of ${n(p.copies_allowed)}</b> copies this month for students without a plan<div class="meter${used >= 100 ? " full" : used >= 80 ? " warn" : ""}"><i style="width:${Math.min(100, used)}%"></i></div>
        <p class="muted" style="margin-top:10px;font-size:14.5px">Copies of students whose parents have a plan are always unlimited and don't count.</p></div></div></section>
      <div class="grid g-2e" style="margin-top:18px">
        <section class="sheet"><header><h2>Free</h2>${p.kind === "free" ? `<span class="chip ok">Your plan</span>` : ""}</header><ul class="feat">
          ${yes("150 copies a month, checked within 24 hours")}${yes("Unlimited copies for students whose parents have a plan")}${yes("Scan a whole class by turning pages under your phone")}
          ${yes("Result sheet for every test, with every student's marks")}${yes("Parents get the marks without you typing them")}${no("Charts over the weeks, topic and question analysis")}</ul></section>
        <section class="sheet" style="${isPro ? "" : "border-color:#ffd27a;box-shadow:0 0 0 3px #fff4dc"}"><header><h2>Teacher Pro</h2>${isPro ? `<span class="chip ok">Your plan</span>` : ""}</header><ul class="feat">
          ${yes("Up to 1,000 copies a month for students without a plan")}${yes("Your own logo on every parent's report")}${yes("The class over the weeks, and where marks were lost")}
          ${yes("Question-by-question analysis and what to re-teach")}${yes("Each student's progress test by test")}${yes("Paper Maker and the lesson planner as add-ons")}</ul>
          ${isPro ? "" : `<p style="margin:16px 0 0"><a class="btn scan" href="${waLink("I'd like Teacher Pro for my class")}" target="_blank" rel="noopener">${icon("wa")}Ask for Teacher Pro</a></p>`}</section></div>
      <section class="sheet" style="margin-top:18px"><header><h2>Add-ons</h2></header><ul class="feat">
        ${p.paper_maker ? yes("Paper Maker: question papers with answer keys, for the topics you choose") : no("Paper Maker: question papers with answer keys, for the topics you choose")}
        ${p.lesson_planner ? yes("Lesson planner: a plan for each period, from your class's own copies") : no("Lesson planner: a plan for each period, from your class's own copies")}</ul>
        <p class="muted" style="margin:14px 0 0;font-size:14.5px">For prices and commission for your class, <a href="${waLink("Teacher plans and commission")}" target="_blank" rel="noopener">message us on WhatsApp</a> or write to <a href="mailto:help@flairbary.in">help@flairbary.in</a>.</p></section>`;
  }

  // ---------- Staff: access (₹49 a year) and 2 subjects ----------
  const SUBJ_OPTS = () => Object.entries(FB.SUBJECTS);
  const subjLabel = (x) => FB.SUBJECTS[x] || x;

  function staffGate(view, c) {
    const st = c.staff;
    const who = st.owner_label || (st.kind === "institution" ? "your school" : "your class");
    FB.head(`Welcome${FB.me.name ? `, ${esc(FB.me.name.split(" ")[0])}` : ""}`, esc(who));
    view.innerHTML = `<section class="sheet gate"><div class="gate-ic">${icon("lock")}</div>
      <h2>${st.paid_until ? "Your access has ended" : "Your access isn't active yet"}</h2>
      <p class="lead">${esc(who)} gives each staff member access to Flairbary for <b>₹${st.price_rupees} a year</b>. ${st.paid_until ? `Yours ended on ${esc(dt(st.paid_until, { day: "numeric", month: "short", year: "numeric" }))}.` : ""}</p>
      ${st.requested ? `<div class="notice"><p>${esc(who)} has asked for your access. It starts as soon as it's paid; you don't need to do anything.</p></div>`
        : `<p>Please ask ${st.kind === "institution" ? "the office or your Principal" : "the class owner"} to switch it on. Once it's on, you choose the ${st.subjects_per_staff} subjects you'll check this year.</p>`}
      <p class="muted" style="font-size:14px">Questions? <a href="mailto:help@flairbary.in">help@flairbary.in</a></p></section>`;
  }

  function subjectChecks(chosen, locked, name) {
    return `<div class="subj-pick">${SUBJ_OPTS().map(([k, v]) => `<label><input type="checkbox" name="${name}" value="${k}"${chosen.includes(k) ? " checked" : ""}${locked.includes(k) ? " disabled" : ""}><span>${v}</span></label>`).join("")}</div>
      <label class="field">Another subject <small>degree courses: type the subject name</small><input data-other="${name}" maxlength="40"></label>`;
  }
  const readSubjects = (root, name) => {
    const list = $$(`input[name=${name}]:checked`, root).map((x) => x.value);
    const other = $(`[data-other=${name}]`, root).value.trim();
    return other ? [...list, other] : list;
  };

  function chooseSubjectsView(view, c) {
    const st = c.staff;
    FB.head("Choose your subjects", esc(st.owner_label || c.class_name));
    view.innerHTML = `<section class="sheet gate"><h2>Which ${st.subjects_per_staff} subjects will you check this year?</h2>
      <p class="lead">You'll see and add papers only in these subjects. They stay the same until your access is renewed${st.paid_until ? ` (${esc(dt(st.paid_until, { day: "numeric", month: "short", year: "numeric" }))})` : ""}. Choose carefully: to change them later you'll need to raise a ticket.</p>
      ${subjectChecks(st.subjects, [], "ss")}
      <p class="err" id="ss-err" role="alert"></p>
      <p><button class="btn" id="ss-go">Save my subjects</button></p></section>`;
    view.addEventListener("change", (e) => {
      if (e.target.name !== "ss") return;
      if ($$("input[name=ss]:checked", view).length > st.subjects_per_staff) { e.target.checked = false; toast(`Choose up to ${st.subjects_per_staff} subjects.`, true); }
    });
    $("#ss-go").addEventListener("click", async () => {
      const subjects = readSubjects(view, "ss");
      if (!subjects.length) { $("#ss-err").textContent = "Choose your subjects."; return; }
      if (subjects.length > st.subjects_per_staff) { $("#ss-err").textContent = `Choose up to ${st.subjects_per_staff} subjects.`; return; }
      if (!confirm(`Save ${subjects.map(subjLabel).join(" and ")} as your subjects for this year?`)) return;
      if (await act("staff_subjects", { subjects }, "Subjects saved")) { FB.me = await api("me"); T.home = null; T.info = null; FB.go("#/today"); }
    });
  }

  function staffSettingsHtml(st) {
    if (!st) return "";
    return `<section class="sheet"><header><h2>Your subjects</h2><span class="side-note">${st.active ? `access until ${esc(dt(st.paid_until, { day: "numeric", month: "short", year: "numeric" }))}` : "access not active"}</span></header>
      ${st.subjects.length ? `<p class="chips">${st.subjects.map((x) => `<span class="chip">${esc(subjLabel(x))}</span>`).join("")}</p>` : `<p class="muted">Not chosen yet.</p>`}
      ${st.active && st.can_choose && st.subjects.length < st.subjects_per_staff ? `<p><a class="btn ghost" href="#/today">Choose ${st.subjects.length ? "your second subject" : "your subjects"}</a></p>` : ""}
      ${st.open_ticket ? `<div class="notice"><p>Your ticket to change subjects is open. We'll sort it out soon.</p></div>`
        : st.active && st.subjects.length ? `<p class="muted">Chose the wrong subjects? <button class="linkish" id="st-ticket">Raise a ticket</button> and we'll change them.</p>` : ""}</section>`;
  }

  function ticketDrawer(st) {
    const d = FB.drawer("Change my subjects", `<p class="muted">Your subjects now: <b>${esc(st.subjects.map(subjLabel).join(", "))}</b>. Choose the ${st.subjects_per_staff} you need; we'll check and change them.</p>
      ${subjectChecks([], [], "tk")}
      <label class="field">Anything we should know <small>optional</small><textarea id="tk-note" rows="3" maxlength="500"></textarea></label>
      <p><button class="btn" id="tk-go">Send the ticket</button></p>`);
    $("#tk-go", d).addEventListener("click", async () => {
      const subjects = readSubjects(d, "tk");
      if (!subjects.length || subjects.length > st.subjects_per_staff) return toast(`Choose ${st.subjects_per_staff} subjects.`, true);
      if (await act("staff_ticket", { subjects, note: $("#tk-note", d).value }, "Ticket sent")) { FB.closeDrawer(); FB.me = await api("me"); FB.go("#/settings"); }
    });
  }

  /** Staff of a tuition class (prefix "t") or of a school or college (prefix "i"). */
  FB.staffPage = async (view, prefix) => {
    const r = await api(`${prefix}_staff`);
    const school = prefix === "i";
    // The list behind a panel that must stay open (the new staff member's link): drawn on a fresh page area.
    const redraw = () => { const v = view.cloneNode(false); view.replaceWith(v); return FB.staffPage(v, prefix); };
    FB.head("Staff", school ? "Give your teachers their own sign-in" : "Teachers who help with your class");
    const chip = (x) => x.active ? `<span class="chip ok">Active until ${esc(dt(x.paid_until, { day: "numeric", month: "short", year: "numeric" }))}</span>`
      : x.requested ? `<span class="chip mango">Asked · waiting for payment</span>` : `<span class="chip">Not active</span>`;
    view.innerHTML = `<div class="settings"><section class="sheet"><header><h2>How staff access works</h2></header>
        <ul class="plainlist"><li><b>₹${r.price_rupees} a year</b> for each staff member, paid by ${school ? "the school" : "you"}.</li>
        <li>Each one chooses <b>${r.subjects_per_staff} subjects</b> for the year and works only on those papers${school ? "" : ", on your class's roll list"}.</li>
        <li>Wrong subjects are changed through a ticket to Flairbary.</li></ul></section>
      <section class="sheet"><header><h2>Add a staff member</h2></header><div class="form">
        <div class="row2"><label class="field">Name<input id="sf-name" maxlength="60" autocomplete="off"></label>
        <label class="field">Mobile number<input id="sf-phone" inputmode="tel" placeholder="98200 12345"></label></div>
        <div><button class="btn" id="sf-add">${icon("plus")}Add</button></div></div></section>
      <section class="sheet"><header><h2>Your staff</h2><span class="side-note">${r.staff.length ? plural(r.staff.length, "person", "people") : ""}</span></header>
        ${r.staff.length ? `<div class="table-wrap" style="border:0"><table class="data"><thead><tr><th></th><th>Name</th><th>Mobile</th><th>Access</th><th>Subjects</th>${school ? "" : "<th></th>"}</tr></thead><tbody>
          ${r.staff.map((x) => `<tr><td><input type="checkbox" class="sf-pick" value="${x.teacher_id}" aria-label="Choose ${esc(x.name || "")}"${x.requested ? " disabled" : ""}></td>
            <td><b>${esc(x.name || "–")}</b></td><td>${x.phone ? `+${esc(x.phone.slice(0, 2))} ${esc(x.phone.slice(2))}` : "–"}</td><td>${chip(x)}</td>
            <td>${x.subjects.length ? esc(x.subjects.map(subjLabel).join(", ")) : '<span class="faint">not chosen</span>'}</td>
            ${school ? "" : `<td class="r"><button class="btn ghost small" data-rm="${x.teacher_id}">Remove</button></td>`}</tr>`).join("")}</tbody></table></div>
          <div class="addon" style="margin-top:14px"><span>Tick the staff to switch on or renew for a year: <b id="sf-sum">₹0</b>.${r.open_requests ? ` You have ${plural(r.open_requests, "request")} waiting for payment.` : ""}</span>
            <button class="btn small" id="sf-req" disabled>Ask to activate</button></div>`
        : `<p class="muted">No staff yet. Add a teacher above: they get a link to set their password.</p>`}</section></div>`;
    const sum = () => {
      const n = $$(".sf-pick:checked", view).length;
      $("#sf-sum").textContent = `₹${(n * r.price_rupees).toLocaleString("en-IN")}${n ? ` for ${plural(n, "person", "people")}` : ""}`;
      $("#sf-req").disabled = !n;
    };
    if ($("#sf-sum")) view.addEventListener("change", (e) => { if (e.target.classList.contains("sf-pick")) sum(); });
    $("#sf-add").addEventListener("click", async () => {
      const out = await act(`${prefix}_staff_add`, { name: $("#sf-name").value, phone: $("#sf-phone").value });
      if (!out) return;
      const name = $("#sf-name").value.trim();
      const phone = $("#sf-phone").value.replace(/\D/g, "").slice(-10);
      const msg = `Hello ${name.split(" ")[0]}, I've added you to Flairbary. Set your password here (the link works for 7 days): ${out.link}`;
      FB.drawer("Staff member added", out.link
        ? `<p>Send ${esc(name)} this link to set a password. It works for 7 days, once. Their access starts when it's paid for (₹${r.price_rupees} a year).</p>
          <div class="linkbox"><input readonly value="${esc(out.link)}" id="sf-link"><button class="btn ghost small" id="sf-copy">Copy</button></div>
          <p><a class="btn" target="_blank" rel="noopener" href="https://wa.me/91${esc(phone)}?text=${encodeURIComponent(msg)}">${icon("wa")}Send on WhatsApp</a></p>`
        : `<p>${esc(name)} already has a Flairbary password and can sign in now. Their access starts when it's paid for.</p>`);
      const cp = $("#sf-copy");
      if (cp) cp.addEventListener("click", () => { navigator.clipboard.writeText(out.link).then(() => toast("Link copied"), () => $("#sf-link").select()); });
      redraw();
    });
    const req = $("#sf-req");
    if (req) {
      req.addEventListener("click", async () => {
        const ids = $$(".sf-pick:checked", view).map((x) => x.value);
        const out = await act(`${prefix}_staff_request`, { teacher_ids: ids });
        if (out) {
          FB.drawer("Asked to activate", `<p>Thank you. We'll send the payment link for <b>₹${out.rupees.toLocaleString("en-IN")}</b> (${plural(out.count, "staff member")}, one year) on WhatsApp or email. Access starts as soon as it's paid.</p>`);
          redraw();
        }
      });
    }
    view.onclick = async (e) => {
      const rm = e.target.closest("[data-rm]");
      if (rm && confirm("Remove this staff member? They lose access straight away. Anything they checked stays with your class.")) {
        if (await act("t_staff_remove", { teacher_id: rm.dataset.rm }, "Removed")) FB.go(location.hash);
      }
    };
  };

  /** The link parents use to join one batch on WhatsApp (their child is then linked to this batch's roll list). */
  function inviteDrawer(b) {
    const t = FB.me.teacher;
    const msg = `Dear parents, ${t.class_name} now checks tests with Flairbary. Join here to get your child's test reports on WhatsApp (${b.name}): ${b.join_link}`;
    const d = FB.drawer(`Parents' link · ${b.name}`, `<p class="muted">Share this in the ${esc(b.name)} parents' group. Each batch has its own link, so children are added to the right roll list.</p>
      <div class="linkbox"><input readonly value="${esc(b.join_link)}" id="iv-link"><button class="btn ghost small" id="iv-copy">Copy</button></div>
      <p style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(msg)}">${icon("wa")}Share on WhatsApp</a>
        <button class="btn ghost" id="iv-msg">Copy the message</button></p>`);
    $("#iv-copy", d).addEventListener("click", () => navigator.clipboard.writeText(b.join_link).then(() => toast("Link copied"), () => $("#iv-link", d).select()));
    $("#iv-msg", d).addEventListener("click", () => navigator.clipboard.writeText(msg).then(() => toast("Message copied")));
  }

  /** Settings: a tuition class's batches (owner only). */
  function batchesHtml(t) {
    const rows = (t.batches || []).map((b) => `<div class="batch-row" data-batch="${b.id}">
        <input class="b-name" value="${esc(b.name)}" maxlength="40" aria-label="Batch name">
        <select class="b-std" aria-label="Standard"><option value="">Std –</option>${[5, 6, 7, 8, 9, 10, 11, 12].map((n) => `<option value="${n}"${b.standard === n ? " selected" : ""}>Std ${n}</option>`).join("")}</select>
        <span class="b-acts"><button class="btn ghost small" data-b-save>Save</button><button class="btn ghost small" data-b-link>Parents' link</button>${t.batches.length > 1 ? `<button class="btn danger small" data-b-rm>Remove</button>` : ""}</span></div>`).join("");
    return `<section class="sheet"><header><h2>Batches</h2><span class="side-note">each has its own roll list, papers and results</span></header>
      <p class="muted">Teach the same standard at two times, or several standards? Make a batch for each. Roll numbers only need to be unique within a batch. Switch batch from the menu at the top left.</p>
      <div class="batches">${rows}</div>
      <div class="batch-row add"><input id="nb-name" placeholder="New batch, e.g. Std 8 Evening" maxlength="40" aria-label="New batch name">
        <select id="nb-std" aria-label="Standard"><option value="">Std –</option>${[5, 6, 7, 8, 9, 10, 11, 12].map((n) => `<option value="${n}">Std ${n}</option>`).join("")}</select>
        <span class="b-acts"><button class="btn small" id="nb-add">${icon("plus")}Add the batch</button></span></div></section>`;
  }
  function bindBatches(view) {
    const refresh = async () => { FB.me = await api("me"); T.home = null; T.info = null; T.results = {}; FB.refreshNav(); FB.go(location.hash); };
    const add = $("#nb-add", view);
    if (!add) return;
    add.addEventListener("click", async () => {
      const name = $("#nb-name", view).value.trim();
      const standard = $("#nb-std", view).value;
      if (!name && !standard) return toast("Give the batch a name or choose its standard.", true);
      if (await act("t_batch_save", { name, standard }, "Batch added. You're now working on it.")) refresh();
    });
    $(".batches", view).addEventListener("click", async (e) => {
      const row = e.target.closest("[data-batch]");
      if (!row) return;
      const id = row.dataset.batch;
      if (e.target.closest("[data-b-save]")) {
        if (await act("t_batch_save", { id, name: $(".b-name", row).value, standard: $(".b-std", row).value }, "Saved")) refresh();
      } else if (e.target.closest("[data-b-link]")) {
        inviteDrawer(FB.me.teacher.batches.find((b) => b.id === id));
      } else if (e.target.closest("[data-b-rm]")) {
        if (!confirm("Remove this batch from your list? Its students, papers and results are kept.")) return;
        if (await act("t_batch_remove", { id }, "Batch removed")) refresh();
      }
    });
  }

  // ---------- Settings ----------
  async function settings(view) {
    const t = FB.me.teacher;
    FB.head("Settings", "");
    const classForm = t.staff && t.staff.kind === "class"
      ? `<section class="sheet"><header><h2>Your class</h2></header><p class="muted">You work with <b>${esc(t.class_name)}</b>. The class owner manages the class details.</p></section>`
      : t.institution
      ? `<section class="sheet"><header><h2>Your division</h2><span class="side-note">${esc(t.institution.name)}</span></header>
          ${t.divisions.length ? `<p class="muted">You're checking <b>${esc((t.divisions.find((d) => d.id === t.division_id) || {}).label || "no division yet")}</b>. ${t.divisions.length > 1 ? "Switch division from the menu at the top left." : ""}</p>` : `<p class="muted">Your school hasn't added divisions yet.</p>`}</section>`
      : `<section class="sheet"><header><h2>Your class</h2></header><div class="form">
          <label class="field">Class name <small>shown on parents' reports</small><input id="cs-name" value="${esc(t.class_name || "")}" maxlength="60"></label>
          <div class="row2"><label class="field">Board<select id="cs-board">${Object.entries(FB.BOARDS).map(([k, v]) => `<option value="${k}"${t.board === k ? " selected" : ""}>${v}</option>`).join("")}</select></label>
            <label class="field">Town<input id="cs-town" value="${esc(t.town || "")}" maxlength="60"></label></div>
          <div><button class="btn" id="cs-save">Save</button></div></div></section>${batchesHtml(t)}`;
    const owner = t.class_owner && !t.institution && !t.staff;
    const logoBox = owner ? `<section class="sheet" id="logo-box"><header><h2>Logo on reports</h2><span class="side-note">Teacher Pro</span></header><p class="muted"><span class="spin"></span></p></section>` : "";
    view.innerHTML = `<div class="settings">${classForm}${logoBox}${staffSettingsHtml(t.staff)}
      <section class="sheet"><header><h2>Rules for checking</h2></header><p class="muted">How your copies are checked: spelling, units, method marks, MCQs, choice questions, half marks and more. Choose the rules you follow, or add your own.</p>
        <p><button class="btn ghost" id="cs-rules">See or change my rules</button></p></section><div id="acct"></div></div>`;
    $("#cs-rules").addEventListener("click", () => rulesDrawer(null));
    const tk = $("#st-ticket");
    if (tk) tk.addEventListener("click", () => ticketDrawer(t.staff));
    ($("#cs-save") || { addEventListener() {} }).addEventListener("click", async () => {
      const body = { class_name: $("#cs-name").value, board: $("#cs-board").value, town: $("#cs-town").value };
      if (await act("t_class_save", body, "Saved")) { FB.me = await api("me"); T.home = null; FB.refreshNav(); }
    });
    FB.accountSettings($("#acct"));
    bindBatches(view);
    if (owner) logoSettings($("#logo-box"));
  }

  /** The class's logo on parents' reports: upload, replace or remove (Teacher Pro and free trials). */
  async function logoSettings(box) {
    const r = await api("t_logo").catch(() => null);
    if (!box.isConnected) return;
    const head = `<header><h2>Logo on reports</h2></header>`;
    if (!r) { box.innerHTML = `${head}<p class="muted">The logo didn't load. Open Settings again to retry.</p>`; return; }
    if (!r.allowed) {
      box.innerHTML = `${head}${lockPanel("Your logo on every parent's report", "With Teacher Pro, parents see your class's logo at the top of each report.")}`;
      return;
    }
    box.innerHTML = `${head}<div style="display:flex;gap:18px;align-items:center;flex-wrap:wrap">
        ${r.url ? `<img src="${esc(r.url)}" alt="Your logo" style="width:96px;height:96px;object-fit:contain;border:1px solid var(--line-2);border-radius:12px;background:#fff">` : `<div class="muted" style="width:96px;height:96px;display:grid;place-items:center;border:1px dashed var(--line-2);border-radius:12px;font-size:13px;text-align:center">No logo yet</div>`}
        <div style="display:grid;gap:8px"><p class="muted" style="margin:0">A square picture works best. Parents see it at the top of each report.</p>
          <p style="margin:0;display:flex;gap:8px;flex-wrap:wrap"><label class="btn ghost small" style="cursor:pointer">${r.url ? "Change the logo" : "Upload a logo"}<input type="file" accept="image/*" id="logo-file" hidden></label>
          ${r.url ? `<button class="btn quiet small" id="logo-rm">Remove</button>` : ""}</p></div></div>`;
    $("#logo-file", box).addEventListener("change", async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        const up = await api("t_logo_upload");
        await put(up.url, await shrink(f));
        if (await act("t_logo_save", { path: up.path }, "Logo saved. It appears on parents' reports.")) logoSettings(box);
      } catch (err) { if (err.message !== "signin") toast(err.message, true); }
    });
    const rm = $("#logo-rm", box);
    if (rm) rm.addEventListener("click", async () => {
      if (confirm("Remove the logo from parents' reports?") && (await act("t_logo_remove", {}, "Logo removed"))) logoSettings(box);
    });
  }

  // ---------- Paper Maker: question papers with answer keys (opens the paper editor) ----------
  async function paperMakerView(view) {
    FB.head("Paper Maker", "Model question papers with answer keys, for the chapters you choose");
    const r = await api("paper_maker_open");
    const what = `<ul class="feat">${["Choose the standard, subject and chapters", "Pick the kinds of questions and the marks", "Get a fresh paper in your board's style, with an answer key", "Edit any question, then print or save it as a PDF"].map((x) => `<li>${icon("check")}${esc(x)}</li>`).join("")}</ul>`;
    if (r.url) {
      const left = Math.max(0, r.limit - r.used);
      view.innerHTML = `<section class="sheet"><header><h2>Make a question paper</h2><span class="chip ok">${left} of ${r.limit} left this month</span></header>
        ${what}
        ${r.reason === "limit" ? `<p class="notice"><span>You've made ${r.limit} papers this month. You can still open and print them; new ones from the 1st.</span></p>` : ""}
        <p style="margin:16px 0 0"><a class="btn scan" href="${esc(r.url)}">${icon("print")}Open Paper Maker</a></p>
        <p class="muted" style="margin:12px 0 0;font-size:14px">Every question is newly written for you. Check each question and the answer key before you use the paper.</p></section>`;
      return;
    }
    const why = {
      off: ["Paper Maker is switched off for now.", ""],
      need_pro: ["Paper Maker is an add-on for Teacher Pro.", r.who === "staff" ? "" : waLink("I'd like Teacher Pro and Paper Maker for my class")],
      need_addon: ["Paper Maker isn't switched on for your class yet.", r.who === "staff" ? "" : waLink("I'd like Paper Maker for my class")],
      standard_not_enabled: ["Paper Maker isn't switched on for your school's standards yet.", ""],
    }[r.reason] || ["Paper Maker isn't available right now.", ""];
    const ask = r.who === "staff" ? "Please ask your class owner to switch it on." : r.who === "school" ? "Please ask your school office to switch it on." : "";
    view.innerHTML = `<section class="sheet"><header><h2>Make a question paper</h2><span class="chip">${icon("lock")}Not on yet</span></header>
      ${what}
      <p class="notice"><span>${esc(why[0])}${ask ? ` ${esc(ask)}` : ""}</span></p>
      ${why[1] ? `<p style="margin:6px 0 0"><a class="btn scan" href="${why[1]}" target="_blank" rel="noopener">${icon("wa")}Ask us to switch it on</a></p>` : ""}</section>`;
  }

  // ---------- checking one copy (#/check/<copy>; the link in the teacher's WhatsApp message) ----------
  // The answer pages on one side (one page at a time, swipe or arrows, red-pen marks where Flairbary knows the
  // place), the answers it wasn't sure about on the other: the question, what the student wrote as Flairbary read
  // it, the expected answer and the marks. Accept, or change a mark; then the next copy that needs a check opens.
  T.ck = {};
  async function checkView(view, params) {
    const id = params[0];
    if (!id) return FB.go("#/papers");
    let v;
    try {
      v = await api("copy_view", { copy_id: id });
    } catch (e) {
      if (e.message === "signin") throw e;
      FB.head("Check a copy", "");
      view.innerHTML = `<div class="sheet empty"><h3>This copy didn't open</h3><p>${esc(e.message)}</p><p>If it belongs to another class, switch class first.</p><a class="btn" href="#/papers">Papers and results</a></div>`;
      return;
    }
    const c = v.copy;
    const p = v.paper;
    const st = T.ck[id] = T.ck[id] || { page: null, focus: null };
    const scheme = new Map(p.scheme.map((x) => [nqOf(x.q), x]));
    const penOf = new Map(v.pens.map((x) => [nqOf(x.q), x]));
    const flagged = c.marks.filter((m) => m.flagged);
    const others = c.marks.filter((m) => !m.flagged);
    const pos = v.copies.findIndex((x) => x.id === id);
    const prev = pos > 0 ? v.copies[pos - 1] : null;
    const next = pos >= 0 && pos < v.copies.length - 1 ? v.copies[pos + 1] : null;
    const waiting = v.copies.filter((x) => x.check);
    const nextWaiting = () => [...v.copies.slice(pos + 1), ...v.copies.slice(0, Math.max(0, pos))].find((x) => x.check && x.id !== id) || null;
    const label = (q) => String(q).replace(/^q\.?\s*/i, "");
    FB.head(`Roll ${c.roll}${c.name ? ` · ${c.name}` : ""}`,
      `${esc(subjectName(p.subject))} test${p.created_at ? ` · ${esc(dt(p.created_at))}` : ""} · ${c.total != null ? `<b>${esc(c.total)}/${esc(c.max_total)}</b>` : esc(statusText(c.status))}${waiting.length ? ` · <span style="color:#b42323;font-weight:700">${plural(waiting.length, "copy", "copies")} to check</span>` : ""}`,
      `<a class="btn ghost" href="#/papers/${esc(p.id)}/results">Result sheet</a>`);

    const marksSet = (m) => {
      const whole = m.max <= 6 ? Array.from({ length: Math.floor(m.max) + 1 }, (_, k) => k) : [0, m.max];
      return `<div class="set" role="group" aria-label="Marks for Q${esc(label(m.q))}">${whole.map((x) => `<button type="button" class="mk-v" data-v="${x}" aria-pressed="${x === m.awarded}">${x}</button>`).join("")}
        <input type="number" min="0" max="${m.max}" step="0.5" value="${m.awarded}" aria-label="Marks for Q${esc(label(m.q))}"> <span class="muted">of ${esc(m.max)}</span></div>`;
    };
    // The answer itself, cut out of the page (where Flairbary knows its place): beside the marks, on any screen.
    const crop = (m) => {
      const pen = penOf.get(nqOf(m.q));
      const url = pen && v.pages[pen.page - 1];
      if (!url) return "";
      const [t, l, b, r] = pen.box;
      const box = [Math.max(0, t - 30), Math.max(0, l - 25), Math.min(1000, b + 30), Math.min(1000, r + 25)];
      return `<button type="button" class="ck-crop" data-show data-box="${box.join(",")}" aria-label="Q${esc(label(m.q))} on page ${pen.page}: show on the page"><img src="${esc(url)}" alt=""></button>`;
    };
    const edit = (m) => `${marksSet(m)}
        <input type="text" class="reason" maxlength="200" placeholder="Why, if you change it (optional, helps Flairbary learn)" aria-label="Why the mark changed">
        <div class="acts"><button type="button" class="btn small" data-save>Save Q${esc(label(m.q))}</button>${penOf.get(nqOf(m.q)) ? `<button type="button" class="btn quiet small" data-show>Show on the page</button>` : ""}</div>`;
    const card = (m) => {
      const s = scheme.get(nqOf(m.q)) || {};
      return `<article class="ckq${m.flagged ? " flag" : ""}" data-q="${esc(m.q)}">
        <header><span class="q">Q${esc(label(m.q))}</span>${m.flagged ? `<span class="chip red">Check</span>` : ""}${m.counted ? "" : `<span class="chip">not counted</span>`}<span class="m${m.awarded >= m.max ? " full" : ""}">${esc(m.awarded)}/${esc(m.max)}</span></header>
        ${m.flagged && m.why ? `<p class="why">${esc(m.why)}</p>` : ""}
        ${s.question ? `<p class="qtext">${esc(s.question)}</p>` : ""}
        ${m.flagged ? crop(m) : ""}
        <dl>${m.read ? `<dt>The answer</dt><dd class="read">${esc(m.read)}</dd>` : ""}
          ${s.answer ? `<dt>Expected</dt><dd>${esc(s.answer)}</dd>` : ""}
          ${s.points && s.points.length ? `<dt>Marks for</dt><dd>${esc(s.points.join("\n"))}</dd>` : ""}
          ${m.lost ? `<dt>Marks lost</dt><dd>${esc(m.lost)}${m.kind && FB.KINDS[m.kind] ? ` <span class="kind">${esc(FB.KINDS[m.kind])}</span>` : ""}</dd>` : m.good ? `<dt>Done well</dt><dd>${esc(m.good)}</dd>` : ""}</dl>
        ${FB.steps(m.steps)}
        ${m.flagged ? edit(m) : `<details class="ck-edit"><summary>Change the marks</summary>${edit(m)}</details>`}</article>`;
    };
    const bar = c.to_confirm
      ? `<span class="grow"><b>${plural(flagged.length, "answer")}</b> ${flagged.length === 1 ? "waits" : "wait"} for your check: accept the marks, or change one.</span><button class="btn" id="ck-ok">${icon("check")}Marks are right</button>`
      : nextWaiting()
      ? `<span class="grow">This copy is checked.</span><a class="btn" href="#/check/${esc(nextWaiting().id)}">Next copy to check · roll ${esc(nextWaiting().roll)}</a>`
      : `<span class="grow">${waiting.length ? "" : "Every copy of this test is checked."}${p.to_send ? ` ${plural(p.to_send, "report")} ${p.to_send === 1 ? "is" : "are"} ready for parents.` : ""}</span>${p.to_send ? `<button class="btn" id="ck-send">Send to parents</button>` : `<a class="btn ghost" href="#/papers/${esc(p.id)}/results">Result sheet</a>`}`;
    view.innerHTML = `<div class="ck-top">${prev ? `<a class="btn quiet small" href="#/check/${esc(prev.id)}">‹ Roll ${esc(prev.roll)}</a>` : `<span></span>`}
        <span class="grow muted" style="text-align:center">Copy ${pos + 1} of ${v.copies.length}, in roll order</span>
        ${next ? `<a class="btn quiet small" href="#/check/${esc(next.id)}">Roll ${esc(next.roll)} ›</a>` : `<span></span>`}</div>
      <div class="ck-grid"><section class="sheet ck-pages"><header><h2>The answer pages</h2><span class="side-note">${plural(v.pages.length, "page")}</span></header>
          ${v.pages.length ? `<div id="ck-pager"></div>` : `<p class="muted">The photos of this copy are no longer kept.</p>`}
          ${v.checked ? `<p style="margin:12px 0 0"><a class="btn ghost small" href="${esc(v.checked)}" target="_blank" rel="noopener">${icon("papers")}The pen-checked copy (PDF)</a> <span class="muted">${c.held ? "what parents will get" : "what parents got"}</span></p>` : ""}</section>
        <div class="ck-side">
          <div class="ck-bar">${bar}</div>
          ${flagged.length ? flagged.map(card).join("") : ""}
          ${others.length ? (flagged.length ? `<details class="ck-more"><summary>The other answers (${others.length})</summary><div class="ck-side" style="margin-top:8px">${others.map(card).join("")}</div></details>` : others.map(card).join("")) : ""}
          ${!c.marks.length ? `<div class="wait">${esc(statusText(c.status))}: the marks appear here when it's checked.</div>` : ""}
        </div></div>`;
    // Each cut-out shows just its answer: the photo is sized and moved so the box fills the frame.
    $$(".ck-crop", view).forEach((b) => {
      const [t, l, bt, r] = b.dataset.box.split(",").map(Number);
      const fw = (r - l) / 1000, fh = (bt - t) / 1000;
      const img = $("img", b);
      img.style.width = `${100 / fw}%`;
      img.style.left = `${-(l / 10) / fw}%`;
      img.style.top = `${-(t / 10) / fh}%`;
      // A tall answer is shown narrower rather than cut off: at most 420 pixels high.
      const fit = () => {
        if (!img.naturalWidth) return;
        const ar = (img.naturalWidth * fw) / (img.naturalHeight * fh);
        b.style.aspectRatio = String(ar);
        b.style.maxWidth = `${Math.round(420 * ar)}px`;
      };
      if (img.complete) fit(); else img.addEventListener("load", fit);
    });

    // The pages, with the red pen where Flairbary knows the place of each answer.
    let pg = null;
    const pct = (x) => `${(x / 10).toFixed(2)}%`;
    const drawPens = (i, fig) => {
      for (const pen of v.pens.filter((x) => x.page === i + 1)) {
        const [t, l, b, r] = pen.box;
        if (pen.ok) fig.insertAdjacentHTML("beforeend", `<span class="rp-tick" style="top:${pct(t)};left:min(${pct(r)},92%)" title="Q${esc(label(pen.q))}: full marks">✓</span>`);
        else {
          const focus = st.focus && nqOf(pen.q) === nqOf(st.focus);
          fig.insertAdjacentHTML("beforeend", `<span class="rp-ring${focus ? " focus" : ""}" style="top:${pct(t)};left:${pct(l)};width:${pct(r - l)};height:${pct(b - t)}" title="Q${esc(label(pen.q))}"></span>
            <span class="rp-score" style="top:${pct(t)};left:min(${pct(r)},86%)">${esc(pen.awarded)}/${esc(pen.max)}</span>`);
        }
      }
    };
    if (v.pages.length) {
      const firstFlag = flagged.map((m) => penOf.get(nqOf(m.q))).find(Boolean);
      const start = st.page != null ? st.page : firstFlag ? firstFlag.page - 1 : 0;
      if (!st.focus && flagged.length) st.focus = flagged[0].q;
      pg = FB.pager($("#ck-pager", view), v.pages.map((url) => ({ url, kind: "image" })), {
        start: Math.min(start, v.pages.length - 1),
        draw: drawPens,
        onChange: (i) => (st.page = i),
      });
    }

    // After a copy is settled, the next one that needs a check opens.
    const settled = () => {
      const n = nextWaiting();
      delete T.ck[id];
      if (n) { toast(`Saved. Next copy to check: roll ${n.roll}`); FB.go(`#/check/${n.id}`); }
      else { toast("Saved. Every copy of this test is checked."); FB.softRefresh(true); }
    };
    view.addEventListener("click", async (e) => {
      const art = e.target.closest(".ckq");
      const vbtn = e.target.closest(".mk-v");
      if (vbtn && art) {
        $$(".mk-v", art).forEach((b) => b.setAttribute("aria-pressed", String(b === vbtn)));
        $("input[type=number]", art).value = vbtn.dataset.v;
        return;
      }
      if (e.target.closest("[data-show]") && art) {
        const pen = penOf.get(nqOf(art.dataset.q));
        st.focus = art.dataset.q;
        if (pen && pg) {
          // The page with this answer, its ring standing out.
          if (pg.index() !== pen.page - 1) pg.go(pen.page - 1);
          else pg.redraw();
          $("#ck-pager", view).scrollIntoView({ behavior: "smooth", block: "start" });
        }
        return;
      }
      if (e.target.closest("[data-save]") && art) {
        const m = c.marks.find((x) => x.q === art.dataset.q);
        const mark = Number($("input[type=number]", art).value);
        if (!Number.isFinite(mark) || mark < 0 || mark > m.max) return toast(`Enter marks from 0 to ${m.max}.`, true);
        const btn = e.target.closest("[data-save]");
        btn.disabled = true;
        const r = await act("copy_fix", { copy_id: id, q: m.q, mark, reason: $(".reason", art).value }, mark === m.awarded ? "Kept" : "Mark saved");
        btn.disabled = false;
        if (!r) return;
        // Saving clears the changed fields, so the page can be drawn again with the new marks.
        $$("input", view).forEach((x) => { x.value = x.defaultValue; });
        if (c.to_confirm && !r.to_confirm) return settled();
        return FB.softRefresh(true);
      }
      if (e.target.closest("#ck-ok")) {
        const b = e.target.closest("#ck-ok");
        b.disabled = true;
        if (await act("copy_ok", { copy_id: id }, c.held ? "Marks accepted" : "Marks accepted; the parent gets them now")) return settled();
        b.disabled = false;
      }
      if (e.target.closest("#ck-send")) {
        const b = e.target.closest("#ck-send");
        b.disabled = true;
        const r = await act("send_reports", { paper_id: p.id });
        if (r) { toast(r.sent ? `Sent ${plural(r.sent, "report")} to parents` : "Nothing was ready to send"); FB.softRefresh(true); } else b.disabled = false;
      }
    });
    view.addEventListener("input", (e) => {
      const art = e.target.closest(".ckq");
      if (art && e.target.type === "number") $$(".mk-v", art).forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.v) === Number(e.target.value))));
    });
  }

  FB.views.teacher = {
    short: "Teacher",
    ident: (me) => { const t = me.teacher; const sw = switcher(t); return `<b>${esc(t.institution ? t.institution.name : t.class_name)}</b>${sw || `<span>${esc([stdLabel(t), FB.BOARDS[t.board]].filter(Boolean).join(" · "))}</span>`}<span class="chip">${esc(t.plan.kind === "trial" ? "Free trial" : t.plan.kind === "institution" ? "School plan" : t.plan.name)}</span>`; },
    mobileTitle: (me) => `<b>${esc(me.teacher.institution ? me.teacher.institution.name : me.teacher.class_name)}</b>${switcher(me.teacher, "m") || `<span>${esc(stdLabel(me.teacher))}</span>`}`,
    // Class owners (tuition) also manage their staff.
    get nav() {
      const t = FB.me && FB.me.teacher;
      const owner = t && t.class_owner && !t.institution;
      return [
        { id: "today", label: "Today", icon: "today" },
        { id: "papers", label: "Papers and results", icon: "papers" },
        { id: "students", label: "Students", icon: "students" },
        { id: "planner", label: "Planner", icon: "planner" },
        { id: "papermaker", label: "Paper Maker", icon: "print" },
        ...(owner ? [{ id: "staff", label: "Staff", icon: "staff" }] : []),
        { id: "plan", label: "Your plan", icon: "plan" },
        { id: "settings", label: "Settings", icon: "settings" },
      ];
    },
    tabs: [
      { id: "today", label: "Today", icon: "today" },
      { id: "papers", label: "Papers", icon: "papers" },
      { fab: true, href: "#/today", attrs: 'data-scan=""', label: "Scan", icon: "camera" },
      { id: "students", label: "Students", icon: "students" },
      { id: "planner", label: "Planner", icon: "planner" },
    ],
    counts: () => (T.home && T.home.to_confirm ? { papers: T.home.to_confirm } : {}),
    // Pages that follow papers, scans and marks as they come in (app.js, live updates).
    live: ["today", "papers", "students", "check"],
    routes: {
      today,
      papers,
      check: checkView,
      students,
      planner,
      papermaker: paperMakerView,
      plan: planView,
      settings,
      staff: (view) => FB.staffPage(view, "t"),
      scan: async (view) => { await today(view); history.replaceState(null, "", "#/today"); openScanner(null); },
    },
  };
})();
