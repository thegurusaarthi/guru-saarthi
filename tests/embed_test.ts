// Joins in Supabase queries ("students(...)" inside a select) fail with PGRST201 when the two
// tables are linked by more than one foreign key, unless the query names the link
// ("students!parent_students_student_id_fkey(...)"). The in-memory stores used by the other
// tests never see this, so this test reads the migrations and every query string instead.
import { deepStrictEqual as assertEquals } from "node:assert/strict";

const MIG = new URL("../supabase/migrations/", import.meta.url);
const SRC = new URL("../supabase/functions/_shared/", import.meta.url);

/** "child->parent" => number of foreign keys, from every migration. */
async function links(): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const add = (from: string, to: string) => out.set(`${from}->${to}`, (out.get(`${from}->${to}`) ?? 0) + 1);
  const files = [...Deno.readDirSync(MIG)].map((e) => e.name).filter((n) => n.endsWith(".sql")).sort();
  for (const f of files) {
    const sql = (await Deno.readTextFile(new URL(f, MIG))).replace(/--[^\n]*/g, "");
    for (const m of sql.matchAll(/create table if not exists (\w+)\s*\(([\s\S]*?)\n\);/gi)) {
      for (const r of m[2].matchAll(/references (\w+)\s*\(/gi)) add(m[1], r[1]);
    }
    for (const m of sql.matchAll(/alter table (\w+)\s+add column if not exists \w+ [^;]*?references (\w+)\s*\(/gi)) {
      add(m[1], m[2]);
    }
  }
  return out;
}

Deno.test("every join across tables with more than one link names its link", async () => {
  const l = await links();
  const ambiguous = new Set([...l].filter(([, n]) => n > 1).map(([k]) => k));
  // Sanity: the migrations really do have such pairs, so the scan is working.
  assertEquals(ambiguous.has("parent_students->students"), true);
  const bad: string[] = [];
  for (const e of Deno.readDirSync(SRC)) {
    if (!e.name.endsWith(".ts")) continue;
    const code = await Deno.readTextFile(new URL(e.name, SRC));
    for (const m of code.matchAll(/from\("(\w+)"\)\s*\.select\(\s*"([^"]+)"/g)) {
      const [, table, sel] = m;
      // Joins written as name(...) or alias:name(...), without a "!" hint.
      for (const j of sel.matchAll(/(?:^|[\s,(:])(\w+)\(/g)) {
        const other = j[1];
        if (ambiguous.has(`${table}->${other}`) || ambiguous.has(`${other}->${table}`)) {
          bad.push(`${e.name}: from ${table} joins ${other}(...) without naming the link`);
        }
      }
    }
  }
  assertEquals(bad, []);
});
