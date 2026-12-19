// Flairbary admin: sign in with email and password; the 12-hour session is kept in this tab only.
// Requests go to /api/admin on this site (the Cloudflare worker passes them to Supabase).
(() => {
  "use strict";
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const day = (iso) => (iso ? String(iso).slice(0, 10) : "");
  const KEY = "fb_admin";
  const DEVICE = "fb_admin_device"; // a trusted device: no code asked for 30 days
  const API = "/api";
  let S = null; // { token }
  try {
    S = JSON.parse(sessionStorage.getItem(KEY) || "null");
  } catch { /* none */ }

  const PLANS = [
    ["s_four", "Std 5–12 · Basic, any 4 subjects (₹169/month)"],
    ["s_all", "Std 5–12 · Complete, all subjects (₹219/month)"],
    ["s_yearly", "Std 5–12 · Yearly (₹1,799)"],
    ["d_four", "Degree · Basic, any 4 subjects (₹349/month)"],
    ["d_all", "Degree · Complete, all subjects (₹499/month)"],
    ["d_yearly", "Degree · Yearly (₹2,599)"],
  ];
  const LANGS = [["en", "English"], ["mr", "मराठी"], ["hi", "हिंदी"], ["gu", "ગુજરાતી"], ["ur", "اردو"]];

  function toast(text, bad = false) {
    const t = document.createElement("div");
    t.className = `toast${bad ? " bad" : ""}`;
    t.textContent = text;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 2600);
  }
  async function call(action, body = {}, token = S && S.token) {
    const res = await fetch(`${API}/admin`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ t: token, action, ...body }),
    });
    const j = await res.json().catch(() => ({}));
    if (res.status === 401 && action !== "login") {
      signOut("Your session has ended. Please sign in again.");
      throw new Error("signed out");
    }
    if (!res.ok) throw new Error(j.error || `HTTP ${res.status}`);
    return j;
  }
  async function act(action, body, msg = "Saved") {
    try {
      const r = await call(action, body);
      toast(msg);
      return r;
    } catch (e) {
      if (e.message !== "signed out") toast(e.message, true);
      throw e;
    }
  }
  function signOut(text) {
    if (S && S.token && !text) call("logout").catch(() => {});
    sessionStorage.removeItem(KEY);
    S = null;
    $("#app").hidden = true;
    $("#out").hidden = true;
    $("#me").textContent = "";
    $("#login").hidden = false;
    step("password");
    $("#loginText").textContent = text || "";
    $("#loginForm [name=email]").focus();
  }
  /** Which sign-in step shows: password, code, or setup (first time). */
  function step(name) {
    $("#loginForm").hidden = name !== "password";
    $("#codeForm").hidden = name !== "code";
    $("#setupBox").hidden = name !== "setup";
  }
  let pending = null; // the session between the password and the code (or setup)
  const keep = (session) => {
    S = { token: session };
    sessionStorage.setItem(KEY, JSON.stringify(S));
  };
  $("#out").addEventListener("click", () => signOut());
  /** Helpers and section hooks for admin-more.js. */
  const FBA = (window.FBA = { sections: {}, call: (...a) => call(...a), act: (...a) => act(...a), toast: (...a) => toast(...a), esc, day,
    confirmInline: (...a) => confirmInline(...a), refresh: () => show(true) });
  const formData = (el) => Object.fromEntries([...el.querySelectorAll("[name]")].map((i) => [i.name, i.type === "checkbox" ? i.checked : i.value]));
  // "WhatsApp · +91 98205 43299" or "Website · +91 98192 48090" (signed up on the website, not on WhatsApp yet).
  const numberOf = (waId) => {
    const web = String(waId || "").startsWith("web:");
    const d = String(waId || "").replace(/^web:/, "");
    const shown = /^91\d{10}$/.test(d) ? `+91 ${d.slice(2, 7)} ${d.slice(7)}` : /^\d{10,15}$/.test(d) ? `+${d}` : "";
    return `${web ? "Website" : "WhatsApp"}${shown ? ` · ${shown}` : ""}`;
  };
  const opts = (list, cur) => list.map(([v, l]) => `<option value="${v}"${v === cur ? " selected" : ""}>${esc(l)}</option>`).join("");

  // ---------- overview ----------
  async function overview() {
    const o = await call("overview");
    const labels = {
      contacts: "people",
      teachers: "teachers",
      parents: "parents",
      students: "students",
      copies_this_month: "copies this month",
      active_plans: "active plans",
      institutions: "schools & colleges",
    };
    $("#stats").innerHTML = Object.entries(o.counts).map(([k, v]) =>
      `<div class="stat"><b>${Number(v).toLocaleString("en-IN")}</b><span>${labels[k] || k}</span></div>`
    ).join("");
    drive(o.drive);
    $("#recent").innerHTML = o.recent.length
      ? `<table>${o.recent.map((r) => `<tr><td>${esc(day(r.at))}</td><td>${esc(r.action)}</td><td class="muted">${esc(r.target || "")}</td></tr>`).join("")}</table>`
      : "Nothing yet.";
  }
  function drive(d) {
    const el = $("#drive");
    const status = !d.configured
      ? `<span class="tag off">not set up</span>`
      : d.connected ? `<span class="tag">connected</span>` : `<span class="tag warn">not connected</span>`;
    el.innerHTML = `<h2>Google Drive ${status}</h2>
      ${d.error ? `<p class="muted" style="color:#a32121">${esc(d.error)}</p>` : ""}
      ${
      !d.configured
        ? `<p class="muted">Add <code>GOOGLE_OAUTH_CLIENT_ID</code> and <code>GOOGLE_OAUTH_CLIENT_SECRET</code> to GitHub and deploy. Until then, kept copies stay in Supabase for 30 days.</p>`
        : d.connected
        ? `<p class="muted">${esc(d.account)} · since ${esc(day(d.connected_at))} · ${d.kept} copies kept</p>
           <div class="row"><button class="btn alt" data-drive="connect">Connect again</button><button class="btn warn" data-drive="disconnect">Disconnect</button></div>`
        : `<p class="muted">Sign in once with the Google account whose Drive should keep parents' copies (gurusaarthi@gmail.com).</p>
           <button class="btn go" data-drive="connect">Connect Google Drive</button>`
    }`;
  }
  $("#drive").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-drive]");
    if (!b) return;
    if (b.dataset.drive === "connect") {
      const r = await act("drive_connect", {}, "Opening Google…");
      location.href = r.url;
    } else if (confirmInline(b, "Disconnect? Click again")) {
      await act("drive_disconnect", {}, "Drive disconnected");
      overview();
    }
  });
  function confirmInline(btn, text) {
    if (btn.dataset.armed) return true;
    btn.dataset.armed = "1";
    const old = btn.textContent;
    btn.textContent = text;
    setTimeout(() => {
      delete btn.dataset.armed;
      btn.textContent = old;
    }, 3000);
    return false;
  }

  // Open someone's dashboard as they see it (view only, 30 minutes, logged).
  document.addEventListener("click", async (e) => {
    const v = e.target.closest("[data-view-as]");
    if (!v) return;
    const win = window.open("", "_blank");
    try {
      const r = await act("view_as", { contact_id: v.dataset.viewAs }, "Opening their dashboard (view only)");
      if (win) win.location.href = r.url; else location.href = r.url;
    } catch { if (win) win.close(); }
  });

  // ---------- search ----------
  let timer;
  $("#q").addEventListener("input", (e) => {
    clearTimeout(timer);
    timer = setTimeout(() => search(e.target.value), 300);
  });
  async function search(q) {
    if (q.trim().length < 2) return ($("#results").innerHTML = "");
    const r = await call("search", { q });
    const people = r.people.map((p) =>
      `<button data-person="${p.id}"><b>${esc(p.name || "No name")}</b> <span class="tag">${esc(p.role || "new")}</span>
       <small>${esc(numberOf(p.wa_id))}${p.note ? ` · ${esc(p.note)}` : ""}</small></button>`
    );
    const inst = r.institutions.map((i) =>
      `<button data-inst="${i.id}"><b>${esc(i.name)}</b> <span class="tag">${esc(i.kind)}</span><small>${esc(i.town || "")} · staff code ${esc(i.staff_code)}</small></button>`
    );
    $("#results").innerHTML = [...people, ...inst].join("") || `<p class="muted">No one found.</p>`;
  }
  $("#results").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    document.querySelectorAll("#results button").forEach((x) => x.classList.toggle("on", x === b));
    if (b.dataset.person) person(b.dataset.person);
    if (b.dataset.inst) institution(b.dataset.inst);
  });

  // ---------- a person ----------
  async function person(id) {
    const p = await call("person", { contact_id: id });
    const c = p.contact;
    let h = `<div class="card"><h2>${esc(c.name || "No name")} <span class="tag">${esc(c.role || "new")}</span></h2>
      <p class="muted" data-wa="${esc(String(c.wa_id).replace(/^web:/, ""))}">${esc(numberOf(c.wa_id))} · joined ${esc(day(c.created_at))}</p>
      <p class="row"><button class="btn alt" data-view-as="${c.id}">Open their dashboard (view only)</button><a class="btn alt" href="#/data" data-data-of="${c.id}">Their records in All data</a></p>
      <div class="form" data-form="save_contact">
        <label>Name<input name="name" value="${esc(c.name || "")}"></label>
        <label>WhatsApp language<select name="ui_lang">${opts(LANGS, c.ui_lang)}</select></label>
        <button class="btn" data-save>Save</button></div></div>
      <div class="card"><h2>Website sign-in</h2>
        <p class="muted">${p.login
          ? `Has a password${p.login.email ? ` · ${esc(p.login.email)}` : ""}${p.login.last_login_at ? ` · last signed in ${esc(day(p.login.last_login_at))}` : " · not signed in yet"}.`
          : "No password yet. Make a sign-in link and send it to them: they set a password and open their Flairbary account."}</p>
        <p class="row"><button class="btn alt" data-login-link="${c.id}">${p.login ? "Make a new password link" : "Make a sign-in link"}</button></p>
        <div class="loginlink"></div></div>`;
    if (p.teacher) {
      const t = p.teacher;
      h += `<div class="card"><h2>Teacher${p.institution ? ` · ${esc(p.institution.name)}` : ""}</h2>
        <p class="muted">${p.student_count} students · consent code <code>${esc(t.consent_link_code)}</code></p>
        <div class="form" data-form="save_teacher" data-teacher="${t.id}">
          <label>Plan<select name="plan">${opts([["free", "Free"], ["pro", "Teacher Pro"]], t.plan)}</select></label>
          <label>Pro until<input type="date" name="plan_until" value="${day(t.plan_until)}"></label>
          <label>Paper Maker until<input type="date" name="paper_maker_until" value="${day(t.paper_maker_until)}"></label>
          <label>Lesson planner until<input type="date" name="lesson_planner_until" value="${day(t.lesson_planner_until)}"></label>
          <label>Class name on reports<input name="display_name" value="${esc(t.display_name || "")}"></label>
          <label>Town<input name="town" value="${esc(t.town || "")}"></label>
          <button class="btn" data-save>Save</button></div>
        ${subsTable(p.teacher_subscriptions)}</div>`;
    }
    if (p.parent) {
      h += `<div class="card"><h2>Parent</h2><p class="muted">Reports in ${esc(p.parent.report_lang)}, voice notes in ${esc(p.parent.voice_lang)}</p>`;
      for (const ch of p.children || []) {
        const st = ch.students || {};
        const key = ch.child_ref || ch.student_id;
        const subs = (p.subscriptions || []).filter((s) => s.student_id === key || s.student_id === ch.student_id);
        h += `<div class="child">
          <h3>${esc(st.display_name || "Child")} · roll ${esc(st.roll_no)}${st.standard ? ` · Std ${st.standard}` : st.standard_label ? ` · ${esc(st.standard_label)}` : ""}</h3>
          <div class="form" data-form="save_student" data-student="${st.id}">
            <label>Roll<input name="roll_no" value="${esc(st.roll_no)}"></label>
            <label>Name<input name="display_name" value="${esc(st.display_name || "")}"></label>
            <label>Standard<input name="standard" type="number" min="5" max="12" value="${st.standard ?? ""}"></label>
            <button class="btn alt" data-save>Save child</button></div>
          <div class="row" style="margin-top:8px" data-form="save_link" data-parent="${p.parent.id}" data-student="${ch.student_id}">
            <label class="row"><input type="checkbox" name="keep_year"${ch.keep_year ? " checked" : ""}> Keep copies for the whole school year</label>
            <button class="btn alt" data-save>Save</button></div>
          ${subsTable(subs)}
          <h3>Give a plan by hand</h3>
          <div class="form" data-form="grant_plan" data-parent="${p.parent.id}" data-student="${ch.student_id}">
            <label>Plan<select name="plan">${opts(PLANS)}</select></label>
            <label>Until<input type="date" name="until"></label>
            <label>Amount received (₹)<input name="amount_rupees" type="number" min="0" value="0"></label>
            <label>Note<input name="note" placeholder="e.g. paid by UPI, pilot"></label>
            <button class="btn go" data-save>Give plan</button></div>
        </div>`;
      }
      if (!(p.children || []).length) h += `<p class="muted">Has not added a child yet.</p>`;
      h += `</div>`;
    }
    h += grantCard(p);
    if (p.admin_of && p.admin_of.length) {
      h += `<div class="card"><h2>Principal / Head of Department</h2>${
        p.admin_of.map((i) => `<button class="btn alt" data-open-inst="${i.id}">${esc(i.name)}</button>`).join(" ")
      }</div>`;
    }
    h += `<div class="card"><h2>Recent copies sent</h2>${
      p.copies.length
        ? `<table><tr><th>Date</th><th>Subject</th><th>Marks</th><th>Status</th><th>Kept</th></tr>${
          p.copies.map((x) =>
            `<tr><td>${day(x.created_at)}</td><td>${esc(x.subject_name || x.subject || "")}</td><td>${x.total ?? ""}${x.max_total ? `/${x.max_total}` : ""}</td><td>${esc(x.status)}</td><td>${x.drive_file_id ? "Drive" : ""}</td></tr>`
          ).join("")
        }</table>`
        : `<p class="muted">None.</p>`
    }</div>`;
    if (p.log.length) {
      h += `<div class="card"><h2>Changes made here</h2><table>${
        p.log.map((l) => `<tr><td>${day(l.at)}</td><td>${esc(l.action)}</td><td class="muted">${esc(JSON.stringify(l.details || ""))}</td></tr>`).join("")
      }</table></div>`;
    }
    const d = $("#detail");
    d.innerHTML = h;
    d.dataset.contact = id;
    d.dataset.kind = "person";
  }
  // ---------- free add-ons: what, for which child, from when, for how long ----------
  const GRANT_NAMES = { teacher_pro: "Teacher Pro", paper_maker: "Paper Maker", lesson_planner: "Lesson planner", tests_addon: "More tests a month (add-on)" };
  const PERIODS = [["7d", "7 days"], ["1m", "1 month"], ["3m", "3 months"], ["6m", "6 months"], ["12m", "1 year"], ["", "Choose the end date"]];
  const todayIST = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  const dayIST = (iso) => (iso ? new Date(new Date(iso).getTime() + 5.5 * 3600e3).toISOString().slice(0, 10) : "");
  // The last day of a period that starts on `start` (a month from 5 Jan ends on 4 Feb).
  function periodEnd(start, period) {
    if (!period || !start) return "";
    const d = new Date(`${start}T12:00:00Z`);
    if (period.endsWith("d")) d.setUTCDate(d.getUTCDate() + Number(period.slice(0, -1)));
    else d.setUTCMonth(d.getUTCMonth() + Number(period.slice(0, -1)));
    d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().slice(0, 10);
  }
  function grantCard(p) {
    const kinds = [];
    if (p.teacher) kinds.push(["teacher_pro", "Teacher Pro"], ["paper_maker", "Paper Maker"], ["lesson_planner", "Lesson planner"]);
    const kids = (p.children || []).map((ch) => [ch.student_id, `${(ch.students || {}).display_name || "Child"} · roll ${(ch.students || {}).roll_no ?? ""}`]);
    if (p.parent && kids.length) {
      kinds.push(["tests_addon", GRANT_NAMES.tests_addon], ...PLANS.map(([v, l]) => [`plan:${v}`, `Plan: ${l.replace(/\s*\(₹[^)]*\)/, "")}`]));
    }
    if (!kinds.length) return "";
    const now = Date.now();
    const status = (g) => g.status === "cancelled" ? `<span class="tag off">taken away</span>`
      : g.status === "scheduled" ? `<span class="tag">starts ${esc(dayIST(g.starts_at))}</span>`
      : new Date(g.ends_at).getTime() > now ? `<span class="tag">running</span>` : `<span class="tag off">ended</span>`;
    const what = (g) => g.kind === "plan" ? `Plan: ${esc(((PLANS.find(([v]) => v === g.plan) || [])[1] || g.plan).replace(/\s*\(₹[^)]*\)/, ""))}` : esc(GRANT_NAMES[g.kind] || g.kind);
    const list = (p.grants || []).length
      ? `<table><tr><th>Add-on</th><th>For</th><th>From</th><th>Until</th><th>Status</th><th></th></tr>${p.grants.map((g) => `<tr>
          <td>${what(g)}${g.note ? `<br><small class="muted">${esc(g.note)}</small>` : ""}</td>
          <td>${g.students ? esc(g.students.display_name || `roll ${g.students.roll_no}`) : "–"}</td>
          <td>${esc(dayIST(g.starts_at))}</td><td>${esc(dayIST(g.ends_at))}</td><td>${status(g)}</td>
          <td>${g.status !== "cancelled" && new Date(g.ends_at).getTime() > now ? `<button class="btn warn" data-grant-cancel="${g.id}">Take away</button>` : ""}</td></tr>`).join("")}</table>`
      : `<p class="muted">None given yet.</p>`;
    const today = todayIST();
    return `<div class="card"><h2>Free add-ons</h2>
      <p class="muted">Give an add-on or a plan for free, from a date you choose. It switches on by itself on the start date and ends on the last day.</p>
      ${list}
      <h3>Give one</h3>
      <div class="form" data-form="grant_give">
        <label>Add-on<select name="kind">${opts(kinds)}</select></label>
        ${kids.length ? `<label data-grant-child${p.teacher ? " hidden" : ""}>Child<select name="student_id">${opts(kids)}</select></label>` : ""}
        <label>Starts<input type="date" name="starts" value="${today}" min="${today}"></label>
        <label>For<select name="period">${opts(PERIODS, "1m")}</select></label>
        <label>Last day<input type="date" name="until" value="${periodEnd(today, "1m")}" min="${today}"></label>
        <label>Note (for us)<input name="note" placeholder="e.g. pilot school, festival offer"></label>
        <label class="row"><input type="checkbox" name="tell" checked> Tell them on WhatsApp when it starts</label>
        <button class="btn go" data-grant-give>Give free</button></div></div>`;
  }

  function subsTable(subs) {
    if (!subs || !subs.length) return `<p class="muted">No plans.</p>`;
    const now = Date.now();
    return `<table><tr><th>Plan</th><th>Status</th><th>Until</th><th>Paid</th><th></th></tr>${
      subs.map((s) => {
        const live = ["active", "cancelled"].includes(s.status) && new Date(s.current_period_end).getTime() > now;
        return `<tr><td>${esc(s.plan)}</td><td>${live ? `<span class="tag">${esc(s.status)}</span>` : `<span class="tag off">${esc(s.status)}</span>`}</td>
          <td>${day(s.current_period_end)}</td><td>₹${Math.round((s.amount_paise || 0) / 100)} ${esc(s.provider || "")}</td>
          <td class="row" data-sub="${s.id}"><input type="date" name="until" value="${day(s.current_period_end)}" style="width:150px">
          <button class="btn alt" data-sub-act="extend_plan">Set end</button>${live ? `<button class="btn warn" data-sub-act="end_plan">End now</button>` : ""}</td></tr>`;
      }).join("")
    }</table>`;
  }

  // ---------- a school or college ----------
  async function institution(id) {
    const r = await call("institution", { institution_id: id });
    const i = r.institution;
    let h = `<div class="card"><h2>${esc(i.name)} <span class="tag">${esc(i.kind)}</span></h2>
      <p class="muted">Staff code <code>${esc(i.staff_code)}</code> · Principal / HoD: ${esc(r.admin?.name || "")} ${r.admin ? `+${esc(r.admin.wa_id)}` : ""}</p>
      <div class="form" data-form="save_institution" data-inst="${i.id}">
        <label>Name<input name="name" value="${esc(i.name)}"></label>
        <label>Town<input name="town" value="${esc(i.town || "")}"></label>
        <label>Academic year ends<input type="date" name="year_end" value="${day(i.year_end)}"></label>
        <button class="btn" data-save>Save</button></div></div>
      <div class="card"><h2>Standards</h2>${
      r.standards.length
        ? `<table><tr><th>Standard</th><th>Year</th><th>Fee</th><th>Paid</th><th>Paper Maker</th><th>Lesson planner</th></tr>${
          r.standards.map((s) =>
            `<tr data-standard="${s.id}"><td>${esc(s.standard_label)}${s.board ? ` · ${esc(s.board)}` : ""}</td><td>${esc(s.academic_year)}</td>
             <td>₹${Math.round(s.fee_paise / 100).toLocaleString("en-IN")}</td>
             <td><input type="checkbox" data-std="paid"${s.paid_at ? " checked" : ""}> ${s.paid_at ? day(s.paid_at) : ""}</td>
             <td><input type="checkbox" data-std="paper_maker"${s.paper_maker ? " checked" : ""}></td>
             <td><input type="checkbox" data-std="lesson_planner"${s.lesson_planner ? " checked" : ""}></td></tr>`
          ).join("")
        }</table>`
        : `<p class="muted">No standards yet.</p>`
    }
      <h3>Add a standard</h3>
      <div class="form" data-form="add_standard" data-inst="${i.id}">
        <label>Standard<input name="standard_label" placeholder="8, 11 Science, FY BCom"></label>
        <label>Board<select name="board"><option value="">—</option><option>STATE</option><option>CBSE</option><option>ICSE</option></select></label>
        <label>Academic year<input name="academic_year" value="2026-27"></label>
        <label>Fee (₹)<input name="fee_rupees" type="number" value="${i.kind === "degree" ? 2499 : 1499}"></label>
        <label>Course subjects (degree)<input name="course_subjects" placeholder="Accountancy, Economics"></label>
        <button class="btn" data-save>Add</button></div></div>
      <div class="card"><h2>Divisions</h2>${
      r.divisions.length
        ? `<table><tr><th>Class</th><th>Parent join code</th></tr>${
          r.divisions.map((d) => `<tr><td>${esc(d.standard_label)}${esc(d.name)}</td><td><code>JOIN ${esc(d.join_code)}</code></td></tr>`).join("")
        }</table>`
        : `<p class="muted">No divisions yet.</p>`
    }
      <h3>Add a division</h3>
      <div class="form" data-form="add_division" data-inst="${i.id}">
        <label>Standard<input name="standard_label" placeholder="8"></label>
        <label>Division<input name="name" placeholder="A"></label>
        <button class="btn" data-save>Add</button></div></div>
      <div class="card"><h2>Staff</h2><p class="muted">₹49 a year each; each chooses 2 subjects. Tick and activate after payment.</p>${
      r.staff.length
        ? `<table><tr><th></th><th>Name</th><th>Access</th><th>Subjects</th><th></th></tr>${r.staff.map((s) => `<tr>
            <td><input type="checkbox" class="seat-pick" value="${s.id}"></td>
            <td>${esc(s.contacts?.name || "")} <small class="muted">+${esc(String(s.contacts?.wa_id || "").replace(/^web:/, ""))}</small></td>
            <td>${s.seat && s.seat.active ? `<span class="tag">until ${esc(day(s.seat.paid_until))}</span>` : s.seat && s.seat.requested ? `<span class="tag off">asked, unpaid</span>` : `<span class="tag off">not active</span>`}</td>
            <td>${esc(((s.seat && s.seat.subjects) || []).join(", ") || "–")}</td>
            <td><div class="row"><button class="btn alt" data-open-person="${s.contact_id}">Open</button><button class="btn alt" data-seat-subjects="${s.id}" data-now="${esc(((s.seat && s.seat.subjects) || []).join(", "))}">Subjects</button></div></td></tr>`).join("")}</table>
          <div class="row" style="margin-top:10px"><button class="btn go" data-seat-activate="${id}">Paid: activate ticked for a year</button></div>`
        : `<p class="muted">No staff yet (they join with the staff code, or the Principal adds them on the website).</p>`
    }</div>`;
    const d = $("#detail");
    d.innerHTML = h;
    d.dataset.inst = id;
    d.dataset.kind = "inst";
  }

  // ---------- saving ----------
  const reload = () => ($("#detail").dataset.kind === "inst" ? institution($("#detail").dataset.inst) : person($("#detail").dataset.contact));
  $("#detail").addEventListener("click", async (e) => {
    const sa = e.target.closest("[data-seat-activate]");
    if (sa) {
      const ids = [...document.querySelectorAll(".seat-pick:checked")].map((x) => x.value);
      if (!ids.length) return toast("Tick the staff first.", true);
      if (!confirm(`Paid ₹${ids.length * 49}? Activate ${ids.length} staff for a year?`)) return;
      await act("staff_activate", { institution_id: sa.dataset.seatActivate, teacher_ids: ids }, "Activated");
      reload();
      staffBox();
      return;
    }
    const ss = e.target.closest("[data-seat-subjects]");
    if (ss) {
      const v = prompt("Subjects (2 at most, comma separated, e.g. maths, science):", ss.dataset.now || "");
      if (v == null) return;
      await act("staff_subjects_set", { teacher_id: ss.dataset.seatSubjects, subjects: v }, "Subjects saved");
      reload();
      return;
    }
    const cp = e.target.closest("[data-copy]");
    if (cp) {
      await navigator.clipboard.writeText(cp.dataset.copy).then(() => toast("Link copied"), () => toast("Select the link and copy it", true));
      return;
    }
    const ll = e.target.closest("[data-login-link]");
    if (ll) {
      const r = await call("login_link", { contact_id: ll.dataset.loginLink });
      const name = ($("#detail h2") || {}).textContent || "";
      const wa = (String(($("#detail [data-wa]") || { dataset: {} }).dataset.wa || "").match(/^\d{10,15}$/) || [])[0];
      const msg = `Hello, here is your link to set your Flairbary password: ${r.link}\nIt works once, for 7 days. After that, sign in at flairbary.in with your mobile number or email.`;
      ll.closest(".card").querySelector(".loginlink").innerHTML = `<div class="linkbox"><b>Sign-in link${name ? ` for ${esc(name.replace(/\s+(teacher|parent|new|institution_admin)$/i, ""))}` : ""}</b>
        <input readonly value="${esc(r.link)}" aria-label="Sign-in link">
        <button class="btn" data-copy="${esc(r.link)}">Copy link</button>
        ${wa ? `<a class="btn alt" target="_blank" rel="noopener" href="https://wa.me/${esc(wa)}?text=${encodeURIComponent(msg)}">Send on WhatsApp</a>` : ""}
        <small class="muted" style="flex-basis:100%">Works once, for 7 days. Anyone with it can set this person's password, so send it only to them.</small></div>`;
      return;
    }
    const openP = e.target.closest("[data-open-person]");
    if (openP) return person(openP.dataset.openPerson);
    const openI = e.target.closest("[data-open-inst]");
    if (openI) return institution(openI.dataset.openInst);
    const gg = e.target.closest("[data-grant-give]");
    if (gg) {
      const f = gg.closest("[data-form]");
      const v = formData(f);
      const [kind, plan] = String(v.kind).split(":");
      if (!v.until) return toast("Choose the last day", true);
      if (v.until < v.starts) return toast("The last day is before the start", true);
      gg.disabled = true;
      try {
        const r = await call("grant_give", {
          contact_id: $("#detail").dataset.contact, kind, plan, student_id: v.student_id, starts: v.starts,
          until: v.until, note: v.note, tell: v.tell,
        });
        toast(r.status === "active" ? `Given: on now, until ${dayIST(r.ends_at)}` : `Given: starts ${dayIST(r.starts_at)}`);
        reload();
      } catch (err) {
        if (err.message !== "signed out") toast(err.message, true);
      } finally {
        gg.disabled = false;
      }
      return;
    }
    const gc = e.target.closest("[data-grant-cancel]");
    if (gc) {
      if (!confirmInline(gc, "Take it away? Click again")) return;
      await act("grant_cancel", { grant_id: gc.dataset.grantCancel, contact_id: $("#detail").dataset.contact }, "Taken away");
      return reload();
    }
    const subBtn = e.target.closest("[data-sub-act]");
    if (subBtn) {
      const cell = subBtn.closest("[data-sub]");
      if (subBtn.dataset.subAct === "end_plan" && !confirmInline(subBtn, "End it? Click again")) return;
      await act(subBtn.dataset.subAct, {
        subscription_id: cell.dataset.sub,
        until: $("input[name=until]", cell).value,
        contact_id: $("#detail").dataset.contact,
      });
      return reload();
    }
    const save = e.target.closest("[data-save]");
    if (!save) return;
    const f = save.closest("[data-form]");
    const body = { ...formData(f), contact_id: $("#detail").dataset.contact };
    if (f.dataset.teacher) body.teacher_id = f.dataset.teacher;
    if (f.dataset.student) body.student_id = f.dataset.student;
    if (f.dataset.parent) body.parent_id = f.dataset.parent;
    if (f.dataset.inst) body.institution_id = f.dataset.inst;
    if (f.dataset.form === "save_contact") body.contact_id = $("#detail").dataset.contact;
    if (f.dataset.form === "grant_plan" && !body.until) return toast("Choose the end date", true);
    save.disabled = true;
    try {
      const r = await act(f.dataset.form, body, f.dataset.form === "grant_plan" ? "Plan given" : "Saved");
      if (f.dataset.form === "add_division" && r.join_code) toast(`Parents join with: JOIN ${r.join_code}`);
      reload();
    } catch { /* shown */ } finally {
      save.disabled = false;
    }
  });
  $("#detail").addEventListener("change", async (e) => {
    const gf = e.target.closest("[data-form=grant_give]");
    if (gf) {
      const v = formData(gf);
      if (e.target.name === "kind") {
        const child = $("[data-grant-child]", gf);
        if (child) child.hidden = !(v.kind === "tests_addon" || v.kind.startsWith("plan:"));
      }
      if (e.target.name === "period" || e.target.name === "starts") {
        if (v.period) $("input[name=until]", gf).value = periodEnd(v.starts, v.period);
      }
      if (e.target.name === "until") $("select[name=period]", gf).value = "";
      return;
    }
    const cb = e.target.closest("[data-std]");
    if (!cb) return;
    await act("save_standard", { standard_id: cb.closest("[data-standard]").dataset.standard, [cb.dataset.std]: cb.checked });
    reload();
  });
  $("#newInst").addEventListener("click", async (e) => {
    if (!e.target.closest("[data-do]")) return;
    const r = await act("add_institution", formData($("#newInst")), "School added");
    toast(`Staff code: ${r.staff_code}`);
    institution(r.institution_id);
    overview();
  });

  // ---------- free trials ----------
  function linkBox(link, t) {
    const msg = `Hello ${t.teacher_name}, here is your free Flairbary trial for ${t.class_name}. Open this link on your phone: ${link}`;
    return `<div class="linkbox"><b>Trial link for ${esc(t.teacher_name)}</b>
      <input readonly value="${esc(link)}" aria-label="Trial link">
      <button class="btn" data-copy="${esc(link)}">Copy link</button>
      ${t.phone ? `<a class="btn alt" target="_blank" rel="noopener" href="https://wa.me/${esc(t.phone)}?text=${encodeURIComponent(msg)}">Send on WhatsApp</a>` : ""}
      ${t.email ? `<a class="btn alt" href="mailto:${esc(t.email)}?subject=${encodeURIComponent("Your Flairbary trial")}&body=${encodeURIComponent(msg)}">Email</a>` : ""}
      <small class="muted" style="flex-basis:100%">Anyone with this link can open the class page until the trial ends, so send it only to the teacher. A new link does not stop older ones.</small></div>`;
  }
  const KIND_NAMES = { class: "Class", school: "School or college", parent: "Parent" };
  function showKind() {
    const k = $("#trialKind").value;
    $("#newTrial").querySelectorAll("[data-kind]").forEach((el) => (el.hidden = el.dataset.kind !== k));
  }
  $("#trialKind").addEventListener("change", showKind);
  /** Only the fields of the chosen kind of trial (and days and notes). */
  function trialBody() {
    const f = $("#newTrial");
    return Object.fromEntries([...f.querySelectorAll("[name]")]
      .filter((i) => !i.closest("[data-kind]") || !i.closest("[data-kind]").hidden)
      .map((i) => [i.name, i.value]));
  }
  async function trials() {
    const r = await call("trials");
    const sel = $("#trialInst");
    const keep = sel.value;
    sel.innerHTML = `<option value="">Choose…</option>${(r.institutions || []).map((i) => `<option value="${i.id}">${esc(i.name)}${i.town ? `, ${esc(i.town)}` : ""}</option>`).join("")}`;
    sel.value = keep;
    $("#trialList").innerHTML = r.trials.length
      ? `<table><tr><th>Who</th><th>Name</th><th>Ends</th><th>Families on Complete</th><th>Students / copies</th><th></th></tr>${
        r.trials.map((t) =>
          `<tr><td><span class="tag">${esc(KIND_NAMES[t.kind] || "Class")}</span><br><b>${esc(t.teacher_name)}</b><br><small class="muted">${t.phone ? "+" + esc(t.phone) : ""} ${esc(t.email || "")}</small></td>
          <td>${esc(t.class_name)}${t.notes ? `<br><small class="muted">${esc(t.notes)}</small>` : ""}</td>
          <td>${t.active ? `${esc(day(t.ends_at))}<br><span class="tag">${t.days_left} day${t.days_left === 1 ? "" : "s"} left</span>` : `<span class="tag off">ended</span>`}</td>
          <td>${t.families ?? 0}</td><td>${t.students == null ? "–" : `${t.students} / ${t.copies}`}</td>
          <td><div class="row">${t.active && t.kind === "class" ? `<button class="btn alt" data-trial="trial_link" data-id="${t.id}">New link</button>` : ""}
            <button class="btn alt" data-trial="trial_extend" data-id="${t.id}">+7 days</button>
            ${t.active ? `<button class="btn warn" data-trial="trial_end" data-id="${t.id}">End</button>` : ""}</div></td></tr>`
        ).join("")
      }</table>`
      : "No trials yet.";
    $("#trialList").dataset.rows = JSON.stringify(r.trials);
  }
  $("#trials").addEventListener("click", async (e) => {
    const copy = e.target.closest("[data-copy]");
    if (copy) {
      await navigator.clipboard.writeText(copy.dataset.copy).then(() => toast("Link copied"), () => toast("Select the link and copy it", true));
      return;
    }
    if (e.target.closest("[data-do=trial_create]")) {
      const btn = e.target.closest("button");
      btn.disabled = true;
      try {
        const r = await act("trial_create", trialBody(), "Trial started");
        const fam = r.trial.families ? ` ${r.trial.families} famil${r.trial.families === 1 ? "y has" : "ies have"} the Complete plan until ${day(r.trial.ends_at)}.` : "";
        $("#trialNew").innerHTML = r.link
          ? linkBox(r.link, r.trial) + (fam ? `<p class="muted">${esc(fam.trim())}</p>` : "")
          : `<div class="linkbox"><b>Trial started for ${esc(r.trial.class_name)}</b><span>Everything is on until ${esc(day(r.trial.ends_at))}.${esc(fam)}</span></div>`;
        $("#newTrial").querySelectorAll("input:not([name=days]), textarea").forEach((i) => (i.value = ""));
        trials();
      } catch { /* shown */ } finally {
        btn.disabled = false;
      }
      return;
    }
    const b = e.target.closest("[data-trial]");
    if (!b) return;
    const what = b.dataset.trial;
    if (what === "trial_end" && !confirmInline(b, "End now? Click again")) return;
    const rows = JSON.parse($("#trialList").dataset.rows || "[]");
    const t = rows.find((x) => x.id === b.dataset.id) || {};
    const r = await act(what, { id: b.dataset.id, days: 7 }, { trial_link: "New link made", trial_extend: "Trial extended by 7 days", trial_end: "Trial ended" }[what]);
    if (what === "trial_link") $("#trialNew").innerHTML = linkBox(r.link, t);
    trials();
  });

  // ---------- admins ----------
  async function admins() {
    const r = await call("admins");
    $("#adminList").innerHTML = `<table>${r.admins.map((a) =>
      `<tr><td><b>${esc(a.name || a.email)}</b>${a.id === r.me ? ` <span class="tag">you</span>` : ""}${a.disabled ? ` <span class="tag off">off</span>` : ""}
        ${a.authenticator ? "" : ` <span class="tag warn">no authenticator</span>`}
        <br><small class="muted">${esc(a.email)} · last sign-in ${esc(day(a.last_login_at) || "never")}</small></td>
        <td>${a.id === r.me ? "" : `<div class="row">
          <button class="btn alt" data-admin="${a.disabled ? "admin_enable" : "admin_disable"}" data-id="${a.id}">${a.disabled ? "Turn on" : "Turn off"}</button>
          <button class="btn alt" data-admin="admin_reset_password" data-id="${a.id}">New password</button>
          ${a.authenticator ? `<button class="btn alt" data-admin="admin_totp_reset" data-id="${a.id}">Clear authenticator</button>` : ""}</div>`}</td></tr>`
    ).join("")}</table>`;
  }
  $("#admins").addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    try {
      if (b.dataset.do === "admin_add") {
        await act("admin_add", formData($("#newAdmin")), "Admin added. Tell them their password in person or by phone.");
        $("#newAdmin").querySelectorAll("input").forEach((i) => (i.value = ""));
      } else if (b.dataset.do === "password") {
        await act("password", formData($("#myPass")), "Password changed. Other devices are signed out.");
        $("#myPass").querySelectorAll("input").forEach((i) => (i.value = ""));
      } else if (b.dataset.admin === "admin_reset_password") {
        const password = prompt("New password for this admin (10+ characters). Tell them in person or by phone:");
        if (!password) return;
        await act("admin_reset_password", { id: b.dataset.id, password }, "Password set");
      } else if (b.dataset.admin === "admin_totp_reset") {
        if (!confirmInline(b, "They set it up again. Click again")) return;
        await act("admin_totp_reset", { id: b.dataset.id }, "Cleared: they set up their authenticator at their next sign-in");
      } else if (b.dataset.admin) {
        await act(b.dataset.admin, { id: b.dataset.id }, "Saved");
      } else return;
      admins();
    } catch { /* shown */ }
  });

  // ---------- start ----------
  $("#loginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = formData(e.target);
    const btn = e.target.querySelector("button");
    btn.disabled = true;
    $("#loginText").textContent = "Signing in…";
    try {
      let device = "";
      try { device = localStorage.getItem(DEVICE) || ""; } catch { /* private mode */ }
      const r = await call("login", { email: f.email, password: f.password, device }, "");
      e.target.reset();
      $("#loginText").textContent = "";
      if (r.need_code) {
        pending = r.session;
        step("code");
        $("#codeForm [name=code]").focus();
      } else if (r.need_setup) {
        pending = r.session;
        setup(pending, true);
      } else {
        keep(r.session);
        open();
      }
    } catch (err) {
      $("#loginText").textContent = err.message === "Failed to fetch" ? "Flairbary is not reachable. Check your internet and try again." : err.message;
    } finally {
      btn.disabled = false;
    }
  });

  $("#codeForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = formData(e.target);
    const btn = e.target.querySelector("button");
    btn.disabled = true;
    try {
      const r = await call("login_code", { code: f.code.trim(), trust: f.trust }, pending);
      if (r.device) try { localStorage.setItem(DEVICE, r.device); } catch { /* private mode */ }
      e.target.reset();
      $("#codeText").textContent = "";
      pending = null;
      keep(r.session);
      if (r.admin && r.admin.recovery_left <= 2) toast(`Only ${r.admin.recovery_left} recovery codes left: make new ones in Admins and security.`, true);
      open();
    } catch (err) {
      $("#codeText").textContent = err.message;
      if (/sign in again|signed out|try again in/i.test(err.message)) setTimeout(() => signOut(err.message), 1800);
    } finally {
      btn.disabled = false;
    }
  });

  /**
   * Setting up the authenticator: scan the QR code, type the first code, save the recovery codes.
   * `first`: right after the first password (the page is still the sign-in page); otherwise from Security.
   */
  async function setup(token, first, into = $("#setupBox")) {
    if (first) step("setup");
    into.innerHTML = `<p class="muted">Loading…</p>`;
    let r;
    try { r = await call("totp_start", {}, token); } catch (err) { into.innerHTML = `<p>${esc(err.message)}</p>`; return; }
    into.innerHTML = `<h2 style="margin:0">${first ? "One more step: protect this account" : "Set up a new phone"}</h2>
      <p class="muted" style="margin:0">Install a free authenticator app (Google Authenticator or Microsoft Authenticator), tap <b>+</b>, and scan this code. Each sign-in will then ask for the 6-digit code it shows.</p>
      <div class="qr">${r.qr_svg}</div>
      <details><summary class="muted" style="cursor:pointer">Can't scan? Type this key instead</summary><p class="secret">${esc(r.secret.replace(/(.{4})/g, "$1 ").trim())}</p><p class="muted" style="font-size:14px">Account: ${esc(r.email)} · time-based</p></details>
      <label>The 6-digit code the app shows now<input class="code-in" data-k="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6"></label>
      <button class="btn" data-k="go">Turn it on</button><p class="muted" data-k="msg" role="status"></p>`;
    const go = async () => {
      const code = $("[data-k=code]", into).value.trim();
      try {
        const out = await call("totp_confirm", { code }, token);
        if (out.session) keep(out.session);
        into.innerHTML = `<h2 style="margin:0">Save your recovery codes</h2>
          <p class="muted" style="margin:0">If you lose your phone, each of these lets you sign in once in place of the 6-digit code. Write them down or print them and keep them somewhere safe. They are shown only now.</p>
          <div class="codes">${out.recovery.map((c) => `<span>${esc(c)}</span>`).join("")}</div>
          <div class="row"><button class="btn alt" data-k="copy">Copy</button><button class="btn alt" data-k="print">Print</button></div>
          <button class="btn" data-k="done">I've saved them</button>`;
        $("[data-k=copy]", into).onclick = () => navigator.clipboard.writeText(out.recovery.join("\n")).then(() => toast("Copied"));
        $("[data-k=print]", into).onclick = () => { const w = window.open("", "_blank"); if (w) { w.document.write(`<pre style="font:18px monospace">Flairbary admin recovery codes\n${esc(r.email)}\n\n${out.recovery.join("\n")}</pre>`); w.print(); } };
        $("[data-k=done]", into).onclick = () => {
          if (first) { pending = null; into.innerHTML = ""; open(); } else { toast("Your new phone is set up"); security(); }
        };
      } catch (err) {
        $("[data-k=msg]", into).textContent = err.message;
      }
    };
    $("[data-k=go]", into).onclick = go;
    $("[data-k=code]", into).addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
    $("[data-k=code]", into).focus();
  }

  // ---------- this admin's security ----------
  async function security() {
    const r = await call("admins");
    const me = r.admins.find((a) => a.id === r.me) || {};
    $("#security").innerHTML = `<h2>Your sign-in</h2>
      <p>${me.authenticator ? `<span class="tag">authenticator on</span>` : `<span class="tag warn">no authenticator</span>`} <span class="muted">${me.recovery_left} recovery codes left · signed in as ${esc(me.email)}</span></p>
      <div class="row"><button class="btn alt" data-sec-do="phone">Set up a new phone</button><button class="btn alt" data-sec-do="codes">New recovery codes</button>
        <button class="btn warn" data-sec-do="everywhere">Sign out every other device</button></div><div id="secBox" style="margin-top:12px"></div>`;
  }
  $("#security").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-sec-do]");
    if (!b) return;
    const box = $("#secBox");
    if (b.dataset.secDo === "phone") {
      box.className = "loginForm";
      setup(S.token, false, box);
    } else if (b.dataset.secDo === "codes") {
      if (!confirmInline(b, "Old codes stop working. Click again")) return;
      const out = await act("recovery_new", {}, "New recovery codes made");
      box.className = "";
      box.innerHTML = `<p class="muted">Save these; the old ones no longer work. They are shown only now.</p><div class="codes">${out.recovery.map((c) => `<span>${esc(c)}</span>`).join("")}</div>`;
    } else if (b.dataset.secDo === "everywhere") {
      if (!confirmInline(b, "Click again to sign out the others")) return;
      await act("signout_everywhere", {}, "Every other device is signed out, and trusted devices are forgotten");
      try { localStorage.removeItem(DEVICE); } catch { /* none */ }
    }
  });

  // ---------- activity log ----------
  let logAdmins = false;
  async function activity(more = false) {
    const f = formData($("#logFilters"));
    const box = $("#logBox");
    const before = more ? box.dataset.before : "";
    const r = await call("log_list", { q: f.q, admin: f.admin, before });
    if (!logAdmins) {
      $("#logFilters [name=admin]").innerHTML += r.admins.map((a) => `<option value="${a.id}">${esc(a.name || a.email)}</option>`).join("");
      logAdmins = true;
    }
    const rows = r.rows.map((x) => `<tr><td>${esc(String(x.at).slice(0, 16).replace("T", " "))}</td><td><b>${esc(x.action)}</b><br><small class="muted">${esc(x.admin || "")}</small></td>
      <td>${esc(x.target || "")}${x.details ? `<details><summary class="muted" style="cursor:pointer">details</summary><pre class="json">${esc(JSON.stringify(x.details, null, 2))}</pre></details>` : ""}</td>
      <td>${x.undo ? `<button class="btn alt" data-undo="${x.id}">Undo</button>` : ""}</td></tr>`).join("");
    box.dataset.before = r.rows.length ? r.rows[r.rows.length - 1].id : "";
    const table = `<table><thead><tr><th>When (UTC)</th><th>What</th><th>On</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;
    if (more) $("tbody", box).insertAdjacentHTML("beforeend", rows);
    else box.innerHTML = r.rows.length ? table : "Nothing matches.";
    const btn = $("#logMore");
    if (btn) btn.remove();
    if (r.rows.length === 100) box.insertAdjacentHTML("beforeend", `<p><button class="btn alt" id="logMore">Older</button></p>`);
  }
  $("#logFilters").addEventListener("click", (e) => { if (e.target.closest("[data-log]")) activity(); });
  $("#logFilters [name=q]").addEventListener("keydown", (e) => { if (e.key === "Enter") activity(); });
  $("#logBox").addEventListener("click", async (e) => {
    if (e.target.closest("#logMore")) return activity(true);
    const u = e.target.closest("[data-undo]");
    if (u && confirmInline(u, "Undo it? Click again")) {
      await act("log_undo", { id: u.dataset.undo }, "Undone");
      activity();
    }
  });

  // ---------- parents who signed up on the website ----------
  const PLAN_NAMES = { s_four: "Basic", s_all: "Complete", s_yearly: "Yearly", d_four: "Degree Basic", d_all: "Degree Complete", d_yearly: "Degree Yearly", tests25: "Add-on: 20 more tests a month (₹49/month)" };
  const cls = (st) => (st ? (st.standard ? `Std ${st.standard}` : st.standard_label || "") : "");
  const who = (p) => { const c = p && p.contacts; return c ? `${esc(c.name || "")} <small class="muted">+${esc(String(c.wa_id || "").replace(/^web:/, ""))}</small>` : ""; };
  async function parentsBox() {
    const r = await call("parents_overview");
    const pending = r.links.filter((x) => x.status === "pending");
    const done = r.links.filter((x) => x.status !== "pending").slice(0, 10);
    const openPlans = r.plans.filter((x) => !x.handled_at);
    const groups = new Map();
    for (const l of r.leads) {
      for (const [kind, name, area] of [["School", l.school_name, l.school_area], ["Tuition", l.tuition_name, l.tuition_area]]) {
        if (!name) continue;
        const key = `${kind}|${name.toLowerCase().replace(/\s+/g, " ").trim()}`;
        const g = groups.get(key) || { kind, name, areas: new Set(), rows: [] };
        if (area) g.areas.add(area);
        g.rows.push(l);
        groups.set(key, g);
      }
    }
    const lead = [...groups.values()].sort((a, b) => b.rows.length - a.rows.length);
    $("#parentsBox").innerHTML = `
      <h3>Asking to link to a class (${pending.length})</h3>
      ${pending.length ? `<table><tr><th>Parent</th><th>Child</th><th>Class</th><th>Roll</th><th></th></tr>${pending.map((x) => `<tr>
        <td>${who(x.parents)}</td><td>${esc((x.own && x.own.display_name) || "")} <small class="muted">${esc(cls(x.own))}</small></td><td>${esc(x.target_label || "")}</td>
        <td><input value="${esc(x.roll_no)}" data-roll="${x.id}" style="width:80px" aria-label="Roll number"></td>
        <td><div class="row"><button class="btn go" data-link-ok="${x.id}">Approve</button><button class="btn warn" data-link-no="${x.id}">Not this class</button></div></td></tr>`).join("")}</table>` : `<p class="muted">None waiting.</p>`}
      ${done.length ? `<details><summary class="muted">Decided recently</summary><table>${done.map((x) => `<tr><td>${who(x.parents)}</td><td>${esc((x.own && x.own.display_name) || "")}</td><td>${esc(x.target_label || "")} · roll ${esc(x.roll_no)}</td><td><span class="tag${x.status === "approved" ? "" : " off"}">${esc(x.status)}</span></td></tr>`).join("")}</table></details>` : ""}
      <h3 style="margin-top:18px">Asking for a plan (${openPlans.length})</h3>
      ${openPlans.length ? `<table><tr><th>Parent</th><th>Child</th><th>Plan</th><th>Asked</th><th></th></tr>${openPlans.map((x) => `<tr>
        <td>${who(x.parents)}</td><td>${esc((x.students && x.students.display_name) || "")} <small class="muted">${esc(cls(x.students))}</small></td><td>${esc(PLAN_NAMES[x.plan] || x.plan)}</td><td>${esc(day(x.created_at))}</td>
        <td><div class="row">${x.plan === "tests25"
          ? `<button class="btn go" data-addon-give="${x.id}">Paid: give 30 days</button>`
          : `<button class="btn alt" data-open-person="${x.parents && x.parents.contact_id}">Open (give the plan there)</button>`}
          ${x.parents && x.parents.contacts ? `<a class="btn alt" target="_blank" rel="noopener" href="https://wa.me/${esc(String(x.parents.contacts.wa_id).replace(/^web:/, ""))}?text=${encodeURIComponent(`Hello from Flairbary! Here is the payment link for the ${PLAN_NAMES[x.plan] || ""} plan: `)}">WhatsApp</a>` : ""}
          <button class="btn alt" data-plan-done="${x.id}">Done</button></div></td></tr>`).join("")}</table>` : `<p class="muted">None waiting.</p>`}
      <h3 style="margin-top:18px">Schools and classes parents named (${lead.length})</h3>
      ${lead.length ? `<table><tr><th></th><th>Name</th><th>Area</th><th>Families</th></tr>${lead.slice(0, 80).map((g) => `<tr><td><span class="tag">${g.kind}</span></td>
        <td><details><summary><b>${esc(g.name)}</b></summary>${g.rows.map((l) => `<div class="muted" style="font-size:14px">${who(l.parents)} · ${esc((l.students && l.students.display_name) || "")} ${esc(cls(l.students))}${g.kind === "Tuition" && l.tuition_teacher ? ` · teacher ${esc(l.tuition_teacher)}` : ""}${g.kind === "Tuition" && l.tuition_phone ? ` · +${esc(l.tuition_phone)}` : ""}</div>`).join("")}</details></td>
        <td>${esc([...g.areas].slice(0, 3).join(", "))}</td><td><b>${g.rows.length}</b></td></tr>`).join("")}</table>` : `<p class="muted">No parents yet.</p>`}`;
  }
  $("#parentsBox").addEventListener("click", async (e) => {
    const ok = e.target.closest("[data-link-ok]");
    const no = e.target.closest("[data-link-no]");
    const pd = e.target.closest("[data-plan-done]");
    const op = e.target.closest("[data-open-person]");
    const ag = e.target.closest("[data-addon-give]");
    if (ag) {
      if (!confirm("Has the parent paid ₹49 for the add-on? This gives the child 20 more tests a month for 30 days.")) return;
      const r = await act("addon_give", { id: ag.dataset.addonGive }, "Add-on given");
      if (r) toast(`Add-on until ${day(r.until)}`);
      parentsBox();
      return;
    }
    if (ok) {
      const roll = ($(`[data-roll="${ok.dataset.linkOk}"]`) || {}).value;
      if (!confirm("Approve? Have you checked with the class that this child is in it with this roll number?")) return;
      await act("link_decide", { id: ok.dataset.linkOk, approve: true, roll }, "Linked");
      parentsBox();
    } else if (no) {
      const note = prompt("Why not? (optional, for our notes)") ?? "";
      await act("link_decide", { id: no.dataset.linkNo, approve: false, note }, "Marked as not linked");
      parentsBox();
    } else if (pd) {
      await act("plan_request_done", { id: pd.dataset.planDone }, "Marked as done");
      parentsBox();
    } else if (op && op.dataset.openPerson) {
      person(op.dataset.openPerson);
      $("#detail").scrollIntoView({ behavior: "smooth" });
    }
  });

  // ---------- staff access requests and tickets ----------
  async function staffBox() {
    const r = await call("staff_overview");
    const box = $("#staffBox");
    const acc = r.tickets.filter((t) => t.kind === "staff_access");
    const sub = r.tickets.filter((t) => t.kind === "subjects");
    const wa = (t, text) => t.from_wa ? `<a class="btn alt" target="_blank" rel="noopener" href="https://wa.me/${esc(String(t.from_wa).replace(/^web:/, ""))}?text=${encodeURIComponent(text)}">WhatsApp</a>` : "";
    box.innerHTML = `<h3>Asking to activate staff (${acc.length})</h3>
      ${acc.length ? `<table><tr><th>From</th><th>Staff</th><th>Amount</th><th>Asked</th><th></th></tr>${acc.map((t) => `<tr>
        <td><b>${esc((t.owner && t.owner.name) || "")}</b><br><small class="muted">${esc(t.from_name || "")}</small></td>
        <td>${esc((t.details.names || []).join(", "))}${t.details.renew ? ` <small class="muted">(${t.details.renew} renewing)</small>` : ""}</td>
        <td><b>₹${esc(t.details.rupees)}</b></td><td>${esc(day(t.created_at))}</td>
        <td><div class="row"><button class="btn go" data-acc-ok="${t.id}">Paid: activate for a year</button>${wa(t, `Hello from Flairbary! Here is the payment link for staff access (₹${t.details.rupees}): `)}
          <button class="btn alt" data-tk-close="${t.id}">Close</button></div></td></tr>`).join("")}</table>` : `<p class="muted">None waiting.</p>`}
      <h3 style="margin-top:18px">Tickets: change subjects (${sub.length})</h3>
      ${sub.length ? `<table><tr><th>Staff</th><th>Now</th><th>Wants</th><th>Note</th><th></th></tr>${sub.map((t) => `<tr>
        <td><b>${esc(t.teacher_name || t.from_name || "")}</b><br><small class="muted">${esc((t.owner && t.owner.name) || "")}</small></td>
        <td>${esc((t.details.from || []).join(", "))}</td><td><b>${esc((t.details.to || []).join(", "))}</b></td><td>${esc(t.details.note || "")}</td>
        <td><div class="row"><button class="btn go" data-sub-ok="${t.id}">Change them</button><button class="btn warn" data-tk-no="${t.id}">Decline</button>${wa(t, "Hello from Flairbary about your subjects: ")}</div></td></tr>`).join("")}</table>` : `<p class="muted">None open.</p>`}`;
    box.onclick = async (e) => {
      const find = (el, key) => r.tickets.find((t) => t.id === el.dataset[key]);
      const ok = e.target.closest("[data-acc-ok]");
      if (ok) {
        const t = find(ok, "accOk");
        if (!confirm(`Has ₹${t.details.rupees} been paid? Activate ${t.details.count} staff for a year?`)) return;
        const body = t.owner && t.owner.kind === "institution" ? { institution_id: t.owner.id } : { owner_teacher_id: t.owner && t.owner.id };
        await act("staff_activate", { ...body, teacher_ids: t.details.teacher_ids, ticket_id: t.id }, "Activated");
        return staffBox();
      }
      const so = e.target.closest("[data-sub-ok]");
      if (so) {
        const t = find(so, "subOk");
        if (!confirm(`Change ${t.teacher_name || "their"} subjects to ${(t.details.to || []).join(", ")}?`)) return;
        await act("staff_subjects_set", { teacher_id: t.teacher_id, subjects: t.details.to, ticket_id: t.id }, "Subjects changed");
        return staffBox();
      }
      const no = e.target.closest("[data-tk-no], [data-tk-close]");
      if (no) {
        const note = prompt("Note for our records (optional):") ?? null;
        if (note === null) return;
        await act("ticket_close", { id: no.dataset.tkNo || no.dataset.tkClose, status: no.dataset.tkNo ? "declined" : "done", note }, "Closed");
        return staffBox();
      }
    };
  }

  // ---------- practice papers to check before families get them ----------
  async function practiceBox() {
    const r = await call("practice_review");
    const box = $("#practiceBox");
    const waiting = r.papers.filter((p) => p.status === "waiting");
    const decided = r.papers.filter((p) => p.status !== "waiting");
    const pointsOf = (p, q) => ((p.scheme || []).find((s) => s.q === q) || {}).points || [];
    box.innerHTML = `${waiting.length ? waiting.map((p) => `<details class="pp" data-pp="${p.id}"${waiting.length === 1 ? " open" : ""}>
        <summary><b>${esc(p.title)}</b> · ${esc({ STATE: "State board", CBSE: "CBSE", ICSE: "ICSE" }[p.board] || "Any board")} · Std ${esc(p.standard || "–")} · ${esc(p.subject.charAt(0).toUpperCase() + p.subject.slice(1))} · ${p.total} marks
          ${p.asking ? `<span class="tag warn">${p.asking} famil${p.asking === 1 ? "y" : "ies"} waiting</span>` : ""}</summary>
        ${p.questions.map((q) => `<div class="pp-q" data-q="${esc(q.q)}"><b>${esc(q.q)}</b>
          <div><textarea rows="2" data-f="text" aria-label="Question ${esc(q.q)}">${esc(q.text)}</textarea>
            <small class="muted">Answer key: what a full-mark answer needs, one point per line</small>
            <textarea rows="${Math.max(2, pointsOf(p, q.q).length)}" data-f="points" aria-label="Answer key for ${esc(q.q)}">${esc(pointsOf(p, q.q).join("\n"))}</textarea></div>
          <label class="muted" style="font-size:12px">Marks<input type="number" min="0.5" max="20" step="0.5" value="${q.max}" data-f="max"></label></div>`).join("")}
        <div class="row" style="margin-top:10px"><button class="btn go" data-pp-ok="${p.id}">Approve${p.asking ? " and send to the families" : ""}</button>
          <button class="btn warn" data-pp-no="${p.id}">Reject</button></div></details>`).join("") : `<p class="muted">Nothing to check.</p>`}
      ${decided.length ? `<details style="margin-top:12px"><summary class="muted">Checked recently (${decided.length})</summary><table>${decided.map((p) => `<tr>
        <td>${esc(p.title)}</td><td>Std ${esc(p.standard || "–")} · ${esc(p.subject)}</td><td>${esc(day(p.reviewed_at))}</td>
        <td><span class="tag${p.status === "approved" ? "" : " off"}">${esc(p.status)}</span></td></tr>`).join("")}</table></details>` : ""}`;
    box.onclick = async (e) => {
      const ok = e.target.closest("[data-pp-ok]");
      const no = e.target.closest("[data-pp-no]");
      if (ok) {
        const card = ok.closest("[data-pp]");
        const edits = [...card.querySelectorAll("[data-q]")].map((row) => ({
          q: row.dataset.q,
          text: row.querySelector("[data-f=text]").value,
          max: Number(row.querySelector("[data-f=max]").value),
          points: row.querySelector("[data-f=points]").value.split("\n").map((x) => x.trim()).filter(Boolean),
        }));
        ok.disabled = true;
        try {
          const out = await act("practice_approve", { id: ok.dataset.ppOk, edits }, "Approved");
          if (out.given) toast(`Sent to ${out.given} famil${out.given === 1 ? "y" : "ies"}`);
          practiceBox();
        } catch {
          ok.disabled = false;
        }
      } else if (no) {
        if (!confirmInline(no, "Reject? Click again")) return;
        const note = prompt("Why? (optional, for our notes)") ?? "";
        const out = await act("practice_reject", { id: no.dataset.ppNo, note }, "Rejected");
        if (out.told) toast(`${out.told} famil${out.told === 1 ? "y" : "ies"} will be asked to request it again`);
        practiceBox();
      }
    };
  }

  // ---------- sections ----------
  // Each section loads the first time it's opened (and again when "fresh" is asked for).
  const SECTIONS = {
    home: overview,
    people: () => {},
    trials,
    parents: parentsBox,
    staff: staffBox,
    practice: practiceBox,
    log: () => activity(),
    security: async () => { await Promise.all([security(), admins(), overview()]); },
  };
  const loaded = new Set();
  async function show(fresh = false) {
    const name = (location.hash.match(/^#\/([a-z]+)/) || [])[1] || "home";
    const sec = document.querySelector(`.sec[data-sec="${name}"]`) ? name : "home";
    document.querySelectorAll(".sec").forEach((x) => (x.hidden = x.dataset.sec !== sec));
    document.querySelectorAll("#side a").forEach((a) => a.setAttribute("aria-current", a.dataset.sec === sec ? "page" : "false"));
    const fn = SECTIONS[sec] || (FBA.sections[sec] && FBA.sections[sec].open);
    if (!fn || (loaded.has(sec) && !fresh)) return;
    loaded.add(sec);
    try { await fn(); } catch (e) { loaded.delete(sec); if (e.message !== "signed out") toast(e.message, true); }
  }
  window.addEventListener("hashchange", () => { if (S && S.token) show(); });

  async function open() {
    $("#login").hidden = true;
    $("#app").hidden = false;
    $("#out").hidden = false;
    loaded.clear();
    try {
      const o = await call("overview");
      $("#me").textContent = `Signed in as ${o.me.name || o.me.email}`;
    } catch (e) {
      if (e.message !== "signed out") toast(e.message, true);
      return;
    }
    // Sections still being built stay out of the menu.
    document.querySelectorAll("#side a").forEach((a) => (a.hidden = !(SECTIONS[a.dataset.sec] || FBA.sections[a.dataset.sec])));
    if (!location.hash.startsWith("#/")) history.replaceState(null, "", "#/home");
    show();
  }

  function start() {
    const h = new URLSearchParams(location.hash.slice(1));
    const drv = h.get("drive");
    if (drv) history.replaceState(null, "", `${location.pathname}#/security`);
    if (!S || !S.token) return signOut();
    if (drv) {
      const m = {
        connected: "Google Drive connected",
        cancelled: "Drive connection cancelled",
        expired: "That took too long. Try connecting again.",
        error: "Google did not finish the connection. Try again.",
      };
      toast(m[drv] || drv, drv !== "connected");
    }
    open();
  }
  start();
})();
