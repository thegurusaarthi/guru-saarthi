// Live dashboards: the website keeps one question open ("has anything on my page changed since this
// fingerprint?") and redraws the page when the answer is yes. The fingerprint comes from the database in one short
// query (class_pulse, parent_pulse; migration 20270101000003). Question papers, answer keys, scans and checked copies
// sent through WhatsApp so show up on the website within a few seconds, without reloading the page.
//
// The question is held open on the server for up to PULSE_WAIT_MAX_S seconds and the database is asked every
// PULSE_EVERY_MS, so a page that is open but quiet costs about two requests a minute.

/** What a page needs to know: whether anything changed, and the counts shown beside the menu. */
export interface Pulse {
  stamp: string;
  /** Copies with answers waiting for the teacher's check (teachers only). */
  to_confirm?: number;
  /** Copies being checked now (teachers only). */
  checking?: number;
}

export const PULSE_WAIT_MAX_S = 40;
export const PULSE_EVERY_MS = 4000;

export interface WaitOpts {
  every?: number;
  sleep?: (ms: number) => Promise<void>;
  clock?: () => number;
}

/**
 * Reads the fingerprint until it differs from `since` or `waitS` seconds have passed (at most PULSE_WAIT_MAX_S), and
 * returns the latest one. With `waitS` 0, or an empty `since`, it answers at once.
 */
export async function waitForChange(
  read: () => Promise<Pulse>,
  since: string,
  waitS: number,
  opts: WaitOpts = {},
): Promise<Pulse> {
  const every = opts.every ?? PULSE_EVERY_MS;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const clock = opts.clock ?? Date.now;
  const wait = Number.isFinite(waitS) ? Math.max(0, Math.min(PULSE_WAIT_MAX_S, waitS)) : 0;
  const end = clock() + wait * 1000;
  let p = await read();
  while (since && p.stamp === since && clock() + every <= end) {
    await sleep(every);
    p = await read();
  }
  return p;
}
