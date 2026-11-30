// CodeShare IDE — app.js
// Developer: Md. Estiak Ahmed Oyon
//
// All CodeMirror packages are pinned to the SAME shared core versions (?deps=...)
// so esm.sh never loads two copies of @codemirror/state or @codemirror/view
// (two copies cause "Unrecognized extension value" errors).
import { EditorView, basicSetup } from "https://esm.sh/codemirror@6.0.1?deps=@codemirror/state@6.4.1,@codemirror/view@6.34.1,@codemirror/language@6.10.3,@codemirror/commands@6.7.1,@codemirror/autocomplete@6.18.1,@lezer/common@1.2.3,@lezer/highlight@1.2.1";
import { EditorState, Compartment, Prec, EditorSelection } from "https://esm.sh/@codemirror/state@6.4.1";
import { keymap } from "https://esm.sh/@codemirror/view@6.34.1?deps=@codemirror/state@6.4.1";
import { indentUnit } from "https://esm.sh/@codemirror/language@6.10.3?deps=@codemirror/state@6.4.1,@codemirror/view@6.34.1,@lezer/common@1.2.3,@lezer/highlight@1.2.1";
import { indentMore, indentLess, indentSelection, undo, redo } from "https://esm.sh/@codemirror/commands@6.7.1?deps=@codemirror/state@6.4.1,@codemirror/view@6.34.1,@codemirror/language@6.10.3,@lezer/common@1.2.3,@lezer/highlight@1.2.1";
import { acceptCompletion } from "https://esm.sh/@codemirror/autocomplete@6.18.1?deps=@codemirror/state@6.4.1,@codemirror/view@6.34.1,@codemirror/language@6.10.3,@lezer/common@1.2.3,@lezer/highlight@1.2.1";
import { html } from "https://esm.sh/@codemirror/lang-html@6.4.9?deps=@codemirror/state@6.4.1,@codemirror/view@6.34.1,@codemirror/language@6.10.3,@codemirror/autocomplete@6.18.1,@lezer/common@1.2.3,@lezer/highlight@1.2.1";
import { css } from "https://esm.sh/@codemirror/lang-css@6.3.0?deps=@codemirror/state@6.4.1,@codemirror/view@6.34.1,@codemirror/language@6.10.3,@codemirror/autocomplete@6.18.1,@lezer/common@1.2.3,@lezer/highlight@1.2.1";
import { javascript } from "https://esm.sh/@codemirror/lang-javascript@6.2.2?deps=@codemirror/state@6.4.1,@codemirror/view@6.34.1,@codemirror/language@6.10.3,@codemirror/autocomplete@6.18.1,@lezer/common@1.2.3,@lezer/highlight@1.2.1";
import { oneDark } from "https://esm.sh/@codemirror/theme-one-dark@6.1.2?deps=@codemirror/state@6.4.1,@codemirror/view@6.34.1,@codemirror/language@6.10.3,@lezer/highlight@1.2.1";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const requestedProject = params.get("p");
const configured = SUPABASE_URL.startsWith("https://") && !SUPABASE_URL.includes("YOUR_") && !SUPABASE_ANON_KEY.includes("YOUR_");
const supabase = configured ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

/* ---------- safe localStorage helpers ---------- */
const store = {
  get(k, fallback = null) { try { const v = localStorage.getItem(k); return v === null ? fallback : v; } catch { return fallback; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
  json(k, fallback = null) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fallback; } catch { return fallback; } }
};

const starter = {
  html: `<main class="card">
  <span class="tag">MY FIRST PROJECT</span>
  <h1>Hello, mentor! 👋</h1>
  <p>I built this page with HTML, CSS and JavaScript.</p>
  <button id="helloBtn">Click me</button>
  <p id="message" class="message">Your output appears here.</p>
</main>`,
  css: `* { box-sizing: border-box; }
body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  font-family: Arial, sans-serif;
  background: linear-gradient(135deg, #e0eaff, #f8e7ff);
  color: #202a44;
}
.card {
  width: min(90%, 440px);
  padding: 36px;
  text-align: center;
  background: white;
  border-radius: 22px;
  box-shadow: 0 20px 60px #394b7820;
}
.tag { color: #667eea; font-size: 11px; font-weight: bold; letter-spacing: 2px; }
h1 { margin: 15px 0 10px; }
p { color: #64708a; line-height: 1.6; }
button { border: 0; border-radius: 9px; padding: 12px 20px; background: #526fe8; color: white; cursor: pointer; }
.message { margin-bottom: 0; }`,
  js: `document.querySelector("#helloBtn").addEventListener("click", () => {
  document.querySelector("#message").textContent =
    "Great! Your JavaScript is working.";
  console.log("Button clicked!");
});`
};

/* ---------- app state ---------- */
const TABS = ["html", "css", "js"];
let code = { ...starter };
let activeTab = "html";
let view = null;
const states = {};
// crypto.randomUUID exists only on https/localhost — fall back for plain http.
const uuid = () => (crypto.randomUUID ? crypto.randomUUID()
  : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)));

// One secret "workspace key" per browser = owner of all projects created here.
// (Older projects used one token per project; they are moved under this key automatically.)
let workspaceKey = store.get("codeshare-workspace-key");
if (!workspaceKey || workspaceKey.length < 20) { workspaceKey = uuid(); store.set("codeshare-workspace-key", workspaceKey); }
const tokenFor = (id) => store.get(`codeshare-token-${id}`) || workspaceKey;

let projectId = requestedProject;
let editToken = projectId ? tokenFor(projectId) : null;
let readOnly = Boolean(requestedProject && params.get("edit") !== "1");
let isPublished = false;
let isPrivate = false; // project exists but is unpublished
const dirty = new Set();

const settings = {
  font: Number(store.get("cs-font", 13)) || 13,
  wrap: store.get("cs-wrap", "1") === "1",
  indent: Number(store.get("cs-indent", 0)) || 0,
  autoRun: store.get("cs-autorun", "1") === "1"
};
const INDENTS = [
  { label: "Spaces: 2", unit: "  ", size: 2 },
  { label: "Spaces: 4", unit: "    ", size: 4 },
  { label: "Tabs", unit: "\t", size: 4 }
];

const modeBadge = $("modeBadge");
const editorMode = $("editorMode");
const saveStatus = $("saveStatus");
const titleInput = $("projectTitle");
const editorHost = $("editor");

