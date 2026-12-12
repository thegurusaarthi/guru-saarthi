// Audio helpers for the voice-note script: loudness windows and end-of-file clean-up.

/** 10 ms windows: loudness in dB and peak (0..1). */
export function windows(s: Int16Array, rate: number) {
  const n = Math.floor(rate / 100), out: { db: number; peak: number }[] = [];
  for (let i = 0; i + n <= s.length; i += n) {
    let sum = 0, peak = 0;
    for (let j = i; j < i + n; j++) {
      const x = s[j] / 32768;
      sum += x * x;
      if (Math.abs(x) > peak) peak = Math.abs(x);
    }
    out.push({ db: 10 * Math.log10(sum / n + 1e-12), peak });
  }
  return out;
}

/**
 * Removes the clipped burst the speech model sometimes adds after the last word, and trailing silence,
 * then fades out and pads with half a second of quiet. Normal speech peaks below 0.95; the burst clips
 * at full scale, so only clipping in the last 1.5 s counts as a burst.
 */
export function cleanTail(s: Int16Array, rate: number): { pcm: Int16Array; trimmedMs: number } {
  const win = windows(s, rate);
  const from = Math.max(0, win.length - 150);
  let k = win.length;
  const first = win.findIndex((w, i) => i >= from && w.peak >= 0.99);
  if (first >= 0) {
    k = first;
    while (k > from && win[k - 1].peak > 0.5 && win[k - 1].db > -30) k--; // the burst's onset
  }
  while (k > 0 && win[k - 1].db < -45) k--; // silence before the burst, or at the end
  const cut = k * Math.floor(rate / 100);
  const fade = Math.floor(rate * 0.06), pad = Math.floor(rate * 0.6), fadeIn = Math.floor(rate * 0.015);
  const out = new Int16Array(cut + pad);
  out.set(s.subarray(0, cut));
  for (let i = 0; i < fade && i < cut; i++) {
    out[cut - 1 - i] = Math.round(out[cut - 1 - i] * (0.5 - 0.5 * Math.cos(Math.PI * i / fade)));
  }
  for (let i = 0; i < fadeIn && i < cut; i++) out[i] = Math.round(out[i] * i / fadeIn);
  return { pcm: out, trimmedMs: Math.round((s.length - cut) / rate * 1000) };
}
