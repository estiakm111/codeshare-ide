import { EditorView, basicSetup } from "https://esm.sh/codemirror@6";
import { EditorState, Compartment, Prec } from "https://esm.sh/@codemirror/state@6";
import { keymap } from "https://esm.sh/@codemirror/view@6";
import { indentWithTab } from "https://esm.sh/@codemirror/commands@6";
import { indentUnit } from "https://esm.sh/@codemirror/language@6";
import { html } from "https://esm.sh/@codemirror/lang-html@6";
import { css } from "https://esm.sh/@codemirror/lang-css@6";
import { javascript } from "https://esm.sh/@codemirror/lang-javascript@6";
import { oneDark } from "https://esm.sh/@codemirror/theme-one-dark@6";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";

/* =====================================================================
   Basics
   ===================================================================== */
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const hashParams = new URLSearchParams(location.hash.replace(/^#/, ""));
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,59}$/;
const ALLOWED_EXT = /\.(html?|css|m?js|json|txt|md|svg|png|jpe?g|gif|webp|ico)$/i;
const IMAGE_RE = /\.(png|jpe?g|gif|webp|ico)$/i;
const MAX_IMAGE_BYTES = 1.5 * 1024 * 1024;
const MAX_TOTAL = 11.5 * 1024 * 1024;
const MAX_FILE_BYTES = 500 * 1024;
const MAX_FILES = 50;
const configured = SUPABASE_URL.startsWith("https://") && !SUPABASE_URL.includes("YOUR_") && !SUPABASE_ANON_KEY.includes("YOUR_");
const supabase = configured ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } },
  del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } }
};
const REG_KEY = "codeshare-registry-v2";
const DRAFT_KEY = "codeshare-draft-v2";
const FONT_KEY = "codeshare-font-size";
const WRAP_KEY = "codeshare-wrap";

const starterFiles = () => [
  {
    name: "index.html",
    content: `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>My First Project</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <main class="card">
    <span class="tag">MY FIRST PROJECT</span>
    <h1>Hello, mentor! 👋</h1>
    <p>I built this page with HTML, CSS and JavaScript.</p>
    <button id="helloBtn">Click me</button>
    <p id="message" class="message">Your output appears here.</p>
  </main>
  <script src="script.js"></script>
</body>
</html>
`
  },
  {
    name: "style.css",
    content: `* { box-sizing: border-box; }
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
.message { margin-bottom: 0; }
`
  },
  {
    name: "script.js",
    content: `document.querySelector("#helloBtn").addEventListener("click", () => {
  document.querySelector("#message").textContent =
    "Great! Your JavaScript is working.";
  console.log("Button clicked");
});
`
  }
];

/* =====================================================================
   State
   ===================================================================== */
let files = [];                 // [{name, content}]
let openTabs = [];              // file names shown as tabs
let active = null;              // active file name
const states = new Map();       // name -> EditorState (keeps undo history + cursor)
let view = null;
let previewPage = null;
let dirty = false;
let isPublished = false;

const requested = params.get("p");
let projectId = requested && UUID_RE.test(requested) ? requested : null;
const sharedRaw = params.get("s");   // ?s=… is a link to selected files only
const sharedId = sharedRaw && UUID_RE.test(sharedRaw) ? sharedRaw : null;

// A private edit link (…#key=TOKEN) adds the token to this browser.
const hashKey = hashParams.get("key");
if (projectId && hashKey && hashKey.length >= 20) {
  rememberProject(projectId, hashKey, "Imported project");
  history.replaceState(null, "", `${location.pathname}?p=${projectId}&edit=1`);
  params.set("edit", "1");
}
let editToken = projectId ? getToken(projectId) : null;
let readOnly = Boolean(sharedRaw || (requested && !(params.get("edit") === "1" && editToken)));

const titleInput = $("projectTitle");
const saveStatus = $("saveStatus");
const editorHost = $("editor");

const wrapComp = new Compartment();
const fontComp = new Compartment();
let fontSize = Math.min(24, Math.max(10, parseInt(store.get(FONT_KEY) || "14", 10) || 14));
let wordWrap = store.get(WRAP_KEY) === "1";

/* =====================================================================
   Local registry of projects published from this browser
   ===================================================================== */
function readRegistry() {
  let r = {};
  try { r = JSON.parse(store.get(REG_KEY) || "{}") || {}; } catch { r = {}; }
  try {
    const prefix = "codeshare-token-"; // v1 tokens
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(prefix)) {
        const id = k.slice(prefix.length);
        if (UUID_RE.test(id) && !r[id]) r[id] = { token: localStorage.getItem(k), title: "Untitled project" };
      }
    }
  } catch { /* ignore */ }
  return r;
}
function writeRegistry(r) { store.set(REG_KEY, JSON.stringify(r)); }
function rememberProject(id, token, title) {
  const r = readRegistry();
  r[id] = { token, title: title || r[id]?.title || "Untitled project" };
  writeRegistry(r);
}
function forgetProject(id) {
  const r = readRegistry();
  delete r[id];
  writeRegistry(r);
  store.del(`codeshare-token-${id}`);
}
function getToken(id) { return readRegistry()[id]?.token || null; }

/* =====================================================================
   Small helpers
   ===================================================================== */
function setMessage(msg) { $("bottomMessage").textContent = msg; }
function setSaveStatus(text) { saveStatus.textContent = text; }
const isHtml = (n) => /\.html?$/i.test(n);
const isCss = (n) => /\.css$/i.test(n);
const isImage = (n) => IMAGE_RE.test(n);
const extOf = (n) => (n.match(/\.[^.]+$/) || [""])[0].toLowerCase();
const getFile = (n) => files.find((f) => f.name === n);
const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Order everywhere: HTML, then CSS, then JavaScript, then other files.
function rank(name) {
  if (isHtml(name)) return name === "index.html" ? 0 : 1;
  if (isCss(name)) return 2;
  if (/\.m?js$/i.test(name)) return 3;
  if (isImage(name)) return 5;
  return 4;
}
const byRank = (a, b) => rank(a) - rank(b) || a.localeCompare(b);
function sortedFiles() {
  return [...files].sort((a, b) => byRank(a.name, b.name));
}
function iconFor(name) {
  if (isHtml(name)) return ["html-icon", "5"];
  if (isCss(name)) return ["css-icon", "3"];
  if (/\.m?js$/i.test(name)) return ["js-icon", "JS"];
  if (isImage(name)) return ["img-icon", "IMG"];
  if (/\.json$/i.test(name)) return ["js-icon", "{}"];
  return ["oth-icon", "•"];
}
function langFor(name) {
  const e = extOf(name);
  if (e === ".html" || e === ".htm" || e === ".svg") return html();
  if (e === ".css") return css();
  if (e === ".js" || e === ".mjs" || e === ".json") return javascript();
  return [];
}
function langLabel(name) {
  const e = extOf(name);
  return { ".html": "HTML", ".htm": "HTML", ".svg": "SVG", ".css": "CSS", ".js": "JavaScript", ".mjs": "JavaScript", ".json": "JSON", ".md": "Markdown", ".txt": "Text" }[e] || "Text";
}
function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    const ta = document.createElement("textarea");
    ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch { ok = false; }
    ta.remove();
    return ok;
  }
}
function friendlyError(error) {
  const msg = error?.message || String(error);
  if (error?.code === "PGRST202" || /schema cache|could not find the function/i.test(msg)) {
    return "The database is not updated yet. Run the full supabase-schema.sql again in Supabase → SQL Editor.";
  }
  return msg;
}
function markDirty() {
  dirty = true;
  setSaveStatus(projectId && isPublished ? "Unsaved changes" : "Not published");
  scheduleDraft();
}
let draftTimer;
function scheduleDraft() {
  if (projectId || readOnly) return;
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => store.set(DRAFT_KEY, JSON.stringify({ title: titleInput.value, files })), 600);
}
window.addEventListener("beforeunload", (e) => {
  if (dirty && !readOnly) { e.preventDefault(); e.returnValue = ""; }
});

