// Figures and grouped questions in Paper Maker (server side).
// A figure is a short description that website/figures.js draws exactly (no picture generator). Here we keep only
// what can be drawn, describe a figure in words for the answer key and the checker, and tell the writer how to
// describe one. Keep DIAGRAMS in step with the library in website/figures.js (a test checks they match).

export type FigureKind =
  | "geometry"
  | "graph"
  | "chart"
  | "numberline"
  | "table"
  | "circuit"
  | "ray"
  | "diagram"
  | "map"
  | "image";

export interface Figure {
  kind: FigureKind;
  caption?: string;
  [key: string]: unknown;
}

export interface PaperPart {
  id: string; // "a", "b", …
  question: string;
  marks: number;
}

/** The library of ready-made diagrams: name → title and parts, in the order they're numbered. */
export const DIAGRAMS: Record<string, { title: string; parts: string[] }> = {
  plant_cell: {
    title: "Plant cell",
    parts: ["Cell wall", "Cell membrane", "Vacuole", "Nucleus", "Chloroplast", "Mitochondrion", "Cytoplasm"],
  },
  animal_cell: {
    title: "Animal cell",
    parts: ["Cell membrane", "Nucleus", "Nucleolus", "Mitochondrion", "Cytoplasm", "Golgi apparatus", "Vacuole"],
  },
  human_heart: {
    title: "Human heart (section)",
    parts: [
      "Aorta",
      "Pulmonary artery",
      "Pulmonary veins",
      "Superior vena cava",
      "Right atrium",
      "Tricuspid valve",
      "Right ventricle",
      "Inferior vena cava",
      "Left atrium",
      "Bicuspid valve",
      "Left ventricle",
      "Septum",
    ],
  },
  human_eye: {
    title: "Human eye (section)",
    parts: [
      "Cornea",
      "Iris",
      "Pupil",
      "Lens",
      "Ciliary muscle",
      "Retina",
      "Blind spot",
      "Optic nerve",
      "Vitreous humour",
    ],
  },
  flower: {
    title: "Flower (longitudinal section)",
    parts: ["Stigma", "Style", "Ovary", "Ovule", "Anther", "Filament", "Petal", "Sepal", "Receptacle"],
  },
  neuron: {
    title: "Neuron (nerve cell)",
    parts: ["Dendrite", "Cell body", "Nucleus", "Axon", "Myelin sheath", "Nerve ending"],
  },
  digestive_system: {
    title: "Human digestive system",
    parts: [
      "Mouth",
      "Oesophagus",
      "Liver",
      "Gall bladder",
      "Stomach",
      "Pancreas",
      "Small intestine",
      "Large intestine",
      "Appendix",
      "Rectum",
    ],
  },
  respiratory_system: {
    title: "Human respiratory system",
    parts: ["Nasal cavity", "Trachea", "Bronchus", "Bronchioles", "Alveoli", "Lung", "Diaphragm"],
  },
  test_tube_gas: {
    title: "Gas passed through lime water",
    parts: ["Test tube", "Reactants", "Cork", "Delivery tube", "Lime water", "Stand"],
  },
  heating_setup: {
    title: "Heating a liquid in a beaker",
    parts: ["Thermometer", "Beaker", "Water", "Wire gauze", "Tripod stand", "Burner", "Flame"],
  },
};

export const MAPS: Record<string, string> = {
  india: "Outline map of India",
  maharashtra: "Outline map of Maharashtra",
  world: "Outline map of the world",
  brazil: "Outline map of Brazil",
};

const KINDS: FigureKind[] = [
  "geometry",
  "graph",
  "chart",
  "numberline",
  "table",
  "circuit",
  "ray",
  "diagram",
  "map",
  "image",
];

/** A copy of the writer's (or the page's) value with only plain data: short strings, finite numbers, small lists. */
function plain(v: unknown, depth = 0): unknown {
  if (depth > 5) return undefined;
  if (typeof v === "string") return v.slice(0, 200);
  if (typeof v === "number") return Number.isFinite(v) ? Math.round(v * 1000) / 1000 : undefined;
  if (typeof v === "boolean" || v === null) return v;
  if (Array.isArray(v)) return v.slice(0, 40).map((x) => plain(x, depth + 1)).filter((x) => x !== undefined);
  if (typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>).slice(0, 30)) {
      if (!/^[A-Za-z_][A-Za-z0-9_]{0,30}$/.test(k)) continue;
      const c = plain(x, depth + 1);
      if (c !== undefined) out[k] = c;
    }
    return out;
  }
  return undefined;
}

