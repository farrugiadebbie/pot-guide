// Pot Guide: look up Instant Pot Duo Crisp settings, compare pressure foods, ask Claude for new ones.
/* global PRESSURE, AIRFRY */

const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { localStorage.setItem(k, JSON.stringify(v)); },
};

const state = {
  tab: "pressure",
  cat: "All",
  q: "",
  open: new Set(),
  selected: store.get("ipSelected", []),        // keys of pressure foods picked for comparison
  cmp: store.get("ipCmp", {}),                    // key -> { opt, grams }
  custom: store.get("ipCustom", { pressure: [], airfry: [] }),
  view: "list",
  asking: false,
  aiResult: null,
  aiError: "",
};

const keyOf = (it) => (it.ai ? "ai:" : "") + it.name;
const items = (tab) => (tab === "pressure" ? [...PRESSURE, ...state.custom.pressure] : [...AIRFRY, ...state.custom.airfry]);

const EMOJI = { Poultry: "🍗", Beef: "🥩", Pork: "🥓", Lamb: "🐑", Eggs: "🥚", "Rice & grains": "🍚", "Beans & lentils": "🫘",
  Vegetables: "🥕", Seafood: "🦐", Meat: "🍖", Potatoes: "🥔", "Snacks & bakes": "🧁" };
const emoji = (cat) => EMOJI[cat] || "🍽️";
const tint = (cat) => "t" + ([...String(cat)].reduce((a, ch) => a + ch.charCodeAt(0), 0) % 6);
const pressureOf = (it) => it.pressure || "High";
const pressureLabel = (it) => (pressureOf(it) === "Steam" ? "Steam program" : pressureOf(it).toUpperCase() + " pressure");

function timeText(it) {
  if (!it.opts || !it.opts.length) return it.timeText || "—";
  const parts = it.opts.map((o) => `${o.label ? o.label + ": " : ""}${o.min === o.max ? o.min : o.min + "–" + o.max} min`);
  return parts.join(" / ") + (it.per450 ? " per 450 g" : "");
}
const shortTime = (it) => timeText(it) + (it.opts?.length && pressureOf(it) !== "High" ? ` · ${pressureOf(it) === "Steam" ? "Steam" : "LOW"}` : "");

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 2200);
}

/* ---------- list view ---------- */

function renderChips() {
  const cats = ["All", ...new Set(items(state.tab).map((i) => i.cat))];
  if (!cats.includes(state.cat)) state.cat = "All";
  const bar = $("#chips"), scroll = bar.scrollLeft;
  bar.innerHTML = cats.map((c) => `<button class="chip${c === state.cat ? " on" : ""}" data-cat="${esc(c)}">${esc(c)}</button>`).join("");
  bar.scrollLeft = scroll;
}

function detailsHTML(it, tab) {
  const rows = tab === "pressure"
    ? [["Setting", it.opts?.length ? pressureLabel(it) : ""], ["Time", timeText(it)], ["Release", it.release], ["Liquid", it.liquid], ["Safe temp", it.temp], ["Notes", it.notes], ["Source", it.source]]
    : [["Program", it.prog], ["Temp", it.c + "°C"], ["Time", it.time], ["Turn / shake", it.turn], ["Safe temp", it.temp], ["Notes", it.notes], ["Source", it.source]];
  return `<dl class="details">${rows.filter(([, v]) => v && v !== "—").map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>`;
}

function cardHTML(it, tab) {
  const k = keyOf(it);
  const open = state.open.has(tab + k);
  const sel = tab === "pressure" && state.selected.includes(k);
  const badge = it.ai ? `<span class="badge">AI</span>` : "";
  const sum = tab === "pressure"
    ? `<span class="big">${esc(shortTime(it))}</span> · ${esc(it.release)}`
    : `${esc(it.prog)} · <span class="big">${esc(it.c)}°C</span> · <span class="big">${esc(it.time)}</span>`;
  const pick = tab === "pressure" && it.opts && it.opts.length
    ? `<button class="pick" data-pick="${esc(k)}" aria-label="${sel ? "Remove from" : "Add to"} comparison">${sel ? "✓" : "+"}</button>` : "";
  return `<li class="card${sel ? " sel" : ""}">
    <div class="card-head">
      <span class="bubble ${tint(it.cat)}" aria-hidden="true">${emoji(it.cat)}</span>
      <button class="card-main" data-open="${esc(tab + k)}" aria-expanded="${open}">
        <div class="name">${esc(it.name)}${badge}</div><div class="sum">${sum}</div>
      </button>${pick}
    </div>${open ? detailsHTML(it, tab) : ""}</li>`;
}