function setMessage(message) { $("bottomMessage").textContent = message; }
function languageFor(tab) { return tab === "html" ? html() : tab === "css" ? css() : javascript(); }
const LANG_NAMES = { html: "HTML", css: "CSS", js: "JavaScript" };

/* =========================================================
   CODE EDITOR
   ========================================================= */
const roC = new Compartment(), wrapC = new Compartment(), indentC = new Compartment();
const roExt = () => [EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)];
const wrapExt = () => (settings.wrap ? EditorView.lineWrapping : []);
const indentExt = () => { const i = INDENTS[settings.indent]; return [indentUnit.of(i.unit), EditorState.tabSize.of(i.size)]; };

// Tab: accept autocomplete → indent selected lines → otherwise insert indentation at every cursor.
function tabKey(v) {
  if (acceptCompletion(v)) return true;
  if (v.state.readOnly) return false;
  if (v.state.selection.ranges.some((r) => !r.empty)) return indentMore(v);
  v.dispatch(v.state.replaceSelection(v.state.facet(indentUnit)), { scrollIntoView: true, userEvent: "input" });
  return true;
}

const customKeys = Prec.highest(keymap.of([
  { key: "Tab", run: tabKey, shift: indentLess },
  { key: "Mod-Enter", run: () => { runNow(true); return true; } },
  { key: "Mod-s", run: () => { if (!readOnly) publishProject(); return true; }, preventDefault: true },
  { key: "Alt-z", run: () => { toggleWrap(); return true; } }
]));

function createState(tab, doc) {
  return EditorState.create({
    doc,
    extensions: [
      customKeys,
      basicSetup,
      oneDark,
      languageFor(tab),
      roC.of(roExt()),
      wrapC.of(wrapExt()),
      indentC.of(indentExt()),
      EditorView.updateListener.of((u) => {
        if (u.docChanged && !readOnly) {
          code[activeTab] = u.state.doc.toString();
          markDirty(activeTab);
          scheduleRun();
          scheduleDraft();
        }
        if (u.docChanged || u.selectionSet) updateCursorInfo(u.state);
      })
    ]
  });
}

function buildStates() { TABS.forEach((t) => (states[t] = createState(t, code[t] ?? ""))); }

function initEditor() {
  buildStates();
  view = new EditorView({ state: states[activeTab], parent: editorHost });
  applyFont();
  updateCursorInfo(view.state);
}

function reconfigureAll(compartment, ext) {
  TABS.forEach((t) => {
    if (t === activeTab) return;
    states[t] = states[t].update({ effects: compartment.reconfigure(ext) }).state;
  });
  view.dispatch({ effects: compartment.reconfigure(ext) });
}

function switchTab(tab, focus = true) {
  if (!view || tab === activeTab) return;
  states[activeTab] = view.state;
  activeTab = tab;
  view.setState(states[tab]); // keeps undo history, cursor & scroll per file
  document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  $("langInfo").textContent = LANG_NAMES[tab];
  updateCursorInfo(view.state);
  if (focus && !readOnly) view.focus();
}
document.querySelectorAll(".tab").forEach((b) => b.addEventListener("click", () => switchTab(b.dataset.tab)));

function loadCode(newCode) {
  code = { html: newCode.html ?? "", css: newCode.css ?? "", js: newCode.js ?? "" };
  buildStates();
  if (view) view.setState(states[activeTab]);
  updateCursorInfo(view.state);
}

function updateCursorInfo(state) {
  const main = state.selection.main;
  const line = state.doc.lineAt(main.head);
  const sel = state.selection.ranges.reduce((n, r) => n + (r.to - r.from), 0);
  const cursors = state.selection.ranges.length;
  let text = `Ln ${line.number}, Col ${main.head - line.from + 1}`;
  if (sel) text += ` (${sel} selected)`;
  if (cursors > 1) text += ` · ${cursors} cursors`;
  if (readOnly) text += " · Read only";
  $("cursorInfo").textContent = text;
}

function markDirty(tab) {
  if (!isPublished) return;
  dirty.add(tab);
  document.querySelector(`.tab[data-tab="${tab}"]`)?.classList.add("is-dirty");
  saveStatus.textContent = "Unsaved changes";
}
function clearDirty() {
  dirty.clear();
  document.querySelectorAll(".tab").forEach((b) => b.classList.remove("is-dirty"));
}

/* ----- editor toolbar ----- */
function applyFont() {
  editorHost.style.setProperty("--editor-font", settings.font + "px");
  view?.requestMeasure();
}
function changeFont(d) {
  settings.font = Math.min(24, Math.max(10, settings.font + d));
  store.set("cs-font", settings.font);
  applyFont();
  setMessage(`Editor font size: ${settings.font}px`);
}
function toggleWrap() {
  settings.wrap = !settings.wrap;
  store.set("cs-wrap", settings.wrap ? "1" : "0");
  $("wrapBtn").classList.toggle("on", settings.wrap);
  reconfigureAll(wrapC, wrapExt());
  setMessage(`Word wrap ${settings.wrap ? "on" : "off"}.`);
}
function cycleIndent() {
  settings.indent = (settings.indent + 1) % INDENTS.length;
  store.set("cs-indent", settings.indent);
  $("indentBtn").textContent = INDENTS[settings.indent].label;
  reconfigureAll(indentC, indentExt());
  setMessage(`Tab key now inserts ${INDENTS[settings.indent].label.toLowerCase()}.`);
}
function reindent() {
  if (readOnly || !view) return;
  const before = view.state.selection;
  view.dispatch({ selection: EditorSelection.single(0, view.state.doc.length) });
  indentSelection(view);
  const len = view.state.doc.length;
  view.dispatch({ selection: EditorSelection.create(before.ranges.map((r) => EditorSelection.range(Math.min(r.anchor, len), Math.min(r.head, len)))) });
  view.focus();
  setMessage(`${LANG_NAMES[activeTab]} re-indented.`);
}
$("fontUp").addEventListener("click", () => changeFont(1));
$("fontDown").addEventListener("click", () => changeFont(-1));
$("wrapBtn").addEventListener("click", toggleWrap);
$("indentBtn").addEventListener("click", cycleIndent);
$("formatBtn").addEventListener("click", reindent);
$("wrapBtn").classList.toggle("on", settings.wrap);
$("indentBtn").textContent = INDENTS[settings.indent].label;

// Shortcuts dialog
$("keysBtn").addEventListener("click", () => $("keysDialog").showModal());
$("closeKeys").addEventListener("click", () => $("keysDialog").close());
$("keysDialog").addEventListener("click", (e) => { if (e.target === $("keysDialog")) $("keysDialog").close(); });

