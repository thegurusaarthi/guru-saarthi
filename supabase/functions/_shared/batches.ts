// Tuition batches (18 Dec): a tuition class has one or more batches ("Std 8 Morning", "Std 9"), each with its own
// standard, roll list, papers, results, Planner and parents' join code. A teacher (or the class's staff) works on
// one batch at a time: teachers.current_batch_id, switched on the website or with "class <batch>" on WhatsApp.

import type { Repo } from "./repo.ts";
import type { Batch, Board, Teacher } from "./types.ts";

export const MAX_BATCHES = 30;

/** The class owner whose batches a tuition teacher works with (staff work with their owner's batches). */
export const ownerIdOf = (t: Teacher) => t.class_owner_id ?? t.id;

/**
 * A tuition teacher's batches and the current one. A class with no batch yet gets one per standard it teaches
 * (or one called "My class"); the teacher's current batch is set if missing.
 */
export async function ensureBatches(
  repo: Repo,
  teacher: Teacher,
): Promise<{ batches: Batch[]; current: Batch | null }> {
  if (teacher.institution_id) return { batches: [], current: null };
  const ownerId = ownerIdOf(teacher);
  let batches = await repo.listBatches(ownerId);
  if (!batches.length) {
    const owner = ownerId === teacher.id ? teacher : await repo.getTeacher(ownerId);
    const board = (owner?.boards?.[0] ?? null) as Board | null;
    const stds = owner?.standards?.length ? owner.standards : [null];
    for (const s of stds) {
      await repo.createBatch(ownerId, { name: s ? `Std ${s}` : "My class", standard: s, board });
    }
    batches = await repo.listBatches(ownerId);
    // Students and papers from before the class had batches: those of a standard go to its batch, the rest to the first.
    for (const b of batches) if (b.standard) await repo.adoptIntoBatch(ownerId, b.id, b.standard);
    await repo.adoptIntoBatch(ownerId, batches[0].id, null);
  }
  let current = batches.find((b) => b.id === teacher.current_batch_id) ?? null;
  if (!current && batches.length) {
    current = batches[0];
    await repo.updateTeacher(teacher.id, { current_batch_id: current.id });
    teacher.current_batch_id = current.id;
  }
  return { batches, current };
}

/** Cleans a batch's name and standard from the website form. */
export function cleanBatch(b: Record<string, unknown>): { name: string; standard: number | null } {
  const name = String(b.name ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
  const n = Number(b.standard);
  const standard = Number.isInteger(n) && n >= 1 && n <= 12 ? n : null;
  return { name: name || (standard ? `Std ${standard}` : ""), standard };
}
