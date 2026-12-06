// Voice notes with Google Cloud Text-to-Speech (Gemini-TTS voices), returned as OGG/Opus,
// which WhatsApp plays as a voice note. Requires the Cloud Text-to-Speech API to be enabled
// on the same Google Cloud project as the Gemini key.

import type { Lang } from "./types.ts";

const LOCALE: Record<Lang, string> = { en: "en-IN", mr: "mr-IN", hi: "hi-IN", gu: "gu-IN", ur: "ur-IN" };

export interface TTSConfig {
  apiKey: string;
  model: string; // e.g. a Gemini-TTS model id; verify the current id in Google Cloud docs
  voice: string; // e.g. "Kore"
  fetchFn?: typeof fetch;
}

export async function synthesize(cfg: TTSConfig, text: string, lang: Lang): Promise<Uint8Array> {
  const f = cfg.fetchFn ?? fetch;
  const res = await f("https://texttospeech.googleapis.com/v1/text:synthesize", {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": cfg.apiKey },
    body: JSON.stringify({
      input: { text, prompt: "Speak warmly and clearly, like a kind teacher talking to a parent." },
      voice: { languageCode: LOCALE[lang], name: cfg.voice, modelName: cfg.model },
      audioConfig: { audioEncoding: "OGG_OPUS" },
    }),
  });
  if (!res.ok) throw new Error(`TTS ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const { audioContent } = await res.json();
  return Uint8Array.from(atob(audioContent), (c) => c.charCodeAt(0));
}
