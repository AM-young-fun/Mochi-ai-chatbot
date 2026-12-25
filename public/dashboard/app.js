// Mochi dashboard: vanilla JS, no build step.
// Every user-facing string goes through t(englishText, vars). Translations live in i18n.js.
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const ls = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
  del: (k) => { try { localStorage.removeItem(k); } catch {} },
};

// ── i18n ─────────────────────────────────────────────────────────
const LANGS = { en: "English", pt: "Português", ja: "日本語", zh: "中文" };
const LOCALE = { en: "en-US", pt: "pt-BR", ja: "ja-JP", zh: "zh-CN" };
function detectLang() {
  const saved = ls.get("mochi_lang");
  if (saved && LANGS[saved]) return saved;
  for (const l of navigator.languages || [navigator.language || "en"]) {
    const c = String(l).toLowerCase().slice(0, 2);
    if (LANGS[c]) return c;
  }
  return "en";
}
let lang = detectLang();
/** Translate an English UI string; {name} placeholders are filled from vars (not escaped: pass escaped HTML). */
function t(key, vars) {
  const s = (lang !== "en" && window.I18N?.[lang]?.[key]) || key;
  return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m)) : s;
}
function setLang(l) {
  lang = LANGS[l] ? l : "en";
  ls.set("mochi_lang", lang);
  document.documentElement.lang = LOCALE[lang];
  applyStatic();
  if (ov) { renderNav(); route(); }
}
/** Elements in index.html marked with data-i18n / data-i18n-placeholder. */
function applyStatic() {
  $$("[data-i18n]").forEach((el) => (el.innerHTML = t(el.dataset.i18n)));
  $$("[data-i18n-placeholder]").forEach((el) => (el.placeholder = t(el.dataset.i18nPlaceholder)));
  $$(".lang-select").forEach((sel) => {
    sel.innerHTML = Object.entries(LANGS).map(([k, v]) => `<option value="${k}" ${k === lang ? "selected" : ""}>${v}</option>`).join("");
  });
}
$$(".lang-select").forEach((sel) => sel.addEventListener("change", () => setLang(sel.value)));

const fmt = (n) => Number(n || 0).toLocaleString(LOCALE[lang]);
const money = (n) => (n == null ? "–" : "$" + n.toFixed(n < 1 ? 4 : 2));
const ago = (ts) => {
  const s = (Date.now() - ts) / 1000;
  return s < 60 ? t("just now") : s < 3600 ? t("{n}m ago", { n: Math.floor(s / 60) }) : s < 86400 ? t("{n}h ago", { n: Math.floor(s / 3600) }) : new Date(ts).toLocaleDateString(LOCALE[lang]);
};

let token = ls.get("mochi_admin_token") || "";
let ov = null; // /overview
let modelsLoaded = false;
let MODELS = []; // [{ id, provider, type }] from the Flatkey catalog for the bound key

