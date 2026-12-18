// A small in-memory stand-in for the Supabase client (tables, filters, order, insert/update/upsert, storage), for
// tests and the local admin stand-in. It covers the query shapes the admin functions use; joins are ignored (rows
// come back whole).

type Row = Record<string, unknown>;
type Filter = (r: Row) => boolean;

const likeRe = (pattern: string, ci: boolean) =>
  new RegExp(
    `^${pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*").replace(/_/g, ".")}$`,
    ci ? "is" : "s",
  );

function cmp(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a === null || a === undefined) return 1;
  if (b === null || b === undefined) return -1;
  return String(a).localeCompare(String(b), undefined, { numeric: typeof a === "number" });
}

function parseValue(v: string): unknown {
  if (v === "null") return null;
  if (v === "true") return true;
  if (v === "false") return false;
  return v;
}

/** One condition of an or() string: "col.op.value". */
function orPart(part: string): Filter {
  const m = part.match(/^([a-z_0-9]+)\.(eq|neq|ilike|like|gt|gte|lt|lte|is)\.(.*)$/i);
  if (!m) throw new Error(`memory_db: or() part ${part}`);
  const [, col, op, raw] = m;
  const v = parseValue(raw);
  return OPS[op](col, v);
}

const OPS: Record<string, (c: string, v: unknown) => Filter> = {
  eq: (c, v) => (r) => r[c] === v || String(r[c]) === String(v),
  neq: (c, v) => (r) => !(r[c] === v || String(r[c]) === String(v)),
  gt: (c, v) => (r) => r[c] !== null && r[c] !== undefined && cmp(r[c], v) > 0,
  gte: (c, v) => (r) => r[c] !== null && r[c] !== undefined && cmp(r[c], v) >= 0,
  lt: (c, v) => (r) => r[c] !== null && r[c] !== undefined && cmp(r[c], v) < 0,
  lte: (c, v) => (r) => r[c] !== null && r[c] !== undefined && cmp(r[c], v) <= 0,
  is: (c, v) => (r) => (v === null ? r[c] === null || r[c] === undefined : r[c] === v),
  ilike: (c, v) => (r) => r[c] !== null && r[c] !== undefined && likeRe(String(v), true).test(String(r[c])),
  like: (c, v) => (r) => r[c] !== null && r[c] !== undefined && likeRe(String(v), false).test(String(r[c])),
};

class Query implements PromiseLike<{ data: unknown; error: { message: string } | null; count?: number | null }> {
  private op: "select" | "insert" | "update" | "upsert" | "delete" = "select";
  private cols = "*";
  private filters: Filter[] = [];
  private orders: { col: string; asc: boolean }[] = [];
  private lim: number | null = null;
  private from_: number | null = null;
  private one: "single" | "maybe" | null = null;
  private countMode = false;
  private head = false;
  private values: Row[] = [];
  private patch: Row = {};
  private conflict = "id";
  private returning = false;

  constructor(private db: MemDb, private table: string) {}

