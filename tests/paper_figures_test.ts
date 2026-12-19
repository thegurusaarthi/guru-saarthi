// Figures drawn by Flairbary's own code (website/figures.js) and their description for the answer key.
import { deepStrictEqual as assertEquals, ok as assert } from "node:assert";
import {
  cleanFigure,
  cleanParts,
  describeFigure,
  DIAGRAMS,
  MAPS,
} from "../supabase/functions/_shared/paper_figures.ts";
// deno-lint-ignore no-explicit-any
const F: any = await import("../website/figures.js");

Deno.test("figures.js: the library and maps match what the writer is told about", () => {
  const cat = F.catalogue();
  assertEquals(
    Object.fromEntries(
      cat.diagrams.map((
        d: { name: string; title: string; parts: string[] },
      ) => [d.name, { title: d.title, parts: d.parts }]),
    ),
    DIAGRAMS,
  );
  assertEquals(cat.maps.map((m: { name: string }) => m.name), Object.keys(MAPS));
});

Deno.test("figures.js: triangles from their measures, lens and mirror images from the formulas", () => {
  const t = F.solveTriangle({ names: "ABC", AB: 6, BC: 8, B: 60 });
  assert(Math.abs(t.sides.b - Math.sqrt(36 + 64 - 2 * 6 * 8 * 0.5)) < 1e-9); // cosine rule: AC = √52
  const r = F.solveTriangle({ names: "PQR", Q: 90, PQ: 5, QR: 12 });
  assert(Math.abs(r.sides.b - 13) < 1e-9);
  assertEquals(F.solveTriangle({ names: "ABC", AB: 1, BC: 2, CA: 5 }), null); // not a triangle
  // Convex lens, f = 10, object at 15: image at 30, real, inverted, twice the size.
  let im = F.imageOf("convex_lens", 10, 15);
  assert(Math.abs(im.v - 30) < 1e-9 && im.real && Math.abs(im.m + 2) < 1e-9);
  // Concave mirror, f = 10, object at 25: image at 16.67 in front, real, inverted, smaller.
  im = F.imageOf("concave_mirror", 10, 25);
  assert(Math.abs(im.v + 50 / 3) < 1e-9 && im.real && im.m < 0 && Math.abs(im.m) < 1);
  // Convex mirror: always virtual, upright, smaller.
  im = F.imageOf("convex_mirror", 10, 15);
  assert(!im.real && im.m > 0 && im.m < 1);
  assertEquals(F.imageOf("convex_lens", 10, 10).v, Infinity); // object at F
});

Deno.test("figures.js: graph expressions are read safely", () => {
  assertEquals(F.parseExpr("y = 2x + 1")(3), 7);
  assertEquals(F.parseExpr("x^2 - 1")(-2), 3);
  assertEquals(F.parseExpr("3(x+1)")(1), 6);
  assert(Math.abs(F.parseExpr("sin(pi/2)")(0) - 1) < 1e-12);
  let threw = false;
  try {
    F.parseExpr("constructor.constructor('x')()");
  } catch {
    threw = true;
  }
  assert(threw);
});

Deno.test("figures.js: every kind draws; a bad one says so instead of breaking the paper", () => {
  const ok = [
    { kind: "geometry", triangle: { names: "ABC", AB: 6, BC: 8, B: 60 }, unit: "cm" },
    { kind: "graph", functions: [{ expr: "x^2" }] },
    { kind: "chart", type: "pie", categories: ["a", "b"], values: [1, 2] },
    { kind: "numberline", from: 0, to: 10, step: 1 },
    { kind: "table", headers: ["a"], rows: [["<b>x</b>"]] },
    { kind: "circuit", items: ["battery:6 V", "resistor:R"], parallel: ["bulb", "bulb"] },
    { kind: "ray", device: "concave_lens", f: 10, u: 20 },
    { kind: "diagram", name: "flower", labels: "blank" },
    { kind: "map", name: "world" },
  ];
  for (const f of ok) {
    const h = F.figureHTML(f);
    assert(h.startsWith('<figure class="fig'), f.kind);
    assert(!h.includes("fig-note"), f.kind);
  }
  assert(F.figureHTML({ kind: "table", rows: [["<b>x</b>"]] }).includes("&lt;b&gt;")); // text is escaped
  assert(F.figureHTML({ kind: "geometry", triangle: { AB: 1, BC: 2, CA: 5 } }).includes("fig-note"));
  assert(F.figureHTML({ kind: "nope" }).includes("fig-note"));
  assertEquals(
    F.figureHTML({ kind: "image", path: "p" }, { url: () => "https://x/p.jpg" }).includes("https://x/p.jpg"),
    true,
  );
});

Deno.test("figures in words, and only drawable figures are kept", () => {
  assertEquals(
    describeFigure({ kind: "diagram", name: "neuron", labels: "numbers" }),
    "Figure: diagram of the neuron (nerve cell), parts numbered: 1 = Dendrite, 2 = Cell body, 3 = Nucleus, 4 = Axon, 5 = Myelin sheath, 6 = Nerve ending.",
  );
  assertEquals(
    describeFigure({ kind: "geometry", triangle: { names: "ABC", AB: 6, B: 60 }, unit: "cm" }),
    "Figure: triangle ABC with AB = 6 cm, angle B = 60°.",
  );
  assert(
    describeFigure({ kind: "ray", device: "convex_lens", f: 10, u: 15, h: 3 }).includes(
      "convex lens of focal length 10 cm",
    ),
  );
  assertEquals(cleanFigure({ kind: "video" }), null);
  assertEquals(cleanFigure({ kind: "diagram", name: "unicorn" }), null);
  assertEquals(cleanFigure({ kind: "image", path: "../secret.jpg" }), null);
  assertEquals(
    cleanFigure({ kind: "map", name: "india", "bad key": 1, caption: "x".repeat(500) })!.caption!.length,
    200,
  );
  assertEquals(cleanParts([{ question: "a", marks: 3 }, { question: "b", marks: 3 }], 4).map((p) => p.marks), [3, 1]);
});