async function api(path, opts = {}) {
  const res = await fetch("/api/admin" + path, {
    ...opts,
    headers: { "content-type": "application/json", authorization: "Bearer " + token, ...(opts.headers || {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (res.status === 401) { showLogin(); throw new Error("unauthorized"); }
  const data = await res.json().catch(() => ({}));
  // Server errors are English; translate the ones we know.
  if (!res.ok) throw new Error(t(data.error || res.statusText));
  return data;
}

function toast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove("show"), 2400);
}

// First visit: choose a password (setup). After that: sign in. The server says which.
let authState = { setup: false, local: true };
async function showLogin(err = "") {
  $("#login").classList.remove("hidden");
  $("#app").classList.add("hidden");
  $("#login-error").textContent = err;
  try { authState = await (await fetch("/api/auth/state")).json(); } catch {}
  const setup = !!authState.setup;
  $$(".setup-only").forEach((el) => el.classList.toggle("hidden", !setup));
  $$(".login-only").forEach((el) => el.classList.toggle("hidden", setup));
  $("#token2").required = setup;
  $("#token").autocomplete = setup ? "new-password" : "current-password";
  $("#token").value = "";
  $("#token2").value = "";
}
$("#login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const password = $("#token").value;
  const setup = !!authState.setup;
  if (setup && password.length < 8) { $("#login-error").textContent = t("Use at least 8 characters."); return; }
  if (setup && password !== $("#token2").value) { $("#login-error").textContent = t("The passwords don't match."); return; }
  const res = await fetch(setup ? "/api/auth/setup" : "/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // 409 "setup" (password was reset) or "already set" (someone else just set it): re-read the state.
    if (res.status === 409) return showLogin(data.error === "setup" ? "" : t(data.error || "Wrong password"));
    $("#login-error").textContent = t(data.error || "Wrong password");
    return;
  }
  token = data.token;
  ls.set("mochi_admin_token", token);
  try { await boot(); } catch {}
});
$("#logout").addEventListener("click", () => { ls.del("mochi_admin_token"); token = ""; showLogin(); });

// Two-click confirm without browser dialogs.
function armed(btn, label) {
  if (btn.dataset.armed) return true;
  btn.dataset.armed = "1";
  const old = btn.textContent;
  btn.textContent = label || t("Sure?");
  setTimeout(() => { delete btn.dataset.armed; btn.textContent = old; }, 3000);
  return false;
}

function modal(html) {
  $("#modal-body").classList.remove("wide");
  $("#modal-body").innerHTML = html;
  $("#modal").classList.remove("hidden");
}
function closeModal() { $("#modal").classList.add("hidden"); }
/** A yes/no question in the dashboard's own dialog. */
function ask(text, okLabel) {
  return new Promise((resolve) => {
    modal(`<p>${esc(text)}</p><div class="actions"><button class="btn ghost" id="ask-no">${t("Cancel")}</button><button class="btn primary" id="ask-yes">${esc(okLabel)}</button></div>`);
    $("#ask-no").onclick = () => { closeModal(); resolve(false); };
    $("#ask-yes").onclick = () => { closeModal(); resolve(true); };
  });
}
$("#modal").addEventListener("click", (e) => { if (e.target.id === "modal") closeModal(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeModal(); });

// ── boot & routing ───────────────────────────────────────────────
async function boot() {
  ov = await api("/overview");
  $("#login").classList.add("hidden");
  $("#app").classList.remove("hidden");
  if (!ov.flatkey.bound && (!location.hash || location.hash === "#bots")) location.hash = "#flatkey";
  renderNav();
  route();
  checkStorage();
}

// Storage advice: a dot on the nav item when something needs attention.
async function checkStorage() {
  try {
    const r = await api("/storage");
    const warn = r.tips.some((x) => x.level === "warn");
    $("#nav-storage-dot").className = "dot " + (warn ? "warn" : "ok");
    // Data that won't survive a restart gets a banner on every page until the owner deals with it.
    const volatile = r.database.persistence === "ram" || r.database.persistence === "container";
    const dismissed = ls.get("mochi_storage_banner") === r.database.persistence;
    $("#banner").innerHTML = warn && !dismissed
      ? `<div class="banner"><span>⚠️ ${t(volatile ? "Storage needs attention: your data may not survive a restart." : "Storage needs attention.")}</span>
         <span class="actions"><a class="btn primary small" href="#storage">${t("See what to do")}</a><button class="btn ghost small" id="banner-x">${t("Close")}</button></span></div>`
      : "";
    $("#banner-x")?.addEventListener("click", () => { ls.set("mochi_storage_banner", r.database.persistence); $("#banner").innerHTML = ""; });
    return r;
  } catch {
    return null;
  }
}
async function refreshOverview() { ov = await api("/overview"); renderNav(); }

function renderNav() {
  $("#nav-key-dot").className = "dot " + (ov.flatkey.bound ? "ok" : "bad");
  $(".fk-badge").href = ov.whyFlatkey.badgeUrl;
  $("#nav-bots").innerHTML = ov.bots.map((b) => `<a href="#bot/${b.id}/overview" data-nav="bot/${b.id}"><span class="mini-avatar" style="--c:${b.persona.color}">${esc(b.persona.avatar)}</span>${esc(b.persona.name)}</a>`).join("");
  highlightNav();
}
function highlightNav() {
  const h = location.hash.slice(1) || "bots";
  $$("#nav a").forEach((a) => a.classList.toggle("active", h === a.dataset.nav || h.startsWith(a.dataset.nav + "/")));
}

window.addEventListener("hashchange", route);
function route() {
  stopCharacterPreview();
  const h = location.hash.slice(1) || "bots";
  highlightNav();
  const [page, id, tab] = h.split("/");
  if (page === "flatkey") return viewFlatkey();
  if (page === "usage") return viewUsage();
  if (page === "storage") return viewStorage();
  if (page === "bot" && id) return viewBot(id, tab || "overview");
  return viewBots();
}

async function ensureModels() {
  if (modelsLoaded || !ov.flatkey.bound) return;
  try {
    const { models } = await api("/models");
    MODELS = models;
    $("#model-list").innerHTML = models.map((m) => `<option value="${esc(m.id)}">`).join("");
    modelsLoaded = models.length > 0;
  } catch {}
}

/** Dropdown of the Flatkey catalog (grouped by provider) plus "Custom model ID…". */
function modelPicker(id, value, noneLabel) {
  const none = Boolean(noneLabel) && !value;
  const known = none || MODELS.some((m) => m.id === value);
  const groups = {};
  for (const m of MODELS) (groups[m.provider || "Other"] ??= []).push(m);
  const opts = Object.entries(groups).map(([prov, ms]) =>
    `<optgroup label="${esc(prov)}">${ms.map((m) => `<option value="${esc(m.id)}" ${m.id === value ? "selected" : ""}>${esc(m.id)}${m.type && m.type !== "text" ? ` (${esc(m.type)})` : ""}</option>`).join("")}</optgroup>`).join("");
  return `<div class="model-picker" data-picker="${id}">
    <select id="${id}-sel">${noneLabel ? `<option value="" ${none ? "selected" : ""}>${esc(noneLabel)}</option>` : ""}${opts}<option value="__custom" ${known ? "" : "selected"}>✏️ ${t("Custom model ID…")}</option></select>
    <input id="${id}" value="${esc(value)}" placeholder="${esc(t("Type any model ID from flatkey.ai/models"))}" class="${known ? "hidden" : ""}" spellcheck="false" />
  </div>`;
}
function wirePickers(root = document) {
  $$("[data-picker]", root).forEach((w) => {
    const sel = $("select", w), inp = $("input", w);
    sel.addEventListener("change", () => {
      if (sel.value === "__custom") { inp.classList.remove("hidden"); inp.focus(); }
      else { inp.value = sel.value; inp.classList.add("hidden"); }
    });
  });
}

const view = () => $("#view");
const keyAlert = () => ov.flatkey.bound ? "" : `
  <a href="#flatkey" class="alert"><span class="alert-icon">🔑</span>
  <span><b>${t("Your bots are asleep: bind your Flatkey API key to wake them up.")}</b><br /><small>${t("It takes about a minute. Create a key on Flatkey, paste it here, done.")}</small></span>
  <span class="btn primary small">${t("Bind key →")}</span></a>`;
const modeTag = (mode) => `<span class="tag ${mode}">${mode === "qa" ? t("Q&A") : t("Companion")}</span>`;

// ── Bots list ────────────────────────────────────────────────────
const PLATFORM = {
  discord: { icon: "🎮", name: "Discord" },
  telegram: { icon: "✈️", name: "Telegram" },
  slack: { icon: "💼", name: "Slack" },
  qq: { icon: "🐧", name: "QQ" },
  line: { icon: "💬", name: "LINE" },
  whatsapp: { icon: "🟢", name: "WhatsApp" },
  custom: { icon: "🔌", name: "Custom channel" },
  web: { icon: "🌐", name: "Website" },
};
const pname = (p) => (p === "web" ? t("Website") : p === "custom" ? t("Custom channel") : PLATFORM[p].name);

async function viewBots() {
  await refreshOverview();
  const w = ov.whyFlatkey;
  view().innerHTML = `
    <header class="page-head"><h2>${t("Your bots")}</h2><p class="muted">${t("Each bot has its own persona, knowledge base, channels, memory and budget. All of them run on your one Flatkey key.")}</p></header>
    ${keyAlert()}
    <div class="bot-grid">
      ${ov.bots.map((b) => `
        <a class="bot-card" href="#bot/${b.id}/overview" style="--c:${b.persona.color}">
          <div class="bot-head"><span class="avatar">${esc(b.persona.avatar)}</span>
            <div><b>${esc(b.persona.name)}</b>${modeTag(b.mode)}</div></div>
          <p class="muted small desc">${esc(b.persona.description) || `<i>${t("No description yet")}</i>`}</p>
          <div class="chan-row">${b.channels.map((c) => `<span class="chan ${c.running ? "on" : c.bound ? "idle" : ""}" title="${esc(pname(c.platform))}: ${esc(c.running ? t("live") : c.bound ? t("connected, not running") : t("not connected"))}">${PLATFORM[c.platform].icon}</span>`).join("")}</div>
          <div class="bot-stats"><span>💬 ${t("{n} tokens today", { n: fmt(b.tokensToday) })}</span><span>🧠 ${t("{n} people", { n: fmt(b.people) })}</span><span>📚 ${t("{n} docs", { n: fmt(b.knowledge.docs) })}</span></div>
        </a>`).join("")}
      <button class="bot-card new" id="new-bot"><span class="plus">＋</span><b>${t("New bot")}</b><span class="muted small">${t("Companion, Q&A / support, study buddy or blank")}</span></button>
    </div>
    <div class="card why">
      <h3>${t("Why your bots run on Flatkey")}</h3>
      <p class="slogan">${esc(t(w.slogan))}</p>
      <div class="why-grid">${w.points.map((p, i) => `<div><b>${["💸", "⏱️", "🔀"][i] || "✨"} ${esc(t(p.title))}</b><p>${esc(t(p.body))}</p></div>`).join("")}</div>
      <div class="actions left"><a class="btn primary" href="${esc(w.keysUrl)}" target="_blank" rel="noopener">${t("Manage API keys")}</a><a class="btn ghost" href="${esc(w.homeUrl)}" target="_blank" rel="noopener">${t("Explore models")}</a></div>
    </div>`;
  $("#new-bot").addEventListener("click", newBotModal);
}

function newBotModal() {
  modal(`
    <h3>${t("Create a bot")}</h3>
    <p class="muted small">${t("Pick a starting point. You can change everything afterwards.")}</p>
    <div class="preset-grid">${ov.presets.map((p, i) => `
      <label class="preset"><input type="radio" name="preset" value="${p.id}" ${i === 0 ? "checked" : ""} />
        <span class="preset-avatar">${esc(p.avatar || "🤖")}</span><b>${esc(t(p.label))}</b><span class="muted small">${esc(t(p.blurb))}</span></label>`).join("")}
    </div>
    <label>${t("Name")}<input id="nb-name" placeholder="${esc(t("Leave empty to use the preset's name"))}" maxlength="40" /></label>
    <div class="actions"><button class="btn ghost" onclick="closeModal()">${t("Cancel")}</button><button class="btn primary" id="nb-create">${t("Create bot")}</button></div>`);
  $("#nb-create").addEventListener("click", async () => {
    const preset = $("input[name=preset]:checked").value;
    const { bot } = await api("/bots", { method: "POST", body: { preset, name: $("#nb-name").value.trim() || undefined } });
    closeModal();
    await refreshOverview();
    toast(t("{name} created", { name: `${bot.persona.avatar} ${bot.persona.name}` }));
    location.hash = `#bot/${bot.id}/persona`;
  });
}

// ── Single bot ───────────────────────────────────────────────────
const TABS = () => [
  ["overview", t("Overview")], ["persona", t("Persona")], ["knowledge", t("Knowledge base")], ["channels", t("Channels")],
  ["abilities", t("Models & abilities")], ["schedule", t("Schedule")], ["memory", t("Memory")], ["playground", t("Playground")],
];
let cur = null; // { bot, summary, channels, widgetSnippet, personaPrompt }

async function viewBot(id, tab) {
  try { cur = await api("/bots/" + id); } catch { location.hash = "#bots"; return; }
  const b = cur.bot;
  view().innerHTML = `
    ${keyAlert()}
    <header class="bot-header" style="--c:${b.persona.color}">
      <span class="avatar big">${esc(b.persona.avatar)}</span>
      <div><h2>${esc(b.persona.name)} ${modeTag(b.mode)}</h2>
        <p class="muted small">${esc(b.persona.description) || t("No description yet. Add one in Persona.")}</p></div>
    </header>
    <nav class="tabs">${TABS().map(([k, label]) => `<a href="#bot/${b.id}/${k}" class="${k === tab ? "active" : ""}">${label}</a>`).join("")}</nav>
    <section id="tab"></section>`;
  const fn = { overview: tabOverview, persona: tabPersona, knowledge: tabKnowledge, channels: tabChannels, abilities: tabAbilities, schedule: tabSchedule, memory: tabMemory, playground: tabPlayground }[tab] || tabOverview;
  fn(b);
}

async function saveBot(patch, msg) {
  const r = await api("/bots/" + cur.bot.id, { method: "PUT", body: patch });
  cur.bot = r.bot;
  cur.personaPrompt = r.personaPrompt;
  toast(msg || t("Saved ✨"));
  refreshOverview();
  return r.bot;
}

/** Copies text; falls back to the old copy command where the clipboard API isn't allowed (plain http on a LAN). */
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;top:-1000px;opacity:0";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch {}
    ta.remove();
    return ok;
  }
}

// ── Live character in the Persona preview ────────────────────────
/** Same choice as widgetCharacter() on the server: which peek picture and LivLiv model the widget would use. */
function characterFor(p, mode) {
  const kind = p.character === "auto" ? "mochi" : p.character;
  if (kind === "mochi") return { peek: "/widget/characters/mochi-peek.webp", model: "/widget/characters/mochi.livliv" };
  if (kind === "custom" && (p.characterPeek || p.characterModel)) return { peek: p.characterPeek, model: p.characterModel };
  return null;
}

const charPrev = { player: null, url: "", stage: null, mod: null, timer: 0 };
function stopCharacterPreview() {
  if (charPrev.player) try { charPrev.player.dispose({ release: true }); } catch {}
  clearTimeout(charPrev.timer);
  charPrev.player = null;
  charPrev.url = "";
  charPrev.stage = null;
}
async function showCharacter(stage, url) {
  if (url === charPrev.url && stage === charPrev.stage) return;
  stopCharacterPreview();
  charPrev.url = url;
  charPrev.stage = stage;
  stage.innerHTML = `<p class="cp-msg muted small">${t("Loading the character…")}</p>`;
  let p = null;
  try {
    charPrev.mod = charPrev.mod || (await import("/widget/livliv/index.js"));
    if (!charPrev.mod.Player.isSupported()) throw new Error(t("This browser can't draw the character (no WebGL2)."));
    if (charPrev.url !== url) return;
    const canvas = document.createElement("canvas");
    p = new charPrev.mod.Player(canvas, { maxPixelRatio: 2, autoplay: false });
    await p.load(url);
    if (charPrev.url !== url || !stage.isConnected) { p.dispose({ release: true }); return; }
    stage.replaceChildren(canvas);
    charPrev.player = p;
    p.play();
    canvas.onclick = () => p.act(Math.random() < 0.5 ? "shy" : "tilt");
  } catch (err) {
    if (p) try { p.dispose({ release: true }); } catch {}
    if (charPrev.url === url) stage.innerHTML = `<p class="cp-msg err small">${esc(t("Couldn't show this character: {error}", { error: err.message || String(err) }))}</p>`;
  }
}

// Overview tab
function tabOverview(b) {
  const s = cur.summary;
  const chips = (on, label) => `<span class="chip ${on ? "on" : "off"}">${label}</span>`;
  $("#tab").innerHTML = `
    <div class="stats">
      <div class="stat"><span>${t("Tokens today")}</span><b>${fmt(s.tokensToday)}</b><small>${b.limits.dailyTokenBudget ? t("{pct}% of daily budget", { pct: Math.round((s.tokensToday / b.limits.dailyTokenBudget) * 100) }) : t("no daily cap")}</small></div>
      <div class="stat"><span>${t("People remembered")}</span><b>${fmt(s.people)}</b><small>${t("across {n} chat room(s)", { n: fmt(s.rooms) })}</small></div>
      <div class="stat"><span>${t("Knowledge base")}</span><b>${fmt(s.knowledge.docs)}</b><small>${b.knowledge.strict ? t("answers only from docs") : t("documents")}</small></div>
      <div class="stat"><span>${t("Live channels")}</span><b>${s.channels.filter((c) => c.running).length}</b><small>${t("of {n}", { n: s.channels.length })}</small></div>
    </div>
    <div class="card"><h3>${t("At a glance")}</h3><div class="chips">
      ${chips(b.features.memory, "🧠 " + t("memory"))} ${chips(b.features.search && !b.knowledge.strict, "🔎 " + t("web search"))} ${chips(b.features.vision, "🖼️ " + t("image reading"))} ${chips(b.features.tarot, "🔮 " + t("tarot"))}
      ${chips(b.knowledge.enabled && s.knowledge.docs > 0, "📚 " + t("knowledge base"))} <span class="chip">💬 ${esc(b.models.chat)}</span>
    </div></div>
    <div class="card"><h3>${t("Channels")}</h3><div class="chips">
      ${cur.channels.map((c) => `<a class="chip ${c.running ? "on" : ""}" href="#bot/${b.id}/channels">${PLATFORM[c.platform].icon} ${esc(pname(c.platform))}: ${c.running ? t("live") : c.bound ? t("connected") : t("not connected")}</a>`).join("")}
      <a class="chip ${b.channels.web.enabled ? "on" : ""}" href="#bot/${b.id}/channels">🌐 ${t("Website")}: ${b.channels.web.enabled ? t("on") : t("off")}</a>
    </div></div>
    <div class="card danger-zone"><h3>${t("Danger zone")}</h3>
      <p class="muted small">${t("Deleting a bot disconnects its channels and erases its memory and knowledge base.")}</p>
      <button class="btn danger" id="del-bot">${t("Delete {name}", { name: esc(b.persona.name) })}</button></div>`;
  $("#del-bot").addEventListener("click", async (e) => {
    if (!armed(e.target, t("Click again to delete"))) return;
    try { await api("/bots/" + b.id, { method: "DELETE" }); toast(t("Bot deleted")); await refreshOverview(); location.hash = "#bots"; }
    catch (err) { toast(err.message); }
  });
}

// Persona tab
function tabPersona(b) {
  const p = b.persona;
  const sel = (id, opts, v) => `<select id="${id}">${opts.map(([k, l]) => `<option value="${k}" ${k === v ? "selected" : ""}>${l}</option>`).join("")}</select>`;
  $("#tab").innerHTML = `
    <div class="persona-layout">
      <div>
        <div class="card">
          <h3>${t("Identity")}</h3>
          <div class="identity-row">
            <label>${t("Avatar")}<input id="p-avatar" value="${esc(p.avatar)}" maxlength="4" class="emoji-input" /></label>
            <label>${t("Color")}<input id="p-color" type="color" value="${esc(p.color)}" /></label>
            <label class="grow">${t("Name")}<input id="p-name" value="${esc(p.name)}" maxlength="40" /></label>
          </div>
          <label>${t("Description")} <small>${t("Public one-liner. Shown in the website widget and synced to your Telegram and Discord bot profiles.")}</small>
            <textarea id="p-desc" rows="2" maxlength="300">${esc(p.description)}</textarea></label>
          <label>${t("Greeting")} <small>${t("The first message the website widget shows.")}</small><input id="p-greet" value="${esc(p.greeting)}" maxlength="300" /></label>
          <label>${t("Widget style")} <small>${t("How the chat looks on your site. A LivLiv character peeks in from the edge while the chat is closed and jumps out when it opens.")}</small>
            ${sel("p-char", [["mochi", t("LivLiv character: Mochi (default)")], ["custom", t("LivLiv character: my own")], ["none", t("Classic chat box")]], p.character === "auto" ? "mochi" : p.character)}</label>
          <div id="p-char-custom" ${p.character === "custom" ? "" : "hidden"}>
            <label>${t("LivLiv character")} <small>${t("Upload a .livliv file made on <a href=\"https://livliv.ai\" target=\"_blank\" rel=\"noopener\">livliv.ai</a>, or paste an https:// link to one. Its picture becomes the peek picture.")}</small>
              <span class="upload-row"><input id="p-model" value="${esc(p.characterModel)}" placeholder="https://…/character.livliv" maxlength="500" /><button type="button" class="btn" id="up-model">${t("Upload .livliv")}</button></span></label>
            <input type="file" id="f-model" accept=".livliv,application/zip" hidden />
            <label>${t("Peek picture")} <small>${t("Shown while the chat is closed. A PNG or WebP with a transparent background looks best.")}</small>
              <span class="upload-row"><input id="p-peek" value="${esc(p.characterPeek)}" placeholder="https://" maxlength="500" /><button type="button" class="btn" id="up-peek">${t("Upload picture")}</button></span></label>
            <input type="file" id="f-peek" accept="image/png,image/jpeg,image/webp,image/gif" hidden />
          </div>
          <label>${t("Type")}
            ${sel("p-mode", [["companion", t("Companion: chats, remembers people, joins conversations")], ["qa", t("Q&A / support: answers from your knowledge base")]], b.mode)}</label>
        </div>
        <div class="card">
          <h3>${t("Personality")}</h3>
          <label>${t("Personality")} <small>${t("Who is this bot? Traits, humour, values.")}</small><textarea id="p-pers" rows="3" maxlength="1500">${esc(p.personality)}</textarea></label>
          <div class="grid3">
            <label>${t("Tone")}${sel("p-tone", [["playful", t("Playful")], ["friendly", t("Friendly")], ["professional", t("Professional")], ["sassy", t("Sassy")], ["calm", t("Calm")]], p.tone)}</label>
            <label>${t("Emoji")}${sel("p-emoji", [["none", t("None")], ["some", t("Some")], ["lots", t("Lots")]], p.emoji)}</label>
            <label>${t("Reply length")}${sel("p-len", [["short", t("Short")], ["medium", t("Medium")], ["long", t("Detailed")]], p.replyLength)}</label>
          </div>
          <label>${t("Language")} <small>${t("“auto” replies in the user's language, or type one, e.g. English, 中文, Português.")}</small><input id="p-lang" value="${esc(p.language)}" maxlength="40" /></label>
          <label>${t("Backstory")} <small>${t("Optional.")}</small><textarea id="p-back" rows="2" maxlength="2000">${esc(p.backstory)}</textarea></label>
          <label>${t("Rules")} <small>${t("One per line: do's and don'ts, topics to avoid, when to hand off to a human.")}</small><textarea id="p-rules" rows="4" maxlength="3000">${esc(p.rules)}</textarea></label>
          <details ${p.customPrompt ? "open" : ""}><summary>${t("Advanced: write the whole prompt yourself")}</summary>
            <label>${t("Custom prompt")} <small>${t("If filled in, this replaces everything generated from the fields above.")}</small><textarea id="p-custom" rows="6" maxlength="8000">${esc(p.customPrompt)}</textarea></label>
          </details>
        </div>
        <div class="card">
          <h3>${t("When to reply")}</h3>
          <label>${t("Nicknames")} <small>${t("Comma-separated. Saying one in a group chat gets a reply.")}</small><input id="p-nick" value="${esc(p.nicknames.join(", "))}" /></label>
          <div class="toggle-row"><b>${t("Direct messages")}</b><label class="switch"><input type="checkbox" id="t-dm" ${b.triggers.replyInDirectMessages ? "checked" : ""} /><span></span></label></div>
          <div class="toggle-row"><b>${t("When @mentioned or replied to")}</b><label class="switch"><input type="checkbox" id="t-mention" ${b.triggers.replyWhenMentioned ? "checked" : ""} /><span></span></label></div>
          <div class="toggle-row"><b>${t("When its name or a nickname is said")}</b><label class="switch"><input type="checkbox" id="t-name" ${b.triggers.replyWhenNameSaid ? "checked" : ""} /><span></span></label></div>
          <label>${t("Random chime-in chance in groups:")} <b id="t-rand-val">${Math.round(b.triggers.randomReplyChance * 100)}%</b><input type="range" id="t-rand" min="0" max="0.3" step="0.01" value="${b.triggers.randomReplyChance}" /></label>
          <label>${t("Wait for more messages before replying:")} <b id="t-merge-val">${t("{n} s", { n: b.triggers.mergeSeconds })}</b><input type="range" id="t-merge" min="0" max="15" step="1" value="${b.triggers.mergeSeconds}" /><small>${t("When several messages come in at once, the bot answers once per topic instead of once per message. 0 answers each right away. Not used on the website.")}</small></label>
          <label>${t("After it's @mentioned or named, keep listening for:")} <b id="t-fu-n-val">${t("{n} messages", { n: b.triggers.followUpMessages })}</b><input type="range" id="t-fu-n" min="0" max="20" step="1" value="${b.triggers.followUpMessages}" /><small>${t("0 turns this off. The window also ends after 10 minutes.")}</small></label>
          <label>${t("Chance of answering each of those messages:")} <b id="t-fu-p-val">${Math.round(b.triggers.followUpChance * 100)}%</b><input type="range" id="t-fu-p" min="0" max="1" step="0.05" value="${b.triggers.followUpChance}" /><small>${t("Only for the people it was talking with, never for messages aimed at someone else or a plain “ok”/“lol”. Each answer lowers the chance of the next, and once it decides to stay quiet it stops until it's called again.")}</small></label>
        </div>
        <div class="sticky-save"><button class="btn primary" id="save-persona">${t("Save persona")}</button></div>
      </div>
      <aside class="persona-preview">
        <div class="card">
          <h3>${t("Widget preview")}</h3>
          <div class="wprev" id="wprev"></div>
          <div class="wpeek" id="wpeek" hidden><span class="muted small">${t("While the chat is closed")}</span><img alt="" /></div>
        </div>
        <div class="card">
          <h3>${t("What the bot is told")}</h3>
          <p class="muted small">${t("Generated from your fields. Memory, knowledge and channel context are added for each message.")}</p>
          <pre id="prompt-preview">${esc(cur.personaPrompt)}</pre>
        </div>
      </aside>
    </div>`;

  const collect = () => ({
    persona: {
      avatar: $("#p-avatar").value.trim(), color: $("#p-color").value, name: $("#p-name").value.trim(),
      description: $("#p-desc").value, greeting: $("#p-greet").value, personality: $("#p-pers").value,
      tone: $("#p-tone").value, emoji: $("#p-emoji").value, replyLength: $("#p-len").value,
      language: $("#p-lang").value.trim() || "auto", backstory: $("#p-back").value, rules: $("#p-rules").value,
      customPrompt: $("#p-custom").value,
      character: $("#p-char").value, characterPeek: $("#p-peek").value.trim(), characterModel: $("#p-model").value.trim(),
      nicknames: $("#p-nick").value.split(",").map((x) => x.trim()).filter(Boolean),
    },
    triggers: {
      replyInDirectMessages: $("#t-dm").checked, replyWhenMentioned: $("#t-mention").checked,
      replyWhenNameSaid: $("#t-name").checked, randomReplyChance: Number($("#t-rand").value),
      followUpMessages: Number($("#t-fu-n").value), followUpChance: Number($("#t-fu-p").value), mergeSeconds: Number($("#t-merge").value),
    },
    mode: $("#p-mode").value,
  });
  // The preview mirrors the widget: with a LivLiv character it's the "streaming room" (her, the greeting floating
  // over her, the input at her feet); without one, the plain chat box. The character keeps running while you type.
  let prevShape = "";
  const renderWidgetPreview = () => {
    const c = collect();
    const d = c.persona;
    const ch = characterFor(d, c.mode);
    const shape = ch && ch.model ? "room" : "box";
    if (shape !== prevShape) {
      prevShape = shape;
      $("#wprev").className = "wprev " + shape;
      $("#wprev").innerHTML = shape === "room"
        ? `<div class="cp-scene"><div class="cp-stage" id="cp-stage"></div>
             <span class="cp-name"><i></i><b id="wp-name"></b></span>
             <div class="cp-bubble" id="wp-greet"></div>
             <div class="cp-input">${t("type a message…")}</div></div>
           <p class="muted small cp-hint">${t("Click her to make her react.")}</p>`
        : `<div class="wprev-head" id="wp-head"><span id="wp-av"></span><div><b id="wp-name"></b><small id="wp-desc"></small></div></div>
           <div class="wprev-body"><div class="wprev-msg" id="wp-greet"></div></div>`;
    }
    $("#wp-name").textContent = d.name || "Bot";
    $("#wp-greet").textContent = d.greeting || t("Hi! How can I help?");
    if (shape === "room") {
      $("#wprev .cp-name i").style.background = d.color;
      // Wait for typing in the link field to pause before loading a new character.
      clearTimeout(charPrev.timer);
      const stage = $("#cp-stage");
      if (charPrev.stage !== stage) showCharacter(stage, ch.model);
      else charPrev.timer = setTimeout(() => stage.isConnected && showCharacter(stage, ch.model), 500);
    } else {
      stopCharacterPreview();
      $("#wp-head").style.background = d.color;
      $("#wp-av").textContent = d.avatar;
      $("#wp-desc").textContent = d.description || t("usually replies in a few seconds");
    }
    const peek = ch && ch.peek;
    $("#wpeek").hidden = !peek;
    if (peek && $("#wpeek img").getAttribute("src") !== peek) $("#wpeek img").src = peek;
  };
  let timer;
  const preview = () => {
    renderWidgetPreview();
    clearTimeout(timer);
    timer = setTimeout(async () => {
      try { const { prompt } = await api(`/bots/${b.id}/persona-preview`, { method: "POST", body: { persona: collect().persona } }); $("#prompt-preview").textContent = prompt; } catch {}
    }, 350);
  };
  $$("#tab input, #tab textarea, #tab select").forEach((el) => el.addEventListener("input", preview));
  $("#p-char").addEventListener("change", (e) => ($("#p-char-custom").hidden = e.target.value !== "custom"));
  // Uploads go straight into the server's database; the fields get the server path back.
  const upload = (kind, input, button) => {
    button.addEventListener("click", () => input.click());
    input.addEventListener("change", async () => {
      const f = input.files[0];
      input.value = "";
      if (!f) return;
      const label = button.textContent;
      button.disabled = true; button.textContent = t("Uploading…");
      try {
        const res = await fetch(`/api/admin/bots/${b.id}/character/${kind}`, {
          method: "POST", headers: { "content-type": "application/octet-stream", authorization: "Bearer " + token }, body: f,
        });
        if (res.status === 401) { showLogin(); return; }
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(t(data.error || (res.status === 413 ? "That file is too big." : res.statusText)));
        if (data.model) $("#p-model").value = data.model;
        // A model brings its own picture; keep a peek picture the bot already has.
        if (data.peek && (kind === "peek" || !$("#p-peek").value.trim())) $("#p-peek").value = data.peek;
        preview();
        toast(kind === "model" ? t("Character uploaded ✨ Save the persona to use it.") : t("Picture uploaded ✨ Save the persona to use it."));
      } catch (err) {
        toast(err.message);
      } finally {
        button.disabled = false; button.textContent = label;
      }
    });
  };
  upload("model", $("#f-model"), $("#up-model"));
  upload("peek", $("#f-peek"), $("#up-peek"));
  $("#t-rand").addEventListener("input", (e) => ($("#t-rand-val").textContent = Math.round(e.target.value * 100) + "%"));
  $("#t-merge").addEventListener("input", (e) => ($("#t-merge-val").textContent = t("{n} s", { n: e.target.value })));
  $("#t-fu-n").addEventListener("input", (e) => ($("#t-fu-n-val").textContent = t("{n} messages", { n: e.target.value })));
  $("#t-fu-p").addEventListener("input", (e) => ($("#t-fu-p-val").textContent = Math.round(e.target.value * 100) + "%"));
  renderWidgetPreview();

  $("#save-persona").addEventListener("click", async () => {
    const patch = collect();
    // Switching type applies sensible defaults for that kind of bot.
    if (patch.mode !== b.mode) {
      if (patch.mode === "qa") Object.assign(patch, { knowledge: { enabled: true, strict: true }, features: { memory: false, search: false } });
      else Object.assign(patch, { knowledge: { strict: false }, features: { memory: true } });
    }
    try {
      await saveBot(patch, patch.mode !== b.mode ? (patch.mode === "qa" ? t("Saved. Q&A mode: answers only from the knowledge base") : t("Saved. Companion mode")) : t("Persona saved ✨"));
      viewBot(b.id, "persona");
    } catch (err) { toast(err.message); }
  });
}

// Knowledge tab
async function tabKnowledge(b) {
  const { docs } = await api(`/bots/${b.id}/knowledge`);
  const k = b.knowledge;
  const srcIcon = { file: "📄", text: "✍️", url: "🔗" };
  $("#tab").innerHTML = `
    <div class="card">
      <div class="toggle-row"><div><b>📚 ${t("Use the knowledge base")}</b><p class="muted small">${t("The bot looks up your documents for every question and answers from them.")}</p></div>
        <label class="switch"><input type="checkbox" id="k-on" ${k.enabled ? "checked" : ""} /><span></span></label></div>
      <div class="toggle-row"><div><b>🎯 ${t("Only answer from the knowledge base")}</b><p class="muted small">${t("For Q&A and support bots. If the answer isn't in your documents, the bot replies with the fallback message instead of guessing. Web search is turned off in this mode.")}</p></div>
        <label class="switch"><input type="checkbox" id="k-strict" ${k.strict ? "checked" : ""} /><span></span></label></div>
      <div class="toggle-row"><div><b>🌍 ${t("Translate uploads into every language")}</b><p class="muted small">${t("Retrieval matches one language at a time, so a Chinese question can't find an English paragraph. With this on, each upload is also stored in English, 中文, Português and 日本語 — one model call per language per upload, tracked as “translate” usage.")}</p></div>
        <label class="switch"><input type="checkbox" id="k-translate" ${k.translate ? "checked" : ""} /><span></span></label></div>
      <label>${t("Fallback message")}<input id="k-fallback" value="${esc(k.fallbackMessage)}" maxlength="500" /></label>
      <label class="inline">${t("Passages per answer")} <input type="number" id="k-max" min="1" max="10" value="${k.maxChunks}" style="width:80px" /></label>
      <div class="actions"><button class="btn primary" id="k-save">${t("Save")}</button></div>
    </div>

    <div class="card">
      <h3>${t("Add knowledge")}</h3>
      <div class="subtabs"><button class="active" data-kt="file">📄 ${t("Upload files")}</button><button data-kt="text">✍️ ${t("Paste text")}</button><button data-kt="url">🔗 ${t("Import a web page")}</button></div>
      <div data-kp="file">
        <label class="dropzone" id="dropzone"><input type="file" id="k-files" multiple accept="${ov.supportedFileTypes.join(",")}" hidden />
          <b>${t("Drop files here or click to choose")}</b><span class="muted small">${ov.supportedFileTypes.join(" ")} · ${t("up to 15 MB each")}</span></label>
        <div id="upload-log" class="muted small"></div>
      </div>
      <div data-kp="text" class="hidden">
        <label>${t("Title")}<input id="k-title" placeholder="${esc(t("e.g. Refund policy"))}" maxlength="200" /></label>
        <label>${t("Content")}<textarea id="k-text" rows="8" placeholder="${esc(t("Paste FAQs, policies, product details…"))}"></textarea></label>
        <div class="actions"><button class="btn primary" id="k-add-text">${t("Add to knowledge base")}</button></div>
      </div>
      <div data-kp="url" class="hidden">
        <label>${t("Page URL")}<input id="k-url" placeholder="https://yourdomain.com/faq" /></label>
        <div class="actions"><button class="btn primary" id="k-add-url">${t("Import page")}</button></div>
      </div>
    </div>

    <div class="card">
      <h3>${t("Documents")} <span class="muted small">(${docs.length})</span></h3>
      ${docs.length ? `<table class="table"><thead><tr><th>${t("Title")}</th><th>${t("Source")}</th><th>${t("Size")}</th><th>${t("Added")}</th><th></th></tr></thead><tbody>
        ${docs.map((d) => `<tr><td><b>${esc(d.title)}</b></td><td>${srcIcon[d.source]} ${d.source === "url" ? `<a href="${esc(d.sourceRef)}" target="_blank" rel="noopener">${esc(new URL(d.sourceRef).hostname)}</a>` : esc(d.sourceRef || t("pasted"))}</td>
          <td>${t("{chars} chars · {n} passages", { chars: fmt(d.chars), n: d.chunks })}</td><td>${ago(d.createdAt)}</td>
          <td class="row-actions"><button class="btn ghost small" data-view="${d.id}">${t("View")}</button><button class="btn danger small" data-del="${d.id}">${t("Delete")}</button></td></tr>`).join("")}
        </tbody></table>` : `<p class="muted">${t("No documents yet. Add FAQs, docs or policies above and your bot can answer questions about them.")}</p>`}
    </div>

    <div class="card">
      <h3>${t("Test retrieval")}</h3>
      <p class="muted small">${t("See which passages the bot would read for a question. This doesn't call any model, so it costs nothing.")}</p>
      <form id="k-test" class="key-form"><input id="k-q" placeholder="${esc(t("e.g. how do I get a refund?"))}" /><button class="btn primary">${t("Search")}</button></form>
      <div id="k-hits"></div>
    </div>`;

  $("#k-save").addEventListener("click", () => saveBot({ knowledge: { enabled: $("#k-on").checked, strict: $("#k-strict").checked, translate: $("#k-translate").checked, fallbackMessage: $("#k-fallback").value, maxChunks: Number($("#k-max").value) } }));
  $$("[data-kt]").forEach((btn) => btn.addEventListener("click", () => {
    $$("[data-kt]").forEach((x) => x.classList.toggle("active", x === btn));
    $$("[data-kp]").forEach((x) => x.classList.toggle("hidden", x.dataset.kp !== btn.dataset.kt));
  }));

  const reload = () => tabKnowledge(cur.bot);
  const upload = async (files) => {
    const log = $("#upload-log");
    for (const f of files) {
      const line = document.createElement("div");
      line.textContent = `⏳ ${f.name}…`;
      log.appendChild(line);
      try {
        const data = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(f); });
        const { doc } = await api(`/bots/${b.id}/knowledge/file`, { method: "POST", body: { filename: f.name, data } });
        line.textContent = `✅ ${f.name}: ${t("{chars} chars · {n} passages", { chars: fmt(doc.chars), n: doc.chunks })}`;
      } catch (err) { line.textContent = `❌ ${f.name}: ${err.message}`; }
    }
    setTimeout(reload, 900);
  };
  $("#k-files").addEventListener("change", (e) => upload([...e.target.files]));
  const dz = $("#dropzone");
  dz.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("over"); });
  dz.addEventListener("dragleave", () => dz.classList.remove("over"));
  dz.addEventListener("drop", (e) => { e.preventDefault(); dz.classList.remove("over"); upload([...e.dataTransfer.files]); });

  $("#k-add-text").addEventListener("click", async () => {
    try { await api(`/bots/${b.id}/knowledge/text`, { method: "POST", body: { title: $("#k-title").value, text: $("#k-text").value } }); toast(t("Added to knowledge base")); reload(); }
    catch (err) { toast(err.message); }
  });
  $("#k-add-url").addEventListener("click", async (e) => {
    e.target.disabled = true; e.target.textContent = t("Importing…");
    try { const { doc } = await api(`/bots/${b.id}/knowledge/url`, { method: "POST", body: { url: $("#k-url").value.trim() } }); toast(t("Imported “{title}”", { title: doc.title })); reload(); }
    catch (err) { toast(err.message); e.target.disabled = false; e.target.textContent = t("Import page"); }
  });
  $$("[data-del]").forEach((btn) => btn.addEventListener("click", async () => {
    if (!armed(btn)) return;
    await api(`/bots/${b.id}/knowledge/${btn.dataset.del}`, { method: "DELETE" }); toast(t("Document deleted")); reload();
  }));
  $$("[data-view]").forEach((btn) => btn.addEventListener("click", async () => {
    const { doc, text } = await api(`/bots/${b.id}/knowledge/${btn.dataset.view}`);
    modal(`<h3>${esc(doc.title)}</h3><p class="muted small">${t("{chars} chars · {n} passages", { chars: fmt(doc.chars), n: doc.chunks })}</p><pre class="doc-preview">${esc(text)}</pre><div class="actions"><button class="btn primary" onclick="closeModal()">${t("Close")}</button></div>`);
  }));
  $("#k-test").addEventListener("submit", async (e) => {
    e.preventDefault();
    const { hits } = await api(`/bots/${b.id}/knowledge/test`, { method: "POST", body: { question: $("#k-q").value } });
    $("#k-hits").innerHTML = hits.length
      ? hits.map((h, i) => `<div class="hit"><b>${i + 1}. ${esc(h.title)}</b><p>${esc(h.text.slice(0, 400))}${h.text.length > 400 ? "…" : ""}</p></div>`).join("")
      : `<p class="muted">${t("No matching passages. Try other keywords, or add a document that covers this.")}</p>`;
  });
}

