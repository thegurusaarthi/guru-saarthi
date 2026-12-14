// deno-lint-ignore-file no-explicit-any -- batch responses are read defensively from several possible shapes
// Gemini Batch API: half the price of normal calls, results within 24 hours (usually sooner).
// Used to check copies of students without a paid plan. Images go up once through the File API.

import {
  type AIRequest,
  type GeminiConfig,
  type ImagePart,
  type ModelRole,
  parseJsonLoose,
  requestBody,
} from "./ai.ts";

export interface BatchResult {
  key: string;
  json?: unknown;
  error?: string;
  input_tokens?: number;
  cached_tokens?: number;
  output_tokens?: number;
}

export interface BatchStatus {
  state: "pending" | "running" | "succeeded" | "failed";
  results: BatchResult[];
}

export interface BatchClient {
  model(role: ModelRole): string;
  /** Upload page images once (File API) and build the generateContent bodies that reference them. */
  prepare(reqs: AIRequest[]): Promise<Record<string, unknown>[]>;
  create(model: string, items: { key: string; body: Record<string, unknown> }[]): Promise<string>;
  get(name: string): Promise<BatchStatus>;
}

export class GeminiBatch implements BatchClient {
  private base: string;
  constructor(private cfg: GeminiConfig) {
    this.base = cfg.baseUrl ?? "https://generativelanguage.googleapis.com/v1beta";
  }
  private f(url: string, init: RequestInit) {
    return (this.cfg.fetchFn ?? fetch)(url, init);
  }
  model(role: ModelRole) {
    return this.cfg.models[role];
  }

  private async upload(img: ImagePart): Promise<string> {
    const mime = img.mime.split(";")[0].trim();
    const root = this.base.replace(/\/v1beta$/, "");
    const start = await this.f(`${root}/upload/v1beta/files`, {
      method: "POST",
      headers: {
        "x-goog-api-key": this.cfg.apiKey,
        "X-Goog-Upload-Protocol": "resumable",
        "X-Goog-Upload-Command": "start",
        "X-Goog-Upload-Header-Content-Length": String(img.bytes.byteLength),
        "X-Goog-Upload-Header-Content-Type": mime,
        "content-type": "application/json",
      },
      body: JSON.stringify({ file: { display_name: "page" } }),
    });
    const url = start.headers.get("x-goog-upload-url");
    if (!start.ok || !url) throw new Error(`File API start ${start.status}: ${(await start.text()).slice(0, 200)}`);
    await start.body?.cancel();
    const done = await this.f(url, {
      method: "POST",
      headers: {
        "X-Goog-Upload-Command": "upload, finalize",
        "X-Goog-Upload-Offset": "0",
        "content-length": String(img.bytes.byteLength),
      },
      body: img.bytes as BodyInit,
    });
    if (!done.ok) throw new Error(`File API upload ${done.status}: ${(await done.text()).slice(0, 200)}`);
    const j = await done.json();
    if (!j?.file?.uri) throw new Error("File API returned no uri");
    return j.file.uri as string;
  }

  async prepare(reqs: AIRequest[]) {
    // All requests of one copy use the same pages: upload each page once.
    const uploaded = new Map<ImagePart, string>();
    for (const r of reqs) {
      for (const img of r.images ?? []) if (!uploaded.has(img)) uploaded.set(img, await this.upload(img));
    }
    return reqs.map((r) =>
      requestBody(
        r,
        (img) => ({ file_data: { mime_type: img.mime.split(";")[0].trim(), file_uri: uploaded.get(img) } }),
      )
    );
  }

  async create(model: string, items: { key: string; body: Record<string, unknown> }[]) {
    const res = await this.f(`${this.base}/models/${model}:batchGenerateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": this.cfg.apiKey },
      body: JSON.stringify({
        batch: {
          display_name: `flairbary-${Date.now()}`,
          input_config: { requests: { requests: items.map((i) => ({ request: i.body, metadata: { key: i.key } })) } },
        },
      }),
    });
    if (!res.ok) throw new Error(`batch create ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const j = await res.json();
    const name = j?.name ?? j?.batch?.name;
    if (!name) throw new Error("batch create returned no name");
    return String(name);
  }

  async get(name: string): Promise<BatchStatus> {
    const res = await this.f(`${this.base}/${name}`, { headers: { "x-goog-api-key": this.cfg.apiKey } });
    if (!res.ok) throw new Error(`batch get ${res.status}: ${(await res.text()).slice(0, 300)}`);
    return parseBatch(await res.json());
  }
}

/** Reads a batch status response; Google's docs show the fields in more than one place, so look in each. */
export function parseBatch(j: Record<string, any>): BatchStatus {
  const raw = String(j?.metadata?.state ?? j?.state ?? j?.batch?.state ?? "");
  const state = /SUCCEEDED/.test(raw)
    ? "succeeded"
    : /FAILED|CANCELLED|EXPIRED/.test(raw)
    ? "failed"
    : /RUNNING/.test(raw)
    ? "running"
    : "pending";
  const holders = [j?.response, j?.dest, j?.metadata?.output, j?.output, j?.batch?.output, j];
  let list: any[] = [];
  for (const h of holders) {
    const v = h?.inlinedResponses;
    const arr = Array.isArray(v) ? v : Array.isArray(v?.inlinedResponses) ? v.inlinedResponses : null;
    if (arr) {
      list = arr;
      break;
    }
  }
  const results: BatchResult[] = list.map((r) => {
    const key = String(r?.metadata?.key ?? r?.key ?? "");
    if (r?.error) return { key, error: JSON.stringify(r.error).slice(0, 300) };
    const resp = r?.response ?? r;
    const text = resp?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("") ?? "";
    const u = resp?.usageMetadata ?? {};
    try {
      return {
        key,
        json: parseJsonLoose(text),
        input_tokens: Number(u.promptTokenCount ?? 0),
        output_tokens: Number(u.candidatesTokenCount ?? 0) + Number(u.thoughtsTokenCount ?? 0),
        cached_tokens: Number(u.cachedContentTokenCount ?? 0),
      };
    } catch {
      return { key, error: `unreadable response: ${text.slice(0, 120)}` };
    }
  });
  return { state, results };
}
