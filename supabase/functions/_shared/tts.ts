// Voice notes with Google Cloud Text-to-Speech, returned as OGG/Opus, which WhatsApp plays as a voice note.
// Default: WaveNet voices, billed per character with a monthly free allowance, far cheaper than
// Gemini-TTS voices (which bill per second of audio). Set TTS_MODEL to use a Gemini-TTS voice instead.
// Requires the Cloud Text-to-Speech API on the same Google Cloud project as the API key.

import type { Lang } from "./types.ts";

const LOCALE: Record<Lang, string> = { en: "en-IN", mr: "mr-IN", hi: "hi-IN", gu: "gu-IN", ur: "ur-IN" };

export interface TTSConfig {
  apiKey: string;
  /** Gemini-TTS model id; leave empty for WaveNet voices. */
  model?: string;
  /** Gemini-TTS voice (e.g. "Kore"), or a WaveNet voice suffix (default "Wavenet-A"). */
  voice?: string;
  /** Per-language voice names, e.g. { mr: "mr-IN-Wavenet-B" }. */
  voices?: Partial<Record<Lang, string>>;
  fetchFn?: typeof fetch;
}

async function call(cfg: TTSConfig, body: unknown): Promise<Response> {
  const f = cfg.fetchFn ?? fetch;
  return await f("https://texttospeech.googleapis.com/v1/text:synthesize", {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": cfg.apiKey },
    body: JSON.stringify(body),
  });
}

export async function synthesize(cfg: TTSConfig, text: string, lang: Lang): Promise<Uint8Array> {
  const locale = LOCALE[lang];
  const audioConfig = { audioEncoding: "OGG_OPUS", speakingRate: 0.95 };
  let res: Response;
  if (cfg.model) {
    res = await call(cfg, {
      // Only the words to be spoken: a style prompt can end up read out loud in the voice note.
      input: { text },
      voice: { languageCode: locale, name: cfg.voice ?? "Kore", modelName: cfg.model },
      audioConfig,
    });
  } else {
    const name = cfg.voices?.[lang] ?? `${locale}-${cfg.voice ?? "Wavenet-A"}`;
    res = await call(cfg, { input: { text }, voice: { languageCode: locale, name }, audioConfig });
    if (res.status === 400) {
      // Voice name not available for this language: let Google pick its default voice for the locale.
      await res.body?.cancel();
      res = await call(cfg, { input: { text }, voice: { languageCode: locale }, audioConfig });
    }
  }
  if (!res.ok) throw new Error(`TTS ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const { audioContent } = await res.json();
  return Uint8Array.from(atob(audioContent), (c) => c.charCodeAt(0));
}
