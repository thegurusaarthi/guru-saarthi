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

  // 3D tilt following the cursor: [data-tilt] (strength in degrees).
  if (!reduce && finePointer) {
    $$("[data-tilt]").forEach((el) => {
      const max = Number(el.dataset.tilt || 8);
      el.addEventListener("pointermove", (e) => {
        const r = el.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width - 0.5;
        const y = (e.clientY - r.top) / r.height - 0.5;
        el.style.transform = `perspective(900px) rotateY(${x * max}deg) rotateX(${-y * max}deg) translateZ(0)`;
      });
      el.addEventListener("pointerleave", () => { el.style.transform = ""; });
    });
  }

  // Hero: the whole stage turns towards the cursor, light follows it, and scrolling tips the stage back.
  const hero = $(".hero");
  const rig = $(".stage .rig");
  if (hero && rig && !reduce) {
    let mx = 0, my = 0, sy = 0;
    const apply = () => {
      rig.style.transform = `rotateY(${-14 + mx * 18}deg) rotateX(${8 - my * 12 + sy * 18}deg) translateY(${sy * -60}px)`;
    };
    hero.addEventListener("pointermove", (e) => {
      const r = hero.getBoundingClientRect();
      mx = (e.clientX - r.left) / r.width - 0.5;
      my = (e.clientY - r.top) / r.height - 0.5;
      hero.style.setProperty("--mx", `${(mx + 0.5) * 100}%`);
      hero.style.setProperty("--my", `${(my + 0.5) * 100}%`);
      apply();
    });
    addEventListener("scroll", () => {
      sy = Math.min(1, scrollY / Math.max(1, hero.offsetHeight));
      apply();
    }, { passive: true });
    apply();
  }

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
        el.style.transform = `perspective(1200px) rotateY(${off * -24}deg) scale(${1 - Math.min(0.12, Math.abs(off) * 0.12)})`;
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
      setTimeout(() => { rb.innerHTML = REPORTS[e.detail]; rb.classList.remove("swap"); }, 220);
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
