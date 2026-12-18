// A teacher changes a mark on a copy whose report the family already got: they get one corrected report, sent
// 15 minutes after the first change, so several fixes in a row make one message (and one report write-up).

import type { MarkingResult } from "./types.ts";

export let CORRECTED_REPORT_DELAY_S = 15 * 60;

/**
 * True when a corrected report should be queued now; it notes the time on the result (save the result after).
 * False while one is already waiting to go.
 */
export function correctedReportDue(result: MarkingResult, now: Date): boolean {
  const waiting = result.resend_at ? Date.parse(result.resend_at) : 0;
  if (waiting > now.getTime()) return false;
  result.resend_at = new Date(now.getTime() + CORRECTED_REPORT_DELAY_S * 1000).toISOString();
  return true;
}

/** Changed from the Admin page (Prices, limits and switches). */
export function setCorrectedReportDelayS(v: number) {
  CORRECTED_REPORT_DELAY_S = v;
}