// Channels tab
/**
 * The Slack app manifest. "From a manifest" is one paste instead of ticking 8 scopes and
 * 4 events by hand, and it is the only way to get app_home / messages tab right (Slack
 * answers DMs with "Sending messages to this app has been turned off." when it is missing).
 * Keep in sync with docs/slack-app-manifest.json (test/slack-manifest.test.ts enforces it).
 */
const SLACK_MANIFEST = {
  display_information: {
    name: "Mochi",
    description: "Your AI chatbot: personas, memory, knowledge base and web search.",
    background_color: "#ff6fae",
  },
  features: {
    app_home: { home_tab_enabled: false, messages_tab_enabled: true, messages_tab_read_only_enabled: false },
    bot_user: { display_name: "Mochi", always_online: true },
  },
  oauth_config: {
    scopes: {
      bot: ["app_mentions:read", "channels:history", "channels:read", "groups:history", "im:history", "chat:write", "users:read", "files:read", "files:write"],
    },
  },
  settings: {
    event_subscriptions: { bot_events: ["app_mention", "message.channels", "message.groups", "message.im"] },
    socket_mode_enabled: true,
  },
};

// One-click Railway gives a public HTTPS address and a database, which is the easy way to satisfy LINE's
// "your server must be reachable" rule. Every other way to deploy is on the website's Deploy page.
const RAILWAY_DEPLOY_URL = "https://railway.com/new/template/mochi-ai-chatbot";
const DEPLOY_PAGE_URL = `https://www.mochichatbot.com${lang === "en" ? "" : "/" + lang}/deploy`;
/** True when this server already answers on a public HTTPS address (so the webhook steps just work). */
const hasPublicHttps = () => /^https:\/\//.test(ov.publicUrl || "") && !/\/\/(localhost|127\.|0\.0\.0\.0|192\.168\.|10\.)/.test(ov.publicUrl);