// Touch quick-key bar (phones have no Tab key)
$("keybar").addEventListener("mousedown", (e) => e.preventDefault());
$("keybar").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b || !view || readOnly) return;
  if (b.dataset.key === "tab") tabKey(view);
  else if (b.dataset.key === "undo") undo(view);
  else if (b.dataset.key === "redo") redo(view);
  else if (b.dataset.ins) view.dispatch(view.state.replaceSelection(b.dataset.ins), { scrollIntoView: true, userEvent: "input" });
  view.focus();
});

/* ----- full screen helper (with fallback for iOS) ----- */
function toggleFull(panel) {
  if (document.fullscreenElement) { document.exitFullscreen(); return; }
  if (panel.classList.contains("pseudo-full")) { panel.classList.remove("pseudo-full"); document.body.classList.remove("no-scroll"); layoutFrame(); return; }
  if (panel.requestFullscreen) panel.requestFullscreen().catch(() => pseudoFull(panel));
  else pseudoFull(panel);
}
function pseudoFull(panel) { panel.classList.add("pseudo-full"); document.body.classList.add("no-scroll"); layoutFrame(); }
$("editorFull").addEventListener("click", () => toggleFull($("editorPanel")));
$("previewFull").addEventListener("click", () => toggleFull($("previewPanel")));
document.addEventListener("fullscreenchange", () => { setTimeout(layoutFrame, 50); view?.requestMeasure(); });

/* ----- resizable split ----- */
(function initSplitter() {
  const ws = $("workspace"), sp = $("splitter");
  const saved = Number(store.get("cs-split", 50));
  ws.style.setProperty("--left", saved + "%");
  let dragging = false;
  sp.addEventListener("pointerdown", (e) => { dragging = true; sp.setPointerCapture(e.pointerId); document.body.classList.add("dragging"); });
  sp.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const r = ws.getBoundingClientRect();
    const pct = Math.min(75, Math.max(25, ((e.clientX - r.left) / r.width) * 100));
    ws.style.setProperty("--left", pct.toFixed(1) + "%");
  });
  const end = () => {
    if (!dragging) return;
    dragging = false; document.body.classList.remove("dragging");
    store.set("cs-split", parseFloat(ws.style.getPropertyValue("--left")) || 50);
    layoutFrame();
  };
  sp.addEventListener("pointerup", end);
  sp.addEventListener("pointercancel", end);
  sp.addEventListener("dblclick", () => { ws.style.setProperty("--left", "50%"); store.set("cs-split", 50); layoutFrame(); });
})();

/* =========================================================
   LIVE PREVIEW  (browser-like)
   ========================================================= */
const frame = $("preview"), stage = $("previewStage"), wrap = $("frameWrap");
const ZOOM_STEPS = [25, 30, 50, 67, 80, 90, 100, 110, 120, 133, 150, 170, 200, 240, 300];
const preview = {
  zoom: 100,
  device: store.get("cs-device", "responsive"),
  rotated: false,
  scroll: 0,
  token: Math.random().toString(36).slice(2)
};

// Script injected into every preview: console capture, error capture,
// #anchor links, scroll memory and Ctrl+wheel / Ctrl +/- zoom forwarding.
function helperScript(scrollY) {
  return `<script>(function(){var T=${JSON.stringify(preview.token)};
function send(t,a){try{parent.postMessage({__cs:T,type:t,args:a},"*")}catch(e){}}
function fmt(v){try{if(v instanceof Error)return v.name+": "+v.message;if(v&&typeof v==="object"){if(v.nodeType===1)return"<"+v.tagName.toLowerCase()+(v.id?"#"+v.id:"")+(v.className&&typeof v.className==="string"?"."+v.className.trim().split(/\\s+/).join("."):"")+">";return JSON.stringify(v)}if(typeof v==="function")return"ƒ "+(v.name||"anonymous")+"()";return String(v)}catch(e){return String(v)}}
["log","info","warn","error","debug"].forEach(function(m){var o=console[m];console[m]=function(){send(m,[].slice.call(arguments).map(fmt));if(o)o.apply(console,arguments)}});
window.addEventListener("error",function(e){send("error",[(e.message||"Error")+(e.lineno?"  (line "+e.lineno+")":"")])});
window.addEventListener("unhandledrejection",function(e){send("error",["Uncaught (in promise) "+fmt(e.reason)])});
document.addEventListener("click",function(e){var a=e.target&&e.target.closest&&e.target.closest('a[href^="#"]');if(!a)return;e.preventDefault();var id=decodeURIComponent(a.getAttribute("href").slice(1));if(!id){window.scrollTo({top:0,behavior:"smooth"});return}var t=document.getElementById(id)||document.getElementsByName(id)[0];if(t)t.scrollIntoView({behavior:"smooth",block:"start"})});
var y=${Math.round(scrollY) || 0};if(y){var r=function(){window.scrollTo(0,y)};document.addEventListener("DOMContentLoaded",r);window.addEventListener("load",r)}
var tm;window.addEventListener("scroll",function(){clearTimeout(tm);tm=setTimeout(function(){send("scroll",[window.scrollY])},100)},{passive:true});
window.addEventListener("wheel",function(e){if(e.ctrlKey||e.metaKey){e.preventDefault();send("zoom",[e.deltaY<0?"+":"-"])}},{passive:false});
window.addEventListener("keydown",function(e){if((e.ctrlKey||e.metaKey)&&["=","+","-","0"].indexOf(e.key)>-1){e.preventDefault();send("zoom",[e.key==="="?"+":e.key])}});
})();<\/script>`;
}

const insertAt = (s, i, add) => s.slice(0, i) + add + s.slice(i);

