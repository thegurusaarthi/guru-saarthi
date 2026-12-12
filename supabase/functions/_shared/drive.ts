// Google Drive storage for copies that parents on a plan chose to keep (30 days or the school year).
// Flairbary's own Drive, with the drive.file scope: Flairbary can only see and delete files it created.
// The sign-in (refresh token) is stored encrypted in Supabase Vault by the drive-connect function, never in code or chat.

import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

export const DRIVE_SCOPES = "https://www.googleapis.com/auth/drive.file openid email";
const TOKEN_URL = "https://oauth2.googleapis.com/token";

export class DriveNotConnected extends Error {
  constructor() {
    super("Google Drive is not connected");
  }
}

export interface DriveStore {
  connected(): Promise<boolean>;
  upload(name: string, bytes: Uint8Array, mime: string): Promise<string>;
  remove(fileId: string): Promise<void>;
  accessToken(): Promise<{ token: string; expires_in: number }>;
}

/** Settings and secrets the Drive client needs; Supabase implementation below, memory version in tests. */
export interface DriveSettings {
  secret(name: string): Promise<string | null>;
  setSecret(name: string, value: string): Promise<void>;
  deleteSecret(name: string): Promise<void>;
  get(key: string): Promise<string | null>;
  set(key: string, value: string | null): Promise<void>;
}

export class SupabaseDriveSettings implements DriveSettings {
  constructor(private db: SupabaseClient) {}
  async secret(name: string) {
    const { data, error } = await this.db.rpc("get_app_secret", { p_name: name });
    if (error) throw new Error(error.message);
    return (data as string | null) ?? null;
  }
  async setSecret(name: string, value: string) {
    const { error } = await this.db.rpc("set_app_secret", { p_name: name, p_value: value });
    if (error) throw new Error(error.message);
  }
  async deleteSecret(name: string) {
    const { error } = await this.db.rpc("delete_app_secret", { p_name: name });
    if (error) throw new Error(error.message);
  }
  async get(key: string) {
    const { data } = await this.db.from("app_settings").select("value").eq("key", key).maybeSingle();
    return (data?.value as string | undefined) ?? null;
  }
  async set(key: string, value: string | null) {
    if (value === null) await this.db.from("app_settings").delete().eq("key", key);
    else await this.db.from("app_settings").upsert({ key, value, updated_at: new Date().toISOString() });
  }
}

export class GoogleDrive implements DriveStore {
  private cached: { token: string; until: number } | null = null;
  constructor(
    private settings: DriveSettings,
    private clientId: string,
    private clientSecret: string,
    private http: typeof fetch = fetch,
  ) {}

  async connected() {
    return Boolean(this.clientId && this.clientSecret && (await this.settings.secret("drive_refresh_token")));
  }

  async accessToken() {
    if (this.cached && this.cached.until > Date.now() + 60_000) {
      return { token: this.cached.token, expires_in: Math.floor((this.cached.until - Date.now()) / 1000) };
    }
    const refresh = await this.settings.secret("drive_refresh_token");
    if (!refresh || !this.clientId) throw new DriveNotConnected();
    const res = await this.http(TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: this.clientId,
        client_secret: this.clientSecret,
        refresh_token: refresh,
        grant_type: "refresh_token",
      }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || !j.access_token) {
      if (j.error === "invalid_grant") {
        await this.settings.set("drive_error", "Google Drive was disconnected. Connect it again on the admin page.");
      }
      throw new Error(`Drive sign-in failed: ${res.status} ${j.error ?? ""}`);
    }
    await this.settings.set("drive_error", null);
    this.cached = { token: j.access_token, until: Date.now() + Number(j.expires_in ?? 3600) * 1000 };
    return { token: j.access_token as string, expires_in: Number(j.expires_in ?? 3600) };
  }

  private async folder(token: string): Promise<string> {
    const known = await this.settings.get("drive_folder_id");
    if (known) return known;
    const res = await this.http("https://www.googleapis.com/drive/v3/files?fields=id", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ name: "Flairbary copies", mimeType: "application/vnd.google-apps.folder" }),
    });
    const j = await res.json();
    if (!res.ok) throw new Error(`Drive folder: ${res.status} ${JSON.stringify(j).slice(0, 200)}`);
    await this.settings.set("drive_folder_id", j.id);
    return j.id;
  }

  async upload(name: string, bytes: Uint8Array, mime: string): Promise<string> {
    const { token } = await this.accessToken();
    for (let attempt = 0; attempt < 2; attempt++) {
      const parent = await this.folder(token);
      const boundary = `fb${crypto.randomUUID().replace(/-/g, "")}`;
      const enc = new TextEncoder();
      const head = enc.encode(
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${
          JSON.stringify({ name, parents: [parent] })
        }\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`,
      );
      const tail = enc.encode(`\r\n--${boundary}--`);
      const body = new Uint8Array(head.length + bytes.length + tail.length);
      body.set(head);
      body.set(bytes, head.length);
      body.set(tail, head.length + bytes.length);
      const res = await this.http("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id", {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": `multipart/related; boundary=${boundary}` },
        body,
      });
      const j = await res.json().catch(() => ({}));
      if (res.ok && j.id) return j.id as string;
      if (res.status === 404 && attempt === 0) {
        await this.settings.set("drive_folder_id", null); // the folder was deleted in Drive: make a new one
        continue;
      }
      throw new Error(`Drive upload: ${res.status} ${JSON.stringify(j).slice(0, 200)}`);
    }
    throw new Error("Drive upload failed");
  }

  async remove(fileId: string): Promise<void> {
    const { token } = await this.accessToken();
    const res = await this.http(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${token}` },
    });
    if (!res.ok && res.status !== 404) throw new Error(`Drive delete: ${res.status}`);
  }
}

// ---------- connecting (one-time sign-in by the owner) ----------

export function authUrl(clientId: string, redirectUri: string, state: string): string {
  const q = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: DRIVE_SCOPES,
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

/** Exchange the sign-in code for a refresh token and store it; returns the connected account's email. */
export async function finishConnect(
  settings: DriveSettings,
  clientId: string,
  clientSecret: string,
  redirectUri: string,
  code: string,
  http: typeof fetch = fetch,
): Promise<string> {
  const res = await http(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.refresh_token) throw new Error(`Google did not return a sign-in: ${j.error ?? res.status}`);
  let email = "";
  try {
    const part = String(j.id_token ?? "").split(".")[1] ?? "";
    email = JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((part.length + 3) % 4))).email ??
      "";
  } catch { /* no email */ }
  await settings.setSecret("drive_refresh_token", j.refresh_token);
  await settings.set("drive_account", email || "connected");
  await settings.set("drive_connected_at", new Date().toISOString());
  await settings.set("drive_error", null);
  return email;
}