/** Shown on channels that need the server to be reachable from the internet. */
const deployCallout = () => `
  <div class="callout">
    <b>🌍 ${t("This channel calls your server, so it needs a public HTTPS address. The other channels don't.")}</b>
    <p class="muted small">${t("This server's address is {url}, which the internet can't reach over HTTPS. The easy fix: deploy Mochi on Railway in one click; it comes with an HTTPS address and a database. Then open the dashboard there and set this channel up.", { url: `<code>${esc(ov.publicUrl || "")}</code>` })}</p>
    <div class="actions left">
      <a class="btn primary small" href="${RAILWAY_DEPLOY_URL}" target="_blank" rel="noopener">${t("Deploy on Railway ↗")}</a>
      <a class="btn ghost small" href="${DEPLOY_PAGE_URL}" target="_blank" rel="noopener">${t("Other ways to deploy ↗")}</a>
    </div>
  </div>`;

/** Per-platform setup help. Takes the bot because some steps (LINE webhook) include its URL. */
const CHANNEL_HELP = (b) => ({
  discord: {
    fields: [["token", t("Bot token"), t("From Discord → your app → Bot → Reset Token")]],
    steps: [
      t('Go to <a href="https://discord.com/developers/applications" target="_blank" rel="noopener">discord.com/developers/applications</a> → <b>New Application</b>.'),
      t("Open <b>Bot</b> → <b>Reset Token</b> → copy the token."),
      t("On the same page, turn on <b>Message Content Intent</b> (the bot needs it to read group chats)."),
      t("<b>Installation → Guild Install → Default Install Settings</b>: the scopes <b>must include <code>bot</code></b> (keep <code>applications.commands</code>), and pick Send Messages / Read Message History / Embed Links. Without the <code>bot</code> scope the invite only grants slash commands — the bot never joins, and the member list stays empty."),
      t("Paste the token below and connect. You'll get an invite link to add the bot to your server."),
    ],
  },
  telegram: {
    fields: [["token", t("Bot token"), t("Looks like 123456789:AA…")]],
    steps: [
      t('Open <a href="https://t.me/BotFather" target="_blank" rel="noopener">@BotFather</a> in Telegram and send <code>/newbot</code>.'),
      t("Pick a name and username, then copy the token BotFather sends you."),
      t("For group memory: BotFather → your bot → <b>Bot Settings → Group Privacy → Turn off</b>."),
      t("Paste the token below and connect."),
    ],
  },
  slack: {
    fields: [
      ["botToken", t("Bot token (xoxb-…)"), t("OAuth & Permissions → OAuth Tokens → Bot User OAuth Token")],
      ["appToken", t("App-level token (xapp-…)"), t("Basic Information → App-Level Tokens → Generate Token and Scopes → connections:write")],
    ],
    manifest: JSON.stringify(SLACK_MANIFEST, null, 2),
    steps: [
      t('Create an app at <a href="https://api.slack.com/apps" target="_blank" rel="noopener">api.slack.com/apps</a> → <b>Create New App</b> → <b>From a manifest</b> → pick your workspace → paste the JSON below (the button copies it) → <b>Next → Create</b>.'),
      t("The manifest already sets Socket Mode, the 8 bot scopes, the 4 events and the Messages tab — no ticking required. Keep <b>Socket Mode</b> on under Settings if you turn it off later."),
      t("<b>Basic Information → App-Level Tokens → Generate Token and Scopes</b>: name it <code>socket</code>, <b>Add Scope</b> → <code>connections:write</code> → <b>Generate</b> → copy the <code>xapp-…</code> token."),
      t("<b>OAuth & Permissions → OAuth Tokens → Install to Workspace</b> → Allow → copy the <b>Bot User OAuth Token</b> (<code>xoxb-…</code>), then paste both tokens below."),
      t('Invite it with <code>/invite @YourBot</code> — a bot sees nothing in a channel it has not joined. Its name and icon live under <b>App Home</b>.'),
    ],
  },
  line: {
    needsPublicHttps: true,
    fields: [
      ["channelAccessToken", t("Channel access token"), t("LINE Developers console → your channel → Messaging API tab → Channel access token (long-lived)")],
      ["channelSecret", t("Channel secret"), t("Official Account Manager → Settings → Messaging API")],
    ],
    steps: [
      t('In <a href="https://manager.line.biz/" target="_blank" rel="noopener">LINE Official Account Manager</a>, open your account → <b>Settings → Messaging API</b> → <b>Enable Messaging API</b> and pick a provider. (Since September 2024 a Messaging API channel can only be made this way, not in the Developers console.) Copy the <b>Channel secret</b> shown there.'),
      t("Same page: set <b>Webhook URL</b> to <code>{url}</code> and save. It must be public HTTPS; use a tunnel if this server has no public address.", { url: `${ov.publicUrl}/webhook/line/${b.id}` }),
      t("<b>Settings → Response settings</b>: turn <b>Webhooks</b> on, and turn <b>Auto-response messages</b> and the <b>Greeting message</b> off, or LINE's canned replies arrive next to the bot's."),
      t('The access token isn\'t in the Manager. Open the <a href="https://developers.line.biz/console/" target="_blank" rel="noopener">LINE Developers console</a> (same LINE login) → the provider you picked → your channel → <b>Messaging API</b> tab → <b>Channel access token (long-lived)</b> → <b>Issue</b> and copy it.'),
      t("Paste both values below and connect. Answers right after a message are free (reply token). Later messages use LINE's push API, which counts against your plan's monthly message allowance; on the free plan, push stops working once it runs out."),
      t("Back on the console's <b>Messaging API</b> tab: check <b>Use webhook</b> is on, then click <b>Verify</b> next to the webhook URL. It should say <b>Success</b>."),
      t("For groups: <b>Settings → Account settings</b> → allow the account to join groups and multi-person chats. Then add the account as a friend in the LINE app, or invite it into a group."),
    ],
  },
  whatsapp: {
    needsPublicHttps: true,
    fields: [
      ["accessToken", t("Permanent access token"), t("Meta Business Settings → Users → System users → Generate new token")],
      ["phoneNumberId", t("Phone number ID"), t("Meta app → WhatsApp → API Setup (a long number, not the phone number)"), { text: true }],
      ["appSecret", t("App secret"), t("Meta app → App settings → Basic → App secret")],
      ["verifyToken", t("Verify token"), t("Any phrase you make up, at least 8 characters. You type the same one into Meta's webhook settings."), { text: true }],
    ],
    steps: [
      t('At <a href="https://developers.facebook.com/apps" target="_blank" rel="noopener">developers.facebook.com/apps</a> → <b>Create app</b> → use case <b>Connect with customers through WhatsApp</b>, and link it to your Meta business portfolio.'),
      t("<b>WhatsApp → API Setup</b>: add the phone number the bot will use and verify it. It can't be a number that is still on the WhatsApp or WhatsApp Business app. Copy its <b>Phone number ID</b>."),
      t('<b>Permanent token</b>: in <a href="https://business.facebook.com/settings/system-users" target="_blank" rel="noopener">Business Settings → System users</a>, add a system user, assign it your app and WhatsApp account, then <b>Generate new token</b> with <code>whatsapp_business_messaging</code> and <code>whatsapp_business_management</code>. (The token on the API Setup page expires after 24 hours.)'),
      t("<b>App settings → Basic</b>: copy the <b>App secret</b>. Make up a verify token, paste all four values below and connect."),
      t("<b>WhatsApp → Configuration → Webhook → Edit</b>: callback URL <code>{url}</code>, the same verify token, then <b>Verify and save</b>. Under <b>Webhook fields</b>, subscribe to <b>messages</b>.", { url: `${ov.publicUrl}/webhook/whatsapp/${b.id}` }),
      t("WhatsApp lets the bot answer anyone who wrote in the last 24 hours. Scheduled messages to a chat that has been quiet longer are refused by WhatsApp. Conversations a customer starts are free; see Meta's pricing for the rest."),
      t("Groups only work through Meta's Groups API: the business number creates the group and people join with its invite link. In a group the bot answers when someone replies to it or @-mentions its number."),
    ],
  },
  custom: {
    fields: [
      ["name", t("Name"), t("Shown in this dashboard, e.g. My support bridge."), { optional: true, text: true }],
      ["sendMessageUri", t("Send message URI"), t("Mochi posts each reply here as signed JSON."), { text: true }],
      ["sendImageUri", t("Send image URI"), t("Optional. Mochi posts pictures here (base64). Leave empty to send text only."), { optional: true, text: true }],
      ["sendAudioUri", t("Send audio URI"), t("Optional. Mochi posts voice replies here (mp3, base64) when voice replies are on."), { optional: true, text: true }],
      ["sendVideoUri", t("Send video URI"), t("Optional. Mochi posts video here (base64), in the same format as images."), { optional: true, text: true }],
      ["loginUri", t("Login URI"), t("Optional. Called when the channel starts; a token it returns is sent as Authorization: Bearer."), { optional: true, text: true }],
      ["secret", t("Shared secret"), t("At least 16 characters, e.g. from openssl rand -hex 32. Your bridge uses the same one to sign and check requests.")],
    ],
    steps: [
      t("Connect Mochi to a chat system you run yourself. Your bridge talks to that system; Mochi and the bridge talk over a small signed webhook protocol, described in <a href=\"https://github.com/AM-young-fun/Mochi-ai-chatbot/blob/main/docs/custom-channel.md\" target=\"_blank\" rel=\"noopener\">docs/custom-channel.md</a>."),
      t("Pick a shared secret. Every request in both directions carries <code>X-Mochi-Timestamp</code> and <code>X-Mochi-Signature: sha256=HMAC(secret, timestamp.body)</code>."),
      t("Give Mochi your bridge's <b>send message URI</b> (required), and optionally <b>send image</b>, <b>send audio</b> and <b>send video</b> URIs and a <b>login URI</b>, then connect. With a login URI, Mochi logs in right away and checks the answer."),
      t("Point your bridge at this bot's callback URI: <code>{url}</code>. Post each incoming message there as <code>{\"type\":\"message\",\"id\",\"chat\",\"sender\",\"text\"}</code>. Mochi answers 202 and sends the reply to your send message URI, or returns it at once when the message asks for <code>\"replyMode\":\"sync\"</code>.", { url: `${ov.publicUrl}/webhook/custom/${b.id}` }),
    ],
  },
  qq: {
    fields: [["appId", "AppID", t("q.qq.com → your bot → 开发管理 (Development)")], ["appSecret", "AppSecret", t("Same page. Generate it if you haven't yet.")]],
    steps: [
      t('Sign in to the <a href="https://q.qq.com/" target="_blank" rel="noopener">QQ Bot Open Platform (QQ开放平台)</a> and create a bot (创建机器人).'),
      t("Open <b>开发管理 (Development)</b>, then copy the <b>AppID</b> and generate the <b>AppSecret</b>."),
      t("On the same page, add this server's public IP to the <b>IP白名单 (IP allowlist)</b>. QQ blocks API calls from other IPs."),
      t("Under <b>沙箱配置 (Sandbox)</b>, add your QQ account and a test group so you can try the bot before it's published."),
      t("Paste the AppID and AppSecret below and connect. The bot answers @-mentions in groups, private chats and QQ guild channels."),
      t("So the bot follows the whole group chat, not just @-mentions: the group owner opens the group's settings in the latest mobile QQ → the bot → sets <b>机器人可获取的群聊消息范围</b> to <b>获取群内全部消息</b>. Without it, QQ only delivers messages that @ the bot, so that's all it can remember."),
      t("Optional, after connecting: QQ can also deliver events by HTTP callback. On q.qq.com → <b>开发管理 → 回调配置 (Callback)</b>, set the callback URL to <code>{url}</code>, tick every group and private-chat message event offered (including any 全部消息 / all-messages event), and save. QQ checks the URL right away; it needs public HTTPS on port 443, 80, 8080 or 8443. The gateway connection keeps working alongside it, and a message that arrives both ways is answered once.", { url: `${ov.publicUrl}/webhook/qq/${b.id}` }),
    ],
  },
});

