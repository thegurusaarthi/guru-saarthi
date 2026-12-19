// Figures for question papers, drawn exactly from a short description (no picture generator, no cost).
// Used by Paper Maker in the browser (import("/figures.js")) and by the tests in Deno.
//   figureHTML(fig, {url}) → HTML for one figure (an <svg>, a <table> or an <img>), with its caption.
// Kinds: geometry, graph, chart, numberline, table, circuit, ray, diagram (the library), map, image (teacher's own).
// A figure that can't be drawn shows a short note instead of breaking the paper.

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const r2 = (v) => Math.round(v * 100) / 100;
const FONT = 'font-family="Arial, Helvetica, sans-serif"';
const svg = (w, h, body, label, x0 = 0) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${r2(x0)} 0 ${r2(w)} ${r2(h)}" width="${r2(w)}" height="${r2(h)}" role="img" aria-label="${esc(label)}" ${FONT} font-size="14" style="max-width:100%;height:auto">${body}</svg>`;
const text = (x, y, s, o = {}) =>
  `<text x="${r2(x)}" y="${r2(y)}" text-anchor="${o.anchor ?? "middle"}" dominant-baseline="${o.base ?? "middle"}"${o.halo ? ' paint-order="stroke" stroke="#fff" stroke-width="4" stroke-linejoin="round"' : ""}${o.size ? ` font-size="${o.size}"` : ""}${o.weight ? ` font-weight="${o.weight}"` : ""}${o.italic ? ' font-style="italic"' : ""}>${esc(s)}</text>`;
const line = (x1, y1, x2, y2, o = {}) =>
  `<line x1="${r2(x1)}" y1="${r2(y1)}" x2="${r2(x2)}" y2="${r2(y2)}" stroke="${o.color ?? "#000"}" stroke-width="${o.w ?? 1.5}"${o.dash ? ` stroke-dasharray="${o.dash}"` : ""}${o.cap ? ` stroke-linecap="${o.cap}"` : ""}/>`;
const ARROW = '<defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z"/></marker></defs>';

// ---------- geometry ----------

/** A triangle from its measures (any three that fix it: SSS, SAS, ASA/AAS, or a right angle and two sides). */
export function solveTriangle(t) {
  const n = String(t.names || "ABC").slice(0, 3).toUpperCase().padEnd(3, "X");
  const [A, B, C] = n.split("");
  const side = (p, q) => num(t[p + q] ?? t[q + p], NaN);
  let a = side(B, C), b = side(A, C), c = side(A, B); // a opposite A …
  let angA = num(t[A], NaN), angB = num(t[B], NaN), angC = num(t[C], NaN);
  const rad = (d) => (d * Math.PI) / 180, deg = (r) => (r * 180) / Math.PI;
  const known = (v) => Number.isFinite(v) && v > 0;
  // Two angles give the third.
  if ([angA, angB, angC].filter(known).length === 2) {
    if (!known(angA)) angA = 180 - angB - angC;
    else if (!known(angB)) angB = 180 - angA - angC;
    else angC = 180 - angA - angB;
  }
  // Fill sides with the sine rule (one side and all angles) or cosine rule (two sides and the angle between).
  if ([angA, angB, angC].every(known) && [a, b, c].some(known)) {
    const k = known(a) ? a / Math.sin(rad(angA)) : known(b) ? b / Math.sin(rad(angB)) : c / Math.sin(rad(angC));
    a = known(a) ? a : k * Math.sin(rad(angA));
    b = known(b) ? b : k * Math.sin(rad(angB));
    c = known(c) ? c : k * Math.sin(rad(angC));
  }
  if (!known(a) && known(b) && known(c) && known(angA)) a = Math.sqrt(b * b + c * c - 2 * b * c * Math.cos(rad(angA)));
  if (!known(b) && known(a) && known(c) && known(angB)) b = Math.sqrt(a * a + c * c - 2 * a * c * Math.cos(rad(angB)));
  if (!known(c) && known(a) && known(b) && known(angC)) c = Math.sqrt(a * a + b * b - 2 * a * b * Math.cos(rad(angC)));
  // Right angle with two sides (hypotenuse or legs).
  for (const [ang, opp, s1, s2] of [[angA, "a", "b", "c"], [angB, "b", "a", "c"], [angC, "c", "a", "b"]]) {
    if (ang === 90) {
      const v = { a, b, c };
      if (!known(v[opp]) && known(v[s1]) && known(v[s2])) v[opp] = Math.hypot(v[s1], v[s2]);
      if (known(v[opp]) && known(v[s1]) && !known(v[s2])) v[s2] = Math.sqrt(Math.max(0, v[opp] ** 2 - v[s1] ** 2));
      if (known(v[opp]) && known(v[s2]) && !known(v[s1])) v[s1] = Math.sqrt(Math.max(0, v[opp] ** 2 - v[s2] ** 2));
      ({ a, b, c } = v);
    }
  }
  if (![a, b, c].every(known) || a >= b + c || b >= a + c || c >= a + b) return null;
  // B at the origin, C on the x-axis, A above.
  const ax = (c * c + a * a - b * b) / (2 * a);
  const ay = Math.sqrt(Math.max(0, c * c - ax * ax));
  const angles = {
    [A]: deg(Math.acos((b * b + c * c - a * a) / (2 * b * c))),
    [B]: deg(Math.acos((a * a + c * c - b * b) / (2 * a * c))),
    [C]: deg(Math.acos((a * a + b * b - c * c) / (2 * a * b))),
  };
  return { points: { [B]: [0, 0], [C]: [a, 0], [A]: [ax, ay] }, sides: { a, b, c }, angles, names: [A, B, C] };
}