/** A figure that can be drawn, or null. A teacher's picture must be in their own folder. */
export function cleanFigure(raw: unknown, ownerId?: string): Figure | null {
  if (!raw || typeof raw !== "object") return null;
  const f = plain(raw) as Record<string, unknown>;
  const kind = String(f.kind ?? "") as FigureKind;
  if (!KINDS.includes(kind)) return null;
  if (kind === "diagram" && !(String(f.name) in DIAGRAMS)) return null;
  if (kind === "map" && !(String(f.name) in MAPS)) return null;
  if (kind === "image") {
    const path = String(f.path ?? "");
    if (!/^figures\/[0-9A-Za-z_-]{1,40}\/[0-9a-z-]{8,64}\.(jpg|png|webp)$/.test(path)) return null;
    if (ownerId && !path.startsWith(`figures/${ownerId}/`)) return null;
    return { kind, path, caption: f.caption ? String(f.caption) : undefined };
  }
  return { ...f, kind } as Figure;
}

export function cleanParts(raw: unknown, total?: number): PaperPart[] {
  if (!Array.isArray(raw)) return [];
  const parts = raw.slice(0, 8).map((p, i) => {
    const r = (p ?? {}) as Record<string, unknown>;
    const m = Number(r.marks);
    return {
      id: String.fromCharCode(97 + i),
      question: String(r.question ?? "").slice(0, 2000).trim() || "(write this part)",
      marks: m > 0 && m <= 20 && (m * 2) % 1 === 0 ? m : 1,
    };
  });
  // Make the parts add up to the question's marks (the last part takes the difference).
  if (total && parts.length) {
    const sum = parts.reduce((a, p) => a + p.marks, 0);
    if (sum !== total) {
      const rest = total - (sum - parts[parts.length - 1].marks);
      if (rest > 0 && (rest * 2) % 1 === 0) parts[parts.length - 1].marks = rest;
      else {
        const each = Math.max(0.5, Math.floor((total / parts.length) * 2) / 2);
        parts.forEach((p) => (p.marks = each));
        parts[parts.length - 1].marks = Math.max(0.5, total - each * (parts.length - 1));
      }
    }
  }
  return parts;
}

const list = (v: unknown) => (Array.isArray(v) ? v.map(String).join(", ") : "");

/** The figure in words, for the answer key and the checker (they don't see the drawing). */
export function describeFigure(f: Figure | null | undefined): string {
  if (!f) return "";
  const g = f as Record<string, unknown>;
  switch (f.kind) {
    case "geometry": {
      const t = g.triangle as Record<string, unknown> | undefined;
      if (t) {
        const names = String(t.names ?? "ABC");
        const known = Object.entries(t).filter(([k]) => k !== "names" && k !== "show" && k !== "unknown_angles")
          .map(([k, v]) => (k.length === 1 ? `angle ${k} = ${v}°` : `${k} = ${v}${g.unit ? ` ${g.unit}` : ""}`));
        return `Figure: triangle ${names} with ${known.join(", ")}.`;
      }
      return `Figure: ${JSON.stringify(g)}`;
    }
    case "graph":
      return `Figure: graph of ${
        list((g.functions as { expr?: string; label?: string }[] | undefined)?.map((x) => x.label ?? x.expr ?? x))
      } for x from ${list(g.x)}${g.points ? `; points ${JSON.stringify(g.points)}` : ""}.`;
    case "chart":
      return `Figure: ${g.type ?? "bar"} chart of ${
        (g.categories as unknown[] ?? []).map((c, i) => `${c}: ${(g.values as unknown[] ?? [])[i]}`).join(", ")
      }${g.unit ? ` (${g.unit})` : ""}${g.y_label ? `; ${g.y_label}` : ""}.`;
    case "numberline":
      return `Figure: number line from ${g.from} to ${g.to}${g.points ? `; points ${JSON.stringify(g.points)}` : ""}${
        g.intervals ? `; shaded ${JSON.stringify(g.intervals)}` : ""
      }.`;
    case "table":
      return `Figure: table ${JSON.stringify([g.headers, ...(g.rows as unknown[] ?? [])])}.`;
    case "circuit":
      return `Figure: circuit with ${list(g.items ?? g.series)} in series${
        g.parallel ? `, and ${list(g.parallel)} in parallel` : ""
      }${g.voltmeter_across ? `; a voltmeter across ${g.voltmeter_across}` : ""}.`;
    case "ray":
      return `Figure: ray diagram, ${String(g.device ?? "").replace("_", " ")} of focal length ${g.f} cm, object ${
        g.h ??
          ""
      } cm tall at ${g.u} cm${g.show_image === false ? " (image not drawn)" : ""}.`;
    case "diagram": {
      const d = DIAGRAMS[String(g.name)];
      if (!d) return "";
      const mode = g.labels === "numbers"
        ? "parts numbered"
        : g.labels === "blank"
        ? "parts to be labelled"
        : "labelled";
      return `Figure: diagram of the ${d.title.toLowerCase()}, ${mode}: ${
        d.parts.map((p, i) => (g.labels === "names" || !g.labels ? p : `${i + 1} = ${p}`)).join(", ")
      }.`;
    }
    case "map":
      return `Figure: ${(MAPS[String(g.name)] ?? "outline map").toLowerCase()}.`;
    case "image":
      return `Figure: the teacher's own picture${f.caption ? ` (${f.caption})` : ""}.`;
  }
  return "";
}