// Builds a full HTML document. Works both for a body fragment AND for a complete
// <html><head>…</head><body>…</body></html> file that links style.css / script.js.
function buildDoc(c, scrollY = 0) {
  let src = c.html;
  // The editor tabs ARE style.css and script.js, so remove links to those files (they would 404).
  src = src.replace(/<link\b[^>]*href\s*=\s*["']?(?:\.\/)?style\.css["']?[^>]*>/gi, "");
  src = src.replace(/<script\b[^>]*src\s*=\s*["']?(?:\.\/)?script\.js["']?[^>]*>\s*<\/script\s*>/gi, "");

  const cssCode = c.css.replace(/<\/style/gi, "<\\/style");
  const jsCode = c.js.replace(/<\/script/gi, "<\\/script");
  const meta = `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`;
  const helper = helperScript(scrollY);
  const styleTag = `<style>\n${cssCode}\n</style>`;
  const jsTag = `<script>\n${jsCode}\n<\/script>`;

  const headOpen = /<head\b[^>]*>/i.exec(src);
  const htmlOpen = /<html\b[^>]*>/i.exec(src);

  if (!headOpen && !htmlOpen && !/<body\b/i.test(src)) {
    // Simple fragment
    return `<!doctype html><html><head>${meta}${helper}${styleTag}</head><body>\n${src}\n${jsTag}</body></html>`;
  }

  if (headOpen) {
    src = insertAt(src, headOpen.index + headOpen[0].length, meta + helper);
    const headClose = src.search(/<\/head\s*>/i);
    if (headClose > -1) src = insertAt(src, headClose, styleTag);
    else src = insertAt(src, headOpen.index + headOpen[0].length + meta.length + helper.length, styleTag);
  } else if (htmlOpen) {
    src = insertAt(src, htmlOpen.index + htmlOpen[0].length, `<head>${meta}${helper}${styleTag}</head>`);
  } else {
    src = `<head>${meta}${helper}${styleTag}</head>` + src;
  }

  const lower = src.toLowerCase();
  const bodyClose = lower.lastIndexOf("</body");
  const htmlClose = lower.lastIndexOf("</html");
  if (bodyClose > -1) src = insertAt(src, bodyClose, jsTag);
  else if (htmlClose > -1) src = insertAt(src, htmlClose, jsTag);
  else src += jsTag;
  return src;
}

function updatePreview() {
  clearConsole(true);
  frame.srcdoc = buildDoc(code, preview.scroll);
  const t = new Date();
  $("previewSize").textContent = `Updated ${t.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`;
}

let runTimer = null;
function scheduleRun() {
  if (!settings.autoRun) { $("previewState").textContent = "Press Run to update"; return; }
  clearTimeout(runTimer);
  runTimer = setTimeout(updatePreview, 450); // debounce: no reload on every key press
}
function runNow(announce) {
  clearTimeout(runTimer);
  if (view) code[activeTab] = view.state.doc.toString();
  updatePreview();
  $("previewState").textContent = settings.autoRun ? "Auto run" : "Manual run";
  if (announce) setMessage("Preview updated successfully.");
}
$("runBtn").addEventListener("click", () => runNow(true));
$("refreshBtn").addEventListener("click", () => runNow(false));
$("autoRun").checked = settings.autoRun;
$("autoRun").addEventListener("change", (e) => {
  settings.autoRun = e.target.checked;
  store.set("cs-autorun", settings.autoRun ? "1" : "0");
  $("previewState").textContent = settings.autoRun ? "Auto run" : "Manual run";
  if (settings.autoRun) runNow(false);
});
$("previewState").textContent = settings.autoRun ? "Auto run" : "Manual run";

/* ----- zoom & device emulation ----- */
function deviceSize() {
  if (preview.device === "responsive") return null;
  let [w, h] = preview.device.split("x").map(Number);
  if (preview.rotated) [w, h] = [h, w];
  return { w, h };
}
function stageBox() {
  const cs = getComputedStyle(stage);
  return {
    W: stage.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight),
    H: stage.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)
  };
}
function layoutFrame() {
  const { W, H } = stageBox();
  if (W <= 0 || H <= 0) return;
  const z = preview.zoom / 100;
  const dev = deviceSize();
  stage.classList.toggle("device-mode", Boolean(dev));
  let fw, fh;
  if (!dev) {
    // Like browser zoom: the page viewport shrinks/grows in CSS pixels.
    fw = W / z; fh = H / z;
    wrap.style.width = W + "px"; wrap.style.height = H + "px";
    $("viewportLabel").textContent = `${Math.round(fw)} × ${Math.round(fh)}`;
  } else {
    fw = dev.w; fh = dev.h;
    wrap.style.width = fw * z + "px"; wrap.style.height = fh * z + "px";
    $("viewportLabel").textContent = `${dev.w} × ${dev.h}`;
  }
  frame.style.width = fw + "px";
  frame.style.height = fh + "px";
  frame.style.transform = `scale(${z})`;
  $("zoomReset").textContent = Math.round(preview.zoom) + "%";
}
function setZoom(pct, announce = true) {
  preview.zoom = Math.min(300, Math.max(25, pct));
  layoutFrame();
  if (announce) setMessage(`Preview zoom: ${Math.round(preview.zoom)}%`);
}
function zoomStep(dir) {
  const cur = preview.zoom;
  const next = dir > 0 ? ZOOM_STEPS.find((s) => s > cur + 0.5) : [...ZOOM_STEPS].reverse().find((s) => s < cur - 0.5);
  if (next) setZoom(next);
}
function fitDevice() {
  const dev = deviceSize();
  stage.classList.toggle("device-mode", Boolean(dev));
  if (!dev) { setZoom(100); return; }
  const { W, H } = stageBox();
  setZoom(Math.floor(Math.min(W / dev.w, H / dev.h, 1) * 100), false);
  setMessage(`Fitted ${dev.w}×${dev.h} at ${Math.round(preview.zoom)}%`);
}
$("zoomIn").addEventListener("click", () => zoomStep(1));
$("zoomOut").addEventListener("click", () => zoomStep(-1));
$("zoomReset").addEventListener("click", () => setZoom(100));
$("fitBtn").addEventListener("click", fitDevice);
$("rotateBtn").addEventListener("click", () => {
  if (preview.device === "responsive") { setMessage("Choose a device size first, then rotate."); return; }
  preview.rotated = !preview.rotated; fitDevice();
});
$("deviceSelect").value = preview.device;
if (!$("deviceSelect").value) { preview.device = "responsive"; $("deviceSelect").value = "responsive"; }
$("deviceSelect").addEventListener("change", (e) => {
  preview.device = e.target.value; preview.rotated = false;
  store.set("cs-device", preview.device);
  fitDevice();
});
// Ctrl + wheel over the preview area (outside the iframe content)
stage.addEventListener("wheel", (e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoomStep(e.deltaY < 0 ? 1 : -1); } }, { passive: false });
new ResizeObserver(() => layoutFrame()).observe(stage);

/* ----- open preview in new tab (still sandboxed) ----- */
$("newTabBtn").addEventListener("click", () => {
  if (view) code[activeTab] = view.state.doc.toString();
  const w = window.open("", "_blank");
  if (!w) { setMessage("Pop-up blocked. Allow pop-ups for this site to open the preview in a new tab."); return; }
  const title = (titleInput.value || "Preview").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} — Preview</title><style>html,body{margin:0;height:100%}iframe{display:block;border:0;width:100%;height:100%}</style></head><body><iframe sandbox="allow-scripts allow-modals allow-forms allow-popups"></iframe></body></html>`);
  w.document.close();
  w.document.querySelector("iframe").srcdoc = buildDoc(code, 0);
  try { w.opener = null; } catch {}
});

/* ----- console panel ----- */
let logCount = 0, errCount = 0;
function clearConsole(silent) {
  logCount = errCount = 0;
  $("consoleLog").innerHTML = `<div class="console-empty">console.log() output will appear here.</div>`;
  updateBadges();
  if (!silent) setMessage("Console cleared.");
}
function updateBadges() {
  $("logCount").textContent = logCount;
  $("errCount").textContent = errCount;
  $("errCount").classList.toggle("hidden", errCount === 0);
}
function addLog(type, args) {
  const box = $("consoleLog");
  box.querySelector(".console-empty")?.remove();
  if (box.children.length > 300) box.firstElementChild.remove();
  const row = document.createElement("div");
  row.className = `log-row log-${type}`;
  row.textContent = args.join(" ");
  box.appendChild(row);
  box.scrollTop = box.scrollHeight;
  if (type === "error") errCount++; else logCount++;
  updateBadges();
}
window.addEventListener("message", (e) => {
  const d = e.data;
  if (!d || d.__cs !== preview.token || e.source !== frame.contentWindow) return;
  if (d.type === "scroll") preview.scroll = Number(d.args[0]) || 0;
  else if (d.type === "zoom") { const k = d.args[0]; k === "0" ? setZoom(100) : zoomStep(k === "+" ? 1 : -1); }
  else addLog(d.type, (d.args || []).map(String));
});
$("consoleToggle").addEventListener("click", () => {
  const open = $("consoleBody").classList.toggle("hidden") === false;
  $("consolePanel").classList.toggle("open", open);
  $("consoleToggle").firstElementChild.textContent = (open ? "▾" : "▸") + " CONSOLE";
});
$("clearConsole").addEventListener("click", () => clearConsole(false));

/* =========================================================
   READ-ONLY MODE, DRAFTS, PUBLISHING
   ========================================================= */
function setReadOnlyMode(on) {
  readOnly = on;
  document.body.classList.toggle("readonly", on);
  modeBadge.textContent = on ? "Mentor review · Read only" : "Your workspace";
  modeBadge.classList.toggle("readonly-note", on);
  editorMode.textContent = on ? "Read only" : "Editable";
  ["shareBtn", "resetBtn", "copyBtn", "formatBtn", "importBtn"].forEach((id) => $(id).classList.toggle("hidden", on));
  titleInput.readOnly = on;
  if (view) { reconfigureAll(roC, roExt()); updateCursorInfo(view.state); }
}

const draftKey = () => `codeshare-draft-${projectId || "new"}`;
let draftTimer = null;
function scheduleDraft() {
  if (readOnly) return;
  clearTimeout(draftTimer);
  draftTimer = setTimeout(saveDraft, 600);
}
function saveDraft() {
  if (readOnly) return;
  store.set(draftKey(), JSON.stringify({ title: titleInput.value, code, time: Date.now() }));
}

titleInput.addEventListener("input", () => {
  if (readOnly) return;
  saveStatus.textContent = isPublished ? "Unsaved changes" : "Not published";
  scheduleDraft();
});

async function loadSharedProject(id) {
  if (!supabase) {
    setMessage("Supabase is not configured. Add your project URL and anon key in config.js.");
    saveStatus.textContent = "Setup required";
    setReadOnlyMode(true);
    return;
  }
  setMessage("Loading project…");
  let data = null, error = null;
  if (!readOnly) {
    // Owner: load through the private RPC (works for unpublished projects too)
    for (const key of [...new Set([editToken, workspaceKey])]) {
      const r = await supabase.rpc("get_project_for_edit", { p_share_id: id, p_key: key });
      if (!r.error && r.data && r.data.length) { data = r.data[0]; editToken = key; break; }
    }
    if (!data) {
      readOnly = true;
      history.replaceState({}, "", `?p=${encodeURIComponent(id)}`);
      setReadOnlyMode(true);
    }
  }
  if (!data) {
    ({ data, error } = await supabase.from("projects").select("title,html,css,js,published").eq("share_id", id).eq("published", true).maybeSingle());
  }
  if (error || !data) {
    setMessage("Project not found, unpublished, or unavailable. Check the link and database setup.");
    saveStatus.textContent = "Not found";
    setReadOnlyMode(true);
    return;
  }
  titleInput.value = data.title;
  isPublished = true;
  isPrivate = data.published === false;
  saveStatus.textContent = isPrivate ? "Unpublished · private" : "Published project";
  let restored = false;
  if (!readOnly) {
    const draft = store.json(draftKey());
    if (draft && draft.code && (draft.code.html !== data.html || draft.code.css !== data.css || draft.code.js !== data.js || draft.title !== data.title)) {
      loadCode(draft.code);
      titleInput.value = draft.title || data.title;
      restored = true;
    }
  }
  if (!restored) loadCode(data);
  setReadOnlyMode(readOnly);
  runNow(false);
  if (restored) { saveStatus.textContent = "Unsaved changes"; TABS.forEach((t) => { if (code[t] !== data[t]) markDirty(t); }); }
  setMessage(readOnly
    ? (params.get("edit") === "1"
        ? "This browser does not have edit access to this project, so it opened read-only. Use your workspace key in My Projects to edit it here."
        : "You are viewing a shared project. The code is read-only; the preview is runnable and zoomable.")
    : isPrivate ? "This project is unpublished (the mentor link is off). Publish again to turn the link back on."
    : restored ? "Restored your unsaved changes from this browser. Publish again to update the mentor link."
               : "Your project is open for editing. Publish again to update the mentor link.");
}

let publishing = false;
async function publishProject() {
  if (readOnly || publishing) return;
  if (!supabase) {
    alert("Online sharing needs Supabase setup first. Open README.md and follow the setup steps.");
    return;
  }
  publishing = true;
  if (view) code[activeTab] = view.state.doc.toString();
  const title = titleInput.value.trim() || "Untitled project";
  saveStatus.textContent = "Publishing…";
  const token = projectId ? (editToken || workspaceKey) : workspaceKey;
  const { data, error } = await supabase.rpc("save_project", {
    p_share_id: projectId,
    p_edit_token: token,
    p_title: title,
    p_html: code.html,
    p_css: code.css,
    p_js: code.js
  });
  publishing = false;
  if (error) {
    console.error(error);
    saveStatus.textContent = "Publish failed";
    alert("Publish failed: " + error.message + "\n\nCheck README.md and Supabase SQL setup.");
    return;
  }
  const wasNew = !projectId;
  projectId = data;
  editToken = token;
  store.set(`codeshare-token-${projectId}`, token);
  store.set("codeshare-last-project", projectId);
  if (wasNew) store.del("codeshare-draft-new");
  isPublished = true;
  isPrivate = false;
  clearDirty();
  saveDraft();
  saveStatus.textContent = "All changes published";
  if (drawerOpen) refreshProjects();
  const url = `${location.origin}${location.pathname}?p=${projectId}`;
  $("shareUrl").value = url;
  $("whatsappLink").href = `https://wa.me/?text=${encodeURIComponent("Please review my HTML, CSS and JavaScript project: " + url)}`;
  $("sharePanel").classList.remove("hidden");
  $("copyLinkBtn").textContent = "Copy link";
  history.replaceState({}, "", `?p=${projectId}&edit=1`);
  setMessage("Project published. Share the review link with your mentor.");
}
$("shareBtn").addEventListener("click", publishProject);
$("closeShare").addEventListener("click", () => $("sharePanel").classList.add("hidden"));
$("copyLinkBtn").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText($("shareUrl").value); }
  catch { $("shareUrl").select(); document.execCommand("copy"); }
  $("copyLinkBtn").textContent = "Copied!";
});
$("copyBtn").addEventListener("click", async () => {
  if (view) code[activeTab] = view.state.doc.toString();
  const bundle = `<!-- index.html -->\n${code.html}\n\n/* style.css */\n${code.css}\n\n// script.js\n${code.js}`;
  try { await navigator.clipboard.writeText(bundle); setMessage("All three code sections copied."); }
  catch { setMessage("Clipboard access unavailable in this browser."); }
});
$("resetBtn").addEventListener("click", () => {
  if (!confirm("Reset all three editors to the starter example?")) return;
  loadCode(starter);
  runNow(false);
  if (isPublished) { TABS.forEach(markDirty); } else saveStatus.textContent = "Not published";
  saveDraft();
  setMessage("Editors reset to the starter example.");
});