function geometry(f) {
  const pts = {};
  const segs = [], dashed = [], lengths = [], angles = [], rights = [];
  const unit = f.unit ? ` ${f.unit}` : "";
  if (f.triangle) {
    const t = solveTriangle(f.triangle);
    if (!t) throw new Error("These measures don't make a triangle.");
    Object.assign(pts, t.points);
    const [A, B, C] = t.names;
    segs.push([A, B], [B, C], [C, A]);
    const show = f.triangle.show !== "none";
    if (show) {
      for (const [p, q] of [[A, B], [B, C], [C, A]]) {
        const v = f.triangle[p + q] ?? f.triangle[q + p];
        if (v !== undefined && v !== null && v !== "") lengths.push({ from: p, to: q, label: `${v}${unit}` });
      }
      for (const [p, q, r] of [[A, B, C], [B, A, C], [C, A, B]]) {
        const v = f.triangle[p];
        if (v === 90) rights.push([q, p, r]);
        else if (v !== undefined && v !== null && v !== "") angles.push({ at: p, from: q, to: r, label: `${v}°` });
      }
    }
    for (const x of f.triangle.unknown_angles ?? []) {
      const [p, q, r] = x.at === A ? [A, B, C] : x.at === B ? [B, A, C] : [C, A, B];
      angles.push({ at: p, from: q, to: r, label: x.label ?? "x" });
    }
  }
  for (const [k, v] of Object.entries(f.points ?? {})) if (Array.isArray(v)) pts[String(k).slice(0, 3)] = [num(v[0]), num(v[1])];
  for (const s of f.segments ?? []) segs.push(s);
  for (const s of f.dashed ?? []) dashed.push(s);
  for (const l of f.lengths ?? []) lengths.push(l);
  for (const a of f.angles ?? []) (a.right ? rights.push([a.from, a.at, a.to]) : angles.push(a));
  const circles = (f.circles ?? []).map((c) => {
    const o = pts[c.center];
    const r = c.through && pts[c.through] ? Math.hypot(pts[c.through][0] - o[0], pts[c.through][1] - o[1]) : num(c.r, 1);
    return { o, r, label: c.label };
  }).filter((c) => c.o);
  // Fit everything into the drawing.
  const xs = [], ys = [];
  for (const [x, y] of Object.values(pts)) xs.push(x), ys.push(y);
  for (const c of circles) xs.push(c.o[0] - c.r, c.o[0] + c.r), ys.push(c.o[1] - c.r, c.o[1] + c.r);
  if (!xs.length) throw new Error("No points to draw.");
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const span = Math.max(maxX - minX, maxY - minY, 1e-6);
  const S = 320 / span, pad = 42;
  const W = (maxX - minX) * S + 2 * pad, H = (maxY - minY) * S + 2 * pad;
  const P = (p) => [(p[0] - minX) * S + pad, H - ((p[1] - minY) * S + pad)];
  const at = (name) => (pts[name] ? P(pts[name]) : null);
  const cx = Object.values(pts).reduce((a, p) => a + p[0], 0) / Object.keys(pts).length;
  const cy = Object.values(pts).reduce((a, p) => a + p[1], 0) / Object.keys(pts).length;
  const centre = P([cx, cy]);
  let body = "";
  for (const c of circles) {
    const [x, y] = P(c.o);
    body += `<circle cx="${r2(x)}" cy="${r2(y)}" r="${r2(c.r * S)}" fill="none" stroke="#000" stroke-width="1.5"/>`;
  }
  for (const [p, q] of segs) if (at(p) && at(q)) body += line(...at(p), ...at(q));
  for (const [p, q] of dashed) if (at(p) && at(q)) body += line(...at(p), ...at(q), { dash: "5 4", w: 1.2 });
  for (const [p, q, r] of rights) {
    const [o, a, b] = [at(q), at(p), at(r)];
    if (!o || !a || !b) continue;
    const u = (v) => { const d = Math.hypot(v[0], v[1]) || 1; return [v[0] / d * 12, v[1] / d * 12]; };
    const ua = u([a[0] - o[0], a[1] - o[1]]), ub = u([b[0] - o[0], b[1] - o[1]]);
    body += `<path d="M${r2(o[0] + ua[0])},${r2(o[1] + ua[1])} L${r2(o[0] + ua[0] + ub[0])},${r2(o[1] + ua[1] + ub[1])} L${r2(o[0] + ub[0])},${r2(o[1] + ub[1])}" fill="none" stroke="#000" stroke-width="1.2"/>`;
  }
  for (const a of angles) {
    const [o, p, q] = [at(a.at), at(a.from), at(a.to)];
    if (!o || !p || !q) continue;
    let t1 = Math.atan2(p[1] - o[1], p[0] - o[0]), t2 = Math.atan2(q[1] - o[1], q[0] - o[0]);
    let d = t2 - t1;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    const rr = 22;
    const e = [o[0] + rr * Math.cos(t1 + d), o[1] + rr * Math.sin(t1 + d)];
    const s = [o[0] + rr * Math.cos(t1), o[1] + rr * Math.sin(t1)];
    body += `<path d="M${r2(s[0])},${r2(s[1])} A${rr},${rr} 0 0 ${d > 0 ? 1 : 0} ${r2(e[0])},${r2(e[1])}" fill="none" stroke="#000" stroke-width="1.1"/>`;
    const mid = t1 + d / 2;
    body += text(o[0] + 38 * Math.cos(mid), o[1] + 38 * Math.sin(mid), a.label ?? "", { size: 13 });
  }
  for (const l of lengths) {
    const [p, q] = [at(l.from), at(l.to)];
    if (!p || !q) continue;
    const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    // Outward from the figure's middle.
    let nx = -(q[1] - p[1]), ny = q[0] - p[0];
    const d = Math.hypot(nx, ny) || 1;
    nx /= d, ny /= d;
    if ((m[0] - centre[0]) * nx + (m[1] - centre[1]) * ny < 0) nx = -nx, ny = -ny;
    body += text(m[0] + nx * 16, m[1] + ny * 16, l.label ?? "", { size: 13 });
  }
  for (const c of circles) if (c.label) body += text(P(c.o)[0], P(c.o)[1] - c.r * S - 10, c.label, { size: 13 });
  for (const [name] of Object.entries(pts)) {
    const [x, y] = at(name);
    let dx = x - centre[0], dy = y - centre[1];
    const d = Math.hypot(dx, dy) || 1;
    dx /= d, dy /= d;
    body += `<circle cx="${r2(x)}" cy="${r2(y)}" r="2.2"/>` + text(x + dx * 16, y + dy * 16, name, { weight: 600 });
  }
  return svg(W, H, body, "Geometry figure");
}

// ---------- graphs of equations ----------

/** A small, safe expression reader for graphs: numbers, x, + - * / ^, brackets, sin cos tan sqrt abs log ln exp, pi, e. */
export function parseExpr(src) {
  const s = String(src).toLowerCase().replace(/\s+/g, "").replace(/π/g, "pi").replace(/²/g, "^2").replace(/³/g, "^3").replace(/[×·]/g, "*").replace(/÷/g, "/").replace(/−/g, "-")
    .replace(/^y=/, "");
  let i = 0;
  const peek = () => s[i];
  const FN = { sin: Math.sin, cos: Math.cos, tan: Math.tan, sqrt: Math.sqrt, abs: Math.abs, log: Math.log10, ln: Math.log, exp: Math.exp };
  function primary() {
    if (peek() === "(") {
      i++;
      const v = expr();
      if (peek() !== ")") throw new Error("bracket");
      i++;
      return v;
    }
    const m = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i));
    if (m) {
      i += m[0].length;
      const v = Number(m[0]);
      return () => v;
    }
    const w = /^[a-z]+/.exec(s.slice(i));
    if (w) {
      const word = w[0];
      if (word === "x") return i++, (x) => x;
      if (word === "pi") return i += 2, () => Math.PI;
      if (word === "e") return i++, () => Math.E;
      for (const name of Object.keys(FN)) {
        if (word.startsWith(name)) {
          i += name.length;
          const arg = factor();
          return (x) => FN[name](arg(x));
        }
      }
      if (word.startsWith("x")) return i++, (x) => x; // "xx" etc. handled by implicit products
    }
    throw new Error(`can't read "${s.slice(i, i + 6)}"`);
  }
  function power() {
    const b = primary();
    if (peek() === "^") {
      i++;
      const e = factor();
      return (x) => Math.pow(b(x), e(x));
    }
    return b;
  }
  function factor() {
    if (peek() === "-") {
      i++;
      const v = factor();
      return (x) => -v(x);
    }
    if (peek() === "+") return i++, factor();
    return power();
  }
  function term() {
    let v = factor();
    for (;;) {
      const c = peek();
      if (c === "*" || c === "/") {
        i++;
        const r = factor(), l = v;
        v = c === "*" ? (x) => l(x) * r(x) : (x) => l(x) / r(x);
      } else if (c && /[0-9a-z.(]/.test(c)) {
        const r = factor(), l = v; // implicit product: 2x, 3(x+1), x sin(x)
        v = (x) => l(x) * r(x);
      } else return v;
    }
  }
  function expr() {
    let v = term();
    for (;;) {
      const c = peek();
      if (c !== "+" && c !== "-") return v;
      i++;
      const r = term(), l = v;
      v = c === "+" ? (x) => l(x) + r(x) : (x) => l(x) - r(x);
    }
  }
  const f = expr();
  if (i < s.length) throw new Error(`can't read "${s.slice(i, i + 6)}"`);
  return f;
}

function niceStep(span) {
  const raw = span / 10, p = Math.pow(10, Math.floor(Math.log10(raw)));
  return [1, 2, 5, 10].map((k) => k * p).find((s) => s >= raw) ?? p * 10;
}

