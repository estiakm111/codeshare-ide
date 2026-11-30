import { EditorView, basicSetup } from "https://esm.sh/codemirror@6.0.1";
import { html } from "https://esm.sh/@codemirror/lang-html@6.2.0";
import { css } from "https://esm.sh/@codemirror/lang-css@6.2.1";
import { javascript } from "https://esm.sh/@codemirror/lang-javascript@6.2.2";
import { oneDark } from "https://esm.sh/@codemirror/theme-one-dark@6.1.2";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const requestedProject = params.get("p");
const configured = SUPABASE_URL.startsWith("https://") && !SUPABASE_URL.includes("YOUR_") && !SUPABASE_ANON_KEY.includes("YOUR_");
const supabase = configured ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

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
});`
};

let code = { ...starter };
let activeTab = "html";
let view = null;
let projectId = requestedProject;
let editToken = projectId ? localStorage.getItem(`codeshare-token-${projectId}`) : null;
let readOnly = Boolean(requestedProject && !(params.get("edit") === "1" && editToken));
let isPublished = false;

const modeBadge = $("modeBadge");
const editorMode = $("editorMode");
const saveStatus = $("saveStatus");
const titleInput = $("projectTitle");
const editorHost = $("editor");

function setMessage(message) { $("bottomMessage").textContent = message; }
function languageFor(tab) { return tab === "html" ? html() : tab === "css" ? css() : javascript(); }

function createEditor() {
  view = new EditorView({
    doc: code[activeTab],
    extensions: [
      basicSetup,
      oneDark,
      languageFor(activeTab),
      EditorView.updateListener.of((update) => {
        if (update.docChanged && !readOnly) {
          code[activeTab] = update.state.doc.toString();
          updatePreview();
          saveStatus.textContent = isPublished ? "Unsaved changes" : "Not published";
        }
      }),
      EditorView.editable.of(!readOnly),
      EditorView.lineWrapping
    ],
    parent: editorHost
  });
}
function switchTab(tab) {
  if (view) {
    code[activeTab] = view.state.doc.toString();
    view.destroy();
  }
  activeTab = tab;
  document.querySelectorAll(".tab").forEach(b => b.classList.toggle("active", b.dataset.tab === tab));
  createEditor();
  $("cursorInfo").textContent = `${tab.toUpperCase()} · ${readOnly ? "Read only" : "Ready"}`;
}
document.querySelectorAll(".tab").forEach(b => b.addEventListener("click", () => switchTab(b.dataset.tab)));

function updatePreview() {
  const htmlCode = code.html;
  const cssCode = code.css.replace(/<\/style/gi, "<\\/style");
  const jsCode = code.js.replace(/<\/script/gi, "<\\/script");
  const src = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${cssCode}</style></head><body>${htmlCode}<script>try{${jsCode}}catch(e){document.body.insertAdjacentHTML('beforeend','<pre style="color:#b91c1c;white-space:pre-wrap">JavaScript error: '+String(e).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]))+'</pre>')}<\/script></body></html>`;
  $("preview").srcdoc = src;
  $("previewSize").textContent = `${window.innerWidth < 850 ? "Mobile" : "Desktop"} preview`;
}
$("runBtn").addEventListener("click", () => { if(view) code[activeTab] = view.state.doc.toString(); updatePreview(); setMessage("Preview updated successfully."); });
$("refreshBtn").addEventListener("click", updatePreview);
$("projectTitle").addEventListener("input", () => { if(!readOnly) saveStatus.textContent = isPublished ? "Unsaved changes" : "Not published"; });

function setReadOnlyMode(on) {
  readOnly = on;
  document.body.classList.toggle("readonly", on);
  modeBadge.textContent = on ? "Mentor review · Read only" : "Your workspace";
  modeBadge.classList.toggle("readonly-note", on);
  editorMode.textContent = on ? "Read only" : "Editable";
  $("shareBtn").classList.toggle("hidden", on);
  $("resetBtn").classList.toggle("hidden", on);
  $("copyBtn").classList.toggle("hidden", on);
  $("runBtn").textContent = "▶ Run";
  if(view) { view.destroy(); view = null; createEditor(); }
}

