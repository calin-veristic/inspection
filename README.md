# RigCheck — API RP 4G field inspections (proof of concept)

An offline-first web app for mast and substructure inspections. Open it once with signal and it
keeps working with none: the checklist, rig list, photos and drafts all live on the device.

## What it does

- **Pick a rig, and the inspection fills itself in.** Rig specs, serial numbers and load ratings
  come in automatically. Items that were N/A on the rig's last inspection start as N/A. Items that
  can't apply to the rig's type (for example, telescoping-mast items on a cantilever mast) start
  as N/A too. Every auto-filled item is tagged **auto N/A** so the inspector can see and change it.
- **Last inspection carried forward.** Items rated U, M or X last time show a `last: X3` tag.
  Findings left open last time appear on the Findings tab to verify (repaired or still damaged).
- **Large tap targets for gloves:** OK · N/A · U · M · X (then X1–X4 priority). "Mark remaining OK"
  for each section, a **Next unrated** button, and filters for *To do* and *Issues*.
- **Notes and photos on any item.** Photos are taken with the camera, shrunk to about 1600 px,
  and stored on the device.
- **Findings** use your damage list (Beam → Bent flange, etc.), with quick location chips
  (DS, ODS, Upper section, Bay …), damage and repair photos, and Damaged/Repaired status.
  "Log as finding" on any X item fills the finding in for you.
- **Review** shows the overall result (Fit for service / with conditions / Not fit), the next due
  date, what's left to do, and an on-screen signature.
- **Report and certificate:** a printable report in your report layout, with the real photos, plus
  the landscape certificate. Print it, or save it as a PDF from the print dialog.
- **Excel export** in the same sheet and column layout as your master workbook (Inspections,
  Mast Inspection, Substructure Inspection, Findings), ready to paste in.
- **Backup file** (.json with photos) to move an inspection to another device or the office;
  import it from the home screen.
- **Coming due** list on the home screen, from each rig's last Cat III + 24 months.
- **Sunlight mode** (high-contrast light theme) for outdoor use.

- **Inspection records:** a searchable, sortable table of every inspection in the workbook plus
  the ones done in the app. Filter by contractor, type, status and year, export it to CSV, and tap
  any row to reprint its report and certificate.
- **Customer portal:** customers sign in and see only their own rigs, due dates and records, and
  can print their reports and certificates (see *Sign-in, customer portal and data security*).

## Sign-in, customer portal and data security

There are two kinds of login:

