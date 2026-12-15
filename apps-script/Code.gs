/**
 * RigCheck ⇄ AppSheet bridge (Google Apps Script, bound to the TEST copy of the AppSheet sheet).
 *
 * What it does
 *  - push:     write one inspection from RigCheck into the sheet (Inspections, Mast Inspection,
 *              Substructure Inspection, Findings; Rigs only if the rig is missing). Rows are matched by ID,
 *              so sending the same inspection again replaces its rows instead of adding duplicates.
 *  - putPhoto: save a photo under the sheet's photo folder, using AppSheet's path style
 *              ("Findings_Images/<id>.Damage Picture.<hhmmss>.jpg").
 *  - getPhoto: return a photo by its AppSheet path, from the test photo folder or (read-only) from the
 *              real AppSheet folder once APPSHEET_FOLDER_ID is set.
 *  - ping:     check the connection.
 *
 * Safety
 *  - MODE is TEST unless you change it. In TEST mode the script refuses to run unless the spreadsheet's
 *    name contains "TEST", and it always refuses the live sheet's ID.
 *  - Every request needs API_KEY (admins) — or, for getPhoto only, a customer token that limits photos to
 *    that customer's own inspections.
 *  - The real AppSheet photo folder is only ever read, never written.
 *
 * Setup: see SETUP.md. Run setup() once from the editor, then Deploy → New deployment → Web app.
 */

const LIVE_SHEET_ID = '1RdRmMiPTGofSPJvb6s0P_3d5ym4bynmZ6f27M6Rc8n0'; // "API RP 4G 02" — never written in TEST mode
const TABLES = ['Inspections', 'Mast Inspection', 'Substructure Inspection', 'Findings', 'Rigs'];
const PHOTO_DIRS = ['Findings_Images', 'Mast Inspection_Images', 'Substructure Inspection_Images'];
const PROPS = PropertiesService.getScriptProperties();
// AppSheet's real photo folders (in Charles's Drive, shared with the script owner). Read in both modes;
// written only in LIVE mode. Override with the APPSHEET_FOLDERS script property if they ever move.
const APPSHEET_FOLDERS_DEFAULT = {
  'Findings_Images': '1sTMewo61WcgiPozNhggJwOQkBG1Bewuv',
  'Mast Inspection_Images': '1B3Bj0x8AOJCZoqUBHfLvGxRL-36n6a8c',
  'Substructure Inspection_Images': '1XnLVg_5964O1EGOs8eLivL5Uv3-VNZ2h',
};

function cfg_() {
  return {
    key: PROPS.getProperty('API_KEY') || '',
    mode: PROPS.getProperty('MODE') || 'TEST',
    allowed: PROPS.getProperty('ALLOWED_SHEET_ID') || '',
    photoFolder: PROPS.getProperty('PHOTO_FOLDER_ID') || '',
    readFolder: PROPS.getProperty('APPSHEET_FOLDER_ID') || '',
    tokens: JSON.parse(PROPS.getProperty('CUSTOMER_TOKENS') || '{}'),
    folders: JSON.parse(PROPS.getProperty('APPSHEET_FOLDERS') || 'null') || APPSHEET_FOLDERS_DEFAULT,
  };
}

function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function doGet() { return json_({ ok: true, app: 'RigCheck bridge', note: 'Use POST.' }); }

function doPost(e) {
  try {
    const b = JSON.parse(e.postData.contents);
    const c = cfg_();
    const ss = sheet_(c);
    const admin = c.key && b.key === c.key;
    const customer = !admin && b.token && c.tokens[b.token];
    if (!admin && !(customer && b.action === 'getPhoto')) return json_({ ok: false, error: 'Not authorised' });
    switch (b.action) {
      case 'ping': return json_(ping_(ss, c));
      case 'push': return json_(withLock_(() => push_(ss, b.tables)));
      case 'putPhoto': return json_(putPhoto_(c, b.path, b.data));
      case 'getPhoto': return json_(getPhoto_(ss, c, b.path, customer || null));
      case 'idsExist': return json_(idsExist_(ss, b.ids || []));
      case 'putIns': return json_(withLock_(() => putIns_(c, b.id, b.meta, b.json)));
      case 'listIns': return json_(listIns_(c));
      case 'getIns': return json_(getIns_(c, b.id));
      case 'place': return json_(place_(b.url, b.lat, b.lng));
      default: return json_({ ok: false, error: 'Unknown action' });
    }
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  }
}

