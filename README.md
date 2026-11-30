# CodeShare IDE — Live Code Review

A small online HTML/CSS/JavaScript playground. The author edits code, publishes it, and sends a read-only review URL to a mentor. The mentor sees code and a live preview side by side.

## Included
- CodeMirror 6 editor with HTML, CSS and JavaScript tabs
- Live preview in a sandboxed iframe
- Supabase cloud storage and shareable project URLs
- Mentor review links are read-only
- The author can update a project from the same browser using a private edit token saved in localStorage
- Responsive layout for desktop and mobile

## 1. Create the Supabase backend
1. Create a free project at https://supabase.com
2. In the Supabase dashboard, open **SQL Editor**.
3. Paste and run the complete contents of `supabase-schema.sql`.
4. Open **Project Settings → API**.
5. Copy the **Project URL** and the **anon/public key**.

Do not use the `service_role` key in this website.

## 2. Configure the app
Open `config.js` and replace:
- `YOUR_SUPABASE_PROJECT_URL`
- `YOUR_SUPABASE_ANON_PUBLIC_KEY`

with your own Supabase Project URL and anon/public key.

## 3. Run locally
Because this project uses JavaScript modules, open it through a local web server (not by double-clicking index.html).

If you have Node.js:
```bash
npx serve .
```
Then open the local URL shown in the terminal.

Alternatively, use the VS Code Live Server extension.

## 4. Deploy online
### Vercel
1. Upload this project to a GitHub repository.
2. Sign in at https://vercel.com and import the repository.
3. Use the default settings for a static site. No build command is needed; output directory is `.`.
4. Deploy.
5. Open your deployed website.

You can also use Netlify Drop for a quick static deployment, but keep `config.js` configured before uploading.

## 5. How to use
1. Open your deployed CodeShare site.
2. Edit HTML, CSS and JavaScript.
3. Press **Run** to refresh the preview.
4. Press **Publish & Share**.
5. Copy the generated URL or open WhatsApp directly.
6. Send the link to your mentor.
7. The mentor opens the link and sees code + output in read-only mode.

When you return to the same browser and open the main app (not the mentor link), your edit token is kept in localStorage for that project. Publish again to update the shared project.

## Important limitations and safety
- This is a first working version, not a multi-user collaborative editor. The mentor can view and run the shared code but cannot edit the author's saved copy.
- Anyone who has the share URL can view that published project. Do not publish passwords, API secrets, private keys, personal information, or confidential code.
- The edit token is kept in the author's browser localStorage. Clearing site data or changing browser/device can remove access to editing the existing project. Keep a backup of your code.
- The public anon key is designed to be used in browser apps when Row Level Security is correctly configured. Never expose a Supabase service-role key.
- The preview runs in a sandboxed iframe. It is intended for ordinary HTML/CSS/JavaScript learning projects; some browser capabilities are intentionally restricted.
- The preview executes JavaScript supplied by the project author. Only run code you trust.
- Internet access is needed for CodeMirror, Supabase and Google Fonts CDN resources.

## Troubleshooting
- **Publish button says setup required:** check `config.js` and make sure the Supabase URL and anon key are correct.
- **Publish fails:** confirm you ran all SQL from `supabase-schema.sql` in the correct Supabase project.
- **Project not found:** confirm the URL contains the full `?p=...` project ID and the project has been published.
- **Editor does not load:** check internet access and browser console; CodeMirror modules are loaded from esm.sh.


### Editing your previously published project
After publishing, the app keeps an author-only edit link in the same browser using `?p=PROJECT_ID&edit=1`. The ordinary share link sent to your mentor does not include this edit flag and remains read-only. Keep the same browser's site data intact to retain editing access.