| Role | What they get |
|---|---|
| **admin** | The full field app: new inspections, every rig, every record |
| **customer** | A read-only **customer portal**: only *their* rigs and inspections, shown as a **List**, a **Board** (kanban by status) or a **Timeline** (what's due each month). Filter by status (overdue, due in 90 days, in progress, current), rig series and year; print reports and certificates. They can't start inspections or see any other contractor |

GitHub Pages only serves files, with no server to check a password, so the protection comes from
encryption rather than from the login screen:

- Each login has its **own encrypted file** in `data/u/`, holding only the data that login may
  see. Cactus's file contains only Cactus rigs and records, so other customers' data isn't in
  it.
- The file name is a hash of the username, and the file is encrypted (AES-256) with a key from
  `username:password` (PBKDF2, 310,000 rounds). One customer can't open another's file, even by
  downloading it directly.
- Passwords are **not stored anywhere** in the repository. A wrong password or unknown user gets
  the same "Wrong username or password" message.
- "Keep me signed in" saves a locked key on that device, so the app opens offline. **Sign out**
  (lock icon) removes it.

### Adding a customer or changing a password

1. Copy `tools/users.example.json` to `tools/users.json` (git ignores this file, so it never
   gets uploaded).
2. Add a line for each login. `contractor` must match the contractor name in the workbook exactly
   (e.g. `Expand Drilling Company`).
3. Rebuild the files (see *Refreshing the data* below), upload the new `data/u/` folder, and bump
   `VERSION` in `sw.js`.

Removing a line from `users.json` and rebuilding switches that login off. Changing a password
signs that login out on every device the next time it's online.

> This is fine for a proof of concept and for sharing finished reports. For a production portal,
> with password resets, per-person accounts, audit logs and instant revocation, move to a hosted
> sign-in (Microsoft Entra, Auth0 or Cloudflare Access) and a small backend.

## Put it on GitHub Pages

1. Create a new repository on GitHub (it can be private if your plan supports private Pages).
2. Upload everything in this folder to the repository root, or push it with git:
   ```bash
   git init && git add . && git commit -m "RigCheck proof of concept"
   git branch -M main
   git remote add origin https://github.com/<you>/rigcheck.git
   git push -u origin main
   ```
3. In the repository, go to **Settings → Pages**, set **Source** to *Deploy from a branch*, choose
   `main` and `/ (root)`, and save.
4. After a minute the app is live at `https://<you>.github.io/rigcheck/`. Open it on the tablet or
   phone with signal **once**. It caches itself, and from then on it works offline.
5. Optional: choose **Install** / **Add to Home Screen** to get an app icon and a full-screen app.

> GitHub Pages serves over HTTPS, which offline caching, the camera and GPS all need. To test
> locally, run `python3 -m http.server 8000` in this folder and open http://localhost:8000.

## Make it yours

| What | Where |
|---|---|
| Company name, tagline, contact line, inspection interval | `js/config.js` |
| Logo | `assets/logo-full.png` (light backgrounds, report, certificate), `assets/logo-white.png` (white-text version for dark screens), `assets/favicon.png` and `icons/*.png` (app icons, made from the logo) |
| Colours | the `:root` block at the top of `css/app.css` (Veristic orange `#F78322` + purple `#4A3494`) |
| Rig series and default sections | `Series` / `Modifier` columns in the Rigs tab; defaults in `tools/preset_table.json` → `python3 tools/build_presets.py build/ js/presets.js` |
| AppSheet link | `apps-script/` (see `apps-script/SETUP.md`), then **Settings** in the app |
| Rigs, checklist, damage types, history, records | `data/u/*.enc`. Rebuild from the workbook (below) |
| Logins | `tools/users.json` (never uploaded), then rebuild |

**After changing any file, bump `VERSION` in `sw.js`** so devices pick up the new version. The
app shows "Update ready" and loads it the next time it's opened.

### Refreshing the data from the workbook

```bash
pip install openpyxl cryptography
python3 tools/build_data.py "API_RP_4G.xlsx" build/        # readable JSON, stays on your PC
python3 tools/encrypt_data.py build/ tools/users.json data/u/   # one encrypted file per login
```

Then upload the `data/u/` folder (and bump `VERSION` in `sw.js`). **Never upload the `build/`
folder or the workbook.** `.gitignore` already keeps them out of git.

This rebuilds the checklist (sections, groups, items) from the sheet headers, the rig list, each
rig's latest inspection (used for auto N/A, `last:` tags and carried-forward findings), the
damage list, and the inspection records table.

## Limits of the proof of concept

- Data stays on each device. Use the Excel export or backup file to bring it back to the office.
  A real version would sync to a shared database, such as SharePoint or a small API.
- The browser can clear site data if the device runs low on storage. The app asks the browser to
  keep it, but export or back up completed inspections.
- The rig list, history and records are a snapshot of the workbook at build time.
- Reprinted workbook reports load their photos from AppSheet's Drive folder once the Apps Script is connected and `APPSHEET_FOLDER_ID` is set; until then they show a placeholder.
- U is treated as *unable to inspect* and M as *monitor*.

## Files

```
index.html             app shell
css/app.css            styles (app + print report)
js/app.js              screens and interactions
js/model.js            auto-fill rules, scoring, result logic
js/report.js           printable report + certificate
js/io.js               photos, Excel export, backup/import
js/db.js               on-device storage (IndexedDB)
js/config.js           branding and settings
js/crypto.js           sign-in: finds and unlocks the login's data file
js/presets.js          rig series + default sections/items (generated)
js/markup.js           location-photo mark-up editor
js/appsheet.js         send to AppSheet + load past AppSheet photos
apps-script/           Code.gs (Google Apps Script bridge), SETUP.md
sw.js                  offline cache
data/u/*.enc           one encrypted data file per login
tools/                 build_data.py (workbook → JSON), encrypt_data.py (JSON → data/u/), users.example.json
vendor/xlsx.mini.min.js  SheetJS Community Edition (Apache 2.0) for Excel export
fonts/                 IBM Plex (SIL Open Font License)
```

## Getting new field inspections into the customer portal

Inspections done in the app live on the inspector's device. **Review → Send to AppSheet** writes
them (rows + photos) into the Google Sheet through the Apps Script — currently locked to the TEST copy.
To publish to the portal, download the sheet as .xlsx, rebuild the data files and upload `data/u/`.
