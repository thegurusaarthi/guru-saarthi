// Flairbary Scan: captures each page by itself as it is turned under the phone, sends pages in the background
// (kept on the phone until they are sent, so a weak signal loses nothing), and shows whose copy each first page is.
(() => {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const hash = new URLSearchParams(location.hash.slice(1));
  const TOKEN = hash.get("t") || "";
  const API = `${(hash.get("api") || "").replace(/\/$/, "")}/scan`;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ---------- API ----------
  async function call(action, body = {}) {
    const res = await fetch(API, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ t: TOKEN, action, ...body }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) {
      const e = new Error(j.error || `HTTP ${res.status}`);
      e.status = res.status;
      throw e;
    }
    return j;
  }

  const FATAL = {
    expired: "This scan link has expired. Get a new one from WhatsApp (send “scan”) or from your class page.",
    finished: "This scan is already finished. To scan more copies, get a new link from WhatsApp (send “scan”) or from your class page.",
    link: "This link is not complete. Open it again from where you got it.",
  };
  function fatal(e) {
    return e && (e.status === 401 || e.status === 400 && e.message === "link" || e.message === "finished");
  }
  function showFatal(e) {
    running = false;
    stopCamera();
    $("#camera").hidden = true;
    $("#end").hidden = true;
    $("#start").hidden = false;
    $("#ready").hidden = true;
    const err = $("#err");
    err.hidden = false;
    err.textContent = FATAL[e.message] || FATAL.expired;
  }

  // ---------- pages kept on the phone until sent (IndexedDB) ----------
  let dbp;
  const db = () =>
    dbp ||= new Promise((ok, no) => {
      const r = indexedDB.open("flairbary-scan", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("items", { keyPath: "key" });
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    });
  async function idb(mode, fn) {
    try {
      const d = await db();
      return await new Promise((ok, no) => {
        const tx = d.transaction("items", mode);
        const req = fn(tx.objectStore("items"));
        tx.oncomplete = () => ok(req && req.result);
        tx.onerror = () => no(tx.error);
      });
    } catch {
      return undefined; // private browsing: keep pages in memory only
    }
  }
  const keyOf = (seq) => `${TOKEN}:${seq}`;
  function keep(it) {
    if (!it.full) return;
    const { urls: _u, ...rest } = it;
    return idb("readwrite", (st) => st.put({ ...rest, key: keyOf(it.seq), token: TOKEN }));
  }
  const forget = (seq) => idb("readwrite", (st) => st.delete(keyOf(seq)));

  // ---------- state ----------
  const S = {
    mode: 1, // pages per photo
    rot: 0,
    nextSeq: 1,
    newCopy: false,
    sound: true,
    items: new Map(),
    copies: 0,
    lastCaptureAt: 0,
    finishing: false,
    finished: false,
    skipped: [], // files that could not be opened
    preparing: false, // chosen files are still being turned into pages
  };
  const live = () => [...S.items.values()].filter((i) => !i.removed).sort((a, b) => a.seq - b.seq);
  const sentAll = (i) => i.uploaded && i.read;

  // ---------- feedback ----------
  let audio;
  function beep(freq = 880) {
    if (!S.sound) return;
    try {
      audio ||= new (window.AudioContext || window.webkitAudioContext)();
      const o = audio.createOscillator(), g = audio.createGain();
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.12, audio.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.12);
      o.connect(g).connect(audio.destination);
      o.start();
      o.stop(audio.currentTime + 0.13);
    } catch { /* no sound */ }
  }
  /** A camera shutter: two short clicks of filtered noise. */
  function shutterSound() {
    if (!S.sound) return;
    try {
      audio ||= new (window.AudioContext || window.webkitAudioContext)();
      const t0 = audio.currentTime;
      const len = Math.floor(audio.sampleRate * 0.05);
      const buf = audio.createBuffer(1, len, audio.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
      for (const [at, gain, freq] of [[0, 0.55, 3200], [0.075, 0.38, 2200]]) {
        const src = audio.createBufferSource();
        src.buffer = buf;
        const f = audio.createBiquadFilter();
        f.type = "bandpass";
        f.frequency.value = freq;
        f.Q.value = 0.8;
        const g = audio.createGain();
        g.gain.value = gain;
        src.connect(f).connect(g).connect(audio.destination);
        src.start(t0 + at);
      }
    } catch { /* no sound */ }
  }
  function say(text) {
    if (!S.sound || !("speechSynthesis" in window)) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-IN";
    u.rate = 1.05;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  }
  let statusText = "";
  function status(text, kind = "") {
    if (text === statusText) return;
    statusText = text;
    const el = $("#status");
    el.textContent = text;
    el.className = `status ${kind}`;
  }
  let whoTimer;
  function who(main, sub, ok) {
    $("#whoMain").textContent = main;
    $("#whoSub").textContent = sub;
    $("#whoTick").textContent = ok ? "✓" : "?";
    const el = $("#who");
    el.className = `who on${ok ? "" : " doubt"}`;
    clearTimeout(whoTimer);
    whoTimer = setTimeout(() => el.classList.remove("on"), 4500);
  }
  function counts() {
    const pages = live().length;
    $("#pages").innerHTML = `${pages}<small>${pages === 1 ? "page" : "pages"}</small>`;
    const waiting = live().filter((i) => !sentAll(i)).length;
    const net = $("#net");
    net.className = `net${navigator.onLine ? "" : " off"}`;
    net.textContent = !navigator.onLine ? `Offline · ${waiting} waiting` : waiting ? `Sending ${waiting}` : pages ? "All sent ✓" : "";
    if (S.finishing) progress();
  }

  // ---------- camera ----------
  const video = $("#video");
  let stream, running = false, wake;
  async function startCamera() {
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: "environment" }, width: { ideal: 2048 }, height: { ideal: 1536 }, frameRate: { ideal: 30 } },
      });
    } catch {
      $("#err").hidden = false;
      $("#err").textContent =
        "The camera could not start. Allow the camera for this page in your browser settings, or choose photos instead.";
      return false;
    }
    video.srcObject = stream;
    await video.play().catch(() => {});
    const track = stream.getVideoTracks()[0];
    try {
      await track.applyConstraints({ advanced: [{ focusMode: "continuous" }] });
    } catch { /* not supported */ }
    try {
      wake = await navigator.wakeLock?.request("screen");
    } catch { /* screen may sleep */ }
    running = true;
    lastT = 0;
    requestAnimationFrame(tick);
    return true;
  }
  function stopCamera() {
    running = false;
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    wake?.release?.().catch(() => {});
  }
  function applyRotation() {
    const r = S.rot;
    const side = r % 180 !== 0;
    const k = side ? Math.min(innerWidth / innerHeight, innerHeight / innerWidth) : 1;
    video.style.transform = `rotate(${r}deg) scale(${k})`;
  }

  // ---------- deciding when a page is ready ----------
  // A page is taken when: the picture moved a lot since the last page (a page was turned), it has settled for a
  // moment, it differs from the last page taken, it is bright enough, and it is not blurred. "Settled" adapts to the
  // phone: the shake of a hand-held phone and the camera's own noise are learned, so a page is taken without the
  // shutter. A picture that stays nearly settled for a second is taken too.
  const NEW = 3, STILL_MS = 320, RELAXED_MS = 900, DARK = 38;
  let noise = 1.4; // usual frame-to-frame change while nothing moves
  const stillT = () => Math.min(6, Math.max(1.8, noise * 2.2));
  const turnT = () => Math.max(6.5, stillT() * 2.6);
  let nearMs = 0;
  const small = document.createElement("canvas");
  const sctx = small.getContext("2d", { willReadFrequently: true });
  const mid = document.createElement("canvas");
  const mctx = mid.getContext("2d", { willReadFrequently: true });
  let prev = null, lastShot = null, stillMs = 0, peak = 99, lastT = 0, blurMs = 0, busy = false, lastTick = 0;
  const sharpHist = [];

  function gray() {
    const vw = video.videoWidth, vh = video.videoHeight;
    const w = 64, h = Math.max(16, Math.round((64 * vh) / vw));
    small.width = w;
    small.height = h;
    sctx.drawImage(video, 0, 0, w, h);
    const d = sctx.getImageData(0, 0, w, h).data;
    const g = new Uint8Array(w * h);
    let sum = 0;
    for (let i = 0, j = 0; i < d.length; i += 4, j++) {
      const v = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8;
      g[j] = v;
      sum += v;
    }
    return { g, mean: sum / g.length };
  }
  function diff(a, b) {
    if (!a || !b || a.length !== b.length) return 255;
    let s = 0;
    for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
    return s / a.length;
  }
  /** Difference that ignores a change in overall brightness (the camera adjusting its exposure). */
  function pageDiff(a, b) {
    if (!a || !b || a.length !== b.length) return 255;
    let ma = 0, mb = 0;
    for (let i = 0; i < a.length; i++) {
      ma += a[i];
      mb += b[i];
    }
    ma /= a.length;
    mb /= b.length;
    let s = 0;
    for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - ma - (b[i] - mb));
    return s / a.length;
  }
  function sharpness() {
    const vw = video.videoWidth, vh = video.videoHeight;
    const cw = 320, ch = Math.max(40, Math.round((cw * vh) / vw));
    mid.width = cw;
    mid.height = ch;
    mctx.drawImage(video, 0, 0, cw, ch);
    const d = mctx.getImageData(0, 0, cw, ch).data;
    const g = new Float32Array(cw * ch);
    for (let i = 0, j = 0; i < d.length; i += 4, j++) g[j] = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
    let s = 0, s2 = 0, n = 0;
    for (let y = 1; y < ch - 1; y++) {
      for (let x = 1; x < cw - 1; x++) {
        const i = y * cw + x;
        const l = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - cw] - g[i + cw];
        s += l;
        s2 += l * l;
        n++;
      }
    }
    const m = s / n;
    return s2 / n - m * m;
  }
  const median = (a) => {
    const s = [...a].sort((x, y) => x - y);
    return s.length ? s[Math.floor(s.length / 2)] : 0;
  };

  function tick(t) {
    if (!running) return;
    requestAnimationFrame(tick);
    if (t - lastTick < 60) return; // about 15 checks a second
    lastTick = t;
    const dt = lastT ? Math.min(250, t - lastT) : 0;
    lastT = t;
    if (video.readyState >= 2 && video.videoWidth && !busy) {
      const { g, mean } = gray();
      const motion = pageDiff(g, prev); // ignores the camera changing its brightness
      prev = g;
      if (motion < stillT() * 1.2) noise = noise * 0.97 + Math.min(motion, 4) * 0.03;
      const STILL = stillT(), TURN = turnT();
      if (motion > TURN) peak = Math.max(peak, motion);
      stillMs = motion < STILL ? stillMs + dt : 0;
      nearMs = motion < STILL * 1.8 ? nearMs + dt : 0;
      const novel = pageDiff(g, lastShot);
      const settled = stillMs >= STILL_MS || nearMs >= RELAXED_MS;
      if (mean < DARK) status("More light needed", "warn");
      else if (!settled) {
        if (motion >= STILL) status(peak >= TURN ? "Hold still…" : "Turn the page");
      } else if (peak < TURN || novel < NEW) status(S.newCopy ? "Next page starts a new copy" : "Turn the page");
      else {
        const sh = sharpness();
        const med = median(sharpHist);
        if (sharpHist.length >= 3 && sh < med * 0.4 && blurMs < 1500) {
          blurMs += dt;
          status("Blurry: hold still", "warn");
        } else {
          blurMs = 0;
          sharpHist.push(sh);
          if (sharpHist.length > 15) sharpHist.shift();
          capture(g);
        }
      }
    }
  }

  // ---------- taking a page ----------
  function frameCanvas() {
    const vw = video.videoWidth, vh = video.videoHeight;
    const side = S.rot % 180 !== 0;
    const c = document.createElement("canvas");
    c.width = side ? vh : vw;
    c.height = side ? vw : vh;
    const x = c.getContext("2d");
    x.translate(c.width / 2, c.height / 2);
    x.rotate((S.rot * Math.PI) / 180);
    x.drawImage(video, -vw / 2, -vh / 2, vw, vh);
    return c;
  }
  function halves(c) {
    const w = Math.floor(c.width / 2);
    return [0, w].map((x0) => {
      const h = document.createElement("canvas");
      h.width = w;
      h.height = c.height;
      h.getContext("2d").drawImage(c, x0, 0, w, c.height, 0, 0, w, c.height);
      return h;
    });
  }
  function scaledTo(c, maxSide) {
    const k = Math.min(1, maxSide / Math.max(c.width, c.height));
    if (k === 1) return c;
    const s = document.createElement("canvas");
    s.width = Math.round(c.width * k);
    s.height = Math.round(c.height * k);
    const x = s.getContext("2d");
    x.imageSmoothingQuality = "high";
    x.drawImage(c, 0, 0, s.width, s.height);
    return s;
  }
  const jpeg = (c, q) => new Promise((ok) => c.toBlob((b) => ok(b), "image/jpeg", q));
  function topStrip(c) {
    const h = Math.round(c.height * 0.3);
    const s = document.createElement("canvas");
    s.width = 900;
    s.height = Math.max(60, Math.round((h * 900) / c.width));
    s.getContext("2d").drawImage(c, 0, 0, c.width, h, 0, 0, s.width, s.height);
    return jpeg(s, 0.8);
  }

  // Pages are rotated, shrunk and made into JPEG files in a background worker, so the camera never stutters.
  const WORKER_SRC = `
    const enc = (c, q) => c.convertToBlob({ type: "image/jpeg", quality: q });
    function scaled(src, w0, h0, max) {
      const k = Math.min(1, max / Math.max(w0, h0));
      const c = new OffscreenCanvas(Math.round(w0 * k), Math.round(h0 * k));
      const x = c.getContext("2d");
      x.imageSmoothingQuality = "high";
      x.drawImage(src, 0, 0, c.width, c.height);
      return c;
    }
    onmessage = async (e) => {
      const { id, bmp, rot, halves } = e.data;
      try {
        const side = rot % 180 !== 0;
        const W = side ? bmp.height : bmp.width, H = side ? bmp.width : bmp.height;
        const k = Math.min(1, 2000 / Math.max(W, H));
        const full = new OffscreenCanvas(Math.round(W * k), Math.round(H * k));
        const x = full.getContext("2d");
        x.imageSmoothingQuality = "high";
        x.translate(full.width / 2, full.height / 2);
        x.rotate((rot * Math.PI) / 180);
        x.scale(k, k);
        x.drawImage(bmp, -bmp.width / 2, -bmp.height / 2);
        bmp.close();
        const parts = [];
        const pieces = halves ? [0, 1] : [null];
        for (const p of pieces) {
          let c = full;
          if (p !== null) {
            const w = Math.floor(full.width / 2);
            c = new OffscreenCanvas(w, full.height);
            c.getContext("2d").drawImage(full, p * w, 0, w, full.height, 0, 0, w, full.height);
          }
          const sh = Math.round(c.height * 0.3);
          const strip = new OffscreenCanvas(900, Math.max(60, Math.round((sh * 900) / c.width)));
          strip.getContext("2d").drawImage(c, 0, 0, c.width, sh, 0, 0, strip.width, strip.height);
          parts.push({
            full: await enc(c, 0.74),
            thumb: await enc(scaled(c, c.width, c.height, 240), 0.6),
            strip: await enc(strip, 0.8),
          });
        }
        postMessage({ id, parts });
      } catch (err) {
        postMessage({ id, error: String(err) });
      }
    };`;
  let worker = null;
  try {
    if (typeof OffscreenCanvas !== "undefined" && new OffscreenCanvas(1, 1).convertToBlob) {
      worker = new Worker(URL.createObjectURL(new Blob([WORKER_SRC], { type: "text/javascript" })));
    }
  } catch { worker = null; }
  const waiting = new Map();
  let jobId = 0;
  if (worker) {
    worker.onmessage = (e) => {
      const w = waiting.get(e.data.id);
      waiting.delete(e.data.id);
      if (w) e.data.error ? w.no(new Error(e.data.error)) : w.ok(e.data.parts);
    };
  }
  function encode(bmp, rot, twoPages) {
    return new Promise((ok, no) => {
      const id = ++jobId;
      waiting.set(id, { ok, no });
      worker.postMessage({ id, bmp, rot, halves: twoPages }, [bmp]);
    });
  }
  /** Adds pages whose files are ready (from the worker or the main thread), in the order they were taken. */
  function addPrepared(seqs, parts) {
    parts.forEach((p, i) => {
      const it = { seq: seqs[i], newCopy: seqs.newCopy && i === 0, ...p, prepared: false, uploaded: false, read: false, readTries: 0, at: Date.now() };
      S.items.set(it.seq, it);
      keep(it);
      const last = $("#last");
      last.style.display = "block";
      last.style.backgroundImage = `url(${URL.createObjectURL(it.thumb)})`;
    });
    counts();
    kick();
  }
  function takeSeqs(n) {
    const seqs = Array.from({ length: n }, () => S.nextSeq++);
    seqs.newCopy = S.newCopy;
    if (S.newCopy) setNewCopy(false);
    try {
      localStorage.setItem(`fbscan:${TOKEN}`, String(S.nextSeq));
    } catch { /* private mode */ }
    return seqs;
  }

  async function addPage(c) {
    const seq = S.nextSeq++;
    try {
      localStorage.setItem(`fbscan:${TOKEN}`, String(S.nextSeq));
    } catch { /* private mode */ }
    const it = {
      seq,
      newCopy: S.newCopy,
      full: await jpeg(scaledTo(c, 2000), 0.72),
      thumb: await jpeg(scaledTo(c, 240), 0.6),
      strip: await topStrip(c),
      prepared: false,
      uploaded: false,
      read: false,
      readTries: 0,
      at: Date.now(),
    };
    if (S.newCopy) setNewCopy(false);
    S.items.set(seq, it);
    keep(it);
    const last = $("#last");
    last.style.display = "block";
    last.style.backgroundImage = `url(${URL.createObjectURL(it.thumb)})`;
    counts();
    kick();
  }

  async function capture(g) {
    busy = true;
    lastShot = g || lastShot;
    peak = 0;
    stillMs = 0;
    S.lastCaptureAt = Date.now();
    const f = $("#flash");
    f.classList.remove("on");
    void f.offsetWidth;
    f.classList.add("on");
    shutterSound();
    navigator.vibrate?.(25);
    status("✓ Captured", "ok");
    if (worker) {
      // Only grabbing the frame waits; shrinking and saving happen in the background.
      let bmp = null;
      try {
        bmp = await createImageBitmap(video);
      } catch { /* fall back below */ }
      busy = false;
      if (bmp) {
        const seqs = takeSeqs(S.mode === 2 ? 2 : 1);
        encode(bmp, S.rot, S.mode === 2).then((parts) => addPrepared(seqs, parts)).catch(() => {
          status("That page didn't save: take it again", "warn");
          lastShot = null;
          peak = 99;
        });
        return;
      }
      busy = true;
    }
    try {
      const frame = frameCanvas();
      for (const c of S.mode === 2 ? halves(frame) : [frame]) await addPage(c);
    } finally {
      busy = false;
    }
  }

  // ---------- sending ----------
  // Three lanes run side by side: getting upload links, uploading pages (three at a time), and reading the tops of
  // pages for the roll number (three pages in one image). Uploading never waits for reading.
  const lanes = { prep: false, up: false, read: false };
  let retryTimer = null;
  function kick() {
    if (!navigator.onLine) return counts();
    if (!lanes.prep) lanePrep();
    if (!lanes.up) laneUp();
    if (!lanes.read) laneRead();
  }
  function laneFailed(e) {
    if (fatal(e)) return showFatal(e);
    counts();
    clearTimeout(retryTimer);
    retryTimer = setTimeout(kick, 2500);
  }
  const ordered = () => [...S.items.values()].sort((a, b) => a.seq - b.seq);
  async function put(url, blob) {
    const r = await fetch(url, { method: "PUT", headers: { "content-type": "image/jpeg", "x-upsert": "true" }, body: blob });
    if (!r.ok) {
      const e = new Error(`upload ${r.status}`);
      e.upload = r.status;
      throw e;
    }
  }
  async function sent(i) {
    if (!sentAll(i)) return keep(i);
    delete i.full;
    delete i.thumb;
    delete i.strip;
    await forget(i.seq);
  }
  function b64(blob) {
    return new Promise((ok) => {
      const r = new FileReader();
      r.onload = () => ok(String(r.result).split(",")[1]);
      r.readAsDataURL(blob);
    });
  }
  async function composite(blobs) {
    const imgs = await Promise.all(blobs.map((b) => createImageBitmap(b)));
    const bar = 28, w = 900;
    const c = document.createElement("canvas");
    c.width = w;
    c.height = imgs.reduce((h, im) => h + Math.round((im.height * w) / im.width), 0) + bar * (imgs.length - 1);
    const x = c.getContext("2d");
    x.fillStyle = "#000";
    x.fillRect(0, 0, c.width, c.height);
    let y = 0;
    for (const im of imgs) {
      const h = Math.round((im.height * w) / im.width);
      x.drawImage(im, 0, y, w, h);
      y += h + bar;
    }
    return await b64(await jpeg(c, 0.8));
  }
  function showWho(x) {
    if (!x.first_page) return;
    S.copies++;
    const m = x.match;
    if (m && m.ok) {
      const main = `Roll ${m.roll}${m.name ? ` · ${m.name}` : ""}`;
      who(main, m.new_student ? "New student, added to the class list" : "New copy", true);
      say(`Roll ${m.roll}${m.name ? `, ${m.name}` : ""}`);
    } else {
      const guess = m && (m.roll || m.name) ? `Roll ${m.roll || "?"}${m.name ? ` · ${m.name}` : ""}?` : "New copy";
      who(guess, "Could not read the roll number for certain. The teacher can fix it later.", false);
      beep(440);
    }
  }
  async function readTops(batch) {
    let r;
    try {
      r = await call("read", { seqs: batch.map((b) => b.seq), image: await composite(batch.map((b) => b.strip)) });
    } catch (e) {
      if (e.message === "already read") r = { results: [] };
      else if (fatal(e)) throw e;
      else {
        // The server reads these pages itself when the scan is sorted.
        for (const b of batch) if (++b.readTries >= 2 || S.finishing) b.read = true;
        for (const b of batch) await sent(b);
        throw e;
      }
    }
    for (const b of batch) {
      b.read = true;
      await sent(b);
    }
    for (const x of r.results) showWho(x);
  }
  async function lanePrep() {
    lanes.prep = true;
    try {
      for (;;) {
        const list = ordered();
        const undo = list.find((i) => i.removed && i.prepared && !i.undone);
        if (undo) {
          await call("undo", { seq: undo.seq });
          undo.undone = true;
          await forget(undo.seq);
          continue;
        }
        const prep = list.filter((i) => !i.prepared && !i.removed).slice(0, 12);
        if (!prep.length) break;
        const r = await call("prepare", { items: prep.map((i) => ({ seq: i.seq, new_copy: i.newCopy })) });
        for (const i of prep) {
          i.urls = r.urls[i.seq];
          i.prepared = true;
        }
        if (!lanes.up) laneUp();
      }
      lanes.prep = false;
    } catch (e) {
      lanes.prep = false;
      return laneFailed(e);
    }
    finishCheck();
  }
  async function upOne(i) {
    try {
      await Promise.all([put(i.urls.full, i.full), put(i.urls.thumb, i.thumb)]);
      return true;
    } catch (e) {
      if (e.upload && e.upload < 500) {
        i.prepared = false; // the upload link expired: ask for a new one
        i.urls = null;
      }
      return false;
    }
  }
  async function laneUp() {
    lanes.up = true;
    try {
      for (;;) {
        counts();
        const up = ordered().filter((i) => !i.uploaded && !i.removed && i.full && i.urls).slice(0, 3);
        if (!up.length) break;
        const ok = await Promise.all(up.map(upOne));
        const done = up.filter((_, k) => ok[k]);
        if (done.length) {
          await call("uploaded", { seqs: done.map((i) => i.seq) });
          for (const i of done) {
            i.uploaded = true;
            if (S.finishing) i.read = true; // the server reads the rest when the scan is sorted
            await sent(i);
          }
        }
        if (done.length < up.length) throw new Error("upload");
      }
      lanes.up = false;
    } catch (e) {
      lanes.up = false;
      if (ordered().some((i) => !i.prepared && !i.removed) && !lanes.prep) lanePrep();
      return laneFailed(e);
    }
    counts();
    finishCheck();
  }
  async function laneRead() {
    lanes.read = true;
    try {
      for (;;) {
        if (S.finishing) break; // when finishing, sending the pages is all that matters
        // Page tops are read three to an image (a third of the cost); a lone page waits up to 3 s for company.
        const toRead = ordered().filter((i) => !i.read && !i.removed && i.strip);
        if (!toRead.length) break;
        const waited = Date.now() - (toRead[0].at || 0);
        if (toRead.length < 3 && waited < 3000 && running) {
          await sleep(400);
          continue;
        }
        await readTops(toRead.slice(0, 3));
      }
      lanes.read = false;
    } catch (e) {
      lanes.read = false;
      return laneFailed(e);
    }
    finishCheck();
  }
  function finishCheck() {
    counts();
    if (S.finishing) finishStep();
  }
  addEventListener("online", kick);
  addEventListener("offline", counts);

  // ---------- controls ----------
  function setNewCopy(on) {
    S.newCopy = on;
    $("#newcopy").setAttribute("aria-pressed", String(on));
  }
  $("#newcopy").addEventListener("click", () => setNewCopy(!S.newCopy));
  $("#sound").addEventListener("click", () => {
    S.sound = !S.sound;
    $("#sound").setAttribute("aria-pressed", String(S.sound));
  });
  $("#rotate").addEventListener("click", () => {
    S.rot = (S.rot + 90) % 360;
    applyRotation();
  });
  $("#shutter").addEventListener("click", () => {
    if (!busy && video.videoWidth) capture(gray().g);
  });
  $("#undo").addEventListener("click", () => {
    const l = live();
    const it = l[l.length - 1];
    if (!it) return;
    it.removed = true;
    if (!it.prepared) {
      S.items.delete(it.seq);
      forget(it.seq);
    }
    lastShot = null; // the page under the camera is taken again
    peak = 99;
    status("Last page removed");
    counts();
    kick();
  });
  $("#finish").addEventListener("click", () => finish());
  $("#close").addEventListener("click", () => {
    window.close(); // works when Flairbary opened the scanner
    setTimeout(() => { location.href = "/app.html#/papers"; }, 300);
  });
  $("#back").addEventListener("click", async () => {
    S.finishing = false;
    $("#end").hidden = true;
    $("#camera").hidden = false;
    await startCamera();
  });
  addEventListener("resize", applyRotation);

  // ---------- finishing ----------
  function progress() {
    const all = live();
    const done = all.filter((i) => i.uploaded).length;
    $("#endCount").textContent = all.length;
    $("#endBar").style.width = `${all.length ? Math.round((100 * done) / all.length) : 100}%`;
    $("#endNote").textContent = navigator.onLine
      ? (done < all.length ? `${all.length - done} still to send.` : "")
      : "Waiting for the internet. Keep this page open; sending carries on by itself.";
  }
  async function finish() {
    if (!live().length && !waiting.size) {
      stopCamera();
      $("#camera").hidden = true;
      $("#start").hidden = false;
      return;
    }
    stopCamera();
    S.finishing = true;
    $("#camera").hidden = true;
    $("#end").hidden = false;
    $("#back").hidden = false;
    $("#endTitle").textContent = "Saving the pages";
    $("#endText").textContent = "pages. Keep this page open until it says saved.";
    // Pages still being made into files are waited for, so nothing taken is lost.
    while (waiting.size) await sleep(100);
    for (const i of live()) if (i.uploaded && !i.read) { i.read = true; await sent(i); }
    progress();
    kick();
    finishStep();
  }
  let finishing = false;
  async function finishStep() {
    if (S.finished || finishing || S.preparing || waiting.size || live().some((i) => !i.uploaded)) return;
    finishing = true;
    try {
      await call("done");
    } catch (e) {
      finishing = false;
      if (fatal(e)) return showFatal(e);
      await sleep(3000);
      return finishStep();
    }
    S.finished = true;
    for (const i of live()) await forget(i.seq);
    try {
      localStorage.removeItem(`fbscan:${TOKEN}`);
    } catch { /* ignore */ }
    $("#endTitle").textContent = "Saved";
    $("#endText").textContent =
      "pages saved. Marking starts now; the sorted list is ready in a few minutes on your Flairbary page.";
    $("#close").hidden = false;
    $("#endNote").textContent = S.skipped.length
      ? `Could not open: ${S.skipped.join(", ")}. Check the internet and choose ${S.skipped.length === 1 ? "it" : "them"} again with the same link.`
      : "";
    $("#back").hidden = true;
    beep(660);
  }

  // ---------- photos or a PDF instead of the camera ----------
  let pdfjs;
  function loadPdfJs() {
    return pdfjs ||= new Promise((ok, no) => {
      const s = document.createElement("script");
      s.src = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
      s.onload = () => {
        window.pdfjsLib.GlobalWorkerOptions.workerSrc =
          "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
        ok(window.pdfjsLib);
      };
      s.onerror = () => no(new Error("pdf"));
      document.head.appendChild(s);
    });
  }
  async function fromFiles(files) {
    const list = [...files].sort((a, b) => a.lastModified - b.lastModified || a.name.localeCompare(b.name));
    S.finishing = true;
    S.preparing = true;
    $("#start").hidden = true;
    $("#end").hidden = false;
    $("#endTitle").textContent = "Preparing the pages";
    for (const f of list) {
      if (f.type === "application/pdf" || /\.pdf$/i.test(f.name)) {
        let lib;
        try {
          lib = await loadPdfJs();
        } catch {
          S.skipped.push(f.name);
          continue;
        }
        const pdf = await lib.getDocument({ data: await f.arrayBuffer() }).promise;
        for (let p = 1; p <= pdf.numPages; p++) {
          const page = await pdf.getPage(p);
          const vp = page.getViewport({ scale: 1 });
          const view = page.getViewport({ scale: Math.min(3, 1700 / vp.width) });
          const c = document.createElement("canvas");
          c.width = Math.round(view.width);
          c.height = Math.round(view.height);
          await page.render({ canvasContext: c.getContext("2d"), viewport: view }).promise;
          for (const h of S.mode === 2 && c.width > c.height ? halves(c) : [c]) await addPage(h);
          $("#endCount").textContent = live().length;
        }
      } else if (f.type.startsWith("image/")) {
        let bmp;
        try {
          bmp = await createImageBitmap(f);
        } catch {
          S.skipped.push(f.name);
          continue;
        }
        const c = document.createElement("canvas");
        c.width = bmp.width;
        c.height = bmp.height;
        c.getContext("2d").drawImage(bmp, 0, 0);
        for (const h of S.mode === 2 ? halves(c) : [c]) await addPage(h);
        $("#endCount").textContent = live().length;
      }
    }
    S.preparing = false;
    if (!live().length) {
      $("#endTitle").textContent = "Nothing to send";
      $("#endNote").textContent = `Could not open: ${S.skipped.join(", ") || "the chosen files"}. Check the internet and try again.`;
      S.finishing = false;
      return;
    }
    $("#endTitle").textContent = "Sending the pages";
    progress();
    kick();
  }

  // ---------- start ----------
  document.querySelectorAll(".mode button").forEach((b) =>
    b.addEventListener("click", () => {
      S.mode = Number(b.dataset.mode);
      document.querySelectorAll(".mode button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    })
  );
  $("#go").addEventListener("click", async () => {
    beep(0.0001); // unlocks sound on phones
    try { audio && audio.resume(); } catch { /* ignore */ }
    $("#err").hidden = true;
    $("#start").hidden = true;
    $("#camera").hidden = false;
    $("#fold").hidden = S.mode !== 2;
    status("Starting camera…");
    if (!(await startCamera())) {
      $("#camera").hidden = true;
      $("#start").hidden = false;
      return;
    }
    status("Put the first copy under the camera");
  });
  $("#pick").addEventListener("click", () => $("#files").click());
  $("#files").addEventListener("change", (e) => e.target.files.length && fromFiles(e.target.files));

  async function init() {
    if (!/^[0-9a-f]{48}$/.test(TOKEN) || !hash.get("api")) return showFatal({ message: "link" });
    let info;
    try {
      info = await call("info");
    } catch (e) {
      if (fatal(e)) return showFatal(e);
      $("#label").textContent = "No internet. Open this link again when you are online.";
      return;
    }
    for (const id of ["#label", "#label2", "#label3"]) $(id).textContent = info.label;
    if (info.single) {
      // A parent scanning their own child's answer pages: no roll numbers, no "new student".
      $("#scanTitle").textContent = "Scan the answer pages";
      $("#howFirst").textContent = "Lay the first answer page under it. Scan the pages in order; every page is your child's.";
      const nc = $("#newcopy");
      if (nc) nc.hidden = true;
    }
    let stored = 1;
    try {
      stored = Number(localStorage.getItem(`fbscan:${TOKEN}`) || 1);
    } catch { /* ignore */ }
    const kept = ((await idb("readonly", (st) => st.getAll())) || []).filter((x) => x.token === TOKEN);
    S.nextSeq = Math.max(info.next_seq, stored, ...kept.map((k) => k.seq + 1));
    for (const k of kept) S.items.set(k.seq, { ...k, prepared: false, readTries: 0 });
    if (info.status !== "open") return showFatal({ message: "finished" });
    $("#ready").hidden = false;
    if (info.pages || kept.length) {
      $("#resume").hidden = false;
      $("#resume").textContent = `${Math.max(info.pages, kept.length)} pages already scanned for this test. New pages are added after them.`;
    }
    if (kept.length) kick();
  }
  init();
})();