function graph(f) {
  const [x0, x1] = (f.x ?? [-5, 5]).map(Number), [y0, y1] = (f.y ?? [-5, 5]).map(Number);
  if (!(x1 > x0 && y1 > y0)) throw new Error("Bad graph range.");
  const W = 420, H = Math.round(Math.min(480, Math.max(240, 420 * (y1 - y0) / (x1 - x0)))), pad = 30;
  const X = (x) => pad + (x - x0) / (x1 - x0) * (W - 2 * pad), Y = (y) => H - pad - (y - y0) / (y1 - y0) * (H - 2 * pad);
  const sx = num(f.x_step, niceStep(x1 - x0)), sy = num(f.y_step, niceStep(y1 - y0));
  let body = ARROW;
  if (f.grid !== false) {
    for (let x = Math.ceil(x0 / sx) * sx; x <= x1 + 1e-9; x += sx) body += line(X(x), Y(y0), X(x), Y(y1), { color: "#d6d6d6", w: 0.7 });
    for (let y = Math.ceil(y0 / sy) * sy; y <= y1 + 1e-9; y += sy) body += line(X(x0), Y(y), X(x1), Y(y), { color: "#d6d6d6", w: 0.7 });
  }
  const ax = Math.min(Math.max(0, y0), y1), ay = Math.min(Math.max(0, x0), x1);
  body += `<line x1="${r2(X(x0))}" y1="${r2(Y(ax))}" x2="${r2(X(x1) + 8)}" y2="${r2(Y(ax))}" stroke="#000" stroke-width="1.3" marker-end="url(#ah)"/>`;
  body += `<line x1="${r2(X(ay))}" y1="${r2(Y(y0))}" x2="${r2(X(ay))}" y2="${r2(Y(y1) - 8)}" stroke="#000" stroke-width="1.3" marker-end="url(#ah)"/>`;
  body += text(X(x1) + 10, Y(ax) + 14, f.x_label ?? "X", { size: 13, italic: true }) + text(X(ay) - 12, Y(y1) - 8, f.y_label ?? "Y", { size: 13, italic: true });
  for (let x = Math.ceil(x0 / sx) * sx; x <= x1 + 1e-9; x += sx) {
    if (Math.abs(x) < 1e-9) continue;
    body += line(X(x), Y(ax) - 3, X(x), Y(ax) + 3, { w: 1 }) + text(X(x), Y(ax) + 13, r2(x), { size: 11 });
  }
  for (let y = Math.ceil(y0 / sy) * sy; y <= y1 + 1e-9; y += sy) {
    if (Math.abs(y) < 1e-9) continue;
    body += line(X(ay) - 3, Y(y), X(ay) + 3, Y(y), { w: 1 }) + text(X(ay) - 6, Y(y), r2(y), { size: 11, anchor: "end" });
  }
  body += text(X(ay) - 8, Y(ax) + 12, "O", { size: 11 });
  const dashes = ["", "6 4", "2 3"];
  (f.functions ?? []).slice(0, 4).forEach((fn, k) => {
    const g = parseExpr(fn.expr ?? fn);
    let d = "", pen = false;
    for (let j = 0; j <= 300; j++) {
      const x = x0 + (x1 - x0) * j / 300, y = g(x);
      if (!Number.isFinite(y) || y < y0 - (y1 - y0) || y > y1 + (y1 - y0)) { pen = false; continue; }
      const yc = Math.min(Math.max(y, y0), y1);
      d += `${pen ? "L" : "M"}${r2(X(x))},${r2(Y(yc))}`;
      pen = y >= y0 && y <= y1;
    }
    body += `<path d="${d}" fill="none" stroke="#000" stroke-width="1.8"${dashes[k % 3] ? ` stroke-dasharray="${dashes[k % 3]}"` : ""}/>`;
    if (fn.label) {
      // Label near the right end, inside the picture.
      for (let j = 285; j > 0; j -= 15) {
        const x = x0 + (x1 - x0) * j / 300, y = g(x);
        if (Number.isFinite(y) && y > y0 && y < y1) { body += text(X(x) - 4, Y(y) - 12, fn.label, { size: 12, anchor: "end", italic: true, halo: true }); break; }
      }
    }
  });
  for (const v of f.vertical ?? []) body += line(X(num(v.x ?? v)), Y(y0), X(num(v.x ?? v)), Y(y1), { w: 1.6 }) + (v.label ? text(X(num(v.x)) + 4, Y(y1) + 10, v.label, { size: 12, anchor: "start", italic: true }) : "");
  for (const p of f.points ?? []) {
    const [px, py] = (p.at ?? p).map(Number);
    body += `<circle cx="${r2(X(px))}" cy="${r2(Y(py))}" r="3.2"/>` + (p.label ? text(X(px) + 6, Y(py) - 10, p.label, { size: 12, anchor: "start", halo: true }) : "");
  }
  return svg(W, H, body, "Graph");
}

// ---------- charts ----------

function chart(f) {
  const cats = (f.categories ?? []).slice(0, 14).map(String), vals = (f.values ?? []).slice(0, 14).map(Number);
  if (!cats.length || cats.length !== vals.length || vals.some((v) => !Number.isFinite(v))) throw new Error("Chart needs a value for each category.");
  const type = ["bar", "pie", "line", "histogram"].includes(f.type) ? f.type : "bar";
  let body = ARROW;
  if (type === "pie") {
    const W = 460, H = 300, cx = 150, cy = 150, R = 118, tot = vals.reduce((a, v) => a + v, 0) || 1;
    let a0 = -Math.PI / 2;
    const fills = ["#fff", "#d9d9d9", "#8c8c8c", "#bfbfbf", "#f2f2f2", "#595959", "#a6a6a6", "#e6e6e6"];
    vals.forEach((v, k) => {
      const a1 = a0 + v / tot * 2 * Math.PI;
      const big = a1 - a0 > Math.PI ? 1 : 0;
      body += `<path d="M${cx},${cy} L${r2(cx + R * Math.cos(a0))},${r2(cy + R * Math.sin(a0))} A${R},${R} 0 ${big} 1 ${r2(cx + R * Math.cos(a1))},${r2(cy + R * Math.sin(a1))} Z" fill="${fills[k % fills.length]}" stroke="#000" stroke-width="1.2"/>`;
      const m = (a0 + a1) / 2;
      body += text(cx + R * 0.62 * Math.cos(m), cy + R * 0.62 * Math.sin(m), `${k + 1}`, { size: 12, weight: 600 });
      body += `<rect x="300" y="${36 + k * 24}" width="14" height="14" fill="${fills[k % fills.length]}" stroke="#000"/>` + text(322, 43 + k * 24, `${k + 1}. ${cats[k]}${f.show_values === false ? "" : ` (${vals[k]}${f.unit ?? ""})`}`, { size: 12, anchor: "start" });
      a0 = a1;
    });
    return svg(W, Math.max(H, 60 + cats.length * 24), body, "Pie chart");
  }
  const W = Math.max(380, 70 + cats.length * 54), H = 300, l = 54, b = 50, t = 20, rr = 14;
  const max = Math.max(...vals, 0), step = num(f.y_step, niceStep(max || 1)), top = Math.ceil((max || 1) / step) * step;
  const Y = (v) => H - b - v / top * (H - b - t), cw = (W - l - rr) / cats.length;
  for (let v = 0; v <= top + 1e-9; v += step) body += line(l, Y(v), W - rr, Y(v), { color: "#ddd", w: 0.7 }) + text(l - 6, Y(v), r2(v), { size: 11, anchor: "end" });
  body += line(l, H - b, W - rr + 6, H - b, { w: 1.3 }) + `<line x1="${l}" y1="${H - b}" x2="${l}" y2="${t - 6}" stroke="#000" stroke-width="1.3" marker-end="url(#ah)"/>`;
  if (type === "line") {
    const pts = vals.map((v, k) => [l + cw * (k + 0.5), Y(v)]);
    body += `<polyline points="${pts.map((p) => p.map(r2).join(",")).join(" ")}" fill="none" stroke="#000" stroke-width="1.8"/>`;
    pts.forEach((p) => (body += `<circle cx="${r2(p[0])}" cy="${r2(p[1])}" r="3.5"/>`));
  } else {
    const gap = type === "histogram" ? 0 : cw * 0.28;
    vals.forEach((v, k) => (body += `<rect x="${r2(l + cw * k + gap / 2)}" y="${r2(Y(v))}" width="${r2(cw - gap)}" height="${r2(H - b - Y(v))}" fill="#bfbfbf" stroke="#000" stroke-width="1.1"/>`));
  }
  if (f.show_values !== false) vals.forEach((v, k) => (body += text(l + cw * (k + 0.5), Y(v) - 9, v, { size: 11 })));
  cats.forEach((c, k) => (body += text(l + cw * (k + 0.5), H - b + 14, c.length > 12 ? c.slice(0, 11) + "…" : c, { size: 11 })));
  if (f.x_label) body += text((l + W) / 2, H - 12, f.x_label, { size: 12, italic: true });
  if (f.y_label) body += `<text x="14" y="${(t + H - b) / 2}" transform="rotate(-90 14 ${(t + H - b) / 2})" text-anchor="middle" font-size="12" font-style="italic">${esc(f.y_label)}</text>`;
  return svg(W, H, body, `${type} chart`);
}