/* =====================================================================
   Editor
   ===================================================================== */
const wrapExt = () => (wordWrap ? EditorView.lineWrapping : []);
const fontExt = () => EditorView.theme({ "&": { fontSize: fontSize + "px" } });

function makeState(file) {
  return EditorState.create({
    doc: file.content,
    extensions: [
      basicSetup,
      oneDark,
      langFor(file.name),
      indentUnit.of("  "),
      EditorState.tabSize.of(2),
      Prec.high(keymap.of([
        { key: "Mod-Enter", run: () => { runNow(); return true; } },
        { key: "Mod-s", run: () => { if (!readOnly) publishProject(); return true; } }
      ])),
      keymap.of([indentWithTab]),
      wrapComp.of(wrapExt()),
      fontComp.of(fontExt()),
      EditorState.readOnly.of(readOnly),
      EditorView.editable.of(!readOnly),
      EditorView.updateListener.of((u) => {
        if (u.docChanged && !readOnly) {
          const f = getFile(active);
          if (f) f.content = u.state.doc.toString();
          markDirty();
          schedulePreview();
        }
        if (u.docChanged || u.selectionSet) updateCursorInfo(u.state);
      })
    ]
  });
}

function updateCursorInfo(state) {
  const st = state || view.state;
  const sel = st.selection.main;
  const line = st.doc.lineAt(sel.head);
  let text = `Ln ${line.number}, Col ${sel.head - line.from + 1}`;
  if (!sel.empty) text += ` (${Math.abs(sel.to - sel.from)} selected)`;
  $("cursorInfo").textContent = `${langLabel(active || "")} · ${readOnly ? "Read only · " : ""}${text}`;
}

function showFile(name, force = false) {
  if (!view || !getFile(name)) return;
  if (!force && active && getFile(active) && !isImage(active)) states.set(active, view.state);
  active = name;
  if (force) states.delete(name);
  if (isImage(name)) { showImage(getFile(name)); renderTabs(); renderFiles(); return; }
  hideImage();
  let st = states.get(name);
  if (!st) {
    st = makeState(getFile(name));
  } else {
    st = st.update({ effects: [wrapComp.reconfigure(wrapExt()), fontComp.reconfigure(fontExt())] }).state;
  }
  view.setState(st);
  renderTabs();
  renderFiles();
  updateCursorInfo();
  if (!readOnly) view.focus();
}

function dataSize(f) {
  const b = dataBytes(f.content);
  return b > 1048576 ? (b / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1024)) + " KB";
}
function showImage(f) {
  editorHost.classList.add("hidden");
  $("imageView").classList.remove("hidden");
  const img = $("imageEl");
  img.onload = () => { $("imageInfo").textContent = `${f.name} · ${img.naturalWidth}×${img.naturalHeight} px · ${dataSize(f)}`; };
  img.src = f.content;
  $("imageInfo").textContent = `${f.name} · ${dataSize(f)}`;
  $("cursorInfo").textContent = `Image · ${readOnly ? "Read only" : "Preview"}`;
}
function hideImage() {
  editorHost.classList.remove("hidden");
  $("imageView").classList.add("hidden");
}
$("imgCopy").addEventListener("click", async () => {
  if (!active) return;
  setMessage((await copyText(`<img src="${active}" alt="">`)) ? `Copied <img src="${active}" alt=""> — paste it into your HTML.` : "Clipboard access unavailable in this browser.");
});
$("imgDownload").addEventListener("click", () => {
  const f = getFile(active);
  if (!f) return;
  const a = document.createElement("a");
  a.href = f.content; a.download = f.name;
  document.body.append(a); a.click(); a.remove();
});

function setFiles(newFiles) {
  files = newFiles.map((f) => ({ name: f.name, content: f.content }));
  states.clear();
  const first = files.find((f) => f.name === "index.html") || files.find((f) => !isImage(f.name)) || files[0];
  openTabs = [first.name];
  active = null;
  previewPage = defaultPage();
  if (!view) view = new EditorView({ state: EditorState.create({ doc: "" }), parent: editorHost });
  showFile(first.name, true);
  renderPageSelect();
  updatePreview();
}

/* ---------- font size / wrap ---------- */
function applyEditorPrefs() {
  $("fontSizeLabel").textContent = fontSize + "px";
  $("wrapBtn").classList.toggle("active", wordWrap);
  if (view && active) {
    view.dispatch({ effects: [wrapComp.reconfigure(wrapExt()), fontComp.reconfigure(fontExt())] });
  }
}
$("fontUp").addEventListener("click", () => { fontSize = Math.min(24, fontSize + 1); store.set(FONT_KEY, String(fontSize)); applyEditorPrefs(); });
$("fontDown").addEventListener("click", () => { fontSize = Math.max(10, fontSize - 1); store.set(FONT_KEY, String(fontSize)); applyEditorPrefs(); });
$("wrapBtn").addEventListener("click", () => { wordWrap = !wordWrap; store.set(WRAP_KEY, wordWrap ? "1" : "0"); applyEditorPrefs(); });

/* =====================================================================
   Tabs + file explorer
   ===================================================================== */
function renderTabs() {
  const list = $("tabList");
  list.textContent = "";
  [...openTabs].sort(byRank).forEach((name) => {
    const b = el("button", "tab" + (name === active ? " active" : ""));
    const [cls, label] = iconFor(name);
    b.append(el("span", "file-icon " + cls, label), document.createTextNode(name));
    if (openTabs.length > 1) {
      const x = el("span", "tab-close", "×");
      x.title = "Close tab";
      x.addEventListener("click", (e) => { e.stopPropagation(); closeTab(name); });
      b.append(x);
    }
    b.addEventListener("click", () => { if (name !== active) showFile(name); });
    list.append(b);
  });
}
function closeTab(name) {
  if (openTabs.length <= 1) return;
  const idx = openTabs.indexOf(name);
  openTabs = openTabs.filter((n) => n !== name);
  if (active === name) showFile(openTabs[Math.min(idx, openTabs.length - 1)]);
  else renderTabs();
}
function openFile(name) {
  if (!openTabs.includes(name)) openTabs.push(name);
  showFile(name);
}