  select(cols = "*", opts: { count?: string; head?: boolean } = {}) {
    if (this.op === "select") {
      this.cols = cols;
      this.countMode = Boolean(opts.count);
      this.head = Boolean(opts.head);
    } else this.returning = true;
    return this;
  }
  insert(v: Row | Row[]) {
    this.op = "insert";
    this.values = Array.isArray(v) ? v : [v];
    return this;
  }
  upsert(v: Row | Row[], o: { onConflict?: string } = {}) {
    this.op = "upsert";
    this.values = Array.isArray(v) ? v : [v];
    this.conflict = o.onConflict ?? (this.db.keys[this.table] ?? "id");
    return this;
  }
  update(p: Row) {
    this.op = "update";
    this.patch = p;
    return this;
  }
  delete() {
    this.op = "delete";
    return this;
  }
  private add(op: string, c: string, v: unknown) {
    this.filters.push(OPS[op](c, v));
    return this;
  }
  eq(c: string, v: unknown) {
    return this.add("eq", c, v);
  }
  neq(c: string, v: unknown) {
    return this.add("neq", c, v);
  }
  gt(c: string, v: unknown) {
    return this.add("gt", c, v);
  }
  gte(c: string, v: unknown) {
    return this.add("gte", c, v);
  }
  lt(c: string, v: unknown) {
    return this.add("lt", c, v);
  }
  lte(c: string, v: unknown) {
    return this.add("lte", c, v);
  }
  is(c: string, v: unknown) {
    return this.add("is", c, v);
  }
  ilike(c: string, v: unknown) {
    return this.add("ilike", c, v);
  }
  like(c: string, v: unknown) {
    return this.add("like", c, v);
  }
  in(c: string, list: unknown[]) {
    this.filters.push((r) => list.some((v) => r[c] === v || String(r[c]) === String(v)));
    return this;
  }
  not(c: string, op: string, v: unknown) {
    const f = OPS[op](c, v);
    this.filters.push((r) => !f(r));
    return this;
  }
  or(expr: string) {
    const parts = expr.split(/,(?![^()]*\))/).map(orPart);
    this.filters.push((r) => parts.some((p) => p(r)));
    return this;
  }
  order(col: string, o: { ascending?: boolean } = {}) {
    this.orders.push({ col, asc: o.ascending !== false });
    return this;
  }
  limit(n: number) {
    this.lim = n;
    return this;
  }
  range(a: number, b: number) {
    this.from_ = a;
    this.lim = b - a + 1;
    return this;
  }
  single() {
    this.one = "single";
    return this;
  }
  maybeSingle() {
    this.one = "maybe";
    return this;
  }

  private pick(r: Row): Row {
    if (this.cols.trim() === "*" || this.cols.includes("(")) return structuredClone(r);
    const out: Row = {};
    for (const c of this.cols.split(",").map((x) => x.trim()).filter(Boolean)) out[c] = structuredClone(r[c]);
    return out;
  }

  private run() {
    const rows = this.db.table(this.table);
    const match = (r: Row) => this.filters.every((f) => f(r));
    let out: Row[] = [];
    if (this.op === "insert" || this.op === "upsert") {
      for (const v of this.values) {
        const keys = this.conflict.split(",").map((x) => x.trim());
        const found = this.op === "upsert" ? rows.find((r) => keys.every((k) => r[k] === v[k])) : undefined;
        if (found) {
          Object.assign(found, structuredClone(v));
          out.push(found);
        } else {
          const row = { ...this.db.defaults(this.table), ...structuredClone(v) };
          const pk = this.db.keys[this.table] ?? "id";
          if (rows.some((r) => r[pk] !== undefined && r[pk] === row[pk])) {
            return {
              data: null,
              error: { message: `duplicate key value violates unique constraint "${this.table}_pkey"` },
            };
          }
          rows.push(row);
          out.push(row);
        }
      }
      this.db.changed(this.table);
    } else if (this.op === "update") {
      out = rows.filter(match);
      for (const r of out) Object.assign(r, structuredClone(this.patch));
      this.db.changed(this.table);
    } else if (this.op === "delete") {
      out = rows.filter(match);
      this.db.tables[this.table] = rows.filter((r) => !match(r));
      this.db.changed(this.table);
    } else {
      out = rows.filter(match);
    }
    if (this.op === "select") {
      for (const o of [...this.orders].reverse()) {
        out = [...out].sort((a, b) => cmp(a[o.col], b[o.col]) * (o.asc ? 1 : -1));
      }
    }
    const count = out.length;
    if (this.from_ !== null) out = out.slice(this.from_);
    if (this.lim !== null) out = out.slice(0, this.lim);
    const shaped = out.map((r) => this.pick(r));
    if (this.op !== "select" && !this.returning) return { data: null, error: null, count: null };
    if (this.head) return { data: null, error: null, count };
    if (this.one) {
      if (shaped.length > 1) return { data: null, error: { message: "more than one row" } };
      if (!shaped.length && this.one === "single") return { data: null, error: { message: "no rows" } };
      return { data: shaped[0] ?? null, error: null, count: this.countMode ? count : null };
    }
    return { data: shaped, error: null, count: this.countMode ? count : null };
  }

  then<A, B>(
    ok?:
      | ((v: { data: unknown; error: { message: string } | null; count?: number | null }) => A | PromiseLike<A>)
      | null,
    bad?: ((e: unknown) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    try {
      return Promise.resolve(this.run()).then(ok, bad);
    } catch (e) {
      return Promise.reject(e).then(ok, bad);
    }
  }
}

