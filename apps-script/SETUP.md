# RigCheck server setup (v12)

The RigCheck server is a Google Apps Script attached to an AppSheet Google Sheet. There is one server per environment:

- **TEST** server: on the TEST copy, "API RP 4G 02 - TEST".
- **LIVE** server: on the live sheet, "API RP 4G 02".

Both use the same `Code.gs`. Every phone syncs through the server of the environment it is set to.

## What the server does

- **Keeps every inspection.**
  - Each inspection is one JSON file in the data folder.
  - An index spreadsheet, **"RigCheck index (TEST)"** or **"(LIVE)"** in the data folder, has one row per inspection. Each row shows status, version, who is editing it, and its AppSheet status.
  - The index also has a **Log** tab that records every save, takeover, AppSheet write and email.
  - Open the index any time to see exactly what the server has.
- **Versions.** Every save bumps the version. A phone that is out of date can't overwrite newer work. It merges instead: nothing is dropped, and the worst rating wins.
- **Editing lock.** One person edits at a time and everyone else sees the inspection read-only.
  - Anyone can **Take over**, after a warning.
  - A lock lapses 20 minutes after the editor's phone last checked in, so a phone that died or was closed doesn't block anyone.
- **Writes AppSheet automatically when an inspection is checked.** It writes the rows and copies the photos into the AppSheet image folders.
  - **TEST:** photos go into the test photo folder.
  - **LIVE:** photos go into Charles's real `Findings_Images` / `Mast Inspection_Images` / `Substructure Inspection_Images` folders.
  - A timer retries failed writes every 10 minutes.
- **Emails the report PDF** to the inspector and reviewer when an inspection is checked, if that's switched on in Settings. Emails come from the Google account that set up the script.
- **Feeds Records.** Every phone's Records list is read from the AppSheet sheet itself.

## A. Update the TEST server (do this first)

You already have a script on the TEST sheet from earlier versions.

1. Open **API RP 4G 02 - TEST**, then **Extensions → Apps Script**.
2. Replace `Code.gs` with the new `apps-script/Code.gs`.
3. Open ⚙ **Project Settings** and tick *Show "appsscript.json"*. Replace `appsscript.json` with the new `apps-script/appsscript.json`. It adds three permissions:
   - full spreadsheets access, for the index;
   - sending email;
   - a timer.
4. Save. In the function list choose **setup**, then **Run**. Google asks for the new permissions: **Review permissions → your account → Allow**.

   The log shows the key (unchanged), the data folder and the **index link**. It also says how many inspections shared by v11 it moved into the index.
5. **Deploy → Manage deployments → ✏️ (edit) → Version: New version → Deploy.**

   The URL and key stay the same, so phones don't need new settings.

## B. Set up the phones

1. On a phone that already works (yours), go to **Settings → Connection → Show setup QR**. You can add a PIN if you like.
2. On every other phone, sign in, then go to **Settings → Scan setup QR**. You can also scan the code with the phone's own camera, but scanning inside the installed app is better.

   Both servers, TEST and LIVE, are set up in one go, and the phone switches to the same environment as the QR.
3. Each person fills in their **profile**: name, email, signature and stamp. To move a profile to another phone, use **Export profile** there and **Import profile** on the new phone.

## C. Going live

Do this once TEST looks right. The TEST server keeps working, so you can switch back at any time.

1. **Back up.** Open **API RP 4G 02**, go to **File → Version history → Name current version** and call it "Before RigCheck".
2. **Add the script.** On the live sheet go to **Extensions → Apps Script**, then paste `Code.gs` and `appsscript.json` as above.
3. Run **`setupLive`**, not `setup`, and allow the permissions. The log shows:
   - **MODE: LIVE**, locked to this sheet;
   - the three AppSheet photo folders;
   - the new **API_KEY**;
   - the index link.
4. (Optional) Run **`addSeriesColumns`**, then in the AppSheet editor go to **Data → Rigs → Regenerate schema**. Make sure Series and Modifier are not Required.
5. **Deploy → New deployment → Web app.** Set *Execute as: Me* and *Who has access: Anyone*, then copy the `/exec` URL.
6. In RigCheck go to **Settings → Connection → Server links**. Paste the URL and key into **LIVE**, tap **Save**, then switch **Working in** to **LIVE**.
7. Show the setup QR again and have everyone rescan it, so their phones get the LIVE link too.

**TEST and LIVE are kept apart on each phone.** Switching environment shows a different set of inspections, so test inspections can never end up in the live sheet.

## Customer portal (optional)

The Cactus login can read Records live, limited to its own inspections and photos:

1. In the script editor run `addCustomerToken("Cactus Drilling")` on the LIVE script and copy the token from the log.
2. Send me the LIVE URL and that token. I'll add them to the Cactus login so its portal reads the live sheet. Until then, the portal uses the records built into the app.

## Troubleshooting

- **On a phone:** go to **Settings → Sync & debug**. It shows:
  - the last sync and any error;
  - what's waiting to send;
  - each inspection's version on the phone vs the server, who's editing it, and its AppSheet status;
  - a log.

  **Copy debug log** puts all of it on the clipboard so you can paste it to me. **Server log** shows the server's side.
- **On the server:** open the index spreadsheet. Its Log tab records every save, takeover, AppSheet write and email.
- **"ID clash"** means one of an inspection's AppSheet row IDs is already used. The app picks new IDs and saves again automatically.
- **After updating the script, always deploy a new version** (step A5). Otherwise the old code keeps running.
