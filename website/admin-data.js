// Flairbary admin: all data (view and change any record; no deleting), open someone's dashboard as they see it
// (view only), and jobs, copies and messages. Uses the helpers admin.js puts on window.FBA.
(() => {
  "use strict";
  const A = window.FBA;
  const { esc } = A;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const short = (v) => {
    if (v === null || v === undefined) return `<span class="muted">–</span>`;
    const s = typeof v === "object" ? JSON.stringify(v) : String(v);
    return esc(s.length > 60 ? `${s.slice(0, 60)}…` : s);
  };

  // ---------- all data ----------
  const D = { tables: [], table: "contacts", rows: [], offset: 0, more: false, sel: null, filter: null };
  async function openData() {
    const root = $("#sec-data");
    root.innerHTML = `<h1>All data</h1><p class="lead">Every record Flairbary keeps: people, classes, students, plans, copies, payments records, jobs, settings. Change any field; nothing can be deleted here. Passwords, sign-in tokens and secrets are never shown. Each change is in the Activity log and can be undone there.</p>
      <div class="card"><div class="form" id="dt-f" style="grid-template-columns:2fr 1.4fr 1fr 1.6fr auto">
        <label>Table<select name="table"><option>Loading…</option></select></label>
        <label>Column<select name="col"><option value="">Any (newest first)</option></select></label>
        <label>How<select name="op"><option value="is">is</option><option value="contains">contains</option><option value="empty">is empty</option><option value="after">on or after</option><option value="before">on or before</option></select></label>
        <label>Value<input name="val" placeholder="e.g. 9820011111 or a name"></label>
        <button class="btn" data-dt="go">Show</button></div></div>
      <div class="grid" style="grid-template-columns:minmax(0,1fr) 420px"><div class="card" style="overflow:auto"><div id="dt-rows" class="muted">Loading…</div></div>
        <aside class="card" id="dt-edit" style="position:sticky;top:14px;max-height:86vh;overflow:auto"><p class="muted">Click a record to see and change it.</p></aside></div>`;
    const r = await A.call("data_tables");
    D.tables = r.tables;
    $("#dt-f [name=table]").innerHTML = D.tables.map((t) => `<option value="${t.name}"${t.name === D.table ? " selected" : ""}>${esc(t.label)} (${t.count.toLocaleString("en-IN")})</option>`).join("");
    root.addEventListener("click", onData);
    $("#dt-f [name=table]").addEventListener("change", () => { D.table = $("#dt-f [name=table]").value; $("#dt-f [name=col]").innerHTML = `<option value="">Any (newest first)</option>`; $("#dt-f [name=val]").value = ""; D.offset = 0; loadRows(); });
    $("#dt-f [name=val]").addEventListener("keydown", (e) => { if (e.key === "Enter") { D.offset = 0; loadRows(); } });
    if (A.dataFilter) applyFilter(A.dataFilter);
    await loadRows();
  }
  function applyFilter(f) {
    D.table = f.table;
    $("#dt-f [name=table]").value = f.table;
    $("#dt-f [name=col]").innerHTML = `<option value="${esc(f.col)}">${esc(f.col)}</option>`;
    $("#dt-f [name=op]").value = "is";
    $("#dt-f [name=val]").value = f.val;
    A.dataFilter = null;
  }
  const tableOf = () => D.tables.find((t) => t.name === D.table) || { pk: ["id"] };
  async function loadRows() {
    const f = Object.fromEntries($$("#dt-f [name]").map((i) => [i.name, i.value]));
    const box = $("#dt-rows");
    box.innerHTML = `<p class="muted">Loading…</p>`;
    try {
      const r = await A.call("data_rows", { table: D.table, col: f.col || null, op: f.op, val: f.val, offset: D.offset });
      D.rows = r.rows;
      D.more = r.more;
    } catch (e) { box.innerHTML = `<p style="color:#a32121">${esc(e.message)}</p>`; return; }
    const cols = D.rows.length ? Object.keys(D.rows[0]) : [];
    // The column picker lists this table's columns.
    const sel = $("#dt-f [name=col]");
    if (cols.length && sel.options.length <= 2) {
      const cur = sel.value;
      sel.innerHTML = `<option value="">Any (newest first)</option>${cols.map((c) => `<option value="${esc(c)}"${c === cur ? " selected" : ""}>${esc(c)}</option>`).join("")}`;
    }
    const show = cols.slice(0, 7);
    box.innerHTML = D.rows.length ? `<table><thead><tr>${show.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>${D.rows.map((row, i) => `<tr data-row="${i}" style="cursor:pointer">${show.map((c) => `<td>${short(row[c])}</td>`).join("")}</tr>`).join("")}</tbody></table>
      <div class="row" style="margin-top:10px">${D.offset ? `<button class="btn alt" data-dt="prev">Newer 50</button>` : ""}${D.more ? `<button class="btn alt" data-dt="next">Older 50</button>` : ""}<span class="muted">Records ${D.offset + 1}–${D.offset + D.rows.length}</span></div>`
      : `<p class="muted">No records match.</p>`;
  }
  function editRow(i) {
    const row = D.rows[i];
    D.sel = row;
    const t = tableOf();
    const ro = (c) => c === "id" || c === "created_at" || t.pk.includes(c) || t.note === "read only";
    $$("#dt-rows tr").forEach((tr) => (tr.style.background = tr.dataset.row === String(i) ? "var(--shallows)" : ""));
    $("#dt-edit").innerHTML = `<h2 style="margin-bottom:4px">${esc(t.label || D.table)}</h2><p class="muted" style="margin-top:0">${t.pk.map((k) => `${esc(k)} ${esc(row[k])}`).join(" · ")}</p>
      ${D.table === "contacts" ? `<p class="row"><button class="btn alt" data-view-as="${esc(row.id)}">Open their dashboard (view only)</button></p>` : ""}
      <div style="display:grid;gap:10px">${Object.entries(row).map(([c, v]) => {
        const kind = v === null ? "null" : typeof v;
        const text = v === null ? "" : typeof v === "object" ? JSON.stringify(v, null, 2) : String(v);
        return `<label style="display:grid;gap:3px;font-size:13px;color:var(--muted)">${esc(c)} <small>${kind === "object" ? "JSON" : kind === "null" ? "empty" : kind}</small>
          ${ro(c) ? `<code style="font-size:13px;word-break:break-all">${esc(text) || "–"}</code>`
          : kind === "boolean" ? `<select data-col="${esc(c)}" data-kind="boolean"><option value="true"${v ? " selected" : ""}>true</option><option value="false"${!v ? " selected" : ""}>false</option></select>`
          : `<textarea data-col="${esc(c)}" data-kind="${kind}" rows="${kind === "object" ? Math.min(10, text.split("\n").length + 1) : text.length > 60 ? 3 : 1}" style="font:13px ui-monospace,monospace">${esc(text)}</textarea>`}</label>`;
      }).join("")}</div>
      <p class="muted" style="font-size:13px">An empty box saves as empty (null). Numbers, true/false and JSON are checked before saving.</p>
      <div class="row"><button class="btn" data-dt="save">Save changes</button></div>`;
  }
  async function saveRow() {
    const row = D.sel;
    const patch = {};
    for (const el of $$("#dt-edit [data-col]")) {
      const c = el.dataset.col;
      const k = el.dataset.kind;
      const raw = el.value;
      let v;
      if (k === "boolean") v = raw === "true";
      else if (raw.trim() === "") v = null;
      else if (k === "number") { v = Number(raw); if (!Number.isFinite(v)) return A.toast(`${c}: type a number.`, true); }
      else if (k === "object") { try { v = JSON.parse(raw); } catch { return A.toast(`${c}: that isn't valid JSON.`, true); } }
      else if (k === "null") { try { v = /^[\[{]/.test(raw.trim()) ? JSON.parse(raw) : raw; } catch { v = raw; } }
      else v = raw;
      if (JSON.stringify(v) !== JSON.stringify(row[c] ?? null)) patch[c] = v;
    }
    if (!Object.keys(patch).length) return A.toast("Nothing changed.");
    const t = tableOf();
    const key = Object.fromEntries(t.pk.map((k) => [k, row[k]]));
    if (!confirm(`Change ${Object.keys(patch).join(", ")} of this record?`)) return;
    try {
      await A.act("data_update", { table: D.table, key, patch }, "Saved (undo it from the Activity log)");
      Object.assign(row, patch);
      await loadRows();
      const i = D.rows.findIndex((r) => t.pk.every((k) => r[k] === key[k]));
      if (i >= 0) editRow(i);
    } catch { /* shown */ }
  }
  function onData(e) {
    const b = e.target.closest("[data-dt]");
    const tr = e.target.closest("tr[data-row]");
    if (tr) return editRow(Number(tr.dataset.row));
    if (!b) return;
    if (b.dataset.dt === "go") { D.offset = 0; loadRows(); }
    else if (b.dataset.dt === "next") { D.offset += 50; loadRows(); }
    else if (b.dataset.dt === "prev") { D.offset = Math.max(0, D.offset - 50); loadRows(); }
    else if (b.dataset.dt === "save") saveRow();
  }
  // "Their records in All data" from a person's card.
  document.addEventListener("click", (e) => {
    const l = e.target.closest("[data-data-of]");
    if (!l) return;
    A.dataFilter = { table: "contacts", col: "id", val: l.dataset.dataOf };
    if (A.sections.data.loaded) { applyFilter(A.dataFilter); loadRows(); }
  });

  // ---------- open as a user ----------
  async function openView() {
    const root = $("#sec-view");
    root.innerHTML = `<h1>Open as a user</h1><p class="lead">See any teacher's, parent's, school's or staff member's dashboard exactly as they see it. It opens in a new tab for 30 minutes, view only: nothing can be changed from it, and their own sign-in isn't touched. Every visit is in the Activity log.</p>
      <div class="card"><input class="search" id="va-q" type="search" placeholder="Phone number, name, child's name or school" aria-label="Find someone"><div class="results" id="va-res"></div></div>`;
    let timer;
    $("#va-q").addEventListener("input", (e) => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const q = e.target.value.trim();
        if (q.length < 2) { $("#va-res").innerHTML = ""; return; }
        const r = await A.call("search", { q });
        $("#va-res").innerHTML = r.people.map((p) => `<div class="row" style="justify-content:space-between;background:var(--foam);border-radius:12px;padding:9px 12px">
          <span><b>${esc(p.name || "No name")}</b> <span class="tag">${esc(p.role || "new")}</span><br><small class="muted">+${esc(p.wa_id)}${p.note ? ` · ${esc(p.note)}` : ""}</small></span>
          <button class="btn alt" data-view-as="${p.id}">Open their dashboard</button></div>`).join("") || `<p class="muted">No one found. Schools: open the Principal's or a teacher's account.</p>`;
      }, 300);
    });
    $("#va-q").focus();
  }

  // ---------- jobs, copies and messages ----------
  async function openOps() {
    const root = $("#sec-ops");
    const o = await A.call("ops_overview");
    const stat = (n, label, warn) => `<div class="stat"${warn && n ? ' style="background:#fde9e9"' : ""}><b>${Number(n).toLocaleString("en-IN")}</b><span>${label}</span></div>`;
    root.innerHTML = `<h1>Jobs, copies and messages</h1><p class="lead">The work Flairbary does in the background (checking copies, sending reports and plans), any single copy, and a WhatsApp message to one person.</p>
      <div class="card"><h2>Work queue</h2><div class="stats">${stat(o.jobs.queued, "waiting")}${stat(o.jobs.running, "running now")}${stat(o.jobs.failed, "failed", true)}</div>
        ${o.failed.length ? `<h3>Failed</h3><table><thead><tr><th>#</th><th>Kind</th><th>Error</th><th>Tries</th><th></th></tr></thead><tbody>${o.failed.map((j) => `<tr><td>${j.id}</td><td>${esc(j.kind)}<br><small class="muted">${short(j.payload)}</small></td><td><small>${esc(String(j.last_error || "").slice(0, 200))}</small></td><td>${j.attempts}</td>
          <td><div class="row"><button class="btn alt" data-job-retry="${j.id}">Try again</button><button class="btn alt" data-job-cancel="${j.id}">Cancel</button></div></td></tr>`).join("")}</tbody></table>` : `<p class="muted">Nothing has failed.</p>`}
        ${o.waiting.length ? `<details style="margin-top:10px"><summary class="muted" style="cursor:pointer">Waiting (${o.waiting.length} shown)</summary><table><tbody>${o.waiting.map((j) => `<tr><td>${j.id}</td><td>${esc(j.kind)}</td><td><small class="muted">runs ${esc(String(j.run_after).slice(0, 16).replace("T", " "))}</small></td><td><button class="btn alt" data-job-cancel="${j.id}">Cancel</button></td></tr>`).join("")}</tbody></table></details>` : ""}</div>
      <div class="card"><h2>Copies in the last 24 hours</h2><div class="stats">${Object.entries(o.copies_24h).map(([k, n]) => stat(n, k)).join("") || `<p class="muted">None.</p>`}</div></div>
      <div class="card"><h2>Checking and the study helper, last 30 days</h2>${Object.keys(o.usage).length ? `<table><thead><tr><th>What</th><th>Calls</th><th>Today</th><th>Tokens</th></tr></thead><tbody>${Object.entries(o.usage).sort((a, b) => b[1].tokens - a[1].tokens).map(([k, u]) => `<tr><td>${esc(k)}</td><td>${u.calls.toLocaleString("en-IN")}</td><td>${u.today.toLocaleString("en-IN")}</td><td>${u.tokens.toLocaleString("en-IN")}</td></tr>`).join("")}</tbody></table>` : `<p class="muted">No use yet.</p>`}</div>
      <div class="card"><h2>One copy</h2><div class="row"><input id="cp-id" placeholder="The copy's id (from All data → Copies, or a job)" style="flex:1 1 360px"><button class="btn" data-cp="find">Find</button></div><div id="cp-out" style="margin-top:12px"></div></div>
      <div class="card"><h2>A WhatsApp message to one person</h2><p class="muted">WhatsApp delivers your own words only within 24 hours of the person's last message to Flairbary; otherwise the message fails and shows under Failed above.</p>
        <input class="search" id="wm-q" type="search" placeholder="Find the person: phone or name" aria-label="Find the person"><div class="results" id="wm-res"></div>
        <div id="wm-box" hidden style="margin-top:10px"><p id="wm-to"></p><textarea id="wm-text" rows="4" maxlength="4000" placeholder="Your message"></textarea><div class="row" style="margin-top:8px"><button class="btn go" data-wm="send">Send on WhatsApp</button></div></div></div>`;
  }
  let wmTo = null;
  async function onOps(e) {
    const b = e.target.closest("button");
    if (!b) return;
    try {
      if (b.dataset.jobRetry) { await A.act("job_retry", { id: Number(b.dataset.jobRetry) }, "Queued again"); return openOps(); }
      if (b.dataset.jobCancel) { if (!A.confirmInline(b, "Click again")) return; await A.act("job_cancel", { id: Number(b.dataset.jobCancel) }, "Cancelled"); return openOps(); }
      if (b.dataset.cp === "find") {
        const r = await A.call("copy_find", { id: $("#cp-id").value.trim() });
        const c = r.copy;
        $("#cp-out").innerHTML = `<p><b>${esc(c.status)}</b>${c.total != null ? ` · ${esc(c.total)}/${esc(c.max_total)}` : ""} · ${esc(c.source)} · ${esc(String(c.created_at).slice(0, 16).replace("T", " "))}</p>
          <p class="muted">${r.student ? `Roll ${esc(r.student.roll_no)}${r.student.display_name ? ` · ${esc(r.student.display_name)}` : ""}` : "No student"}${r.paper ? ` · ${esc(r.paper.subject_name || r.paper.subject || "paper")} paper of ${esc(String(r.paper.created_at).slice(0, 10))}` : ""} · ${(c.page_paths || []).length} page(s)</p>
          <div class="row"><button class="btn alt" data-cp="remark" data-id="${esc(c.id)}">Mark it again</button><button class="btn alt" data-cp="resend" data-id="${esc(c.id)}">Send the report again</button></div>
          ${c.result ? `<details><summary class="muted" style="cursor:pointer">Marks (JSON)</summary><pre class="json">${esc(JSON.stringify(c.result, null, 2))}</pre></details>` : ""}`;
      } else if (b.dataset.cp === "remark") {
        await A.act("copy_remark", { id: b.dataset.id }, "Marking again; new marks in a minute or two");
      } else if (b.dataset.cp === "resend") {
        if (!A.confirmInline(b, "The family gets it again. Click again")) return;
        await A.act("copy_resend", { id: b.dataset.id }, "The report goes out again in a moment");
      } else if (b.dataset.wmPick) {
        wmTo = b.dataset.wmPick;
        $("#wm-to").innerHTML = `To <b>${esc(b.dataset.name)}</b>`;
        $("#wm-box").hidden = false;
        $("#wm-text").focus();
      } else if (b.dataset.wm === "send") {
        const text = $("#wm-text").value.trim();
        if (!wmTo || !text) return A.toast("Choose the person and type the message.", true);
        if (!A.confirmInline(b, "Click again to send")) return;
        await A.act("send_message", { contact_id: wmTo, text }, "Sending now");
        $("#wm-text").value = "";
      }
    } catch (err) { if (b.dataset.cp === "find") $("#cp-out").innerHTML = `<p style="color:#a32121">${esc(err.message)}</p>`; }
  }
  let wmTimer;
  function onOpsInput(e) {
    if (e.target.id !== "wm-q") return;
    clearTimeout(wmTimer);
    wmTimer = setTimeout(async () => {
      const q = e.target.value.trim();
      if (q.length < 2) { $("#wm-res").innerHTML = ""; return; }
      const r = await A.call("search", { q });
      $("#wm-res").innerHTML = r.people.map((p) => `<button data-wm-pick="${p.id}" data-name="${esc(p.name || p.wa_id)}"><b>${esc(p.name || "No name")}</b><small>+${esc(p.wa_id)}</small></button>`).join("") || `<p class="muted">No one found.</p>`;
    }, 300);
  }

  A.sections.data = { open: async () => { await openData(); A.sections.data.loaded = true; } };
  A.sections.view = { open: openView };
  A.sections.ops = {
    open: async () => {
      await openOps();
      const root = $("#sec-ops");
      root.addEventListener("click", onOps);
      root.addEventListener("input", onOpsInput);
    },
  };
})();