/** A storage bucket in memory: files by path. */
class MemBucket {
  constructor(private db: MemDb, private name: string) {}
  private files() {
    return this.db.files[this.name] ??= new Map();
  }
  async upload(path: string, body: Uint8Array | Blob | string, o: { contentType?: string; upsert?: boolean } = {}) {
    if (this.files().has(path) && !o.upsert) return { data: null, error: { message: "The resource already exists" } };
    const bytes = typeof body === "string"
      ? new TextEncoder().encode(body)
      : body instanceof Uint8Array
      ? body
      : new Uint8Array(await body.arrayBuffer());
    this.files().set(path, { bytes, type: o.contentType ?? "application/octet-stream" });
    return { data: { path }, error: null };
  }
  async download(path: string) {
    const f = this.files().get(path);
    return f
      ? { data: new Blob([f.bytes as Uint8Array<ArrayBuffer>], { type: f.type }), error: null }
      : { data: null, error: { message: "not found" } };
  }
  async createSignedUploadUrl(path: string) {
    return { data: { signedUrl: `memory://${this.name}/${path}?upload`, path, token: "t" }, error: null };
  }
  async createSignedUrls(paths: string[]) {
    return { data: paths.map((p) => ({ path: p, signedUrl: `memory://${this.name}/${p}` })), error: null };
  }
  async createSignedUrl(path: string) {
    return { data: { signedUrl: `memory://${this.name}/${path}` }, error: null };
  }
  getPublicUrl(path: string) {
    return { data: { publicUrl: `memory://${this.name}/${path}` } };
  }
  async remove(paths: string[]) {
    for (const p of paths) this.files().delete(p);
    return { data: null, error: null };
  }
  async list(prefix = "") {
    return {
      data: [...this.files().keys()].filter((k) => k.startsWith(prefix)).map((k) => ({ name: k.slice(prefix.length) })),
      error: null,
    };
  }
}

export class MemDb {
  tables: Record<string, Row[]> = {};
  files: Record<string, Map<string, { bytes: Uint8Array; type: string }>> = {};
  /** Primary key column of tables whose key isn't "id". */
  keys: Record<string, string> = { app_settings: "key" };
  rpcs: Record<string, (args: Record<string, unknown>) => unknown> = {};
  /** Tables with a number id (bigserial). */
  serial = new Set(["admin_log", "site_releases", "message_log", "jobs"]);
  private seq = 0;
  /** Called after a table changes (for tests that watch). */
  onChange?: (table: string) => void;

  table(name: string) {
    return this.tables[name] ??= [];
  }
  defaults(table: string): Row {
    const n = ++this.seq;
    const now = new Date(Date.UTC(2026, 11, 18, 10, 0, n % 60)).toISOString();
    if (this.serial.has(table)) return { id: n, at: now };
    return { id: crypto.randomUUID(), created_at: now };
  }
  changed(t: string) {
    this.onChange?.(t);
  }
  from(name: string) {
    return new Query(this, name);
  }
  async rpc(name: string, args: Record<string, unknown> = {}) {
    const fn = this.rpcs[name];
    if (!fn) return { data: null, error: { message: `no function ${name}` } };
    try {
      return { data: await fn(args), error: null };
    } catch (e) {
      return { data: null, error: { message: (e as Error).message } };
    }
  }
  storage = { from: (bucket: string) => new MemBucket(this, bucket) };
}
