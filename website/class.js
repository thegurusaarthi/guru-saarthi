// Flairbary class page for free web trials: roll list, question paper, scanner, marks.
// The private link (#t=...) is remembered on this device, so the teacher can come back to flairbary.in/class.html.
(() => {
  "use strict";
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const KEY = "fb_class";
  const store = {
    get() {
      try { return localStorage.getItem(KEY); } catch { return null; }
    },
    set(v) {
      try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch { /* private mode */ }
    },
  };
  const SUBJECTS = { science: "Science", maths: "Maths", english: "English", hindi: "Hindi", marathi: "Marathi", sanskrit: "Sanskrit", history: "History", geography: "Geography" };
  const subjectName = (s) => SUBJECTS[s] || s || "Paper";
  const date = (iso) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

  let token = null;
  let info = null;
  let paperId = null; // selected paper
  let results = null;
  let poll = null;

  function toast(text, bad = false) {
    const t = document.createElement("div");
    t.className = `toast${bad ? " bad" : ""}`;
    t.setAttribute("role", "status");
    t.textContent = text;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 3200);
  }

  async function call(action, body = {}) {
    let res;
    try {
      res = await fetch("/api/class", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ t: token, action, ...body }),
      });
    } catch {
      throw new Error("No internet connection. Please try again.");
    }
    const j = await res.json().catch(() => ({}));
    if (res.status === 401) {
      ended(j.error === "ended");
      throw new Error("ended");
    }
    if (!res.ok) throw new Error(j.error || "Something went wrong. Please try again.");
    return j;
  }
  async function act(action, body, done) {
    try {
      const r = await call(action, body);
      if (done) toast(done);
      return r;
    } catch (e) {
      if (e.message !== "ended") toast(e.message, true);
      throw e;
    }
  }

  function ended(trialOver) {
    clearInterval(poll);
    $("#app").hidden = true;
    $("#left").hidden = true;
    $("#ended").hidden = false;
    if (!trialOver) {
      $("#endedTitle").textContent = "This link doesn't work";
      $("#endedText").textContent = "Open the link from your trial message again, or ask us for a new one: help@flairbary.in, +91 98205 43299.";
    }
    store.set(null);
  }

  // ---------- render ----------
  function render() {
    const t = info.trial;
    $("#title").textContent = t.class_name;
    $("#sub").textContent = `${t.teacher_name}${t.standard ? ` · Std ${t.standard}` : ""}${t.board ? ` · ${t.board === "STATE" ? "State board" : t.board}` : ""}`;
    $("#left").hidden = false;
    $("#left").textContent = `Free trial · ${t.days_left} day${t.days_left === 1 ? "" : "s"} left`;
    document.title = `${t.class_name} – Flairbary`;

    // 1. roll list
    const n = info.students.length;
    $("#s1").classList.toggle("done", n > 0);
    $("#s1state").textContent = n ? `${n} student${n === 1 ? "" : "s"}` : "Not added yet";
    $("#roster").innerHTML = info.students.map((s) => `<span class="chip"><b>${esc(s.roll)}</b>${s.name ? ` ${esc(s.name)}` : ""}</span>`).join("");
    if (!n) $("#addRoll").open = true;

    // 2. paper
    if (!paperId || !info.papers.some((p) => p.id === paperId)) paperId = info.papers[0] ? info.papers[0].id : null;
    const p = info.papers.find((x) => x.id === paperId);
    $("#paperTabs").innerHTML = info.papers.length
      ? info.papers.map((x) => `<button data-paper="${x.id}" class="${x.id === paperId ? "on" : ""}"><b>${esc(subjectName(x.subject))}</b><br><small class="muted">${esc(date(x.created_at))} · ${x.copies.all} copies</small></button>`).join("") +
        `<button data-paper="new" class="${paperId ? "" : "on"}">+ New paper</button>`
      : "";
    $("#paperNew").hidden = Boolean(p);
    $("#s2").classList.toggle("done", Boolean(p && p.scheme_approved));
    $("#s2state").textContent = !p ? "Not added yet" : p.scheme_approved ? `${p.scheme_total} marks · approved` : p.scheme ? "Check the marking scheme" : "Reading the paper…";
    $("#scheme").innerHTML = !p ? "" : !p.scheme
      ? `<div class="wait"><span class="spin"></span><span>Reading your question paper and making the marking scheme. This takes about a minute.</span></div>`
      : `<p class="muted">${p.scheme_approved ? "This is the marking scheme. You can still change the marks for a question." : "Check the marks for each question, then approve. Copies are marked with this scheme."}</p>
         <p class="muted">Students answer in their own words: an answer gets full marks when the idea is right. Tick <b>Exact</b> for questions that need the exact words (definitions, terms).</p>
         <table><tr><th>Q</th><th>Marks</th><th>Exact</th><th>What earns the marks</th></tr>${
           p.scheme.map((s) => `<tr><td><b>${esc(s.q)}</b></td><td><input type="number" min="0.5" max="100" step="0.5" value="${s.max}" data-q="${esc(s.q)}" aria-label="Marks for question ${esc(s.q)}"></td><td><input type="checkbox" class="ex" data-exact="${esc(s.q)}"${s.exact ? " checked" : ""} aria-label="Question ${esc(s.q)} needs exact wording"></td><td class="muted">${s.topic ? `<b>${esc(s.topic)}</b> · ` : ""}${esc(s.points.join("; "))}</td></tr>`).join("")
         }</table>
         <p class="row"><button class="btn${p.scheme_approved ? " alt" : " go"}" id="schemeOk">${p.scheme_approved ? "Save changes" : "Approve the scheme"}</button>
         <button class="btn alt small" id="reread">Read the paper again</button></p>`;

    // 3. scans
    const scans = info.scans.filter((s) => !p || s.paper_id === p.id);
    $("#s3").classList.toggle("done", scans.some((s) => !s.open));
    $("#s3state").textContent = !p ? "Add a paper first" : scans.length ? `${scans.length} scan${scans.length === 1 ? "" : "s"}` : "";
    $("#scanStart").disabled = !p || !n;
    $("#scanWhy").textContent = !n ? "The scanner opens once the roll list (step 1) is added, so it can sort copies by roll number."
      : !p ? "The scanner opens once the question paper (step 2) is uploaded." : "";
    $("#scans").innerHTML = scans.length
      ? `<table>${scans.map((s) => `<tr><td><b>${esc(s.label)}</b><br><small class="muted">${esc(date(s.created_at))}</small></td>
          <td>${s.open ? "Scanning" : s.status === "sorted" ? "Sorted" : "Sorting…"}</td>
          <td>${s.status === "sorted" ? `<button class="btn alt small" data-review="${s.id}">Check the sorting</button>` : ""}</td></tr>`).join("")}</table>`
      : "";

    // 4. marks
    $("#s4state").textContent = p ? `${p.copies.done} checked${p.copies.to_confirm ? ` · ${p.copies.to_confirm} to confirm` : ""}${p.copies.checking ? ` · ${p.copies.checking} being checked` : ""}${p.copies.to_send ? ` · ${p.copies.to_send} to send` : ""}` : "";
    $("#s4").classList.toggle("done", Boolean(p && p.copies.all && !p.copies.checking && !p.copies.to_confirm));
  }

  function renderResults() {
    const el = $("#results");
    if (!results || !results.rows.length) {
      el.innerHTML = `<p class="muted">Marks appear here as copies are checked, usually within a few minutes of scanning.</p>`;
      return;
    }
    const r = results;
    const status = (row) =>
      row.status === "photo_rejected" ? `<span class="flag">Photo unclear: scan again</span>`
      : row.status === "over_limit" ? `<span class="flag">Over the copy limit</span>`
      : row.total === null ? `<span class="muted">Checking…</span>`
      : row.to_confirm ? `<span class="flag">Please confirm</span>`
      : row.held ? `<span class="muted">Not sent yet</span>` : "";
    const openIds = new Set([...el.querySelectorAll("details[open]")].map((d) => d.dataset.copy));
    const p = info && info.papers.find((x) => x.id === paperId);
    const toSend = p ? p.copies.to_send : 0, waits = p ? p.copies.held_check : 0;
    el.innerHTML = `${toSend ? `<div class="sendbox"><p><b>${toSend} ${toSend === 1 ? "report is" : "reports are"} ready.</b> Parents get the marks and the checked copy after you send them.${waits ? ` ${waits} ${waits === 1 ? "copy still needs" : "copies still need"} your check and will wait.` : ""}</p><button class="btn go" id="sendParents">Send to parents</button></div>` : ""}<div class="summary">
        <div><b>${r.rows.filter((x) => x.total !== null).length}</b><span>copies checked</span></div>
        <div><b>${r.average_pct ?? "–"}${r.average_pct !== null ? "%" : ""}</b><span>class average</span></div>
        <div><b>${r.rows.filter((x) => x.to_confirm).length}</b><span>answers to confirm</span></div>
        <div><b>${r.missing.length}</b><span>students without a copy</span></div>
      </div>
      ${r.missing.length ? `<p class="muted">No copy yet for roll ${r.missing.slice(0, 30).map(esc).join(", ")}${r.missing.length > 30 ? "…" : ""}.</p>` : ""}
      ${r.rows.map((row) => `<details class="copy" data-copy="${row.id}"${openIds.has(row.id) ? " open" : ""}>
        <summary><span class="roll">${esc(row.roll)}</span><span>${esc(row.name || "")} ${status(row)}</span>
          <span class="score">${row.total !== null ? `${row.total}/${row.max_total}` : ""}</span></summary>
        ${row.marks.map((m) => `<div class="q${m.flagged ? " flagged" : ""}"><b>Q${esc(m.q)}</b><span class="m">${m.awarded}/${m.max}</span>
          <div>${m.good ? `✓ ${esc(m.good)}<br>` : ""}${m.lost ? `<span class="muted">Lost: ${esc(m.lost)}</span>` : ""}${m.steps && m.steps.length ? `<br><small class="muted">${m.steps.map((x) => `${x.awarded >= x.max ? "✓" : x.awarded > 0 ? "½" : "✗"} ${esc(x.step)} ${esc(x.awarded)}/${esc(x.max)}`).join(" · ")}</small>` : ""}
          ${m.flagged ? `<div class="muted">⚠️ ${esc(m.why || "Please check this answer")}</div>` : ""}
          ${m.flagged ? "" : `<button class="edit" data-edit>Change marks</button>`}
          <div class="fix"${m.flagged ? "" : " hidden"}><input type="number" min="0" max="${m.max}" step="0.5" value="${m.awarded}" aria-label="Marks for Q${esc(m.q)}">
            <input type="text" maxlength="200" placeholder="Why (optional, helps Flairbary learn)" aria-label="Reason">
            <button class="btn small${m.flagged ? " go" : " alt"}" data-fix="${esc(m.q)}">${m.flagged ? "Confirm" : "Change"}</button></div></div></div>`).join("")}
        <p class="row">${row.to_confirm ? `<button class="btn small" data-ok>Accept all marks</button>` : ""}
          ${row.pages ? `<button class="btn alt small" data-pages>See the pages</button>` : ""}
          ${row.weakest_topic ? `<span class="muted">Weakest topic: ${esc(row.weakest_topic)}</span>` : ""}</p>
        <div class="pages"></div>
      </details>`).join("")}`;
  }

  // ---------- data ----------
  async function load() {
    info = await call("info");
    render();
    const p = info.papers.find((x) => x.id === paperId);
    if (p && p.copies.all) {
      results = await call("results", { paper_id: p.id });
      renderResults();
    } else {
      results = null;
      renderResults();
    }
    const busy = info.papers.some((x) => !x.scheme || x.copies.checking) || info.scans.some((s) => s.status === "sorting" || s.open);
    clearInterval(poll);
    if (busy) poll = setInterval(() => load().catch(() => {}), 15000);
  }

  // ---------- images ----------
  async function shrink(file) {
    const max = 2000;
    let bmp;
    try {
      bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch {
      throw new Error(`Couldn't open ${file.name}. Use JPG or PNG photos.`);
    }
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.85));
  }
  async function put(url, blob) {
    const r = await fetch(url, { method: "PUT", headers: { "content-type": "image/jpeg", "x-upsert": "true" }, body: blob });
    if (!r.ok) throw new Error("A photo didn't upload. Check your internet and try again.");
  }

  // ---------- events ----------
  $("#subject").addEventListener("change", (e) => ($("#otherWrap").hidden = e.target.value !== "other"));

  $("#rollSave").addEventListener("click", async () => {
    const text = $("#rollText").value;
    if (!text.trim()) return toast("Type the roll numbers first.", true);
    const r = await act("students_save", { text }, null);
    toast(`${r.saved} student${r.saved === 1 ? "" : "s"} saved`);
    $("#rollText").value = "";
    $("#addRoll").open = false;
    load();
  });

  $("#paperTabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-paper]");
    if (!b) return;
    paperId = b.dataset.paper === "new" ? null : b.dataset.paper;
    if (!paperId) {
      $("#paperNew").hidden = false;
      $("#scheme").innerHTML = "";
      [...$("#paperTabs").children].forEach((x) => x.classList.toggle("on", x === b));
      return;
    }
    load();
  });

  $("#paperUp").addEventListener("click", async (e) => {
    const q = [...$("#qFiles").files];
    const k = [...$("#kFiles").files];
    if (!q.length) return toast("Choose the photos of the question paper.", true);
    if (q.length > 12 || k.length > 12) return toast("Up to 12 photos each.", true);
    const sel = $("#subject").value;
    const subject = sel === "other" ? $("#otherSubject").value.trim() : sel;
    if (!subject) return toast("Type the subject name.", true);
    const btn = e.currentTarget;
    btn.disabled = true;
    const bar = $("#upBar");
    bar.hidden = false;
    const fill = bar.querySelector("i");
    try {
      const r = await call("paper_new", { subject, question_pages: q.length, key_pages: k.length });
      const jobs = [...q.map((f, i) => [f, r.question_urls[i]]), ...k.map((f, i) => [f, r.key_urls[i]])];
      let done = 0;
      for (const [f, url] of jobs) {
        await put(url, await shrink(f));
        fill.style.width = `${Math.round((++done / jobs.length) * 100)}%`;
      }
      await call("paper_ready", { paper_id: r.paper_id });
      paperId = r.paper_id;
      $("#qFiles").value = "";
      $("#kFiles").value = "";
      toast("Paper uploaded. Reading it now…");
      await load();
    } catch (err) {
      if (err.message !== "ended") toast(err.message, true);
    } finally {
      btn.disabled = false;
      bar.hidden = true;
      fill.style.width = "0";
    }
  });

  $("#scheme").addEventListener("click", async (e) => {
    if (e.target.id === "schemeOk") {
      const max = {};
      const exact = {};
      $("#scheme").querySelectorAll("input[data-q]").forEach((i) => (max[i.dataset.q] = Number(i.value)));
      $("#scheme").querySelectorAll("input[data-exact]").forEach((i) => (exact[i.dataset.exact] = i.checked));
      const r = await act("scheme_save", { paper_id: paperId, max, exact }, null);
      toast(`Scheme approved · ${r.total} marks`);
      load();
    } else if (e.target.id === "reread") {
      await act("paper_ready", { paper_id: paperId }, "Reading the paper again…");
      load();
    }
  });

  $("#scanStart").addEventListener("click", async () => {
    const p = info.papers.find((x) => x.id === paperId);
    if (p && !p.scheme_approved && !confirm("The marking scheme isn't approved yet. Scan anyway? Copies will wait for the scheme.")) return;
    const win = window.open("", "_blank");
    try {
      const r = await act("scan_start", { paper_id: paperId }, null);
      if (win) win.location.href = r.link;
      else location.href = r.link;
      load();
    } catch {
      if (win) win.close();
    }
  });

  $("#scans").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-review]");
    if (!b) return;
    const win = window.open("", "_blank");
    try {
      const r = await act("review_link", { session_id: b.dataset.review }, null);
      if (win) win.location.href = r.link;
      else location.href = r.link;
    } catch {
      if (win) win.close();
    }
  });

  /** One photo with the red-pen marks over it: a tick on full marks, a circle with the marks and a note where marks were lost. */
  function redpenPage(u, i, pens) {
    const pct = (v) => `${(v / 10).toFixed(2)}%`;
    const mine = pens.filter((p) => p.page === i + 1).map((p) => {
      const [t, l, b, r] = p.box;
      if (p.ok) return `<span class="rp-tick" style="top:${pct(t)};left:min(${pct(r)},92%)">✓</span>`;
      return `<span class="rp-ring" style="top:${pct(t)};left:${pct(l)};width:${pct(r - l)};height:${pct(b - t)}"></span>
        <span class="rp-score" style="top:${pct(t)};left:min(${pct(r)},86%)">${esc(p.awarded)}/${esc(p.max)}</span>`;
    }).join("");
    return `<figure class="rp"><a href="${esc(u)}" target="_blank" rel="noopener"><img src="${esc(u)}" alt="Page ${i + 1}" loading="lazy"></a>${mine}</figure>`;
  }

  $("#results").addEventListener("click", async (e) => {
    const d = e.target.closest("details.copy");
    if (!d) return;
    const copyId = d.dataset.copy;
    const edit = e.target.closest("[data-edit]");
    if (edit) {
      edit.hidden = true;
      edit.nextElementSibling.hidden = false;
      edit.nextElementSibling.querySelector("input").focus();
      return;
    }
    const fix = e.target.closest("[data-fix]");
    if (fix) {
      const box = fix.parentElement;
      const mark = Number(box.querySelector("input[type=number]").value);
      const reason = box.querySelector("input[type=text]").value;
      await act("copy_fix", { copy_id: copyId, q: fix.dataset.fix, mark, reason }, "Saved");
      load();
    } else if (e.target.closest("[data-ok]")) {
      await act("copy_ok", { copy_id: copyId }, "Marks accepted");
      load();
    } else if (e.target.closest("[data-pages]")) {
      const r = await act("copy_pages", { copy_id: copyId }, null);
      d.querySelector(".pages").innerHTML = (r.checked ? `<p><a class="btn alt small" href="${esc(r.checked)}" target="_blank" rel="noopener">Open the checked copy (PDF)</a></p>` : "") +
        r.pages.map((u, i) => redpenPage(u, i, r.pens || [])).join("");
    }
  });
  $("#results").addEventListener("click", async (e) => {
    const b = e.target.closest("#sendParents");
    if (!b) return;
    b.disabled = true;
    const r = await act("send_reports", { paper_id: paperId }, null);
    if (r) toast(r.sent ? `Sent ${r.sent} ${r.sent === 1 ? "report" : "reports"} to parents` : "Nothing was ready to send");
    load();
  });

  // ---------- sign-in with a password (the full Flairbary app) ----------
  $("#mkLogin").addEventListener("click", async (e) => {
    e.currentTarget.disabled = true;
    try {
      const r = await call("login_link");
      location.href = r.link;
    } catch (err) {
      if (err.message !== "ended") toast(err.message, true);
      e.currentTarget.disabled = false;
    }
  });

  // ---------- chapters taught and the next test ----------
  let taughtData = null;
  const syllabusCache = {};
  async function loadTaught() {
    taughtData = await call("taught");
    const opts = taughtData.subjects.map((k) => `<option value="${k}">${esc(SUBJECTS[k] || k)}</option>`).join("");
    for (const id of ["#tSubject", "#xSubject"]) {
      const sel = $(id);
      const keep = sel.value;
      sel.innerHTML = opts;
      const p = info && info.papers.find((x) => x.id === paperId);
      sel.value = keep || (p && SUBJECTS[p.subject] ? p.subject : "maths");
    }
    $("#xDate").min = new Date().toISOString().slice(0, 10);
    renderTests();
    await renderTicks();
  }
  async function renderTicks() {
    const subject = $("#tSubject").value;
    if (!(subject in syllabusCache)) {
      syllabusCache[subject] = [];
      try {
        syllabusCache[subject] = (await call("syllabus", { subject })).topics || [];
      } catch { /* no syllabus: free text only */ }
    }
    const taught = taughtData.taught.filter((x) => x.subject_key === subject);
    const isTaught = (topic) => taught.some((x) => x.topic.toLowerCase() === topic.toLowerCase());
    const all = [...syllabusCache[subject]];
    for (const x of taught) if (!all.some((a) => a.toLowerCase() === x.topic.toLowerCase())) all.push(x.topic);
    $("#tList").innerHTML = all.length
      ? all.map((topic) => `<label><input type="checkbox" data-topic="${esc(topic)}"${isTaught(topic) ? " checked" : ""}>${esc(topic)}</label>`).join("")
      : `<p class="muted">No chapters yet. Add the ones your class has done.</p>`;
  }
  function renderTests() {
    const rows = taughtData.tests;
    $("#tests").innerHTML = rows.length
      ? `<table>${rows.map((x) => `<tr><td><b>${esc(SUBJECTS[x.subject_key] || x.subject_key)}</b></td><td>${esc(new Date(x.test_on + "T12:00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" }))}</td><td>${esc(x.chapters.join(", "))}</td><td><button class="btn alt small" data-test="${x.id}" aria-label="Remove this test">Remove</button></td></tr>`).join("")}</table>`
      : "No test logged.";
  }
  $("#tSubject").addEventListener("change", () => renderTicks());
  $("#tList").addEventListener("change", async (e) => {
    const box = e.target.closest("input[data-topic]");
    if (!box) return;
    try {
      await act("taught_set", { subject: $("#tSubject").value, topic: box.dataset.topic, taught: box.checked }, box.checked ? "Marked as taught" : "Removed");
      taughtData = await call("taught");
    } catch {
      box.checked = !box.checked;
    }
  });
  $("#tAdd").addEventListener("click", async () => {
    const topic = $("#tNew").value.trim();
    if (!topic) return toast("Type the chapter name.", true);
    await act("taught_set", { subject: $("#tSubject").value, topic, taught: true }, "Marked as taught");
    $("#tNew").value = "";
    taughtData = await call("taught");
    renderTicks();
  });
  $("#xAdd").addEventListener("click", async () => {
    const date = $("#xDate").value;
    if (!date) return toast("Choose the test date.", true);
    await act("test_add", { subject: $("#xSubject").value, date, chapters: $("#xChapters").value }, "Test added");
    $("#xChapters").value = "";
    await loadTaught();
  });
  $("#tests").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-test]");
    if (!b) return;
    await act("test_remove", { id: b.dataset.test }, "Test removed");
    await loadTaught();
  });

  // ---------- lesson plan ----------
  let lessonSubjects = [];
  const lessonChapters = {};
  async function loadLessons() {
    const r = await call("lesson_subjects");
    lessonSubjects = r.subjects;
    const sel = $("#lSubject");
    const keep = sel.value;
    sel.innerHTML = r.subjects.map((x) =>
      `<option value="${esc(x.key)}">${esc(SUBJECTS[x.key] || x.label)}${x.copies ? ` (${x.copies} checked)` : ""}</option>`).join("");
    const p = info && info.papers.find((x) => x.id === paperId);
    sel.value = keep || (p && SUBJECTS[p.subject] ? p.subject : (r.subjects.find((x) => x.copies) || r.subjects[0] || {}).key || "");
    await loadChapters();
  }
  async function loadChapters() {
    const subject = $("#lSubject").value;
    const sel = $("#lChapter");
    if (!subject) return;
    if (!lessonChapters[subject]) {
      sel.innerHTML = `<option value="">Loading chapters…</option>`;
      try { lessonChapters[subject] = await call("lesson_chapters", { subject }); }
      catch { lessonChapters[subject] = { chapters: [], tested: [] }; }
    }
    const { chapters, tested } = lessonChapters[subject];
    const fresh = chapters.filter((c) => !tested.some((x) => x.topic.toLowerCase() === c.toLowerCase()));
    const copies = (lessonSubjects.find((x) => x.key === subject) || {}).copies;
    sel.innerHTML = `<option value="">Choose the chapter you will teach</option>` +
      (tested.length ? `<optgroup label="Tested in this class">${tested.map((x) => `<option value="${esc(x.topic)}">${esc(x.topic)} (class scored ${x.score_pct}%)</option>`).join("")}</optgroup>` : "") +
      (fresh.length ? `<optgroup label="Syllabus">${fresh.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}</optgroup>` : "") +
      `<option value="__other">Another chapter (type it)</option>` +
      (copies ? `<option value="__weak">Topics the class found hardest (from tests)</option>` : "");
    $("#lOtherWrap").hidden = true;
  }
  $("#lSubject").addEventListener("change", () => loadChapters());
  $("#lChapter").addEventListener("change", (e) => {
    $("#lOtherWrap").hidden = e.target.value !== "__other";
    if (e.target.value === "__other") $("#lOther").focus();
  });
  $("#lMake").addEventListener("click", async () => {
    const v = $("#lChapter").value;
    const chapter = v === "__other" ? $("#lOther").value.trim() : v === "__weak" ? "" : v;
    if (!chapter && v !== "__weak") return toast("Choose the chapter you will teach, or type it.", true);
    const b = $("#lMake");
    b.disabled = true;
    b.textContent = "Making the plan…";
    try {
      const plan = await call("lesson_plan", { subject: $("#lSubject").value, chapter, minutes: Number($("#lMinutes").value) });
      const sheet = window.FlairbaryLesson.render(plan);
      const out = $("#lOut");
      out.replaceChildren(sheet);
      if (!plan.empty_reason) {
        const pr = document.createElement("button");
        pr.className = "btn alt";
        pr.textContent = "Print / PDF";
        pr.addEventListener("click", () => window.FlairbaryLesson.print(sheet));
        out.append(pr);
      }
      sheet.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (e) {
      if (e.message !== "ended") toast(e.message, true);
    }
    b.disabled = false;
    b.textContent = "Make the lesson plan";
  });

  // ---------- start ----------
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.get("t")) {
    token = h.get("t");
    store.set(token);
    history.replaceState(null, "", location.pathname);
  } else token = store.get();
  if (!token) return ended(false);
  $("#app").hidden = false;
  load().then(() => Promise.all([loadTaught(), loadLessons()])).catch((e) => {
    if (e.message !== "ended") toast(e.message, true);
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && info) load().catch(() => {});
  });
})();
