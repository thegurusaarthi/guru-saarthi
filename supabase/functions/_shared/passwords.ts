// Password hashing with PBKDF2-SHA256 (Web Crypto, works in Deno and Supabase Edge Functions).
// Stored as "pbkdf2$<iterations>$<salt base64>$<hash base64>".

const ITERATIONS = 150_000;
const enc = new TextEncoder();

const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function derive(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", enc.encode(password.normalize("NFKC")), "PBKDF2", false, [
    "deriveBits",
  ]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);
  return new Uint8Array(bits);
}

export async function hashPassword(password: string, iterations = ITERATIONS): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${iterations}$${b64(salt)}$${b64(await derive(password, salt, iterations))}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, it, salt, hash] = stored.split("$");
  const iterations = Number(it);
  if (scheme !== "pbkdf2" || !Number.isInteger(iterations) || iterations < 1000 || !salt || !hash) return false;
  const got = await derive(password, unb64(salt), iterations);
  const want = unb64(hash);
  if (got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ want[i];
  return diff === 0;
}

/** Rules for new passwords; returns a message when the password is not good enough. */
export function passwordProblem(p: string, email = ""): string | null {
  if (p.length < 10) return "Use at least 10 characters.";
  if (p.length > 200) return "That password is too long.";
  if (email && p.toLowerCase().includes(email.toLowerCase().split("@")[0])) {
    return "Don't use your email name in the password.";
  }
  if (/^(.)\1+$/.test(p) || /^(0123456789|1234567890|password\d*)$/i.test(p)) return "Choose a less common password.";
  return null;
}