// Channels tab: a clean list of every channel; clicking one opens a modal with its status, links, setup steps,
// manifest, token form and actions. The pause/resume switch stays on the list for quick toggling.
function channelStatus(c) {
  if (c.running) return { cls: "ok", text: c.identity ? t("Live as <b>{account}</b>", { account: esc(c.identity.account) }) : t("Live") + (c.detail ? ` · ${esc(c.detail)}` : "") };
  if (c.bound) return { cls: "", text: esc(c.detail || t("connected, not running")) };
  return { cls: "bad", text: t("Not connected") };
}

function tabChannels(b) {
  const help = CHANNEL_HELP(b);
  const web = b.channels.web;
  const row = (c) => {
    const P = PLATFORM[c.platform];
    const st = channelStatus(c);
    const needsHttps = !c.bound && help[c.platform].needsPublicHttps && !hasPublicHttps();
    return `
      <div class="ch-row ${c.running ? "live" : c.bound ? "idle" : ""}">
        <button type="button" class="ch-open" data-open="${c.platform}">
          <span class="ch-ico">${P.icon}</span>
          <span class="ch-main"><b>${P.name}</b>
            <span class="ch-status"><span class="dot ${st.cls}"></span>${st.text}${c.source === "env" ? " · " + t("from .env") : ""}${needsHttps ? ` <span class="ch-tag">${t("needs public HTTPS")}</span>` : ""}</span></span>
          <span class="ch-go">${c.bound ? t("Manage") : t("Set up")} ›</span>
        </button>
        ${c.bound ? `<label class="switch" title="${esc(t("Pause / resume"))}"><input type="checkbox" data-toggle="${c.platform}" ${c.enabled ? "checked" : ""} /><span></span></label>` : `<span class="switch-gap"></span>`}
      </div>`;
  };
  $("#tab").innerHTML = `
    <p class="muted">${t("Connect this bot to the places your people chat. Tokens are verified with each platform before saving and are stored only on your server.")}</p>
    <div class="ch-list">
      ${cur.channels.map(row).join("")}
      <div class="ch-row ${web.enabled ? "live" : ""}">
        <button type="button" class="ch-open" data-open="web">
          <span class="ch-ico">🌐</span>
          <span class="ch-main"><b>${t("Website widget")}</b>
            <span class="ch-status"><span class="dot ${web.enabled ? "ok" : ""}"></span>${web.enabled ? t("On") : t("Off")} · ${t("built in, no token needed")}</span></span>
          <span class="ch-go">${t("Manage")} ›</span>
        </button>
        <label class="switch" title="${esc(t("Pause / resume"))}"><input type="checkbox" id="w-on" ${web.enabled ? "checked" : ""} /><span></span></label>
      </div>
    </div>`;

  $$("[data-open]").forEach((btn) => btn.addEventListener("click", () => (btn.dataset.open === "web" ? openWidgetModal(b) : openChannelModal(b, btn.dataset.open))));
  $$("[data-toggle]").forEach((el) => el.addEventListener("change", () => toggleChannel(b, el.dataset.toggle, el.checked)));
  $("#w-on").addEventListener("change", (e) => toggleWidget(b, e.target.checked));
}

async function toggleChannel(b, platform, on) {
  const name = PLATFORM[platform].name;
  await saveBot({ channels: { [platform]: { enabled: on } } }, on ? t("{platform} resumed", { platform: name }) : t("{platform} paused", { platform: name }));
  setTimeout(() => viewBot(b.id, "channels"), 1500);
}
async function toggleWidget(b, on) {
  await saveBot({ channels: { web: { enabled: on } } }, on ? t("Website widget on") : t("Website widget off"));
  if (!$("#modal").classList.contains("hidden")) openWidgetModal(cur.bot);
  viewBot(b.id, "channels");
}

const modalHead = (icon, name, st, extra = "") => `
  <div class="chm-head">
    <span class="ch-ico big">${icon}</span>
    <div class="chm-title"><h3>${name}</h3><div class="muted small"><span class="dot ${st.cls}"></span>${st.text}${extra}</div></div>
    <button type="button" class="chm-x" aria-label="${esc(t("Close"))}" onclick="closeModal()">×</button>
  </div>`;

function openChannelModal(b, platform) {
  const c = cur.channels.find((x) => x.platform === platform);
  if (!c) return;
  const h = CHANNEL_HELP(b)[platform];
  const P = PLATFORM[platform];
  const linkLabel = { discord: t("Invite to a server ↗"), telegram: t("Open in Telegram ↗"), slack: t("Open workspace ↗"), qq: t("Open QQ Bot console ↗") }[platform];
  const live = c.identity?.link
    ? `<section class="chm-sec">
         <div class="actions left"><a class="btn primary small" href="${esc(c.identity.link)}" target="_blank" rel="noopener">${linkLabel}</a></div>
         <div class="muted small">${t("Install link")}${platform === "discord" ? ` · ${t("the app's Installation → Guild Install scopes must include bot, otherwise this only adds slash commands")}` : ""}</div>
         <pre class="snippet" data-install>${esc(c.identity.link)}</pre>
         <div class="actions left"><button type="button" class="btn ghost small" data-copy-install>${t("Copy install link")}</button></div>
       </section>`
    : "";
  // The custom channel's saved name and URIs come back from the server; its secret never does, so empty keeps it.
  const saved = c.settings;
  const submitLabel = saved ? t("Save") : t("Connect {platform}", { platform: P.name });
  const field = ([k, label, hint, opt]) => {
    const text = k === "appId" || opt?.text;
    const keep = saved && !text;
    // "new-password" stops the browser from filling an old login into the secret and the field above it.
    return `<label>${label}<small>${hint}</small><input name="${k}" type="${text ? "text" : "password"}" value="${esc(saved?.[k] ?? "")}" ${keep ? `placeholder="${esc(t("Saved. Leave empty to keep it."))}"` : ""} autocomplete="${text ? "off" : "new-password"}" spellcheck="false" ${opt?.optional || keep ? "" : "required"} /></label>`;
  };
  const steps = `
    ${h.needsPublicHttps && !hasPublicHttps() ? deployCallout() : ""}
    <ol class="howto">${h.steps.map((s) => `<li>${s}</li>`).join("")}</ol>
    ${h.manifest ? `<p class="muted small">${t("Paste this manifest (From a manifest → paste → Next → Create):")}</p>
      <pre class="snippet" data-manifest>${esc(h.manifest)}</pre>
      <div class="actions left"><button type="button" class="btn ghost small" data-copy-manifest>${t("Copy manifest")}</button></div>` : ""}
    <form class="bind-form" data-bind>
      ${h.fields.map(field).join("")}
      <div class="actions"><button class="btn primary">${submitLabel}</button></div>
      <p class="error small" data-err></p>
    </form>`;
  modal(`
    <div class="chm">
      ${modalHead(P.icon, P.name, channelStatus(c), c.source === "env" ? " · " + t("from .env") : "")}
      ${c.bound ? `<section class="chm-sec chm-row"><span>${t("Pause / resume")}</span><label class="switch"><input type="checkbox" data-mtoggle ${c.enabled ? "checked" : ""} /><span></span></label></section>` : ""}
      ${live}
      ${c.bound
        ? `<details class="chm-sec" ${saved ? "open" : ""}><summary>${saved ? t("Settings") : t("Replace token")}</summary>${steps}</details>`
        : `<section class="chm-sec"><h4>${t("How to connect")}</h4>${steps}</section>`}
      ${c.bound && c.source === "dashboard" ? `<div class="actions chm-foot"><button class="btn danger small" data-unbind>${t("Disconnect")}</button></div>` : ""}
    </div>`);
  $("#modal-body").classList.add("wide");
  const root = $("#modal-body");

  $("[data-bind]", root).addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const body = Object.fromEntries(new FormData(form).entries());
    const btn = $("button", form);
    btn.disabled = true; btn.textContent = t("Verifying…"); $("[data-err]", form).textContent = "";
    try {
      const { channel } = await api(`/bots/${b.id}/channels/${platform}`, { method: "PUT", body });
      toast(channel.identity ? t("{platform} connected as {account} ✨", { platform: P.name, account: channel.identity.account }) : t("{platform} connected ✨", { platform: P.name }));
      closeModal();
      setTimeout(() => viewBot(b.id, "channels"), 1500);
    } catch (err) {
      $("[data-err]", form).textContent = err.message;
      btn.disabled = false; btn.textContent = submitLabel;
    }
  });
  $("[data-unbind]", root)?.addEventListener("click", async (e) => {
    if (!armed(e.currentTarget)) return;
    await api(`/bots/${b.id}/channels/${platform}`, { method: "DELETE" });
    toast(t("Disconnected"));
    closeModal();
    viewBot(b.id, "channels");
  });
  $("[data-mtoggle]", root)?.addEventListener("change", (e) => { closeModal(); toggleChannel(b, platform, e.target.checked); });
  wireCopies(root);
}

function openWidgetModal(b) {
  const web = b.channels.web;
  modal(`
    <div class="chm">
      ${modalHead("🌐", t("Website widget"), { cls: web.enabled ? "ok" : "", text: web.enabled ? t("On") : t("Off") }, " · " + t("built in, no token needed"))}
      <section class="chm-sec chm-row"><span>${t("Pause / resume")}</span><label class="switch"><input type="checkbox" id="mw-on" ${web.enabled ? "checked" : ""} /><span></span></label></section>
      <section class="chm-sec">
        <h4>${t("Add it to your site")}</h4>
        <p class="muted small">${t("Paste this before <code>&lt;/body&gt;</code> on your site:")}</p>
        <pre class="snippet" data-snippet>${esc(cur.widgetSnippet)}</pre>
        <div class="actions left"><button class="btn ghost small" data-copy-snippet>${t("Copy snippet")}</button><a class="btn ghost small" href="/widget/demo.html?bot=${b.id}&lang=${lang}" target="_blank" rel="noopener">${t("Try it ↗")}</a><a class="btn ghost small" href="#bot/${b.id}/persona">${t("Widget style")} →</a></div>
      </section>
      <section class="chm-sec">
        <label>${t("Allowed sites")} <small>${t("Comma-separated origins, e.g. https://example.com. Use * for any site.")}</small><input id="w-origins" value="${esc(web.allowedOrigins.join(", "))}" /></label>
        <div class="actions"><button class="btn primary small" id="w-save">${t("Save")}</button></div>
      </section>
    </div>`);
  $("#modal-body").classList.add("wide");
  const root = $("#modal-body");
  $("#mw-on", root).addEventListener("change", (e) => toggleWidget(b, e.target.checked));
  $("#w-save", root).addEventListener("click", async () => {
    await saveBot({ channels: { web: { allowedOrigins: $("#w-origins", root).value.split(",").map((x) => x.trim()).filter(Boolean) } } });
    b = cur.bot;
  });
  $("[data-copy-snippet]", root).addEventListener("click", async () => (await copyText(cur.widgetSnippet)) ? toast(t("Copied")) : (getSelection()?.selectAllChildren($("[data-snippet]", root)), toast(t("Select the snippet and copy it"))));
  $$("a[href^='#bot/']", root).forEach((a) => a.addEventListener("click", closeModal));
}

/** Copy buttons inside a channel modal: install link, manifest, and every URL in the setup steps. */
function wireCopies(root) {
  const copyFrom = (btnSel, srcSel, ok, fail) => {
    const btn = $(btnSel, root), src = $(srcSel, root);
    if (!btn || !src) return;
    btn.addEventListener("click", async () => (await copyText(src.textContent)) ? toast(ok) : (getSelection()?.selectAllChildren(src), toast(fail)));
  };
  copyFrom("[data-copy-install]", "[data-install]", t("Install link copied"), t("Select the link and copy it"));
  copyFrom("[data-copy-manifest]", "[data-manifest]", t("Manifest copied"), t("Select the manifest and copy it"));
  // Webhook and callback URLs in the steps (LINE's webhook today): a Copy button right next to each one.
  $$("ol.howto code", root).forEach((code) => {
    const url = code.textContent.trim();
    if (!/^https?:\/\/\S+$/.test(url)) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "copy-url";
    btn.textContent = t("Copy");
    btn.title = t("Copy this URL");
    btn.addEventListener("click", async () => {
      if (await copyText(url)) {
        toast(t("Copied"));
        btn.textContent = t("Copied ✓");
        setTimeout(() => (btn.textContent = t("Copy")), 1600);
      } else {
        getSelection()?.selectAllChildren(code);
        toast(t("Select the link and copy it"));
      }
    });
    code.after(btn);
  });
}