function renderList() {
  const q = state.q.trim().toLowerCase();
  const list = items(state.tab).filter((i) => (state.cat === "All" || i.cat === state.cat) && (!q || (i.name + " " + i.cat).toLowerCase().includes(q)));
  $("#list").innerHTML = list.map((i) => cardHTML(i, state.tab)).join("") || `<li class="empty">No match in the guide.</li>`;
  renderAsk(q, list.length);
}

function renderAsk(q, count) {
  const el = $("#ask");
  const label = state.tab === "pressure" ? "pressure cook" : "air fry";
  let html = "";
  if (q) {
    html = `<div class="ask-box"><p>${count ? "Not the one you want?" : "Not in the guide yet."} Ask Claude for ${label} settings for “${esc(state.q.trim())}”.</p>
      <button class="btn" id="askBtn" ${state.asking ? "disabled" : ""}>${state.asking ? "Looking up…" : "Ask Claude"}</button>`;
    if (state.aiError) html += `<p class="err">${esc(state.aiError)}</p>`;
    if (state.aiResult && state.aiResult.tab === state.tab) {
      const r = state.aiResult.item;
      html += `<div class="result"><ul class="list">${cardHTML(r, state.tab)}</ul>
        <p class="note">AI-suggested, not from the official Instant Pot charts. Check the safe internal temperature with a thermometer.</p>
        <div class="row"><button class="btn" id="saveAi">Save to my guide</button><button class="btn ghost" id="dropAi">Discard</button></div></div>`;
    }
    html += `</div>`;
  } else {
    html = `<p class="small" style="text-align:center">Can't find a food? Type it in the search box and ask Claude.</p>`;
  }
  el.innerHTML = html;
}

/* ---------- compare view ---------- */

function cmpFor(it) {
  const k = keyOf(it);
  const c = state.cmp[k] || {};
  return { opt: Math.min(c.opt ?? 0, it.opts.length - 1), grams: c.grams ?? (/whole/i.test(it.name) ? 1500 : 900) };
}

function minutes(it) {
  const { opt, grams } = cmpFor(it);
  const o = it.opts[opt];
  const f = it.per450 ? Math.max(grams, 1) / 450 : 1;
  return { lo: Math.max(1, Math.round(o.min * f)), hi: Math.max(1, Math.round(o.max * f)) };
}