/* =========================================================
   IMPORT / DOWNLOAD FILES
   ========================================================= */
function tabForFile(name) {
  const n = name.toLowerCase();
  if (/\.html?$/.test(n)) return "html";
  if (n.endsWith(".css")) return "css";
  if (/\.m?js$/.test(n)) return "js";
  return null;
}
$("importBtn").addEventListener("click", () => { if (!readOnly) $("importInput").click(); });
$("drawerImportBtn").addEventListener("click", () => {
  if (readOnly) { setMessage("Open one of your own projects (or a new one) before importing files."); return; }
  closeDrawer(); $("importInput").click();
});
$("importInput").addEventListener("change", async (e) => {
  const files = [...e.target.files];
  e.target.value = "";
  if (!files.length || readOnly) return;
  if (view) code[activeTab] = view.state.doc.toString();
  const next = { ...code }, used = [], skipped = [];
  for (const f of files) {
    const tab = tabForFile(f.name);
    if (!tab || f.size > 2_000_000) { skipped.push(f.name); continue; }
    next[tab] = await f.text();
    used.push(`${f.name} → ${tab === "html" ? "index.html" : tab === "css" ? "style.css" : "script.js"}`);
  }
  if (!used.length) { setMessage("No .html, .css or .js file found to import."); return; }
  if (!confirm(`Replace these editor files?\n\n${used.join("\n")}${skipped.length ? `\n\nSkipped: ${skipped.join(", ")}` : ""}`)) return;
  const changed = TABS.filter((t) => next[t] !== code[t]);
  loadCode(next);
  runNow(false);
  if (isPublished) changed.forEach(markDirty); else saveStatus.textContent = "Not published";
  saveDraft();
  setMessage(`Imported ${used.length} file(s). Press Publish & Share to save them online.`);
});

