// Deleting a person's Flairbary profile, when they ask (website: Settings → Delete your profile; WhatsApp: "delete").
// The database does the work in one step (delete_profile in the 2026-12-19 migration); here we read what it will
// remove, run it, and then remove the photos from storage.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

export interface DeleteSummary {
  role: "parent" | "teacher" | "staff" | "other";
  children: number;
  students: number;
  papers: number;
  copies: number;
  staff: number;
  paid_plans: number; // their own paid plans still running (they end now, no refund past 7 days)
  paid_families: number; // other families' paid plans that depend on this class (blocks)
  principal: boolean;
  blocked: "paid_families" | "commissions" | null;
  deleted: boolean;
}

export interface ProfileDeleter {
  preview(contactId: string): Promise<DeleteSummary>;
  /** Deletes now, unless something blocks it (then nothing changes and `blocked` says why). */
  run(contactId: string): Promise<DeleteSummary>;
}

/** Why a profile can't be deleted yet, in words for the website. */
export const BLOCKED_TEXT: Record<string, string> = {
  paid_families:
    "Families in your class have paid plans running, so your class can't be deleted yet. Write to help@flairbary.in and we'll sort those plans out first.",
  commissions:
    "There are commission records for your class. Write to help@flairbary.in and we'll settle and close them first.",
};

export class SupabaseProfiles implements ProfileDeleter {
  constructor(private db: SupabaseClient) {}

  async preview(contactId: string): Promise<DeleteSummary> {
    const { data, error } = await this.db.rpc("delete_profile", { p_contact: contactId, p_dry: true });
    if (error) throw new Error(error.message);
    return data as DeleteSummary;
  }

  async run(contactId: string): Promise<DeleteSummary> {
    // Their Paper Maker pictures live under figures/<teacher id>/; read the ids before the rows go.
    const { data: ts } = await this.db.from("teachers").select("id").eq("contact_id", contactId);
    const { data, error } = await this.db.rpc("delete_profile", { p_contact: contactId, p_dry: false });
    if (error) throw new Error(error.message);
    const out = data as DeleteSummary & { paths?: string[] };
    if (out.deleted) {
      await this.removePhotos(out.paths ?? []);
      // A class owner's papers go with them. Staff papers move to the class owner, so staff pictures stay.
      if (out.role === "teacher") { for (const t of ts ?? []) await this.removeFigures(String(t.id)); }
    }
    return { ...out, deleted: Boolean(out.deleted) };
  }

  private async removeFigures(teacherId: string) {
    const folder = `figures/${teacherId}`;
    const { data, error } = await this.db.storage.from("copies").list(folder, { limit: 1000 });
    if (error) return console.error("profile delete: pictures not listed", error.message);
    await this.removePhotos((data ?? []).map((f) => `${folder}/${f.name}`));
  }

  /** Best effort: the rows are already gone, so a missed photo is only space (and the 30-day cleanup can't see it). */
  private async removePhotos(paths: string[]) {
    for (let i = 0; i < paths.length; i += 100) {
      const { error } = await this.db.storage.from("copies").remove(paths.slice(i, i + 100));
      if (error) console.error("profile delete: photos not removed", error.message);
    }
  }
}