async function loadSharedProject(id) {
  if (!supabase) {
    setMessage("Supabase is not configured. Add your project URL and anon key in config.js.");
    $("saveStatus").textContent = "Setup required";
    setReadOnlyMode(true);
    return;
  }
  setReadOnlyMode(readOnly);
  setMessage("Loading shared project…");
  const { data, error } = await supabase.from("projects").select("title,html,css,js").eq("share_id", id).eq("published", true).maybeSingle();
  if(error || !data) {
    setMessage("Project not found, unpublished, or unavailable. Check the link and database setup.");
    $("saveStatus").textContent = "Not found";
    setReadOnlyMode(true);
    return;
  }
  titleInput.value = data.title;
  code = { html: data.html, css: data.css, js: data.js };
  isPublished = true;
  saveStatus.textContent = "Published project";
  setReadOnlyMode(readOnly);
  switchTab("html");
  updatePreview();
  setMessage(readOnly ? "You are viewing a shared project. The code is read-only; preview is runnable." : "Your project is open for editing. Publish again to update the mentor link.");
}

async function publishProject() {
  if (!supabase) {
    alert("Online sharing needs Supabase setup first. Open README.md and follow the setup steps.");
    return;
  }
  code[activeTab] = view.state.doc.toString();
  const title = titleInput.value.trim() || "Untitled project";
  saveStatus.textContent = "Publishing…";
  const token = editToken || crypto.randomUUID();
  const { data, error } = await supabase.rpc("save_project", {
    p_share_id: projectId,
    p_edit_token: token,
    p_title: title,
    p_html: code.html,
    p_css: code.css,
    p_js: code.js
  });
  if(error) {
    console.error(error);
    saveStatus.textContent = "Publish failed";
    alert("Publish failed: " + error.message + "\n\nCheck README.md and Supabase SQL setup.");
    return;
  }
  projectId = data;
  editToken = token;
  localStorage.setItem(`codeshare-token-${projectId}`, token);
  isPublished = true;
  saveStatus.textContent = "All changes published";
  const url = `${location.origin}${location.pathname}?p=${projectId}`;
  $("shareUrl").value = url;
  $("whatsappLink").href = `https://wa.me/?text=${encodeURIComponent("Please review my HTML, CSS and JavaScript project: " + url)}`;
  $("sharePanel").classList.remove("hidden");
  history.replaceState({}, "", `?p=${projectId}&edit=1`);
  setMessage("Project published. Share the review link with your mentor.");
}
$("shareBtn").addEventListener("click", publishProject);
$("closeShare").addEventListener("click", () => $("sharePanel").classList.add("hidden"));
$("copyLinkBtn").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText($("shareUrl").value); $("copyLinkBtn").textContent = "Copied!"; }
  catch { $("shareUrl").select(); document.execCommand("copy"); $("copyLinkBtn").textContent = "Copied!"; }
});
$("copyBtn").addEventListener("click", async () => {
  code[activeTab] = view.state.doc.toString();
  const bundle = `<!-- index.html -->\n${code.html}\n\n/* style.css */\n${code.css}\n\n// script.js\n${code.js}`;
  try { await navigator.clipboard.writeText(bundle); setMessage("All three code sections copied."); }
  catch { setMessage("Clipboard access unavailable in this browser."); }
});
$("resetBtn").addEventListener("click", () => {
  if(!confirm("Reset all three editors to the starter example?")) return;
  code = { ...starter }; switchTab("html"); updatePreview(); saveStatus.textContent = "Not published"; isPublished = false;
});
window.addEventListener("resize", () => $("previewSize").textContent = `${window.innerWidth < 850 ? "Mobile" : "Desktop"} preview`);

if (requestedProject) {
  setReadOnlyMode(true);
  loadSharedProject(requestedProject);
} else {
  createEditor();
  updatePreview();
  setMessage(configured ? "Write your code, then Publish & Share." : "Local mode is ready. Configure Supabase to enable online sharing.");
}