function renderCompare() {
  const all = items("pressure");
  const sel = state.selected.map((k) => all.find((i) => keyOf(i) === k)).filter(Boolean);
  if (!sel.length) { $("#compare").innerHTML = `<p class="empty">Tap + on foods in the Pressure tab to compare them here.</p>`; return; }

  const allRows = sel.map((it) => ({ it, ...minutes(it) })).sort((a, b) => b.hi - a.hi);
  // Plan one cook at a single setting (HIGH if anything needs it); other settings are cooked separately.
  const levels = [...new Set(allRows.map((r) => pressureOf(r.it)))];
  const level = levels.includes("High") ? "High" : levels[0];
  const rows = allRows.filter((r) => pressureOf(r.it) === level);
  const apart = allRows.filter((r) => pressureOf(r.it) !== level);
  const T = rows[0].hi;

  // Group by when each food goes in (offset from start), longest first.
  const groups = [];
  for (const r of rows) {
    const off = T - r.hi;
    const g = groups.find((x) => x.off === off);
    g ? g.items.push(r) : groups.push({ off, items: [r] });
  }
  groups.sort((a, b) => a.off - b.off);
  const how = level === "Steam" ? "use the Steam program" : `pressure cook on ${level.toUpperCase()}`;
  const steps = groups.map((g, i) => {
    const dur = (groups[i + 1]?.off ?? T) - g.off;
    const names = g.items.map((r) => r.it.name).join(", ");
    return i === 0
      ? `Put in <b>${esc(names)}</b>. Seal and ${how} for <b>${dur} min</b>.`
      : `Quick release, add <b>${esc(names)}</b>, re-seal and pressure cook for <b>${dur} min</b> more.`;
  });
  const nat = rows.some((r) => /^natural/i.test(r.it.release));
  const quick = rows.some((r) => /^quick/i.test(r.it.release));
  let finish;
  if (nat && quick) finish = "Release: the foods need different releases. Quick release protects the vegetables/seafood; natural release suits the meat, beans or grains. Usually best: natural release, but cook the quick-release foods separately or for 1 min less.";
  else if (nat) finish = "Release: natural release (as long as the longest food in the list says).";
  else finish = "Release: quick release straight away.";
  steps.push(esc(finish));

  const summary = `<div class="cmp-summary">
    <h2>Cooking together: ${T} min${level === "Steam" ? " on Steam" : ` at ${level.toUpperCase()}`}</h2>
    ${apart.length ? `<p class="note">Cook separately: ${apart.map((r) => `<b>${esc(r.it.name)}</b> (${pressureOf(r.it) === "Steam" ? "Steam" : "LOW"}, ${r.lo === r.hi ? r.hi : r.lo + "–" + r.hi} min)`).join(", ")}. ${level === "High" ? "HIGH pressure would overcook them." : ""}</p>` : ""}
    <p>${groups.length > 1 ? `Staged plan, so nothing overcooks. Each re-seal takes a few minutes to come back to pressure, and earlier foods keep cooking meanwhile.` : "Everything takes the same time, so it can all go in together."}</p>
    <ol class="plan">${steps.map((s, i) => `<li data-n="${i + 1}">${s}</li>`).join("")}</ol>
    <p class="small">Use at least 375 ml thin liquid (500 ml in the 8 L pot). Use the trivet or steamer basket to keep foods apart. If you'd rather not stage it, cook everything for ${T} min, but the shorter-time foods will be very soft.</p>
  </div>`;

  const cards = allRows.map(({ it, lo, hi }) => {
    const inPlan = pressureOf(it) === level;
    const k = keyOf(it);
    const { opt, grams } = cmpFor(it);
    const optSel = it.opts.length > 1
      ? `<label>Type <select data-opt="${esc(k)}">${it.opts.map((o, i) => `<option value="${i}"${i === opt ? " selected" : ""}>${esc(o.label)}</option>`).join("")}</select></label>` : "";
    const weight = it.per450
      ? `<label>Weight <input type="number" inputmode="numeric" min="100" step="50" value="${grams}" data-grams="${esc(k)}"> g</label>` : "";
    return `<div class="cmp-card">
      <div class="cmp-top"><div class="name"><span class="bubble sm ${tint(it.cat)}" aria-hidden="true">${emoji(it.cat)}</span>${esc(it.name)}${it.ai ? `<span class="badge">AI</span>` : ""}</div>
      <div class="cmp-time">${lo === hi ? hi : lo + "–" + hi} min${pressureOf(it) !== "High" ? `<small>${pressureOf(it) === "Steam" ? "Steam" : "LOW"}</small>` : ""}</div></div>
      ${optSel || weight ? `<div class="cmp-ctrl">${optSel}${weight}</div>` : ""}
      ${detailsHTML(it, "pressure")}
      ${!inPlan ? `<div class="small">Cook this one separately.</div>` : groups.length > 1 ? `<div class="small">Goes in at minute ${T - hi} of ${T}.</div>` : ""}
      <button class="remove" data-pick="${esc(k)}">Remove</button>
    </div>`;
  }).join("");

  $("#compare").innerHTML = summary + cards;
}

/* ---------- settings ---------- */

function renderSettings() {
  const key = store.get("ipKey", "");
  $("#keyStatus").textContent = key ? "A key is saved on this phone." : "No key saved yet.";
  const rows = [...state.custom.pressure.map((i) => ["pressure", i]), ...state.custom.airfry.map((i) => ["airfry", i])];
  $("#saved").innerHTML = rows.length
    ? rows.map(([t, i]) => `<div class="saved-row"><span>${esc(i.name)} <span class="small">· ${t === "pressure" ? "Pressure" : "Air fry"}</span></span><button class="link danger" data-del="${t}|${esc(i.name)}">Delete</button></div>`).join("")
    : `<p class="small">Foods you save from Claude appear here.</p>`;
}

/* ---------- render ---------- */

