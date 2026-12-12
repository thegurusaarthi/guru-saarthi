// Signed download links for copies kept in Google Drive: https://flairbary.in/files/<payload>.<signature>
// Made by Supabase (dashboards, WhatsApp) and checked by the Cloudflare worker (cloudflare/worker.ts), which streams the
// file from Drive, so downloads do not use Supabase's data allowance. No runtime-specific imports: both use this file.

export interface FileClaim {
  f: string; // Google Drive file id
  n: string; // file name for the download
  e: number; // expiry, unix seconds
}

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64url(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

async function hmac(key: string, data: string): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    [
      "sign",
    ],
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(data)));
}

function same(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

/** A download link valid for `days` days. */
export async function signFileLink(
  key: string,
  base: string,
  fileId: string,
  name: string,
  now: Date,
  days = 7,
): Promise<string> {
  const claim: FileClaim = { f: fileId, n: name, e: Math.floor(now.getTime() / 1000) + days * 86400 };
  const payload = b64url(new TextEncoder().encode(JSON.stringify(claim)));
  return `${base.replace(/\/$/, "")}/files/${payload}.${b64url(await hmac(key, payload))}`;
}

/** The claim in a link token, or null when the signature is wrong or the link has expired. */
export async function verifyFileToken(key: string, token: string, now: Date): Promise<FileClaim | null> {
  const [payload, sig] = token.split(".");
  if (!payload || !sig || !key) return null;
  try {
    if (!same(await hmac(key, payload), fromB64url(sig))) return null;
    const claim = JSON.parse(new TextDecoder().decode(fromB64url(payload))) as FileClaim;
    if (!claim.f || typeof claim.e !== "number" || claim.e * 1000 < now.getTime()) return null;
    return claim;
  } catch {
    return null;
  }
}

/** Constant-time comparison of two strings, for shared keys in headers. */
export function sameKey(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a), eb = new TextEncoder().encode(b);
  return Boolean(a) && same(ea, eb);
}

/** A safe file name: "Roll 12 Science 2026-12-13.pdf". */
export function fileName(parts: (string | null | undefined)[], ext = "pdf"): string {
  const base = parts.filter(Boolean).join(" ").replace(/[^\p{L}\p{N} ._-]/gu, "").replace(/\s+/g, " ").trim().slice(
    0,
    80,
  );
  return `${base || "copy"}.${ext}`;
}