function renderFiles() {
  const ul = $("fileList");
  ul.textContent = "";
  sortedFiles().forEach((f) => {
    const li = el("li", "file-item" + (f.name === active ? " active" : ""));
    const open = el("button", "file-open");
    const [cls, label] = iconFor(f.name);
    open.append(el("span", "file-icon " + cls, label), el("span", "fname", f.name));
    open.title = f.name;
    open.addEventListener("click", () => openFile(f.name));
    const actions = el("div", "file-actions");
    const mk = (txt, title, cls2, fn) => {
      const b = el("button", "mini-btn " + (cls2 || ""), txt);
      b.title = title;
      b.addEventListener("click", (e) => { e.stopPropagation(); fn(); });
      return b;
    };
    actions.append(
      mk("✎", "Rename", "", () => renameFile(f.name)),
      mk("⧉", "Duplicate", "", () => duplicateFile(f.name)),
      mk("🗑", "Delete", "del", () => deleteFile(f.name))
    );
    li.append(open, actions);
    ul.append(li);
  });
}

function validateName(name, ignore) {
  if (!NAME_RE.test(name)) return "Use letters, numbers, dot, dash or underscore only (no spaces or folders). Example: about.html";
  if (!ALLOWED_EXT.test(name)) return "Allowed file types: .html .css .js .json .txt .md .svg";
  if (files.some((f) => f.name !== ignore && sameName(f.name, name))) return `A file named “${name}” already exists.`;
  return "";
}
const htmlTemplate = (n) => `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${n.replace(/\.html?$/i, "")}</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>

</body>
</html>
`;

function addFile(name, content) {
  files.push({ name, content });
  openFile(name);
  renderPageSelect();
  markDirty();
  updatePreview();
}
function newFile() {
  if (readOnly) return;
  if (files.length >= MAX_FILES) { alert(`A project can have at most ${MAX_FILES} files.`); return; }
  const name = (prompt("New file name (e.g. about.html, theme.css, app.js):", "new-page.html") || "").trim();
  if (!name) return;
  const err = validateName(name);
  if (err) { alert(err); return; }
  addFile(name, isHtml(name) ? htmlTemplate(name) : "");
  setMessage(`Created ${name}. Publish to save it online.`);
}
function duplicateFile(name) {
  if (readOnly) return;
  if (files.length >= MAX_FILES) { alert(`A project can have at most ${MAX_FILES} files.`); return; }
  const f = getFile(name);
  const ext = extOf(name);
  const base = name.slice(0, name.length - ext.length);
  let n = `${base}-copy${ext}`, i = 2;
  while (files.some((x) => sameName(x.name, n))) n = `${base}-copy${i++}${ext}`;
  addFile(n, f.content);
}
function renameFile(oldName) {
  if (readOnly) return;
  const input = (prompt(`Rename “${oldName}” to:`, oldName) || "").trim();
  if (!input || input === oldName) return;
  const err = validateName(input, oldName);
  if (err) { alert(err); return; }
  const f = getFile(oldName);
  f.name = input;
  states.delete(oldName);
  openTabs = openTabs.map((n) => (n === oldName ? input : n));
  if (previewPage === oldName) previewPage = input;
  // keep links working: update href/src in html files
  const re = new RegExp(`((?:href|src)\\s*=\\s*["'](?:\\./)?)${escRe(oldName)}(?=["'#?])`, "gi");
  files.forEach((h) => {
    if (isHtml(h.name) && re.test(h.content)) {
      re.lastIndex = 0;
      h.content = h.content.replace(re, `$1${input}`);
      states.delete(h.name);
    }
    re.lastIndex = 0;
  });
  const reCss = new RegExp(`(url\\(\\s*["']?(?:\\./)?)${escRe(oldName)}(?=["']?\\s*\\))`, "gi");
  files.forEach((h) => {
    if ((isCss(h.name) || isHtml(h.name)) && reCss.test(h.content)) {
      reCss.lastIndex = 0;
      h.content = h.content.replace(reCss, `$1${input}`);
      states.delete(h.name);
    }
    reCss.lastIndex = 0;
  });
  const keep = active === oldName ? input : active;
  active = null;
  showFile(keep, true);
  renderPageSelect();
  markDirty();
  updatePreview();
  setMessage(`Renamed to ${input}.`);
}
function deleteFile(name) {
  if (readOnly) return;
  if (files.length <= 1) { alert("A project needs at least one file."); return; }
  if (!confirm(`Delete “${name}”?\nThis cannot be undone after you publish.`)) return;
  files = files.filter((f) => f.name !== name);
  states.delete(name);
  openTabs = openTabs.filter((n) => n !== name);
  if (!openTabs.length) openTabs.push((files.find((f) => f.name === "index.html") || files[0]).name);
  if (previewPage === name) previewPage = defaultPage();
  const next = active === name ? openTabs[0] : active;
  active = null;
  showFile(next, true);
  renderPageSelect();
  markDirty();
  updatePreview();
  setMessage(`Deleted ${name}.`);
}

$("newFileBtn").addEventListener("click", newFile);
$("uploadBtn").addEventListener("click", () => $("uploadInput").click());
function cleanName(name) {
  const ext = extOf(name);
  let base = name.slice(0, name.length - ext.length)
    .normalize("NFKD").replace(/[^\x00-\x7F]/g, "")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .slice(-50).replace(/^[-._]+/, "");
  if (!base) base = `file-${Date.now() % 100000}`;
  return base + ext;
}
function readAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}
function loadImageEl(url) {
  return new Promise((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error("decode"));
    i.src = url;
  });
}
const dataBytes = (url) => Math.round((url.length - url.indexOf(",") - 1) * 0.75);

// Large photos are scaled down (max 1600 px) so the project stays small.
async function prepareImage(file) {
  const ext = extOf(file.name);
  let url = await readAsDataURL(file);
  if (ext === ".gif" || ext === ".ico" || dataBytes(url) <= 400 * 1024) return url;
  try {
    const img = await loadImageEl(url);
    const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.naturalWidth * scale));
    c.height = Math.max(1, Math.round(img.naturalHeight * scale));
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    const mime = ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
    const out = c.toDataURL(mime, 0.85);
    if (out.startsWith("data:" + mime) && out.length < url.length) url = out;
  } catch { /* keep the original */ }
  return url;
}
const totalSize = () => files.reduce((s, f) => s + f.content.length, 0);

