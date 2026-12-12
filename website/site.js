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
        `Hello Flairbary, I would like to know the pricing.`,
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
        ? `mailto:${form.dataset.email}?subject=${encodeURIComponent("Pricing enquiry – " + form.elements.name.value)}&body=${encodeURIComponent(text)}`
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
})();