function sheet_(c) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (c.mode === 'LIVE') {
    if (!c.allowed || ss.getId() !== c.allowed) throw new Error('LIVE mode needs ALLOWED_SHEET_ID set to this sheet.');
  } else {
    if (ss.getId() === LIVE_SHEET_ID) throw new Error('Refusing: this is the live AppSheet sheet and MODE is TEST.');
    if (ss.getName().toUpperCase().indexOf('TEST') < 0) throw new Error('Refusing: TEST mode only writes to a sheet whose name contains "TEST".');
  }
  return ss;
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function ping_(ss, c) {
  const name = (id) => { try { return id ? DriveApp.getFolderById(id).getName() : ''; } catch (e) { return '(no access: ' + id + ')'; } };
  const af = Object.keys(c.folders).map((k) => k + ': ' + (name(c.folders[k]) || '?')).join(', ');
  return { ok: true, sheet: ss.getName(), mode: c.mode, tabs: ss.getSheets().map((s) => s.getName()),
    photoFolder: c.mode === 'LIVE' ? 'AppSheet folders (' + af + ')' : (name(c.photoFolder) || '(not set — run setup())') + ' (test)',
    readFolder: af };
}

// ---------- rows ----------
function headerMap_(sh) {
  const lastCol = sh.getLastColumn();
  const hdr = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  const map = {};
  hdr.forEach((h, i) => { const k = String(h).trim(); if (k && !(k in map)) map[k] = i; }); // first of duplicate headers
  return { hdr, map, width: lastCol };
}

function toCell_(header, v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string' && /Date$/.test(header) && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const p = v.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]);
  }
  return v;
}

/** Insert or replace one row, matched on the ID column. Columns not in obj keep their current value. */
function upsert_(sh, obj, opts) {
  opts = opts || {};
  const h = headerMap_(sh);
  if (!('ID' in h.map)) throw new Error('No ID column in ' + sh.getName());
  const idCol = h.map.ID + 1;
  const last = sh.getLastRow();
  const ids = last > 1 ? sh.getRange(2, idCol, last - 1, 1).getValues().map((r) => String(r[0])) : [];
  const at = ids.indexOf(String(obj.ID));
  if (at >= 0 && opts.insertOnly) return { action: 'kept', row: at + 2 };
  const rowNo = at >= 0 ? at + 2 : last + 1;
  const row = at >= 0 ? sh.getRange(rowNo, 1, 1, h.width).getValues()[0] : new Array(h.width).fill('');
  const unknown = [];
  Object.keys(obj).forEach((k) => { if (k in h.map) row[h.map[k]] = toCell_(k, obj[k]); else unknown.push(k); });
  sh.getRange(rowNo, 1, 1, h.width).setValues([row]);
  return { action: at >= 0 ? 'updated' : 'added', row: rowNo, unknown: unknown };
}

function push_(ss, tables) {
  if (!tables || !tables.Inspections || !tables.Inspections.ID) throw new Error('Missing inspection');
  const insId = String(tables.Inspections.ID);
  const tab = (n) => { const s = ss.getSheetByName(n); if (!s) throw new Error('Tab not found: ' + n); return s; };
  const written = []; const unknown = {};
  const note = (n, r) => { if (r.unknown && r.unknown.length) unknown[n] = r.unknown; };

  if (tables.Rigs) { const r = upsert_(tab('Rigs'), tables.Rigs, { insertOnly: true }); if (r.action === 'added') written.push('Rigs +1'); }
  ['Inspections', 'Mast Inspection', 'Substructure Inspection'].forEach((n) => {
    const r = upsert_(tab(n), tables[n]); note(n, r); written.push(n + ' ' + r.action);
  });

  // Findings: replace this inspection's set (add/update the ones sent, remove ones deleted in the app)
  const fsh = tab('Findings'); const fh = headerMap_(fsh);
  const keep = {}; (tables.Findings || []).forEach((f) => { keep[String(f.ID)] = true; const r = upsert_(fsh, f); note('Findings', r); });
  const last = fsh.getLastRow(); let removed = 0;
  if (last > 1) {
    const vals = fsh.getRange(2, 1, last - 1, fh.width).getValues();
    for (let i = vals.length - 1; i >= 0; i--) {
      if (String(vals[i][fh.map['Inspection ID']]) === insId && !keep[String(vals[i][fh.map.ID])]) { fsh.deleteRow(i + 2); removed++; }
    }
  }
  written.push('Findings ' + (tables.Findings || []).length + (removed ? ' (−' + removed + ')' : ''));
  return { ok: true, sheet: ss.getName(), written: written, unknownColumns: unknown };
}