/** What the writer needs to know to describe a figure (the shapes website/figures.js can draw). */
export const FIGURE_GUIDE = [
  'A question may have a "figure" when it needs one to be answered (geometry, a graph, data, a circuit, a lens or mirror, a diagram to label or identify, a map to mark). Describe it as JSON; Flairbary draws it exactly. Use only these kinds:',
  '- {"kind":"geometry","triangle":{"names":"ABC","AB":6,"BC":8,"B":60},"unit":"cm"} (any three measures that fix the triangle; a right angle as "B":90; "unknown_angles":[{"at":"C","label":"x"}]) or {"kind":"geometry","points":{"O":[0,0],"A":[-3,4]},"segments":[["O","A"]],"dashed":[],"circles":[{"center":"O","r":5}],"angles":[{"at":"B","from":"A","to":"C","label":"x"} or {"at":"M","from":"O","to":"B","right":true}],"lengths":[{"from":"O","to":"A","label":"5 cm"}]} with coordinates that match the measures.',
  '- {"kind":"graph","x":[-4,4],"y":[-3,9],"functions":[{"expr":"x^2-1","label":"y = x² − 1"}],"points":[{"at":[2,5],"label":"P(2, 5)"}]}',
  '- {"kind":"chart","type":"bar|pie|line|histogram","categories":["Mon","Tue"],"values":[12,18],"x_label":"Day","y_label":"Books sold","unit":"%"}',
  '- {"kind":"numberline","from":-5,"to":5,"step":1,"points":[{"at":-3,"label":"P"}],"intervals":[{"from":-1,"to":3,"closed_left":true,"closed_right":false}]}',
  '- {"kind":"table","headers":["Metal","Reaction"],"rows":[["Sodium","Violent"]]}',
  '- {"kind":"circuit","items":["battery:6 V","key","resistor:R1 = 4 Ω","ammeter","bulb"],"parallel":["resistor:R2 = 6 Ω","resistor:R3 = 3 Ω"],"voltmeter_across":"R1"} (parts: cell, battery, key, resistor, rheostat, bulb, ammeter, voltmeter, galvanometer)',
  '- {"kind":"ray","device":"convex_lens|concave_lens|concave_mirror|convex_mirror","f":10,"u":15,"h":3,"show_image":true} (set show_image false when students must draw or find the image)',
  `- {"kind":"diagram","name":"one of ${
    Object.keys(DIAGRAMS).join(", ")
  }","labels":"names|numbers|blank"} (numbers: students identify the numbered parts; blank: students write the labels)`,
  `- {"kind":"map","name":"one of ${Object.keys(MAPS).join(", ")}"} (an outline map; students mark places on it)`,
  'Add "caption":"Fig. 1" if useful. Put no figure on a question that does not need one. Never describe a figure in words inside the question instead of giving it.',
].join("\n");
