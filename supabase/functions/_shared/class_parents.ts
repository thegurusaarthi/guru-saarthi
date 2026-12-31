// Which students' parents are on Flairbary, for a class's teachers and a school's Principal or Head of Department:
// each student on the roll list with their parents' names, mobile numbers, when and how they joined (the class's
// parents' link, or an approved request). Only parents linked to that class's own students are shown.

export interface ParentRow {
  student_id: string;
  name: string | null;
  wa_id: string; // "9198…", or "web:9198…" for parents who joined on the website
  joined_at: string;
  joined_via: "link" | "request" | "own" | null;
}

export interface ClassParent {
  name: string | null;
  phone: string; // "+91 98192 48090"
  joined_at: string;
  via: "link" | "request" | null;
}

export interface ClassParents {
  students: { id: string; roll: string; name: string | null; parents: ClassParent[] }[];
  summary: {
    students: number;
    with_parent: number; // students with at least one parent on Flairbary
    parents: number;
    via_link: number; // parents who joined through the class's parents' link
    via_request: number; // parents Flairbary linked after checking their request
  };
}

/** "919819248090" or "web:919819248090" → "+91 98192 48090". */
export function phoneLabel(waId: string): string {
  const d = waId.replace(/^web:/, "").replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) return `+91 ${d.slice(2, 7)} ${d.slice(7)}`;
  return d ? `+${d}` : "";
}

export function classParents(
  roll: { id: string; roll_no: string; display_name: string | null }[],
  rows: ParentRow[],
): ClassParents {
  const by = new Map<string, ClassParent[]>();
  for (const r of rows) {
    const list = by.get(r.student_id) ?? [];
    // The same person on WhatsApp and the website is one parent.
    const phone = phoneLabel(r.wa_id);
    if (list.some((p) => p.phone === phone)) continue;
    list.push({ name: r.name, phone, joined_at: r.joined_at, via: r.joined_via === "own" ? null : r.joined_via });
    by.set(r.student_id, list);
  }
  const students = roll
    .map((s) => ({
      id: s.id,
      roll: s.roll_no,
      name: s.display_name,
      parents: (by.get(s.id) ?? []).sort((a, b) => a.joined_at.localeCompare(b.joined_at)),
    }))
    .sort((a, b) => a.roll.localeCompare(b.roll, undefined, { numeric: true }));
  const all = students.flatMap((s) => s.parents);
  return {
    students,
    summary: {
      students: students.length,
      with_parent: students.filter((s) => s.parents.length).length,
      parents: all.length,
      via_link: all.filter((p) => p.via === "link").length,
      via_request: all.filter((p) => p.via === "request").length,
    },
  };
}