// ---------- number line ----------

function numberline(f) {
  const from = num(f.from, -5), to = num(f.to, 5), step = num(f.step, 1);
  if (!(to > from) || step <= 0 || (to - from) / step > 40) throw new Error("Bad number line.");
  const W = 560, H = 100, pad = 30, X = (v) => pad + (v - from) / (to - from) * (W - 2 * pad), y = 56;
  let body = ARROW + `<line x1="${pad - 18}" y1="${y}" x2="${W - pad + 18}" y2="${y}" stroke="#000" stroke-width="1.5" marker-start="url(#ah)" marker-end="url(#ah)"/>`;
  for (let v = from; v <= to + 1e-9; v += step) body += line(X(v), y - 6, X(v), y + 6, { w: 1.2 }) + (f.labels === false ? "" : text(X(v), y + 20, r2(v), { size: 12 }));
  for (const iv of f.intervals ?? []) {
    const a = num(iv.from, from), b = num(iv.to, to);
    body += line(X(a), y - 14, X(b), y - 14, { w: 3 });
    for (const [v, closed] of [[a, iv.closed_left !== false], [b, iv.closed_right !== false]]) body += `<circle cx="${r2(X(v))}" cy="${y - 14}" r="4.5" fill="${closed ? "#000" : "#fff"}" stroke="#000" stroke-width="1.5"/>`;
  }
  for (const p of f.points ?? []) {
    const v = num(p.at ?? p);
    body += `<circle cx="${r2(X(v))}" cy="${y}" r="4.5"/>` + (p.label ? text(X(v), y - ((f.intervals ?? []).length ? 30 : 16), p.label, { size: 13, weight: 600, halo: true }) : "");
  }
  return svg(W, H, body, "Number line");
}

// ---------- table ----------

