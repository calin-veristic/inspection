# Setting up the RigCheck ⇄ AppSheet bridge (TEST sheet)

The bridge is a small Google Apps Script attached to the **TEST** copy of the AppSheet sheet
("API RP 4G 02 - TEST"). It never writes to the live sheet: in TEST mode it refuses any sheet whose
name doesn't contain "TEST", and always refuses the live sheet's ID.

## 1. Add the script (once, ~5 minutes)

1. Open **API RP 4G 02 - TEST** in Google Sheets.
2. **Extensions → Apps Script**. Delete what's in `Code.gs` and paste in the whole of `apps-script/Code.gs`.
3. Click the gear (**Project Settings**) → tick **Show "appsscript.json" manifest file**. Open
   `appsscript.json` and replace it with `apps-script/appsscript.json`.
4. Save (Ctrl/Cmd + S).
5. In the function list at the top choose **setup** → **Run**. Google asks for permission the first
   time: **Review permissions → your Veristic account → Allow**.
   - setup() creates the folder **RigCheck TEST photos** next to the TEST sheet, and an access key.
   - Open **Execution log**: copy the line `API_KEY (paste into RigCheck → Settings): …`.

## 2. Deploy it as a web app

1. **Deploy → New deployment → Select type: Web app**.
2. Description `RigCheck TEST`, **Execute as: Me**, **Who has access: Anyone**. (Anyone can reach the
   URL, but nothing works without the access key.)
3. **Deploy** → copy the **Web app URL** (ends in `/exec`).

## 3. Connect the app

In RigCheck (admin login): **⚙ Settings → AppSheet link**: paste the URL and the key, add your
AppSheet email (used for the Inspector column), **Save & test connection**. It should say
*Connected to API RP 4G 02 - TEST (TEST)*.

Then on any inspection: **Review → Send to AppSheet (TEST)**. Check the TEST sheet: new rows in
Inspections, Mast Inspection, Substructure Inspection and Findings. Photos land in the sub-folders of
*RigCheck TEST photos* (`Findings_Images`, `Mast Inspection_Images`, …), the same layout AppSheet uses.
Shared inspections for the engineer check live in `RigCheck_Inspections` and `RigCheck_Images` there too.
Sending the same inspection again replaces its rows (matched by ID); deleted findings are removed.

## Updating the script (after a RigCheck update)

When a new `Code.gs` comes with an update: paste it over the old one, save, then
**Deploy → Manage deployments → ✏️ (edit) → Version: New version → Deploy**. The URL stays the same.
v9 adds two permissions (reading map links and looking up the county), so Google asks you to
**Allow** once more — run any function (e.g. `setup`) from the editor to trigger that.

## 4. Past AppSheet photos (when the folder is shared)

AppSheet keeps photos in Charles's Drive under `appsheet/data/APIRP4GAttempt2-5640917/…`
(the folder that holds `Findings_Images`, `Mast Inspection_Images`, …). Once that folder is shared
with the account that deployed the script:

1. Open the folder in Drive and copy its ID from the address bar (`…/folders/<ID>`).
2. In the Apps Script editor run `setAppSheetFolder("<ID>")` (edit the line at the bottom, or run it
   from a scratch function).

The script only **reads** that folder. Reports of past inspections then show their real photos, and
each device keeps a copy for offline use (Settings shows the cache).

**Customer portal photos (optional):** run `addCustomerToken("Cactus Drilling")`, then add to that
login in `tools/users.json`: `"appsheet": {"url": "<…/exec>", "photoToken": "<token>"}` and rebuild
the data files. That token can only load photos referenced by that customer's own rows.

## Going live later (not yet)

Only after the TEST sheet has been checked: copy the script to the live sheet, set script properties
`MODE = LIVE` and `ALLOWED_SHEET_ID = <live sheet id>`, add the Series/Modifier columns and regenerate
the AppSheet schema, then unlock Live in the app (a code change in `js/appsheet.js` and Settings).
Do this together — it's deliberately not a single switch.
