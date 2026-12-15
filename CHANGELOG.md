# Changelog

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
