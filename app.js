(() => {
"use strict";
const M = Object.freeze((() => {
const VERSION = 1;
const SHOW_MISSING = false;
function uid() {
  if (globalThis.crypto && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return "id-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
}
function newClip() {
  return { id: uid(), url: "", start: "", end: "", whole: false };
}
function newScene(order = 0) {
  return {
    id: uid(), order, name: "", description: "",
    clips: [newClip()],
    durationManual: null,
    says: "", onScreenText: "", mustKeep: "",
    voice: { state: "", url: "" },
    saved: false,
  };
}
function emptyReel() {
  return { v: VERSION, title: "", driveFolder: "", scenes: [], updatedAt: null };
}
const str = (x) => (typeof x === "string" ? x : x == null ? "" : String(x));
function normalizeReel(input) {
  if (input == null) return emptyReel();
  const src = input && typeof input === "object" && input.reel && typeof input.reel === "object" ? input.reel : input;
  if (typeof src !== "object" || Array.isArray(src)) throw new Error("Bu bir reel değil (nesne bekleniyordu).");
  const scenesIn = src.scenes == null ? [] : src.scenes;
  if (!Array.isArray(scenesIn)) throw new Error("\"scenes\" bir liste olmalı.");
  const scenes = scenesIn
    .filter((s) => s && typeof s === "object")
    .map((s, i) => normalizeScene(s, i))
    .sort((a, b) => a.order - b.order)
    .map((s, i) => ({ ...s, order: i }));
  return { ...src, v: VERSION, title: str(src.title ?? src.name), driveFolder: str(src.driveFolder), scenes, updatedAt: src.updatedAt ?? null };
}
function normalizeScene(s, i) {
  const clips = Array.isArray(s.clips)
    ? s.clips.filter((c) => c && typeof c === "object").map((c) => ({
        ...c, id: str(c.id) || uid(), url: str(c.url), start: str(c.start), end: str(c.end), whole: !!c.whole,
      }))
    : [];
  const v = s.voice && typeof s.voice === "object" ? s.voice : {};
  const state = v.state === "link" || v.state === "none" ? v.state : "";
  const dm = typeof s.durationManual === "number" && isFinite(s.durationManual) && s.durationManual >= 0 ? s.durationManual : null;
  return {
    ...s,
    id: str(s.id) || uid(),
    order: typeof s.order === "number" && isFinite(s.order) ? s.order : i,
    name: str(s.name), description: str(s.description),
    clips, durationManual: dm,
    says: str(s.says), onScreenText: str(s.onScreenText), mustKeep: str(s.mustKeep),
    voice: { ...v, state, url: str(v.url) },
    saved: s.saved === true,
  };
}
function parseTime(text) {
  const t = str(text).trim().replace(",", ".");
  if (!t) return null;
  if (!/^\d+(\.\d+)?$|^\d+(:\d{1,2}){1,2}(\.\d+)?$/.test(t)) return NaN;
  const parts = t.split(":").map(Number);
  let sec = 0;
  for (const p of parts) sec = sec * 60 + p;
  if (parts.length > 1 && parts.slice(1).some((p) => p >= 60)) return NaN;
  return sec;
}
function secPart(x) {
  const r = Math.round(x * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1).replace(".", ",");
}
function fmt(sec) {
  if (sec == null || !isFinite(sec)) return "–";
  const r = Math.round(sec * 10) / 10;
  if (r < 60) return secPart(r) + " sn";
  return fmtTotal(r);
}
function fmtTotal(sec) {
  const r = Math.round((sec || 0) * 10) / 10;
  const m = Math.floor(r / 60);
  return m + " dk " + secPart(r - m * 60) + " sn";
}
function fmtInput(sec) {
  if (sec == null || !isFinite(sec)) return "";
  const r = Math.round(sec * 10) / 10;
  if (r < 60) return Number.isInteger(r) ? String(r) : r.toFixed(1).replace(".", ",");
  const m = Math.floor(r / 60);
  const rest = Math.round((r - m * 60) * 10) / 10;
  const s = Number.isInteger(rest) ? String(rest).padStart(2, "0") : rest.toFixed(1).padStart(4, "0").replace(".", ",");
  return m + ":" + s;
}
function clipInfo(c) {
  const hasUrl = !!str(c.url).trim();
  if (c.whole) {
    const d = Number(c.durationSec);
    return { sec: isFinite(d) && d > 0 ? d : null, whole: true, ok: true, hasUrl };
  }
  const a = parseTime(c.start);
  const b = parseTime(c.end);
  if (a == null && b == null) {
    const d = Number(c.durationSec);
    if (isFinite(d) && d > 0) return { sec: d, ok: true, fromFile: true, hasUrl };
    return { sec: null, ok: false, empty: true, err: "aralık yazılmadı", hasUrl };
  }
  if (a == null || b == null) return { sec: null, ok: false, err: "aralığın bir ucu eksik", hasUrl };
  if (isNaN(a) || isNaN(b)) return { sec: null, ok: false, err: "0:12 ya da 12 gibi yaz", hasUrl };
  if (b <= a) return { sec: null, ok: false, err: "bitiş başlangıçtan önce", hasUrl };
  return { sec: b - a, ok: true, hasUrl };
}
function computedDuration(scene) {
  const c = scene.clips[0];
  if (!c) return { sec: null, complete: false };
  const ci = clipInfo(c);
  return { sec: ci.ok && ci.sec != null ? ci.sec : null, complete: ci.ok && ci.sec != null };
}
function computedDurationAll(scene) {
  let sec = 0, n = 0, complete = scene.clips.length > 0;
  for (const c of scene.clips) {
    const ci = clipInfo(c);
    if (ci.ok && ci.sec != null) { sec += ci.sec; n++; } else complete = false;
  }
  return { sec: n ? sec : null, complete };
}
function moveScene(reel, id, dir) {
  const i = reel.scenes.findIndex((s) => s.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= reel.scenes.length) return false;
  [reel.scenes[i], reel.scenes[j]] = [reel.scenes[j], reel.scenes[i]];
  reel.scenes.forEach((s, k) => { s.order = k; });
  return true;
}
function missing(scene) {
  const out = [];
  const c = scene.clips[0];
  if (!c || !str(c.url).trim()) out.push("video linki yok");
  const ci = c ? clipInfo(c) : { empty: true, ok: false };
  if (!ci.ok) out.push(ci.empty ? "aralık yok" : "aralık hatalı");
  if (scene.voice.state === "") out.push("ses kaydı seçilmedi");
  else if (scene.voice.state === "link" && !scene.voice.url.trim()) out.push("ses linki boş");
  return out;
}
function totals(reel) {
  let sec = 0, unknown = 0;
  for (const s of reel.scenes) {
    const e = computedDuration(s);
    if (e.sec == null) unknown++; else sec += e.sec;
  }
  return { count: reel.scenes.length, sec, unknown };
}
function sceneLabel(i) {
  return "Sahne " + (i + 1);
}
function folderIdOf(input) {
  const s = str(input).trim();
  if (!s) return "";
  let m = s.match(/\/folders\/([A-Za-z0-9_-]{10,})/);
  if (m) return m[1];
  m = s.match(/[?&]id=([A-Za-z0-9_-]{10,})/);
  if (m) return m[1];
  return /^[A-Za-z0-9_-]{10,}$/.test(s) ? s : "";
}
function isHttpUrl(u) {
  return /^https?:\/\/\S+$/i.test(str(u).trim());
}
function toText(reel) {
  const t = totals(reel);
  const lines = [];
  lines.push("REEL: " + (reel.title.trim() || "(başlık yok)"));
  lines.push("Drive klasörü: " + (str(reel.driveFolder).trim() || "–"));
  lines.push(t.count + " sahne · " + fmtTotal(t.sec) + (t.unknown ? " (" + t.unknown + " sahnenin süresi belli değil)" : ""));
  const block = (label, text) => {
    const v = str(text).trim();
    lines.push(label + ": " + (v ? (v.includes("\n") ? "\n  " + v.split("\n").join("\n  ") : v) : "–"));
  };
  reel.scenes.forEach((s, i) => {
    lines.push("");
    lines.push(("SAHNE " + (i + 1) + (s.name.trim() ? " — " + s.name.trim() : "")).toLocaleUpperCase("tr-TR"));
    const v = s.clips[0];
    if (v) {
      const ci = clipInfo(v);
      const range = v.whole || ci.fromFile ? "tamamı" : ci.ok ? v.start.trim() + "–" + v.end.trim() : ci.empty ? "aralık yok" : "aralık hatalı (" + ci.err + ")";
      lines.push("Ham video: " + (v.url.trim() || "(link yok)") + " — " + range);
    } else lines.push("Ham video: –");
    const dur = computedDuration(s).sec;
    if (dur != null) lines.push("Süre: " + fmt(dur));
    s.clips.slice(1).forEach((x, k) => {
      const ci = clipInfo(x);
      lines.push("Ayrıca kayıtlı video " + (k + 2) + ": " + (x.url.trim() || "(link yok)") + " — " + (x.whole ? "tamamı" : ci.ok ? x.start.trim() + "–" + x.end.trim() : "aralık yok"));
    });
    block("Açıklama", s.description);
    block("Söylenecekler", s.says);
    block("Atlanmaması gerekenler", s.mustKeep);
    lines.push("Ses kaydı: " + (s.voice.state === "none" ? "bu sahnede yok" : s.voice.state === "link" ? (s.voice.url.trim() || "(link boş)") : "SEÇİLMEDİ"));
    const m = missing(s);
    if (SHOW_MISSING && m.length) lines.push("Eksik: " + m.join(", "));
  });
  return lines.join("\n");
}
function toWhatsApp(reel) {
  const t = totals(reel);
  const out = [];
  const title = str(reel.title).trim();
  if (title) out.push("*" + title + "*");
  const folder = str(reel.driveFolder).trim();
  if (folder) out.push("Drive klasörü:", folder);
  out.push(t.count + " sahne · " + fmtTotal(t.sec));
  const para = (label, text) => {
    const v = str(text).trim();
    if (v) out.push(label + ":", v);
  };
  reel.scenes.forEach((s, i) => {
    out.push("");
    const dur = computedDuration(s).sec;
    out.push("*" + sceneLabel(i) + (s.name.trim() ? " — " + s.name.trim() : "") + "*" + (dur != null ? " · " + fmt(dur) : ""));
    s.clips.forEach((c, k) => {
      const url = str(c.url).trim();
      const ci = clipInfo(c);
      const range = c.whole ? "tamamı" : ci.ok && !ci.fromFile ? c.start.trim() + "–" + c.end.trim() : "";
      if (!url && !range) return;
      out.push((k ? k + 1 + ". video" : "Ham video") + (range ? " (" + range + ")" : "") + ":" + (c.name ? " " + str(c.name).trim() : ""));
      if (url) out.push(url);
    });
    para("Açıklama", s.description);
    if (s.voice.state === "none") para("Söylenecekler", s.says);
    para("Atlanmaması gerekenler", s.mustKeep);
    if (s.voice.state === "none") out.push("Ses kaydı yok");
    else if (s.voice.state === "link" && s.voice.url.trim()) out.push("Ses kaydı:" + (s.voice.name ? " " + str(s.voice.name).trim() : ""), s.voice.url.trim());
  });
  return out.join("\n");
}
const WA_MAX_URL = 30000;
function whatsAppHref(text) {
  const href = "https://wa.me/?text=" + encodeURIComponent(text);
  return href.length <= WA_MAX_URL ? href : null;
}
function allSaved(reel) {
  return reel.scenes.length > 0 && reel.scenes.every((s) => s.saved === true);
}
function exportJSON(reel) {
  return JSON.stringify(reel, null, 2);
}
function importJSON(text) {
  return normalizeReel(JSON.parse(text));
}
return { VERSION, SHOW_MISSING, uid, newClip, newScene, emptyReel, normalizeReel, parseTime, fmt, fmtTotal, fmtInput, clipInfo, computedDuration, computedDurationAll, moveScene, missing, totals, sceneLabel, folderIdOf, isHttpUrl, toText, toWhatsApp, WA_MAX_URL, whatsAppHref, allSaved, exportJSON, importJSON };
})());
const LAST_KEY = "reel-sahne-zinciri:last";
function rememberReel(r) {
  try {
    const title = typeof r.title === "string" ? r.title : "", driveFolder = typeof r.driveFolder === "string" ? r.driveFolder : "";
    if (title.trim() || driveFolder.trim()) localStorage.setItem(LAST_KEY, JSON.stringify({ title, driveFolder }));
    else localStorage.removeItem(LAST_KEY);
  } catch {   }
}
function recallReel() {
  try {
    const o = JSON.parse(localStorage.getItem(LAST_KEY) || "null");
    if (!o || typeof o !== "object") return null;
    const title = typeof o.title === "string" ? o.title : "", driveFolder = typeof o.driveFolder === "string" ? o.driveFolder : "";
    return title.trim() || driveFolder.trim() ? { title, driveFolder } : null;
  } catch { return null; }
}
const STORAGE_KEYS = { local: ["reel-sahne-zinciri:v1"], session: ["reel-sahne-zinciri:view"] };
function clearStoredData() {
  try { STORAGE_KEYS.local.forEach((k) => localStorage.removeItem(k)); } catch {   }
  try { STORAGE_KEYS.session.forEach((k) => sessionStorage.removeItem(k)); } catch {   }
}
function createMemoryStore() {
  let data = null;
  return {
    load: () => data,
    save: (reel) => { data = reel; return true; },
    subscribe: () => () => {},
  };
}
const DEFAULT_KEY = "reel-sahne-zinciri:v1";
function createLocalStore(key = DEFAULT_KEY) {
  const load = () => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  };
  const save = (reel) => {
    try {
      localStorage.setItem(key, JSON.stringify(reel));
      return true;
    } catch {
      return false;
    }
  };
  const subscribe = (fn) => {
    const onStorage = (e) => {
      if (e.key === key) fn(load());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  };
  return { load, save, subscribe };
}
clearStoredData();
const store = createMemoryStore();
let reel = loadReel();
const remembered = recallReel();
if (remembered) Object.assign(reel, remembered);
const ui = {
  open: null,
  confirmScene: null,
  confirmClip: null,
  flash: "",
  flashTimer: null,
  titleDone: !!remembered,
};
const app = document.getElementById("app");
function loadReel() {
  try {
    return M.normalizeReel(store.load());
  } catch {
    return M.emptyReel();
  }
}
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k === "value") el.value = v;
    else if (k === "checked") el.checked = !!v;
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
const ICONS = {
  plus: "M12 5v14M5 12h14",
  chev: "M6 9l6 6 6-6",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  out: "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
  alert: "M12 9v4M12 17h.01M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z",
  close: "M6 6l12 12M18 6L6 18",
  mic: "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3",
  film: "M3 6h13v12H3zM16 10l5-3v10l-5-3",
  check: "M5 12l5 5 9-10",
  send: "M21 3L10 14M21 3l-7 18-4-7-7-4z",
  folder: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
};
function icon(name, cls = "ic") {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", cls);
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const p = document.createElementNS(NS, "path");
  p.setAttribute("d", ICONS[name]);
  svg.append(p);
  return svg;
}
function autosize(ta) {
  ta.style.height = "auto";
  ta.style.height = ta.scrollHeight + 2 + "px";
}
function commit(scene) {
  if (scene) scene.saved = false;
  reel.updatedAt = new Date().toISOString();
  store.save(reel);
  refreshMeta();
  if (scene) refreshScene(scene);
  rememberReel(reel);
  planChanged();
}
const SYNC_WAIT = 1200;
let sync = newSync("");
function newSync(folderId) {
  return { folderId, checked: false, checking: false, asked: false, fileId: null, bad: new Set(), known: {}, base: "",
    off: "", lastKey: "", timer: null, busy: false, running: null, needsAuth: false };
}
function resetSync(folderId) { clearTimeout(sync.timer); sync = newSync(folderId); }
function planKey(r) {
  const { updatedAt, driveFolderName, driveFolderNameId, ...rest } = r;
  return JSON.stringify(rest);
}
function syncActive() {
  const P = picker();
  return !!(P && P.plans && sync.checked && !sync.off && sync.folderId && sync.folderId === M.folderIdOf(reel.driveFolder));
}
function planChanged() {
  if (!picker()) return;
  const id = M.folderIdOf(reel.driveFolder);
  if (id !== sync.folderId) { resetSync(id); checkPlan(); return; }
  if (!syncActive()) return;
  clearTimeout(sync.timer);
  sync.timer = setTimeout(() => flushPlan(), SYNC_WAIT);
}
function planLoading() {
  return !!(picker() && sync.checking && !reel.scenes.length);
}
async function checkPlan() {
  const P = picker();
  const id = M.folderIdOf(reel.driveFolder);
  if (!P || !P.plans || !id || !P.hasToken()) return false;
  if (sync.folderId !== id) resetSync(id);
  const ctx = sync;
  if (ctx.checked || ctx.checking) return false;
  ctx.checking = true;
  render();
  try {
    const files = await P.plans(id);
    for (const f of files) {
      if (ctx !== sync) return false;
      let loaded;
      try { loaded = M.normalizeReel(JSON.parse(await P.readPlan(f.id))); } catch (e) {
        if (e && e.code && e.code !== "nowrite") throw e;
        ctx.bad.add(f.id);
        ctx.known[f.id] = f.modifiedTime;
        continue;
      }
      if (ctx !== sync) return false;
      ctx.checked = true;
      ctx.known[f.id] = f.modifiedTime;
      ctx.base = f.modifiedTime || "";
      ctx.fileId = f.id;
      if (reel.scenes.length) { ctx.off = "conflict"; return false; }
      reel = { ...loaded, driveFolder: reel.driveFolder,
        driveFolderName: reel.driveFolderNameId === id ? reel.driveFolderName : loaded.driveFolderName,
        driveFolderNameId: reel.driveFolderNameId === id ? reel.driveFolderNameId : loaded.driveFolderNameId };
      store.save(reel);
      rememberReel(reel);
      ctx.lastKey = planKey(reel);
      if (!P.canWrite()) ctx.off = "readonly";
      ui.open = null; ui.confirmScene = null; ui.confirmClip = null; ui.titleDone = true;
      return true;
    }
    if (ctx !== sync) return false;
    ctx.checked = true;
    if (!P.canWrite()) ctx.off = "readonly";
    else planChanged();
    return false;
  } catch {
    return false;
  } finally {
    ctx.checking = false;
    if (ctx === sync) render();
  }
}
function flushPlan(ctx = sync, r = null) {
  clearTimeout(ctx.timer);
  if (ctx === sync && !r && !syncActive()) return Promise.resolve();
  if (ctx.busy) return ctx.running;
  ctx.running = writePlanNow(ctx, r);
  return ctx.running;
}
async function writePlanNow(ctx, fixed) {
  const P = picker();
  const r = fixed || reel;
  if (ctx.off) return ctx.off;
  if (!ctx.checked) return "unchecked";
  const key = planKey(r);
  if (key === ctx.lastKey) return ctx.fileId ? "same" : "empty";
  if (!r.scenes.length && !ctx.fileId) return "empty";
  if (!P.hasToken()) { ctx.needsAuth = true; return "auth"; }
  ctx.busy = true;
  const text = M.exportJSON(r);
  const folderId = ctx.folderId;
  let retry = 0, status = "written";
  try {
    const files = await P.plans(folderId);
    if (files.some((f) => f.modifiedTime > ctx.base && ctx.known[f.id] !== f.modifiedTime)) { ctx.off = "conflict"; return "conflict"; }
    const order = [ctx.fileId, ...files.map((f) => f.id)].filter((x, i, a) => x && !ctx.bad.has(x) && a.indexOf(x) === i);
    let done = null;
    for (const id of order) {
      try { done = await P.writePlan(id, text); break; } catch (e) {
        if (e.code !== "nowrite") throw e;
        ctx.bad.add(id);
      }
    }
    if (!done) {
      try { done = await P.createPlan(folderId, text); } catch (e) {
        if (e.code === "nowrite") { ctx.off = "nowrite"; return "nowrite"; }
        throw e;
      }
    }
    ctx.fileId = done.id;
    ctx.known[done.id] = done.modifiedTime;
    if (done.modifiedTime > ctx.base) ctx.base = done.modifiedTime;
    ctx.lastKey = key;
  } catch (e) {
    if (e && e.code === "auth") { ctx.needsAuth = true; status = "auth"; }
    else { retry = 5000; status = "network"; }
  } finally {
    ctx.busy = false;
  }
  if (fixed) { if (retry && planKey(fixed) !== ctx.lastKey) ctx.timer = setTimeout(() => flushPlan(ctx, fixed), retry); return status; }
  if (ctx === sync && syncActive() && !ctx.needsAuth && planKey(reel) !== ctx.lastKey) ctx.timer = setTimeout(() => flushPlan(), retry || SYNC_WAIT);
  return status;
}
async function saveReelNow() {
  const P = picker();
  if (!P || !P.plans) return;
  setReelMsg("");
  if (ui.flash) { clearTimeout(ui.flashTimer); ui.flash = ""; refreshMeta(); }
  let p = null;
  if (!P.hasToken()) { try { p = P.authorize(); } catch { p = Promise.resolve(null); } }
  try { if (p && !(await p)) return; } catch (e) { setReelMsg(PICK_MSG[e && e.code] || PICK_MSG.network); return; }
  sync.needsAuth = false;
  const id = M.folderIdOf(reel.driveFolder);
  if (sync.folderId !== id) resetSync(id);
  if (!sync.checked) { await checkPlan(); if (!sync.checked) { setReelMsg(PICK_MSG.network); return; } }
  const ctx = sync;
  clearTimeout(ctx.timer);
  if (ctx.running) await ctx.running;
  if (ctx !== sync) return;
  ctx.running = writePlanNow(ctx, null);
  const st = await ctx.running;
  if (st === "written" || st === "same") flashSaved();
  else if (st === "readonly" || st === "nowrite") setReelMsg(PICK_MSG.denied);
  else if (st === "network") setReelMsg(PICK_MSG.network);
}
function setReelMsg(t) { const m = document.getElementById("reel-save-msg"); if (m) m.textContent = t; }
function flashSaved() {
  ui.flash = "Kaydedildi";
  refreshMeta();
  clearTimeout(ui.flashTimer);
  ui.flashTimer = setTimeout(() => { ui.flash = ""; refreshMeta(); }, 2200);
}
function resetReel() {
  if (syncActive()) { const ctx = sync, snap = JSON.parse(JSON.stringify(reel)); Promise.resolve(ctx.running).then(() => flushPlan(ctx, snap)); }
  resetSync("");
  reel = M.emptyReel();
  store.save(reel);
  rememberReel(reel);
  Object.assign(ui, { open: null, confirmScene: null, confirmClip: null, confirmReset: false, titleDone: false, flash: "" });
  render("reel-title");
  window.scrollTo(0, 0);
}
function afterSignIn() {
  sync.needsAuth = false;
  if (!sync.checked) return checkPlan();
  planChanged();
  return Promise.resolve(false);
}
function setFolder(v) {
  const oldId = M.folderIdOf(reel.driveFolder), newId = M.folderIdOf(v);
  if (picker() && oldId !== newId && reel.scenes.length) {
    if (syncActive()) {
      const oldCtx = sync, snap = JSON.parse(JSON.stringify(reel));
      Promise.resolve(oldCtx.running).then(() => flushPlan(oldCtx, snap));
      reel = { ...M.emptyReel(), title: reel.title, driveFolder: v };
      ui.open = null; ui.confirmScene = null; ui.confirmClip = null;
      resetSync(newId);
      commit();
      checkPlan();
      render();
      return;
    }
    reel.driveFolder = v;
    resetSync(newId);
    sync.off = "carried";
    commit();
    return;
  }
  reel.driveFolder = v;
  commit();
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushPlan(); });
function reorderSync() {
  reel.scenes.forEach((s, i) => { s.order = i; });
}
function refreshMeta() {
  const t = M.totals(reel);
  const el = document.getElementById("totals");
  if (el) {
    el.replaceChildren(
      h("span", { class: "total-figure" },
        h("span", { id: "total-count", text: t.count + " sahne" }), " · ",
        h("strong", { id: "total-sec", text: M.fmtTotal(t.sec) })));
  }
  refreshWhatsApp();
  const s = document.getElementById("savestate");
  if (s) {
    s.replaceChildren(...saveStateKids());
    s.className = "savestate" + (ui.flash ? " flash" : "");
  }
}
function saveStateKids() {
  if (planLoading()) return [h("span", { id: "plan-loading", text: SHEET_MSG.loading })];
  return ui.flash ? [icon("check", "ic sm"), h("strong", { text: ui.flash })] : [];
}
function refreshScene(scene) {
  const i = reel.scenes.indexOf(scene);
  const sum = document.querySelector(`[data-summary="${scene.id}"]`);
  if (sum) sum.replaceChildren(...summaryKids(scene, i));
  const rh = document.querySelector(`[data-range="${scene.id}"]`);
  if (rh) setRangeState(rh, primary(scene), "v0-" + scene.id);
  const out = document.querySelector(`[data-out="video-${scene.id}"]`);
  if (out) setOutLink(out, primary(scene) ? primary(scene).url : "");
  const vout = document.querySelector(`[data-out="voice-${scene.id}"]`);
  if (vout) setOutLink(vout, scene.voice.url);
}
function render(focusId) {
  const active = document.activeElement;
  const keepId = focusId || (active && active.id) || null;
  const sel = active && "selectionStart" in active && active.id === keepId && !focusId
    ? [active.selectionStart, active.selectionEnd] : null;
  if (titleStep()) app.replaceChildren(titleAsk());
  else {
    ui.step1 = !stepDone();
    const hide = ui.step1 || planLoading();
    app.replaceChildren(header(), hide ? "" : chain(), hide ? "" : footer());
  }
  reel.scenes.forEach((sc) => { const rh = document.querySelector(`[data-range="${sc.id}"]`); if (rh) setRangeState(rh, primary(sc), "v0-" + sc.id); });
  app.querySelectorAll("textarea").forEach(autosize);
  refreshMeta();
  if (keepId) {
    const el = document.getElementById(keepId);
    if (el) {
      el.focus({ preventScroll: !focusId });
      if (sel && el.setSelectionRange) { try { el.setSelectionRange(sel[0], sel[1]); } catch {   } }
    }
  }
}
function titleStep() {
  return !ui.titleDone && reel.scenes.length === 0;
}
function titleAsk() {
  const next = h("button", { id: "title-next", class: "btn primary wide", type: "submit", lang: "en", disabled: !reel.title.trim() }, "Next");
  return h("main", { class: "wrap ask" },
    h("form", {
      class: "ask-form", novalidate: true,
      onSubmit: (e) => {
        e.preventDefault();
        if (!reel.title.trim()) return;
        ui.titleDone = true;
        render("reel-folder");
      },
    },
      h("label", { for: "reel-title", class: "ask-q", text: "Reel başlığımız nedir?" }),
      h("input", {
        id: "reel-title", class: "inp ask-inp", type: "text", value: reel.title, autocomplete: "off", enterkeyhint: "go",
        onInput: (e) => { reel.title = e.target.value; commit(); next.disabled = !reel.title.trim(); },
      }),
      next));
}
function stepDone() {
  return reel.scenes.length > 0 || !!(reel.title.trim() && M.folderIdOf(reel.driveFolder));
}
function maybeAdvance() {
  if (ui.step1 && stepDone()) render();
}
function folderNameText() {
  const id = M.folderIdOf(reel.driveFolder);
  return id && reel.driveFolderNameId === id ? str(reel.driveFolderName) : "";
}
const str = (x) => (typeof x === "string" ? x : "");
let folderTimer = null;
function lookupFolderName() {
  clearTimeout(folderTimer);
  const P = window.ReelPicker && window.ReelPicker.enabled ? window.ReelPicker : null;
  const id = M.folderIdOf(reel.driveFolder);
  const el = document.getElementById("reel-folder-name");
  if (el) el.textContent = folderNameText();
  if (P && P.preload && id) P.preload();
  if (!P || !P.folderName || !id || reel.driveFolderNameId === id) return;
  folderTimer = setTimeout(() => {
    P.folderName(id).then((name) => {
      if (!name || M.folderIdOf(reel.driveFolder) !== id) return;
      reel.driveFolderName = name;
      reel.driveFolderNameId = id;
      commit();
      const e = document.getElementById("reel-folder-name");
      if (e) e.textContent = name;
    }, () => {});
  }, 400);
}
function header() {
  return h("header", { class: "top" },
    h("div", { class: "titlebar" },
      h("div", { class: "titlecell" },
        h("label", { for: "reel-title", class: "eyebrow", text: "Reel başlığı" }),
        h("input", {
          id: "reel-title", class: "title", type: "text", value: reel.title,
          autocomplete: "off", enterkeyhint: "done",
          onInput: (e) => { reel.title = e.target.value; commit(); maybeAdvance(); },
        })),
      h("div", { class: "foldercell" },
        h("label", { for: "reel-folder", class: "eyebrow" }, icon("folder", "ic sm"), h("span", { lang: "en", text: "Drive" }), " klasörü linki:"),
        linkField({
          id: "reel-folder", value: reel.driveFolder, noOut: true,
          onValue: (v) => { setFolder(v); refreshPickButtons(); lookupFolderName(); maybeAdvance(); },
        }),
        h("span", { class: "foldername", id: "reel-folder-name", text: folderNameText() }))),
    h("p", { class: "meta" },
      h("span", { id: "totals", class: "totals", "aria-live": "polite" }),
      h("span", { id: "savestate", class: "savestate", role: "status" })),
  );
}
function chain() {
  const ol = h("ol", { class: "chain", "aria-label": "Sahneler" });
  reel.scenes.forEach((s, i) => ol.append(link(s, i)));
  ol.append(h("li", { class: "link add" },
    h("button", {
      id: "add-scene", class: "node addnode", type: "button",
      onClick: addSceneTap, onKeydown: chainKeys,
    },
      h("span", { class: "bead" }, icon("plus")),
      h("span", { class: "node-text" },
        h("span", { class: "node-title", text: "Sahne ekle" })))));
  return h("main", { class: "wrap" }, ol);
}
function link(scene, i) {
  const open = ui.open === scene.id;
  const li = h("li", { class: "link" + (open ? " open" : ""), "data-scene": scene.id });
  li.append(h("div", { class: "nodewrap" },
    h("button", {
      id: "node-" + scene.id, class: "node", type: "button",
      "aria-expanded": open ? "true" : "false", "aria-controls": "detail-" + scene.id,
      "data-summary": scene.id,
      onClick: () => toggle(scene.id), onKeydown: chainKeys,
    }, ...summaryKids(scene, i)),
    h("button", {
      id: "del-" + scene.id, class: "node-del", type: "button",
      "aria-label": M.sceneLabel(i) + accusative(i + 1) + " sil",
      onClick: (e) => {
        e.stopPropagation();
        ui.confirmScene = scene.id;
        render("sc-" + scene.id + "-cancel");
      },
    }, icon("trash"))));
  if (ui.confirmScene === scene.id) {
    li.append(h("div", { class: "node-confirm" },
      confirmBox(M.sceneLabel(i) + (scene.name.trim() ? " (" + scene.name.trim() + ")" : "") + " silinsin mi?",
        "Sahneyi sil", () => deleteScene(scene),
        () => { ui.confirmScene = null; render("del-" + scene.id); }, "sc-" + scene.id)));
  }
  if (open) li.append(detail(scene, i));
  return li;
}
function accusative(n) {
  const ones = { 1: "i", 2: "yi", 3: "ü", 4: "ü", 5: "i", 6: "yı", 7: "yi", 8: "i", 9: "u" };
  const tens = { 1: "u", 2: "yi", 3: "u", 4: "ı", 5: "yi", 6: "ı", 7: "i", 8: "i", 9: "ı" };
  let suf;
  if (n % 10) suf = ones[n % 10];
  else if (n % 100) suf = tens[(n / 10) % 10];
  else if (n % 1000) suf = "ü";
  else suf = "i";
  return "'" + suf;
}
function summaryKids(scene, i) {
  const e = M.computedDuration(scene);
  const miss = M.SHOW_MISSING ? M.missing(scene) : null;
  const durText = e.sec == null ? "" : M.fmt(e.sec);
  return [
    h("span", { class: "bead" + (scene.saved ? " is-saved" : ""), "aria-hidden": "true" },
      String(i + 1), scene.saved ? h("span", { class: "bead-ok" }, icon("check", "ic")) : null),
    h("span", { class: "node-text" },
      h("span", { class: "node-title" },
        h("span", { class: "node-no", text: M.sceneLabel(i) }),
        scene.name.trim() ? h("span", { class: "node-name", text: scene.name.trim() }) : null,
        h("span", { class: "sr", "data-saved": scene.saved ? "1" : "0", text: scene.saved ? "kaydedildi" : "kaydedilmedi" })),
      !miss ? null
        : miss.length
        ? h("span", { class: "node-sub warn" }, icon("alert", "ic sm"), "Eksik: " + miss.join(", "))
        : h("span", { class: "node-sub ok" }, icon("check", "ic sm"), "Malzeme tamam")),
    h("span", { class: "dur" + (e.sec == null ? " none" : ""), text: durText }),
    icon("chev", "ic chev"),
  ];
}
function chainKeys(e) {
  const nodes = [...app.querySelectorAll(".chain .node")];
  const i = nodes.indexOf(e.currentTarget);
  let j = null;
  if (e.key === "ArrowDown") j = Math.min(i + 1, nodes.length - 1);
  else if (e.key === "ArrowUp") j = Math.max(i - 1, 0);
  else if (e.key === "Home") j = 0;
  else if (e.key === "End") j = nodes.length - 1;
  if (j == null) return;
  e.preventDefault();
  nodes[j].focus();
}
function toggle(id) {
  if (ui.open === id) commit();
  ui.open = ui.open === id ? null : id;
  ui.confirmScene = null;
  ui.confirmClip = null;
  render("node-" + id);
  if (ui.open) scrollToNode(id);
}
function scrollToNode(id) {
  const n = document.getElementById("node-" + id);
  if (n) n.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}
function addSceneTap() {
  const P = picker();
  const id = M.folderIdOf(reel.driveFolder);
  if (sync.checking) return;
  if (!P || !P.plans || !id || reel.scenes.length || sync.checked || sync.asked) { addScene(); return; }
  if (sync.folderId !== id) resetSync(id);
  sync.asked = true;
  let p;
  try { p = P.authorize(); } catch { p = Promise.resolve(null); }
  p.then((ok) => (ok ? checkPlan() : false), () => false).then((loaded) => {
    if (sync.checking) return;
    if (loaded) { const n = document.getElementById("add-scene"); if (n) n.focus(); }
    else addScene();
  });
}
function addScene() {
  const s = M.newScene(reel.scenes.length);
  reel.scenes.push(s);
  ui.open = s.id;
  commit();
  render("f-" + s.id + "-name");
  scrollToNode(s.id);
}
function field(scene, key, label, opts = {}) {
  const id = "f-" + scene.id + "-" + key;
  const common = {
    id, class: "inp" + (opts.cls ? " " + opts.cls : ""), value: scene[key],
    onInput: (e) => { scene[key] = e.target.value; if (opts.multiline) autosize(e.target); commit(scene); },
  };
  const control = opts.multiline
    ? h("textarea", { ...common, rows: opts.rows || 3 })
    : h("input", { ...common, type: "text", autocomplete: "off", enterkeyhint: "next" });
  return h("div", { class: "field" },
    h("label", { for: id, class: "lbl", text: label }),
    control);
}
const SAYS_LABEL = "Oluşturacağın metin için notlar yazmak ister misin? Ne anlatacaksın bu sahnede?";
function detail(scene, i) {
  return h("section", {
    id: "detail-" + scene.id, class: "detail", "aria-label": M.sceneLabel(i) + " ayrıntıları",
    onKeydown: (e) => {
      if (e.key === "Escape") { e.stopPropagation(); toggle(scene.id); }
    },
  },
    field(scene, "name", "Sahne adı"),
    videoBlock(scene),
    field(scene, "description", "Açıklama", { multiline: true }),
    field(scene, "mustKeep", "Atlanmaması gerekenler", { multiline: true, rows: 2 }),
    voiceBlock(scene),
    scene.voice.state === "none" ? field(scene, "says", SAYS_LABEL, { multiline: true, cls: "voiceText" }) : null,
    actions(scene, i),
  );
}
function primary(scene) {
  return scene.clips[0] || null;
}
function ensurePrimary(scene) {
  if (!scene.clips.length) scene.clips.push(M.newClip());
  return scene.clips[0];
}
function videoBlock(scene) {
  const c = primary(scene) || { url: "", start: "", end: "", whole: false };
  const base = "v0-" + scene.id;
  const edit = (fn) => { fn(ensurePrimary(scene)); commit(scene); };
  return h("div", { class: "group", role: "group", "aria-labelledby": base + "-glbl" },
    h("span", { class: "lbl group-lbl", id: base + "-glbl" }, icon("film", "ic sm"), "Ham video"),
    h("div", { class: "clip" },
      pickRow(scene, "video", base, () => [outLink(c.url, "video-" + scene.id, "Ham video linkini aç"), videoTrash(scene, base)]),
      isChosenWeb(c) ? null : [
        h("label", { for: base + "-url", class: "sr", text: "Ham videonun Drive linki" }),
        linkField({
          id: base + "-url", value: c.url, outKey: "video-" + scene.id, outLabel: "Ham video linkini aç",
          onValue: (v) => edit((cl) => { cl.url = v; dropFileInfo(cl, base); }),
          extra: videoTrash(scene, base),
        })],
      h("label", { class: "check" },
        h("input", {
          id: base + "-whole", type: "checkbox", checked: c.whole,
          onChange: (e) => { edit((cl) => { cl.whole = e.target.checked; }); render(base + "-whole"); },
        }),
        h("span", { text: "Videonun tamamı" })),
      c.whole ? null : h("div", { class: "range" },
        timeInput(base + "-start", "Başlangıç", c.start, (v) => edit((cl) => { cl.start = v; })),
        h("span", { class: "dash", "aria-hidden": "true", text: "–" }),
        timeInput(base + "-end", "Bitiş", c.end, (v) => edit((cl) => { cl.end = v; }))),
      c.whole ? null : setRangeState(h("span", { class: "sr", id: base + "-rangehint", "data-range": scene.id, "aria-live": "polite" }), c, base)),
    scene.clips.slice(1).map((x, k) => extraClip(scene, x, k + 2)));
}
function videoTrash(scene, base) {
  return h("button", { id: base + "-clear", class: "iconbtn", type: "button", "aria-label": "Ham videoyu sil", onClick: () => clearVideo(scene, base) }, icon("trash"));
}
function isChosenWeb(t) {
  return !!(picker() && t && t.fileId && t.name);
}
function clearVideo(scene, base) {
  const c = primary(scene);
  if (!c) return;
  const had = !!(c.url.trim() || c.fileId || c.start.trim() || c.end.trim() || c.whole);
  ["fileId", "name", "mimeType", "durationSec"].forEach((k) => { delete c[k]; });
  Object.assign(c, { url: "", start: "", end: "", whole: false });
  if (had) commit(scene);
  render(base + "-url");
}
function extraClip(scene, c, n) {
  const base = "x-" + c.id;
  const ci = M.clipInfo(c);
  const range = c.whole ? "tamamı" : ci.ok ? c.start.trim() + "–" + c.end.trim() : "aralık yok";
  const box = h("div", { class: "extra", role: "group", "aria-label": n + ". video" },
    h("p", { class: "extra-text" },
      n + ". video: ",
      M.isHttpUrl(c.url)
        ? h("a", { href: c.url.trim(), target: "_blank", rel: "noopener noreferrer", text: c.url.trim() })
        : h("span", { text: c.url.trim() || "(link yok)" }),
      " · " + range),
    ui.confirmClip === c.id ? null : h("div", { class: "extra-btns" },
      h("button", { id: base + "-move", class: "btn ghost", type: "button", onClick: () => moveClipToNewScene(scene, c) },
        icon("plus"), "Yeni sahne yap"),
      h("button", {
        id: base + "-del", class: "btn danger", type: "button",
        onClick: () => { ui.confirmClip = c.id; render(base + "-cancel"); },
      }, icon("trash"), "Kaldır")));
  if (ui.confirmClip === c.id) {
    box.append(confirmBox(n + ". video kaldırılsın mı?", "Kaldır",
      () => removeClip(scene, c), () => { ui.confirmClip = null; render(base + "-del"); }, base));
  }
  return box;
}
function removeClip(scene, c) {
  scene.clips.splice(scene.clips.indexOf(c), 1);
  ui.confirmClip = null;
  commit(scene);
  render("v0-" + scene.id + "-url");
}
function moveClipToNewScene(scene, c) {
  scene.clips.splice(scene.clips.indexOf(c), 1);
  scene.saved = false;
  const s = M.newScene(0);
  s.clips = [c];
  reel.scenes.splice(reel.scenes.indexOf(scene) + 1, 0, s);
  reorderSync();
  ui.open = s.id;
  commit();
  render("f-" + s.id + "-name");
  scrollToNode(s.id);
}
function setInvalid(input, bad) {
  if (bad) input.setAttribute("aria-invalid", "true"); else input.removeAttribute("aria-invalid");
}
function linkField(opts) {
  const sr = h("span", { id: opts.id + "-hint", class: "sr", "aria-live": "polite" });
  const input = h("input", {
    id: opts.id, class: "inp", type: "url", inputmode: "url", autocomplete: "off", value: opts.value,
    "aria-describedby": opts.id + "-hint",
    onInput: (e) => {
      opts.onValue(e.target.value);
      const a = document.querySelector(`[data-out="${opts.outKey}"]`);
      if (a) setOutLink(a, e.target.value);
      check(e.target.value);
    },
  });
  const check = (v) => {
    const bad = !!v.trim() && !M.isHttpUrl(v);
    setInvalid(input, bad);
    sr.textContent = bad ? "Geçersiz link" : "";
  };
  check(opts.value || "");
  return h("div", { class: "linkfield" },
    h("div", { class: "row tight" }, input, opts.noOut ? null : outLink(opts.value, opts.outKey, opts.outLabel), opts.extra || null),
    sr);
}
function setRangeState(srEl, c, base) {
  const ci = c ? M.clipInfo(c) : null;
  const both = c && c.start.trim() && c.end.trim();
  const bad = !!(ci && !ci.ok && !ci.whole && both);
  ["-start", "-end"].forEach((k) => { const el = document.getElementById(base + k); if (el) setInvalid(el, bad); });
  srEl.textContent = bad ? "Geçersiz aralık: " + ci.err : "";
  return srEl;
}
function timeInput(id, label, value, onValue) {
  return h("div", { class: "tfield" },
    h("label", { for: id, class: "lbl small", text: label }),
    h("input", {
      id, class: "inp time", type: "text", inputmode: "decimal", autocomplete: "off", value,
      "aria-describedby": id.replace(/-(start|end)$/, "-rangehint"),
      onInput: (e) => onValue(e.target.value),
    }));
}
function outLink(url, key, label) {
  const a = h("a", { class: "iconbtn out", target: "_blank", rel: "noopener noreferrer", "data-out": key, "aria-label": label }, icon("out"));
  return setOutLink(a, url);
}
function setOutLink(a, url) {
  if (M.isHttpUrl(url)) {
    a.href = url.trim();
    a.removeAttribute("aria-disabled");
    a.removeAttribute("tabindex");
  } else {
    a.removeAttribute("href");
    a.setAttribute("aria-disabled", "true");
    a.setAttribute("tabindex", "-1");
  }
  return a;
}
function voiceBlock(scene) {
  const name = "voice-" + scene.id;
  const set = (state) => () => {
    scene.voice.state = state;
    commit(scene);
    render(state === "link" ? "v-" + scene.id + "-url" : name + "-" + state);
  };
  return h("div", { class: "group", role: "group", "aria-labelledby": name + "-glbl" },
    h("span", { class: "lbl group-lbl", id: name + "-glbl" }, icon("mic", "ic sm"), "Ses kaydı"),
    M.SHOW_MISSING && scene.voice.state === ""
      ? h("p", { class: "hint warn" }, icon("alert", "ic sm"), "Seçilmedi. Bu sahne için ses kaydı var mı, yok mu?")
      : null,
    h("div", { class: "seg" },
      h("label", { class: "segopt" },
        h("input", { type: "radio", name, id: name + "-link", checked: scene.voice.state === "link", onChange: set("link") }),
        h("span", { text: "Drive linki var" })),
      h("label", { class: "segopt" },
        h("input", { type: "radio", name, id: name + "-none", checked: scene.voice.state === "none", onChange: set("none") }),
        h("span", { text: "Bu sahnede ses kaydı yok" }))),
    scene.voice.state === "link" ? h("div", { class: "linkbox" },
      pickRow(scene, "audio", "v-" + scene.id, () => [outLink(scene.voice.url, "voice-" + scene.id, "Ses kaydı linkini aç"),
        h("button", { id: "v-" + scene.id + "-clear", class: "iconbtn", type: "button", "aria-label": "Ses kaydını sil", onClick: () => clearVoice(scene) }, icon("trash"))]),
      isChosenWeb(scene.voice) ? null : [
        h("label", { for: "v-" + scene.id + "-url", class: "sr", text: "Ses kaydının Drive linki" }),
        linkField({
          id: "v-" + scene.id + "-url", value: scene.voice.url, outKey: "voice-" + scene.id, outLabel: "Ses kaydı linkini aç",
          onValue: (v) => { scene.voice.url = v; dropFileInfo(scene.voice, "v-" + scene.id); commit(scene); },
        })]) : null);
}
function clearVoice(scene) {
  ["fileId", "name", "mimeType", "durationSec"].forEach((k) => { delete scene.voice[k]; });
  scene.voice.url = "";
  commit(scene);
  render("v-" + scene.id + "-url");
}
const picker = () => (window.ReelPicker && window.ReelPicker.enabled ? window.ReelPicker : null);
const FILE_KEYS = ["fileId", "name", "mimeType", "durationSec"];
const PICK_MSG = { popup_blocked: "Engellendi", denied: "Reddedildi", network: "Bağlanamadı" };
const SHEET_MSG = { loading: "Yükleniyor", empty: "Klasör boş", failed: "Alınamadı" };
const FILTER_FROM = 12;
function clock(sec) {
  const r = Math.round(sec);
  return Math.floor(r / 60) + ":" + String(r % 60).padStart(2, "0");
}
function thumbBox(kind, file, cls) {
  const img = h("img", { class: "thumb-img", alt: "", decoding: "async" });
  const box = h("span", { class: "thumb " + (cls || "") },
    h("span", { class: "thumb-ph", "aria-hidden": "true" }, icon(kind === "audio" ? "mic" : "film")), img,
    file && file.durationSec ? h("span", { class: "thumb-dur", text: clock(file.durationSec) }) : null);
  return { box, img };
}
function pickRow(scene, kind, base, cardTools) {
  const P = picker();
  if (!P) return null;
  const t = kind === "audio" ? scene.voice : primary(scene);
  const chosen = !!(t && t.fileId && t.name);
  const btn = h("button", {
    id: base + "-pick", class: "btn ghost small pickbtn", type: "button", "data-pick": "",
    disabled: !M.folderIdOf(reel.driveFolder), onClick: () => runPick(scene, kind, base),
  }, icon("folder", "ic sm"), chosen ? "Değiştir" : "Klasörden seç");
  let card = btn;
  if (chosen) {
    const th = kind === "audio" ? null : thumbBox(kind, null, "small");
    if (th) P.thumb({ id: t.fileId }, th.img);
    card = h("div", { class: "chosen", id: base + "-chosen" },
      th ? th.box : h("span", { class: "chosen-ic" }, icon("mic", "ic sm")),
      h("span", { class: "chosen-text" },
        h("span", { class: "chosen-name", text: t.name }),
        t.durationSec ? h("span", { class: "chosen-dur", text: clock(t.durationSec) }) : null),
      h("div", { class: "chosen-actions" }, btn, cardTools ? cardTools() : null));
  }
  return h("div", { class: "pickrow", id: base + "-pickrow" }, card,
    h("span", { class: "pickmsg", id: base + "-pickmsg", role: "status" }));
}
function dropFileInfo(t, base) {
  if (!t || !t.fileId) return;
  FILE_KEYS.forEach((k) => { delete t[k]; });
  const card = document.getElementById(base + "-chosen");
  const btn = document.getElementById(base + "-pick");
  if (card && btn) { btn.replaceChildren(icon("folder", "ic sm"), "Klasörden seç"); card.replaceWith(btn); }
}
function refreshPickButtons() {
  const ok = !!M.folderIdOf(reel.driveFolder);
  document.querySelectorAll("[data-pick]").forEach((b) => { b.disabled = !ok; });
}
function usedBy(fileId, exceptSceneId, kind) {
  const out = [];
  reel.scenes.forEach((s, i) => {
    if (s.id === exceptSceneId) return;
    const t = kind === "audio" ? s.voice : s.clips[0];
    if (t && t.fileId === fileId) out.push(M.sceneLabel(i));
  });
  return out;
}
async function runPick(scene, kind, base) {
  const P = picker();
  if (!P) return;
  const msg = () => document.getElementById(base + "-pickmsg");
  if (msg()) msg().textContent = "";
  let ok;
  try {
    ok = await P.authorize();
  } catch (e) {
    if (msg()) msg().textContent = PICK_MSG[e && e.code] || PICK_MSG.network;
    return;
  }
  if (!ok) return;
  lookupFolderName();
  afterSignIn();
  const f = await openSheet(scene, kind, base);
  if (!f || !f.id) return;
  const t = kind === "audio" ? scene.voice : ensurePrimary(scene);
  if (kind === "audio") t.state = "link";
  FILE_KEYS.forEach((k) => { delete t[k]; });
  Object.assign(t, { url: f.url, fileId: f.id, name: f.name || "", mimeType: f.mimeType || "" });
  if (f.durationSec > 0) t.durationSec = f.durationSec;
  commit(scene);
  render(base + "-pick");
}
function openSheet(scene, kind, base) {
  const P = picker();
  const folderId = M.folderIdOf(reel.driveFolder);
  const target = kind === "audio" ? scene.voice : primary(scene);
  return new Promise((resolve) => {
    let done = false;
    let observer = null;
    const finish = (file) => {
      if (done) return;
      done = true;
      if (observer) observer.disconnect();
      document.removeEventListener("keydown", onKey, true);
      backdrop.remove();
      document.body.classList.remove("sheet-open");
      const keep = [];
      reel.scenes.forEach((s) => { if (s.clips[0] && s.clips[0].fileId) keep.push(s.clips[0].fileId); });
      if (file) keep.push(file.id);
      P.release(keep);
      resolve(file);
      const back = document.getElementById(base + "-pick");
      if (back && !file) back.focus();
    };
    const status = h("p", { class: "sheet-msg", id: "sheet-msg", role: "status" });
    const filterWrap = h("div", { class: "sheet-filter" });
    const list = h("ul", { class: kind === "audio" ? "frows" : "tiles", id: "sheet-list", "aria-label": "Dosyalar" });
    const closeBtn = h("button", { id: "sheet-close", class: "iconbtn", type: "button", "aria-label": "Kapat", onClick: () => finish(null) }, icon("close"));
    const sheet = h("section", { class: "sheet", role: "dialog", "aria-modal": "true", "aria-labelledby": "sheet-title" },
      h("div", { class: "sheet-head" }, h("h2", { id: "sheet-title", class: "h2", text: "Klasörden seç" }), closeBtn),
      h("div", { class: "sheet-body" }, status, filterWrap, list));
    const backdrop = h("div", { class: "sheet-backdrop", id: "sheet", onClick: (e) => { if (e.target === backdrop) finish(null); } }, sheet);
    const onKey = (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(null); return; }
      if (e.key !== "Tab") return;
      const f = [...sheet.querySelectorAll("button, input, [tabindex='0']")].filter((x) => !x.disabled && x.offsetParent !== null);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      else if (!sheet.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey, true);
    let files = [];
    let query = "";
    const setStatus = (key) => { status.textContent = key ? SHEET_MSG[key] : ""; status.className = "sheet-msg" + (key === "failed" ? " bad" : ""); };
    const show = () => {
      if (observer) observer.disconnect();
      observer = "IntersectionObserver" in window && kind !== "audio"
        ? new IntersectionObserver((entries) => entries.forEach((en) => {
            if (!en.isIntersecting) return;
            observer.unobserve(en.target);
            const f = files.find((x) => x.id === en.target.dataset.fileId);
            if (f) P.thumb(f, en.target.querySelector(".thumb-img"));
          }), { root: sheet.querySelector(".sheet-body"), rootMargin: "200px" })
        : null;
      const q = query.trim().toLocaleLowerCase("tr-TR");
      const rows = files.filter((f) => !q || f.name.toLocaleLowerCase("tr-TR").includes(q));
      list.replaceChildren(...rows.map((f) => {
        const used = usedBy(f.id, scene.id, kind);
        const here = !!(target && target.fileId === f.id);
        const th = thumbBox(kind, f);
        const tags = used.length ? h("span", { class: "tile-tags" }, used.map((l) => h("span", { class: "tile-tag", text: l }))) : null;
        const btn = h("button", {
          class: (kind === "audio" ? "frow" : "tile") + (here ? " here" : ""), type: "button", id: "file-" + f.id, "data-file-id": f.id,
          "aria-current": here ? "true" : null, onClick: () => finish(f),
        }, th.box, h("span", { class: "tile-text" }, h("span", { class: "tile-name", text: f.name }),
          kind === "audio" && f.durationSec ? h("span", { class: "tile-dur", text: clock(f.durationSec) }) : null, tags));
        if (observer) observer.observe(btn);
        else if (kind !== "audio") P.thumb(f, th.img);
        return h("li", {}, btn);
      }));
    };
    const fill = (list0) => {
      files = list0;
      if (files.length > FILTER_FROM && !filterWrap.firstChild) {
        filterWrap.append(h("label", { for: "sheet-filter", class: "sr", text: "Ara" }),
          h("input", { id: "sheet-filter", class: "inp", type: "search", autocomplete: "off", enterkeyhint: "search",
            onInput: (e) => { query = e.target.value; show(); } }));
      }
      show();
    };
    document.body.append(backdrop);
    document.body.classList.add("sheet-open");
    closeBtn.focus();
    const cachedFiles = P.cached(folderId, kind);
    if (cachedFiles) fill(cachedFiles); else setStatus("loading");
    sheet.setAttribute("aria-busy", "true");
    P.list(folderId, kind).then((fresh) => {
      if (done) return;
      sheet.setAttribute("aria-busy", "false");
      fill(fresh);
      if (fresh.length || !P.folderVisible) { setStatus(fresh.length ? "" : "empty"); return; }
      P.folderVisible(folderId).then((ok) => { if (!done) setStatus(ok === false ? "failed" : "empty"); });
    }, () => {
      if (done) return;
      sheet.setAttribute("aria-busy", "false");
      if (!cachedFiles) setStatus("failed");
    });
  });
}
function actions(scene) {
  return h("div", { class: "actions" },
    h("button", { id: "save-" + scene.id, class: "btn primary wide", type: "button", onClick: () => saveAndClose(scene) },
      icon("check"), "Kaydet"));
}
function saveAndClose(scene) {
  const P = picker();
  if (P && P.plans && sync.needsAuth) {
    try { P.authorize().then((ok) => { if (ok) afterSignIn(); }, () => {}); } catch {   }
  }
  scene.saved = true;
  commit();
  ui.flash = "Kaydedildi";
  toggle(scene.id);
  if (ui.flash) {
    clearTimeout(ui.flashTimer);
    ui.flashTimer = setTimeout(() => { ui.flash = ""; refreshMeta(); }, 2200);
  }
}
function confirmBox(text, yesLabel, onYes, onNo, base) {
  return h("div", { class: "confirm", role: "alertdialog", "aria-label": text },
    h("p", {}, icon("alert", "ic sm"), text),
    h("div", { class: "confirm-btns" },
      h("button", { id: base + "-cancel", class: "btn ghost", type: "button", onClick: onNo }, "Vazgeç"),
      h("button", { id: base + "-yes", class: "btn dangerfill", type: "button", onClick: onYes }, icon("trash"), yesLabel)));
}
function deleteScene(scene) {
  const i = reel.scenes.indexOf(scene);
  reel.scenes.splice(i, 1);
  reorderSync();
  ui.open = null;
  ui.confirmScene = null;
  commit();
  const next = reel.scenes[Math.min(i, reel.scenes.length - 1)];
  render(next ? "node-" + next.id : "add-scene");
}
function refreshWhatsApp(a = document.getElementById("wa-send")) {
  if (!a) return;
  if (!M.allSaved(reel)) {
    a.removeAttribute("href");
    a.setAttribute("aria-disabled", "true");
    a.dataset.long = "";
    return;
  }
  a.removeAttribute("aria-disabled");
  const href = M.whatsAppHref(M.toWhatsApp(reel));
  a.href = href || "https://wa.me/";
  a.dataset.long = href ? "" : "1";
}
function copyNow(text) {
  const ta = h("textarea", { class: "sr", readonly: true, value: text, "aria-hidden": "true" });
  document.body.append(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch { ok = false; }
  ta.remove();
  if (!ok && window.isSecureContext && navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => setWaMsg("Kopyalandı"), () => {});
    return;
  }
  setWaMsg(ok ? "Kopyalandı" : "");
}
function setWaMsg(text) {
  const m = document.getElementById("wa-msg");
  if (m) m.textContent = text;
}
function whatsAppButton() {
  const a = h("a", {
    id: "wa-send", class: "btn primary wide", target: "_blank", rel: "noopener",
    onClick: (e) => {
      refreshWhatsApp();
      if (!a.hasAttribute("href")) { e.preventDefault(); return; }
      if (a.dataset.long) copyNow(M.toWhatsApp(reel));
      else setWaMsg("");
    },
  }, icon("send"), "WhatsApp'a gönder");
  refreshWhatsApp(a);
  return [a, h("p", { class: "clipinfo", id: "wa-msg", role: "status" })];
}
function footer() {
  const P = picker();
  return h("footer", { class: "wrap tools" }, ...whatsAppButton(),
    P && P.plans ? h("button", { id: "reel-save", class: "btn ghost wide", type: "button", onClick: () => saveReelNow() }, icon("check"), "Kaydet") : null,
    P && P.plans ? h("p", { class: "clipinfo bad", id: "reel-save-msg", role: "status" }) : null,
    h("div", { class: "reset-zone" },
      ui.confirmReset
        ? h("div", { class: "confirm reset-confirm", role: "group", "aria-label": "Sıfırla" },
            h("div", { class: "confirm-btns" },
              h("button", { id: "reset-cancel", class: "btn ghost", type: "button", onClick: () => { ui.confirmReset = false; render("reel-reset"); } }, "Vazgeç"),
              h("button", { id: "reset-yes", class: "btn dangerfill", type: "button", onClick: resetReel }, "Sıfırla")))
        : h("button", { id: "reel-reset", class: "btn resetbtn", type: "button", onClick: () => { ui.confirmReset = true; render("reset-cancel"); } }, "Sıfırla")));
}
if (window.visualViewport) {
  app.addEventListener("focusin", (e) => {
    const el = e.target;
    if (!/^(INPUT|TEXTAREA)$/.test(el.tagName)) return;
    setTimeout(() => {
      const r = el.getBoundingClientRect();
      const vv = window.visualViewport;
      if (r.bottom > vv.height - 12 || r.top < 0) el.scrollIntoView({ block: "center" });
    }, 350);
  });
}
window.__reel = {
  get: () => JSON.parse(JSON.stringify(reel)),
  set: (r) => { reel = M.normalizeReel(r); ui.open = null; ui.titleDone = !!reel.title.trim(); render(); lookupFolderName(); },
  sync: () => ({ folderId: sync.folderId, checked: sync.checked, checking: sync.checking, fileId: sync.fileId, off: sync.off, needsAuth: sync.needsAuth, busy: sync.busy, bad: [...sync.bad] }),
};
render();
lookupFolderName();
if (picker()) { resetSync(M.folderIdOf(reel.driveFolder)); checkPlan(); }
})();