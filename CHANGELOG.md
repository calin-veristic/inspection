# Changelog

## v12.2.0 — 2026-12-15

- **Continue in RigCheck**: an inspection started in AppSheet and still in progress can be finished in RigCheck (rig page → Continue, or the record's documents screen). Ratings, notes, findings and their photos come across; it keeps AppSheet's own row IDs, so when it's checked the same AppSheet rows are updated — no duplicates. Once continued, finish it in RigCheck only.
- Reads the rigs' crown column whether it's called "Crown Assembly" or "Crown Assembly Make and Model".

## v12.1.0 — 2026-12-15

- **Look up a rig** (Home → Look up a rig, or tap a rig name in Records): specs, next Cat III / Cat IV due, last inspections, and every inspection of that rig with its documents. Start an inspection from there.
- **Home button** at the left of the inspection tabs.
- **Resume popup** just says "Resume · date".
- **No more back-button loop** between Sync & debug and Settings (Settings → Home always goes home).
- **+ Finding** on the Mast / Substructure checklist is now its own big button beside the rating box.
- **Report and certificate are separate documents.** The documents screen has Both / Report / Certificate; each prints or saves with its own name. The report email on check now attaches two PDFs.
- **Email documents from Records** (✉ on each completed row, on the rig page and on the documents screen): pick recipients, subject, message, and report and/or certificate.
- **Fix: rig names and IDs with leading zeros** (e.g. rig 00101). Google Sheets turned them into numbers (101) when writing to AppSheet, so the rig couldn't be found by name. They're now stored as text, rewriting a row no longer strips zeros from other cells, and the app matches "00101" and "101" as the same rig. Server version 12.1 — update the script.

## v12.0.0 — 2026-12-15

**New sync system (rebuilt)**
- One server per environment (TEST / LIVE) is the single source of truth.
  - Every inspection is stored there with a version number.
  - Phones upload changes as they happen and download only what changed.
  - Works offline: changes queue on the phone and go out with the next signal.
- Out-of-date saves can't overwrite newer work. They're merged instead: nothing dropped, worst rating wins.
- In-progress inspections are visible to the whole team. One person edits at a time and others see it read-only.
  - **Take over** is available, behind a warning.
  - The lock is released when you leave the inspection or close the app, and lapses after 20 minutes if a phone dies.
- **Check & sign writes to AppSheet automatically**, from the server, no matter which phone signed. Failed writes retry every 10 minutes.
- The "Send to AppSheet" button is gone. Home lists anything that isn't in AppSheet yet.
- **Records are read live from the AppSheet sheet**, cached for offline use. New inspections show up for everyone.
- Tapping a record opens the inspection (with Documentation), not just the documents.
- TEST and LIVE keep separate data on each phone.

**Settings**
- App version, **Check for update**. Updates install automatically: anything waiting is sent first, then the app reloads.
- **Setup QR code**: one person shows it, others scan it in the app. It sets up both servers, with an optional PIN.
- **Export / import profile** (password optional), to move to another phone.
- **Email the report when checked**: a PDF of the report and certificate goes to the inspector's and reviewer's emails.
- **Sync & debug** screen: status, waiting changes, per-inspection versions, locks and AppSheet status, a log, **Copy debug log**, **Server log**, **Full resync**.
- The sync indicator in the top bar shows Synced / Syncing / Offline · n to send / Sync problem, plus the environment.

**Photos**
- In-app camera shows the report's 4:3 frame live. What's inside the frame is what goes in the report.
- Photos from the gallery or the phone camera get a framing step (drag and pinch), or you can keep the whole photo.
- The report never crops photos any more. The uncropped original stays on the phone.

**Sign-off**
- Signer email field (used for the report email).
- The signer name now starts from your own profile.

## v11 — 2026-12-15

**Going live**
- Settings has two AppSheet connections, TEST and LIVE, with a switch between them. The app asks you to confirm before switching to LIVE and before every live send. It also refuses to send if the script's mode doesn't match the app's.
- In LIVE mode, photos are written straight into the AppSheet folders (Findings_Images, Mast Inspection_Images, Substructure Inspection_Images), using AppSheet's own file naming.
- New `setupLive()` and `addSeriesColumns()` in Code.gs. SETUP.md has the go-live steps.

**Sign-off**
- Redesigned for both the inspector and the reviewer. Name, license, signature (saved, drawn or uploaded) and PE stamp are all entered right on the card.
- "Use saved signature" switches back from drawing to your saved one.
- "Save to my profile for next time" stores what you entered.
- Finish now shares for the engineer check automatically. A separate share button appears only if that share didn't go through, e.g. when offline.

**Documents**
- The "Report & certificate" button is now "Documentation".
- Saved PDFs are named: customer, rig, CAT type and ID, COI and certificate number.
- Reports scale to fit phone screens.
- The map sits under Location at the same column width, with coordinates under the county.
- Signature and stamp are bigger. The signature is fully opaque and the stamp slightly see-through. The stamp overlaps the signature, offset to one side, and both are placed and rotated slightly differently on each document.
- The new company address, phone number and website are used throughout.

**App**
- Vector logos are used everywhere.
- The settings cog has been redrawn so its inner circle is centred, and it now appears on every screen.
- Sign out has moved into Settings.
- Sections that are on can be switched off from the checklist.

## v10 — 2026-12-15

- **Vector logo.** The Veristic logo was traced to SVG (`assets/logo-full.svg`, `logo-white.svg`), so it's sharp
  on the certificate, report and app at any size.
- **Seal:** "VERISTIC MANUFACTURING" moved inside the inner ring, so it no longer touches the border.
- **Report without a certificate.** Review has a new Certificate choice: **Issue certificate** or **Report only**.
  Report only applies automatically while any X1 is open. A report-only report has no certificate page and no
  "next due" date; it says the inspection remains due and that the report is for the owner's records and
  repair planning.
- **Repairs:**
  - Tap any action/monitor item or finding on Review to **Mark repaired**, with an optional **repair photo**.
  - The same works from the checklist (an X item's **Mark repaired** button) and from the findings list
    (the Open/Repaired chip).
  - Repaired items stop counting against the result, so repairing every X1 makes the certificate available.
  - The report shows "Repaired (date)" on action items, and repair photos in the photo pages.
- **Where checked inspections go.** Home now shows only **In progress**, **Ready for check**, **Coming due**
  and **Records**. Checked inspections move to Records (status Complete); Records also lists "Ready for check".
- **Sync back:** when another engineer checks one of your inspections, your phone picks up the signed copy
  the next time Home opens online.

## v9 — 2026-12-14

### Profile, signatures and PE stamps
- **Settings → Profile** holds your name, PE license no., email, an uploaded **signature** image and an
  uploaded **PE stamp** image. A white background is made transparent automatically.
- Your name fills the inspector field on new inspections. When you finish, your signature, stamp and
  license go on the report and certificate. You can still draw a signature instead.
- The stamp is printed over the signature on the report sign-off page and on the certificate.

### Engineer check
- **Statuses:** In progress → **Ready for check** → **Checked**. Home has a "Ready for check" list.
- **Finish — ready for check** shares the inspection (JSON + photos) through the AppSheet script, so
  another engineer sees it on their Home screen. They open it and tap **Check & sign**, which adds their
  name, license, signature and stamp as *Checked & approved by* / *Engineer of record*.
- **Reopen for edits** removes the check, after a warning.

### Cat III / Cat IV
- Cat III is due every 2 years and Cat IV every 10 years. A Cat IV also counts as a Cat III.
- Next Cat IV due shows on the report, certificate, Home "Coming due" and the customer tracker when a
  Cat IV is on file; it's left out when there isn't one.

### Certificate seal
- New formal seal with a scalloped rim, fine tick ring, lettered bands (API RP 4G INSPECTION /
  VERISTIC MANUFACTURING), gold rules and the category in Roman numerals with the year.

### One-handed fixes
- Mark-up editor: **Save is now a big button at the bottom**.
- **Left-handed mode** (Settings) moves OK, Next, Save, + Finding and similar buttons to the left thumb.
- Checklist dock: after rating U, M or X, **OK is dimmed and a big "Next item" appears under it**.
  Tapping OK still rates OK and moves on.

### Inspections
- **Starting a rig that already has an inspection open asks:** Resume, Start new, or, with more than one
  open, **Merge**. When merging, issues win over OK, the more urgent X wins, OK wins over N/A, and
  findings, photos and notes are combined.
- Fixed: tapping the last carried-forward finding could hit the + Finding button instead. The button now
  steps aside while carried findings are being checked, and each one is tracked by its position in the list.
- Fixed: leaving a screen right after a tap could lose that last change.

### Location
- **Paste a Google Maps link** (short `maps.app.goo.gl` links included) or plain coordinates in Setup.
  Short links are resolved by the script.
- The county is looked up automatically when online.
- The report shows a small map zoomed out to county level, with a pin (© OpenStreetMap contributors).

### AppSheet
- **Checklist issue photos are sent** to the free "Pictures" columns of the comments section (mast 18b–d,
  sub 14.0/14.d/14.e), with a legend in that section's comments. All of them are uploaded. They're also in
  the report under **Checklist photos**, with the item name, rating and note.
- **ID safety:** IDs come from the secure random generator. Before the first send, the script checks
  every ID against the sheet and picks new ones for any that are already taken.
- Script additions: `idsExist`, `putIns`/`listIns`/`getIns` (engineer check), `place` (map links, county).
  This needs a new deployment version and one more "Allow"; see apps-script/SETUP.md.

## v8 — 2026-12-14 · One-handed field UX

### Findings: three taps
- A big orange **+ Finding** button sits on every inspection screen, in thumb reach.
- **What:** one tap picks component and damage together. The tiles are ordered by how often each came up
  in the 970 past AppSheet findings: Bent flange, Cracked weld, Rope burn, Bent plate, Bowed beam, and so on.
  "More…" shows the rest.
- **Where:** chips instead of typing: Mast/Substructure/… → section → side → member → level/bay. The app
  writes the location in the team's usual wording, e.g. "Mast upper section DS girt level 3". **The last
  spot is pre-selected**, so the next finding nearby takes even fewer taps. Extra detail is optional.
- **Photos:** two big buttons, Location (opens the marker) and Close-up, with Gallery as a fallback.
  Notes and status are tucked under "Notes & status".
- After saving: **Same damage, new spot** (for runs of rope burns or bent flanges), **Another finding**, or **Done**.
- Carried-forward findings: big **Fixed** / **Still there** buttons.

### Checklists: quick-rate dock
- A dock above the tab bar shows the current item with big buttons: **OK** (largest, on the right, under
  the thumb), N/A, U, M, X (X opens X1–X4). Tapping OK or N/A jumps to the next unrated item. The list
  opens and scrolls along with it.
- U, M or X rating: optional note, photo, and **Finding** buttons right in the dock.
- **Section all OK**, Back, Skip, and a hide button. Tap any item in the list to rate it in the dock.
- Switched-off sections are folded into one line at the bottom of the list ("4 sections switched off").

### Starting an inspection
- Home leads with **Start an inspection: Rig #**. Type the number and press go. In-progress inspections
  show first, each with its own **+ Finding** button.
- **Setup** is one compact rig card (series, specs, what was pre-filled) plus the two position choices.
  Type, date, inspector, GPS and nameplates are pre-filled and folded away. **GPS is captured
  automatically** when the inspection starts. Nameplate and drawing answers are copied from the rig's
  last inspection.

### New rig: type the number, that's it
- The series comes from the rig number (157 → D-series). Mast and substructure specs are filled in with the
  most common values of rigs in that series (loads, clear height, mast type, sheaves, manufacturers,
  substructure type and height), and you can still edit them.
- If the number is already on file, the app offers to inspect it instead.

### Fixes
- The Settings icon is now a proper cog, so it no longer looks like the sun (light/dark) icon.
- Messages appear at the top of the screen so they never cover buttons.
- The "To do" count updates as you rate.

## v7 — 2026-12-14

### Finding photos
- Each finding now has a **location photo** (wide shot) and a **damage photo** (close-up), plus a repair
  photo when repaired. All are optional, and each can be taken with the **camera** or picked from the **gallery**.
- The location photo opens a **mark-up editor**: circle, arrow or freehand, in red, yellow or white, with
  undo and clear. The original photo is kept, so marks can be edited later.
- Checklist photo buttons no longer force the camera, so phones offer camera or photo library.
- The printed report has a new **Finding photos** block: one row per finding, with the marked location
  beside the close-up. The photo log now holds checklist photos only.

### Rig types and default sections
- Rigs have a **Series** (A, B, C, D, E, BOSS, Conventional) and a **Modifier** (DMAX with pony, DMAX no pony,
  DMAX, DMAX sub only, CMAX). They're read from the new Series/Modifier columns in the Rigs tab. If the
  columns are blank, Cactus rig numbers decide: 136–139 A, 140–148 B, 149–155 C, 156–166 D, 167–172 E,
  400s BOSS. Everything else is Conventional.
- **Default sections per series**, as agreed and with the office for review:
  - **All Rocket series (A–E):** off by default are M6 deadline anchor on the mast, M11 telescoping
    locks, M12 tong counterweights, M13 misc sheaves, and S6–7 engine foundation.
  - **BOSS:** same as the Rocket series, except M12 tong counterweights stay on.
  - **Conventional:** everything on, except M11.
- **Items that were N/A on every past report for a series** now start as N/A on that series. That's 41–59
  items per Rocket series and none for Conventional.
- **Rocket rigs no longer carry N/A forward from the last inspection**, so old inconsistent entries don't
  stick. Conventional rigs still carry N/A forward from their own last inspection.
- **Setup → Sections:** a switch for every section. Off means its unrated items are recorded as N/A; on
  clears the N/A answers the app filled in. Items you rated yourself are never changed. Off sections
  show as "Switched off" in the checklist, with a **Switch on** button.
- **Changing a rig's series** in Setup re-applies that series' defaults and keeps your ratings.
  **Reset to defaults** appears once sections have been changed.
- Series is shown on the rig picker, in Setup, and in the customer portal filter (A-series, B-series,
  and so on). The old serial-number rules are gone.

### AppSheet link (TEST sheet only)
- New `apps-script/Code.gs`: a Google Apps Script bridge bound to **API RP 4G 02 - TEST**. It:
  - writes Inspections, Mast Inspection, Substructure Inspection and Findings, matched by ID, so
    sending again replaces rows instead of duplicating them, and findings deleted in the app are removed;
  - adds the rig to Rigs only if it's missing;
  - saves photos with AppSheet-style paths (`Findings_Images/<id>.Damage Location.<hhmmss>.jpg`).
- Safety:
  - In TEST mode the script refuses any sheet without "TEST" in its name, and always refuses the live
    sheet's ID.
  - Every request needs the access key.
  - The real AppSheet photo folder is read-only.
- **Review → Send to AppSheet (TEST)** appears for admin logins only. It confirms first, shows progress,
  and records when and where the inspection was sent.
- **Settings** (admin, ⚙ in the top bar) holds the script URL, access key and inspector email, plus a
  connection test. **Live is locked.**
- **Photos from past AppSheet inspections** load through the same script when a report shows them, and are
  cached on the device for offline use. Until the AppSheet folder is shared they show a placeholder.
  Customers can get photo access limited to their own inspections (optional token).
- Excel export Findings now match AppSheet: the Damage Location column holds the photo, and Notes holds
  the location text.

### Data
- `tools/build_data.py` reads Series/Modifier and keeps AppSheet photo paths for past findings and
  checklist photos.
- New `tools/build_presets.py` and `tools/preset_table.json` generate `js/presets.js`.
- `tools/encrypt_data.py` can carry AppSheet connection details inside a login's encrypted file (optional).
- Data rebuilt from the TEST sheet: 58 rigs and 90 records.

### Placeholders to fill later
- `APPSHEET_FOLDER_ID` (script property): AppSheet's real image folder. It waits for Charles to share
  the folder.
- Customer photo tokens: optional, see `apps-script/SETUP.md`.
