// Compare two independent readings of the same answer.

import type { QuestionReading } from "./types.ts";

function normalise(s: string): string {
  return s.normalize("NFC").toLowerCase().replace(/[\s\p{P}]+/gu, " ").trim();
}

/** Levenshtein distance over Unicode code points (works for Devanagari). */
export function levenshtein(a: string, b: string): number {
  const x = [...a];
  const y = [...b];
  if (!x.length) return y.length;
  if (!y.length) return x.length;
  let prev = Array.from({ length: y.length + 1 }, (_, i) => i);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[y.length];
}

/** 1.0 = identical, 0.0 = nothing in common. */
export function similarity(a: string, b: string): number {
  const na = normalise(a);
  const nb = normalise(b);
  if (!na && !nb) return 1;
  const longest = Math.max([...na].length, [...nb].length);
  return 1 - levenshtein(na, nb) / longest;
}

export interface Agreement {
  q: string;
  similarity: number;
  agree: boolean;
  illegible: boolean;
}

/** Question-by-question agreement between reading A and reading B. */
export function compareReadings(
  a: QuestionReading[],
  b: QuestionReading[],
  threshold = 0.85,
): Agreement[] {
  const byQ = new Map(b.map((r) => [r.q.toLowerCase(), r]));
  return a.map((ra) => {
    const rb = byQ.get(ra.q.toLowerCase());
    const sim = rb ? similarity(ra.text, rb.text) : 0;
    const illegible = ra.illegible || (rb?.illegible ?? true);
    return { q: ra.q, similarity: Number(sim.toFixed(3)), agree: sim >= threshold && !illegible, illegible };
  });
}