function downloadFile(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function downloadProject(c, title) {
  const base = (title || "project").trim().replace(/[^\w\- ]+/g, "").replace(/\s+/g, "-").slice(0, 40) || "project";
  let htmlOut = c.html;
  // Make sure the downloaded index.html loads the two other files.
  if (!/style\.css/i.test(htmlOut)) htmlOut = /<\/head>/i.test(htmlOut) ? htmlOut.replace(/<\/head>/i, () => `  <link rel="stylesheet" href="style.css">\n</head>`) : `<link rel="stylesheet" href="style.css">\n${htmlOut}`;
  if (!/script\.js/i.test(htmlOut)) htmlOut = /<\/body>/i.test(htmlOut) ? htmlOut.replace(/<\/body>(?![\s\S]*<\/body>)/i, () => `  <script src="script.js"></script>\n</body>`) : `${htmlOut}\n<script src="script.js"></script>`;
  downloadFile(`${base}-index.html`, htmlOut, "text/html");
  setTimeout(() => downloadFile(`${base}-style.css`, c.css, "text/css"), 300);
  setTimeout(() => downloadFile(`${base}-script.js`, c.js, "text/javascript"), 600);
}
$("downloadBtn").addEventListener("click", () => {
  if (view) code[activeTab] = view.state.doc.toString();
  downloadProject(code, titleInput.value);
  setMessage("Downloading 3 files. Rename them to index.html, style.css and script.js and keep them in one folder.");
});

/* =========================================================
   MY PROJECTS  (file manager)
   ========================================================= */
let drawerOpen = false;
let projectsCache = [];
const drawer = $("projectsDrawer");

function openDrawer() {
  drawerOpen = true;
  drawer.classList.add("open"); drawer.setAttribute("aria-hidden", "false");
  $("drawerBackdrop").classList.remove("hidden");
  document.body.classList.add("no-scroll");
  refreshProjects();
}
function closeDrawer() {
  drawerOpen = false;
  drawer.classList.remove("open"); drawer.setAttribute("aria-hidden", "true");
  $("drawerBackdrop").classList.add("hidden");
  document.body.classList.remove("no-scroll");
}
$("projectsBtn").addEventListener("click", openDrawer);
$("closeDrawer").addEventListener("click", closeDrawer);
$("drawerBackdrop").addEventListener("click", closeDrawer);
$("refreshProjects").addEventListener("click", refreshProjects);
$("projectSearch").addEventListener("input", renderProjects);

function setDrawerStatus(text, kind = "") {
  const el = $("drawerStatus");
  el.textContent = text; el.className = `drawer-status ${kind}`;
}

// Projects created before v2 have their own token saved in this browser:
// move them under the workspace key so they appear in the list.
function legacyTokens() {
  const items = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith("codeshare-token-")) {
        const token = localStorage.getItem(k);
        if (token && token !== workspaceKey) items.push({ id: k.slice("codeshare-token-".length), token });
      }
    }
  } catch {}
  return items;
}

