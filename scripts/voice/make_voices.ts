// Makes the sample-report voice notes for the website with Gemini speech, using the GEMINI_API_KEY secret.
// Run by .github/workflows/voices.yml; writes website/audio/sample-<lang>.wav (converted to mp3 by the workflow).
//
// Two safeguards, because both problems have happened:
// 1. Only the report text is sent. A style instruction in the same text ("Read this aloud warmly...") can be
//    spoken out loud by the model, so the tone comes from the voice choice instead.
// 2. The speech model sometimes ends with a short, clipped burst of static. The tail is cleaned (burst and
//    silence removed, gentle fade, half a second of quiet added), and every file is transcribed and checked
//    before it is saved. A file that still fails after three tries stops the run, so the old audio stays.
import { cleanTail, windows } from "./audio.ts";

const key = Deno.env.get("GEMINI_API_KEY");
if (!key) throw new Error("GEMINI_API_KEY is not set");
const base = "https://generativelanguage.googleapis.com/v1beta";
const h = { "x-goog-api-key": key, "content-type": "application/json" };

const list = await (await fetch(`${base}/models?pageSize=200`, { headers: h })).json();
const all: string[] = (list.models ?? []).map((m: { name: string }) => m.name);
const tts = all.filter((n) => /tts/i.test(n));
console.log("TTS models:", tts.join(", "));
const model = Deno.env.get("TTS_MODEL") ?? tts.find((n) => /3\.8-flash-tts/.test(n)) ??
  tts.find((n) => /flash/i.test(n)) ?? tts[0];
const checker = Deno.env.get("CHECK_MODEL") ??
  all.find((n) => /3\.5-flash-lite$/.test(n)) ??
  all.find((n) => /flash-lite/.test(n) && !/tts|image|audio|live/.test(n)) ??
  all.find((n) => /flash/.test(n) && !/tts|image|audio|live/.test(n));
const voice = Deno.env.get("TTS_VOICE") ?? "Sulafat";
console.log("speech:", model, "voice:", voice, "checker:", checker);
if (!model) throw new Error("no TTS model available for this key");
await Deno.mkdir("website/audio", { recursive: true });

const texts: Record<string, string> = JSON.parse(await Deno.readTextFile("scripts/voice/sample.json"));

function wav(pcm: Int16Array, rate: number): Uint8Array {
  const bytes = pcm.length * 2, b = new ArrayBuffer(44 + bytes), v = new DataView(b);
  const w = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF");
  v.setUint32(4, 36 + bytes, true);
  w(8, "WAVE");
  w(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  w(36, "data");
  v.setUint32(40, bytes, true);
  new Int16Array(b, 44).set(pcm);
  return new Uint8Array(b);
}

const words = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
const INSTRUCTION = /read (this )?aloud|warmly|kind teacher|talking to a parent|in a .* voice|speak (warmly|clearly)/i;

async function transcribe(w: Uint8Array): Promise<string> {
  let bin = "";
  for (let i = 0; i < w.length; i += 0x8000) bin += String.fromCharCode(...w.subarray(i, i + 0x8000));
  const res = await fetch(`${base}/${checker}:generateContent`, {
    method: "POST",
    headers: h,
    body: JSON.stringify({
      contents: [{
        parts: [
          { inlineData: { mimeType: "audio/wav", data: btoa(bin) } },
          {
            text:
              "Transcribe this recording word for word, in the language and script it is spoken in. Include every word, even at the very start. Output only the transcript.",
          },
        ],
      }],
      generationConfig: { temperature: 0 },
    }),
  });
  if (!res.ok) throw new Error(`transcribe: ${res.status} ${(await res.text()).slice(0, 200)}`);
  const j = await res.json();
  return (j.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? "").join("").trim();
}

function check(script: string, heard: string, pcm: Int16Array, rate: number): string[] {
  const problems: string[] = [];
  if (INSTRUCTION.test(heard) && !INSTRUCTION.test(script)) problems.push("an instruction was spoken");
  const s = words(script), t = words(heard);
  const startHits = s.slice(0, 5).filter((x) => t.slice(0, 12).includes(x)).length;
  const endHits = s.slice(-5).filter((x) => t.slice(-12).includes(x)).length;
  if (startHits < 2) problems.push(`start does not match (${startHits}/5)`);
  if (endHits < 2) problems.push(`end does not match (${endHits}/5)`);
  const ratio = t.length / s.length;
  if (ratio < 0.7 || ratio > 1.3) problems.push(`length ${t.length} words vs ${s.length} in the script`);
  const tail = windows(pcm.subarray(Math.max(0, pcm.length - rate)), rate);
  if (tail.some((w) => w.peak >= 0.99)) problems.push("clipped sound in the last second");
  return problems;
}

for (const [lang, text] of Object.entries(texts)) {
  let done = false;
  for (let attempt = 1; attempt <= 3 && !done; attempt++) {
    const res = await fetch(`${base}/${model}:generateContent`, {
      method: "POST",
      headers: h,
      body: JSON.stringify({
        contents: [{ parts: [{ text }] }],
        generationConfig: {
          responseModalities: ["AUDIO"],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
        },
      }),
    });
    if (!res.ok) throw new Error(`${lang}: ${res.status} ${(await res.text()).slice(0, 300)}`);
    const j = await res.json();
    const cand = j.candidates?.[0];
    const parts = (cand?.content?.parts ?? []).filter((p: { inlineData?: unknown }) => p.inlineData);
    if (!parts.length) {
      console.log(lang, `try ${attempt}: no audio (${cand?.finishReason})`);
      continue;
    }
    const chunks = parts.map((p: { inlineData: { data: string } }) =>
      Uint8Array.from(atob(p.inlineData.data), (c) => c.charCodeAt(0))
    );
    const bytes = new Uint8Array(chunks.reduce((a: number, c: Uint8Array) => a + c.length, 0));
    let o = 0;
    for (const c of chunks) bytes.set(c, o), o += c.length;
    const raw = new Int16Array(bytes.buffer, 0, Math.floor(bytes.length / 2));
    const rate = Number(/rate=(\d+)/.exec(parts[0].inlineData.mimeType ?? "")?.[1] ?? 24000);
    const { pcm, trimmedMs } = cleanTail(raw, rate);
    const file = wav(pcm, rate);
    const heard = checker ? await transcribe(file) : "";
    const problems = checker ? check(text, heard, pcm, rate) : [];
    console.log(
      `${lang} try ${attempt}: ${
        (pcm.length / rate).toFixed(1)
      } s, finish ${cand?.finishReason}, trimmed ${trimmedMs} ms at the end`,
    );
    console.log(`${lang} heard: ${heard}`);
    if (problems.length) {
      console.log(`${lang} try ${attempt} rejected: ${problems.join("; ")}`);
      continue;
    }
    await Deno.writeFile(`website/audio/sample-${lang}.wav`, file);
    done = true;
  }
  if (!done) throw new Error(`${lang}: no clean voice note after 3 tries; the old audio is kept`);
}
