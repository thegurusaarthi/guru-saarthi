// Flairbary admin: prices, limits and switches; WhatsApp messages. Uses the helpers admin.js puts on window.FBA.
(() => {
  "use strict";
  const A = window.FBA;
  const { esc } = A;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const inr = (n) => `₹${Number(n).toLocaleString("en-IN")}`;
  const fmt = (d, v) => (d.type === "switch" ? (v ? "on" : "off") : d.type === "rupees" ? inr(v) : d.type === "percent" ? `${v}%` : Number(v).toLocaleString("en-IN"));

  // ---------- prices, limits and switches ----------
  let CFG = [];
  async function drawSettings() {
    const root = $("#sec-settings");
    CFG = (await A.call("config_view")).settings;
    const groups = [...new Set(CFG.map((d) => d.group))];
    root.innerHTML = `<h1>Prices, limits and switches</h1>
      <p class="lead">Every price Flairbary charges, the limits of each plan, and features you can switch off. A change is used straight away: in new payment links (renewals too), in the limits, in WhatsApp messages and on the website. Tell families before you raise a price. Each save can be undone from the Activity log.</p>
      ${groups.map((g) => `<div class="card"><h2>${esc(g)}</h2><table><tbody>${CFG.filter((d) => d.group === g).map((d) => `<tr>
        <td style="width:52%">${esc(d.label)}${d.help ? `<br><small class="muted">${esc(d.help)}</small>` : ""}</td>
        <td>${d.type === "switch"
          ? `<label class="check"><input type="checkbox" data-cfg-key="${d.key}"${d.value ? " checked" : ""}> ${d.value ? "On" : "Off"}</label>`
          : `<span class="row" style="gap:4px">${d.type === "rupees" ? "₹" : ""}<input type="number" data-cfg-key="${d.key}" value="${esc(d.value)}" min="${d.min ?? 0}" max="${d.max ?? ""}" step="${d.type === "rupees" ? "1" : "1"}" style="width:120px">${d.type === "percent" ? "%" : ""}</span>`}</td>
        <td class="muted" style="font-size:13.5px">${d.changed ? `<span class="tag warn">changed</span> was ${esc(fmt(d, d.def))} <button class="btn alt" data-cfg-reset="${d.key}" title="Back to ${esc(fmt(d, d.def))}">↺</button>` : ""}</td></tr>`).join("")}</tbody></table></div>`).join("")}
      <div class="card row" style="position:sticky;bottom:10px;justify-content:space-between;box-shadow:0 10px 30px -10px rgba(8,49,63,.45)">
        <span class="muted" id="cfg-diff">No changes yet.</span><span class="row"><button class="btn alt" data-cfg-undo>Undo my typing</button><button class="btn go" data-cfg-save disabled>Save changes</button></span></div>`;
  }
  function cfgChanges() {
    const out = {};
    for (const i of $$("[data-cfg-key]", $("#sec-settings"))) {
      const d = CFG.find((x) => x.key === i.dataset.cfgKey);
      const v = i.type === "checkbox" ? i.checked : Number(i.value);
      if (v !== d.value) out[d.key] = v;
    }
    return out;
  }
  function showDiff() {
    const ch = cfgChanges();
    const keys = Object.keys(ch);
    $("#cfg-diff").innerHTML = keys.length ? keys.map((k) => { const d = CFG.find((x) => x.key === k); return `<b>${esc(d.label)}</b>: ${esc(fmt(d, d.value))} → ${esc(fmt(d, ch[k]))}`; }).join("<br>") : "No changes yet.";
    $("[data-cfg-save]").disabled = !keys.length;
  }
  async function onSettings(e) {
    const r = e.target.closest("[data-cfg-reset]");
    if (r) {
      const d = CFG.find((x) => x.key === r.dataset.cfgReset);
      if (!A.confirmInline(r, "Click again")) return;
      await A.act("config_save", { changes: { [d.key]: null } }, `${d.label}: back to ${fmt(d, d.def)}`);
      return drawSettings();
    }
    if (e.target.closest("[data-cfg-undo]")) return drawSettings();
    const s = e.target.closest("[data-cfg-save]");
    if (s) {
      const ch = cfgChanges();
      const lines = Object.entries(ch).map(([k, v]) => { const d = CFG.find((x) => x.key === k); return `• ${d.label}: ${fmt(d, d.value)} → ${fmt(d, v)}`; });
      if (!confirm(`Save these? They're used straight away.\n\n${lines.join("\n")}`)) return;
      try {
        await A.act("config_save", { changes: ch }, "Saved. In use now; the website shows it within a minute.");
        drawSettings();
      } catch { /* shown */ }
    }
  }

  // ---------- WhatsApp messages ----------
  let MSG = null;
  const LANG = { en: "English", mr: "मराठी", hi: "हिंदी" };
  const human = (k) => k.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
  async function drawMessages() {
    const root = $("#sec-messages");
    MSG = await A.call("messages_view");
    root.innerHTML = `<h1>WhatsApp messages</h1>
      <p class="lead">Every message Flairbary sends on WhatsApp, in English, Marathi and Hindi. Change the wording of any of them; words in curly brackets like <code>{child}</code> are filled in when the message is sent, so keep them. <code>{$price.s_all}</code>-style words show a price or limit from Prices, limits and switches.</p>
      <div class="card row"><input type="search" id="msg-q" placeholder="Find a message: words in it, or its name" style="flex:1 1 300px" aria-label="Find a message">
        <label class="check"><input type="checkbox" id="msg-changed"> Changed ones only</label><span class="muted" id="msg-count"></span></div>
      <div id="msg-list"></div>`;
    listMessages();
  }
  function listMessages() {
    const q = $("#msg-q").value.trim().toLowerCase();
    const only = $("#msg-changed").checked;
    const rows = MSG.messages.filter((m) => {
      const changed = Object.values(m.now).some((v) => v !== null);
      if (only && !changed) return false;
      if (!q) return true;
      return m.key.includes(q.replace(/\s+/g, "_")) || Object.values(m.original).some((v) => String(v).toLowerCase().includes(q)) || Object.values(m.now).some((v) => v && v.toLowerCase().includes(q));
    });
    $("#msg-count").textContent = `${rows.length} of ${MSG.messages.length}`;
    $("#msg-list").innerHTML = rows.slice(0, 150).map((m) => {
      const changed = MSG.langs.filter((l) => m.now[l] !== null);
      return `<details class="card" data-msg="${esc(m.key)}"><summary style="cursor:pointer"><b>${esc(human(m.key))}</b>${changed.length ? ` <span class="tag warn">changed: ${changed.map((l) => LANG[l]).join(", ")}</span>` : ""}
        <br><small class="muted">${esc(String(m.now.en ?? m.original.en ?? "").slice(0, 140))}</small></summary>
        ${m.vars.length ? `<p class="muted" style="font-size:14px">Keep: ${m.vars.map((v) => `<code>{${esc(v)}}</code>`).join(" ")}</p>` : ""}
        ${MSG.langs.map((l) => `<div style="margin-top:12px"><b>${LANG[l]}</b>${m.now[l] !== null ? ` <span class="tag warn">changed</span>` : ""}
          <textarea rows="${Math.min(12, Math.max(3, Math.ceil(String(m.now[l] ?? m.original[l] ?? "").length / 90)))}" data-lang="${l}">${esc(m.now[l] ?? m.original[l] ?? m.original.en ?? "")}</textarea>
          <div class="row" style="margin-top:6px"><button class="btn" data-msg-save="${l}">Save ${LANG[l]}</button>${m.now[l] !== null ? `<button class="btn alt" data-msg-reset="${l}">Back to the original</button>` : ""}</div></div>`).join("")}</details>`;
    }).join("") + (rows.length > 150 ? `<p class="muted">Showing 150; type more to narrow it down.</p>` : "");
  }
  async function onMessages(e) {
    const s = e.target.closest("[data-msg-save], [data-msg-reset]");
    if (!s) return;
    const box = s.closest("[data-msg]");
    const key = box.dataset.msg;
    const lang = s.dataset.msgSave || s.dataset.msgReset;
    const text = s.dataset.msgSave ? $(`textarea[data-lang="${lang}"]`, box).value : null;
    if (s.dataset.msgReset && !A.confirmInline(s, "Click again")) return;
    try {
      await A.act("message_save", { key, lang, text }, text === null ? "Back to the original" : "Saved. WhatsApp uses it within a minute.");
      const m = MSG.messages.find((x) => x.key === key);
      m.now[lang] = text;
      const open = box.open;
      listMessages();
      const again = $(`[data-msg="${CSS.escape(key)}"]`);
      if (again && open) again.open = true;
    } catch { /* shown */ }
  }

  A.sections.settings = {
    open: async () => {
      await drawSettings();
      const root = $("#sec-settings");
      root.addEventListener("input", showDiff);
      root.addEventListener("change", showDiff);
      root.addEventListener("click", onSettings);
    },
  };
  A.sections.messages = {
    open: async () => {
      await drawMessages();
      const root = $("#sec-messages");
      root.addEventListener("input", (e) => { if (e.target.id === "msg-q") listMessages(); });
      root.addEventListener("change", (e) => { if (e.target.id === "msg-changed") listMessages(); });
      root.addEventListener("click", onMessages);
    },
  };
})();