async function addUploaded(picked) {
  if (readOnly || !picked.length) return;
  let added = 0;
  for (const file of picked) {
    let name = file.name;
    if (!NAME_RE.test(name)) name = cleanName(name);
    if (!NAME_RE.test(name) || !ALLOWED_EXT.test(name)) { alert(`Skipped “${file.name}”: unsupported file type.\nAllowed: html, css, js, json, txt, md, svg, png, jpg, gif, webp, ico.`); continue; }
    const image = isImage(name);
    if (image ? file.size > 15 * 1024 * 1024 : file.size > MAX_FILE_BYTES) { alert(`Skipped “${file.name}”: too large (${image ? "15 MB" : "500 KB"} limit).`); continue; }
    let content;
    try { content = image ? await prepareImage(file) : await file.text(); }
    catch { alert(`Could not read “${file.name}”.`); continue; }
    if (image && dataBytes(content) > MAX_IMAGE_BYTES) { alert(`Skipped “${file.name}”: still larger than 1.5 MB after shrinking. Please use a smaller image.`); continue; }
    const existing = files.find((f) => sameName(f.name, name));
    const delta = content.length - (existing ? existing.content.length : 0);
    if (totalSize() + delta > MAX_TOTAL) { alert("The project is too large (about 11 MB limit). Remove some files or use smaller images."); continue; }
    if (existing) {
      if (!confirm(`“${existing.name}” already exists. Replace it?`)) continue;
      existing.content = content;
      states.delete(existing.name);
      if (active === existing.name) { const keep = active; active = null; showFile(keep, true); }
    } else {
      if (files.length >= MAX_FILES) { alert(`A project can have at most ${MAX_FILES} files.`); break; }
      files.push({ name, content });
      if (!image && !openTabs.includes(name)) openTabs.push(name);
    }
    added++;
  }
  if (added) {
    renderFiles(); renderTabs(); renderPageSelect(); markDirty(); updatePreview();
    setMessage(`${added} file(s) added. Use them in HTML like <img src="photo.jpg"> — then Publish to save online.`);
  }
}
$("uploadInput").addEventListener("change", async (e) => {
  const picked = [...e.target.files];
  e.target.value = "";
  await addUploaded(picked);
});
// drag & drop files onto the file list
const explorerEl = $("explorer");
["dragenter", "dragover"].forEach((t) => explorerEl.addEventListener(t, (e) => {
  if (readOnly || !e.dataTransfer || ![...e.dataTransfer.types].includes("Files")) return;
  e.preventDefault();
  explorerEl.classList.add("drag");
}));
["dragleave", "drop"].forEach((t) => explorerEl.addEventListener(t, () => explorerEl.classList.remove("drag")));
explorerEl.addEventListener("drop", (e) => {
  if (readOnly || !e.dataTransfer || !e.dataTransfer.files.length) return;
  e.preventDefault();
  addUploaded([...e.dataTransfer.files]);
});

$("zipBtn").addEventListener("click", async () => {
  setMessage("Preparing ZIP…");
  try {
    const JSZip = (await import("https://esm.sh/jszip@3.10.1")).default;
    const zip = new JSZip();
    files.forEach((f) => (isImage(f.name) ? zip.file(f.name, f.content.slice(f.content.indexOf(",") + 1), { base64: true }) : zip.file(f.name, f.content)));
    const blob = await zip.generateAsync({ type: "blob" });
    const a = document.createElement("a");
    const slug = (titleInput.value || "project").trim().replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "project";
    a.href = URL.createObjectURL(blob);
    a.download = `${slug}.zip`;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    setMessage("ZIP downloaded.");
  } catch (err) {
    console.error(err);
    setMessage("Could not create the ZIP (check your internet connection).");
  }
});
$("explorerToggle").addEventListener("click", () => $("explorer").classList.toggle("collapsed"));
if (window.innerWidth < 700) $("explorer").classList.add("collapsed");

/* =====================================================================
   Live preview: build document
   ===================================================================== */
const RUNTIME = `<script>(function(){
function send(m){try{parent.postMessage(Object.assign({__cs:1},m),'*')}catch(e){}}
function fmt(a){try{return typeof a==='string'?a:(a instanceof Error?(a.stack||String(a)):JSON.stringify(a))}catch(e){return String(a)}}
['log','info','warn','error','debug'].forEach(function(k){var o=console[k];console[k]=function(){send({type:'console',level:k,text:[].map.call(arguments,fmt).join(' ')});if(o)o.apply(console,arguments)}});
window.addEventListener('error',function(e){send({type:'console',level:'error',text:(e.message||'Error')+(e.lineno?' (line '+e.lineno+')':'')})});
window.addEventListener('unhandledrejection',function(e){send({type:'console',level:'error',text:'Unhandled promise: '+fmt(e.reason)})});
addEventListener('keydown',function(e){if((e.ctrlKey||e.metaKey)&&!e.altKey){var k=e.key;if(k==='+'||k==='='){e.preventDefault();send({type:'zoom',dir:1})}else if(k==='-'||k==='_'){e.preventDefault();send({type:'zoom',dir:-1})}else if(k==='0'){e.preventDefault();send({type:'zoom',dir:0})}}},true);
addEventListener('wheel',function(e){if(e.ctrlKey||e.metaKey){e.preventDefault();send({type:'zoom',dir:e.deltaY<0?1:-1})}},{passive:false});
document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a[href]');if(!a)return;var h=a.getAttribute('href');if(!h)return;if(h.charAt(0)==='#'){e.preventDefault();var id=h.slice(1);try{id=decodeURIComponent(id)}catch(x){}if(!id||id==='top'){window.scrollTo({top:0,behavior:'smooth'});return}var t=document.getElementById(id)||document.getElementsByName(id)[0];if(t&&t.scrollIntoView)t.scrollIntoView({behavior:'smooth',block:'start'});return}if(/^(mailto:|tel:|javascript:)/i.test(h))return;if(/^(https?:|\\/\\/)/i.test(h)){a.target='_blank';a.rel='noopener';return}e.preventDefault();send({type:'nav',href:h})},true);
})();<\/script>`;

