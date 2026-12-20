import { deepStrictEqual as assertEquals, ok as assert } from "node:assert";
import { PDFDocument } from "npm:pdf-lib@1.17.1";
import { archiveCopies, makePdf } from "../supabase/functions/_shared/archive.ts";
import { handleMessage } from "../supabase/functions/_shared/conversation.ts";
import {
  type DriveSettings,
  type DriveStore,
  finishConnect,
  GoogleDrive,
} from "../supabase/functions/_shared/drive.ts";
import { fileName, sameKey, signFileLink, verifyFileToken } from "../supabase/functions/_shared/files.ts";
import type { InMsg } from "../supabase/functions/_shared/types.ts";
import { MemoryAccounts } from "./memory_accounts.ts";
import { MemoryMedia, MemoryRepo } from "./memory_repo.ts";

const NOW = new Date("2026-12-13T10:00:00Z");

Deno.test("download links are signed, expire after 7 days and cannot be changed", async () => {
  const link = await signFileLink("k".repeat(40), "https://flairbary.in", "drive123", "Roll 12 Science.pdf", NOW);
  assert(link.startsWith("https://flairbary.in/files/"));
  const token = link.split("/files/")[1];
  assertEquals((await verifyFileToken("k".repeat(40), token, NOW))?.f, "drive123");
  assertEquals(await verifyFileToken("other-key", token, NOW), null);
  assertEquals(await verifyFileToken("k".repeat(40), token, new Date(NOW.getTime() + 8 * 864e5)), null);
  const [payload, sig] = token.split(".");
  const forged = btoa(JSON.stringify({ f: "someone-else", n: "x.pdf", e: 9e9 })).replace(/=+$/, "");
  assertEquals(await verifyFileToken("k".repeat(40), `${forged}.${sig}`, NOW), null);
  assertEquals(await verifyFileToken("k".repeat(40), `${payload}.`, NOW), null);
  assert(sameKey("abc", "abc") && !sameKey("abc", "abd") && !sameKey("", ""));
  assertEquals(
    fileName(["Roll 12", "Riya Patil", "Science", "2026-12-13"]),
    "Roll 12 Riya Patil Science 2026-12-13.pdf",
  );
  assertEquals(fileName(['Roll "1/2"', null]), "Roll 12.pdf");
});

// A tiny valid JPEG (1x1 px).
const JPEG = Uint8Array.from(
  atob(
    "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=",
  ),
  (c) => c.charCodeAt(0),
);

class FakeDrive implements DriveStore {
  files = new Map<string, { name: string; bytes: Uint8Array }>();
  on = true;
  async connected() {
    return this.on;
  }
  async upload(name: string, bytes: Uint8Array) {
    const id = `f${this.files.size + 1}`;
    this.files.set(id, { name, bytes });
    return id;
  }
  async remove(id: string) {
    this.files.delete(id);
  }
  async accessToken() {
    return { token: "t", expires_in: 3600 };
  }
}

Deno.test("after marking: paid students' copies go to Drive as one PDF, other photos are deleted", async () => {
  const pdf = await makePdf([{ bytes: JPEG, mime: "image/jpeg" }, { bytes: JPEG, mime: "image/jpeg" }]);
  assertEquals((await PDFDocument.load(pdf)).getPageCount(), 2);

  const drive = new FakeDrive();
  const removed: string[] = [];
  const updates = new Map<string, Record<string, unknown>>();
  const deps = {
    read: async () => ({ bytes: JPEG, mime: "image/jpeg" }),
    removeFiles: async (p: string[]) => void removed.push(...p),
    drive,
    nameOf: async (id: string) => `Roll ${id}.pdf`,
    update: async (id: string, patch: Record<string, unknown>) => void updates.set(id, patch),
  };
  const rows = [
    { id: "paid", page_paths: ["a.jpg", "b.jpg"], keep: true },
    { id: "free", page_paths: ["c.jpg"], keep: false },
  ];
  assertEquals(await archiveCopies(rows, deps, NOW), { kept: 1, deleted: 1, waiting: 0, failed: 0 });
  assertEquals(removed, ["a.jpg", "b.jpg", "c.jpg"]);
  assertEquals(updates.get("paid")?.drive_file_id, "f1");
  assertEquals(updates.get("paid")?.page_paths, []);
  assertEquals(updates.get("free"), { page_paths: [], archived_at: NOW.toISOString() });
  assertEquals((await PDFDocument.load(drive.files.get("f1")!.bytes)).getPageCount(), 2);

  // Drive not connected: kept copies wait in Supabase (30-day rule), free photos are still deleted.
  drive.on = false;
  removed.length = 0;
  assertEquals(await archiveCopies(rows, deps, NOW), { kept: 0, deleted: 1, waiting: 1, failed: 0 });
  assertEquals(removed, ["c.jpg"]);
});

