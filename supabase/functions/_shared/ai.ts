// AI provider interface and the Gemini implementation.
// Every AI call in Flairbary goes through AIProvider so the provider can be swapped in one place.

export interface ImagePart {
  bytes: Uint8Array;
  mime: string;
}

export type ModelRole = "read" | "mark" | "write";

export interface AIRequest {
  role: ModelRole;
  system: string;
  prompt: string;
  images?: ImagePart[]; // images or audio (any inline media Gemini accepts)
  temperature?: number;
  /** Label for cost tracking, e.g. "read", "assistant". */
  purpose?: string;
  /** Image detail; default (high) is needed to read handwriting. */
  mediaResolution?: "low" | "medium" | "high";
  /** Put the images before the text, so requests that share the same images (the two readings of a copy) share a
   *  prefix that Gemini can serve from its cache at a tenth of the price. */
  imagesFirst?: boolean;
}

export interface Usage {
  role: ModelRole;
  model: string;
  input_tokens: number;
  output_tokens: number;
  /** Input tokens served from Gemini's cache (billed at about 10% of the input price). */
  cached_tokens?: number;
  purpose?: string;
}

export interface AIProvider {
  /** Returns parsed JSON produced by the model. */
  json<T>(req: AIRequest): Promise<T>;
}

function toBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export interface GeminiConfig {
  apiKey: string;
  /** Model ids are configurable because Google renames models often. Check AI Studio for current ids. */
  models: Record<ModelRole, string>;
  fetchFn?: typeof fetch;
  baseUrl?: string;
  /** Called after every successful call with the token counts Gemini reports, to measure real cost. */
  onUsage?: (u: Usage) => void | Promise<void>;
}

export class GeminiProvider implements AIProvider {
  constructor(private cfg: GeminiConfig) {}

  async json<T>(req: AIRequest): Promise<T> {
    const model = this.cfg.models[req.role];
    const base = this.cfg.baseUrl ?? "https://generativelanguage.googleapis.com/v1beta";
    const body = requestBody(req, (img) => ({
      inline_data: { mime_type: img.mime.split(";")[0].trim(), data: toBase64(img.bytes) },
    }));
    const f = this.cfg.fetchFn ?? fetch;
    let lastErr = "";
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await f(`${base}/models/${model}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": this.cfg.apiKey },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        const data = await res.json();
        const text = data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("");
        if (!text) throw new Error(`Gemini returned no text: ${JSON.stringify(data).slice(0, 300)}`);
        if (this.cfg.onUsage) {
          const u = data?.usageMetadata ?? {};
          try {
            await this.cfg.onUsage({
              role: req.role,
              model,
              input_tokens: Number(u.promptTokenCount ?? 0),
              output_tokens: Number(u.candidatesTokenCount ?? 0) + Number(u.thoughtsTokenCount ?? 0),
              cached_tokens: Number(u.cachedContentTokenCount ?? 0),
              purpose: req.purpose,
            });
          } catch (e) {
            console.error("usage log failed", e);
          }
        }
        return parseJsonLoose<T>(text);
      }
      lastErr = `${res.status} ${(await res.text()).slice(0, 300)}`;
      if (res.status !== 429 && res.status < 500) break;
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
    }
    throw new Error(`Gemini error: ${lastErr}`);
  }
}

/** Parse JSON even if the model wrapped it in ``` fences. */
export function parseJsonLoose<T>(text: string): T {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  return JSON.parse(trimmed) as T;
}

/** generateContent body for a request; `media` turns each image or audio part into a Gemini part. */
export function requestBody(
  req: AIRequest,
  media: (img: ImagePart, index: number) => unknown,
): Record<string, unknown> {
  const images = (req.images ?? []).map((img, i) => media(img, i));
  const parts: unknown[] = req.imagesFirst ? [...images, { text: req.prompt }] : [{ text: req.prompt }, ...images];
  return {
    system_instruction: { parts: [{ text: req.system }] },
    contents: [{ role: "user", parts }],
    generationConfig: {
      temperature: req.temperature ?? 0,
      responseMimeType: "application/json",
      ...(req.mediaResolution ? { mediaResolution: `MEDIA_RESOLUTION_${req.mediaResolution.toUpperCase()}` } : {}),
    },
  };
}

/** Records requests instead of calling the model (used to prepare batch requests). */
export class RecordingAI implements AIProvider {
  requests: AIRequest[] = [];
  constructor(private empty: unknown) {}
  json<T>(req: AIRequest): Promise<T> {
    this.requests.push(req);
    return Promise.resolve(structuredClone(this.empty) as T);
  }
}