async function refreshProjects() {
  if (!supabase) { setDrawerStatus("Supabase is not configured yet (config.js), so projects cannot be saved online.", "warn"); projectsCache = []; renderProjects(); return; }
  setDrawerStatus("Loading your projects…");
  const legacy = legacyTokens();
  if (legacy.length) {
    const { error } = await supabase.rpc("claim_projects", { p_key: workspaceKey, p_items: legacy });
    if (error) { setDrawerStatus("Database update needed: run the latest supabase-schema.sql in Supabase → SQL Editor.", "warn"); return; }
  }
  const { data, error } = await supabase.rpc("list_my_projects", { p_key: workspaceKey });
  if (error) {
    console.error(error);
    setDrawerStatus(/function|schema cache/i.test(error.message)
      ? "Database update needed: run the latest supabase-schema.sql in Supabase → SQL Editor."
      : "Could not load projects: " + error.message, "warn");
    return;
  }
  projectsCache = data || [];
  // Every listed project is now owned by the workspace key.
  projectsCache.forEach((p) => store.set(`codeshare-token-${p.share_id}`, workspaceKey));
  // Forget old tokens that no longer match any project (deleted or invalid).
  legacy.forEach((i) => { if (!projectsCache.some((p) => p.share_id === i.id)) store.del(`codeshare-token-${i.id}`); });
  if (projectId && projectsCache.some((p) => p.share_id === projectId)) editToken = workspaceKey;
  setDrawerStatus(projectsCache.length ? `${projectsCache.length} project(s) saved online` : "");
  renderProjects();
}

function timeAgo(iso) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString();
}
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function actionBtn(label, title, fn, cls = "") { const b = el("button", `tool-btn ${cls}`, label); b.title = title; b.addEventListener("click", fn); return b; }

function renderProjects() {
  const list = $("projectList");
  list.innerHTML = "";
  const q = $("projectSearch").value.trim().toLowerCase();

  // Local unpublished draft (exists only in this browser)
  const draft = store.json("codeshare-draft-new");
  if (draft && draft.code && (!q || (draft.title || "").toLowerCase().includes(q))) {
    const card = el("div", "project-card draft" + (!projectId && !requestedProject ? " current" : ""));
    const top = el("div", "pc-top");
    top.append(el("strong", "pc-title", draft.title || "Untitled draft"), el("span", "pc-badge draft-badge", "Draft · this browser"));
    const meta = el("div", "pc-meta", `Not published yet · edited ${timeAgo(draft.time || Date.now())}`);
    const acts = el("div", "pc-actions");
    acts.append(
      actionBtn("✎ Open", "Open draft", () => { location.href = location.pathname; }),
      actionBtn("🗑 Delete", "Delete this draft", () => {
        if (!confirm("Delete the unpublished draft from this browser? This cannot be undone.")) return;
        store.del("codeshare-draft-new");
        if (!projectId && !requestedProject) location.href = location.pathname; else renderProjects();
      }, "danger")
    );
    card.append(top, meta, acts);
    list.appendChild(card);
  }

  const items = projectsCache.filter((p) => !q || (p.title || "").toLowerCase().includes(q));
  items.forEach((p) => {
    const isCurrent = p.share_id === projectId;
    const card = el("div", "project-card" + (isCurrent ? " current" : ""));
    const top = el("div", "pc-top");
    top.append(el("strong", "pc-title", p.title || "Untitled project"),
      el("span", `pc-badge ${p.published ? "pub" : "priv"}`, p.published ? "Published" : "Unpublished"));
    const kb = Math.max(1, Math.round((p.size_chars || 0) / 1024));
    const meta = el("div", "pc-meta", `${isCurrent ? "Open now · " : ""}updated ${timeAgo(p.updated_at)} · ${kb} KB · 3 files`);
    const acts = el("div", "pc-actions");
    const link = `${location.origin}${location.pathname}?p=${p.share_id}`;
    acts.append(
      actionBtn("✎ Edit", "Open in the editor", () => { location.href = `?p=${p.share_id}&edit=1`; }),
      actionBtn("👁 View", "Open the mentor (read-only) link", () => window.open(link, "_blank", "noopener")),
      actionBtn("🔗 Link", "Copy mentor link", async (e) => {
        try { await navigator.clipboard.writeText(link); e.target.textContent = "✓ Copied"; } catch { prompt("Copy this link:", link); }
      }),
      actionBtn("Aa Rename", "Rename project", () => renameProject(p)),
      actionBtn("⧉ Duplicate", "Make a copy", () => duplicateProject(p)),
      actionBtn("⇩ Download", "Download the 3 files", () => downloadRemote(p)),
      actionBtn(p.published ? "⏸ Unpublish" : "▶ Publish", p.published ? "Turn the mentor link off (code is kept)" : "Turn the mentor link on", () => togglePublished(p)),
      actionBtn("🗑 Delete", "Delete permanently", () => deleteProject(p), "danger")
    );
    card.append(top, meta, acts);
    list.appendChild(card);
  });

  if (!list.children.length) {
    const empty = el("div", "project-empty");
    empty.innerHTML = q ? "No project matches your search." : "No saved projects yet.<br>Write some code and press <b>Publish &amp; Share</b> — it will appear here.";
    list.appendChild(empty);
  }
}

