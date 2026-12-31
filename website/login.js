// Flairbary sign-in: sign in, new parent and tuition teacher accounts, setting a password from a one-time link
// (#k=...), forgot password (a reset link by email), first time on the website for people already on Flairbary,
// and confirming an email address (#c=...).
(() => {
  "use strict";
  const $ = (s, el = document) => el.querySelector(s);
  const KEY = "fb_user";
  const store = {
    get() { try { return localStorage.getItem(KEY); } catch { return null; } },
    set(v) { try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch { /* private mode */ } },
  };
  const next = () => {
    const n = new URLSearchParams(location.search).get("next") || "";
    return n.startsWith("#/") ? `/app.html${n}` : "/app.html";
  };

  async function call(action, body) {
    let res;
    try {
      res = await fetch("/api/account", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, ...body }) });
    } catch {
      throw new Error("No internet connection. Please try again.");
    }
    const j = await res.json().catch(() => ({}));
    if (!res.ok) {
      const e = new Error(j.error || "Something went wrong. Please try again.");
      e.code = j.code || "";
      e.data = j;
      throw e;
    }
    return j;
  }
  function busy(btn, on, label) {
    btn.disabled = on;
    if (on) { btn.dataset.label = btn.textContent; btn.innerHTML = `<span class="spin" style="border-color:rgba(255,255,255,.4);border-top-color:#fff"></span>${label}`; }
    else btn.textContent = btn.dataset.label || btn.textContent;
  }
  function done(r) {
    store.set(r.token);
    location.replace(next());
  }

  // Show / hide password.
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-show]");
    if (!b) return;
    const i = document.getElementById(b.dataset.show);
    const show = i.type === "password";
    i.type = show ? "text" : "password";
    b.textContent = show ? "Hide" : "Show";
  });

  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const WA = "919820543299";
  const local = (p) => String(p || "").replace(/^91(?=\d{10}$)/, "");

  // Panes besides the tabs: forgot password, first time on the website.
  const PANES = ["forgot", "first"];
  function pane(which) {
    $("#pane-main").hidden = Boolean(which);
    for (const p of PANES) $(`#form-${p}`).hidden = p !== which;
    if (which === "forgot") { $("#fg-ok").hidden = true; $("#fg-err").textContent = ""; $("#fg-email").value ||= ($("#in-id").value.includes("@") ? $("#in-id").value.trim() : ""); $("#fg-email").focus(); }
    if (which === "first") { $("#ft-err").textContent = ""; $("#ft-phone").focus(); }
    if (!which) { tab("in"); }
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-go]");
    if (!b) return;
    e.preventDefault();
    pane(b.dataset.go === "in" ? null : b.dataset.go);
  });
  function note(html) {
    const n = $("#in-note");
    n.innerHTML = html;
    n.hidden = !html;
  }

  // Signing up with a number that's already on Flairbary: go to sign in instead.
  function alreadyHere(x, err) {
    if (x.code === "has_password") {
      tab("in", false);
      $("#in-id").value = local(x.data.phone);
      note(`<p>${esc(x.message)} Forgot it? <button type="button" class="linkish" data-go="forgot">Reset it by email</button>.</p>`);
      $("#in-pw").focus();
      return true;
    }
    if (x.code === "first_time") {
      $("#ft-phone").value = local(x.data.phone);
      pane("first");
      $("#ft-err").textContent = "";
      firstTime(x.message);
      return true;
    }
    if (x.code === "email_taken") {
      tab("in", false);
      note(`<p>${esc(x.message)}</p>`);
      return true;
    }
    err.textContent = x.message;
    return false;
  }

  // Forgot password.
  $("#form-forgot").addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = $("#fg-err");
    err.textContent = "";
    const email = $("#fg-email").value.trim();
    if (!email.includes("@")) { err.textContent = "Enter the email of your account."; return; }
    const btn = $("#fg-go");
    busy(btn, true, "Sending…");
    try {
      const r = await call("forgot", { email });
      const ok = $("#fg-ok");
      ok.innerHTML = `<p>${esc(r.message)}</p>`;
      ok.hidden = false;
    } catch (x) { err.textContent = x.message; }
    busy(btn, false);
  });

  // First time on the website: how to prove the number is theirs.
  async function firstTime(intro) {
    const err = $("#ft-err");
    const ways = $("#ft-ways");
    const phone = $("#ft-phone").value.trim();
    if (phone.replace(/\D/g, "").length < 10) { err.textContent = "Enter your 10-digit mobile number."; return; }
    const btn = $("#ft-go");
    busy(btn, true, "Checking…");
    try {
      const r = await call("first_time", { phone });
      const list = [];
      if (r.email_hint) {
        list.push(`<div class="way"><h3>Get a link by email</h3><p>We'll email a link to set your password to <b>${esc(r.email_hint)}</b>. It works for 24 hours.</p>
          <button type="button" class="btn" id="ft-mail">Email me the link</button><p class="ok" id="ft-mail-ok" hidden></p></div>`);
      }
      if (r.whatsapp) {
        list.push(`<div class="way"><h3>Get a link on WhatsApp</h3><p>Send <b>login</b> to Flairbary from this number. We reply with a link to set your password.</p>
          <a class="btn${r.email_hint ? " ghost" : ""}" target="_blank" rel="noopener" href="https://wa.me/${WA}?text=login">Send “login” on WhatsApp</a></div>`);
      }
      if (!list.length) {
        list.push(`<div class="way"><h3>Ask for your link</h3><p>Your school, class or Flairbary can send you a link to set your password. Ask them, or write to <a href="mailto:help@flairbary.in?subject=Flairbary%20sign-in%20link">help@flairbary.in</a>.</p></div>`);
      }
      ways.innerHTML = `${intro ? `<div class="notice"><p>${esc(intro)}</p></div>` : ""}<div class="ways">${list.join("")}</div>`;
      ways.hidden = false;
      btn.hidden = true;
      const m = $("#ft-mail");
      if (m) {
        m.addEventListener("click", async () => {
          busy(m, true, "Sending…");
          try {
            const s = await call("first_time_email", { phone });
            const ok = $("#ft-mail-ok");
            ok.textContent = `Sent to ${s.sent_to}. Open the email on this phone or computer. Check spam too.`;
            ok.hidden = false;
            m.hidden = true;
          } catch (x) { err.textContent = x.message; busy(m, false); }
        });
      }
    } catch (x) {
      if (x.code === "has_password") {
        pane(null);
        $("#in-id").value = local(phone.replace(/\D/g, "").slice(-10));
        note(`<p>${esc(x.message)}</p>`);
        $("#in-pw").focus();
      } else if (x.code === "unknown") {
        err.innerHTML = `${esc(x.message)} <button type="button" class="linkish" data-new="1">Create an account</button>`;
      } else err.textContent = x.message;
    }
    busy(btn, false);
  }
  $("#form-first").addEventListener("submit", (e) => {
    e.preventDefault();
    $("#ft-ways").hidden = true;
    $("#ft-go").hidden = false;
    firstTime("");
  });
  $("#ft-phone").addEventListener("input", () => { $("#ft-ways").hidden = true; $("#ft-go").hidden = false; });
  document.addEventListener("click", (e) => {
    if (!e.target.closest("[data-new]")) return;
    pane(null);
    tab("pa");
  });

  // Tabs.
  const TABS = ["in", "pa", "up"];
  let cur = "in";
  function tab(which, focus = true) {
    cur = which;
    for (const t of TABS) {
      $(`#tab-${t}`).setAttribute("aria-selected", String(t === which));
      $(`#form-${t}`).hidden = t !== which;
    }
    if (focus) (which === "in" ? $("#in-id") : $(`#form-${which} [name=name]`)).focus();
    history.replaceState(null, "", which === "up" ? "#new" : which === "pa" ? "#parent" : location.pathname + location.search);
  }
  for (const t of TABS) $(`#tab-${t}`).addEventListener("click", () => tab(t));
  $(".seg").addEventListener("keydown", (e) => {
    const k = TABS.indexOf(cur);
    if (e.key === "ArrowRight") tab(TABS[(k + 1) % 3]);
    if (e.key === "ArrowLeft") tab(TABS[(k + 2) % 3]);
  });
  $("#form-pa [name=standard]").addEventListener("change", (e) => ($("#pa-course").hidden = e.target.value !== "degree"));

  $("#form-pa").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const err = $("#pa-err");
    err.textContent = "";
    const v = (n) => f.elements[n].value.trim();
    const std = v("standard");
    const body = {
      name: v("name"), phone: v("phone"), email: v("email"), password: f.elements.password.value, agree: f.elements.agree.checked,
      child: { child_name: v("child_name"), standard: std === "degree" ? null : Number(std) || null, course: std === "degree" ? v("course") : "", board: v("board"), medium: v("medium"),
        school_name: v("school_name"), school_area: v("school_area"), tuition_name: v("tuition_name"), tuition_teacher: v("tuition_teacher"), tuition_area: v("tuition_area") },
    };
    const miss = !body.name ? "Enter your name." : !body.phone ? "Enter your mobile number." : !body.email ? "Enter your email." : body.password.length < 8 ? "Use at least 8 characters for the password."
      : !body.child.child_name ? "Enter your child's first name." : !std ? "Choose your child's class." : std === "degree" && !body.child.course ? "Type the course and year." : !body.child.school_name ? "Enter your child's school or college."
      : !body.agree ? "Please confirm you are the child's parent or guardian." : "";
    if (miss) { err.textContent = miss; return; }
    const btn = $("#pa-go");
    busy(btn, true, "Creating your account…");
    try { done(await call("signup_parent", body)); }
    catch (x) { alreadyHere(x, err); busy(btn, false); }
  });

  $("#form-in").addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = $("#in-err");
    err.textContent = "";
    const id = $("#in-id").value.trim();
    const password = $("#in-pw").value;
    if (!id || !password) { err.textContent = "Enter your mobile number or email, and your password."; return; }
    const btn = $("#in-go");
    busy(btn, true, "Signing in…");
    try { done(await call("signin", { id, password })); }
    catch (x) { err.textContent = x.message; busy(btn, false); }
  });

  $("#form-up").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const err = $("#up-err");
    err.textContent = "";
    const v = (n) => f.elements[n].value.trim();
    const standards = [...f.querySelectorAll("input[name=std]:checked")].map((x) => Number(x.value));
    const body = { name: v("name"), class_name: v("class_name"), phone: v("phone"), board: v("board"), standards, email: v("email"), password: f.elements.password.value, agree: f.elements.agree.checked };
    const miss = !body.name ? "Enter your name." : !body.class_name ? "Enter your class name." : !body.phone ? "Enter your mobile number." : !body.email ? "Enter your email." : body.password.length < 8 ? "Use at least 8 characters for the password." : !body.agree ? "Please accept the Terms and the Privacy Policy." : "";
    if (miss) { err.textContent = miss; return; }
    const btn = $("#up-go");
    busy(btn, true, "Creating your account…");
    try { done(await call("signup", body)); }
    catch (x) { alreadyHere(x, err); busy(btn, false); }
  });

  // One-time link: #k=<token>
  const k = new URLSearchParams(location.hash.slice(1)).get("k");
  if (k) {
    // The link may name the page to open afterwards (?next=#/check/<copy>, from a WhatsApp message): it stays.
    history.replaceState(null, "", location.pathname + location.search);
    $("#pane-main").hidden = true;
    $("#form-link").hidden = false;
    call("link_info", { k }).then((r) => {
      $("#link-wait").hidden = true;
      $("#link-fields").hidden = false;
      const first = (r.name || "").split(" ")[0];
      $("#link-title").textContent = r.has_password ? `New password${first ? `, ${first}` : ""}` : `Welcome${first ? `, ${first}` : ""}`;
      if (r.reset) $("#form-link [name=email]").closest("label").hidden = true;
      $("#link-lead").textContent = r.has_password
        ? "Choose a new password. You'll be signed out on your other devices."
        : `Choose a password for Flairbary. You'll sign in with ${r.phone ? `+${r.phone.slice(0, 2)} ${r.phone.slice(2)}` : "your email"}${r.phone ? " or your email" : ""}.`;
      if (r.email) $("#form-link [name=email]").value = r.email;
      $("#lk-pw").focus();
    }).catch((x) => {
      // A first-password link opened after a password was set: sign in, then the page it was for opens.
      if (x.code === "has_password") {
        $("#form-link").hidden = true;
        $("#pane-main").hidden = false;
        const err = $("#in-err");
        if (err) err.textContent = x.message;
        if (store.get()) call("me", { s: store.get() }).then(() => location.replace(next())).catch(() => store.set(null));
        return;
      }
      $("#link-wait").hidden = true;
      $("#link-title").textContent = "This link doesn't work";
      $("#link-lead").textContent = x.message;
      $("#link-bad").hidden = false;
    });
    $("#form-link").addEventListener("submit", async (e) => {
      e.preventDefault();
      const err = $("#lk-err");
      err.textContent = "";
      const password = $("#lk-pw").value;
      if (password.length < 8) { err.textContent = "Use at least 8 characters."; return; }
      if (password !== $("#lk-pw2").value) { err.textContent = "The two passwords are different."; return; }
      const btn = $("#lk-go");
      busy(btn, true, "Saving…");
      try { done(await call("link_set", { k, password, email: $("#form-link [name=email]").value.trim() })); }
      catch (x) { err.textContent = x.message; busy(btn, false); }
    });
  } else if (new URLSearchParams(location.hash.slice(1)).get("c")) {
    // Confirming an email address.
    const c = new URLSearchParams(location.hash.slice(1)).get("c");
    history.replaceState(null, "", location.pathname);
    $("#pane-main").hidden = true;
    $("#pane-confirm").hidden = false;
    call("confirm_email", { c }).then((r) => {
      $("#cf-title").textContent = "Email confirmed";
      $("#cf-lead").textContent = `${r.email} is confirmed. If you ever forget your password, we'll send the reset link there.`;
      $("#cf-go").textContent = store.get() ? "Open Flairbary" : "Sign in";
      $("#cf-go").href = store.get() ? "/app.html" : "/login.html";
      $("#cf-go").hidden = false;
    }).catch((x) => {
      $("#cf-title").textContent = "This link doesn't work";
      $("#cf-lead").textContent = `${x.message} You can send a new one from Settings after signing in.`;
      $("#cf-go").hidden = false;
    });
  } else if (new URLSearchParams(location.search).has("deleted")) {
    // Just deleted their profile (Settings → Delete your profile).
    store.set(null);
    $("#pane-main").hidden = true;
    $("#pane-confirm").hidden = false;
    $("#cf-title").textContent = "Your profile is deleted";
    $("#cf-lead").textContent = "Everything in it has been removed from Flairbary. Thank you for being with us. You're welcome back any time.";
    $("#cf-go").textContent = "Go to flairbary.in";
    $("#cf-go").href = "/";
    $("#cf-go").hidden = false;
  } else {
    if (store.get() && !new URLSearchParams(location.search).has("out")) {
      // Already signed in on this device: go straight in (the app sends people back here if the session ended).
      call("me", { s: store.get() }).then(() => location.replace(next())).catch(() => store.set(null));
    }
    if (location.hash === "#new") tab("up", false);
    if (location.hash === "#parent") tab("pa", false);
    if (location.hash === "#forgot") pane("forgot");
    if (location.hash === "#first") pane("first");
  }
})();