// ---------- photos ----------
function splitPath_(path) {
  const m = /^([\w .\-]+_Images)\/([\w .,()&'\-]+\.(jpe?g|png))$/i.exec(String(path || ''));
  if (!m) throw new Error('Bad photo path: ' + path);
  return { dir: m[1], name: m[2] };
}

function subFolder_(rootId, dir, create) {
  const root = DriveApp.getFolderById(rootId);
  const it = root.getFoldersByName(dir);
  if (it.hasNext()) return it.next();
  return create ? root.createFolder(dir) : null;
}

function putPhoto_(c, path, data) {
  const p = splitPath_(path);
  let folder;
  if (c.mode === 'LIVE' && c.folders[p.dir]) folder = DriveApp.getFolderById(c.folders[p.dir]);   // the real AppSheet folder
  else { if (!c.photoFolder) throw new Error('PHOTO_FOLDER_ID not set — run setup()'); folder = subFolder_(c.photoFolder, p.dir, true); }
  const old = folder.getFilesByName(p.name); while (old.hasNext()) old.next().setTrashed(true);
  folder.createFile(Utilities.newBlob(Utilities.base64Decode(data), 'image/jpeg', p.name));
  return { ok: true, path: path };
}

function getPhoto_(ss, c, path, contractor) {
  const p = splitPath_(path);
  if (contractor && !pathBelongsTo_(ss, path, contractor)) throw new Error('Not your photo');
  if (c.folders[p.dir]) {
    try { const files = DriveApp.getFolderById(c.folders[p.dir]).getFilesByName(p.name);
      if (files.hasNext()) { const b = files.next().getBlob(); return { ok: true, mime: b.getContentType(), data: Utilities.base64Encode(b.getBytes()) }; } } catch (e) { /* not shared */ }
  }
  const roots = [c.photoFolder, c.readFolder].filter(String);
  for (let i = 0; i < roots.length; i++) {
    try {
      const f = subFolder_(roots[i], p.dir, false); if (!f) continue;
      const files = f.getFilesByName(p.name);
      if (files.hasNext()) { const b = files.next().getBlob(); return { ok: true, mime: b.getContentType(), data: Utilities.base64Encode(b.getBytes()) }; }
    } catch (e) { /* folder not shared with this account yet */ }
  }
  throw new Error('Photo not found (is APPSHEET_FOLDER_ID set and shared?)');
}

/** Customers may only load photos referenced by their own rows. */
function pathBelongsTo_(ss, path, contractor) {
  const tabs = ['Findings', 'Mast Inspection', 'Substructure Inspection'];
  for (let t = 0; t < tabs.length; t++) {
    const sh = ss.getSheetByName(tabs[t]); if (!sh || sh.getLastRow() < 2) continue;
    const h = headerMap_(sh); const ci = h.map['Drilling Contractor'];
    const vals = sh.getRange(2, 1, sh.getLastRow() - 1, h.width).getValues();
    for (let i = 0; i < vals.length; i++) {
      if (String(vals[i][ci]).indexOf(contractor.split(' ')[0]) !== 0) continue;
      if (vals[i].indexOf(path) >= 0) return true;
    }
  }
  return false;
}

// ---------- ID safety ----------
/** Which of these IDs are already used anywhere in the sheet (so RigCheck can pick new ones before its first send). */
function idsExist_(ss, ids) {
  const want = {}; ids.forEach((i) => { want[String(i)] = true; });
  const found = {};
  TABLES.forEach((n) => {
    const sh = ss.getSheetByName(n); if (!sh || sh.getLastRow() < 2) return;
    const h = headerMap_(sh); if (!('ID' in h.map)) return;
    sh.getRange(2, h.map.ID + 1, sh.getLastRow() - 1, 1).getValues().forEach((r) => { if (want[String(r[0])]) found[String(r[0])] = n; });
  });
  return { ok: true, taken: found };
}

// ---------- shared inspections (for the engineer check) ----------
// Each inspection is a JSON file in "RigCheck_Inspections" under the photo folder; a short summary rides in the
// file description so the list is quick. Photos travel as RigCheck_Images/<photo id>.jpg via putPhoto/getPhoto.
function insFolder_(c) { if (!c.photoFolder) throw new Error('PHOTO_FOLDER_ID not set — run setup()'); return subFolder_(c.photoFolder, 'RigCheck_Inspections', true); }
function putIns_(c, id, meta, json) {
  if (!/^[\w-]{4,40}$/.test(String(id))) throw new Error('Bad id');
  const f = insFolder_(c); const name = id + '.json';
  const old = f.getFilesByName(name);
  if (old.hasNext()) { const file = old.next(); file.setContent(json); file.setDescription(JSON.stringify(meta || {})); }
  else f.createFile(name, json, 'application/json').setDescription(JSON.stringify(meta || {}));
  return { ok: true };
}
function listIns_(c) {
  const out = []; const it = insFolder_(c).getFiles();
  while (it.hasNext()) { const f = it.next(); try { out.push(Object.assign(JSON.parse(f.getDescription() || '{}'), { id: f.getName().replace(/\.json$/, ''), updated: f.getLastUpdated().getTime() })); } catch (e) { /* skip */ } }
  return { ok: true, list: out };
}
function getIns_(c, id) {
  const it = insFolder_(c).getFilesByName(String(id) + '.json');
  if (!it.hasNext()) throw new Error('Not found');
  return { ok: true, json: it.next().getBlob().getDataAsString() };
}

// ---------- places: Google Maps links → coordinates, coordinates → county ----------
function place_(url, lat, lng) {
  if (url) {
    let u = String(url).trim();
    if (!/^https:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps|(www\.)?google\.[a-z.]+\/maps)/.test(u)) throw new Error('Not a Google Maps link');
    for (let i = 0; i < 6 && /goo\.gl/.test(u); i++) {
      const r = UrlFetchApp.fetch(u, { followRedirects: false, muteHttpExceptions: true });
      const loc = r.getHeaders().Location || r.getHeaders().location; if (!loc) break; u = loc;
    }
    const m = /@(-?\d+\.\d+),(-?\d+\.\d+)/.exec(u) || /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/.exec(u) || /[?&](?:q|query|ll)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/.exec(decodeURIComponent(u));
    if (!m) throw new Error('No coordinates in that link');
    lat = Number(m[1]); lng = Number(m[2]);
  }
  let county = '', state = '';
  try {
    const g = Maps.newGeocoder().reverseGeocode(lat, lng);
    ((g.results && g.results[0] && g.results[0].address_components) || []).forEach((a) => {
      if (a.types.indexOf('administrative_area_level_2') >= 0) county = a.long_name;
      if (a.types.indexOf('administrative_area_level_1') >= 0) state = a.short_name;
    });
  } catch (e) { /* geocoder quota: coordinates are still fine */ }
  return { ok: true, lat: lat, lng: lng, county: county, state: state };
}

// ---------- one-time setup (run from the editor) ----------
function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (ss.getId() === LIVE_SHEET_ID) throw new Error('This is the live sheet. Open the TEST copy and run setup() there.');
  if (!PROPS.getProperty('MODE')) PROPS.setProperty('MODE', 'TEST');
  if (!PROPS.getProperty('API_KEY')) PROPS.setProperty('API_KEY', Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 8));
  if (!PROPS.getProperty('CUSTOMER_TOKENS')) PROPS.setProperty('CUSTOMER_TOKENS', '{}');
  if (!PROPS.getProperty('APPSHEET_FOLDER_ID')) PROPS.setProperty('APPSHEET_FOLDER_ID', ''); // placeholder: AppSheet's real image folder (read-only)
  let folderId = PROPS.getProperty('PHOTO_FOLDER_ID');
  if (!folderId) {
    const parents = DriveApp.getFileById(ss.getId()).getParents();
    const parent = parents.hasNext() ? parents.next() : DriveApp.getRootFolder();
    const f = parent.createFolder('RigCheck TEST photos');
    PHOTO_DIRS.forEach((d) => f.createFolder(d));
    folderId = f.getId(); PROPS.setProperty('PHOTO_FOLDER_ID', folderId);
  }
  Logger.log('MODE: ' + PROPS.getProperty('MODE'));
  Logger.log('API_KEY (paste into RigCheck → Settings): ' + PROPS.getProperty('API_KEY'));
  Logger.log('Photo folder: ' + DriveApp.getFolderById(folderId).getUrl());
  Logger.log('Next: Deploy → New deployment → Web app → Execute as: Me, Who has access: Anyone → copy the /exec URL into RigCheck → Settings.');
}