function render() {
  const titles = { pressure: "Pressure cook", airfry: "Air fry", settings: "Settings" };
  $("#title").textContent = state.view === "compare" ? "Compare" : titles[state.tab];
  document.querySelectorAll(".tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === state.tab));
  const showList = state.tab !== "settings" && state.view === "list";
  $("#view-list").hidden = !showList;
  $("#view-compare").hidden = state.view !== "compare";
  $("#view-settings").hidden = state.tab !== "settings";
  $(".search").hidden = !showList;
  $("#chips").hidden = !showList;
  const n = state.selected.length;
  $("#count").textContent = n;
  $("#selBar").hidden = !(state.tab === "pressure" && state.view === "list" && n > 0);
  if (showList) { renderChips(); renderList(); }
  if (state.view === "compare") renderCompare();
  if (state.tab === "settings") renderSettings();
}

function togglePick(k) {
  const i = state.selected.indexOf(k);
  i >= 0 ? state.selected.splice(i, 1) : state.selected.push(k);
  store.set("ipSelected", state.selected);
  if (state.view === "compare" && !state.selected.length) state.view = "list";
  render();
}

/* ---------- Claude lookup ---------- */

const PRESSURE_SCHEMA = {
  type: "object", additionalProperties: false,
  required: ["is_food", "name", "category", "pressure_level", "min_minutes", "max_minutes", "per_450g", "release", "liquid", "safe_temp", "notes", "basis"],
  properties: {
    is_food: { type: "boolean", description: "false if the request is not a food that can be pressure cooked" },
    pressure_level: { type: "string", enum: ["High", "Low", "Steam"], description: "High pressure (most foods), Low pressure (delicate foods such as soft eggs), or the Steam program" },
    name: { type: "string" },
    category: { type: "string", description: "One of: Poultry, Beef, Pork, Lamb, Eggs, Rice & grains, Beans & lentils, Vegetables, Seafood, Other" },
    min_minutes: { type: "integer" }, max_minutes: { type: "integer" },
    per_450g: { type: "boolean", description: "true if the time is per 450 g of meat" },
    release: { type: "string", description: "e.g. 'Natural 10 min', 'Natural (full)', 'Quick'" },
    liquid: { type: "string", description: "metric, e.g. '250 ml water, on trivet' or a ratio like '1 : 1'" },
    safe_temp: { type: "string", description: "safe internal temperature in °C, or '—' if not applicable" },
    notes: { type: "string", description: "one or two short practical tips" },
    basis: { type: "string", description: "where the figures come from, e.g. 'Based on Instant Pot cooking time tables' or 'General pressure-cooking guidance'" },
  },
};
const AIRFRY_SCHEMA = {
  type: "object", additionalProperties: false,
  required: ["is_food", "name", "category", "program", "temp_c", "time", "turn", "safe_temp", "notes", "basis"],
  properties: {
    is_food: { type: "boolean", description: "false if the request is not a food that can be air fried" },
    name: { type: "string" },
    category: { type: "string", description: "One of: Poultry, Meat, Seafood, Potatoes, Vegetables, Snacks & bakes, Other" },
    program: { type: "string", enum: ["Air Fry", "Roast", "Bake", "Broil", "Dehydrate"] },
    temp_c: { type: "integer", description: "°C, between 40 and 205 (the Duo Crisp maximum)" },
    time: { type: "string", description: "e.g. '10–12 min'" },
    turn: { type: "string", description: "e.g. 'Turn half way', 'Shake half way' or '—'" },
    safe_temp: { type: "string", description: "safe internal temperature in °C, or '—'" },
    notes: { type: "string" },
    basis: { type: "string" },
  },
};

const SYSTEM = `You give cooking settings for an Instant Pot Duo Crisp with Ultimate Lid (6.5 L or 8 L), which pressure cooks and air fries (programs: Air Fry, Roast, Bake, Broil, Dehydrate; max 205°C).
Use metric units only (°C, ml, g). Base figures on Instant Pot's official cooking time tables and air fryer timetables where they cover the food; otherwise use well-established pressure-cooking or air-frying guidance, and say so in "basis".
Pressure times are minutes at the given pressure level after the pot reaches pressure (HIGH unless the food needs LOW or the Steam program). Safe internal temperatures follow USDA/UK FSA guidance (poultry 74°C, mince 71°C, whole cuts and fish 63°C).
Be conservative with food safety. If the request is not a food, set is_food to false.`;

async function askClaude() {
  const key = store.get("ipKey", "");
  const food = state.q.trim();
  if (!key) { state.tab = "settings"; state.view = "list"; render(); toast("Add your Anthropic API key first"); return; }
  if (!navigator.onLine) { state.aiError = "You're offline. Connect to the internet to ask Claude."; render(); return; }
  state.asking = true; state.aiError = ""; state.aiResult = null; render();
  const tab = state.tab;
  try {
    const { default: Anthropic } = await import("https://esm.sh/@anthropic-ai/sdk");
    const client = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true });
    const params = {
      model: "claude-opus-5-5",
      max_tokens: 4000,
      system: SYSTEM,
      output_config: { effort: "low", format: { type: "json_schema", schema: tab === "pressure" ? PRESSURE_SCHEMA : AIRFRY_SCHEMA } },
      messages: [{ role: "user", content: `${tab === "pressure" ? "Pressure cook" : "Air fry"} settings for: ${food}` }],
    };
    let res;
    try {
      // Server-side fallback if the model declines a request.
      res = await client.beta.messages.create({ ...params, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" });
    } catch (e) {
      if (e?.status !== 400) throw e;
      res = await client.messages.create(params);
    }
    if (res.stop_reason === "refusal") throw new Error("Claude couldn't answer that one. Try wording it differently.");
    const text = res.content.filter((b) => b.type === "text").map((b) => b.text).join("");
    const d = JSON.parse(text);
    if (!d.is_food) throw new Error(`“${food}” doesn't look like something to ${tab === "pressure" ? "pressure cook" : "air fry"}.`);
    const base = { name: d.name, cat: d.category || "Other", temp: d.safe_temp, notes: d.notes, source: "AI-suggested (Claude): " + d.basis, ai: true };
    const item = tab === "pressure"
      ? { ...base, opts: [{ label: "", min: Math.min(d.min_minutes, d.max_minutes), max: Math.max(d.min_minutes, d.max_minutes) }], per450: !!d.per_450g, pressure: d.pressure_level || "High", release: d.release, liquid: d.liquid }
      : { ...base, prog: d.program, c: Math.min(205, d.temp_c), time: d.time, turn: d.turn };
    state.aiResult = { tab, item };
    state.open.add(tab + keyOf(item));
  } catch (e) {
    const s = e?.status;
    state.aiError = s === 401 ? "Your API key wasn't accepted. Check it in Settings."
      : s === 429 ? "Too many requests. Wait a moment and try again."
      : /credit/i.test(e?.message || "") ? "Your Anthropic account has no credit left. Add some in the Console."
      : e?.message || "Something went wrong. Try again.";
  } finally {
    state.asking = false; render();
  }
}

function saveAi() {
  const { tab, item } = state.aiResult;
  const list = state.custom[tab].filter((i) => i.name !== item.name);
  list.push(item);
  state.custom[tab] = list;
  store.set("ipCustom", state.custom);
  state.aiResult = null; state.q = ""; $("#q").value = "";
  render(); toast("Saved to your guide");
}

/* ---------- events ---------- */

document.addEventListener("click", (e) => {
  const t = e.target.closest("button");
  if (!t) return;
  if (t.dataset.tab) { state.tab = t.dataset.tab; state.view = "list"; state.aiResult = null; state.aiError = ""; render(); window.scrollTo(0, 0); return; }
  if (t.dataset.cat) { state.cat = t.dataset.cat; render(); return; }
  if (t.dataset.open) { const k = t.dataset.open; state.open.has(k) ? state.open.delete(k) : state.open.add(k); render(); return; }
  if (t.dataset.pick) { togglePick(t.dataset.pick); return; }
  if (t.dataset.del) {
    const [tab, name] = t.dataset.del.split("|");
    state.custom[tab] = state.custom[tab].filter((i) => i.name !== name);
    state.selected = state.selected.filter((k) => k !== "ai:" + name);
    store.set("ipCustom", state.custom); store.set("ipSelected", state.selected);
    render(); return;
  }
  switch (t.id) {
    case "compareBtn": state.view = "compare"; render(); window.scrollTo(0, 0); break;
    case "back": state.view = "list"; render(); break;
    case "clear":
    case "clearSel": {
      const n = state.selected.length;
      state.selected = []; store.set("ipSelected", []); state.view = "list"; render();
      if (n) toast(`Cleared ${n} selection${n > 1 ? "s" : ""}`);
      break;
    }
    case "askBtn": askClaude(); break;
    case "saveAi": saveAi(); break;
    case "dropAi": state.aiResult = null; render(); break;
    case "saveKey": {
      const v = $("#key").value.trim();
      if (!v) { toast("Paste a key first"); break; }
      store.set("ipKey", v); $("#key").value = ""; renderSettings(); toast("Key saved on this phone"); break;
    }
    case "removeKey": localStorage.removeItem("ipKey"); renderSettings(); toast("Key removed"); break;
  }
});

$("#q").addEventListener("input", (e) => { state.q = e.target.value; state.aiResult = null; state.aiError = ""; renderList(); });

document.addEventListener("change", (e) => {
  const t = e.target;
  const k = t.dataset.opt || t.dataset.grams;
  if (!k) return;
  const c = state.cmp[k] || {};
  if (t.dataset.opt) c.opt = Number(t.value);
  if (t.dataset.grams) c.grams = Math.max(100, Number(t.value) || 450);
  state.cmp[k] = c; store.set("ipCmp", state.cmp);
  renderCompare();
});

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});

render();