async function rpcOrAlert(fn, args, failText) {
  const { data, error } = await supabase.rpc(fn, args);
  if (error || data === false) { alert(`${failText}${error ? "\n\n" + error.message : ""}`); return null; }
  return data;
}
async function renameProject(p) {
  const title = prompt("New project name:", p.title);
  if (title == null || !title.trim()) return;
  if (await rpcOrAlert("rename_project", { p_share_id: p.share_id, p_key: workspaceKey, p_title: title.trim() }, "Rename failed.") === null) return;
  if (p.share_id === projectId) { titleInput.value = title.trim().slice(0, 80); saveDraft(); }
  refreshProjects();
}
async function togglePublished(p) {
  if (p.published && !confirm(`Unpublish "${p.title}"?\n\nThe mentor link will stop working, but your code stays saved. You can publish it again any time.`)) return;
  if (await rpcOrAlert("set_project_published", { p_share_id: p.share_id, p_key: workspaceKey, p_published: !p.published }, "Could not change the publish status.") === null) return;
  if (p.share_id === projectId) { isPrivate = p.published; saveStatus.textContent = isPrivate ? "Unpublished · private" : "Published project"; }
  refreshProjects();
}
async function fetchProject(p) {
  const { data, error } = await supabase.rpc("get_project_for_edit", { p_share_id: p.share_id, p_key: workspaceKey });
  if (error || !data || !data.length) { alert("Could not load this project." + (error ? "\n\n" + error.message : "")); return null; }
  return data[0];
}
async function duplicateProject(p) {
  const src = await fetchProject(p);
  if (!src) return;
  const { error } = await supabase.rpc("save_project", {
    p_share_id: null, p_edit_token: workspaceKey, p_title: `${src.title} (copy)`.slice(0, 80),
    p_html: src.html, p_css: src.css, p_js: src.js
  });
  if (error) { alert("Duplicate failed.\n\n" + error.message); return; }
  setDrawerStatus(`Copied "${src.title}".`, "ok");
  refreshProjects();
}
async function downloadRemote(p) {
  const src = await fetchProject(p);
  if (src) downloadProject(src, src.title);
}
async function deleteProject(p) {
  const answer = prompt(`Delete "${p.title}" permanently?\n\nThe code and the mentor link will be gone forever.\nType DELETE to confirm:`);
  if (answer == null) return;
  if (answer.trim().toUpperCase() !== "DELETE") { alert("Not deleted (you did not type DELETE)."); return; }
  if (await rpcOrAlert("delete_project", { p_share_id: p.share_id, p_key: workspaceKey }, "Delete failed.") === null) return;
  store.del(`codeshare-token-${p.share_id}`);
  store.del(`codeshare-draft-${p.share_id}`);
  if (store.get("codeshare-last-project") === p.share_id) store.del("codeshare-last-project");
  if (p.share_id === projectId) { location.href = location.pathname; return; }
  setDrawerStatus(`Deleted "${p.title}".`, "ok");
  refreshProjects();
}

$("newProjectBtn").addEventListener("click", () => {
  const draft = store.json("codeshare-draft-new");
  if (draft && draft.code && !confirm("You already have an unpublished draft in this browser.\nReplace it with a new project? (Your published projects are not affected.)")) return;
  store.del("codeshare-draft-new");
  location.href = location.pathname;
});

/* ----- workspace key (owner key) ----- */
let keyVisible = false;
function showKey() { $("keyText").textContent = keyVisible ? workspaceKey : workspaceKey.slice(0, 4) + "••••••••••••" + workspaceKey.slice(-4); $("toggleKey").textContent = keyVisible ? "Hide" : "Show"; }
showKey();
$("toggleKey").addEventListener("click", () => { keyVisible = !keyVisible; showKey(); });
$("copyKey").addEventListener("click", async (e) => {
  try { await navigator.clipboard.writeText(workspaceKey); e.target.textContent = "Copied!"; } catch { prompt("Copy your workspace key:", workspaceKey); }
});
$("useKeyBtn").addEventListener("click", async () => {
  if (!supabase) { alert("Configure Supabase first."); return; }
  const newKey = (prompt("Paste the workspace key from your other device:") || "").trim();
  if (!newKey) return;
  if (newKey.length < 20) { alert("That does not look like a workspace key."); return; }
  if (newKey === workspaceKey) { alert("This browser already uses that key."); return; }
  const { data: theirs, error } = await supabase.rpc("list_my_projects", { p_key: newKey });
  if (error) { alert("Could not check that key.\n\n" + error.message); return; }
  if (!confirm(`That key has ${theirs.length} project(s).\n\nUse it in this browser? Projects saved in this browser will be moved under that key too, so both devices see everything.`)) return;
  // Merge this browser's projects (and older per-project tokens) into the new key
  const mine = (await supabase.rpc("list_my_projects", { p_key: workspaceKey })).data || [];
  const items = [...mine.map((p) => ({ id: p.share_id, token: workspaceKey })), ...legacyTokens()];
  if (items.length) await supabase.rpc("claim_projects", { p_key: newKey, p_items: items });
  workspaceKey = newKey;
  store.set("codeshare-workspace-key", newKey);
  [...mine.map((p) => p.share_id), ...items.map((i) => i.id)].forEach((id) => store.set(`codeshare-token-${id}`, newKey));
  if (projectId) editToken = newKey;
  keyVisible = false; showKey();
  refreshProjects();
});

/* ----- global shortcuts ----- */
document.addEventListener("keydown", (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); if (!readOnly) publishProject(); }
  else if (mod && e.key === "Enter") { e.preventDefault(); runNow(true); }
  else if (e.altKey && ["1", "2", "3"].includes(e.key)) { e.preventDefault(); switchTab(TABS[Number(e.key) - 1]); }
  else if (e.key === "Escape") {
    if (drawerOpen && !document.querySelector("dialog[open]")) closeDrawer();
    document.querySelectorAll(".pseudo-full").forEach((p) => toggleFull(p));
  }
});

/* =========================================================
   START
   ========================================================= */
initEditor();
setReadOnlyMode(readOnly);
layoutFrame();
if (preview.device !== "responsive") requestAnimationFrame(fitDevice);

if (requestedProject) {
  setReadOnlyMode(readOnly);
  loadSharedProject(requestedProject);
} else {
  const draft = store.json("codeshare-draft-new");
  if (draft && draft.code) {
    loadCode(draft.code);
    if (draft.title) titleInput.value = draft.title;
  }
  runNow(false);
  const last = store.get("codeshare-last-project");
  if (last && store.get(`codeshare-token-${last}`)) {
    $("bottomMessage").innerHTML = `Your previous published project is saved in this browser. <a class="inline-link" href="?p=${encodeURIComponent(last)}&edit=1">Continue editing it →</a>`;
  } else {
    setMessage(draft ? "Restored your last draft from this browser." : configured ? "Write your code, then Publish & Share." : "Local mode is ready. Configure Supabase to enable online sharing.");
  }
}
