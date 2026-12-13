// Flairbary lesson plan sheet: renders a plan from /paper-maker or /api/class (action lesson_plan) and prints it.
// Built with DOM nodes and textContent only: plan text comes from teachers' papers and checked copies.
(() => {
  "use strict";
  const CSS = `
  .lp-sheet { background: #fff; border: 1px solid #dfe7ea; border-radius: 12px; padding: 22px 22px 8px; margin: 0 0 18px;
    color: #13232a; line-height: 1.45; }
  .lp-sheet h2 { font-size: 21px; margin: 0 0 2px; }
  .lp-sheet .lp-sub { color: #5b6b72; margin: 0 0 16px; font-size: 14px; }
  .lp-sheet h3 { font-size: 17px; margin: 20px 0 6px; }
  .lp-sheet h4 { font-size: 14px; margin: 12px 0 4px; color: #33525c; }
  .lp-sheet ul, .lp-sheet ol { margin: 0 0 6px; padding-left: 20px; }
  .lp-sheet li { margin: 0 0 4px; }
  .lp-time { width: 100%; border-collapse: collapse; font-size: 14px; margin: 0 0 4px; }
  .lp-time td { padding: 6px 8px; border-bottom: 1px solid #edf1f2; vertical-align: top; }
  .lp-time td:first-child { width: 64px; font-weight: 700; white-space: nowrap; }
  .lp-topic { border-top: 2px solid #0f6c7a; padding-top: 6px; margin-top: 18px; }
  .lp-meter { display: inline-block; font-size: 13px; color: #8a3b1e; background: #fbeee8; border-radius: 999px; padding: 1px 10px;
    margin-left: 6px; font-weight: 600; white-space: nowrap; }
  .lp-board { background: #f3f8f9; border-radius: 8px; padding: 10px 12px; white-space: pre-wrap; }
  .lp-groups { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
  .lp-groups div { border: 1px solid #e3eaec; border-radius: 8px; padding: 10px; font-size: 14px; }
  .lp-groups b { display: block; margin: 0 0 4px; }
  .lp-groups p { margin: 0 0 6px; color: #5b6b72; font-size: 13px; }
  .lp-note { color: #5b6b72; font-size: 13px; margin: 18px 0 10px; }
  .lp-empty { font-size: 16px; }
  .lp-status { background: #f3f8f9; border-left: 4px solid #0f6c7a; padding: 8px 12px; margin: 0 0 6px; font-size: 15px; }
  @media (max-width: 640px) { .lp-groups { grid-template-columns: 1fr; } .lp-sheet { padding: 16px 14px 6px; } }
  @media print {
    body.lp-printing > *:not(.lp-print-root) { display: none !important; }
    body.lp-printing .lp-print-root { display: block !important; }
    .lp-sheet { border: 0; padding: 0; font-size: 11.5pt; }
    .lp-topic { break-inside: avoid-page; }
    .lp-sheet h3, .lp-sheet h4 { break-after: avoid-page; }
    .lp-groups div { break-inside: avoid; }
  }`;

  function css() {
    if (document.getElementById("lp-css")) return;
    const s = document.createElement("style");
    s.id = "lp-css";
    s.textContent = CSS;
    document.head.appendChild(s);
  }
  function el(tag, cls, ...kids) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    for (const k of kids) if (k !== null && k !== undefined && k !== false) e.append(k.nodeType ? k : String(k));
    return e;
  }
  const list = (tag, items) => el(tag, null, ...items.map((x) => el("li", null, x)));
  const day = (iso) => {
    const d = new Date(`${iso}T00:00:00`);
    return isNaN(d) ? iso : d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  };

  /** The plan as a printable sheet. */
  function render(p) {
    css();
    const s = el("article", "lp-sheet");
    const chapterMode = Boolean(p.chapter);
    s.append(el("h2", null, chapterMode ? `Lesson plan: ${p.chapter}` : `Lesson plan: ${p.subject}, ${p.class_name}`));
    if (p.empty_reason) {
      s.append(el("p", "lp-sub", day(p.date)), el("p", "lp-empty", p.empty_reason));
      return s;
    }
    if (chapterMode) {
      s.append(el("p", "lp-sub", `${p.subject} · ${p.class_name} · ${day(p.date)}`));
      if (p.status) s.append(el("p", "lp-status", p.status));
    } else {
      const b = p.based_on;
      s.append(el("p", "lp-sub",
        `${day(p.date)} · re-teaching the topics where most marks were lost, from ${b.copies} checked ${b.copies === 1 ? "copy" : "copies"} of ${b.papers} ${b.papers === 1 ? "test" : "tests"}, ${b.students} ${b.students === 1 ? "student" : "students"}`));
    }

    s.append(el("h3", null, "The period"));
    const t = el("table", "lp-time");
    for (const x of p.timing) t.append(el("tr", null, el("td", null, `${x.minutes} min`), el("td", null, x.activity)));
    s.append(t);

    if (p.recall && p.recall.length) s.append(el("h3", null, "Start with what they know"), list("ul", p.recall));

    p.focus.forEach((f, i) => {
      const box = el("section", "lp-topic");
      if (chapterMode) {
        box.append(el("h3", null, f.topic));
      } else {
        box.append(el("h3", null, `${i + 1}. ${f.topic}`,
          el("span", "lp-meter", `${f.lost_pct}% of marks lost · ${f.students_lost} of ${f.students} students`)));
      }
      box.append(el("h4", null, "By the end, students can show"), list("ul", f.objectives));
      if (chapterMode && p.steps && p.steps.length) box.append(el("h4", null, "Teach it"), list("ol", p.steps));
      if (f.example) {
        box.append(el("h4", null, "Work through on the board"), el("div", "lp-board", f.example.question));
        if (f.example.points.length) box.append(el("h4", null, "A good answer shows"), list("ol", f.example.points));
      }
      const own = f.mistakes.filter((m) => m.source !== "usual");
      const usual = f.mistakes.filter((m) => m.source === "usual");
      if (own.length) {
        box.append(el("h4", null, "Mistakes this class made"),
          list("ul", own.map((m) => `${m.text} (${m.students} ${m.students === 1 ? "student" : "students"})`)));
      }
      if (usual.length) box.append(el("h4", null, own.length ? "Also watch for" : "Mistakes to watch for"), list("ul", usual.map((m) => m.text)));
      box.append(el("h4", null, "Ask the class"), list("ul", f.check));
      if (chapterMode && p.activity) box.append(el("h4", null, "Activity"), el("p", null, p.activity));
      s.append(box);
    });

    const g = p.groups;
    if (g.support.length + g.on_track.length + g.extension.length) {
      s.append(el("h3", null, p.groups_basis ? `Groups for practice (by ${p.groups_basis})` : "Groups for practice"));
      const grid = el("div", "lp-groups");
      const col = (title, hint, names) =>
        el("div", null, el("b", null, `${title} (${names.length})`), el("p", null, hint), names.length ? names.join(", ") : "None");
      grid.append(
        col("Needs support", "Below 40%. Sit with them first.", g.support),
        col("On track", "40–75%. Practise the board question in pairs.", g.on_track),
        col("Ready for more", "Above 75%. Give the homework questions now.", g.extension),
      );
      s.append(grid);
    }
    if (p.homework.length) s.append(el("h3", null, "Homework"), list("ol", p.homework));
    if (p.strengths && p.strengths.length) {
      s.append(el("h3", null, "Already strong"),
        el("p", null, p.strengths.map((x) => `${x.topic} (${x.score_pct}%)`).join(", ")));
    }
    if (p.test_note) s.append(el("h3", null, "Next test"), el("p", null, p.test_note));
    s.append(el("p", "lp-note", chapterMode
      ? "The class's results come from its checked copies; the teaching notes are suggestions. Check and change anything that does not suit your class."
      : "Made from this class's checked copies and your own question papers. Change anything that does not suit your class."));
    return s;
  }

  /** Prints just this sheet. */
  function print(sheet) {
    document.querySelectorAll(".lp-print-root").forEach((x) => x.remove());
    const root = el("div", "lp-print-root");
    root.style.display = "none";
    root.append(sheet.cloneNode(true));
    document.body.append(root);
    document.body.classList.add("lp-printing");
    const done = () => {
      document.body.classList.remove("lp-printing");
      root.remove();
      window.removeEventListener("afterprint", done);
    };
    window.addEventListener("afterprint", done);
    window.print();
  }

  window.FlairbaryLesson = { render, print };
})();
