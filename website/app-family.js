// Flairbary app, parent and Principal / Head of Department views, and the account settings everyone shares.
(() => {
  "use strict";
  const FB = window.FB;
  const { $, $$, esc, api, act, toast, icon, chart, tcol, n, dt, plural, subjectName } = FB;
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
        <div id="ac-confirm"></div>
        <div><button class="btn ghost" id="ac-email-go">Save email</button></div></div></section>
      <section class="sheet"><header><h2>Change your password</h2></header><div class="form">
        <label class="field">Current password<input id="ac-old" type="password" autocomplete="current-password"></label>
        <label class="field">New password <small>at least 8 characters</small><input id="ac-new" type="password" autocomplete="new-password"></label>
        <div><button class="btn ghost" id="ac-pw-go">Change password</button></div></div></section>
      <section class="sheet"><header><h2>Devices</h2></header><p class="muted">Signed in on a phone or computer you no longer use? Sign out everywhere, then sign in again here.</p>
        <p style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn ghost" id="ac-out">${icon("out")}Sign out</button><button class="btn danger" id="ac-all">Sign out everywhere</button></p></section>
      <section class="sheet"><header><h2>Delete your profile</h2></header>
        <p class="muted">Removes your Flairbary profile and what's in it, for good. You'll see exactly what goes before anything is deleted.</p>
        <div id="ac-del"><button class="btn danger" id="ac-del-go">Delete my profile…</button></div></section>`;
    // Password recovery goes only to a confirmed email.
    const confirmBox = () => {
      const box = $("#ac-confirm");
      if (!FB.me.email) {
        box.innerHTML = `<p class="notice"><span>Add your email: if you forget your password, the reset link goes there.</span></p>`;
      } else if (FB.me.email_confirmed) {
        box.innerHTML = `<p class="muted" style="margin:0">${icon("check")} Confirmed. If you forget your password, we send the reset link here.</p>`;
      } else {
        box.innerHTML = `<div class="notice"><p>Please confirm this email: open the link we sent to it. Until then, a forgotten password can't be reset by email.</p>
          ${FB.me.email_on === false ? "" : `<button class="btn ghost" id="ac-resend">Send the link again</button>`}</div>`;
        const b = $("#ac-resend");
        if (b) b.addEventListener("click", async () => { if (await act("email_confirm_send", {}, "Sent. Check your inbox and spam folder.")) b.disabled = true; });
      }
    };
    confirmBox();
    $("#ac-name-go").addEventListener("click", async () => {
      const r = await act("name_change", { name: $("#ac-name").value }, "Name saved");
      if (r) { FB.me.name = r.name; FB.refreshNav(); }
    });
    $("#ac-email-go").addEventListener("click", async () => {
      const r = await act("email_change", { email: $("#ac-email").value.trim() }, "Email saved");
      if (r) {
        FB.me.email = r.email;
        FB.me.email_confirmed = Boolean(r.confirmed);
        if (r.confirm_sent) toast("We've sent a link to confirm it.");
        confirmBox();
      }
    });
    $("#ac-pw-go").addEventListener("click", async () => {
      if ($("#ac-new").value.length < 8) return toast("Use at least 8 characters for the new password.", true);
      if (await act("password_change", { old: $("#ac-old").value, password: $("#ac-new").value }, "Password changed")) { $("#ac-old").value = ""; $("#ac-new").value = ""; }
    });
    $("#ac-del-go").addEventListener("click", () => deleteStep($("#ac-del")));
    $("#ac-out").addEventListener("click", () => FB.signOut(false));
    $("#ac-all").addEventListener("click", () => { if (confirm("Sign out on every phone and computer, including this one?")) FB.signOut(true); });
  };
  // Deleting your own profile: what goes (from the server), then password + DELETE.
  async function deleteStep(box) {
    box.innerHTML = `<p class="muted">Checking what your profile holds…</p>`;
    let r;
    try { r = await api("delete_preview"); } catch (x) { box.innerHTML = `<p class="notice"><span>${esc(x.message)}</span></p>`; return; }
    const li = (on, t) => (on ? `<li>${t}</li>` : "");
    const goes = r.role === "parent"
      ? `<ul>${li(true, "Your profile, sign-in and messages")}${li(r.children, `Reports, plans and practice for ${plural(r.children, "child", "children")}`)}${li(r.copies, `${plural(r.copies, "test", "tests")} you sent, with their photos`)}</ul>
         <p class="muted">Copies your child's class or school checked stay with them.</p>`
      : r.role === "teacher"
      ? `<ul>${li(true, "Your profile and sign-in")}${li(r.students, `${plural(r.students, "student", "students")} and their marks`)}${li(r.papers, plural(r.papers, "question paper", "question papers"))}${li(r.copies, `${plural(r.copies, "checked copy", "checked copies")} and their photos`)}${li(r.staff, `${plural(r.staff, "staff member loses", "staff members lose")} access to your class`)}</ul>
         <p class="muted">Parents linked to your students stop getting reports.</p>`
      : `<ul>${li(true, "Your profile and sign-in")}</ul><p class="muted">Papers and copies you checked stay with your ${r.role === "staff" ? "school or class" : "class"}.</p>`;
    if (r.blocked) {
      box.innerHTML = `<div class="notice red"><p>${esc(r.blocked_text)}</p></div>
        <p><a class="btn" href="mailto:help@flairbary.in?subject=${encodeURIComponent("Delete my Flairbary profile")}">Write to help@flairbary.in</a></p>`;
      return;
    }
    box.innerHTML = `<div class="notice red" style="display:block"><p><b>This deletes, for good:</b></p>${goes}
        ${r.paid_plans ? `<p>Your paid plan ends now. A refund is possible only within 7 days of paying (see the Terms).</p>` : ""}
        ${r.principal ? `<p>You're the Principal or Head of Department contact for a school: the school stays on Flairbary. Write to us to name someone else.</p>` : ""}</div>
      <div class="form">
        <label class="field">Your password<input id="ac-del-pw" type="password" autocomplete="current-password"></label>
        <label class="field"><span>Type <b>DELETE</b> to confirm</span><input id="ac-del-word" autocomplete="off" autocapitalize="characters"></label>
        <div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn danger" id="ac-del-yes">Delete my profile for good</button><button class="btn ghost" id="ac-del-no">Keep my profile</button></div></div>`;
    $("#ac-del-no").addEventListener("click", () => {
      box.innerHTML = `<button class="btn danger" id="ac-del-go">Delete my profile…</button>`;
      $("#ac-del-go").addEventListener("click", () => deleteStep(box));
    });
    $("#ac-del-yes").addEventListener("click", async (e) => {
      if ($("#ac-del-word").value.trim().toUpperCase() !== "DELETE") return toast("Type DELETE to confirm.", true);
      if (!$("#ac-del-pw").value) return toast("Enter your password.", true);
      e.target.disabled = true;
      const done = await act("delete_profile", { password: $("#ac-del-pw").value, confirm: $("#ac-del-word").value }, "Deleted");
      if (done) return FB.gone();
      e.target.disabled = false;
    });
  }
  const simpleSettings = async (view) => { FB.head("Settings", ""); view.innerHTML = `<div class="settings" id="acct"></div>`; FB.accountSettings($("#acct")); };

  // ---------- parents ----------
  let P = null;
  let childIdx = 0;
  // Prices and limits in <span data-cfg>: the site fills in the values set in the Admin page.
  const C = (k, t) => `<span data-cfg=${k}>${t}</span>`;
  const PRICES = { school: [["s_four", "Basic", `${C("price.s_four", "₹169")} a month`, `Any 4 subjects · ${C("tests.basic", "4")} tests a month you check yourself`], ["s_all", "Complete", `${C("price.s_all", "₹219")} a month`, `All subjects · ${C("tests.complete", "10")} tests a month you check yourself`], ["s_yearly", "Yearly", `${C("price.s_yearly", "₹1,799")} a year`, "Everything in Complete, 12 months"]],
    degree: [["d_four", "Basic", `${C("price.d_four", "₹349")} a month`, `Any 4 course subjects · ${C("tests.basic", "4")} tests a month`], ["d_all", "Complete", `${C("price.d_all", "₹499")} a month`, `All course subjects · ${C("tests.complete", "10")} tests a month`], ["d_yearly", "Yearly", `${C("price.d_yearly", "₹2,599")} a year`, "Everything in Complete, 12 months"]] };
  // Tests checked by the parent: plan + the ₹49 add-on (20 more a month), for own children and class-linked ones.
  const checksOf = (k) => k.own || (k.dash && (P.class_checks || []).find((c) => c.id === k.dash.id)
    ? { ...(P.class_checks || []).find((c) => c.id === k.dash.id), display_name: k.name } : null);
  const classOf = (k) => (k.standard ? `Std ${k.standard}` : k.standard_label || "");
  const statusWord = (st) => ({ uploading: "Uploading", queued: "Checking", received: "Checking", reading: "Checking", marking: "Checking", batch_wait: "Checking", needs_teacher: "Marked", done: "Marked", photo_rejected: "Photo unclear", cancelled: "Cancelled" })[st] || st;

  async function parentToday(view) {
    P = await api("p_home");
    const own = P.own_children || [];
    const linked = (P.children || []);
    // Children: the parent's own records first, then children known only through a class (WhatsApp join).
    const kids = [...own.map((k) => ({ own: k, dash: linked.find((c) => c.id === k.id) || null, name: k.display_name, cls: classOf(k) })),
      ...linked.filter((c) => !own.some((k) => k.id === c.id)).map((c) => ({ own: null, dash: c, name: c.name, cls: c.class }))];
    const first = (FB.me.name || "").split(" ")[0];
    if (!kids.length) {
      FB.head(`${FB.greet()}${first ? `, ${first}` : ""}`, "");
      view.innerHTML = P.locked ? lockedHtml(null) : `<section class="sheet empty"><h3>No child added yet</h3><p>Add your child to check their tests here.</p><button class="btn" id="kid-add">${icon("plus")}Add your child</button></section>`;
      bind(view, kids);
      return;
    }
    childIdx = Math.min(childIdx, kids.length - 1);
    const k = kids[childIdx];
    const chk = checksOf(k);
    FB.head(`${FB.greet()}${first ? `, ${first}` : ""}`, `${esc(k.name)}${k.cls ? ` · ${esc(k.cls)}` : ""}`,
      chk && chk.uploads_allowed ? `<button class="btn scan" data-check="${chk.id}">${icon("camera")}Check a test</button>` : "");
    const marked = k.dash ? k.dash.results.filter((r) => r.max) : [];
    const last = marked[marked.length - 1];
    const tabs = `<div class="kids" role="group" aria-label="Your children">${kids.map((c, i) => `<button data-kid="${i}" aria-pressed="${i === childIdx}">${esc(c.name)}</button>`).join("")}
      <button data-kid-add>${icon("plus", ' style="width:15px;height:15px;vertical-align:-2px"')} Add a child</button></div>`;
    let html = tabs;
    // Class tests the teacher hasn't sent yet: no marks until then.
    for (const h of (k.dash && k.dash.checking) || []) {
      html += `<div class="notice" style="margin-top:12px"><p>The teacher is still looking at the <b>${esc(subjectName(h.subject))}</b> test of ${esc(dt(h.date, { day: "numeric", month: "short" }))}. You'll get the marks and the checked copy when they send them.</p></div>`;
    }
    // Question papers sent on WhatsApp ("Check a test") whose answer pages haven't come yet.
    const waitingPapers = P.papers_waiting || [];
    if (waitingPapers.length) {
      html += `<section class="sheet" style="margin-top:12px"><header><h2>Question papers you sent</h2><span class="side-note">waiting for the answer pages</span></header>
        <div class="people">${waitingPapers.map((w) => `<button data-wpaper="${esc(w.paper_id)}"><span class="roll" style="font-size:12px;line-height:1.1;text-align:center">${esc(dt(w.created_at, { day: "numeric" }))}<br>${esc(dt(w.created_at, { month: "short" }))}</span>
          <span><b>${esc(subjectName(w.subject))}</b><br><small class="muted">${plural(w.question_pages, "file")}${w.key_pages ? " + answer key" : ""} · ${w.read ? "read" : "being read"} · scan the answer pages with the link on WhatsApp</small></span><span class="faint">See it</span></button>`).join("")}</div></section>`;
    }
    if (chk) {
      const o = chk;
      if (o.plan) {
        const pct = o.uploads_allowed ? Math.round((o.uploads_used / o.uploads_allowed) * 100) : 0;
        html += `<section class="sheet checkbox"><div class="ck"><div><h2 style="font-size:22px">Check a test yourself</h2>
            <p class="muted" style="margin:4px 0 0">Photograph the question paper, the answer key if you have it, and ${esc(o.display_name)}'s answer pages. Marks come back in a few minutes.</p></div>
            <div class="ckq"><b class="num">${o.uploads_used}</b><span> of ${o.uploads_allowed} this month</span><div class="meter${pct >= 100 ? " full" : pct >= 80 ? " warn" : ""}"><i style="width:${Math.min(100, pct)}%"></i></div></div>
            <div style="display:grid;gap:8px"><button class="btn scan" data-check="${o.id}"${o.uploads_used >= o.uploads_allowed ? " disabled" : ""}>${icon("camera")}Check a test</button>
            <button class="btn ghost small" data-practice="${o.id}">Get a practice paper</button></div></div>
          ${addonHtml(o)}
          ${practiceHtml(o)}
          ${o.uploads.length ? `<div class="people" style="margin-top:12px">${o.uploads.slice(0, 8).map((u) => `<button data-copy="${u.copy_id}"><span class="roll" style="font-size:12px">${esc(dt(u.created_at, { day: "numeric", month: "short" }))}</span>
            <span><b>${esc(subjectName(u.subject))}</b><br><small class="muted">${esc(statusWord(u.status))}</small></span>
            ${u.total != null && u.max_total ? `<b class="num" style="color:${tcol(Math.round((u.total / u.max_total) * 100))}">${u.total}/${u.max_total}</b>` : `<span class="spin"></span>`}</button>`).join("")}</div>` : ""}</section>`;
      } else html += lockedHtml(o);
    }
    if (last) {
      html += `<section class="sheet" style="margin-top:18px"><div class="pulse">${FB.redmark(last.pct, `last test · ${subjectName(last.subject)}`)}
          <div><h2 style="font-size:22px;margin-bottom:6px">${esc(k.name)} scored ${last.total} out of ${last.max} in ${esc(subjectName(last.subject))}</h2>
          <p class="muted">${esc(dt(last.date, { weekday: "long", day: "numeric", month: "long" }))}${last.weakest_topic ? ` · needs practice in <b>${esc(last.weakest_topic)}</b>` : ""}</p>
          ${k.dash.repeated_weak_topics.length ? `<p style="display:flex;gap:8px;flex-wrap:wrap;margin:0">${k.dash.repeated_weak_topics.slice(0, 4).map((t) => `<span class="chip mango">${esc(t.topic)} · ${t.times} tests</span>`).join("")}</p>` : ""}</div></div></section>`;
      html += subjectsHtml(marked);
      html += mistakesHtml(k.dash.mistakes, k.name);
      if (marked.length > 1) html += `<section class="sheet" style="margin-top:18px"><header><h2>Every test</h2><span class="side-note">hover a point for the subject</span></header><div id="pk-line" data-label="Scores over time"></div></section>`;
      html += `<section class="sheet" style="margin-top:18px"><header><h2>Results</h2><span class="side-note">tap a test for its marks</span></header><div class="table-wrap" style="border:0"><table class="data"><thead><tr><th>Date</th><th>Subject</th><th class="r">Marks</th><th>Needs practice</th><th></th></tr></thead><tbody>
        ${[...k.dash.results].reverse().map((r) => `<tr data-copy="${esc(r.copy_id || "")}"><td style="white-space:nowrap">${esc(dt(r.date))}</td><td>${esc(subjectName(r.subject))}</td>
          <td class="r"><b style="color:${tcol(r.pct)}">${r.total}/${r.max}</b></td><td>${r.weakest_topic ? esc(r.weakest_topic) : '<span class="faint">–</span>'}</td>
          <td>${r.download ? `<a href="${esc(r.download)}" target="_blank" rel="noopener">Checked copy</a>` : ""}</td></tr>`).join("")}</tbody></table></div></section>`;
    } else if (!k.own && P.locked) html += lockedHtml(null);
    else if (chk && chk.plan && !chk.uploads.length) html += `<section class="sheet empty" style="margin-top:18px"><h3>No tests checked yet</h3><p>Press <b>Check a test</b> after ${esc(k.name)}'s next test, or when the school returns a corrected paper.</p></section>`;
    if (k.own) html += ownCards(k.own);
    if (P.referral_code && !P.locked) html += `<section class="sheet" style="margin-top:18px"><header><h2>Invite other parents</h2></header><p class="muted">When ${C("referral.count", "10")} parents you invite start a plan, you get ${C("referral.bonus", "₹300")} off your next payment. Your code: <b>${esc(P.referral_code)}</b></p></section>`;
    view.innerHTML = html;
    if (marked.length > 1) chart.line($("#pk-line"), marked.map((r) => ({ label: dt(r.date), y: r.pct, tip: `<b>${r.pct}%</b> ${esc(subjectName(r.subject))}<br><span>${esc(dt(r.date))} · ${r.total}/${r.max}</span>` })));
    const hb = $("#acts [data-check]");
    if (hb) hb.onclick = () => checkDrawer(chk, view);
    bind(view, kids);
  }

  /** The ₹49 add-on: 20 more tests a month, for a child on a paid plan. */
  function addonHtml(o) {
    const a = P.addon || { rupees: 49, tests: 25 };
    if (o.addon) {
      return `<p class="addon on">${icon("check")}<span><b>+${a.tests} tests a month</b> add-on until ${esc(dt(o.addon_until, { day: "numeric", month: "long" }))}</span></p>`;
    }
    if (o.addon_requested) {
      return `<p class="addon">${icon("clock")}<span>You've asked for ${a.tests} more tests a month (₹${a.rupees}). We'll send the payment link on WhatsApp or email; it starts once paid.</span></p>`;
    }
    const out = o.uploads_used >= o.uploads_allowed;
    return `<div class="addon${out ? " warn" : ""}"><span>${out ? `This month's ${o.uploads_allowed} tests are used.` : "Need more tests?"} Add <b>${a.tests} more tests a month</b> for <b>₹${a.rupees} a month</b>.</span>
      <button class="btn ${out ? "" : "ghost "}small" data-addon="${o.id}">Add ${a.tests} tests</button></div>`;
  }

  /** Marks lost in the last 30 days, by kind of mistake (families on a plan). */
  const TIPS = { units: "Ask them to write the unit after every numerical answer.", steps: "Ask them to write every step, even the easy ones: steps earn marks.",
    calculation: "Ask them to check each calculation once before moving on.", incomplete: "Watch the time in tests: unfinished answers lose the most.",
    concept: "Go over the chapter's main ideas again before the next test.", language: "Ten minutes of reading aloud a day helps spelling and grammar.",
    presentation: "Underline key words and label every diagram." };
  function mistakesHtml(list, name) {
    if (!list || !list.length) return "";
    const top = list.slice(0, 5);
    const max = Math.max(...top.map((x) => x.marks), 1);
    return `<section class="sheet" style="margin-top:18px"><header><h2>Where ${esc(name)} lost marks this month</h2><span class="side-note">last 30 days</span></header>
      <div class="mistakes">${top.map((x) => `<div class="row"><span>${esc(FB.KINDS[x.kind] || x.kind)}</span><div class="bar"><i style="width:${Math.round((x.marks / max) * 100)}%"></i></div>
        <b>${plural(x.marks, "mark")} <small class="muted" style="font-weight:500">in ${plural(x.tests, "test")}</small></b></div>`).join("")}</div>
      ${TIPS[top[0].kind] ? `<p class="muted" style="margin:12px 0 0">${esc(TIPS[top[0].kind])}</p>` : ""}</section>`;
  }

  function subjectsHtml(marked) {
    const bySub = new Map();
    for (const r of marked) { const a = bySub.get(r.subject || "test") || []; a.push(r); bySub.set(r.subject || "test", a); }
    const subjects = [...bySub.entries()].map(([s, list]) => {
      const l = list[list.length - 1], prev = list[list.length - 2];
      return { s, last: l.pct, change: prev ? l.pct - prev.pct : null, series: list.map((x) => x.pct), n: list.length };
    }).sort((a, b) => a.last - b.last);
    return `<h2 style="font-size:19px;margin:22px 0 12px">Subjects</h2><div class="subjects">${subjects.map((x) => `<div class="subj"><b>${esc(subjectName(x.s))}</b>
      <span class="v" style="color:${x.last < 35 ? "#b42323" : "inherit"}">${x.last}%</span>
      <span class="chg ${x.change > 0 ? "up" : x.change < 0 ? "down" : "muted"}">${x.change == null ? `${plural(x.n, "test")} so far` : `${x.change > 0 ? "+" : ""}${x.change} since the last test`}</span>${x.n > 1 ? chart.spark(x.series) : ""}</div>`).join("")}</div>`;
  }

  function lockedHtml(o) {
    const plans = PRICES[o && o.track === "degree" ? "degree" : "school"];
    return `<section class="sheet"><div class="locked"><div><h2 style="font-size:26px;margin-bottom:8px">${o ? `Start ${esc(o.display_name)}'s plan` : "Your child's copies are checked free"}</h2>
        <p class="muted">${o ? "With a plan you check tests yourself and see everything here:" : "You get the marks on WhatsApp the evening after each test. With a plan, you see everything here too:"}</p>
        <ul><li>Check tests yourself: the question paper, the answer key and your child's answers</li><li>The full report as soon as a copy is checked, question by question</li>
        <li>Progress in every subject, test after test</li><li>Practice for the topics your child got wrong</li></ul>
        <p class="muted" style="font-size:14px">Cancel any time. Full refund within ${C("refund.days", "7")} days of the first payment.</p></div>
      <div class="plans">${plans.map(([code, name, price, line]) => `<div class="plan"><div><b>${name}</b><span class="price">${price}</span><small class="muted">${line}</small></div>
        ${o ? `<button class="btn ${code.endsWith("all") ? "" : "ghost"} small" data-plan="${code}" data-kid-id="${o.id}">Choose</button>` : ""}</div>`).join("")}
        ${o ? "" : `<a class="btn" href="/parents.html#plans">See the plans</a>`}</div></div></section>`;
  }

  function ownCards(o) {
    const d = o.details || {};
    const reqs = o.link_requests || [];
    return `<div class="grid g-2e" style="margin-top:18px">
      <section class="sheet"><header><h2>School and classes</h2><button class="btn quiet small" data-edit-kid="${o.id}" style="margin-left:auto">Edit</button></header>
        <dl class="facts"><dt>School or college</dt><dd>${esc(d.school_name || "–")}${d.school_area ? `, ${esc(d.school_area)}` : ""}</dd>
          <dt>Class</dt><dd>${esc(classOf(o) || "–")}${o.board ? ` · ${esc(FB.BOARDS[o.board] || o.board)}` : ""}${d.medium ? ` · ${esc(d.medium)} medium` : ""}</dd>
          <dt>Tuition</dt><dd>${d.tuition_name ? `${esc(d.tuition_name)}${d.tuition_teacher ? ` (${esc(d.tuition_teacher)})` : ""}${d.tuition_area ? `, ${esc(d.tuition_area)}` : ""}` : "–"}</dd></dl></section>
      <section class="sheet"><header><h2>Link to a class on Flairbary</h2></header>
        <p class="muted" style="font-size:15px">If ${esc(o.display_name)}'s school or tuition class uses Flairbary, link them here with the class code from the class's join link. We check with the class first${o.plan ? "; your plan carries on as it is" : ""}.</p>
        ${reqs.length ? `<div class="people">${reqs.map((r) => `<div style="display:flex;gap:10px;align-items:center;padding:8px 0;border-bottom:1px solid var(--line-2)"><span style="flex:1"><b>${esc(r.target_label || "Class")}</b> · roll ${esc(r.roll_no)}</span>
          <span class="chip ${r.status === "approved" ? "ok" : r.status === "rejected" ? "red" : "mango"}">${r.status === "approved" ? "Linked" : r.status === "rejected" ? "Not linked" : "Being checked"}</span></div>`).join("")}</div>` : ""}
        <div class="row2" style="display:grid;grid-template-columns:1fr 110px auto;gap:8px;margin-top:10px;align-items:end">
          <label class="field">Class code<input id="ln-code-${o.id}" placeholder="e.g. 4f7a2c9e" autocomplete="off"></label>
          <label class="field">Roll no.<input id="ln-roll-${o.id}" maxlength="12"></label>
          <button class="btn ghost" data-link="${o.id}">Ask to link</button></div></section></div>`;
  }

  function childForm(o) {
    const d = (o && o.details) || {};
    const stdOpts = [5, 6, 7, 8, 9, 10, 11, 12].map((n) => `<option value="${n}"${o && o.standard === n ? " selected" : ""}>Std ${n}</option>`).join("");
    return `<div class="form">
      <label class="field">Child's first name<input data-c="child_name" value="${esc(o ? o.display_name || "" : "")}" maxlength="40"></label>
      <div class="row2"><label class="field">Class<select data-c="standard"><option value="">Choose</option>${stdOpts}<option value="degree"${o && o.track === "degree" ? " selected" : ""}>Degree college</option></select></label>
        <label class="field">Board<select data-c="board">${Object.entries(FB.BOARDS).map(([k, v]) => `<option value="${k}"${o && o.board === k ? " selected" : ""}>${v}</option>`).join("")}</select></label></div>
      <label class="field" data-deg${o && o.track === "degree" ? "" : " hidden"}>Course and year<input data-c="course" value="${esc(o && o.standard_label || "")}" placeholder="FY BCom" maxlength="40"></label>
      <label class="field">School or college<input data-c="school_name" value="${esc(d.school_name || "")}" maxlength="100"></label>
      <div class="row2"><label class="field">Area or town<input data-c="school_area" value="${esc(d.school_area || "")}" maxlength="80"></label>
        <label class="field">Medium<select data-c="medium">${["English", "Marathi", "Hindi", "Semi-English", "Other"].map((m) => `<option${d.medium === m ? " selected" : ""}>${m}</option>`).join("")}</select></label></div>
      <label class="field">Tuition class <small>optional</small><input data-c="tuition_name" value="${esc(d.tuition_name || "")}" maxlength="100"></label>
      <div class="row2"><label class="field">Tuition teacher <small>optional</small><input data-c="tuition_teacher" value="${esc(d.tuition_teacher || "")}" maxlength="60"></label>
        <label class="field">Tuition area <small>optional</small><input data-c="tuition_area" value="${esc(d.tuition_area || "")}" maxlength="80"></label></div>
      ${o ? "" : `<label class="check"><input type="checkbox" data-c="agree"> <span>I am this child's parent or legal guardian, and I agree that Flairbary checks their answer copies and reports to me.</span></label>`}
      <p><button class="btn" data-save-kid="${o ? o.id : ""}">${o ? "Save" : "Add the child"}</button></p></div>`;
  }
  function readChild(root) {
    const v = (k) => { const el = root.querySelector(`[data-c=${k}]`); return el ? (el.type === "checkbox" ? el.checked : el.value.trim()) : undefined; };
    const std = v("standard");
    return { child_name: v("child_name"), standard: std === "degree" ? null : Number(std) || null, course: std === "degree" ? v("course") : "", board: v("board"), school_name: v("school_name"), school_area: v("school_area"), medium: v("medium"), tuition_name: v("tuition_name"), tuition_teacher: v("tuition_teacher"), tuition_area: v("tuition_area"), agree: v("agree") };
  }

  /** Check a test; with "practice" set, a practice paper whose questions and marking we already have. */
  function checkDrawer(o, view, practice = null) {
    const opts = Object.entries(FB.SUBJECTS).map(([k, v]) => `<option value="${k}">${v}</option>`).join("");
    const d = FB.drawer(practice ? `Check: ${esc(practice.title)}` : `Check ${esc(o.display_name)}'s test`, `
      <p class="muted">${o.uploads_allowed - o.uploads_used} of ${o.uploads_allowed} tests left this month. Clear, flat photos in good light work best.</p>
      <div class="form">
        ${practice ? "" : `<div class="row2"><label class="field">Subject<select id="ck-sub">${opts}<option value="other">Another subject…</option></select></label>
          <label class="field" id="ck-other-w" hidden>Subject name<input id="ck-other" maxlength="40"></label></div>
        <div class="drop-zone"><label class="field">1. Question paper <small>1 to 12 photos, in order</small><input id="ck-q" type="file" accept="image/*" multiple></label></div>
        <div class="drop-zone"><label class="field">2. Answer key or model answers <small>optional; marking follows them closely</small><input id="ck-k" type="file" accept="image/*" multiple></label></div>`}
        <div class="drop-zone"><label class="field">${practice ? "" : "3. "}${esc(o.display_name)}'s answer pages <small>1 to 24 photos, in order</small><input id="ck-c" type="file" accept="image/*" multiple></label></div>
        <div class="progress" id="ck-bar" hidden><i></i></div>
        <p><button class="btn scan" id="ck-go">${icon("upload")}Send for checking</button></p>
        <p class="muted" style="font-size:14px">Flairbary reads the paper, works out the marks for each question (objective questions on the answer only, sums on their steps, written answers on their ideas) and checks every page twice.</p></div>`);
    if (!practice) $("#ck-sub", d).addEventListener("change", (e) => ($("#ck-other-w", d).hidden = e.target.value !== "other"));
    $("#ck-go", d).addEventListener("click", async (e) => {
      const files = (id) => ($(id, d) ? [...$(id, d).files] : []);
      const q = files("#ck-q"), k = files("#ck-k"), c = files("#ck-c");
      if (!practice && !q.length) return toast("Add the photos of the question paper.", true);
      if (!c.length) return toast(`Add the photos of ${o.display_name}'s answers.`, true);
      if (q.length > 12 || k.length > 12 || c.length > 24) return toast("Too many photos: up to 12 of the paper and key, 24 of the answers.", true);
      const sv = practice ? "" : $("#ck-sub", d).value;
      const subject = practice ? "" : sv === "other" ? $("#ck-other", d).value.trim() : sv;
      if (!practice && !subject) return toast("Type the subject.", true);
      const btn = e.currentTarget;
      btn.disabled = true;
      const bar = $("#ck-bar", d);
      bar.hidden = false;
      try {
        const r = await api("p_upload_new", practice ? { student_id: o.id, paper_id: practice.paper_id, copy_pages: c.length }
          : { student_id: o.id, subject, question_pages: q.length, key_pages: k.length, copy_pages: c.length });
        const jobs = [...q.map((f, i) => [f, r.question_urls[i]]), ...k.map((f, i) => [f, r.key_urls[i]]), ...c.map((f, i) => [f, r.copy_urls[i]])];
        let n = 0;
        const next = async () => { while (jobs.length) { const [f, url] = jobs.shift(); await putPhoto(url, await shrinkPhoto(f)); $("i", bar).style.width = `${Math.round((++n / (q.length + k.length + c.length)) * 100)}%`; } };
        await Promise.all([next(), next(), next()]);
        await api("p_upload_ready", { copy_id: r.copy_id });
        FB.closeDrawer();
        toast("Sent. Marks come back in a few minutes; this page updates by itself.");
        parentToday(view);
      } catch (err) {
        if (err.message !== "signin") toast(err.message, true);
        btn.disabled = false;
        bar.hidden = true;
      }
    });
  }
  /** Practice papers: ready to print and check, and new ones our team is checking before they're given out. */
  function practiceHtml(o) {
    const p = o.practice;
    if (!p) return "";
    const ready = p.ready.filter((x) => !x.checked).slice(0, 4);
    const rows = [
      ...ready.map((x) => `<div class="pp-row"><span><b>${esc(x.title)}</b><br><small class="muted">${x.total} marks · ready ${esc(dt(x.given_at, { day: "numeric", month: "short" }))}</small></span>
        <span class="pp-acts"><button class="btn ghost small" data-pp-print="${x.paper_id}">Print</button><button class="btn small" data-pp-check="${x.paper_id}">Check the answers</button></span></div>`),
      ...p.waiting.map((x) => `<div class="pp-row"><span><b>${esc(subjectName(x.subject))}${x.chapter ? `: ${esc(x.chapter)}` : ""}</b><br><small class="muted">A new paper: our team is checking its questions and answers. It appears here when it's ready, usually within a day.</small></span><span class="spin"></span></div>`),
      ...p.failed.slice(0, 2).map((x) => `<div class="pp-row"><span><b>${esc(subjectName(x.subject))}${x.chapter ? `: ${esc(x.chapter)}` : ""}</b><br><small class="muted">We couldn't prepare that paper. Please ask for it again.</small></span></div>`),
    ];
    return rows.length ? `<div class="pp-list"><h3>Practice papers</h3>${rows.join("")}</div>` : "";
  }

  /** A practice paper: choose the subject (and a chapter), print it, then check the answers. */
  function practiceDrawer(o, view) {
    const opts = Object.entries(FB.SUBJECTS).map(([k, v]) => `<option value="${k}">${v}</option>`).join("");
    const d = FB.drawer(`A practice paper for ${esc(o.display_name)}`, `
      <p class="muted">A 20-mark paper in the board's pattern: objective questions, short answers and a longer one. Print it, let ${esc(o.display_name)} write it, then send the answer pages to check. Checking it counts as one of this month's tests.</p>
      <div class="form"><div class="row2"><label class="field">Subject<select id="pp-sub">${opts}</select></label>
        <label class="field">Chapter <small>optional</small><input id="pp-ch" maxlength="80" placeholder="e.g. Light"></label></div>
        <p><button class="btn" id="pp-go">Get the paper</button></p></div><div id="pp-out"></div>`);
    $("#pp-go", d).addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.innerHTML = `<span class="spin" style="border-color:rgba(255,255,255,.4);border-top-color:#fff"></span>Getting the paper…`;
      try {
        const r = await api("p_practice", { student_id: o.id, subject: $("#pp-sub", d).value, chapter: $("#pp-ch", d).value.trim() });
        $(".form", d).hidden = true;
        if (!r.ready) {
          $("#pp-out", d).innerHTML = `<div class="notice"><p><b>A new paper is being written for this chapter.</b> Our team checks every new paper's questions and answers before any family gets it. It will appear under “Practice papers” on ${esc(o.display_name)}'s page, usually within a day.</p></div>`;
          parentToday(view);
          return;
        }
        $("#pp-out", d).innerHTML = `<section class="sheet practice-paper"><header><h2>${esc(r.title)}</h2><span class="side-note">${r.total} marks</span></header>
          <ol class="pp-q">${r.questions.map((q) => `<li><span>${esc(q.text)}</span><b>${q.max}</b></li>`).join("")}</ol></section>
          <p style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn ghost" id="pp-print">Print the paper</button><button class="btn scan" id="pp-check">${icon("camera")}Check the answers</button></p>`;
        $("#pp-print", d).addEventListener("click", () => printPaper(r, o));
        $("#pp-check", d).addEventListener("click", () => { FB.closeDrawer(); checkDrawer(o, view, r); });
      } catch (err) {
        if (err.message !== "signin") toast(err.message, true);
        btn.disabled = false;
        btn.textContent = "Get the paper";
      }
    });
  }
  function printPaper(r, o) {
    const w = window.open("", "_blank");
    if (!w) return toast("Allow pop-ups to print the paper.", true);
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(r.title)}</title><style>
      body{font-family:Mukta,Arial,sans-serif;margin:32px 40px;color:#111;font-size:15px;line-height:1.5}h1{font-size:20px;margin:0 0 4px}
      .meta{display:flex;justify-content:space-between;border-bottom:1.5px solid #111;padding-bottom:6px;margin-bottom:14px}
      ol{padding-left:22px}li{margin-bottom:12px}li b{float:right;margin-left:12px}</style></head><body>
      <h1>${esc(r.title)}</h1><div class="meta"><span>Name: ${esc(o.display_name)}</span><span>Total marks: ${r.total}</span></div>
      <ol>${r.questions.map((q) => `<li><b>[${q.max}]</b>${esc(q.text)}</li>`).join("")}</ol>
      <p style="margin-top:28px;font-size:12px;color:#555">Flairbary practice paper · flairbary.in</p></body></html>`);
    w.document.close();
    w.focus();
    w.print();
  }

  async function shrinkPhoto(file) {
    let bmp;
    try { bmp = await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { throw new Error(`Couldn't open ${file.name}. Use JPG or PNG photos.`); }
    const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.85));
  }
  async function putPhoto(url, blob) {
    const r = await fetch(url, { method: "PUT", headers: { "content-type": "image/jpeg", "x-upsert": "true" }, body: blob });
    if (!r.ok) throw new Error("A photo didn't upload. Check your internet and try again.");
  }

  async function copyDrawer(copyId) {
    const d = FB.drawer("Test", `<div class="loading"><span class="spin"></span>Loading…</div>`);
    d.classList.add("wide");
    let r;
    try { r = await api("p_copy", { copy_id: copyId }); } catch (e) { $(".body", d).innerHTML = `<p class="muted">${esc(e.message)}</p>`; return; }
    $("h2", d).textContent = `${subjectName(r.subject)} test`;
    const pct = r.total != null && r.max_total ? Math.round((r.total / r.max_total) * 100) : null;
    $(".body", d).innerHTML = pct == null ? `<div class="wait"><span class="spin"></span>${esc(statusWord(r.status))}… marks come back in a few minutes.</div>`
      : `<div style="display:flex;align-items:center;gap:16px;flex-wrap:wrap">${FB.redmark(`${r.total}/${r.max_total}`, `${pct}% · ${dt(r.created_at)}`, "")}
          <div style="display:grid;gap:8px">${r.weakest_topic ? `<span class="chip mango">Needs practice: ${esc(r.weakest_topic)}</span>` : ""}</div></div>
        ${r.download ? `<p><a class="btn small" href="${esc(r.download)}" target="_blank" rel="noopener">${icon("papers")}Open the checked copy (PDF)</a> <span class="muted">every lost mark explained</span></p>` : ""}
        ${r.pages && r.pages.length ? `<section class="sheet"><header><h2>Corrections on the copy</h2><span class="side-note">tap a page to zoom</span></header>${FB.redpen(r.pages, r.pens)}</section>` : ""}
        <section class="sheet"><header><h2>Question by question</h2></header><div class="marks">${r.marks.map((m) => `<div class="mk${m.unsure ? " flag" : ""}">
          <span class="q">Q${esc(String(m.q).replace(/^q/i, ""))}</span><div>${m.question ? `<p style="color:var(--sea)">${esc(m.question)}</p>` : ""}<p>${esc(m.lost || m.good || "")}${m.kind && FB.KINDS[m.kind] ? `<span class="kind">${esc(FB.KINDS[m.kind])}</span>` : ""}${m.unsure ? ` <b style="color:#b42323">(handwriting unclear: this mark may change)</b>` : ""}</p>
          ${FB.steps(m.steps)}
          ${m.needed && m.needed.length ? `<p class="muted" style="margin:8px 0 0;font-size:14px"><b>A full-mark answer needed:</b></p><ul class="needed">${m.needed.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}</div>
          <span class="m${m.awarded === m.max ? " full" : ""}">${m.awarded}/${m.max}</span></div>`).join("")}</div></section>
        ${r.presentation_tip ? `<div class="notice"><p><b>Presentation:</b> ${esc(r.presentation_tip)}</p></div>` : ""}
        ${r.practice.length ? `<section class="sheet"><header><h2>Practice for this week</h2></header><ol style="margin:0;padding-left:20px">${r.practice.map((q) => `<li style="margin-bottom:6px">${esc(q)}</li>`).join("")}</ol></section>` : ""}`;
    // The question paper and answer key the parent sent, to look at beside the marks.
    if (r.paper_files && (r.paper_files.question.length || r.paper_files.key.length)) {
      const f = r.paper_files;
      const tiles = (list, w) => list.map((x, i) => `<button data-pf="${w}" data-i="${i}">${x.kind === "image" && x.url ? `<img src="${esc(x.url)}" alt="" loading="lazy">` : `<span class="ft"><span class="pg-ext">${x.kind === "pdf" ? "PDF" : x.kind === "word" ? "DOCX" : "–"}</span></span>`}<small>${w === "q" ? "Paper" : "Key"} ${i + 1}</small></button>`).join("");
      $(".body", d).insertAdjacentHTML("beforeend", `<section class="sheet"><header><h2>The paper you sent</h2><span class="side-note">tap to open</span></header><div class="files">${tiles(f.question, "q")}${tiles(f.key, "k")}</div></section>`);
      d.addEventListener("click", (e) => {
        const b = e.target.closest("[data-pf]");
        if (b) FB.viewer(b.dataset.pf === "q" ? f.question : f.key, Number(b.dataset.i), `${subjectName(r.subject)} · ${b.dataset.pf === "q" ? "question paper" : "answer key"}`);
      });
    }
  }

  function bind(view, kids) {
    view.onclick = async (e) => {
      const t = e.target;
      const wp = t.closest("[data-wpaper]");
      if (wp) {
        const f = await act("p_paper_files", { paper_id: wp.dataset.wpaper });
        if (f) FB.viewer([...f.question, ...f.key], 0, "The paper you sent");
        return;
      }
      const kidBtn = t.closest("[data-kid]");
      if (kidBtn) { childIdx = Number(kidBtn.dataset.kid); return parentToday(view); }
      if (t.closest("[data-kid-add], #kid-add")) {
        const d = FB.drawer("Add a child", childForm(null));
        const std = $("[data-c=standard]", d);
        std.addEventListener("change", () => ($("[data-deg]", d).hidden = std.value !== "degree"));
        $("[data-save-kid]", d).addEventListener("click", async () => {
          if (await act("p_child_add", readChild(d), "Child added")) { FB.closeDrawer(); childIdx = 999; parentToday(view); }
        });
        return;
      }
      const ed = t.closest("[data-edit-kid]");
      if (ed) {
        const o = (P.own_children || []).find((x) => x.id === ed.dataset.editKid);
        const d = FB.drawer(`${esc(o.display_name)}'s school and classes`, childForm(o));
        const std = $("[data-c=standard]", d);
        std.addEventListener("change", () => ($("[data-deg]", d).hidden = std.value !== "degree"));
        $("[data-save-kid]", d).addEventListener("click", async () => {
          if (await act("p_child_save", { student_id: o.id, ...readChild(d) }, "Saved")) { FB.closeDrawer(); parentToday(view); }
        });
        return;
      }
      const ck = t.closest("[data-check]");
      if (ck) {
        const kid = kids.find((x) => (checksOf(x) || {}).id === ck.dataset.check);
        return checkDrawer(kid ? checksOf(kid) : null, view);
      }
      const ppp = t.closest("[data-pp-print], [data-pp-check]");
      if (ppp) {
        const id = ppp.dataset.ppPrint || ppp.dataset.ppCheck;
        for (const kid of kids) {
          const o = checksOf(kid);
          const x = o && o.practice && o.practice.ready.find((r) => r.paper_id === id);
          if (!x) continue;
          if (ppp.dataset.ppPrint) printPaper(x, o);
          else checkDrawer(o, view, x);
          return;
        }
        return;
      }
      const pr = t.closest("[data-practice]");
      if (pr) {
        const kid = kids.find((x) => (checksOf(x) || {}).id === pr.dataset.practice);
        if (kid) practiceDrawer(checksOf(kid), view);
        return;
      }
      const ad = t.closest("[data-addon]");
      if (ad) {
        const r = await act("p_addon_request", { student_id: ad.dataset.addon });
        if (r) {
          FB.drawer("20 more tests a month", `<p>Thank you. We'll send you the payment link for the add-on (₹${(r.amount_paise / 100).toLocaleString("en-IN")} a month) on WhatsApp or email, usually within a few hours. It starts as soon as it's paid.</p>
            <p><a class="btn" href="${waLink("I'd like the 20 tests a month add-on for my child")}" target="_blank" rel="noopener">${icon("wa")}Message us now</a></p>`);
          parentToday(view);
        }
        return;
      }
      const cp = t.closest("[data-copy]");
      if (cp && cp.dataset.copy) return copyDrawer(cp.dataset.copy);
      const pl = t.closest("[data-plan]");
      if (pl) {
        const r = await act("p_plan_request", { student_id: pl.dataset.kidId, plan: pl.dataset.plan });
        if (r) {
          FB.drawer("Your plan", `<p>Thank you. We'll send you the payment link for <b>${esc(r.label)}</b> (₹${(r.amount_paise / 100).toLocaleString("en-IN")}) on WhatsApp or email, usually within a few hours. Your plan starts as soon as it's paid.</p>
            <p><a class="btn" href="${waLink(`I'd like the ${r.label} plan for my child`)}" target="_blank" rel="noopener">${icon("wa")}Message us now</a></p>`);
        }
        return;
      }
      const ln = t.closest("[data-link]");
      if (ln) {
        const id = ln.dataset.link;
        const r = await act("p_link_request", { student_id: id, code: $(`#ln-code-${id}`).value, roll: $(`#ln-roll-${id}`).value });
        if (r) { toast(`Asked to link to ${r.label}. We'll check with the class and confirm.`); parentToday(view); }
      }
    };
    // Tests being checked come in by themselves (app.js, live updates).
    void kids;
  }

  FB.views.parent = {
    short: "Parent",
    ident: (me) => `<b>${esc(me.name || "Parent")}</b><span>${me.parent && me.parent.has_plan ? "Plan active" : "No plan yet"}</span>`,
    mobileTitle: (me) => `<b>${esc(me.name || "Flairbary")}</b><span>Parent</span>`,
    nav: [{ id: "today", label: "My child", icon: "child" }, { id: "settings", label: "Settings", icon: "settings" }],
    tabs: [{ id: "today", label: "My child", icon: "child" }, { id: "settings", label: "Settings", icon: "settings" }],
    routes: { today: parentToday, settings: simpleSettings },
    // Pages that follow tests and marks as they come in (app.js, live updates).
    live: ["today"],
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
    view.innerHTML = `<section class="sheet"><header><h2>Every division</h2><span class="side-note">tap a division for its parents' numbers</span></header>${I.divisions.length ? `<div class="table-wrap" style="border:0"><table class="data"><thead><tr><th>Division</th><th class="r">Students</th><th>Parents joined</th><th>Families with a plan</th><th>Copies this month</th></tr></thead><tbody id="div-body">
        ${I.divisions.map((d) => { const u = d.copies_allowed ? Math.round((d.copies_used / d.copies_allowed) * 100) : 0; const f = d.students ? Math.round(((d.with_parent || 0) / d.students) * 100) : 0; return `<tr data-division="${esc(d.id)}" tabindex="0"><td><b>${esc(d.label)}</b></td><td class="r">${d.students}</td>
          <td><div class="scorebar"><span class="track2"><i style="width:${f}%;background:#1cc6d8"></i></span><b style="min-width:70px">${d.with_parent || 0} of ${d.students}</b></div></td>
          <td><div class="scorebar"><span class="track2"><i style="width:${d.share_pct}%;background:#077b90"></i></span><b>${d.paying}</b></div></td>
          <td><div class="scorebar"><span class="track2"><i style="width:${Math.min(100, u)}%;background:${u >= 100 ? "#de3b3b" : u >= 80 ? "#f0a12a" : "#1cc6d8"}"></i></span><b style="min-width:90px">${d.copies_used}/${d.copies_allowed}</b></div></td></tr>`; }).join("")}</tbody></table></div>`
      : `<p class="muted">No divisions yet. We add them when your school is set up.</p>`}</section>
      <section class="sheet" style="margin-top:18px"><header><h2>Classes and subjects, last 30 days</h2></header>${I.last_30_days.rows.length ? chart.hbars(I.last_30_days.rows.map((r) => ({ label: group(r.group), pct: r.average_pct, tip: `<b>${esc(group(r.group))}</b><br><span>${plural(r.copies, "copy", "copies")}</span>` }))) : `<p class="muted">Nothing yet.</p>`}</section>`;
    FB.tips(view);
    const body = $("#div-body", view);
    if (body) {
      const open = (e) => { const tr = e.target.closest("tr[data-division]"); if (tr) divisionParents(tr.dataset.division); };
      body.addEventListener("click", open);
      body.addEventListener("keydown", (e) => { if (e.key === "Enter") open(e); });
    }
  }

  /** A division's students and their parents' names and numbers. */
  async function divisionParents(id) {
    const d = FB.drawer("Parents", `<div class="loading"><span class="spin"></span>Loading…</div>`);
    let r;
    try { r = await api("i_parents", { division_id: id }); } catch (e) { $(".body", d).innerHTML = `<p class="muted">${esc(e.message)}</p>`; return; }
    const s = r.summary;
    $("h2", d).textContent = `Parents · ${r.division}`;
    const how = (v) => (v === "link" ? " through the division's parents' link" : v === "request" ? " after asking us to link their child" : "");
    $(".body", d).innerHTML = `<p><b>${s.with_parent} of ${s.students}</b> students have a parent on Flairbary: ${s.parents} ${s.parents === 1 ? "parent" : "parents"}${s.parents ? `, ${s.via_link} through the parents' link${s.via_request ? `, ${s.via_request} after asking us` : ""}` : ""}.</p>
      ${s.parents ? `<p><button class="btn ghost small" id="dp-csv">Download the list</button></p>` : ""}
      <div class="table-wrap"><table class="data"><thead><tr><th>Roll</th><th>Student</th><th>Parents</th></tr></thead><tbody>${r.students.map((x) => `<tr style="cursor:default"><td><b>${esc(x.roll)}</b></td><td>${esc(x.name || "")}</td>
        <td>${x.parents.length ? x.parents.map((p) => `<div style="padding:3px 0"><b>${esc(p.name || "Parent")}</b> · <a href="tel:+${p.phone.replace(/\D/g, "")}">${esc(p.phone)}</a><br><small class="muted">joined ${esc(dt(p.joined_at))}${how(p.via)}</small></div>`).join("") : '<span class="faint">Not yet</span>'}</td></tr>`).join("")}</tbody></table></div>`;
    const csv = $("#dp-csv", d);
    if (csv) csv.addEventListener("click", () => {
      const q = (v) => `"${String(v == null ? "" : v).replace(/"/g, '""')}"`;
      const lines = [["Roll", "Student", "Parent", "Mobile", "Joined", "How"].map(q).join(",")];
      for (const x of r.students) {
        if (!x.parents.length) lines.push([x.roll, x.name, "", "", "", ""].map(q).join(","));
        for (const p of x.parents) lines.push([x.roll, x.name, p.name, p.phone, (p.joined_at || "").slice(0, 10), p.via === "link" ? "Parents' link" : p.via === "request" ? "Asked us to link" : ""].map(q).join(","));
      }
      FB.download(`Parents ${r.division}.csv`.replace(/[^\w .-]/g, ""), new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv" }));
    });
  }

  FB.views.institution = {
    short: "School",
    ident: (me) => `<b>${esc(me.institution.name)}</b><span>${esc(me.name || "")}</span><span class="chip">${me.institution.kind === "degree" ? "College" : "School"}</span>`,
    mobileTitle: (me) => `<b>${esc(me.institution.name)}</b><span>${me.institution.kind === "degree" ? "College" : "School"}</span>`,
    nav: [{ id: "today", label: "School overview", icon: "school" }, { id: "divisions", label: "Divisions", icon: "divisions" }, { id: "staff", label: "Staff", icon: "staff" }, { id: "settings", label: "Settings", icon: "settings" }],
    tabs: [{ id: "today", label: "Overview", icon: "school" }, { id: "divisions", label: "Divisions", icon: "divisions" }, { id: "staff", label: "Staff", icon: "staff" }, { id: "settings", label: "Settings", icon: "settings" }],
    routes: { today: schoolToday, divisions: schoolDivisions, staff: (view) => FB.staffPage(view, "i"), settings: simpleSettings },
  };
})();
