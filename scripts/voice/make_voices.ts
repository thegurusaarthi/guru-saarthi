// Makes the sample-report voice notes for the website with Gemini speech, using the GEMINI_API_KEY secret.
// Run by .github/workflows/voices.yml; writes website/audio/sample-<lang>.wav (converted to mp3 by the workflow).
const key = Deno.env.get("GEMINI_API_KEY");
if (!key) throw new Error("GEMINI_API_KEY is not set");
const base = "https://generativelanguage.googleapis.com/v1beta";
const h = { "x-goog-api-key": key, "content-type": "application/json" };

const list = await (await fetch(`${base}/models?pageSize=200`, { headers: h })).json();
const names: string[] = (list.models ?? []).map((m: { name: string }) => m.name)
  .filter((n: string) => /tts/i.test(n));
console.log("TTS models:", names.join(", "));
const model = Deno.env.get("TTS_MODEL") ?? names.find((n) => /3\.8-flash-tts/.test(n)) ??
  names.find((n) => /flash/i.test(n)) ?? names[0];
console.log("using", model);
await Deno.mkdir("website/audio", { recursive: true });
if (!model) throw new Error("no TTS model available for this key");

const texts: Record<string, string> = JSON.parse(await Deno.readTextFile("scripts/voice/sample.json"));
function wav(pcm: Uint8Array, rate = 24000): Uint8Array {
  const b = new ArrayBuffer(44 + pcm.length), v = new DataView(b);
  const w = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF");
  v.setUint32(4, 36 + pcm.length, true);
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
  v.setUint32(40, pcm.length, true);
  new Uint8Array(b, 44).set(pcm);
  return new Uint8Array(b);
}
for (const [lang, text] of Object.entries(texts)) {
  const res = await fetch(`${base}/${model}:generateContent`, {
    method: "POST",
    headers: h,
    body: JSON.stringify({
      contents: [{
        parts: [{ text: `Read this aloud warmly and clearly, like a kind teacher talking to a parent:\n\n${text}` }],
      }],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: Deno.env.get("TTS_VOICE") ?? "Kore" } } },
      },
    }),
  });
  if (!res.ok) throw new Error(`${lang}: ${res.status} ${(await res.text()).slice(0, 300)}`);
  const j = await res.json();
  const part = j.candidates?.[0]?.content?.parts?.find((p: { inlineData?: unknown }) => p.inlineData);
  if (!part) throw new Error(`${lang}: no audio returned`);
  const pcm = Uint8Array.from(atob(part.inlineData.data), (c) => c.charCodeAt(0));
  const rate = Number(/rate=(\d+)/.exec(part.inlineData.mimeType ?? "")?.[1] ?? 24000);
  await Deno.writeFile(`website/audio/sample-${lang}.wav`, wav(pcm, rate));
  console.log(lang, "ok", pcm.length, "bytes");
}