// ---------- going live (run from the editor of the script attached to the LIVE sheet) ----------
/**
 * Sets this script up for the live AppSheet sheet: MODE=LIVE, locks it to this sheet's ID, new access key,
 * AppSheet photo folders for writing, and a "RigCheck (live)" folder next to the sheet for shared inspections.
 */
function setupLive() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (ss.getName().toUpperCase().indexOf('TEST') >= 0) throw new Error('This looks like the TEST sheet. Open the live sheet and run setupLive() there.');
  if (ss.getId() !== LIVE_SHEET_ID) Logger.log('Note: this sheet is not "API RP 4G 02" (' + LIVE_SHEET_ID + '). Continuing because you ran setupLive() on it.');
  PROPS.setProperty('MODE', 'LIVE');
  PROPS.setProperty('ALLOWED_SHEET_ID', ss.getId());
  if (!PROPS.getProperty('API_KEY')) PROPS.setProperty('API_KEY', Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 8));
  if (!PROPS.getProperty('CUSTOMER_TOKENS')) PROPS.setProperty('CUSTOMER_TOKENS', '{}');
  PROPS.setProperty('APPSHEET_FOLDERS', JSON.stringify(APPSHEET_FOLDERS_DEFAULT));
  Object.keys(APPSHEET_FOLDERS_DEFAULT).forEach((k) => { const f = DriveApp.getFolderById(APPSHEET_FOLDERS_DEFAULT[k]); Logger.log('Photos for ' + k + ' -> ' + f.getName() + ' ' + f.getUrl()); });
  if (!PROPS.getProperty('PHOTO_FOLDER_ID')) {
    const parents = DriveApp.getFileById(ss.getId()).getParents();
    const parent = parents.hasNext() ? parents.next() : DriveApp.getRootFolder();
    PROPS.setProperty('PHOTO_FOLDER_ID', parent.createFolder('RigCheck (live)').getId());
  }
  Logger.log('MODE: LIVE, locked to sheet: ' + ss.getName());
  Logger.log('API_KEY (paste into RigCheck → Settings → LIVE): ' + PROPS.getProperty('API_KEY'));
  Logger.log('Next: Deploy → New deployment → Web app → Execute as: Me, Who has access: Anyone → copy the /exec URL into RigCheck → Settings → LIVE.');
}

