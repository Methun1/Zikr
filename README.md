# যিকির (Zikr) — home-screen app

A zikr counter that runs from your iPhone home screen: full screen, its own icon, works offline.
Your zikr list and counts stay in the "Zikr list" Google Sheet.

## Files

| File | What it is |
|---|---|
| index.html | The app |
| manifest.webmanifest, sw.js | Make it installable and let it work offline |
| amiri.woff2 | Arabic font (SIL Open Font License) |
| icon-180.png, icon-192.png, icon-512.png | App icons |
| ZikrSync.gs | Small Google Apps Script that lets the app read and save to your sheet |

## 1. Make the sync script (once)

1. Go to script.google.com → **New project** → name it **Zikr Sync**.
2. Replace the code with **ZikrSync.gs** and save.
3. Choose **setup** in the function list → **Run** → allow access.
   The Execution log shows **Your private key**. Copy it.
4. **Deploy → New deployment → Web app**: Execute as **Me**, Who has access **Anyone** → **Deploy**.
   Copy the **Web app URL** (ends in `/exec`).

"Anyone" is needed because the app runs outside Google. Without your key the script answers
nothing and changes nothing. If the key ever leaks, run **newKey** and connect the app again.

## 2. Put the app on GitHub Pages (once)

1. On github.com, **New repository** → name it `zikr` → **Public** → Create.
2. **Add file → Upload files** → drag in all files from this folder except ZikrSync.gs and README.md → **Commit**.
3. **Settings → Pages** → Source: **Deploy from a branch**, Branch: **main**, folder **/ (root)** → Save.
4. After a minute the app is at `https://<your-github-name>.github.io/zikr/`.

## 3. Install on the iPhone

1. Open that address in **Safari** → **Share → Add to Home Screen** → Add.
2. Open the app from the home screen → paste the **sync address** and **private key** → **Connect**.

## Updating later

Upload the changed file to the repository. The app picks up the new version the next time it
opens with internet.