function table(f) {
  const head = (f.headers ?? []).slice(0, 10), rows = (f.rows ?? []).slice(0, 30);
  if (!head.length && !rows.length) throw new Error("Empty table.");
  return `<table class="fig-table">${head.length ? `<tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr>` : ""}${rows.map((r) => `<tr>${(Array.isArray(r) ? r : [r]).slice(0, 10).map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</table>`;
}

// ---------- electric circuits (symbols as in Indian school books) ----------

const PART = {
  cell: (w) => `<line x1="${-w / 2}" y1="0" x2="-4" y2="0" stroke="#000" stroke-width="1.5"/><line x1="-4" y1="-14" x2="-4" y2="14" stroke="#000" stroke-width="1.6"/><line x1="4" y1="-7" x2="4" y2="7" stroke="#000" stroke-width="3"/><line x1="4" y1="0" x2="${w / 2}" y2="0" stroke="#000" stroke-width="1.5"/>`,
  battery: (w) => `<line x1="${-w / 2}" y1="0" x2="-14" y2="0" stroke="#000" stroke-width="1.5"/>${[-14, 2].map((x) => `<line x1="${x}" y1="-14" x2="${x}" y2="14" stroke="#000" stroke-width="1.6"/><line x1="${x + 7}" y1="-7" x2="${x + 7}" y2="7" stroke="#000" stroke-width="3"/>`).join("")}<line x1="-7" y1="0" x2="2" y2="0" stroke="#000" stroke-width="1.5" stroke-dasharray="2 2"/><line x1="9" y1="0" x2="${w / 2}" y2="0" stroke="#000" stroke-width="1.5"/>`,
  resistor: (w) => `<path d="M${-w / 2},0 L-18,0 l3,-8 l6,16 l6,-16 l6,16 l6,-16 l6,16 l3,-8 L${w / 2},0" fill="none" stroke="#000" stroke-width="1.5"/>`,
  rheostat: (w) => `${PART.resistor(w)}<line x1="-20" y1="14" x2="20" y2="-14" stroke="#000" stroke-width="1.3" marker-end="url(#ah)"/>`,
  bulb: (w) => `<line x1="${-w / 2}" y1="0" x2="-12" y2="0" stroke="#000" stroke-width="1.5"/><circle r="12" fill="#fff" stroke="#000" stroke-width="1.5"/><line x1="-8.5" y1="-8.5" x2="8.5" y2="8.5" stroke="#000" stroke-width="1.3"/><line x1="-8.5" y1="8.5" x2="8.5" y2="-8.5" stroke="#000" stroke-width="1.3"/><line x1="12" y1="0" x2="${w / 2}" y2="0" stroke="#000" stroke-width="1.5"/>`,
  key: (w) => `<line x1="${-w / 2}" y1="0" x2="-12" y2="0" stroke="#000" stroke-width="1.5"/><circle cx="-12" r="2.5"/><circle cx="12" r="2.5"/><line x1="-12" y1="0" x2="11" y2="-12" stroke="#000" stroke-width="1.5"/><line x1="12" y1="0" x2="${w / 2}" y2="0" stroke="#000" stroke-width="1.5"/>`,
  meter: (letter) => (w) => `<line x1="${-w / 2}" y1="0" x2="-13" y2="0" stroke="#000" stroke-width="1.5"/><circle r="13" fill="#fff" stroke="#000" stroke-width="1.5"/><text y="1" text-anchor="middle" dominant-baseline="middle" font-size="14" font-weight="700">${letter}</text><line x1="13" y1="0" x2="${w / 2}" y2="0" stroke="#000" stroke-width="1.5"/>`,
  wire: (w) => `<line x1="${-w / 2}" y1="0" x2="${w / 2}" y2="0" stroke="#000" stroke-width="1.5"/>`,
};
PART.ammeter = PART.meter("A");
PART.voltmeter = PART.meter("V");
PART.galvanometer = PART.meter("G");
PART.switch = PART.key;

function partOf(s) {
  const [kind, ...rest] = String(s).split(":");
  const k = kind.trim().toLowerCase().replace(/s$/, "");
  return { draw: PART[k] ?? PART.resistor, label: rest.join(":").trim(), kind: k };
}

function circuit(f) {
  const items = (f.items ?? f.series ?? []).slice(0, 7).map(partOf);
  const par = (f.parallel ?? []).slice(0, 4).map(partOf);
  if (!items.length) throw new Error("Empty circuit.");
  // The source on the left edge, everything else along the top; a parallel group as rungs on the right.
  const src = items.findIndex((p) => p.kind === "cell" || p.kind === "battery");
  const left = src >= 0 ? items.splice(src, 1)[0] : null;
  const seg = 96, top = 50, gapR = par.length ? 140 : 0;
  const W = Math.max(2, items.length) * seg + 80 + gapR, H = Math.max(200, par.length * 64 + 90);
  const L = 40, R = W - 40 - gapR, B = H - 40;
  let body = ARROW;
  const place = (p, x, y, rot) => `<g transform="translate(${r2(x)},${r2(y)}) rotate(${rot})">${p.draw(seg)}</g>`;
  // top edge
  items.forEach((p, k) => {
    const x = L + seg * (k + 0.5) * ((R - L) / (seg * Math.max(1, items.length)));
    const w = (R - L) / Math.max(1, items.length);
    body += `<g transform="translate(${r2(x)},${top})">${p.draw(w)}</g>`;
    if (p.label) body += text(x, top - 24, p.label, { size: 12 });
  });
  // left edge: the source (or a wire)
  if (left) {
    body += place(left, L, (top + B) / 2, 90);
    body += line(L, top, L, (top + B) / 2 - seg / 2) + line(L, (top + B) / 2 + seg / 2, L, B);
    if (left.label) body += text(L + 26, (top + B) / 2, left.label, { size: 12, anchor: "start" });
  } else body += line(L, top, L, B);
  body += line(L, B, par.length ? R + gapR / 2 : R, B);
  if (par.length) {
    // Rungs between two rails on the right.
    const xa = R, xb = R + gapR, ys = par.map((_, k) => top + (B - top) * (k + 0.5) / par.length);
    body += line(xa, top, xa, ys.at(-1)) + line(xb, ys[0], xb, B) + line(R, top, xa, top);
    body += line(xb, B, R + gapR / 2, B);
    ys.forEach((y, k) => {
      body += `<g transform="translate(${r2((xa + xb) / 2)},${r2(y)})">${par[k].draw(gapR)}</g>`;
      if (par[k].label) body += text((xa + xb) / 2, y - 22, par[k].label, { size: 12 });
    });
    body += line(xa, ys[0], xa, top) + line(xb, ys.at(-1), xb, B);
  } else body += line(R, top, R, B);
  // A voltmeter across one of the top parts.
  if (f.voltmeter_across) {
    const k = items.findIndex((p) => p.label && p.label.toLowerCase().startsWith(String(f.voltmeter_across).toLowerCase()));
    if (k >= 0) {
      const w = (R - L) / items.length, x = L + w * (k + 0.5), y = top + 56;
      body += line(x - w / 2 + 8, top, x - w / 2 + 8, y) + line(x + w / 2 - 8, top, x + w / 2 - 8, y);
      body += `<g transform="translate(${r2(x)},${y})">${PART.voltmeter(w - 16)}</g>`;
    }
  }
  return svg(W, H, body, "Circuit diagram");
}

// ---------- lenses and mirrors (paraxial rays; the image from the lens or mirror formula) ----------

export function imageOf(device, f, u) {
  const mirror = device.endsWith("mirror");
  const conv = device === "convex_lens" || device === "concave_mirror";
  const us = -Math.abs(u); // New Cartesian: the object is on the left
  let fs;
  if (mirror) fs = conv ? -Math.abs(f) : Math.abs(f);
  else fs = conv ? Math.abs(f) : -Math.abs(f);
  const inv = mirror ? 1 / fs - 1 / us : 1 / fs + 1 / us;
  if (Math.abs(inv) < 1e-9) return { v: Infinity, m: Infinity, real: false, mirror };
  const v = 1 / inv;
  const m = mirror ? -v / us : v / us;
  const real = mirror ? v < 0 : v > 0;
  return { v, m, real, mirror };
}

function ray(f) {
  const device = ["convex_lens", "concave_lens", "concave_mirror", "convex_mirror"].includes(f.device) ? f.device : "convex_lens";
  const F = Math.abs(num(f.f, 10)), u = Math.abs(num(f.u, 2 * F)), h = Math.abs(num(f.h, F / 3)) || F / 3;
  const im = imageOf(device, F, u);
  const showImage = f.show_image !== false;
  const xs = [-u, -2 * F, 2 * F];
  if (Number.isFinite(im.v) && showImage) xs.push(Math.max(-5 * F, Math.min(5 * F, im.v)));
  if (im.mirror) xs.splice(2, 1, F);
  const minX = Math.min(...xs) - F * 0.35, maxX = Math.max(...xs) + F * 0.6;
  const hi = Number.isFinite(im.m) ? Math.min(Math.abs(im.m * h), 4 * h) : h;
  const maxY = Math.max(h, hi) * 1.35;
  const W = 600, S = (W - 40) / (maxX - minX), H = Math.max(200, 2 * maxY * S + 50);
  const X = (x) => 20 + (x - minX) * S, Y = (y) => H / 2 - y * S;
  let body = ARROW + line(X(minX), Y(0), X(maxX), Y(0), { w: 1 });
  // The lens or mirror.
  const ah = maxY * 0.95;
  if (!im.mirror) {
    const bulge = device === "convex_lens" ? 9 : -9;
    body += `<path d="M${X(0)},${r2(Y(ah))} Q${r2(X(0) + bulge * 1.6)},${r2(Y(0))} ${X(0)},${r2(Y(-ah))} Q${r2(X(0) - bulge * 1.6)},${r2(Y(0))} ${X(0)},${r2(Y(ah))} Z" fill="#f2f2f2" stroke="#000" stroke-width="1.4"/>`;
  } else {
    const k = device === "concave_mirror" ? 1 : -1; // concave: curves towards the object
    body += `<path d="M${r2(X(0) - k * 10)},${r2(Y(ah))} Q${r2(X(0) + k * 10)},${r2(Y(0))} ${r2(X(0) - k * 10)},${r2(Y(-ah))}" fill="none" stroke="#000" stroke-width="2"/>`;
    for (let y = -ah; y <= ah; y += ah / 6) {
      const t = (y + ah) / (2 * ah), xb = X(0) - k * 10 + (k * 20) * 2 * t * (1 - t);
      body += line(xb + 1, Y(y), xb + 9, Y(y) + 7, { w: 1 });
    }
  }
  // Marked points.
  const marks = im.mirror ? [[-F, "F"], [-2 * F, "C"], [0, "P"]] : [[-F, "F₁"], [F, "F₂"], [-2 * F, "2F₁"], [2 * F, "2F₂"], [0, "O"]];
  for (const [x, l] of marks) if (x >= minX && x <= maxX) body += line(X(x), Y(0) - 4, X(x), Y(0) + 4, { w: 1.2 }) + text(X(x) + (l === "O" || l === "P" ? 14 : 0), !im.mirror && x > 0 ? Y(0) - 8 : Y(0) + 16, l, { size: 12 });
  // Object.
  const draw = (x, y, dashed) => `<line x1="${r2(X(x))}" y1="${r2(Y(0))}" x2="${r2(X(x))}" y2="${r2(Y(y))}" stroke="#000" stroke-width="2.2"${dashed ? ' stroke-dasharray="5 3"' : ""} marker-end="url(#ah)"/>`;
  const clash = marks.some(([x]) => Math.abs(x + u) * S < 14);
  body += draw(-u, h) + text(X(-u), Y(h) - 12, "A", { size: 12 }) + text(X(-u), Y(0) + (clash ? 30 : 16), "B", { size: 12 });
  // Two rays from the top of the object: parallel to the axis, and through the centre (lens) or towards the pole (mirror).
  const top = [-u, h];
  const hits = [[0, h], [0, 0]];
  const img = Number.isFinite(im.v) ? [im.v, im.m * h] : null;
  for (const [hx, hy] of hits) {
    body += line(X(top[0]), Y(top[1]), X(hx), Y(hy), { w: 1.3 });
    let dx, dy;
    if (img) {
      dx = img[0] - hx, dy = img[1] - hy;
      if (!im.real) dx = -dx, dy = -dy; // away from a virtual image
    } else {
      // Object at the focus: rays leave parallel.
      dx = im.mirror ? -1 : 1, dy = hy === 0 ? (im.mirror ? h / u : -h / u) : 0;
    }
    const len = Math.hypot(dx, dy) || 1, reach = (maxX - minX) * 0.9;
    let ex = hx + dx / len * reach, ey = hy + dy / len * reach;
    // Stop at the edge of the drawing.
    const tx = dx > 0 ? (maxX - hx) / dx : dx < 0 ? (minX - hx) / dx : Infinity;
    const ty = dy > 0 ? (maxY - hy) / dy : dy < 0 ? (-maxY - hy) / dy : Infinity;
    const tt = Math.min(tx, ty);
    if (Number.isFinite(tt)) ex = hx + dx * tt, ey = hy + dy * tt;
    body += `<line x1="${r2(X(hx))}" y1="${r2(Y(hy))}" x2="${r2(X(ex))}" y2="${r2(Y(ey))}" stroke="#000" stroke-width="1.3"/>`;
    if (img && !im.real && showImage) body += line(X(hx), Y(hy), X(img[0]), Y(img[1]), { w: 1, dash: "4 3" });
  }
  if (img && showImage && img[0] >= minX && img[0] <= maxX) {
    body += draw(img[0], Math.max(-maxY, Math.min(maxY, img[1])), !im.real) + text(X(img[0]) + 12, Y(img[1]) + (img[1] > 0 ? -8 : 10), "A′", { size: 12 });
  }
  return svg(W, H, body, "Ray diagram");
}

// ---------- the diagram library (drawn by hand for Flairbary) ----------
// Each: a picture and its parts. Parts are labelled with names, with numbers (to identify), or left blank (to label).

const LIB = {};
export const LIBRARY = LIB;
const P = (d, o = {}) => `<path d="${d}" fill="${o.fill ?? "none"}" stroke="#000" stroke-width="${o.w ?? 1.6}"${o.dash ? ` stroke-dasharray="${o.dash}"` : ""} stroke-linejoin="round" stroke-linecap="round"/>`;
const C = (x, y, r, o = {}) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${o.fill ?? "none"}" stroke="#000" stroke-width="${o.w ?? 1.6}"/>`;
const E = (x, y, rx, ry, o = {}) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${o.fill ?? "none"}" stroke="#000" stroke-width="${o.w ?? 1.6}"${o.rot ? ` transform="rotate(${o.rot} ${x} ${y})"` : ""}/>`;

LIB.plant_cell = {
  title: "Plant cell",
  w: 520, h: 360, box: [90, 30, 290, 300],
  draw: () =>
    `<rect x="90" y="30" width="290" height="300" rx="14" fill="#fafafa" stroke="#000" stroke-width="4"/>` +
    `<rect x="100" y="40" width="270" height="280" rx="10" fill="none" stroke="#000" stroke-width="1.4"/>` +
    `<rect x="170" y="95" width="150" height="150" rx="40" fill="#fff" stroke="#000" stroke-width="1.4"/>` +
    C(140, 270, 26, { fill: "#e9e9e9" }) + C(140, 270, 9, { fill: "#888" }) +
    E(130, 90, 20, 11, { fill: "#cfcfcf", rot: -20 }) + E(330, 285, 20, 11, { fill: "#cfcfcf", rot: 15 }) + E(338, 70, 18, 10, { fill: "#cfcfcf", rot: 30 }) +
    E(130, 175, 14, 7, { rot: 70 }) + P("M120,172 q6,-4 10,0 q6,4 10,0") + E(250, 290, 14, 7, { rot: 10 }) +
    `<g fill="#555">${[[115, 220], [160, 60], [215, 290], [350, 160], [300, 60], [120, 130]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.2"/>`).join("")}</g>`,
  parts: [
    ["Cell wall", 92, 200, 30, 200],
    ["Cell membrane", 100, 300, 30, 330],
    ["Vacuole", 245, 170, 470, 170],
    ["Nucleus", 140, 270, 30, 260],
    ["Chloroplast", 338, 70, 470, 50],
    ["Mitochondrion", 130, 175, 30, 150],
    ["Cytoplasm", 215, 290, 470, 300],
  ],
};

LIB.animal_cell = {
  title: "Animal cell",
  w: 520, h: 340,
  draw: () =>
    P("M120,170 C110,90 190,40 260,50 C340,58 400,100 395,170 C390,245 330,300 250,295 C170,290 128,250 120,170 Z", { fill: "#fafafa", w: 2 }) +
    C(255, 170, 40, { fill: "#e9e9e9" }) + C(262, 165, 13, { fill: "#888" }) +
    E(175, 120, 17, 8, { rot: -30 }) + P("M162,124 q6,-6 12,-2 q6,4 12,-4") + E(330, 230, 17, 8, { rot: 20 }) +
    C(340, 120, 12) + C(185, 235, 9) +
    P("M300,95 q12,8 0,16 q-12,8 0,16 M312,95 q12,8 0,16 q-12,8 0,16") +
    `<g fill="#555">${[[150, 180], [220, 95], [210, 260], [370, 170], [300, 270]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.2"/>`).join("")}</g>`,
  parts: [
    ["Cell membrane", 128, 200, 30, 220],
    ["Nucleus", 245, 160, 470, 60],
    ["Nucleolus", 262, 165, 470, 110],
    ["Mitochondrion", 175, 120, 30, 100],
    ["Cytoplasm", 210, 260, 30, 290],
    ["Golgi apparatus", 306, 112, 470, 160],
    ["Vacuole", 340, 120, 470, 210],
  ],
};

// A tube for blood vessels: a thick outline with a pale inside.
const tube = (d, w = 16) => P(d, { w }) + `<path d="${d}" fill="none" stroke="#f7f7f7" stroke-width="${w - 4}" stroke-linecap="round" stroke-linejoin="round"/>`;

LIB.human_heart = {
  title: "Human heart (section)",
  w: 560, h: 440,
  draw: () =>
    // vessels behind the heart
    tube("M200,150 L200,40") + tube("M175,300 L175,420") +
    tube("M330,175 C330,110 300,70 255,70 C215,70 205,95 205,110", 18) + P("M262,62 l-6,-30 M240,66 l-14,-26", { w: 5 }) +
    tube("M268,210 C268,140 300,110 350,105 L440,98", 16) +
    tube("M395,170 L470,160") + tube("M398,200 L470,205") +
    // the heart: outer wall
    P("M180,170 C160,190 158,250 175,290 C200,350 250,390 310,415 C370,380 420,330 425,260 C430,210 415,165 385,150 C360,138 330,140 305,150 C280,140 245,135 215,145 C200,150 188,158 180,170 Z", { fill: "#fafafa", w: 2.4 }) +
    // right atrium, right ventricle (viewer's left), left atrium, left ventricle (thick wall)
    P("M190,175 C188,205 195,230 230,236 C262,240 282,228 284,200 C286,170 262,155 235,155 C210,155 194,160 190,175 Z", { fill: "#f0f0f0", w: 1.4 }) +
    P("M200,262 C205,300 235,345 285,378 C292,330 290,290 284,258 C255,250 222,250 200,262 Z", { fill: "#f0f0f0", w: 1.4 }) +
    P("M308,200 C306,170 330,158 355,160 C385,162 402,180 400,205 C398,226 380,236 355,236 C330,236 310,226 308,200 Z", { fill: "#f0f0f0", w: 1.4 }) +
    P("M314,262 C340,250 380,250 402,262 C405,310 370,355 318,382 C312,340 310,300 314,262 Z", { fill: "#f0f0f0", w: 1.4 }) +
    // septum
    P("M296,170 C300,240 300,320 304,400", { w: 7 }) +
    // valves between atria and ventricles
    P("M228,238 L238,256 M258,240 L250,258", { w: 2.2 }) + P("M340,238 L350,256 M372,238 L362,256", { w: 2.2 }),
  parts: [
    ["Aorta", 300, 80, 470, 40],
    ["Pulmonary artery", 360, 104, 470, 80],
    ["Pulmonary veins", 440, 202, 520, 230],
    ["Superior vena cava", 200, 80, 60, 60],
    ["Right atrium", 230, 195, 60, 170],
    ["Tricuspid valve", 244, 248, 60, 250],
    ["Right ventricle", 255, 315, 60, 320],
    ["Inferior vena cava", 175, 400, 60, 405],
    ["Left atrium", 360, 200, 520, 180],
    ["Bicuspid valve", 356, 248, 520, 270],
    ["Left ventricle", 360, 320, 520, 320],
    ["Septum", 302, 350, 520, 380],
  ],
};

LIB.human_eye = {
  title: "Human eye (section)",
  w: 560, h: 340,
  draw: () =>
    C(300, 170, 125, { fill: "#fafafa", w: 2.2 }) +
    P("M196,100 C170,130 168,210 196,240", { w: 1.4 }) +
    P("M188,95 C150,120 148,220 188,245", { w: 2.2 }) +
    E(198, 170, 16, 42, { fill: "#fff" }) +
    P("M203,118 L215,125 L215,140 M203,222 L215,215 L215,200", { w: 4 }) +
    P("M214,128 L214,212", { w: 1, dash: "3 3" }) +
    P("M420,145 C440,150 470,152 520,150 M420,195 C440,190 470,188 520,190", { w: 2 }) +
    P("M300,46 C360,48 410,90 424,145 M424,195 C410,250 360,292 300,294", { w: 1.2 }) +
    C(422, 170, 5, { fill: "#888" }),
  parts: [
    ["Cornea", 175, 150, 40, 120],
    ["Iris", 210, 132, 40, 70],
    ["Pupil", 200, 170, 40, 175],
    ["Lens", 198, 210, 40, 240],
    ["Ciliary muscle", 214, 218, 40, 290],
    ["Retina", 370, 70, 470, 40],
    ["Blind spot", 422, 175, 470, 240],
    ["Optic nerve", 500, 170, 520, 120],
    ["Vitreous humour", 320, 230, 470, 300],
  ],
};

LIB.flower = {
  title: "Flower (longitudinal section)",
  w: 560, h: 400,
  draw: () =>
    P("M280,390 L280,300", { w: 5 }) +
    P("M240,300 C240,270 320,270 320,300 C320,320 240,320 240,300 Z", { fill: "#eee" }) +
    // sepals
    P("M240,298 C210,300 190,285 185,260 C210,262 235,280 244,292") + P("M320,298 C350,300 370,285 375,260 C350,262 325,280 316,292") +
    // petals
    P("M245,288 C190,250 160,170 175,120 C215,150 250,220 260,280", { fill: "#fafafa" }) +
    P("M315,288 C370,250 400,170 385,120 C345,150 310,220 300,280", { fill: "#fafafa" }) +
    // ovary with ovules, style, stigma
    E(280, 270, 22, 26, { fill: "#fff" }) + C(272, 266, 4, { fill: "#999" }) + C(288, 274, 4, { fill: "#999" }) + C(280, 256, 4, { fill: "#999" }) +
    P("M280,244 L280,150", { w: 2.4 }) + E(280, 142, 14, 8, { fill: "#ddd" }) +
    // stamens: filament + anther
    P("M262,262 C250,220 238,190 232,170 M298,262 C310,220 322,190 328,170", { w: 1.6 }) +
    E(230, 162, 6, 11, { fill: "#999" }) + E(330, 162, 6, 11, { fill: "#999" }),
  parts: [
    ["Stigma", 280, 142, 470, 120],
    ["Style", 280, 200, 470, 175],
    ["Ovary", 296, 270, 470, 250],
    ["Ovule", 272, 266, 470, 300],
    ["Anther", 230, 162, 60, 140],
    ["Filament", 240, 200, 60, 195],
    ["Petal", 185, 160, 60, 90],
    ["Sepal", 195, 268, 60, 270],
    ["Receptacle", 300, 300, 470, 350],
  ],
};

LIB.neuron = {
  title: "Neuron (nerve cell)",
  w: 600, h: 260,
  draw: () =>
    P("M120,130 C110,100 130,80 160,85 C190,90 195,120 185,140 C175,165 130,165 120,130 Z", { fill: "#eee", w: 2 }) + C(152, 122, 12, { fill: "#888" }) +
    P("M125,100 l-30,-30 l-15,-5 M95,70 l-5,-20 M120,145 l-40,20 l-15,15 M80,165 l-25,0 M160,86 l5,-40 l15,-15 M165,46 l-10,-12 M175,150 l10,30 l-5,20") +
    P("M185,128 L470,128", { w: 3 }) +
    `${[230, 290, 350, 410].map((x) => `<rect x="${x - 22}" y="118" width="44" height="20" rx="10" fill="#fafafa" stroke="#000" stroke-width="1.4"/>`).join("")}` +
    P("M470,128 l30,-25 l20,-5 M470,128 l35,0 l20,8 M470,128 l30,25 l20,5") +
    C(522, 98, 5, { fill: "#888" }) + C(527, 136, 5, { fill: "#888" }) + C(522, 158, 5, { fill: "#888" }),
  parts: [
    ["Dendrite", 92, 70, 40, 30],
    ["Cell body", 175, 150, 120, 220],
    ["Nucleus", 152, 122, 230, 60],
    ["Axon", 318, 128, 320, 60],
    ["Myelin sheath", 350, 138, 380, 210],
    ["Nerve ending", 527, 136, 560, 220],
  ],
};

LIB.digestive_system = {
  title: "Human digestive system",
  w: 560, h: 500,
  draw: () =>
    P("M270,30 C250,30 240,55 255,65 C270,72 290,62 285,45 C282,35 278,30 270,30 Z", { fill: "#f2f2f2" }) +
    P("M270,68 L272,190", { w: 7 }) +
    // liver and gall bladder
    P("M170,190 C180,160 240,160 275,175 L285,205 C260,235 205,240 175,225 Z", { fill: "#e6e6e6" }) + E(225, 238, 11, 8, { fill: "#bbb" }) +
    // stomach
    P("M272,188 C300,170 345,175 350,205 C355,240 330,265 300,262 C285,260 280,250 290,240", { fill: "#f6f6f6", w: 2 }) +
    // pancreas
    P("M260,272 C285,262 330,265 350,275 C330,285 290,285 260,282 Z", { fill: "#ddd" }) +
    // large intestine frame
    P("M190,420 L190,300 C190,285 200,280 215,280 L345,280 C360,280 370,290 370,305 L370,420", { w: 11 }) +
    P("M190,420 L190,300 C190,285 200,280 215,280 L345,280 C360,280 370,290 370,305 L370,420", { w: 7 }).replace('stroke="#000"', 'stroke="#fff"') +
    // small intestine coils
    P("M215,310 C240,300 260,320 240,335 C220,350 250,365 275,350 C300,335 320,355 300,370 C280,385 310,400 335,385 C350,375 345,350 330,345 C305,338 300,315 325,305", { w: 2 }) +
    // rectum, anus, appendix
    P("M370,420 C370,440 320,445 290,450 L285,470", { w: 7 }) + P("M190,420 c-4,14 -2,22 8,26", { w: 3 }),
  parts: [
    ["Mouth", 268, 50, 60, 40],
    ["Oesophagus", 271, 120, 470, 110],
    ["Liver", 200, 200, 60, 170],
    ["Gall bladder", 225, 238, 60, 250],
    ["Stomach", 330, 215, 470, 190],
    ["Pancreas", 320, 277, 470, 260],
    ["Small intestine", 300, 360, 470, 350],
    ["Large intestine", 190, 360, 60, 350],
    ["Appendix", 196, 444, 60, 450],
    ["Rectum", 300, 448, 470, 450],
  ],
};

LIB.respiratory_system = {
  title: "Human respiratory system",
  w: 560, h: 460,
  draw: () =>
    P("M270,30 C255,30 248,48 258,58 L282,58 C292,48 285,30 270,30 Z", { fill: "#f2f2f2" }) +
    P("M262,60 L262,170 M278,60 L278,170", { w: 2 }) +
    `${[80, 100, 120, 140, 160].map((y) => `<line x1="262" y1="${y}" x2="278" y2="${y}" stroke="#000" stroke-width="1.2"/>`).join("")}` +
    P("M262,170 C240,190 220,200 205,215 M278,170 C300,190 320,200 335,215", { w: 4 }) +
    P("M205,215 l-20,25 M205,215 l-5,35 M205,215 l15,30 M335,215 l20,25 M335,215 l5,35 M335,215 l-15,30", { w: 1.6 }) +
    P("M250,120 C200,110 140,160 135,250 C130,330 160,380 200,370 C240,360 250,300 250,240 Z", { fill: "none", w: 2 }) +
    P("M290,120 C340,110 400,160 405,250 C410,330 380,380 340,370 C300,360 290,300 290,240 Z", { fill: "none", w: 2 }) +
    `${[[170, 300], [180, 320], [190, 300], [355, 300], [365, 320], [345, 320]].map(([x, y]) => C(x, y, 5, { fill: "#ccc", w: 1 })).join("")}` +
    P("M110,395 C180,360 360,360 430,395", { w: 3 }),
  parts: [
    ["Nasal cavity", 270, 40, 60, 40],
    ["Trachea", 270, 120, 470, 100],
    ["Bronchus", 312, 195, 470, 170],
    ["Bronchioles", 192, 245, 60, 220],
    ["Alveoli", 180, 320, 60, 320],
    ["Lung", 380, 280, 470, 280],
    ["Diaphragm", 270, 372, 470, 410],
  ],
};

LIB.test_tube_gas = {
  title: "Gas passed through lime water",
  w: 560, h: 360,
  draw: () =>
    // test tube with reactants, cork, delivery tube to a second tube of lime water
    P("M150,70 L150,250 C150,275 190,275 190,250 L190,70", { w: 2 }) + `<rect x="146" y="58" width="48" height="16" rx="3" fill="#999" stroke="#000"/>` +
    P("M152,200 L188,200", { w: 1.2 }) + P("M152,200 L152,250 C152,272 188,272 188,250 L188,200", { fill: "#e9e9e9", w: 0 }) +
    P("M170,58 L170,30 L380,30 L380,250", { w: 3 }) +
    P("M355,120 L355,280 C355,305 405,305 405,280 L405,120", { w: 2 }) +
    P("M357,200 L403,200", { w: 1.2 }) +
    `${[[372, 240], [388, 220], [378, 262]].map(([x, y]) => C(x, y, 4, { w: 1 })).join("")}` +
    // stand
    P("M100,330 L240,330 M120,330 L120,130 L150,130", { w: 3 }),
  parts: [
    ["Test tube", 150, 120, 50, 110],
    ["Reactants", 170, 235, 50, 250],
    ["Cork", 194, 66, 280, 80],
    ["Delivery tube", 300, 30, 470, 30],
    ["Lime water", 395, 250, 480, 250],
    ["Stand", 120, 260, 50, 310],
  ],
};

LIB.heating_setup = {
  title: "Heating a liquid in a beaker",
  w: 560, h: 380,
  draw: () =>
    P("M210,70 L210,190 C210,198 216,200 224,200 L316,200 C324,200 330,198 330,190 L330,70", { w: 2 }) + P("M205,70 L215,70 M325,70 L335,70", { w: 2 }) +
    P("M212,130 L328,130", { w: 1.2 }) + P("M212,130 L212,190 L328,190 L328,130", { fill: "#eee", w: 0 }) +
    P("M300,40 L300,175", { w: 2.5 }) + C(300, 178, 4, { fill: "#000" }) +
    P("M190,206 L350,206", { w: 3 }) + P("M195,210 L180,330 M345,210 L360,330 M270,210 L270,330", { w: 3 }) +
    `<rect x="200" y="203" width="140" height="6" fill="#bbb" stroke="#000" stroke-width="1"/>` +
    P("M245,330 L295,330 L285,300 L255,300 Z", { fill: "#ddd" }) + P("M265,300 L265,262 L275,262 L275,300", { w: 1.6 }) +
    P("M262,262 C258,248 270,236 270,226 C275,240 284,248 278,262 Z", { fill: "#f2f2f2" }),
  parts: [
    ["Thermometer", 300, 60, 470, 50],
    ["Beaker", 330, 100, 470, 100],
    ["Water", 260, 160, 60, 150],
    ["Wire gauze", 200, 206, 60, 206],
    ["Tripod stand", 180, 300, 60, 290],
    ["Burner", 270, 300, 470, 320],
    ["Flame", 270, 245, 470, 250],
  ],
};

function diagram(f) {
  const d = LIB[f.name];
  if (!d) throw new Error(`No diagram called "${f.name}".`);
  const mode = ["names", "numbers", "blank"].includes(f.labels) ? f.labels : "names";
  const only = Array.isArray(f.parts) && f.parts.length ? new Set(f.parts.map((p) => String(p).toLowerCase())) : null;
  let body = d.draw();
  let minX = 0, maxX = d.w;
  const width = (label) => mode === "blank" ? 96 : mode === "numbers" ? 18 : String(label).length * 7.2 + 6;
  d.parts.forEach(([name, x, y, lx, ly], k) => {
    if (only && !only.has(name.toLowerCase())) return;
    const left = lx < x;
    const end = lx + (left ? 6 : -6);
    body += line(x, y, end, ly, { w: 1 }) + `<circle cx="${x}" cy="${y}" r="2"/>`;
    const label = mode === "names" ? name : mode === "numbers" ? String(k + 1) : "";
    if (mode === "blank") body += line(end, ly, left ? end - 90 : end + 90, ly, { w: 1 });
    else body += text(lx + (left ? 2 : -2), ly, label, { anchor: left ? "end" : "start", size: 13, weight: mode === "numbers" ? 700 : 400 });
    if (left) minX = Math.min(minX, lx - width(label));
    else maxX = Math.max(maxX, lx + width(label));
  });
  return svg(maxX - minX + 8, d.h, body, d.title, minX - 4);
}

// ---------- outline maps (official outline of India: DataMeet / Survey of India; others: Natural Earth) ----------

export const MAPS = {
  india: { title: "Outline map of India", src: "/maps/india.svg", credit: "Outline: DataMeet, as per the Survey of India" },
  maharashtra: { title: "Outline map of Maharashtra", src: "/maps/maharashtra.svg", credit: "Outline: DataMeet" },
  world: { title: "Outline map of the world", src: "/maps/world.svg", credit: "Outline: Natural Earth (India's view)" },
  brazil: { title: "Outline map of Brazil", src: "/maps/brazil.svg", credit: "Outline: Natural Earth" },
};

// ---------- the one entry point ----------

const KINDS = { geometry, graph, chart, numberline, table, circuit, ray, diagram };

/** HTML for a figure with its caption. opts.url(path) gives a link for the teacher's own pictures. */
let drawn = 0;
export function figureHTML(fig, opts = {}) {
  if (!fig || typeof fig !== "object") return "";
  const cap = fig.caption ? `<figcaption>${esc(fig.caption)}</figcaption>` : "";
  try {
    if (fig.kind === "map") {
      const m = MAPS[fig.name] ?? MAPS.india;
      return `<figure class="fig fig-map"><img src="${esc((opts.base ?? "") + m.src)}" alt="${esc(m.title)}"><figcaption>${esc(fig.caption || m.title)} <small>(${esc(m.credit)})</small></figcaption></figure>`;
    }
    if (fig.kind === "image") {
      const src = opts.url ? opts.url(fig.path) : "";
      return src ? `<figure class="fig"><img src="${esc(src)}" alt="${esc(fig.caption || "Figure")}">${cap}</figure>` : `<p class="fig-note">(picture loading…)</p>`;
    }
    const draw = KINDS[fig.kind];
    if (!draw) throw new Error(`Unknown figure "${fig.kind}".`);
    // Each drawing gets its own arrow-head id: the same figure appears in the editor and the printed paper.
    const id = `ah${++drawn}`;
    return `<figure class="fig">${draw(fig).replaceAll('id="ah"', `id="${id}"`).replaceAll("url(#ah)", `url(#${id})`)}${cap}</figure>`;
  } catch (e) {
    return `<p class="fig-note">This figure couldn't be drawn (${esc(e.message)}). Change it or draw it by hand.</p>`;
  }
}

/** The library and maps, for the "add a figure" menu. */
export function catalogue() {
  return {
    diagrams: Object.entries(LIB).map(([name, d]) => ({ name, title: d.title, parts: d.parts.map((p) => p[0]) })),
    maps: Object.entries(MAPS).map(([name, m]) => ({ name, title: m.title })),
  };
}