class MemSettings implements DriveSettings {
  secrets = new Map<string, string>();
  vals = new Map<string, string>();
  async secret(n: string) {
    return this.secrets.get(n) ?? null;
  }
  async setSecret(n: string, v: string) {
    this.secrets.set(n, v);
  }
  async deleteSecret(n: string) {
    this.secrets.delete(n);
  }
  async get(k: string) {
    return this.vals.get(k) ?? null;
  }
  async set(k: string, v: string | null) {
    if (v === null) this.vals.delete(k);
    else this.vals.set(k, v);
  }
}

Deno.test("Drive: one-time sign-in stores the refresh token; uploads go into a Flairbary folder", async () => {
  const settings = new MemSettings();
  const calls: string[] = [];
  let folderGone = false;
  const http = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    calls.push(`${init?.method ?? "GET"} ${u.split("?")[0]}`);
    if (u.includes("oauth2.googleapis.com/token")) {
      const p = new URLSearchParams(String(init?.body));
      if (p.get("grant_type") === "authorization_code") {
        const idt = `x.${btoa(JSON.stringify({ email: "gurusaarthi@gmail.com" }))}.y`;
        return Response.json({ refresh_token: "r1", access_token: "a1", expires_in: 3600, id_token: idt });
      }
      return Response.json({ access_token: "a2", expires_in: 3600 });
    }
    if (u.includes("/drive/v3/files?fields=id")) return Response.json({ id: `folder${calls.length}` });
    if (u.includes("/upload/drive/v3/files")) {
      if (folderGone) {
        folderGone = false;
        return Response.json({ error: "parent not found" }, { status: 404 });
      }
      assert(String(init?.headers && (init.headers as Record<string, string>).authorization).includes("a2"));
      return Response.json({ id: "file1" });
    }
    if (init?.method === "DELETE") return new Response(null, { status: 204 });
    return new Response("?", { status: 500 });
  }) as typeof fetch;

  const email = await finishConnect(settings, "cid", "secret", "https://x/drive-connect", "code1", http);
  assertEquals(email, "gurusaarthi@gmail.com");
  assertEquals(settings.secrets.get("drive_refresh_token"), "r1");
  const drive = new GoogleDrive(settings, "cid", "secret", http);
  assert(await drive.connected());
  assertEquals(await drive.upload("Roll 12.pdf", new Uint8Array([1, 2]), "application/pdf"), "file1");
  const folder = settings.vals.get("drive_folder_id");
  assert(folder);
  // The folder was deleted in Drive: a new one is made and the upload retried.
  folderGone = true;
  assertEquals(await drive.upload("Roll 13.pdf", new Uint8Array([3]), "application/pdf"), "file1");
  assert(settings.vals.get("drive_folder_id") !== folder);
  await drive.remove("file1");
  assert(calls.some((c) => c.startsWith("DELETE")));
});

Deno.test("WhatsApp never gives admin links; parents and teachers get copy links", async () => {
  const repo = new MemoryRepo();
  const accounts = new MemoryAccounts(repo);
  const engine = {
    repo,
    media: new MemoryMedia(),
    accounts,
    businessNumber: "919999999999",
    now: () => NOW,
    apiBase: "https://api",
    fileLink: async (id: string, name: string) => `https://flairbary.in/files/${id}?${name}`,
    keptCopies: async (sid: string) =>
      sid
        ? [{
          id: `c-${sid}`,
          drive_file_id: `drv-${sid}`,
          drive_name: "Roll 12 Science.pdf",
          created_at: "2026-12-12T10:00:00Z",
          checked: false,
        }]
        : [],
  };
  let n = 0;
  const send = async (from: string, text: string) =>
    (await handleMessage({ from, id: `m${++n}`, type: "text", text } as InMsg, engine)).map((o) => o.body).join("\n");

  const owner = await send("919820543299", "admin");
  assert(!owner.includes("admin.html"), owner);
  const stranger = await send("919811111111", "admin");
  assert(!stranger.includes("admin.html"), stranger);

  // A teacher asks for a student's kept copy.
  for (
    const t of ["Hi", "x"]
  ) await send("919800000001", t);
  await handleMessage({ from: "919800000001", id: "r1", type: "interactive", replyId: "ui_lang:en" } as InMsg, engine);
  await handleMessage(
    { from: "919800000001", id: "r2", type: "interactive", replyId: "role:teacher" } as InMsg,
    engine,
  );
  for (const t of ["Sunita Patil", "Andheri", "1", "7", "5"]) await send("919800000001", t);
  const teacher = [...repo.teachers.values()][0];
  await repo.upsertStudent(teacher.id, "12", null, { display_name: "Riya" });
  const reply = await send("919800000001", "copy 12");
  assert(reply.includes("Roll 12 Science.pdf") && reply.includes("https://flairbary.in/files/drv-"), reply);
  assert((await send("919800000001", "copy 99")).includes("No kept copies"));
});
