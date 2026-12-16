// Flairbary sign-in: sign in, new tuition teacher account, and setting a password from a one-time link (#k=...).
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
    if (!res.ok) throw new Error(j.error || "Something went wrong. Please try again.");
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
    catch (x) { err.textContent = x.message; busy(btn, false); }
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
    catch (x) { err.textContent = x.message; busy(btn, false); }
  });

  // One-time link: #k=<token>
  const k = new URLSearchParams(location.hash.slice(1)).get("k");
  if (k) {
    history.replaceState(null, "", location.pathname);
    $("#pane-main").hidden = true;
    $("#form-link").hidden = false;
    call("link_info", { k }).then((r) => {
      $("#link-wait").hidden = true;
      $("#link-fields").hidden = false;
      const first = (r.name || "").split(" ")[0];
      $("#link-title").textContent = r.has_password ? `New password${first ? `, ${first}` : ""}` : `Welcome${first ? `, ${first}` : ""}`;
      $("#link-lead").textContent = r.has_password
        ? "Choose a new password. You'll be signed out on your other devices."
        : `Choose a password for Flairbary. You'll sign in with ${r.phone ? `+${r.phone.slice(0, 2)} ${r.phone.slice(2)}` : "your email"}${r.phone ? " or your email" : ""}.`;
      if (r.email) $("#form-link [name=email]").value = r.email;
      $("#lk-pw").focus();
    }).catch((x) => {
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
  } else {
    if (store.get() && !new URLSearchParams(location.search).has("out")) {
      // Already signed in on this device: go straight in (the app sends people back here if the session ended).
      call("me", { s: store.get() }).then(() => location.replace(next())).catch(() => store.set(null));
    }
    if (location.hash === "#new") tab("up", false);
    if (location.hash === "#parent") tab("pa", false);
  }
})();