// Models & abilities tab
async function tabAbilities(b) {
  await ensureModels();
  const n = (id, v, min, max) => `<input type="number" id="${id}" value="${v}" min="${min}" ${max ? `max="${max}"` : ""} />`;
  const modelsLink = '<a href="https://flatkey.ai/models?utm_source=mochi_bot&utm_medium=dashboard&utm_campaign=mochi&utm_content=model_picker" target="_blank" rel="noopener">flatkey.ai/models</a>';
  const featureToast = { memory: [t("Memory on"), t("Memory off")], search: [t("Web search on"), t("Web search off")], vision: [t("Image reading on"), t("Image reading off")], tarot: [t("Tarot on"), t("Tarot off")] };
  $("#tab").innerHTML = `
    <div class="card">
      <h3>${t("Models")}</h3>
      <p class="muted small">${t("Every ability runs through your Flatkey key, so any model in the Flatkey catalog works for any job. Use a strong model for chat and a small one for background memory.")}</p>
      <div class="grid2">
        <label>${t("Chat model")}<small>${t("Main conversation")}</small>${modelPicker("m-chat", b.models.chat)}</label>
        <label>${t("Vision model")}<small>${t("Used when a message has images. Must accept image input.")}</small>${modelPicker("m-vision", b.models.vision)}</label>
        <label>${t("Memory model")}<small>${t("Background summaries and people profiles. A small model is fine.")}</small>${modelPicker("m-memory", b.models.memory)}</label>
        <label>${t("Search model")}<small>${t("Web search runs on the model's built-in search tool (Claude or GPT).")}</small>${modelPicker("m-search", b.models.search)}</label>
        <label>${t("Voice model")}<small>${t("Text-to-speech for voice replies. Leave on “No voice” to keep replies text only.")}</small>${modelPicker("m-tts", b.voice.model, t("No voice"))}</label>
        <label>${t("Video model")}<small>${t("Watches videos people send, picture and sound. Must accept video input, like Gemini.")}</small>${modelPicker("m-video", b.video?.model ?? "", t("Stills only"))}</label>
        <label>${t("Listening model")}<small>${t("Writes down what is said in voice messages and audio files. Must accept audio input, like Gemini.")}</small>${modelPicker("m-audio", b.audio?.model ?? "", t("Can't listen"))}</label>
        <label>${t("Document model")}<small>${t("Reads scanned PDFs (pages with no text in them). Must accept PDF input, like Gemini. Normal PDFs don't need it.")}</small>${modelPicker("m-doc", b.documents?.model ?? "", t("Text PDFs only"))}</label>
      </div>
      <p class="muted small">${MODELS.length ? t("{n} models available on your Flatkey key, the same list as {link}. Pick one, or choose “Custom model ID…” to type any ID.", { n: MODELS.length, link: modelsLink }) : ov.flatkey.bound ? t("Couldn't load the model list right now. Type a model ID instead.") : t('Bind your <a href="#flatkey">Flatkey API key</a> to load the model list. Until then, type a model ID.')}</p>
    </div>
    <div class="card">
      <h3>${t("Abilities &amp; cost control")}</h3>
      <div class="toggle-row"><div><b>🧠 ${t("Memory")}</b><p class="muted small">${t("Remembers people (personality, facts, interests) and what each room talks about. Costs one memory-model call every <b>{n}</b> messages per room.", { n: b.limits.memoryUpdateEvery })}</p></div><label class="switch"><input type="checkbox" id="f-memory" ${b.features.memory ? "checked" : ""} /><span></span></label></div>
      <div class="toggle-row"><div><b>🔎 ${t("Web search")}</b><p class="muted small">${t("Looks up facts it isn't sure about. Each search is one extra search-model call.")} ${b.knowledge.strict ? `<b>${t("Off while “only answer from the knowledge base” is on.")}</b>` : ""}</p></div><label class="switch"><input type="checkbox" id="f-search" ${b.features.search ? "checked" : ""} /><span></span></label></div>
      <div class="toggle-row"><div><b>🖼️ ${t("Image reading")}</b><p class="muted small">${t("Reads images people send, using the vision model. Image input uses more tokens than text.")}</p></div><label class="switch"><input type="checkbox" id="f-vision" ${b.features.vision ? "checked" : ""} /><span></span></label></div>
      <div class="toggle-row"><div><b>🔮 ${t("Tarot")}</b><p class="muted small">${t("Draws a tarot card for anyone who asks (“Mochi, draw me a card”) and gives a real reading for their question, sent with the card's picture. Each person can draw a new card every 3 hours; asking sooner shows the same card. The pictures ship with Mochi, so it costs only the usual chat reply.")}</p></div><label class="switch"><input type="checkbox" id="f-tarot" ${b.features.tarot ? "checked" : ""} /><span></span></label></div>
    </div>
    <div class="card">
      <h3>🔊 ${t("Voice replies")}</h3>
      <p class="muted small">${t("The reply is also sent as a voice message on QQ, Telegram, Discord and Slack, and read aloud in the website widget. The text is always sent too. Uses the voice model above.")}</p>
      <div class="grid3">
        <label>${t("Speak")}<select id="v-mode">
          <option value="off" ${b.voice.mode === "off" ? "selected" : ""}>${t("Never")}</option>
          <option value="asked" ${b.voice.mode === "asked" ? "selected" : ""}>${t("When someone asks for a voice message")}</option>
          <option value="always" ${b.voice.mode === "always" ? "selected" : ""}>${t("Every reply")}</option>
        </select></label>
        <label>${t("Voice")}<small>${t("A voice name the model knows, e.g. alloy.")}</small><input id="v-voice" value="${esc(b.voice.voice)}" placeholder="alloy" spellcheck="false" /></label>
        <label>${t("Speed:")} <b id="v-speed-val">${b.voice.speed}×</b><input type="range" id="v-speed" min="0.5" max="2" step="0.1" value="${b.voice.speed}" /></label>
      </div>
      <div class="actions left"><button class="btn ghost small" id="v-preview" type="button">▶️ ${t("Preview voice")}</button><span class="muted small" id="v-status"></span></div>
    </div>
    <div class="card">
      <h3>🎬 ${t("Videos")}</h3>
      <div class="toggle-row"><div><b>${t("Watch videos")}</b><p class="muted small">${t("When someone sends a video and the bot answers, a short clip goes whole to the video model, which watches the picture and listens to the sound. A longer clip becomes a few stills for the vision model plus a transcript of what is said. Video is the most expensive input, so the limits below cap it.")}</p></div><label class="switch"><input type="checkbox" id="f-video" ${b.video?.enabled !== false ? "checked" : ""} /><span></span></label></div>
      <div class="grid3">
        <label>${t("Watch whole clips up to (seconds)")}<small>${t("Longer clips use stills and a transcript instead.")}</small>${n("vd-native", b.video?.nativeMaxSeconds ?? 60, 5, 600)}</label>
        <label>${t("Look at long clips up to (seconds)")}<small>${t("Anything after this point is skipped.")}</small>${n("vd-max", b.video?.maxSeconds ?? 300, 10, 3600)}</label>
        <label>${t("Largest video (MB)")}<small>${t("Bigger files are not downloaded at all.")}</small>${n("vd-mb", b.video?.maxMB ?? 20, 1, 100)}</label>
      </div>
    </div>
    <div class="card">
      <h3>🎧 ${t("Voice messages and audio")}</h3>
      <div class="toggle-row"><div><b>${t("Listen to audio")}</b><p class="muted small">${t("When someone sends a voice message or an audio file and the bot answers, the listening model writes down what is said and the bot answers it like a typed message. In a group, recordings the bot doesn't answer are never downloaded.")}</p></div><label class="switch"><input type="checkbox" id="f-audio" ${b.audio?.enabled !== false ? "checked" : ""} /><span></span></label></div>
      <div class="grid3">
        <label>${t("Listen to recordings up to (seconds)")}<small>${t("Anything after this point is skipped.")}</small>${n("au-max", b.audio?.maxSeconds ?? 600, 10, 1800)}</label>
        <label>${t("Largest audio file (MB)")}<small>${t("Bigger files are not downloaded at all.")}</small>${n("au-mb", b.audio?.maxMB ?? 20, 1, 100)}</label>
      </div>
    </div>
    <div class="card">
      <h3>📄 ${t("Documents")}</h3>
      <div class="toggle-row"><div><b>${t("Read documents")}</b><p class="muted small">${t("When someone sends a PDF, Word (.docx) or text file and the bot answers, the bot reads it and can summarize it or answer questions about it. The text is pulled out on the server, so it costs only the tokens of the text. The document stays with the chat for 30 minutes for follow-up questions.")}</p></div><label class="switch"><input type="checkbox" id="f-docs" ${b.documents?.enabled !== false ? "checked" : ""} /><span></span></label></div>
      <div class="grid3">
        <label>${t("Largest document (MB)")}<small>${t("Bigger files are not downloaded at all.")}</small>${n("dc-mb", b.documents?.maxMB ?? 20, 1, 50)}</label>
        <label>${t("Characters of a document per reply")}<small>${t("Longer documents are cut here. About 4 characters per token.")}</small>${n("dc-chars", b.documents?.maxChars ?? 30000, 2000, 200000)}</label>
      </div>
    </div>
    <div class="card">
      <h3>${t("Safety")}</h3>
      <p class="muted small">${t("Chat messages, documents and search results can contain text aimed at the model. These guards are deterministic: they run in the server, not in the model.")}</p>
      <div class="toggle-row"><div><b>🛡️ ${t("Prompt safeguard")}</b><p class="muted small">${t("Strips role and template syntax from untrusted text, marks quoted passages as data, refuses search queries that carry URLs or tokens, and drops any reply that leaks its instructions.")}</p></div><label class="switch"><input type="checkbox" id="sfg-prompt" ${b.safeguard?.prompt !== false ? "checked" : ""} /><span></span></label></div>
      <div class="toggle-row"><div><b>🕵️ ${t("Scrub secrets from replies")}</b><p class="muted small">${t("Removes anything that looks like an API key or token from what the bot says, and blanks out any credential this server knows.")}</p></div><label class="switch"><input type="checkbox" id="sfg-redact" ${b.safeguard?.redactSecrets !== false ? "checked" : ""} /><span></span></label></div>
    </div>
    <div class="card">
      <h3>${t("Limits")}</h3>
      <div class="grid3">
        <label>${t("Daily token budget")}<small>${t("0 = no cap. The bot goes quiet once it's reached.")}</small>${n("l-budget", b.limits.dailyTokenBudget, 0)}</label>
        <label>${t("Max reply tokens")}${n("l-reply", b.limits.maxReplyTokens, 50)}</label>
        <label>${t("Chat history (messages)")}<small>${t("More history = more tokens per reply")}</small>${n("l-history", b.limits.historyMessages, 2)}</label>
        <label>${t("Memory update every N messages")}${n("l-every", b.limits.memoryUpdateEvery, 3)}</label>
        <label>${t("Max web searches per reply")}${n("l-searches", b.search.maxSearchesPerReply, 1, 5)}</label>
        <label>${t("Max images per message")}${n("l-images", b.limits.maxImagesPerMessage, 1, 6)}</label>
        <label>${t("Messages per minute per person")}<small>${t("0 = no limit. Stops one person looping the bot and burning the budget.")}</small>${n("l-flood", b.safeguard?.floodPerMinute ?? 20, 0, 120)}</label>
      </div>
      <label class="inline">${t("Search protocol")}
        <select id="s-mode"><option value="messages" ${b.search.mode === "messages" ? "selected" : ""}>Anthropic web_search (/v1/messages)</option><option value="responses" ${b.search.mode === "responses" ? "selected" : ""}>OpenAI web_search (/v1/responses)</option></select></label>
    </div>
    <div class="sticky-save"><button class="btn primary" id="save-abilities">${t("Save")}</button></div>`;
  wirePickers($("#tab"));
  for (const k of ["memory", "search", "vision", "tarot"]) $("#f-" + k).addEventListener("change", (e) => saveBot({ features: { [k]: e.target.checked } }, featureToast[k][e.target.checked ? 0 : 1]));
  $("#f-video").addEventListener("change", (e) => saveBot({ video: { enabled: e.target.checked } }, e.target.checked ? t("Video watching on") : t("Video watching off")));
  $("#f-audio").addEventListener("change", (e) => saveBot({ audio: { enabled: e.target.checked } }, e.target.checked ? t("Listening on") : t("Listening off")));
  $("#f-docs").addEventListener("change", (e) => saveBot({ documents: { enabled: e.target.checked } }, e.target.checked ? t("Document reading on") : t("Document reading off")));
  $("#sfg-prompt").addEventListener("change", (e) => saveBot({ safeguard: { prompt: e.target.checked } }, e.target.checked ? t("Safeguard on") : t("Safeguard off")));
  $("#sfg-redact").addEventListener("change", (e) => saveBot({ safeguard: { redactSecrets: e.target.checked } }, e.target.checked ? t("Secret scrubbing on") : t("Secret scrubbing off")));
  const picked = (id) => ($("#" + id + "-sel").value === "__custom" ? $("#" + id).value : $("#" + id + "-sel").value).trim();
  const voiceSettings = () => ({ mode: $("#v-mode").value, model: picked("m-tts"), voice: $("#v-voice").value.trim(), speed: Number($("#v-speed").value) });
  $("#v-speed").addEventListener("input", (e) => ($("#v-speed-val").textContent = e.target.value + "×"));
  $("#v-preview").addEventListener("click", async () => {
    const st = $("#v-status");
    st.textContent = t("Generating…");
    try {
      const res = await fetch(`/api/admin/bots/${b.id}/voice-preview`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer " + token },
        body: JSON.stringify({ voice: voiceSettings() }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || res.statusText);
      const url = URL.createObjectURL(await res.blob());
      const a = new Audio(url);
      a.onended = () => URL.revokeObjectURL(url);
      await a.play();
      st.textContent = "";
    } catch (e) {
      st.textContent = t(e.message);
    }
  });
  $("#save-abilities").addEventListener("click", () => saveBot({
    voice: voiceSettings(),
    video: { model: picked("m-video"), nativeMaxSeconds: +$("#vd-native").value, maxSeconds: +$("#vd-max").value, maxMB: +$("#vd-mb").value },
    audio: { model: picked("m-audio"), maxSeconds: +$("#au-max").value, maxMB: +$("#au-mb").value },
    documents: { model: picked("m-doc"), maxMB: +$("#dc-mb").value, maxChars: +$("#dc-chars").value },
    models: Object.fromEntries(["chat", "vision", "memory", "search"].map((k) => [k, picked("m-" + k)]).filter(([, v]) => v)),
    limits: { dailyTokenBudget: +$("#l-budget").value, maxReplyTokens: +$("#l-reply").value, historyMessages: +$("#l-history").value, memoryUpdateEvery: +$("#l-every").value, maxImagesPerMessage: +$("#l-images").value },
    safeguard: { floodPerMinute: +$("#l-flood").value },
    search: { mode: $("#s-mode").value, maxSearchesPerReply: +$("#l-searches").value },
  }).then(() => viewBot(b.id, "abilities")).catch((err) => toast(err.message)));
}

// Schedule tab: messages the bot sends by itself, on a time or a repeat.
async function tabSchedule(b) {
  const [{ schedules }, { people: allPeople }, { targets: chats }] = await Promise.all([
    api(`/bots/${b.id}/schedules`), api(`/bots/${b.id}/memory`), api(`/bots/${b.id}/schedule-targets`),
  ]);
  // Website visitors can't be scheduled for, or schedule anything themselves.
  const people = allPeople.filter((p) => p.platform !== "web");
  const chatLabel = (c) =>
    c.isDirect ? t("Private chat with {name}", { name: c.names[0] || "?" })
    : c.title ? c.title
    : c.names.length ? t("{platform} group with {names}", { platform: PLATFORM[c.platform]?.name ?? c.platform, names: c.names.join(", ") + (c.more ? ` +${c.more}` : "") }) + ` · …${c.idTail}`
    : t("{platform} group", { platform: PLATFORM[c.platform]?.name ?? c.platform }) + ` · …${c.idTail}`;
  const byRoom = new Map(chats.map((c) => [`${c.platform}:${c.roomId}`, c]));
  const roomLabel = (p, id, name) => {
    const c = byRoom.get(`${p}:${id}`);
    return `${PLATFORM[p]?.icon ?? ""} ${esc(c ? chatLabel(c) : name || id)}`;
  };
  const tzs = (Intl.supportedValuesOf?.("timeZone") ?? ["UTC"]);
  if (!tzs.includes("UTC")) tzs.unshift("UTC");
  const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const allowed = new Set(b.schedule.allowed);
  const fmtNext = (ts) => (ts ? new Date(ts).toLocaleString(undefined, { timeZone: b.schedule.timezone, dateStyle: "medium", timeStyle: "short" }) : "—");
  $("#tab").innerHTML = `
    <div class="card">
      <h3>⏰ ${t("Scheduled messages")}</h3>
      <p class="muted small">${t("Messages {name} sends by itself: a one-time reminder or a repeating message. Times are in {tz}.", { name: esc(b.persona.name), tz: esc(b.schedule.timezone) })}</p>
      <div class="mem-list">${schedules.length ? schedules.map((s) => `
        <div class="mem ${s.enabled ? "" : "muted"}"><div>
          <b>${esc(s.when)}</b> <span class="tag">${PLATFORM[s.platform]?.name ?? s.platform}</span>
          <span class="muted small"> · ${roomLabel(s.platform, s.roomId, s.roomName)} · ${s.enabled ? t("next: {when}", { when: esc(fmtNext(s.nextRun)) }) : s.cron ? t("paused") : t("done")}</span>
          <p>${s.compose ? "✍️ " : "💬 "}${esc(s.text)}</p>
          <p class="muted small">${t("Added by {who}", { who: esc(s.createdBy === "dashboard" ? t("the dashboard") : s.createdBy) })}${s.lastRun ? " · " + t("last sent {when}", { when: ago(s.lastRun) }) : ""}${s.lastError ? ` · <span class="err">⚠️ ${esc(s.lastError)}</span>` : ""}</p>
        </div><div class="actions">
          <button class="btn ghost small" data-run="${s.id}">${t("Send now")}</button>
          ${s.cron || s.enabled ? `<button class="btn ghost small" data-toggle="${s.id}" data-on="${s.enabled ? 0 : 1}">${s.enabled ? t("Pause") : t("Resume")}</button>` : ""}
          <button class="btn danger small" data-del="${s.id}">${t("Delete")}</button>
        </div></div>`).join("") : `<p class="muted">${t("Nothing scheduled yet.")}</p>`}</div>
    </div>
    <div class="card">
      <h3>➕ ${t("Add a scheduled message")}</h3>
      ${chats.length ? `
      <div class="grid3">
        <label>${t("Send to")}<select id="sc-room">${chats.map((c, i) => `<option value="${i}">${PLATFORM[c.platform]?.icon ?? ""} ${esc(chatLabel(c))}</option>`).join("")}</select></label>
        <label>${t("Repeat")}<select id="sc-repeat">
          <option value="once">${t("Once")}</option><option value="daily">${t("Every day")}</option><option value="weekdays">${t("Weekdays")}</option>
          <option value="weekly">${t("Every week")}</option><option value="cron">${t("Custom (cron)")}</option></select></label>
        <label id="sc-when-l">${t("When")}<input type="datetime-local" id="sc-at" /></label>
        <label id="sc-time-l" class="hidden">${t("Time")}<input type="time" id="sc-time" value="10:00" /></label>
        <label id="sc-dow-l" class="hidden">${t("Day")}<select id="sc-dow">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<option value="${d}">${new Date(2024, 0, 7 + d).toLocaleDateString(undefined, { weekday: "long" })}</option>`).join("")}</select></label>
        <label id="sc-cron-l" class="hidden">${t("Cron")}<small>${t("minute hour day month weekday")}</small><input id="sc-cron" placeholder="0 10 * * *" spellcheck="false" /></label>
      </div>
      <label>${t("Message")}<textarea id="sc-text" rows="2" placeholder="${esc(t("e.g. Remind everyone to drink a glass of water"))}"></textarea></label>
      <label class="check"><input type="checkbox" id="sc-compose" checked /> ${t("Let {name} write it fresh each time, in character (the text above is the instruction)", { name: esc(b.persona.name) })}</label>
      <div class="actions left"><button class="btn primary" id="sc-add">${t("Add")}</button></div>`
      : `<p class="muted">${t("{name} can only send to chats it has already talked in. Say hi to it in a group or private chat first.", { name: esc(b.persona.name) })}</p>`}
    </div>
    <div class="card">
      <h3>⚙️ ${t("Settings")}</h3>
      <label>${t("Default time zone")}<small>${t("For chats without a time zone of their own (set below).")}</small>
        <select id="sc-tz">${tzs.map((z) => `<option ${z === b.schedule.timezone ? "selected" : ""}>${esc(z)}</option>`).join("")}</select></label>
      ${browserTz && browserTz !== b.schedule.timezone ? `<p class="muted small">${t("Your browser is in {tz}.", { tz: esc(browserTz) })} <a href="#" id="sc-mytz">${t("Use it")}</a></p>` : ""}
      <h4>🌏 ${t("Time zone of each chat")}</h4>
      <p class="muted small">${t("Groups can be anywhere in the world. Scheduled messages and “remind me at 10am” use the chat's own time zone. People allowed to schedule can also change it by chatting (“our group is in São Paulo time”).")}</p>
      ${chats.length ? `<div class="mem-list">${chats.map((c) => {
        const key = `${c.platform}:${c.roomId}`;
        const own = (b.schedule.chatTimezones || {})[key] || "";
        return `<div class="chat-tz"><span>${PLATFORM[c.platform]?.icon ?? ""} ${esc(chatLabel(c))}</span>
          <select data-chat-tz="${esc(key)}" aria-label="${esc(chatLabel(c))}"><option value="">${t("Default ({tz})", { tz: esc(b.schedule.timezone) })}</option>${tzs.map((z) => `<option ${z === own ? "selected" : ""}>${esc(z)}</option>`).join("")}</select></div>`;
      }).join("")}</div>` : `<p class="muted">${t("No chats yet.")}</p>`}
      <h4>${t("Who can schedule by chatting")}</h4>
      <p class="muted small">${t("These people can say things like “{name}, remind me at 10am to drink water”, “every weekday at 9 say good morning”, “what reminders are there?” or “cancel the water reminder”. Everyone else gets a polite no.", { name: esc(b.persona.name) })}</p>
      <div class="mem-list">${people.length ? people.map((p) => {
        const key = `${p.platform}:${p.userId}`;
        return `<label class="check"><input type="checkbox" data-allow="${esc(key)}" ${allowed.has(key) ? "checked" : ""} /> ${PLATFORM[p.platform]?.icon ?? ""} <b>${esc(p.displayName)}</b> <span class="muted small">${esc(key)}</span></label>`;
      }).join("") : `<p class="muted">${t("Nobody has chatted with {name} yet.", { name: esc(b.persona.name) })}</p>`}
      ${[...allowed].filter((k) => !people.some((p) => `${p.platform}:${p.userId}` === k)).map((k) => `<label class="check"><input type="checkbox" data-allow="${esc(k)}" checked /> <span class="muted small">${esc(k)}</span></label>`).join("")}</div>
      <div class="actions left"><button class="btn primary" id="sc-save">${t("Save settings")}</button></div>
    </div>`;

  const reload = () => tabSchedule(cur.bot);
  const repeat = $("#sc-repeat");
  const showFields = () => {
    const v = repeat.value;
    $("#sc-when-l").classList.toggle("hidden", v !== "once");
    $("#sc-time-l").classList.toggle("hidden", !["daily", "weekdays", "weekly"].includes(v));
    $("#sc-dow-l").classList.toggle("hidden", v !== "weekly");
    $("#sc-cron-l").classList.toggle("hidden", v !== "cron");
  };
  repeat?.addEventListener("change", showFields);
  $("#sc-add")?.addEventListener("click", async () => {
    const r = chats[+$("#sc-room").value];
    const v = repeat.value;
    const [hh, mm] = ($("#sc-time").value || "10:00").split(":").map(Number);
    const cron = v === "daily" ? `${mm} ${hh} * * *` : v === "weekdays" ? `${mm} ${hh} * * 1-5` : v === "weekly" ? `${mm} ${hh} * * ${$("#sc-dow").value}` : v === "cron" ? $("#sc-cron").value.trim() : undefined;
    try {
      await api(`/bots/${b.id}/schedules`, { method: "POST", body: {
        platform: r.platform, roomId: r.roomId, roomName: chatLabel(r), isDirect: r.isDirect,
        ...(cron ? { cron } : { atLocal: $("#sc-at").value }),
        text: $("#sc-text").value, compose: $("#sc-compose").checked,
      } });
      toast(t("Scheduled ⏰"));
      reload();
    } catch (e) { toast(e.message); }
  });
  $$("[data-run]").forEach((x) => x.addEventListener("click", async () => {
    x.disabled = true;
    try { await api(`/bots/${b.id}/schedules/${x.dataset.run}/run`, { method: "POST" }); toast(t("Sent")); reload(); }
    catch (e) { toast(e.message); x.disabled = false; reload(); }
  }));
  $$("[data-toggle]").forEach((x) => x.addEventListener("click", async () => {
    try { await api(`/bots/${b.id}/schedules/${x.dataset.toggle}`, { method: "PATCH", body: { enabled: x.dataset.on === "1" } }); reload(); }
    catch (e) { toast(e.message); }
  }));
  $$("[data-del]").forEach((x) => x.addEventListener("click", async () => {
    if (!armed(x)) return;
    await api(`/bots/${b.id}/schedules/${x.dataset.del}`, { method: "DELETE" });
    toast(t("Deleted"));
    reload();
  }));
  $("#sc-mytz")?.addEventListener("click", (e) => { e.preventDefault(); $("#sc-tz").value = browserTz; });
  $("#sc-save").addEventListener("click", async () => {
    // "" clears a chat's own zone (back to the default); every listed chat is sent so clearing works.
    const chatTimezones = Object.fromEntries($$("[data-chat-tz]").map((x) => [x.dataset.chatTz, x.value]));
    await saveBot({ schedule: { timezone: $("#sc-tz").value, chatTimezones, allowed: $$("[data-allow]").filter((c) => c.checked).map((c) => c.dataset.allow) } });
    reload();
  });
}

// Memory tab
async function tabMemory(b) {
  const { people, rooms } = await api(`/bots/${b.id}/memory`);
  $("#tab").innerHTML = `
    <p class="muted">${t("What {name} remembers. People can also say “forget me” to the bot.", { name: esc(b.persona.name) })}</p>
    <div class="card backup">
      <h3>💾 ${t("Backup")}</h3>
      <p class="muted small">${t("One file with everything {name} remembers, its knowledge base and its settings (no keys or tokens). Download one before a restart if your server has no persistent storage, and import it afterwards.", { name: esc(b.persona.name) })}</p>
      <div class="actions left">
        <button class="btn primary small" id="bk-down">⬇️ ${t("Download backup")}</button>
        <button class="btn ghost small" id="bk-up">⬆️ ${t("Import backup")}</button>
        <input type="file" id="bk-file" accept=".json,application/json" hidden />
        <label class="check small"><input type="checkbox" id="bk-settings" checked /> ${t("Also restore persona and settings")}</label>
      </div>
    </div>
    <div class="card"><h3>${t("People")}</h3><div class="mem-list">${people.length ? people.map((p) => `
      <div class="mem"><div><b>${esc(p.displayName)}</b><span class="tag">${p.platform}</span><span class="muted small"> · ${t("{n} msgs · last seen {when}", { n: fmt(p.messageCount), when: ago(p.lastSeen) })}</span>
        ${p.personality ? `<p>🎭 ${esc(p.personality)}</p>` : ""}${p.facts.length ? `<p>📌 ${p.facts.map(esc).join(" · ")}</p>` : ""}${p.interests.length ? `<p>💖 ${p.interests.map(esc).join(", ")}</p>` : ""}
        ${!p.personality && !p.facts.length ? `<p class="muted">${t("No profile yet. It builds up as they chat.")}</p>` : ""}</div>
        <button class="btn danger small" data-fp="${p.platform}/${encodeURIComponent(p.userId)}">${t("Forget")}</button></div>`).join("") : `<p class="muted">${t("Nobody yet.")}</p>`}</div></div>
    <div class="card"><h3>${t("Rooms")}</h3><div class="mem-list">${rooms.length ? rooms.map((r) => `
      <div class="mem"><div><b>${esc(r.title || r.roomId)}</b><span class="tag">${r.platform}</span>
        ${r.summary ? `<p>${esc(r.summary)}</p>` : `<p class="muted">${t("No summary yet ({n} new msgs).", { n: r.msgsSinceUpdate })}</p>`}${r.recentTopics.length ? `<p>🗂️ ${r.recentTopics.map(esc).join(" · ")}</p>` : ""}</div>
        <button class="btn danger small" data-fr="${r.platform}/${encodeURIComponent(r.roomId)}">${t("Forget")}</button></div>`).join("") : `<p class="muted">${t("No rooms yet.")}</p>`}</div></div>`;
  $("#bk-down").addEventListener("click", async () => {
    const r = await fetch(`/api/admin/bots/${b.id}/backup`, { headers: { authorization: "Bearer " + token } });
    if (!r.ok) return toast(t("Download failed"));
    const name = /filename="([^"]+)"/.exec(r.headers.get("content-disposition") || "")?.[1] || "mochi-backup.json";
    const a = document.createElement("a");
    a.href = URL.createObjectURL(await r.blob());
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });
  $("#bk-up").addEventListener("click", () => $("#bk-file").click());
  $("#bk-file").addEventListener("change", async (e) => {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f) return;
    let backup;
    try { backup = JSON.parse(await f.text()); } catch { return toast(t("That isn't a Mochi backup file.")); }
    if (backup?.format !== "mochi-backup") return toast(t("That isn't a Mochi backup file."));
    const m = backup.memory || {};
    const ok = await ask(t("Replace what {name} remembers and its knowledge base with this backup ({people} people, {rooms} rooms, {messages} messages, {docs} documents, from {when})?", {
      name: b.persona.name, people: (m.people || []).length, rooms: (m.rooms || []).length, messages: (m.messages || []).length, docs: (backup.knowledge || []).length, when: String(backup.createdAt || "").slice(0, 10),
    }), t("Import backup"));
    if (!ok) return;
    try {
      const r = await api(`/bots/${b.id}/restore`, { method: "POST", body: { backup, settings: $("#bk-settings").checked } });
      toast(t("Backup imported: {people} people, {rooms} rooms, {messages} messages, {docs} documents", r));
      await refreshOverview();
      viewBot(b.id, "memory");
    } catch (err) {
      toast(err.message);
    }
  });
  $$("[data-fp]").forEach((x) => x.addEventListener("click", async () => { if (!armed(x)) return; await api(`/bots/${b.id}/memory/people/${x.dataset.fp}`, { method: "DELETE" }); toast(t("Forgotten")); tabMemory(b); }));
  $$("[data-fr]").forEach((x) => x.addEventListener("click", async () => { if (!armed(x)) return; await api(`/bots/${b.id}/memory/rooms/${x.dataset.fr}`, { method: "DELETE" }); toast(t("Forgotten")); tabMemory(b); }));
}

// Playground tab
function tabPlayground(b) {
  $("#tab").innerHTML = `
    <div class="card chat">
      <div id="pg-log" class="chat-log"><div class="msg meta">${t("Chat with {name} using its current settings. This makes real Flatkey calls.", { name: esc(b.persona.name) })}</div>
        ${b.persona.greeting ? `<div class="msg bot">${esc(b.persona.greeting)}</div>` : ""}</div>
      <form id="pg-form" class="chat-input">
        <label class="btn ghost small attach" title="${esc(t("Attach image"))}">📎<input type="file" id="pg-file" accept="image/*" hidden /></label>
        <input id="pg-text" placeholder="${esc(t("Message {name}…", { name: b.persona.name }))}" autocomplete="off" />
        <button class="btn primary" type="submit">${t("Send")}</button>
      </form>
      <p id="pg-attached" class="muted small"></p>
    </div>`;
  let img = null;
  $("#pg-file").addEventListener("change", (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = () => { img = r.result; $("#pg-attached").textContent = t("📎 {file} attached", { file: f.name }); };
    r.readAsDataURL(f);
  });
  const add = (cls, html) => { const d = document.createElement("div"); d.className = "msg " + cls; d.innerHTML = html; $("#pg-log").appendChild(d); $("#pg-log").scrollTop = 1e9; return d; };
  $("#pg-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = $("#pg-text").value.trim();
    if (!text && !img) return;
    add("me", esc(text) + (img ? `<img src="${img}" alt="" />` : ""));
    const body = { text, image: img };
    $("#pg-text").value = ""; img = null; $("#pg-attached").textContent = ""; $("#pg-file").value = "";
    const wait = add("bot", "…");
    try {
      const { reply, ms } = await api(`/bots/${b.id}/test-chat`, { method: "POST", body });
      wait.innerHTML = reply ? esc(reply.text) : `<i class="muted">${t("(no reply: check “When to reply” in Persona)")}</i>`;
      const tags = [reply?.usedKnowledge?.length && `📚 ${reply.usedKnowledge.map((k) => k.title).join(", ")}`, reply?.usedSearch && "🔎 " + t("searched"), reply?.usedVision && "🖼️ " + t("read image"), `${(ms / 1000).toFixed(1)}s`].filter(Boolean);
      add("meta", esc(tags.join(" · ")));
    } catch (err) { wait.innerHTML = `<span class="error">${esc(err.message)}</span>`; }
  });
}

// ── Flatkey key page ─────────────────────────────────────────────
function viewFlatkey() {
  const k = ov.flatkey;
  const from = k.source === "dashboard" ? t("bound in this dashboard") : t("from FLATKEY_API_KEY in .env");
  view().innerHTML = `
    <header class="page-head"><h2>${t("Flatkey API key")}</h2><p class="muted">${t("All your bots run on Flatkey. One key powers chat, image reading, web search and memory for every bot.")}</p></header>
    <div class="card key-status">${k.bound
      ? `<span class="big">✅</span><div><b>${t("Key bound. Your bots are awake.")}</b><br /><span class="muted small"><code>${esc(k.masked)}</code> · ${from}</span></div>${k.source === "dashboard" ? `<button class="btn danger small" id="unbind-key">${t("Unbind")}</button>` : ""}`
      : `<span class="big">😴</span><div><b>${t("No key bound yet.")}</b><br /><span class="muted small">${t("Your bots can't reply until there's a Flatkey API key. Follow the steps below.")}</span></div>`}</div>
    <div class="card"><ol class="steps">
      <li><div><b>${t("Create a key on Flatkey")}</b><p class="muted small">${t("Sign in or sign up, then create a new API key and copy it. New accounts get $1 in free credit.")}</p></div>
        <a id="create-key-link" class="btn primary" href="${esc(k.keysUrl)}" target="_blank" rel="noopener">${t("Create a key on Flatkey ↗")}</a></li>
      <li><div><b>${t("Paste it here and bind")}</b><p class="muted small">${t("Mochi checks the key with Flatkey before saving it. It's stored only on your server and is never shown in full again.")}</p></div>
        <form id="key-form" class="key-form"><input id="key-input" type="password" placeholder="${esc(t("Paste your Flatkey API key"))}" autocomplete="off" spellcheck="false" /><button class="btn primary" type="submit">${t("Bind key")}</button></form>
        <p id="key-error" class="error small"></p></li>
      <li><div><b>${t("Pick your models")}</b><p class="muted small">${t("Once the key is bound, every model on your Flatkey account appears under each bot's <b>Models &amp; abilities</b>.")}</p></div></li>
    </ol></div>
    <div class="card why-mini"><b>${t("Why Flatkey?")}</b>
      <p>💸 ${t("Mainstream models like GPT, Claude, DeepSeek, Kimi and GLM are at least 20% below official pricing, and failed calls cost $0.")}</p>
      <p>⏱️ ${t("A chatbot needs several kinds of models. With Flatkey that's one key, one balance and one bill instead of an account per provider.")}</p>
      <p class="slogan">${t("Official models. Better prices.")}</p></div>`;
  $("#unbind-key")?.addEventListener("click", async (e) => {
    if (!armed(e.target)) return;
    ov.flatkey = await api("/flatkey", { method: "DELETE" });
    modelsLoaded = false; renderNav(); viewFlatkey();
    toast(ov.flatkey.bound ? t("Using the key from .env") : t("Key unbound"));
  });
  $("#key-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const apiKey = $("#key-input").value.trim();
    if (!apiKey) return;
    const btn = $("#key-form button");
    btn.disabled = true; btn.textContent = t("Checking…"); $("#key-error").textContent = "";
    try {
      const r = await api("/flatkey", { method: "PUT", body: { apiKey } });
      ov.flatkey = r; modelsLoaded = false; renderNav(); viewFlatkey();
      toast(t("Key bound ✨ {n} models available", { n: r.models }));
    } catch (err) {
      $("#key-error").textContent = err.message;
      btn.disabled = false; btn.textContent = t("Bind key");
    }
  });
}

// ── Usage page ───────────────────────────────────────────────────
const FEATURE_LABEL = () => ({ chat: "💬 " + t("chat"), vision: "🖼️ " + t("vision"), video: "🎬 " + t("video"), audio: "🎧 " + t("audio"), document: "📄 " + t("document"), search: "🔎 " + t("search"), memory: "🧠 " + t("memory") });
async function viewUsage() {
  await refreshOverview();
  const [{ pricing }] = await Promise.all([api("/pricing"), ensureModels()]);
  view().innerHTML = `
    <header class="page-head"><h2>${t("Usage &amp; cost")}</h2><p class="muted">${t("Token usage across your bots, by ability and model.")}</p>
      <div class="filters"><select id="u-bot"><option value="">${t("All bots")}</option>${ov.bots.map((b) => `<option value="${b.id}">${esc(b.persona.avatar)} ${esc(b.persona.name)}</option>`).join("")}</select>
      <select id="u-days"><option value="1">${t("Today")}</option><option value="7" selected>${t("7 days")}</option><option value="30">${t("30 days")}</option></select></div></header>
    <div class="card"><h3>${t("Tokens per day")}</h3><div id="u-chart" class="bars"></div></div>
    <div class="card"><table class="table"><thead><tr><th>${t("Bot")}</th><th>${t("Ability")}</th><th>${t("Model")}</th><th>${t("Calls")}</th><th>${t("Input")}</th><th>${t("Output")}</th><th>${t("Est. cost")}</th></tr></thead><tbody id="u-rows"></tbody></table></div>
    <div class="card">
      <h3>${t("Pricing table")} <span class="muted small">${t("(optional, for cost estimates)")}</span></h3>
      <p class="muted small">${t("$ per 1M tokens. Copy these from your Flatkey console pricing page.")}</p>
      <table class="table" id="pricing-table"><thead><tr><th>${t("Model")}</th><th>${t("Input $/1M")}</th><th>${t("Output $/1M")}</th><th></th></tr></thead><tbody></tbody></table>
      <div class="actions"><button class="btn ghost" id="add-price">${t("+ Add model")}</button><button class="btn primary" id="save-pricing">${t("Save pricing")}</button></div>
    </div>`;
  const renderPricing = (p) => {
    const rows = Object.entries(p);
    $("#pricing-table tbody").innerHTML = (rows.length ? rows : [["", { inputPerM: "", outputPerM: "" }]]).map(([m, v]) => `
      <tr><td><input list="model-list" class="pr-model" value="${esc(m)}" placeholder="${esc(t("model id"))}" /></td>
      <td><input type="number" step="0.001" min="0" class="pr-in" value="${v.inputPerM}" /></td>
      <td><input type="number" step="0.001" min="0" class="pr-out" value="${v.outputPerM}" /></td>
      <td><button class="btn danger small pr-del" type="button">✕</button></td></tr>`).join("");
    $$(".pr-del").forEach((x) => x.addEventListener("click", () => x.closest("tr").remove()));
  };
  const collect = () => {
    const out = {};
    $$("#pricing-table tbody tr").forEach((tr) => { const m = $(".pr-model", tr).value.trim(); if (m) out[m] = { inputPerM: +$(".pr-in", tr).value || 0, outputPerM: +$(".pr-out", tr).value || 0 }; });
    return out;
  };
  renderPricing(pricing);
  $("#add-price").addEventListener("click", () => { const p = collect(); p[""] = { inputPerM: "", outputPerM: "" }; renderPricing(p); });
  $("#save-pricing").addEventListener("click", async () => { await api("/pricing", { method: "PUT", body: { pricing: collect() } }); toast(t("Pricing saved")); load(); });

  const names = Object.fromEntries(ov.bots.map((b) => [b.id, `${b.persona.avatar} ${b.persona.name}`]));
  const labels = FEATURE_LABEL();
  const load = async () => {
    const q = new URLSearchParams({ days: $("#u-days").value, ...($("#u-bot").value ? { bot: $("#u-bot").value } : {}) });
    const { rows, byDay } = await api("/usage?" + q);
    const max = Math.max(1, ...byDay.map((d) => d.tokens));
    $("#u-chart").innerHTML = byDay.length
      ? byDay.map((d) => `<div class="bar" style="height:${(d.tokens / max) * 100}%" data-v="${esc(t("{n} tokens", { n: fmt(d.tokens) }))}"><span>${d.day.slice(5)}</span></div>`).join("")
      : `<p class="muted">${t("No usage yet. Say hi in a bot's Playground!")}</p>`;
    $("#u-rows").innerHTML = rows.length
      ? rows.map((r) => `<tr><td>${esc(names[r.botId] || r.botId)}</td><td>${labels[r.feature] || esc(r.feature)}</td><td>${esc(r.model)}</td><td>${fmt(r.calls)}</td><td>${fmt(r.promptTokens)}</td><td>${fmt(r.completionTokens)}</td><td>${money(r.estCost)}</td></tr>`).join("")
      : `<tr><td colspan="7" class="muted">${t("No usage yet.")}</td></tr>`;
  };
  $("#u-days").addEventListener("change", load);
  $("#u-bot").addEventListener("change", load);
  load();
}

// ── Storage page ─────────────────────────────────────────────────
async function viewStorage() {
  view().innerHTML = `<header class="page-head"><h2>${t("Storage")}</h2><p class="muted">${t("Where Mochi keeps its data, and what we recommend for your setup.")}</p></header><div class="card"><p class="muted">${t("Checking…")}</p></div>`;
  const r = await checkStorage();
  if (!r) return (view().innerHTML = `<div class="card"><p class="muted">${t("Storage details aren't available on this server.")}</p></div>`);
  const icon = { ok: "✅", info: "💡", warn: "⚠️" };
  const tips = [...r.tips].sort((a, b) => ({ warn: 0, info: 1, ok: 2 })[a.level] - ({ warn: 0, info: 1, ok: 2 })[b.level]);
  const row = (k, v) => `<tr><th>${k}</th><td>${v}</td></tr>`;
  view().innerHTML = `
    <header class="page-head"><h2>${t("Storage")}</h2><p class="muted">${t("Where Mochi keeps its data, and what we recommend for your setup.")}</p></header>
    <div class="card">
      <h3>${t("Recommendations")}</h3>
      <ul class="tips">${tips.map((x) => `<li class="tip ${x.level}"><span>${icon[x.level]}</span><span>${esc(t(x.text, x.vars))}</span></li>`).join("")}</ul>
    </div>
    <div class="card">
      <h3>${t("Your setup")}</h3>
      <table class="table kv">
        ${row(t("Database"), `${r.database.kind === "postgres" ? "PostgreSQL" : t("Local (SQLite)")} <span class="muted small">${esc(r.database.label)}</span>`)}
        ${row(t("Database response"), `${r.database.latencyMs} ms`)}
        ${row(t("RAM layer"), r.cache.on ? t("On: {rooms} rooms, {people} people, {messages} messages in memory ({mb} MB)", r.cache) : t("Off (STORAGE_CACHE=off)"))}
        ${row(t("Server memory"), t("{memory} MB available, Mochi uses {process} MB", { memory: r.host.memoryMb, process: r.host.processMb }))}
        ${r.host.name ? row(t("Host"), esc(r.host.name)) : ""}
      </table>
      <p class="muted small">${t("Switching between local and PostgreSQL keeps your data: stop Mochi, run <code>npm run db -- copy --to …</code>, then change DATABASE_URL. See the README.")}</p>
    </div>`;
}

// ── start ────────────────────────────────────────────────────────
setLang(lang);
if (token) boot().catch(() => showLogin()); else showLogin();