/** Adds "Series" and "Modifier" as the last two columns of the Rigs tab if they aren't there. Then regenerate the Rigs table in AppSheet. */
function addSeriesColumns() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Rigs');
  const h = headerMap_(sh); let col = h.width;
  ['Series', 'Modifier'].forEach((n) => { if (!(n in h.map)) { col++; sh.getRange(1, col).setValue(n); Logger.log('Added column ' + n); } else Logger.log(n + ' already there'); });
}

/** Optional: give a customer login read-only access to its own photos. Run e.g. addCustomerToken('Cactus Drilling'). */
function addCustomerToken(contractor) {
  const t = JSON.parse(PROPS.getProperty('CUSTOMER_TOKENS') || '{}');
  const token = Utilities.getUuid().replace(/-/g, '');
  t[token] = contractor; PROPS.setProperty('CUSTOMER_TOKENS', JSON.stringify(t));
  Logger.log(contractor + ' photo token: ' + token + '  (add as "appsheet": {"url": "...", "photoToken": "' + token + '"} for that login in tools/users.json)');
}

/** Sets the AppSheet image folder the script may READ past photos from (the folder holding Findings_Images). */
function setAppSheetFolder(folderId) { DriveApp.getFolderById(folderId); PROPS.setProperty('APPSHEET_FOLDER_ID', folderId); Logger.log('ok'); }
