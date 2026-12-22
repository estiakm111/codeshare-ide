# CodeShare IDE — Live Code Review

HTML/CSS/JavaScript playground. You write code, publish it, and send a read-only review link to your mentor. The mentor sees the code and a live preview side by side.

**Developer:** Md. Estiak Ahmed Oyon

## Features
- **Code editor (CodeMirror 6):** Tab / Shift+Tab indent, auto-close brackets and tags, autocomplete, multi-cursor, Ctrl+F find & replace, Ctrl+/ comment, Alt+↑/↓ move line, code folding, bracket matching, undo history per file, font size A−/A+, word wrap toggle, line/column display.
- **Share only some files:** the 🔗 button in the FILES panel creates a separate link (`?s=…`) that shows only the files you tick. The server sends nothing else, so the other files cannot be read through that link. You can stop sharing any time (Stop sharing). The normal project link still shows everything.
- **Photos & images:** upload png / jpg / gif / webp / ico with ⬆ or drag & drop onto the FILES panel. Big photos are shrunk to 1600 px automatically. Use them as `<img src="photo.jpg">` or `background: url(photo.jpg)`; they are saved inside the project, so the mentor link shows them too.
- **Multiple files:** file explorer with **add, rename, duplicate, delete, upload from your computer, download as ZIP**. HTML files can link to your CSS/JS files (`<link href="style.css">`, `<script src="script.js">`) and to each other (`<a href="about.html">`).
- **Browser-like live preview:** zoom in/out (Firefox-style steps 25%–500%), reset (click the %), Ctrl + scroll / Ctrl + `+ − 0`, Fit, device sizes (iPhone, Pixel, iPad, laptop, desktop) with rotate, page selector, reload, Auto-run toggle, full screen, and a **Console** panel that shows `console.log` and JavaScript errors.
- **My Projects:** every project you publish from this browser is listed — open & edit, copy review link, WhatsApp, unpublish/publish, backup edit link, **delete**.
- Shortcuts: **Ctrl+S** publish/update, **Ctrl+Enter** run.
- Unpublished work is auto-saved as a draft in this browser.

## Where are my files stored?
- **Published projects:** in your Supabase database, table `projects`, column `files` (a list of `{name, content}`). They are only reachable through the secure functions created by `supabase-schema.sql`.
- **Edit keys + unpublished draft:** in this browser's localStorage.
- To edit/delete later: open the site → **My Projects**. To add or remove files of a project: open it with **Open & edit**, use the **FILES** panel, then press **Update & Share** (Ctrl+S).
- You can also see/delete rows manually in Supabase → Table Editor → `projects`.

## 1. Create the Supabase backend
1. Create a free project at https://supabase.com
2. Open **SQL Editor**, paste and run the complete `supabase-schema.sql`.
   **Already used the old version?** Run this new file again — old projects are migrated automatically.
3. Open **Project Settings → API** and copy the **Project URL** and **anon/public key**.

Never use the `service_role` key in this website.

## 2. Configure the app
Put the URL and anon key into `config.js`.

## 3. Developer photo
Save your photo as `assets/developer.jpg` (create the `assets` folder next to `index.html`). Until then, the initials “EO” are shown.

## 4. Run locally
```bash
npx serve .
```
(or VS Code Live Server). Do not open `index.html` by double-clicking.

## 5. Deploy (Vercel)
Push to GitHub, import the repo in Vercel, use the static-site defaults (no build command, output `.`).

## Backing up / using another device
In **My Projects → Private edit link** copies a link containing your edit key. Anyone with that link can edit or delete the project, so keep it private. On another device, open the link, or paste it into “Edit from another device”.

## Limits & safety
- Max 50 files per project, 500 KB per text file, 1.5 MB per image, about 11 MB per project. File names: letters, numbers, `.`, `-`, `_` (no folders).
- Anyone with the review link can view a published project. Do not publish passwords or secrets.
- Edit keys are stored hashed on the server. The project list can no longer be enumerated through the public API (the old version allowed this).
- Preview runs in a sandboxed iframe (scripts, forms, modals, popups allowed; no access to this site's storage).
- Internet is needed for CodeMirror, Supabase, JSZip and Google Fonts (CDN).

## Troubleshooting
- **“database is not updated”:** run the full `supabase-schema.sql` again.
- **Editor does not load:** check internet access and the browser console (modules load from esm.sh).
- **Project not found:** the link must contain the full `?p=…` id and the project must be published.
- **Old project looks unstyled:** old projects are converted to `index.html`, `style.css`, `script.js`; `style.css`/`script.js` are applied automatically if `index.html` does not link them.

## বাংলায় সংক্ষেপে
- পাবলিশ করা কোড Supabase-এর `projects` টেবিলে সেভ হয়। ওপরের **My Projects** বাটন থেকে চেক, এডিট, ডিলিট করা যায়।
- ফাইল যোগ/মুছতে বাঁদিকের **FILES** প্যানেল ব্যবহার করুন, তারপর **Update & Share** (Ctrl+S) চাপুন।
- আপনার ছবি `assets/developer.jpg` নামে রাখুন।
