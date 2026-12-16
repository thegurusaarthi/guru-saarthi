// Flairbary app, parent and Principal / Head of Department views, and the account settings everyone shares.
(() => {
  "use strict";
  const FB = window.FB;
  const { $, esc, api, act, toast, icon, chart, tcol, n, dt, plural, subjectName } = FB;
  const WA = "919820543299";
  const waLink = (text) => `https://wa.me/${WA}?text=${encodeURIComponent(text)}`;

  // ---------- account settings (everyone) ----------
  FB.accountSettings = (el) => {
    const me = FB.me;
    el.innerHTML = `<section class="sheet"><header><h2>Your account</h2></header><div class="form">
        <label class="field">Your name<input id="ac-name" value="${esc(me.name || "")}" maxlength="60" autocomplete="name"></label>
        <div><button class="btn ghost" id="ac-name-go">Save name</button></div></div></section>
      <section class="sheet"><header><h2>Signing in</h2></header>
        <p class="muted">${me.phone ? `Mobile number <b>+${esc(me.phone.slice(0, 2))} ${esc(me.phone.slice(2))}</b>. ` : ""}You can also sign in with your email.</p>
        <div class="form"><label class="field">Email<input id="ac-email" type="email" value="${esc(me.email || "")}" autocomplete="email"></label>
        <div><button class="btn ghost" id="ac-email-go">Save email</button></div></div></section>
      <section class="sheet"><header><h2>Change your password</h2></header><div class="form">
        <label class="field">Current password<input id="ac-old" type="password" autocomplete="current-password"></label>
        <label class="field">New password <small>at least 8 characters</small><input id="ac-new" type="password" autocomplete="new-password"></label>
        <div><button class="btn ghost" id="ac-pw-go">Change password</button></div></div></section>
      <section class="sheet"><header><h2>Devices</h2></header><p class="muted">Signed in on a phone or computer you no longer use? Sign out everywhere, then sign in again here.</p>
        <p style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn ghost" id="ac-out">${icon("out")}Sign out</button><button class="btn danger" id="ac-all">Sign out everywhere</button></p></section>`;
    $("#ac-name-go").addEventListener("click", async () => {
      const r = await act("name_change", { name: $("#ac-name").value }, "Name saved");
      if (r) { FB.me.name = r.name; FB.refreshNav(); }
    });
    $("#ac-email-go").addEventListener("click", async () => {
      const r = await act("email_change", { email: $("#ac-email").value.trim() }, "Email saved");
      if (r) FB.me.email = r.email;
    });
    $("#ac-pw-go").addEventListener("click", async () => {
      if ($("#ac-new").value.length < 8) return toast("Use at least 8 characters for the new password.", true);
      if (await act("password_change", { old: $("#ac-old").value, password: $("#ac-new").value }, "Password changed")) { $("#ac-old").value = ""; $("#ac-new").value = ""; }
    });
    $("#ac-out").addEventListener("click", () => FB.signOut(false));
    $("#ac-all").addEventListener("click", () => { if (confirm("Sign out on every phone and computer, including this one?")) FB.signOut(true); });
  };
  const simpleSettings = async (view) => { FB.head("Settings", ""); view.innerHTML = `<div class="settings" id="acct"></div>`; FB.accountSettings($("#acct")); };

  // ---------- parents ----------
  let P = null;
  let childIdx = 0;
  async function parentToday(view) {
    P = await api("p_home");
    if (P.locked) return parentLocked(view);
    const kids = P.children || [];
    if (!kids.length) {
      FB.head(`${FB.greet()}`, "");
      view.innerHTML = `<section class="sheet empty"><h3>No child linked yet</h3><p>Your child's teacher or school shares a Flairbary join link. Open it on WhatsApp to link your child.</p></section>`;
      return;
    }
    childIdx = Math.min(childIdx, kids.length - 1);
    const k = kids[childIdx];
    const first = (FB.me.name || "").split(" ")[0];
    FB.head(`${FB.greet()}${first ? `, ${first}` : ""}`, `${esc(k.name)}${k.class ? ` · ${esc(k.class)}` : ""}`);
    const marked = k.results.filter((r) => r.max);
    const last = marked[marked.length - 1];
    // Subjects: latest score and the change since the previous test of the same subject.
    const bySub = new Map();
    for (const r of marked) { const a = bySub.get(r.subject || "test") || []; a.push(r); bySub.set(r.subject || "test", a); }
    const subjects = [...bySub.entries()].map(([s, list]) => {
      const l = list[list.length - 1];
      const prev = list[list.length - 2];
      return { s, last: l.pct, change: prev ? l.pct - prev.pct : null, series: list.map((x) => x.pct), n: list.length };
    }).sort((a, b) => a.last - b.last);
    view.innerHTML = `${kids.length > 1 ? `<div class="kids" role="group" aria-label="Your children">${kids.map((c, i) => `<button data-kid="${i}" aria-pressed="${i === childIdx}">${esc(c.name)}</button>`).join("")}</div>` : ""}
      ${last ? `<section class="sheet"><div class="pulse">${FB.redmark(last.pct, `last test · ${subjectName(last.subject)}`)}
          <div><h2 style="font-size:22px;margin-bottom:6px">${esc(k.name)} scored ${last.total} out of ${last.max} in ${esc(subjectName(last.subject))}</h2>
          <p class="muted">${esc(dt(last.date, { weekday: "long", day: "numeric", month: "long" }))}${last.weakest_topic ? ` · needs practice in <b>${esc(last.weakest_topic)}</b>` : ""}</p>
          ${k.repeated_weak_topics.length ? `<p style="display:flex;gap:8px;flex-wrap:wrap;margin:0">${k.repeated_weak_topics.slice(0, 4).map((t) => `<span class="chip mango">${esc(t.topic)} · ${t.times} tests</span>`).join("")}</p>` : ""}</div></div></section>`
        : `<section class="sheet empty"><h3>No marked tests yet</h3><p>When ${esc(k.name)}'s copies are checked, the marks appear here and on WhatsApp.</p></section>`}
      ${subjects.length ? `<h2 style="font-size:19px;margin:22px 0 12px">Subjects</h2><div class="subjects">${subjects.map((x) => `<div class="subj"><b>${esc(subjectName(x.s))}</b>
          <span class="v" style="color:${x.last < 35 ? "#b42323" : "inherit"}">${x.last}%</span>
          <span class="chg ${x.change > 0 ? "up" : x.change < 0 ? "down" : "muted"}">${x.change == null ? `${plural(x.n, "test")} so far` : `${x.change > 0 ? "+" : ""}${x.change} since the last test`}</span>${x.n > 1 ? chart.spark(x.series) : ""}</div>`).join("")}</div>` : ""}
      ${marked.length > 1 ? `<section class="sheet" style="margin-top:18px"><header><h2>Every test</h2><span class="side-note">hover a point for the subject</span></header><div id="pk-line" data-label="Scores over time"></div></section>` : ""}
      <section class="sheet" style="margin-top:18px"><header><h2>Results</h2></header>${k.results.length ? `<div class="table-wrap" style="border:0"><table class="data"><thead><tr><th>Date</th><th>Subject</th><th class="r">Marks</th><th>Needs practice</th><th></th></tr></thead><tbody>
        ${[...k.results].reverse().map((r) => `<tr style="cursor:default"><td style="white-space:nowrap">${esc(dt(r.date))}</td><td>${esc(subjectName(r.subject))}</td>
          <td class="r"><b style="color:${tcol(r.pct)}">${r.total}/${r.max}</b></td><td>${r.weakest_topic ? esc(r.weakest_topic) : '<span class="faint">–</span>'}</td>
          <td>${r.download ? `<a href="${esc(r.download)}">Download copy</a>` : ""}</td></tr>`).join("")}</tbody></table></div>` : `<p class="muted">No results yet.</p>`}</section>
      ${P.referral_code ? `<section class="sheet" style="margin-top:18px"><header><h2>Invite other parents</h2></header><p class="muted">When 10 parents you invite start a plan, you get ₹300 off your next payment. Your code: <b>${esc(P.referral_code)}</b></p></section>` : ""}`;
    if (marked.length > 1) chart.line($("#pk-line"), marked.map((r) => ({ label: dt(r.date), y: r.pct, tip: `<b>${r.pct}%</b> ${esc(subjectName(r.subject))}<br><span>${esc(dt(r.date))} · ${r.total}/${r.max}</span>` })));
    view.addEventListener("click", (e) => {
      const b = e.target.closest("[data-kid]");
      if (b) { childIdx = Number(b.dataset.kid); parentToday(view); }
    }, { once: true });
  }
  function parentLocked(view) {
    FB.head(`${FB.greet()}`, "");
    view.innerHTML = `<section class="sheet"><div class="locked"><div><h2 style="font-size:26px;margin-bottom:8px">Your child's copies are checked free</h2>
        <p class="muted">You get the marks on WhatsApp the evening after each test. With a plan, you see everything here too:</p>
        <ul><li>The full report as soon as a copy is checked, with a voice note in Marathi, Hindi or English</li><li>Progress in every subject, test after test</li>
        <li>Practice questions every evening for the topics your child got wrong</li><li>A short test at home every week</li></ul>
        <p style="display:flex;gap:10px;flex-wrap:wrap"><a class="btn" href="/parents.html#plans">See the plans</a><a class="btn ghost" href="${waLink("I'd like a Flairbary plan for my child")}" target="_blank" rel="noopener">${icon("wa")}Ask us</a></p></div>
      <div class="sheet" style="background:var(--foam)"><p class="muted" style="margin:0 0 4px">Plans start at</p><div style="font-family:var(--display);font-size:44px;font-weight:800;letter-spacing:-0.03em">₹169<small style="font-size:18px;color:var(--muted);font-weight:600"> a month</small></div>
        <p class="muted" style="margin:6px 0 0">Cancel any time. Full refund within 7 days of the first payment.</p></div></div></section>`;
  }

  FB.views.parent = {
    short: "Parent",
    ident: (me) => `<b>${esc(me.name || "Parent")}</b><span>${me.parent && me.parent.has_plan ? "Plan active" : "Free checking"}</span>`,
    mobileTitle: (me) => `<b>${esc(me.name || "Flairbary")}</b><span>Parent</span>`,
    nav: [{ id: "today", label: "My child", icon: "child" }, { id: "settings", label: "Settings", icon: "settings" }],
    tabs: [{ id: "today", label: "My child", icon: "child" }, { id: "settings", label: "Settings", icon: "settings" }],
    routes: { today: parentToday, settings: simpleSettings },
  };

  // ---------- Principals and Heads of Department ----------
  let I = null;
  /** "8A · maths" → "8A · Maths". */
  const group = (g) => String(g).replace(/ · ([a-z]+)$/, (_, s) => ` · ${subjectName(s)}`);
  async function schoolToday(view) {
    I = await api("i_home");
    FB.head(I.title, "Last 30 days of checked copies");
    const S = I.last_30_days;
    const paying = I.divisions.reduce((a, d) => a + d.paying, 0);
    const students = I.divisions.reduce((a, d) => a + d.students, 0);
    const low = [...S.rows].sort((a, b) => a.average_pct - b.average_pct);
    view.innerHTML = `${S.copies ? `<section class="sheet"><div class="pulse">${FB.redmark(S.overall_pct, "school average")}
        <div><h2 style="font-size:22px;margin-bottom:6px">${plural(S.copies, "copy", "copies")} checked across ${plural(S.rows.length, "class and subject", "classes and subjects")}</h2>
        <p class="muted">${low.length ? `Lowest: <b>${esc(group(low[0].group))}</b> at ${low[0].average_pct}%. Highest: <b>${esc(group(low[low.length - 1].group))}</b> at ${low[low.length - 1].average_pct}%.` : ""}</p></div></div></section>`
      : `<section class="sheet empty"><h3>No copies checked in the last 30 days</h3><p>Results appear here as your teachers check unit tests.</p></section>`}
      <div class="ledger"><div><div class="v">${n(S.copies)}</div><div class="k">copies checked, 30 days</div></div>
        <div><div class="v">${I.divisions.length}</div><div class="k">divisions on Flairbary</div></div>
        <div><div class="v">${paying}<small> / ${students}</small></div><div class="k">families with a plan</div></div>
        <div><div class="v">${esc(I.staff_code)}</div><div class="k">staff code for your teachers</div></div></div>
      <div class="grid g-2"><section class="sheet"><header><h2>School average by week</h2><span class="side-note">last 4 months</span></header><div id="sc-line" data-label="School average by week"></div></section>
        <section class="sheet"><header><h2>Classes and subjects</h2><span class="side-note">lowest first</span></header>${low.length ? chart.hbars(low.slice(0, 10).map((r) => ({ label: group(r.group), pct: r.average_pct, tip: `<b>${esc(group(r.group))}</b><br><span>${plural(r.copies, "copy", "copies")}</span>` }))) : `<p class="muted">Nothing yet.</p>`}
          ${low.length > 10 ? `<p style="margin:12px 0 0"><a href="#/divisions">See all</a></p>` : ""}</section></div>
      ${I.analysis ? `<section class="sheet" style="margin-top:18px"><header><h2>Suggestions for teachers and management</h2><span class="side-note">${esc(dt(I.analysis_at))}</span></header><p style="white-space:pre-wrap;max-width:80ch">${esc(I.analysis)}</p></section>` : ""}`;
    chart.line($("#sc-line"), I.trend.map((w) => ({ label: dt(w.week), y: w.average_pct, tip: `<b>${w.average_pct}%</b> week of ${esc(dt(w.week))}<br><span>${plural(w.copies, "copy", "copies")}</span>` })));
    FB.tips(view);
  }
  async function schoolDivisions(view) {
    I = I || (await api("i_home"));
    FB.head("Divisions", I.title);
    view.innerHTML = `<section class="sheet"><header><h2>Every division</h2></header>${I.divisions.length ? `<div class="table-wrap" style="border:0"><table class="data"><thead><tr><th>Division</th><th class="r">Students</th><th>Families with a plan</th><th>Copies this month</th></tr></thead><tbody>
        ${I.divisions.map((d) => { const u = d.copies_allowed ? Math.round((d.copies_used / d.copies_allowed) * 100) : 0; return `<tr style="cursor:default"><td><b>${esc(d.label)}</b></td><td class="r">${d.students}</td>
          <td><div class="scorebar"><span class="track2"><i style="width:${d.share_pct}%;background:#077b90"></i></span><b>${d.paying}</b></div></td>
          <td><div class="scorebar"><span class="track2"><i style="width:${Math.min(100, u)}%;background:${u >= 100 ? "#de3b3b" : u >= 80 ? "#f0a12a" : "#1cc6d8"}"></i></span><b style="min-width:90px">${d.copies_used}/${d.copies_allowed}</b></div></td></tr>`; }).join("")}</tbody></table></div>`
      : `<p class="muted">No divisions yet. We add them when your school is set up.</p>`}</section>
      <section class="sheet" style="margin-top:18px"><header><h2>Classes and subjects, last 30 days</h2></header>${I.last_30_days.rows.length ? chart.hbars(I.last_30_days.rows.map((r) => ({ label: group(r.group), pct: r.average_pct, tip: `<b>${esc(group(r.group))}</b><br><span>${plural(r.copies, "copy", "copies")}</span>` }))) : `<p class="muted">Nothing yet.</p>`}</section>`;
    FB.tips(view);
  }

  FB.views.institution = {
    short: "School",
    ident: (me) => `<b>${esc(me.institution.name)}</b><span>${esc(me.name || "")}</span><span class="chip">${me.institution.kind === "degree" ? "College" : "School"}</span>`,
    mobileTitle: (me) => `<b>${esc(me.institution.name)}</b><span>${me.institution.kind === "degree" ? "College" : "School"}</span>`,
    nav: [{ id: "today", label: "School overview", icon: "school" }, { id: "divisions", label: "Divisions", icon: "divisions" }, { id: "settings", label: "Settings", icon: "settings" }],
    tabs: [{ id: "today", label: "Overview", icon: "school" }, { id: "divisions", label: "Divisions", icon: "divisions" }, { id: "settings", label: "Settings", icon: "settings" }],
    routes: { today: schoolToday, divisions: schoolDivisions, settings: simpleSettings },
  };
})();
