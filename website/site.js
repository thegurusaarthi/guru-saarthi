// Flairbary website interactions. No libraries. Motion is switched off for people who ask for reduced motion.
(() => {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const finePointer = matchMedia("(pointer: fine)").matches;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  // Header shadow and mobile menu.
  const header = $("header.site");
  const onScrollHeader = () => header && header.classList.toggle("scrolled", scrollY > 8);
  addEventListener("scroll", onScrollHeader, { passive: true });
  onScrollHeader();
  const menuBtn = $(".menu-btn");
  const nav = $("header nav");
  menuBtn?.addEventListener("click", () => {
    const open = nav.classList.toggle("open");
    menuBtn.setAttribute("aria-expanded", String(open));
  });

  // Reveal: content tips up into place as it enters the view.
  if (!reduce && "IntersectionObserver" in window) {
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
    }, { threshold: 0.15 });
    $$(".reveal").forEach((el) => io.observe(el));
  } else $$(".reveal").forEach((el) => el.classList.add("in"));

  // Draw-on red-pen strokes when they come into view.
  const drawIO = "IntersectionObserver" in window ? new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add("drawn", "marked"); drawIO.unobserve(e.target); }
  }, { threshold: 0.4 }) : null;
  $$(".stroke-draw, .sheet").forEach((el) => drawIO ? drawIO.observe(el) : el.classList.add("drawn", "marked"));

  // 3D tilt following the cursor, with a moving light reflection and layers that lift towards you.
  if (!reduce && finePointer) {
    $$("[data-tilt]").forEach((el) => {
      const max = Number(el.dataset.tilt || 8);
      const glare = document.createElement("span");
      glare.className = "glare";
      el.append(glare);
      const kids = $$(":scope > svg, :scope > .report-card, h3, .price, .icon, .r-score, .go, .more", el)
        .filter((k) => k.closest("[data-tilt]") === el && !k.closest(".vnote"));
      el.addEventListener("pointermove", (e) => {
        const r = el.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width - 0.5;
        const y = (e.clientY - r.top) / r.height - 0.5;
        el.style.transition = "transform .08s linear";
        el.style.transform = `perspective(900px) rotateY(${x * max * 1.6}deg) rotateX(${-y * max * 1.6}deg) scale(1.02)`;
        el.style.setProperty("--gx", `${(x + 0.5) * 100}%`);
        el.style.setProperty("--gy", `${(y + 0.5) * 100}%`);
        kids.forEach((k, n) => { k.style.transform = `translateZ(${24 + (n % 3) * 14}px)`; });
      });
      el.addEventListener("pointerleave", () => {
        el.style.transition = "transform .6s cubic-bezier(.2,.8,.2,1)";
        el.style.transform = "";
        kids.forEach((k) => { k.style.transform = ""; });
      });
    });
  }

  // Hero: drag to turn the scene, tap to flip it over, cursor and phone tilt steer it, scrolling tips it back.
  const hero = $(".hero");
  const stage = $(".stage");
  const rig = $(".stage .rig");
  if (hero && rig && !reduce) {
    let mx = 0, my = 0, sy = 0, dragY = 0, dragX = 0, vel = 0, flipped = 0, dragging = false, moved = 0, lastX = 0, lastY = 0;
    const apply = () => {
      const ry = -14 + mx * 22 + dragY + flipped * 180;
      const rx = 8 - my * 14 + sy * 18 + dragX;
      rig.style.transform = `rotateY(${ry}deg) rotateX(${rx}deg) translateY(${sy * -60}px)`;
    };
    hero.addEventListener("pointermove", (e) => {
      const r = hero.getBoundingClientRect();
      mx = (e.clientX - r.left) / r.width - 0.5;
      my = (e.clientY - r.top) / r.height - 0.5;
      hero.style.setProperty("--mx", `${(mx + 0.5) * 100}%`);
      hero.style.setProperty("--my", `${(my + 0.5) * 100}%`);
      if (!dragging) apply();
    });
    stage.addEventListener("pointerdown", (e) => {
      dragging = true; moved = 0; lastX = e.clientX; lastY = e.clientY; vel = 0;
      stage.classList.add("dragging"); rig.classList.add("free");
      stage.setPointerCapture(e.pointerId);
    });
    stage.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const dx = e.clientX - lastX, dy = e.clientY - lastY;
      lastX = e.clientX; lastY = e.clientY;
      moved += Math.abs(dx) + Math.abs(dy);
      dragY += dx * 0.5; dragX = Math.max(-35, Math.min(35, dragX - dy * 0.3)); vel = dx * 0.5;
      apply();
    });
    const release = () => {
      if (!dragging) return;
      dragging = false; stage.classList.remove("dragging");
      if (moved < 6) flipped = flipped ? 0 : 1; // a tap flips the scene
      // let it spin on, then settle on the nearest face
      const spin = () => {
        vel *= 0.92; dragY += vel; dragX *= 0.9; apply();
        if (Math.abs(vel) > 0.2 || Math.abs(dragX) > 0.3) requestAnimationFrame(spin);
        else {
          const total = dragY + flipped * 180;
          const face = Math.round(total / 180);
          flipped = ((face % 2) + 2) % 2; dragY = 0; dragX = 0;
          rig.classList.remove("free"); apply();
        }
      };
      requestAnimationFrame(spin);
    };
    stage.addEventListener("pointerup", release);
    stage.addEventListener("pointercancel", release);
    stage.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); flipped = flipped ? 0 : 1; apply(); } });
    stage.tabIndex = 0;
    addEventListener("scroll", () => {
      sy = Math.min(1, scrollY / Math.max(1, hero.offsetHeight));
      if (!dragging) apply();
    }, { passive: true });
    // Phones: tilting the phone turns the scene (where the browser allows it without asking).
    addEventListener("deviceorientation", (e) => {
      if (e.gamma == null || dragging) return;
      mx = Math.max(-0.5, Math.min(0.5, e.gamma / 60));
      my = Math.max(-0.5, Math.min(0.5, (e.beta - 40) / 80));
      apply();
    });
    apply();
  }

  // Bubbles rising through the water: each drifts at its own depth with the cursor and with scrolling.
  $$("[data-bubbles]").forEach((box) => {
    if (reduce) return;
    const n = Number(box.dataset.bubbles || 10);
    const items = Array.from({ length: n }, () => {
      const i = document.createElement("i");
      const size = 10 + Math.random() * 46;
      const d = size / 56; // bigger bubbles are nearer and move more
      Object.assign(i.style, { width: `${size}px`, height: `${size}px`, left: `${Math.random() * 100}%`, top: `${Math.random() * 100}%`, opacity: String(0.35 + d * 0.5) });
      box.append(i);
      return { el: i, d, phase: Math.random() * Math.PI * 2, rise: 8 + Math.random() * 18 };
    });
    let cx = 0, cy = 0, t0 = performance.now(), visible = true;
    const host = box.parentElement;
    host.addEventListener("pointermove", (e) => {
      const r = host.getBoundingClientRect();
      cx = (e.clientX - r.left) / r.width - 0.5;
      cy = (e.clientY - r.top) / r.height - 0.5;
    });
    new IntersectionObserver((en) => { visible = en[0].isIntersecting; }).observe(host);
    const frame = (t) => {
      if (visible) {
        const s = (t - t0) / 1000, r = host.getBoundingClientRect();
        for (const b of items) {
          const x = -cx * 60 * b.d + Math.sin(s * 0.6 + b.phase) * 10;
          const y = -cy * 40 * b.d - ((s * b.rise) % 260) + r.top * 0.15 * b.d;
          b.el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
        }
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });

  // Buttons lean towards the cursor.
  if (!reduce && finePointer) {
    $$(".btn").forEach((b) => {
      b.addEventListener("pointermove", (e) => {
        const r = b.getBoundingClientRect();
        b.style.transform = `translate(${(e.clientX - r.left - r.width / 2) * 0.18}px, ${(e.clientY - r.top - r.height / 2) * 0.25}px)`;
      });
      b.addEventListener("pointerleave", () => { b.style.transform = ""; });
    });
    // A soft ring follows the cursor and grows over anything you can use.
    const ring = document.createElement("div");
    ring.className = "cursor-ring";
    document.body.append(ring);
    let rx = 0, ry = 0, tx = 0, ty = 0;
    addEventListener("pointermove", (e) => {
      tx = e.clientX; ty = e.clientY; ring.classList.add("on");
      ring.classList.toggle("hover", !!e.target.closest("a, button, [data-tilt], .stage, .stack, summary, input, select"));
    });
    document.addEventListener("pointerleave", () => ring.classList.remove("on"));
    const follow = () => { rx += (tx - rx) * 0.2; ry += (ty - ry) * 0.2; ring.style.transform = `translate(${rx}px, ${ry}px)`; requestAnimationFrame(follow); };
    follow();
  }

  // Pile of answer copies (teachers page): fans out under the cursor or as it scrolls past; tap lifts one copy.
  const stack = $("#stack");
  if (stack) {
    const copies = $$(".copy", stack);
    let lifted = -1, spread = 0, focus = 0.5;
    const lay = () => {
      copies.forEach((c, i) => {
        const k = i - (copies.length - 1) / 2;
        const near = 1 - Math.min(1, Math.abs(i / (copies.length - 1) - focus) * 2);
        const lift = i === lifted ? 1 : 0;
        c.style.transform = `rotate(${k * 9 * spread}deg) translateX(${k * 34 * spread}px) translateY(${-lift * 70 - near * 18 * spread}px)` +
          ` translateZ(${lift * 120 + near * 30 * spread}px) rotateX(${(1 - spread) * 18}deg) scale(${1 + lift * 0.12})`;
        c.style.zIndex = String(i === lifted ? 50 : i);
        c.classList.toggle("lift", i === lifted);
      });
    };
    if (!reduce) {
      stack.addEventListener("pointermove", (e) => {
        const r = stack.getBoundingClientRect();
        focus = (e.clientX - r.left) / r.width;
        spread = 1;
        lay();
      });
      stack.addEventListener("pointerleave", () => { spread = lifted >= 0 ? 1 : 0.35; lay(); });
      addEventListener("scroll", () => {
        const r = stack.getBoundingClientRect();
        if (r.top < innerHeight && r.bottom > 0 && lifted < 0) { spread = Math.max(0.2, Math.min(1, 1 - Math.abs(r.top + r.height / 2 - innerHeight / 2) / innerHeight * 1.5)); lay(); }
      }, { passive: true });
    }
    stack.addEventListener("click", (e) => {
      const c = e.target.closest(".copy");
      const i = c ? Number(c.dataset.i) : -1;
      lifted = lifted === i ? -1 : i; spread = 1; lay();
    });
    spread = reduce ? 1 : 0.35;
    lay();
  }

  // Real voice notes: play, pause, and light up the wave as it plays.
  let current = null;
  const bindVoices = (root) => $$(".vnote", root).forEach((v) => {
    if (v.dataset.bound) return;
    v.dataset.bound = "1";
    const audio = new Audio();
    audio.preload = "none";
    audio.src = v.dataset.src;
    const bars = $$(".wave span", v), time = $(".vtime", v), label = time.textContent;
    const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
    $(".vbtn", v).addEventListener("click", (e) => {
      e.stopPropagation();
      if (audio.paused) {
        if (current && current !== audio) current.pause();
        current = audio;
        audio.play().catch(() => { time.textContent = "Can't play"; });
      } else audio.pause();
    });
    audio.addEventListener("play", () => v.classList.add("playing"));
    audio.addEventListener("pause", () => v.classList.remove("playing"));
    audio.addEventListener("ended", () => { v.classList.remove("playing"); bars.forEach((b) => b.classList.remove("on")); time.textContent = label; });
    audio.addEventListener("timeupdate", () => {
      const f = audio.duration ? audio.currentTime / audio.duration : 0;
      bars.forEach((b, i) => b.classList.toggle("on", i / bars.length < f));
      time.textContent = `${fmt(audio.currentTime)} / ${fmt(audio.duration || 0)}`;
    });
  });
  window.FLAIRBARY_BIND = (root) => { if (current) current.pause(); bindVoices(root); };
  bindVoices(document);

  // Parallax: [data-depth] moves with scroll (positive = slower).
  const par = $$("[data-depth]");
  if (par.length && !reduce) {
    const tick = () => {
      for (const el of par) {
        const r = el.getBoundingClientRect();
        const c = r.top + r.height / 2 - innerHeight / 2;
        el.style.translate = `0 ${(-c * Number(el.dataset.depth)).toFixed(1)}px`;
      }
    };
    addEventListener("scroll", () => requestAnimationFrame(tick), { passive: true });
    tick();
  }

  // Journey: scrolling down slides the panels sideways; each panel turns slightly as it passes the centre.
  $$(".journey").forEach((sec) => {
    const track = $(".track", sec), bar = $(".progress i", sec), panels = $$(".panel", sec);
    if (!track || reduce) return;
    let jx = 0, jy = 0;
    sec.addEventListener("pointermove", (e) => { jx = e.clientX / innerWidth - 0.5; jy = e.clientY / innerHeight - 0.5; requestAnimationFrame(tick); });
    const tick = () => {
      const r = sec.getBoundingClientRect();
      const total = sec.offsetHeight - innerHeight;
      const p = Math.min(1, Math.max(0, -r.top / total));
      const dist = track.scrollWidth - innerWidth;
      track.style.transform = `translateX(${-p * dist}px)`;
      if (bar) bar.style.width = `${p * 100}%`;
      for (const el of panels) {
        const b = el.getBoundingClientRect();
        const off = (b.left + b.width / 2 - innerWidth / 2) / innerWidth;
        el.style.transform = `perspective(1200px) rotateY(${off * -24 + jx * 10}deg) rotateX(${-jy * 8}deg) scale(${1 - Math.min(0.12, Math.abs(off) * 0.12)})`;
      }
      panels.forEach((el, i) => {
        if (p > i / panels.length - 0.05) $$(".stroke-draw", el).forEach((s) => s.classList.add("drawn"));
      });
    };
    addEventListener("scroll", () => requestAnimationFrame(tick), { passive: true });
    addEventListener("resize", tick);
    tick();
  });

  // Tabs (any [role=tablist]): switches the [data-panel] siblings or calls a handler.
  $$("[role=tablist]").forEach((list) => {
    const tabs = $$("[role=tab]", list);
    const select = (t) => {
      tabs.forEach((b) => b.setAttribute("aria-selected", String(b === t)));
      const group = list.dataset.group;
      if (group) $$(`[data-panel-group="${group}"]`).forEach((p) => { p.hidden = p.dataset.panel !== t.dataset.value; });
      list.dispatchEvent(new CustomEvent("tab", { detail: t.dataset.value }));
    };
    tabs.forEach((t) => t.addEventListener("click", () => select(t)));
    list.addEventListener("keydown", (e) => {
      const i = tabs.indexOf(document.activeElement);
      if (i < 0 || !["ArrowRight", "ArrowLeft"].includes(e.key)) return;
      const n = tabs[(i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
      n.focus();
      select(n);
    });
  });

  // Report language demo.
  const REPORTS = window.FLAIRBARY_REPORTS;
  const rb = $("#report-body");
  if (REPORTS && rb) {
    $("#lang-tabs")?.addEventListener("tab", (e) => {
      rb.classList.add("swap");
      setTimeout(() => { rb.innerHTML = REPORTS[e.detail]; rb.classList.remove("swap"); window.FLAIRBARY_BIND?.(rb); }, 220);
    });
  }

  // Voice note: animate the wave while "playing".
  $$(".voice[data-play]").forEach((v) => {
    v.addEventListener("click", () => {
      const w = $(".wave", v);
      w.classList.add("playing");
      setTimeout(() => w.classList.remove("playing"), 6000);
    });
  });

  // Study helper chat: messages appear one by one when the panel opens.
  const playChat = (box) => {
    const msgs = $$(".bubble", box);
    msgs.forEach((m) => { m.style.opacity = 0; m.style.transform = "translateY(8px)"; });
    msgs.forEach((m, i) => setTimeout(() => {
      m.style.transition = "opacity .4s, transform .4s";
      m.style.opacity = 1;
      m.style.transform = "none";
    }, reduce ? 0 : 400 + i * 900));
  };
  $$("[data-chat]").forEach((box) => {
    const io = new IntersectionObserver((en) => { if (en[0].isIntersecting) { playChat(box); io.disconnect(); } }, { threshold: 0.4 });
    io.observe(box);
  });
  $("#demo-tabs")?.addEventListener("tab", (e) => {
    const box = $(`[data-panel="${e.detail}"] [data-chat]`);
    if (box) playChat(box);
    $$(`[data-panel="${e.detail}"] .stroke-draw`).forEach((s) => { s.classList.remove("drawn"); void s.offsetWidth; s.classList.add("drawn"); });
  });

  // Parent plans: school or degree prices, and the in-depth drawer.
  const PLANS = window.FLAIRBARY_PLANS;
  if (PLANS) {
    let track = "school";
    const render = () => {
      $$("[data-plan]").forEach((card) => {
        const p = PLANS[track][card.dataset.plan];
        $(".price", card).innerHTML = p.price;
        $(".name", card).textContent = p.name;
        $(".subjects", card).textContent = p.subjects;
      });
    };
    $("#track-tabs")?.addEventListener("tab", (e) => { track = e.detail; render(); });
    render();
    const dlg = $("#plan-drawer");
    $$("[data-plan]").forEach((card) => card.addEventListener("click", () => {
      const p = PLANS[track][card.dataset.plan];
      $("#d-name").textContent = p.name;
      $("#d-price").innerHTML = p.price;
      $("#d-sub").textContent = p.summary;
      $("#d-features").innerHTML = PLANS.features.map((f, i) => {
        const on = f.plans.includes(card.dataset.plan);
        return `<details class="feature${on ? "" : " locked"}"${i < 2 && on ? " open" : ""}>
          <summary><span class="ic" aria-hidden="true">${f.icon}</span><span>${f.title}${on ? "" : " <small>(paid plans)</small>"}</span>
          <svg class="chev" width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M5 8l5 5 5-5" fill="none" stroke="currentColor" stroke-width="2"/></svg></summary>
          <div class="f-body"><p>${f.what}</p><p class="helps"><strong>How it helps:</strong> ${f.helps}</p></div></details>`;
      }).join("");
      $("#d-cta").href = p.cta;
      dlg.showModal();
    }));
    $("#d-close")?.addEventListener("click", () => dlg.close());
    dlg?.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
  }

  // Comparison table: highlight the column under the cursor.
  $$("table.compare").forEach((t) => {
    t.addEventListener("pointerover", (e) => {
      const cell = e.target.closest("td, th");
      if (!cell) return;
      const i = cell.cellIndex;
      $$("tr", t).forEach((r) => [...r.cells].forEach((c, j) => c.classList.toggle("col-hl", j === i && i > 0)));
    });
    t.addEventListener("pointerleave", () => $$(".col-hl", t).forEach((c) => c.classList.remove("col-hl")));
  });

  // FAQ search.
  const fs = $("#faq-search");
  fs?.addEventListener("input", () => {
    const q = fs.value.trim().toLowerCase();
    $$("details.faq").forEach((d) => { d.hidden = q && !d.textContent.toLowerCase().includes(q); });
    $$(".faq-group").forEach((g) => { g.hidden = !$$("details.faq", g).some((d) => !d.hidden); });
  });

  // Contact for pricing: compose the message and open WhatsApp or email.
  const form = $("form.contact");
  if (form) {
    const params = new URLSearchParams(location.search);
    if (params.get("role")) form.role.value = params.get("role");
    const compose = () => {
      const f = form.elements;
      return [
        `Hello Flairbary, ${{
          trial: "I would like a free 7-day trial for my class.",
          commission: "I would like to know about commission for my class, school or college.",
          both: "I would like to know the pricing and the commission.",
        }[f.topic?.value] || "I would like to know the pricing."}`,
        `Name: ${f.name.value}`,
        `I am: ${f.role.options[f.role.selectedIndex].text}`,
        f.org.value && `Institution: ${f.org.value}`,
        f.city.value && `City: ${f.city.value}`,
        f.students.value && `Students: ${f.students.value}`,
        f.msg.value && `Message: ${f.msg.value}`,
      ].filter(Boolean).join("\n");
    };
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (!form.reportValidity()) return;
      const via = e.submitter?.value || "wa";
      const text = compose();
      location.href = via === "mail"
        ? `mailto:${form.dataset.email}?subject=${encodeURIComponent(({ commission: "Commission enquiry – ", trial: "Free trial request – " }[form.elements.topic?.value] || "Pricing enquiry – ") + form.elements.name.value)}&body=${encodeURIComponent(text)}`
        : `https://wa.me/${form.dataset.wa}?text=${encodeURIComponent(text)}`;
    });
  }

  // Paper Maker taster on the teachers page.
  const pm = $("#pm-demo");
  if (pm) {
    const out = $("#pm-out", pm);
    const draw = () => {
      const marks = Number($("#pm-marks", pm).value);
      const diff = $("#pm-diff", pm).value;
      $("#pm-marks-v", pm).textContent = marks;
      const qs = {
        easy: ["Write 3/4 as a decimal.", "Name the fraction shaded in the figure.", "Add 2/5 and 1/5."],
        medium: ["Riya ate 2/8 of a pizza and Sam ate 3/8. What part is left?", "Arrange 0.5, 3/8 and 0.45 in ascending order.", "Simplify 18/24 and explain each step."],
        hard: ["A tank is 3/5 full. After 40 litres are used it is 1/3 full. Find its capacity.", "Prove that 7/12 lies between 1/2 and 2/3 in two different ways.", "Make a word problem whose answer is 11/12 and solve it."],
      }[diff];
      const n = Math.max(2, Math.min(6, Math.round(marks / 5)));
      out.innerHTML = Array.from({ length: n }, (_, i) =>
        `<li><span>${qs[i % 3]}</span><b>[${(marks / n).toFixed(marks % n ? 1 : 0)}]</b></li>`).join("");
    };
    pm.addEventListener("input", draw);
    draw();
  }

  // Lesson plan sample on the teachers and schools pages: one plan per subject.
  for (const demo of document.querySelectorAll(".lp-demo")) {
    demo.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-subject]");
      if (!b) return;
      for (const x of demo.querySelectorAll("button[data-subject]")) x.setAttribute("aria-pressed", String(x === b));
      for (const x of demo.querySelectorAll(".lp-demo-body")) x.hidden = x.dataset.subject !== b.dataset.subject;
    });
  }

  // ================================================================= interactive layer

  // Reading progress, as a thin line under the header.
  if (header) {
    const line = document.createElement("span");
    line.className = "progress-line";
    header.appendChild(line);
    const prog = () => {
      const max = document.documentElement.scrollHeight - innerHeight;
      line.style.transform = `scaleX(${max > 0 ? Math.min(1, scrollY / max) : 0})`;
    };
    addEventListener("scroll", prog, { passive: true });
    addEventListener("resize", prog);
    prog();
  }

  // Water ripples wherever you tap or click.
  if (!reduce) {
    const cv = document.createElement("canvas");
    cv.className = "ripples";
    cv.setAttribute("aria-hidden", "true");
    document.body.appendChild(cv);
    const ctx = cv.getContext("2d");
    const rings = [];
    let running = false;
    const size = () => {
      const d = Math.min(2, devicePixelRatio || 1);
      cv.width = innerWidth * d; cv.height = innerHeight * d;
      ctx.setTransform(d, 0, 0, d, 0, 0);
    };
    size();
    addEventListener("resize", size);
    const tick = (t) => {
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      for (let i = rings.length - 1; i >= 0; i--) {
        const r = rings[i], age = (t - r.t0) / 900;
        if (age >= 1) { rings.splice(i, 1); continue; }
        for (let k = 0; k < 3; k++) {
          const a = age - k * 0.14;
          if (a <= 0) continue;
          ctx.beginPath();
          ctx.ellipse(r.x, r.y, 8 + a * 70, (8 + a * 70) * 0.82, 0, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(${r.c},${(1 - a) * 0.55})`;
          ctx.lineWidth = 2.2 * (1 - a) + 0.4;
          ctx.stroke();
        }
      }
      if (rings.length) requestAnimationFrame(tick); else running = false;
    };
    addEventListener("pointerdown", (e) => {
      if (e.button > 0) return;
      const dark = e.target.closest?.(".band-sea, footer.site, .earn, .calc-out, .plan.best");
      rings.push({ x: e.clientX, y: e.clientY, t0: performance.now(), c: dark ? "201,241,245" : "7,123,144" });
      if (!running) { running = true; requestAnimationFrame(tick); }
    }, { passive: true });
  }

  // Headline words rise towards the cursor.
  if (!reduce && finePointer) {
    $$(".hero h1").forEach((h1) => {
      const wrap = (node) => {
        if (node.nodeType === 3) {
          const frag = document.createDocumentFragment();
          node.textContent.split(/(\s+)/).forEach((part) => {
            if (!part) return;
            if (/^\s+$/.test(part)) frag.appendChild(document.createTextNode(part));
            else { const w = document.createElement("span"); w.className = "w"; w.textContent = part; frag.appendChild(w); }
          });
          node.replaceWith(frag);
        } else if (node.nodeType === 1 && !node.classList.contains("w")) {
          const w = document.createElement("span");
          w.className = "w";
          node.replaceWith(w);
          w.appendChild(node);
        }
      };
      [...h1.childNodes].forEach(wrap);
      h1.classList.add("lift");
      const words = $$(".w", h1);
      const zone = h1.closest(".hero") || h1;
      let raf = 0, mx = -1e4, my = -1e4;
      const paint = () => {
        raf = 0;
        for (const w of words) {
          const b = w.getBoundingClientRect();
          const d = Math.hypot(mx - (b.left + b.width / 2), my - (b.top + b.height / 2));
          const k = Math.max(0, 1 - d / 260);
          w.style.transform = k ? `translateY(${-k * 10}px) rotateX(${k * 18}deg) scale(${1 + k * 0.04})` : "";
          w.style.color = k > 0.55 ? "var(--lagoon-ink)" : "";
        }
      };
      zone.addEventListener("pointermove", (e) => { mx = e.clientX; my = e.clientY; if (!raf) raf = requestAnimationFrame(paint); });
      zone.addEventListener("pointerleave", () => { mx = my = -1e4; if (!raf) raf = requestAnimationFrame(paint); });
    });
  }

  // Footer lagoon: a water surface that the cursor stirs.
  const foot = $("footer.site");
  if (foot && !reduce) {
    const cv = document.createElement("canvas");
    cv.className = "lagoon";
    cv.setAttribute("aria-hidden", "true");
    foot.prepend(cv);
    foot.classList.add("live");
    const ctx = cv.getContext("2d");
    const N = 90, h = new Float32Array(N), v = new Float32Array(N);
    let W = 0, H = 60, visible = false, raf = 0, t = 0, px = -1, lastPx = -1;
    const size = () => {
      const d = Math.min(2, devicePixelRatio || 1);
      W = cv.clientWidth; cv.width = W * d; cv.height = H * d;
      ctx.setTransform(d, 0, 0, d, 0, 0);
    };
    size();
    addEventListener("resize", size);
    const step = () => {
      t += 0.016;
      for (let i = 0; i < N; i++) {
        const target = Math.sin(t * 1.3 + i * 0.22) * 3 + Math.sin(t * 0.7 + i * 0.09) * 4;
        v[i] += (target - h[i]) * 0.02;
      }
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < N; i++) {
          const l = h[i - 1] ?? h[i], r = h[i + 1] ?? h[i];
          v[i] += (l + r - 2 * h[i]) * 0.12;
        }
      }
      for (let i = 0; i < N; i++) { v[i] *= 0.975; h[i] += v[i]; }
      ctx.clearRect(0, 0, W, H);
      const y = (i) => 30 + h[i];
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, "#0d4a5c"); g.addColorStop(0.55, "#08313f");
      ctx.beginPath(); ctx.moveTo(0, H);
      for (let i = 0; i < N; i++) ctx.lineTo((i / (N - 1)) * W, y(i));
      ctx.lineTo(W, H); ctx.closePath(); ctx.fillStyle = g; ctx.fill();
      ctx.beginPath();
      for (let i = 0; i < N; i++) ctx[i ? "lineTo" : "moveTo"]((i / (N - 1)) * W, y(i));
      ctx.strokeStyle = "rgba(28,198,216,.85)"; ctx.lineWidth = 2; ctx.stroke();
      raf = visible ? requestAnimationFrame(step) : 0;
    };
    const stir = (x, force) => {
      const i = Math.round((x / W) * (N - 1));
      for (let k = -3; k <= 3; k++) if (h[i + k] !== undefined) v[i + k] += force * (1 - Math.abs(k) / 4);
    };
    foot.addEventListener("pointermove", (e) => {
      const b = cv.getBoundingClientRect();
      px = e.clientX - b.left;
      if (lastPx >= 0) stir(px, Math.max(-6, Math.min(6, (px - lastPx) * 0.12)) + 1.2);
      lastPx = px;
    });
    foot.addEventListener("pointerleave", () => { lastPx = -1; });
    foot.addEventListener("pointerdown", (e) => stir(e.clientX - cv.getBoundingClientRect().left, 14));
    new IntersectionObserver((es) => {
      visible = es[0].isIntersecting;
      if (visible && !raf) raf = requestAnimationFrame(step);
    }).observe(foot);
  }

  // Parents: help me choose.
  const finder = $("#finder");
  if (finder && window.FLAIRBARY_PLANS) {
    const ans = {};
    let track = "school";
    const decide = () => {
      if (!ans.subjects || !ans.upload || !ans.pay) return;
      const key = ans.pay === "year" ? "year" : (ans.subjects === "many" || ans.upload === "yes") ? "all" : "four";
      const p = window.FLAIRBARY_PLANS[track][key];
      const why = key === "year" ? "every subject, paid once for the whole year"
        : key === "all" ? (ans.upload === "yes" ? "it covers every subject and the school test copies you send" : "it covers every subject")
        : "it covers the 4 subjects you choose";
      $("#finder-out").textContent = `Our suggestion: ${p.name}, because ${why}. Tap it to see what you get.`;
      $$(".plan").forEach((c) => c.classList.remove("picked"));
      const card = $(`.plan[data-plan="${key}"]`);
      void card.offsetWidth;
      card.classList.add("picked");
      if (card.getBoundingClientRect().top > innerHeight - 120) card.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
    };
    $$(".chips", finder).forEach((g) => g.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      $$("button", g).forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      ans[g.dataset.q] = b.dataset.v;
      decide();
    }));
    $("#track-tabs")?.addEventListener("tab", (e) => { track = e.detail; decide(); });
  }

  // Teachers: how much time comes back.
  const calc = $("#calc");
  if (calc) {
    const st = $("#c-students"), te = $("#c-tests"), moons = $("#c-moons");
    let shown = -1;
    const draw = () => {
      const copies = Number(st.value) * Number(te.value);
      const hours = Math.round((copies * 2.5) / 60);
      const evenings = Math.round(hours / 2);
      $("#c-students-v").textContent = st.value;
      $("#c-tests-v").textContent = te.value;
      $("#c-copies").textContent = copies.toLocaleString("en-IN");
      $("#c-hours").textContent = hours;
      $("#c-evenings").textContent = evenings;
      const n = Math.min(30, evenings);
      if (n !== shown) {
        while (moons.children.length > n) moons.lastChild.remove();
        while (moons.children.length < n) {
          const m = document.createElement("i");
          m.style.animationDelay = `${(moons.children.length - Math.max(0, shown)) * 30}ms`;
          moons.appendChild(m);
        }
        shown = n;
      }
    };
    calc.addEventListener("input", draw);
    draw();
  }

  // Teachers and schools: tap the parents who take a plan.
  const earn = $("#earn");
  if (earn) {
    const fill = $(".jar-fill", earn), count = $("#earn-n"), jar = $(".jar", earn);
    const dots = $$(".pdot", earn);
    earn.addEventListener("click", (e) => {
      const d = e.target.closest(".pdot");
      if (!d) return;
      const on = d.getAttribute("aria-pressed") !== "true";
      d.setAttribute("aria-pressed", String(on));
      const n = dots.filter((x) => x.getAttribute("aria-pressed") === "true").length;
      count.textContent = n;
      fill.style.width = `${(n / dots.length) * 100}%`;
      if (on && !reduce) {
        const a = d.getBoundingClientRect(), b = jar.getBoundingClientRect();
        const c = document.createElement("span");
        c.className = "coin";
        c.style.left = `${a.left + a.width / 2 - 9}px`;
        c.style.top = `${a.top + a.height / 2 - 9}px`;
        document.body.appendChild(c);
        requestAnimationFrame(() => requestAnimationFrame(() => {
          c.style.transform = `translate(${b.left + 40 + (n / dots.length) * (b.width - 80) - a.left - a.width / 2}px, ${b.top + b.height / 2 - a.top - a.height / 2}px) scale(.6)`;
          c.style.opacity = "0";
        }));
        setTimeout(() => c.remove(), 900);
      }
    });
  }

  // Sample report: wipe the red pen across Riya's copy; tap an answer for the reason.
  const wipe = $("#copywipe");
  if (wipe) {
    const range = $(".wipe-range", wipe);
    const set = (x) => { wipe.style.setProperty("--x", `${x}%`); range.value = x; };
    range.addEventListener("input", () => set(range.value));
    const notes = window.FLAIRBARY_NOTES || {};
    const show = (q) => {
      const n = notes[q];
      if (!n) return;
      $("#qnote h3").textContent = n[0];
      $("#qnote p").textContent = n[1];
      $$(".copysheet .ans", wipe).forEach((a) => a.classList.toggle("on", a.dataset.q === q));
    };
    // The range covers the copy; a short tap (not a drag) picks the answer under the finger.
    let down = null;
    range.addEventListener("pointerdown", (e) => { down = { x: e.clientX, y: e.clientY }; });
    range.addEventListener("pointerup", (e) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return;
      range.style.pointerEvents = "none";
      const a = document.elementFromPoint(e.clientX, e.clientY)?.closest(".ans");
      range.style.pointerEvents = "";
      if (a) show(a.dataset.q);
    });
    if ("IntersectionObserver" in window) {
      const io = new IntersectionObserver((es) => {
        if (!es[0].isIntersecting) return;
        io.disconnect();
        if (reduce) return set(35);
        const t0 = performance.now();
        const go = (t) => {
          const k = Math.min(1, (t - t0) / 1600);
          set(Math.round(100 - 65 * (1 - Math.pow(1 - k, 3))));
          if (k < 1) requestAnimationFrame(go);
        };
        requestAnimationFrame(go);
      }, { threshold: 0.5 });
      io.observe(wipe);
    } else set(35);
    show("3");
  }

  // How it works: tap a step to watch it in the chat.
  const sim = $("#sim");
  if (sim && window.FLAIRBARY_SIM) {
    const chat = $("#sim-chat"), label = $("#sim-step");
    let who = "teacher", run = 0;
    const bubble = (m) => {
      const [kind, text] = m;
      const b = document.createElement("div");
      if (kind === "photo") {
        b.className = "bubble me";
        b.innerHTML = `<span class="photo"></span>${text ? `“${text}”` : ""}`;
      } else if (kind === "voice") {
        b.className = "bubble";
        b.innerHTML = `<span class="vn"><b></b><span></span>${text}</span>`;
      } else {
        b.className = kind === "me" ? "bubble me" : "bubble";
        b.textContent = text;
      }
      return b;
    };
    const play = (i) => {
      const id = ++run;
      const steps = window.FLAIRBARY_SIM[who];
      const list = $(`.timeline[data-panel="${who}"]`);
      $$("li", list).forEach((li, j) => li.classList.toggle("on", j === i));
      label.textContent = `Step ${i + 1} of ${steps.length}`;
      chat.innerHTML = "";
      const msgs = steps[i] || [];
      let k = 0;
      const next = () => {
        if (id !== run || k >= msgs.length) return;
        const m = msgs[k++];
        if (m[0] !== "me" && m[0] !== "photo" && !reduce) {
          const ty = document.createElement("div");
          ty.className = "bubble";
          ty.innerHTML = '<span class="typing"><i></i><i></i><i></i></span>';
          chat.appendChild(ty);
          chat.scrollTop = chat.scrollHeight;
          setTimeout(() => { if (id !== run) return; ty.replaceWith(bubble(m)); chat.scrollTop = chat.scrollHeight; setTimeout(next, 450); }, 650);
        } else {
          chat.appendChild(bubble(m));
          chat.scrollTop = chat.scrollHeight;
          setTimeout(next, reduce ? 0 : 500);
        }
      };
      next();
    };
    $$(".timeline").forEach((list) => {
      list.classList.add("sim-on");
      $$("li", list).forEach((li, i) => {
        li.tabIndex = 0;
        li.setAttribute("aria-label", `${li.querySelector("h3")?.textContent || ""}: show in the chat`);
        li.addEventListener("click", () => play(i));
        li.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); play(i); } });
      });
    });
    $('[role=tablist][data-group="who"]')?.addEventListener("tab", (e) => { who = e.detail; play(0); });
    // Scrolling down the steps plays each one as it reaches the middle of the screen (wide screens).
    if ("IntersectionObserver" in window && matchMedia("(min-width: 861px)").matches) {
      const seen = new IntersectionObserver((es) => {
        for (const en of es) {
          if (!en.isIntersecting) continue;
          const li = en.target, list = li.closest(".timeline");
          if (list.hidden || li.classList.contains("on")) continue;
          play($$("li", list).indexOf(li));
        }
      }, { rootMargin: "-45% 0px -45% 0px" });
      $$(".timeline li").forEach((li) => seen.observe(li));
    }
    play(0);
  }

  // Schools: tap a class to see what the Principal sees.
  $$(".bar-row").forEach((row, _, rows) => row.addEventListener("click", () => {
    rows.forEach((r) => r.setAttribute("aria-pressed", String(r === row)));
    $("#bd-weak").textContent = row.dataset.weak;
    $("#bd-do").textContent = row.dataset.do;
    const d = $("#bar-detail");
    if (!reduce) d.animate([{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: 300, easing: "ease-out" });
  }));

  // Trust: the life of one photo.
  const lf = $("#lf-range");
  if (lf) {
    const keep = $("#lf-keep"), photo = $("#lf-photo");
    const stages = (k) => [
      ["Sent", "The photo goes to Flairbary's private storage. Nothing is checked unless the parent has given consent."],
      ["Within minutes", "The page is read twice, separately, and marked. Anything uncertain waits for the teacher. Parents on a plan get the full report."],
      ["Next day", "Parents without a plan get the marks and the weak topic at 6 pm. About a day after marking, photos of students without a plan are deleted; the marks and report stay."],
      k ? ["Day 30", "For a student on a plan, the copy is kept as a PDF in Flairbary's Google Drive. The parent chose the school year, so it stays; download links work for 7 days."]
        : ["Day 30", "For a student on a plan, the copy was kept as a PDF in Flairbary's Google Drive for 30 days. It is deleted now. Marks and reports stay while the account is active."],
      k ? ["End of the school year", "The kept copies are deleted at the end of the academic year. If the plan ends earlier, the 30-day rule applies again."]
        : ["End of the school year", "Nothing left to delete: photos went after marking, kept copies after 30 days. Marks and reports stay while the account is active."],
    ];
    const draw = () => {
      const i = Number(lf.value), [title, text] = stages(keep.checked)[i];
      $("#lf-title").textContent = title;
      $("#lf-text").textContent = text;
      photo.classList.toggle("checked", i >= 1);
      photo.classList.toggle("gone", (i >= 3 && !keep.checked) || i >= 4);
    };
    lf.addEventListener("input", draw);
    keep.addEventListener("change", draw);
    draw();
  }

  // Contact: the topic (pricing or commission) from the link.
  const cform = $("form.contact");
  if (cform?.topic) {
    const tp = new URLSearchParams(location.search).get("topic");
    if (tp) cform.topic.value = tp;
  }

  // Teachers: pages turned under the phone, sorted by the roll number on each front page.
  const sd = $("#scan-demo");
  if (sd) {
    const pages = [["Riya Patil · Roll 12", "12", "Riya Patil"], null, null, ["Amit Shah · Roll 13", "13", "Amit Shah"], null,
      ["Sara Khan · Roll 14", "14", "Sara Khan"], null, null];
    let i = 0, copy = 1, auto = true, timer = 0;
    const show = () => {
      const p = pages[i];
      $("#sd-head").textContent = p ? p[0] : "";
      $("#sd-count").textContent = `Page ${i + 1} · Copy ${copy}`;
      const b = $("#sd-bubble");
      if (p) {
        b.innerHTML = `<b>✓</b> Roll ${p[1]} · ${p[2]}`;
        b.classList.add("on");
      } else b.classList.remove("on");
      const pg = $("#sd-page");
      pg.classList.remove("snap");
      void pg.offsetWidth;
      pg.classList.add("snap");
    };
    const turn = () => {
      const t = $("#sd-turn");
      t.classList.remove("go");
      void t.offsetWidth;
      if (!reduce) t.classList.add("go");
      i = (i + 1) % pages.length;
      if (i === 0) copy = 1;
      else if (pages[i]) copy++;
      setTimeout(show, reduce ? 0 : 300);
    };
    $("#sd-go").addEventListener("click", () => {
      auto = false;
      clearInterval(timer);
      turn();
    });
    show();
    if (!reduce && "IntersectionObserver" in window) {
      new IntersectionObserver((es) => {
        clearInterval(timer);
        if (es[0].isIntersecting && auto) timer = setInterval(turn, 1900);
      }, { threshold: 0.4 }).observe(sd);
    }
  }

  // Scanning video: plays muted on a loop while on screen; paused for reduced motion; a button to pause or play.
  $$(".demo-video").forEach((fig) => {
    const v = $("video", fig), b = $(".vplay", fig);
    let wanted = !reduce;
    const show = () => {
      b.classList.toggle("paused", v.paused);
      b.setAttribute("aria-label", v.paused ? "Play the video" : "Pause the video");
    };
    v.addEventListener("play", show);
    v.addEventListener("pause", show);
    b.addEventListener("click", () => {
      wanted = v.paused;
      if (v.paused) v.play().catch(() => {});
      else v.pause();
    });
    if ("IntersectionObserver" in window) {
      new IntersectionObserver((es) => {
        if (es[0].isIntersecting && wanted) v.play().catch(() => {});
        else if (!es[0].isIntersecting) v.pause();
      }, { threshold: 0.35 }).observe(fig);
    }
    show();
  });
})();