function defaultPage() {
  const idx = files.find((f) => f.name === "index.html");
  if (idx) return idx.name;
  const h = files.find((f) => isHtml(f.name));
  return h ? h.name : null;
}
function currentPage() {
  let p = previewPage && getFile(previewPage);
  if (!p) { previewPage = defaultPage(); p = previewPage && getFile(previewPage); }
  return p || null;
}
function findByHref(href) {
  let clean = href.split("#")[0].split("?")[0];
  try { clean = decodeURI(clean); } catch { /* keep as is */ }
  clean = clean.replace(/^(\.\/|\/)+/, "");
  return files.find((f) => f.name === clean) || files.find((f) => sameName(f.name, clean));
}
function assetUrl(href) {
  const h = href.trim();
  if (!h || /^(data:|https?:|\/\/|#|blob:)/i.test(h)) return null;
  const f = findByHref(h);
  if (!f) return null;
  if (isImage(f.name)) return f.content;
  if (/\.svg$/i.test(f.name)) return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(f.content).replace(/['()]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
  return null;
}
// images stored in the project replace their file names (src="photo.jpg", url(photo.jpg), icons)
function resolveAssets(doc) {
  doc = doc.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/gi, (all, q, p) => { const u = assetUrl(p); return u ? `url(${u})` : all; });
  doc = doc.replace(/(\b(?:src|poster|data-src)\s*=\s*)(["'])([^"']+)\2/gi, (all, pre, q, p) => { const u = assetUrl(p); return u ? `${pre}${q}${u}${q}` : all; });
  doc = doc.replace(/(<link\b[^>]*?\bhref\s*=\s*)(["'])([^"']+)\2/gi, (all, pre, q, p) => { const u = assetUrl(p); return u ? `${pre}${q}${u}${q}` : all; });
  return doc;
}
const safeStyle = (s) => s.replace(/<\/(style)/gi, "<\\/$1");
const safeScript = (s) => s.replace(/<\/(script)/gi, "<\\/$1");

function buildDoc() {
  const page = currentPage();
  if (!page) {
    return `<!doctype html><meta charset="utf-8"><body style="font:14px sans-serif;padding:28px;color:#556">No HTML file to preview.<br>Add a file named <b>index.html</b> with the ＋ button in the file list.</body>`;
  }
  let doc = page.content;
  if (!/<html[\s>]|<!doctype/i.test(doc)) {
    doc = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>${doc}</body></html>`;
  }
  const used = new Set();
  // <link rel="stylesheet" href="file.css">  ->  <style>…</style>
  doc = doc.replace(/<link\b[^>]*>/gi, (tag) => {
    if (!/rel\s*=\s*["']?stylesheet/i.test(tag)) return tag;
    const m = tag.match(/href\s*=\s*["']([^"']+)["']/i);
    if (!m) return tag;
    const f = findByHref(m[1]);
    if (!f) return tag;
    used.add(f.name);
    return `<style data-file="${f.name}">${safeStyle(f.content)}</style>`;
  });
  // <script src="file.js"></script>  ->  inline script
  doc = doc.replace(/<script\b([^>]*?)\bsrc\s*=\s*(["'])(.*?)\2([^>]*)>\s*<\/script>/gi, (all, a, _q, src, b) => {
    const f = findByHref(src);
    if (!f) return all;
    used.add(f.name);
    return `<script${a}${b}>${safeScript(f.content)}<\/script>`;
  });
  // Convenience for older projects: index.html without links still gets style.css / script.js
  if (page.name === "index.html") {
    const css0 = getFile("style.css");
    const js0 = getFile("script.js");
    if (css0 && !used.has(css0.name) && !/<style\b|rel\s*=\s*["']?stylesheet/i.test(doc)) {
      const tag = `<style data-file="style.css">${safeStyle(css0.content)}</style>`;
      doc = /<\/head>/i.test(doc) ? doc.replace(/<\/head>/i, tag + "</head>") : tag + doc;
    }
    if (js0 && !used.has(js0.name) && !/<script\b/i.test(doc)) {
      const tag = `<script>${safeScript(js0.content)}<\/script>`;
      doc = /<\/body>/i.test(doc) ? doc.replace(/<\/body>/i, tag + "</body>") : doc + tag;
    }
  }
  doc = resolveAssets(doc);
  // inject console / zoom / navigation bridge first
  if (/<head[^>]*>/i.test(doc)) doc = doc.replace(/<head[^>]*>/i, (m) => m + RUNTIME);
  else if (/<html[^>]*>/i.test(doc)) doc = doc.replace(/<html[^>]*>/i, (m) => m + "<head>" + RUNTIME + "</head>");
  else doc = RUNTIME + doc;
  return doc;
}

let previewTimer;
let autoRun = true;
function schedulePreview() {
  if (!autoRun) return;
  clearTimeout(previewTimer);
  previewTimer = setTimeout(updatePreview, 500);
}
function updatePreview() {
  clearTimeout(previewTimer);
  clearConsole();
  $("preview").srcdoc = buildDoc();
}
function runNow() {
  updatePreview();
  setMessage("Preview updated successfully.");
}
$("autoRun").addEventListener("change", (e) => { autoRun = e.target.checked; if (autoRun) updatePreview(); });
$("runBtn").addEventListener("click", runNow);
$("refreshBtn").addEventListener("click", updatePreview);

function renderPageSelect() {
  const sel = $("pageSelect");
  const pages = sortedFiles().filter((f) => isHtml(f.name));
  sel.textContent = "";
  if (!pages.length) { sel.append(new Option("(no html file)", "")); return; }
  pages.forEach((f) => sel.append(new Option(f.name, f.name)));
  const cur = currentPage();
  sel.value = cur ? cur.name : pages[0].name;
}
$("pageSelect").addEventListener("change", (e) => { previewPage = e.target.value || null; updatePreview(); });

/* ---------- console ---------- */
let errorCount = 0;
function clearConsole() {
  $("consoleBody").textContent = "";
  errorCount = 0;
  $("errBadge").classList.add("hidden");
}
function addLog(level, text) {
  const body = $("consoleBody");
  if (body.children.length > 300) body.firstChild.remove();
  const line = el("div", "log-line log-" + (["warn", "error", "info"].includes(level) ? level : "log"), text);
  body.append(line);
  body.scrollTop = body.scrollHeight;
  if (level === "error") {
    errorCount++;
    const b = $("errBadge");
    b.textContent = String(errorCount);
    b.classList.remove("hidden");
  }
}
$("consoleBtn").addEventListener("click", () => {
  const p = $("consolePanel");
  p.classList.toggle("hidden");
  $("consoleBtn").classList.toggle("active", !p.classList.contains("hidden"));
});
$("clearConsole").addEventListener("click", clearConsole);

/* =====================================================================
   Preview: browser-like zoom, device sizes, full screen
   ===================================================================== */
const ZOOM_STEPS = [0.25, 0.3, 0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.2, 1.33, 1.5, 1.7, 2, 2.4, 3, 4, 5];
const DEVICES = {
  responsive: null,
  "iphone-se": [375, 667],
  iphone14: [390, 844],
  pixel7: [412, 915],
  ipad: [768, 1024],
  laptop: [1280, 720],
  desktop: [1920, 1080]
};
let zoom = 1, device = "responsive", rotated = false, fitMode = false;

function layoutPreview() {
  const stage = $("stage"), wrap = $("frameWrap"), frame = $("preview");
  if (!stage.clientWidth || !stage.clientHeight) return;
  const dev = DEVICES[device];
  stage.classList.toggle("device", Boolean(dev));
  const pad = dev ? 28 : 0;
  const aw = Math.max(50, stage.clientWidth - pad);
  const ah = Math.max(50, stage.clientHeight - pad);
  let W, H;
  if (!dev) {
    W = Math.max(1, Math.round(aw / zoom));
    H = Math.max(1, Math.round(ah / zoom));
    wrap.style.width = aw + "px";
    wrap.style.height = ah + "px";
  } else {
    [W, H] = dev;
    if (rotated) [W, H] = [H, W];
    if (fitMode) zoom = clamp(Math.round(Math.min(aw / W, ah / H) * 100) / 100, 0.1, 5);
    wrap.style.width = Math.round(W * zoom) + "px";
    wrap.style.height = Math.round(H * zoom) + "px";
  }
  frame.style.width = W + "px";
  frame.style.height = H + "px";
  frame.style.transform = `scale(${zoom})`;
  $("zoomVal").textContent = Math.round(zoom * 100) + "%";
  $("previewSize").textContent = `${W} × ${H} px · ${Math.round(zoom * 100)}% zoom`;
}
function setZoom(z) {
  fitMode = false;
  zoom = clamp(Math.round(z * 100) / 100, 0.25, 5);
  layoutPreview();
}
function stepZoom(dir) {
  if (dir === 0) return setZoom(1);
  const eps = 0.005;
  if (dir > 0) setZoom(ZOOM_STEPS.find((s) => s > zoom + eps) ?? 5);
  else setZoom([...ZOOM_STEPS].reverse().find((s) => s < zoom - eps) ?? 0.25);
}
$("zoomIn").addEventListener("click", () => stepZoom(1));
$("zoomOut").addEventListener("click", () => stepZoom(-1));
$("zoomVal").addEventListener("click", () => stepZoom(0));
$("fitBtn").addEventListener("click", () => {
  if (DEVICES[device]) { fitMode = true; layoutPreview(); } else setZoom(1);
});
$("deviceSelect").addEventListener("change", (e) => {
  device = e.target.value;
  rotated = false;
  $("rotateBtn").disabled = !DEVICES[device];
  if (DEVICES[device]) { fitMode = true; } else { fitMode = false; zoom = 1; }
  layoutPreview();
});
$("rotateBtn").addEventListener("click", () => { rotated = !rotated; layoutPreview(); });
new ResizeObserver(() => requestAnimationFrame(layoutPreview)).observe($("stage"));

// Ctrl + wheel / Ctrl + (+ - 0) while the pointer is over the preview
let overPreview = false;
$("previewPanel").addEventListener("mouseenter", () => { overPreview = true; });
$("previewPanel").addEventListener("mouseleave", () => { overPreview = false; });
let lastWheel = 0;
$("stage").addEventListener("wheel", (e) => {
  if (!(e.ctrlKey || e.metaKey)) return;
  e.preventDefault();
  const now = Date.now();
  if (now - lastWheel < 70) return;
  lastWheel = now;
  stepZoom(e.deltaY < 0 ? 1 : -1);
}, { passive: false });
document.addEventListener("keydown", (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (mod && overPreview && !e.altKey) {
    if (e.key === "+" || e.key === "=") { e.preventDefault(); stepZoom(1); return; }
    if (e.key === "-" || e.key === "_") { e.preventDefault(); stepZoom(-1); return; }
    if (e.key === "0") { e.preventDefault(); stepZoom(0); return; }
  }
  if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); if (!readOnly) publishProject(); }
  if (mod && e.key === "Enter") { e.preventDefault(); runNow(); }
  if (e.key === "Escape") {
    $("previewPanel").classList.remove("pseudo-full");
    closeDashboard();
    closeFileShare();
  }
});

$("fsBtn").addEventListener("click", () => {
  const p = $("previewPanel");
  if (document.fullscreenElement) { document.exitFullscreen(); return; }
  if (p.classList.contains("pseudo-full")) { p.classList.remove("pseudo-full"); return; }
  if (p.requestFullscreen) p.requestFullscreen().catch(() => p.classList.add("pseudo-full"));
  else p.classList.add("pseudo-full");
});

// messages coming from the sandboxed preview frame
window.addEventListener("message", (e) => {
  if (e.source !== $("preview").contentWindow) return;
  const d = e.data;
  if (!d || d.__cs !== 1) return;
  if (d.type === "console") addLog(d.level, String(d.text).slice(0, 2000));
  else if (d.type === "zoom") stepZoom(d.dir);
  else if (d.type === "nav") {
    const f = findByHref(String(d.href));
    if (f && isHtml(f.name)) { previewPage = f.name; renderPageSelect(); updatePreview(); }
    else addLog("warn", `Link target not found in project: ${d.href}`);
  }
});

/* =====================================================================
   Read-only / edit mode
   ===================================================================== */
function setReadOnlyMode(on) {
  readOnly = on;
  document.body.classList.toggle("readonly", on);
  const published = Boolean(projectId);
  $("modeBadge").textContent = on ? (published ? "Mentor review · Read only" : sharedRaw ? "Shared file · Read only" : "Read only") : (projectId ? "Editing published project" : "Your workspace");
  $("modeBadge").classList.toggle("readonly-note", on);
  $("editorMode").textContent = on ? "Read only" : "Editable";
  $("shareBtn").classList.toggle("hidden", on);
  $("resetBtn").classList.toggle("hidden", on);
  $("runBtn").textContent = "▶ Run";
  $("editBtn").classList.toggle("hidden", !(on && projectId && editToken));
  titleInput.readOnly = on;
  $("shareLabel").textContent = projectId ? "Update & Share" : "Publish & Share";
  if (view && active) { states.clear(); showFile(active, true); }
}

/* =====================================================================
   Load / publish
   ===================================================================== */
async function loadSharedProject(id) {
  if (!supabase) {
    setMessage("Supabase is not configured. Add your project URL and anon key in config.js.");
    setSaveStatus("Setup required");
    return;
  }
  setMessage("Loading project…");
  const { data, error } = await supabase.rpc("get_project", { p_share_id: id, p_edit_token: editToken || null });
  const row = Array.isArray(data) ? data[0] : data;
  if (error || !row) {
    setMessage(error ? friendlyError(error) : "Project not found, unpublished, or unavailable. Check the link.");
    setSaveStatus("Not found");
    return;
  }
  const loaded = Array.isArray(row.files)
    ? row.files.filter((f) => f && NAME_RE.test(String(f.name)) && typeof f.content === "string")
    : [];
  titleInput.value = row.title || "Untitled project";
  document.title = `${titleInput.value} — CodeShare IDE`;
  isPublished = Boolean(row.published);
  setFiles(loaded.length ? loaded : starterFiles());
  dirty = false;
  setSaveStatus(isPublished ? "Published project" : "Unpublished (only you can see it)");
  setMessage(readOnly
    ? "You are viewing a shared project. The code is read-only; the preview is runnable."
    : "Your project is open for editing. Press Update & Share (Ctrl+S) to save changes online.");
}

async function publishProject() {
  if (readOnly) return;
  if (!supabase) {
    alert("Online sharing needs Supabase setup first. Open README.md and follow the setup steps.");
    return;
  }
  if (view && getFile(active)) getFile(active).content = view.state.doc.toString();
  const title = titleInput.value.trim() || "Untitled project";
  if (totalSize() > MAX_TOTAL) { alert("The project is too large to publish (about 11 MB limit). Remove some files or use smaller images."); return; }
  setSaveStatus("Publishing…");
  $("shareBtn").disabled = true;
  const token = editToken || (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, "");
  const { data, error } = await supabase.rpc("save_project", {
    p_share_id: projectId,
    p_edit_token: token,
    p_title: title,
    p_files: files.map(({ name, content }) => ({ name, content }))
  });
  $("shareBtn").disabled = false;
  if (error) {
    console.error(error);
    setSaveStatus("Publish failed");
    alert("Publish failed: " + friendlyError(error));
    return;
  }
  projectId = data;
  editToken = token;
  rememberProject(projectId, token, title);
  store.del(DRAFT_KEY);
  isPublished = true;
  dirty = false;
  setSaveStatus("All changes published");
  document.title = `${title} — CodeShare IDE`;
  $("shareLabel").textContent = "Update & Share";
  const url = `${location.origin}${location.pathname}?p=${projectId}`;
  $("shareUrl").value = url;
  $("whatsappLink").href = `https://wa.me/?text=${encodeURIComponent("Please review my HTML, CSS and JavaScript project: " + url)}`;
  $("sharePanel").classList.remove("hidden");
  $("modeBadge").textContent = "Editing published project";
  history.replaceState({}, "", `${location.pathname}?p=${projectId}&edit=1`);
  setMessage("Project published. Share the review link with your mentor.");
}
$("shareBtn").addEventListener("click", publishProject);
$("closeShare").addEventListener("click", () => $("sharePanel").classList.add("hidden"));
$("copyLinkBtn").addEventListener("click", async () => {
  const ok = await copyText($("shareUrl").value);
  $("copyLinkBtn").textContent = ok ? "Copied!" : "Copy failed";
  setTimeout(() => { $("copyLinkBtn").textContent = "Copy link"; }, 1800);
});
titleInput.addEventListener("input", () => { if (!readOnly) markDirty(); });

$("copyBtn").addEventListener("click", async () => {
  if (view && getFile(active)) getFile(active).content = view.state.doc.toString();
  const textFiles = files.filter((f) => !isImage(f.name));
  const bundle = textFiles.map((f) => `/* ===== ${f.name} ===== */\n${f.content}`).join("\n\n");
  setMessage((await copyText(bundle)) ? `All ${textFiles.length} text files copied.` : "Clipboard access unavailable in this browser.");
});
$("resetBtn").addEventListener("click", () => {
  if (!confirm("Reset ALL files to the starter example? Your current files will be replaced.")) return;
  setFiles(starterFiles());
  titleInput.value = projectId ? titleInput.value : "My first project";
  if (!projectId) store.del(DRAFT_KEY);
  markDirty();
  setMessage("Editors reset to the starter example.");
});
$("newBtn").addEventListener("click", () => {
  if (dirty && !readOnly && !confirm("You have unsaved changes. Start a new project anyway?")) return;
  dirty = false;
  store.del(DRAFT_KEY);
  location.href = location.pathname;
});
$("editBtn").addEventListener("click", () => {
  if (projectId) location.href = `${location.pathname}?p=${projectId}&edit=1`;
});

/* =====================================================================
   My Projects (check · edit · delete)
   ===================================================================== */
function closeDashboard() { $("dashModal").classList.add("hidden"); }
$("myBtn").addEventListener("click", openDashboard);
$("dashClose").addEventListener("click", closeDashboard);
$("dashModal").addEventListener("mousedown", (e) => { if (e.target === $("dashModal")) closeDashboard(); });

function dashMsg(text) {
  const list = $("dashList");
  list.textContent = "";
  list.append(el("div", "dash-msg", text));
}
async function openDashboard() {
  $("dashModal").classList.remove("hidden");
  dashMsg("Loading…");
  const reg = readRegistry();
  const ids = Object.keys(reg);
  if (!ids.length) { dashMsg("No projects have been published from this browser yet. Press “Publish & Share” to save your first project."); return; }
  if (!supabase) { dashMsg("Supabase is not configured. Add your keys in config.js (see README.md)."); return; }
  const { data, error } = await supabase.rpc("list_my_projects", { p_items: ids.map((id) => ({ id, token: reg[id].token })) });
  if (error) { dashMsg(friendlyError(error)); return; }
  renderDashboard(data || [], reg);
}
function renderDashboard(rows, reg) {
  const list = $("dashList");
  list.textContent = "";
  const found = new Set(rows.map((r) => r.share_id));
  const mkBtn = (label, cls, fn) => {
    const b = el("button", "btn " + cls, label);
    b.addEventListener("click", fn);
    return b;
  };
  const reviewUrl = (id) => `${location.origin}${location.pathname}?p=${id}`;

  rows.forEach((r) => {
    const item = el("div", "proj-item");
    const main = el("div", "proj-main");
    const t = el("div", "proj-title", r.title);
    t.append(el("span", "badge " + (r.published ? "badge-live" : "badge-off"), r.published ? "Published" : "Unpublished"));
    if (r.share_id === projectId) t.append(el("span", "badge badge-live", "Open now"));
    main.append(t, el("div", "proj-meta", `${r.file_count} file(s) · updated ${new Date(r.updated_at).toLocaleString()}`));
    const act = el("div", "proj-actions");
    act.append(
      mkBtn("✎ Open & edit", "btn-primary", () => {
        if (dirty && !readOnly && r.share_id !== projectId && !confirm("You have unsaved changes. Leave this project?")) return;
        dirty = false;
        location.href = `${location.pathname}?p=${r.share_id}&edit=1`;
      }),
      mkBtn("Review link", "btn-quiet", async (e) => {
        const ok = await copyText(reviewUrl(r.share_id));
        e.target.textContent = ok ? "Copied!" : "Copy failed";
        setTimeout(() => { e.target.textContent = "Review link"; }, 1500);
      }),
      mkBtn("WhatsApp", "btn-quiet", () => {
        window.open(`https://wa.me/?text=${encodeURIComponent("Please review my project: " + reviewUrl(r.share_id))}`, "_blank", "noopener");
      }),
      mkBtn(r.published ? "Unpublish" : "Publish", "btn-quiet", async () => {
        const { data: ok, error } = await supabase.rpc("set_published", { p_share_id: r.share_id, p_edit_token: reg[r.share_id].token, p_published: !r.published });
        if (error || !ok) { alert("Could not change status: " + (error ? friendlyError(error) : "permission denied")); return; }
        if (r.share_id === projectId) { isPublished = !r.published; setSaveStatus(isPublished ? "All changes published" : "Unpublished (only you can see it)"); }
        openDashboard();
      }),
      mkBtn("Private edit link", "btn-quiet", async (e) => {
        if (!confirm("This link lets anyone who has it EDIT or DELETE the project. Copy it only to back it up or to open the project on another device of yours. Continue?")) return;
        const ok = await copyText(`${reviewUrl(r.share_id)}&edit=1#key=${reg[r.share_id].token}`);
        e.target.textContent = ok ? "Copied!" : "Copy failed";
        setTimeout(() => { e.target.textContent = "Private edit link"; }, 1500);
      }),
      mkBtn("🗑 Delete", "btn-danger", async () => {
        if (!confirm(`Delete “${r.title}” permanently?\nThe review link will stop working. This cannot be undone.`)) return;
        const { data: ok, error } = await supabase.rpc("delete_project", { p_share_id: r.share_id, p_edit_token: reg[r.share_id].token });
        if (error || !ok) { alert("Could not delete: " + (error ? friendlyError(error) : "permission denied or already deleted")); return; }
        forgetProject(r.share_id);
        if (r.share_id === projectId) { dirty = false; location.href = location.pathname; return; }
        openDashboard();
      })
    );
    item.append(main, act);
    list.append(item);
  });

  Object.keys(reg).filter((id) => !found.has(id)).forEach((id) => {
    const item = el("div", "proj-item");
    const main = el("div", "proj-main");
    const t = el("div", "proj-title", reg[id].title || "Untitled project");
    t.append(el("span", "badge badge-miss", "Not found on server"));
    main.append(t, el("div", "proj-meta", "It may have been deleted, or the edit key no longer matches."));
    const act = el("div", "proj-actions");
    const b = el("button", "btn btn-quiet", "Remove from list");
    b.addEventListener("click", () => { forgetProject(id); openDashboard(); });
    act.append(b);
    item.append(main, act);
    list.append(item);
  });
  if (!list.children.length) dashMsg("No projects found.");
}
$("importBtn").addEventListener("click", () => {
  const raw = $("importInput").value.trim();
  try {
    const u = new URL(raw);
    const id = u.searchParams.get("p");
    const key = new URLSearchParams(u.hash.replace(/^#/, "")).get("key");
    if (!id || !UUID_RE.test(id) || !key || key.length < 20) throw new Error("bad");
    rememberProject(id, key, "Imported project");
    $("importInput").value = "";
    openDashboard();
  } catch {
    alert("This is not a valid private edit link. It should look like …/?p=…&edit=1#key=…");
  }
});

/* =====================================================================
   Start
   ===================================================================== */
applyEditorPrefs();
layoutPreview();


/* =====================================================================
   File links: share only the files you choose
   ===================================================================== */
function closeFileShare() { $("fsModal").classList.add("hidden"); }
$("fsClose").addEventListener("click", closeFileShare);
$("fsModal").addEventListener("mousedown", (e) => { if (e.target === $("fsModal")) closeFileShare(); });
$("shareFilesBtn").addEventListener("click", openFileShare);

// files that an html/css file needs (css, js, images …), followed transitively
function allDeps(name) {
  const out = new Set();
  const walk = (n) => {
    const f = getFile(n);
    if (!f || !(isHtml(n) || isCss(n))) return;
    const re = /(?:href|src|poster)\s*=\s*["']([^"']+)["']|url\(\s*["']?([^"')]+)["']?\s*\)/gi;
    let m;
    while ((m = re.exec(f.content))) {
      const t = findByHref(String(m[1] || m[2]).trim());
      if (t && t.name !== name && !isHtml(t.name) && !out.has(t.name)) { out.add(t.name); walk(t.name); }
    }
  };
  walk(name);
  return out;
}
function fsInputs() { return [...$("fsFiles").querySelectorAll("input")]; }
function renderFsFiles(preselect) {
  const box = $("fsFiles");
  box.textContent = "";
  sortedFiles().forEach((f) => {
    const lab = el("label", "fs-item");
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.value = f.name;
    cb.checked = preselect.has(f.name);
    const [cls, label] = iconFor(f.name);
    lab.append(cb, el("span", "file-icon " + cls, label), el("span", "fname", f.name));
    cb.addEventListener("change", () => {
      if (!cb.checked || !(isHtml(f.name) || isCss(f.name))) return;
      const deps = allDeps(f.name);
      fsInputs().forEach((i) => { if (deps.has(i.value)) i.checked = true; });
    });
    box.append(lab);
  });
}
async function openFileShare() {
  if (readOnly) return;
  if (!supabase) { alert("Online sharing needs Supabase setup first. Open README.md."); return; }
  if (!projectId || !editToken) {
    if (!confirm("A file link needs the project to be saved online first. Publish it now?")) return;
    await publishProject();
  } else if (dirty && confirm("You have unsaved changes. Publish them first so the link shows the latest files?")) {
    await publishProject();
  }
  if (!projectId || !editToken) return;
  const pre = new Set();
  if (active && getFile(active)) { pre.add(active); allDeps(active).forEach((n) => pre.add(n)); }
  renderFsFiles(pre);
  $("fsModal").classList.remove("hidden");
  loadFileShares();
}
async function loadFileShares() {
  const list = $("fsList");
  list.textContent = "";
  list.append(el("div", "dash-msg", "Loading…"));
  const { data, error } = await supabase.rpc("list_file_shares", { p_project_id: projectId, p_edit_token: editToken });
  list.textContent = "";
  if (error) { list.append(el("div", "dash-msg", friendlyError(error))); return; }
  if (!data || !data.length) { list.append(el("div", "dash-msg", "No file links yet. Tick the files above and press “Create link”.")); return; }
  data.forEach((r) => {
    const url = `${location.origin}${location.pathname}?s=${r.share_id}`;
    const item = el("div", "proj-item");
    const main = el("div", "proj-main");
    main.append(el("div", "proj-title", (r.file_names || []).join(", ")),
      el("div", "proj-meta", `Created ${new Date(r.created_at).toLocaleString()} · shows only these files`));
    const act = el("div", "proj-actions");
    const mk = (label, cls, fn) => { const b = el("button", "btn " + cls, label); b.addEventListener("click", fn); return b; };
    act.append(
      mk("Copy link", "btn-primary", async (e) => {
        const ok = await copyText(url);
        e.target.textContent = ok ? "Copied!" : "Copy failed";
        setTimeout(() => { e.target.textContent = "Copy link"; }, 1500);
      }),
      mk("WhatsApp", "btn-quiet", () => window.open(`https://wa.me/?text=${encodeURIComponent("Please review: " + url)}`, "_blank", "noopener")),
      mk("🗑 Stop sharing", "btn-danger", async () => {
        if (!confirm("Stop sharing? This link will stop working immediately.")) return;
        const { data: ok, error: err } = await supabase.rpc("delete_file_share", { p_share_id: r.share_id, p_edit_token: editToken });
        if (err || !ok) { alert("Could not delete: " + (err ? friendlyError(err) : "permission denied")); return; }
        loadFileShares();
      })
    );
    item.append(main, act);
    list.append(item);
  });
}
$("fsCreate").addEventListener("click", async () => {
  const names = fsInputs().filter((i) => i.checked).map((i) => i.value);
  if (!names.length) { alert("Tick at least one file to share."); return; }
  const btn = $("fsCreate");
  btn.disabled = true;
  const { error } = await supabase.rpc("create_file_share", { p_project_id: projectId, p_edit_token: editToken, p_file_names: names });
  btn.disabled = false;
  if (error) { alert("Could not create the link: " + friendlyError(error)); return; }
  loadFileShares();
});

async function loadSharedFiles(id) {
  if (!supabase) {
    setMessage("Supabase is not configured. Add your project URL and anon key in config.js.");
    setSaveStatus("Setup required");
    return;
  }
  setMessage("Loading shared file…");
  const { data, error } = await supabase.rpc("get_shared_files", { p_share_id: id });
  const row = Array.isArray(data) ? data[0] : data;
  const loaded = row && Array.isArray(row.files)
    ? row.files.filter((f) => f && NAME_RE.test(String(f.name)) && typeof f.content === "string")
    : [];
  if (error || !row || !loaded.length) {
    setMessage(error ? friendlyError(error) : "This link is not available. It may have been stopped by the owner.");
    setSaveStatus("Not found");
    return;
  }
  titleInput.value = row.title || "Shared files";
  document.title = `${titleInput.value} — CodeShare IDE`;
  setFiles(loaded);
  dirty = false;
  setSaveStatus("Shared file link");
  setMessage(`You can only see the ${loaded.length === 1 ? "file" : loaded.length + " files"} the owner shared. The code is read-only; the preview is runnable.`);
}

if (sharedRaw) {
  setReadOnlyMode(true);
  setFiles([{ name: "index.html", content: "<!-- Loading… -->" }]);
  dirty = false;
  if (!sharedId) {
    setMessage("This file link is not valid. Check that the full link was copied.");
    setSaveStatus("Not found");
  } else {
    loadSharedFiles(sharedId);
  }
} else if (requested) {
  setReadOnlyMode(readOnly);
  setFiles([{ name: "index.html", content: "<!-- Loading project… -->" }]);
  dirty = false;
  if (!projectId) {
    setMessage("This project link is not valid. Check that the full link was copied.");
    setSaveStatus("Not found");
  } else {
    loadSharedProject(projectId);
  }
} else {
  setReadOnlyMode(false);
  let restored = false;
  try {
    const draft = JSON.parse(store.get(DRAFT_KEY) || "null");
    if (draft && Array.isArray(draft.files) && draft.files.length &&
        draft.files.every((f) => f && NAME_RE.test(String(f.name)) && typeof f.content === "string")) {
      titleInput.value = draft.title || "My first project";
      setFiles(draft.files);
      restored = true;
    }
  } catch { /* ignore broken draft */ }
  if (!restored) setFiles(starterFiles());
  dirty = false;
  setSaveStatus("Not published");
  setMessage(restored
    ? "Your unpublished draft was restored from this browser."
    : (configured ? "Write your code, then Publish & Share." : "Local mode is ready. Configure Supabase to enable online sharing."));
}
