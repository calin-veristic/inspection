/**
 * RigCheck server (Google Apps Script, bound to an AppSheet sheet — the TEST copy or the live sheet).
 *
 * One script per environment. It is the single place every phone syncs with:
 *
 *  Inspections   Each inspection is a JSON file in <data folder>/RigCheck_Inspections. A small index spreadsheet
 *                ("RigCheck index (TEST|LIVE)", in the data folder) has one row per inspection: status, version,
 *                who is editing it, and whether it is in AppSheet yet. Open it any time to see what the server has.
 *  Versions      Every save bumps the inspection's version. A phone may only save on top of the latest version,
 *                so an out-of-date phone can never overwrite newer work (it gets a "conflict" and merges).
 *  Editing lock  One person edits at a time. Others see the inspection read-only; a takeover is possible on purpose.
 *  Sync          Every change bumps a counter (seq). Phones ask "what changed since seq N?" and get just that.
 *  Photos        <data folder>/RigCheck_Images/<photo id>.jpg, uploaded before the inspection that uses them.
 *  AppSheet      When an inspection is checked, the server writes its rows to this sheet and copies its photos to
 *                the AppSheet image folders (TEST: the test photo folder). Failed writes retry every 10 minutes.
 *  Email         Optionally emails the report PDF to the inspector and reviewer when an inspection is checked.
 *  Records       sheetData returns the AppSheet tables, so every phone's Records list is the sheet itself.
 *
 * Safety
 *  - MODE is TEST unless setupLive() was run. TEST refuses the live sheet and any sheet without "TEST" in its name.
 *  - LIVE only runs on the sheet it was set up on (ALLOWED_SHEET_ID).
 *  - Every request needs API_KEY. Customer tokens may only read their own records and photos.
 *
 * Setup: see SETUP.md. After pasting a new version: run setup() (TEST) or setupLive() (LIVE) once, then
 * Deploy → Manage deployments → Edit → Version: New version → Deploy. The URL and key stay the same.
 */

const SERVER_VERSION = '12.1';
const LIVE_SHEET_ID = '1RdRmMiPTGofSPJvb6s0P_3d5ym4bynmZ6f27M6Rc8n0'; // "API RP 4G 02" — never written in TEST mode
const TABLES = ['Inspections', 'Mast Inspection', 'Substructure Inspection', 'Findings', 'Rigs'];
const PHOTO_DIRS = ['Findings_Images', 'Mast Inspection_Images', 'Substructure Inspection_Images'];
const PROPS = PropertiesService.getScriptProperties();
const LEASE_MS = 20 * 60 * 1000;         // an editing lock lapses 20 min after the editor's phone last checked in (it checks in every few minutes while open)
const APPSHEET_FOLDERS_DEFAULT = {        // AppSheet's real photo folders (Charles's Drive). Written only in LIVE mode.
  'Findings_Images': '1sTMewo61WcgiPozNhggJwOQkBG1Bewuv',
  'Mast Inspection_Images': '1B3Bj0x8AOJCZoqUBHfLvGxRL-36n6a8c',
  'Substructure Inspection_Images': '1XnLVg_5964O1EGOs8eLivL5Uv3-VNZ2h',
};
const INDEX_COLS = ['id', 'rig', 'contractor', 'rigId', 'type', 'date', 'inspector', 'reviewer', 'status', 'version',
  'updated', 'updatedBy', 'device', 'lockUser', 'lockDevice', 'lockAt', 'seq', 'fileId',
  'appsheetVersion', 'appsheetAt', 'appsheetError', 'appsheetId', 'emailKey', 'emailedAt', 'emailError', 'created'];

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
function doGet() { return json_({ ok: true, app: 'RigCheck server', version: SERVER_VERSION, note: 'Use POST.' }); }

function doPost(e) {
  let b = {};
  try {
    b = JSON.parse(e.postData.contents);
    const c = cfg_();
    const ss = sheet_(c);
    const admin = c.key && b.key === c.key;
    const customer = !admin && b.token && c.tokens[b.token];
    const CUSTOMER_OK = { getPhoto: 1, sheetData: 1, ping: 1 };
    if (!admin && !(customer && CUSTOMER_OK[b.action])) return json_({ ok: false, error: 'Not authorised' });
    switch (b.action) {
      case 'ping': return json_(ping_(ss, c, !!customer));
      case 'pull': return json_(pull_(c, Number(b.since) || 0, b.have || {}));
      case 'push': return json_(push_(c, ss, b));
      case 'lock': return json_(lock_(c, b));
      case 'unlock': return json_(unlock_(c, b));
      case 'putPhoto': return json_(b.id ? putPhotoById_(c, b.id, b.data) : putPhoto_(c, b.path, b.data));
      case 'hasPhotos': return json_(hasPhotos_(c, b.ids || []));
      case 'getPhoto': return json_(b.id && admin ? getPhotoById_(c, b.id) : getPhoto_(ss, c, b.path, customer || null));
      case 'sheetData': return json_(sheetData_(ss, b.stamp, customer || null));
      case 'retryAppSheet': return json_(retryAppSheet_(c, ss, b.id));
      case 'idsExist': return json_(idsExist_(ss, b.ids || []));
      case 'place': return json_(place_(b.url, b.lat, b.lng));
      case 'log': return json_(readLog_(c, Number(b.n) || 60));
      case 'email': return json_(sendEmail_(c, b));
      default: return json_({ ok: false, error: 'Unknown action: ' + b.action });
    }
  } catch (err) {
    try { log_(cfg_(), 'error', b.id || '', b.device || '', b.user || '', b.action + ': ' + (err && err.message || err)); } catch (x) { /* ignore */ }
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

function ping_(ss, c, customer) {
  const out = { ok: true, server: SERVER_VERSION, sheet: ss.getName(), mode: c.mode, time: Date.now() };
  if (customer) return out;
  const name = (id) => { try { return id ? DriveApp.getFolderById(id).getName() : ''; } catch (e) { return '(no access: ' + id + ')'; } };
  out.tabs = ss.getSheets().map((s) => s.getName());
  out.photoFolder = c.mode === 'LIVE' ? 'AppSheet folders' : (name(c.photoFolder) || '(not set — run setup())') + ' (test)';
  out.readFolder = Object.keys(c.folders).map((k) => k + ': ' + (name(c.folders[k]) || '?')).join(', ');
  out.dataFolder = name(c.photoFolder);
  const idxId = PROPS.getProperty('INDEX_SHEET_ID');
  out.index = idxId ? 'https://docs.google.com/spreadsheets/d/' + idxId : '(not set — run setup())';
  out.seq = Number(PROPS.getProperty('SEQ') || 0);
  out.ready = !!idxId && !!c.photoFolder;
  return out;
}

// ======================================================================================================
// Data folder, index sheet, log
// ======================================================================================================
function dataRoot_(c) { if (!c.photoFolder) throw new Error('Data folder not set — run setup() in the script editor.'); return DriveApp.getFolderById(c.photoFolder); }

function subFolder_(rootId, dir, create) {
  const root = DriveApp.getFolderById(rootId);
  const it = root.getFoldersByName(dir);
  if (it.hasNext()) return it.next();
  return create ? root.createFolder(dir) : null;
}

/** A named subfolder of the data folder, with its id remembered so later calls are quick. */
function dataFolder_(c, name) {
  const k = 'FOLDER_' + name;
  const id = PROPS.getProperty(k);
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* moved or deleted: find again */ } }
  dataRoot_(c);
  const f = subFolder_(c.photoFolder, name, true);
  PROPS.setProperty(k, f.getId());
  return f;
}

function indexSheet_(c) {
  const id = PROPS.getProperty('INDEX_SHEET_ID');
  if (!id) throw new Error('Index not set up — run setup() in the script editor.');
  return SpreadsheetApp.openById(id);
}

function ensureIndex_(c) {
  let id = PROPS.getProperty('INDEX_SHEET_ID');
  if (id) { try { SpreadsheetApp.openById(id); return id; } catch (e) { id = null; } }
  const ss = SpreadsheetApp.create('RigCheck index (' + c.mode + ')');
  DriveApp.getFileById(ss.getId()).moveTo(dataRoot_(c));
  const sh = ss.getSheets()[0]; sh.setName('Index');
  sh.getRange(1, 1, 1, INDEX_COLS.length).setValues([INDEX_COLS]).setFontWeight('bold'); sh.setFrozenRows(1);
  const lg = ss.insertSheet('Log');
  lg.getRange(1, 1, 1, 6).setValues([['time', 'event', 'inspection', 'device', 'user', 'detail']]).setFontWeight('bold'); lg.setFrozenRows(1);
  PROPS.setProperty('INDEX_SHEET_ID', ss.getId());
  return ss.getId();
}

function readIndex_(c) {
  const sh = indexSheet_(c).getSheetByName('Index');
  const vals = sh.getDataRange().getValues();
  const hdr = vals[0].map(String);
  const rows = []; const byId = {};
  for (let i = 1; i < vals.length; i++) {
    if (!vals[i][0]) continue;
    const o = { _row: i + 1 };
    hdr.forEach((h, j) => { o[h] = vals[i][j]; });
    rows.push(o); byId[String(o.id)] = o;
  }
  return { sh, hdr, rows, byId };
}

function writeRow_(idx, o) {
  const row = idx.hdr.map((h) => (o[h] === undefined || o[h] === null ? '' : o[h]));
  if (o._row) idx.sh.getRange(o._row, 1, 1, row.length).setValues([row]);
  else { idx.sh.appendRow(row); o._row = idx.sh.getLastRow(); idx.rows.push(o); idx.byId[String(o.id)] = o; }
}

function nextSeq_() { const n = Number(PROPS.getProperty('SEQ') || 0) + 1; PROPS.setProperty('SEQ', String(n)); return n; }

function log_(c, event, id, device, user, detail) {
  try {
    const id_ = PROPS.getProperty('INDEX_SHEET_ID'); if (!id_) return;
    const sh = SpreadsheetApp.openById(id_).getSheetByName('Log'); if (!sh) return;
    sh.appendRow([new Date(), event, id || '', device || '', user || '', String(detail || '').slice(0, 500)]);
    if (sh.getLastRow() > 3000) sh.deleteRows(2, 1000);
  } catch (e) { /* logging must never break a request */ }
}

function readLog_(c, n) {
  const sh = indexSheet_(c).getSheetByName('Log'); const last = sh.getLastRow();
  if (last < 2) return { ok: true, log: [] };
  const from = Math.max(2, last - n + 1);
  const vals = sh.getRange(from, 1, last - from + 1, 6).getValues().reverse();
  return { ok: true, log: vals.map((r) => ({ time: r[0] instanceof Date ? r[0].getTime() : r[0], event: r[1], id: r[2], device: r[3], user: r[4], detail: r[5] })) };
}

/** The fields of an index row that phones care about. */
function meta_(r) {
  const n = (v) => Number(v) || 0;
  return { id: String(r.id), rig: String(r.rig), contractor: r.contractor, rigId: String(r.rigId), type: r.type, date: String(r.date),
    inspector: r.inspector, reviewer: r.reviewer, status: r.status, version: n(r.version), updated: n(r.updated),
    updatedBy: r.updatedBy, device: r.device, lockUser: r.lockUser, lockDevice: r.lockDevice, lockAt: n(r.lockAt),
    lockLive: !!(r.lockDevice && n(r.lockAt) > Date.now() - LEASE_MS), seq: n(r.seq),
    appsheetVersion: n(r.appsheetVersion), appsheetAt: n(r.appsheetAt), appsheetError: r.appsheetError, appsheetId: r.appsheetId,
    emailKey: r.emailKey, emailedAt: n(r.emailedAt), emailError: r.emailError };
}

function lockedByOther_(r, device) { return r && r.lockDevice && String(r.lockDevice) !== String(device) && Number(r.lockAt) > Date.now() - LEASE_MS; }

function validId_(id) { if (!/^[\w-]{4,40}$/.test(String(id || ''))) throw new Error('Bad id: ' + id); return String(id); }

function readJson_(c, r) {
  if (r.fileId) { try { return DriveApp.getFileById(String(r.fileId)).getBlob().getDataAsString(); } catch (e) { /* fall through */ } }
  const it = dataFolder_(c, 'RigCheck_Inspections').getFilesByName(String(r.id) + '.json');
  if (!it.hasNext()) throw new Error('Inspection file missing: ' + r.id);
  return it.next().getBlob().getDataAsString();
}

function writeJson_(c, id, json, fileId) {
  if (fileId) { try { const f = DriveApp.getFileById(String(fileId)); f.setContent(json); return f.getId(); } catch (e) { /* recreate */ } }
  const folder = dataFolder_(c, 'RigCheck_Inspections');
  const old = folder.getFilesByName(id + '.json');
  if (old.hasNext()) { const f = old.next(); f.setContent(json); return f.getId(); }
  return folder.createFile(id + '.json', json, 'application/json').getId();
}

/** Summary fields for the index, taken from the inspection itself. */
function summary_(ins) {
  const rig = ins.rig || {};
  const status = ins.deleted ? 'deleted' : ins.review ? 'checked' : ins.status === 'complete' ? 'complete' : 'draft';
  return { rig: String(rig.name || ''), contractor: rig.contractor || '', rigId: String(ins.rigId || rig.id || ''), type: ins.type || '',
    date: ins.date || '', inspector: ins.inspector || '', reviewer: (ins.review && ins.review.name) || '', status: status };
}

// ======================================================================================================
// Sync
// ======================================================================================================
/** Everything that changed since `since`. Inspection JSON is left out when the phone already has that version. */
function pull_(c, since, have) {
  const idx = readIndex_(c);
  const rows = idx.rows.filter((r) => Number(r.seq) > since).sort((a, b) => Number(a.seq) - Number(b.seq));
  const items = []; let size = 0; let last = since;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]; const m = meta_(r); const item = { meta: m };
    if (r.status !== 'deleted' && Number(have[m.id] || -1) !== m.version) { item.json = readJson_(c, r); size += item.json.length; }
    items.push(item); last = m.seq;
    if (size > 3500000 || items.length >= 40) break;
  }
  const maxSeq = Number(PROPS.getProperty('SEQ') || 0);
  return { ok: true, items: items, seq: last, more: last < maxSeq && items.length > 0, now: Date.now() };
}

/**
 * Save one inspection. b = { id, baseVersion, json, device, user, lock, force, appsheet?, email? }.
 *  - conflict: the server has a newer version than baseVersion → returns it so the phone can merge.
 *  - locked:   someone else is editing (and force isn't set) → refused.
 */
function push_(c, ss, b) {
  const id = validId_(b.id);
  const ins = JSON.parse(b.json);
  let res; let row;
  withLock_(() => {
    const idx = readIndex_(c); const r = idx.byId[id];
    if (r && Number(r.version) !== Number(b.baseVersion || 0) && !b.force) {
      res = { ok: true, conflict: true, meta: meta_(r), json: readJson_(c, r) }; return;
    }
    if (r && lockedByOther_(r, b.device) && !b.force) { res = { ok: true, locked: true, meta: meta_(r) }; return; }
    const now = Date.now();
    const version = (r ? Number(r.version) || 0 : 0) + 1;
    row = r || { id: id, created: now };
    Object.assign(row, summary_(ins), { version: version, updated: now, updatedBy: b.user || '', device: b.device || '' });
    row.fileId = writeJson_(c, id, b.json, row.fileId);
    if (b.lock && row.status !== 'checked' && row.status !== 'deleted') Object.assign(row, { lockUser: b.user || '', lockDevice: b.device || '', lockAt: now });
    else if (!row.lockDevice || String(row.lockDevice) === String(b.device) || b.force) Object.assign(row, { lockUser: '', lockDevice: '', lockAt: '' });
    if (b.appsheet && row.status === 'checked') {
      b.appsheet.version = version;
      writeNamed_(dataFolder_(c, 'RigCheck_AppSheet'), id + '.json', JSON.stringify(b.appsheet));
      row.appsheetError = 'waiting';
    }
    row.seq = nextSeq_();
    writeRow_(idx, row);
    res = { ok: true, meta: meta_(row) };
    if (b.force && r && lockedByOther_(r, b.device)) log_(c, 'takeover', id, b.device, b.user, 'from ' + r.lockUser + ' (' + r.lockDevice + ')');
    log_(c, 'save v' + version, id, b.device, b.user, row.status + (b.appsheet ? ' +appsheet' : '') + (b.email ? ' +email' : ''));
  });
  if (res.conflict || res.locked) return res;
  // After the save: AppSheet and email (each records its own outcome in the index).
  if (b.appsheet && row.status === 'checked') res.appsheet = writeAppSheet_(c, ss, id);
  if (b.email && row.status === 'checked') res.email = emailReport_(c, id, b.email);
  res.meta = meta_(readIndex_(c).byId[id]);
  return res;
}

function lock_(c, b) {
  const id = validId_(b.id);
  return withLock_(() => {
    const idx = readIndex_(c); const r = idx.byId[id];
    if (!r) return { ok: true, meta: null, granted: true };          // not on the server yet: nothing to lock
    if (lockedByOther_(r, b.device) && !b.force) return { ok: true, granted: false, meta: meta_(r) };
    const was = lockedByOther_(r, b.device) ? r.lockUser + ' (' + r.lockDevice + ')' : '';
    Object.assign(r, { lockUser: b.user || '', lockDevice: b.device || '', lockAt: Date.now(), seq: nextSeq_() });
    writeRow_(idx, r);
    if (was) log_(c, 'takeover', id, b.device, b.user, 'from ' + was);
    return { ok: true, granted: true, meta: meta_(r) };
  });
}

function unlock_(c, b) {
  const id = validId_(b.id);
  return withLock_(() => {
    const idx = readIndex_(c); const r = idx.byId[id];
    if (!r || String(r.lockDevice) !== String(b.device)) return { ok: true };
    Object.assign(r, { lockUser: '', lockDevice: '', lockAt: '', seq: nextSeq_() });
    writeRow_(idx, r);
    return { ok: true, meta: meta_(r) };
  });
}

function writeNamed_(folder, name, content, mime) {
  const old = folder.getFilesByName(name);
  if (old.hasNext()) { const f = old.next(); f.setContent(content); return f; }
  return folder.createFile(name, content, mime || 'application/json');
}

// ======================================================================================================
// Photos
// ======================================================================================================
function photoName_(id) { if (!/^[\w:.-]{4,60}$/.test(String(id))) throw new Error('Bad photo id'); return String(id).replace(/:/g, '_') + '.jpg'; }

function putPhotoById_(c, id, data) {
  const folder = dataFolder_(c, 'RigCheck_Images'); const name = photoName_(id);
  if (folder.getFilesByName(name).hasNext()) return { ok: true, existed: true };
  folder.createFile(Utilities.newBlob(Utilities.base64Decode(data), 'image/jpeg', name));
  return { ok: true };
}

function hasPhotos_(c, ids) {
  const folder = dataFolder_(c, 'RigCheck_Images'); const have = {};
  ids.slice(0, 200).forEach((id) => { have[id] = folder.getFilesByName(photoName_(id)).hasNext(); });
  return { ok: true, have: have };
}

function getPhotoById_(c, id) {
  const it = dataFolder_(c, 'RigCheck_Images').getFilesByName(photoName_(id));
  if (!it.hasNext()) throw new Error('Photo not on the server yet');
  const b = it.next().getBlob();
  return { ok: true, mime: b.getContentType(), data: Utilities.base64Encode(b.getBytes()) };
}

function splitPath_(path) {
  const m = /^([\w .\-]+_Images)\/([\w .,()&'\-]+\.(jpe?g|png))$/i.exec(String(path || ''));
  if (!m) throw new Error('Bad photo path: ' + path);
  return { dir: m[1], name: m[2] };
}

/** The folder an AppSheet photo path is written to: AppSheet's own folders in LIVE, the test photo folder in TEST. */
function appSheetPhotoFolder_(c, dir) {
  if (c.mode === 'LIVE' && c.folders[dir]) return DriveApp.getFolderById(c.folders[dir]);
  return subFolder_(c.photoFolder, dir, true);
}

function putPhoto_(c, path, data) {
  const p = splitPath_(path);
  const folder = p.dir === 'RigCheck_Images' ? dataFolder_(c, 'RigCheck_Images') : appSheetPhotoFolder_(c, p.dir);
  const old = folder.getFilesByName(p.name); while (old.hasNext()) old.next().setTrashed(true);
  folder.createFile(Utilities.newBlob(Utilities.base64Decode(data), 'image/jpeg', p.name));
  return { ok: true, path: path };
}

function getPhoto_(ss, c, path, contractor) {
  const p = splitPath_(path);
  if (contractor && !pathBelongsTo_(ss, path, contractor)) throw new Error('Not your photo');
  const send = (f) => { const b = f.getBlob(); return { ok: true, mime: b.getContentType(), data: Utilities.base64Encode(b.getBytes()) }; };
  if (c.folders[p.dir]) {
    try { const files = DriveApp.getFolderById(c.folders[p.dir]).getFilesByName(p.name); if (files.hasNext()) return send(files.next()); } catch (e) { /* not shared */ }
  }
  const roots = [c.photoFolder, c.readFolder].filter(String);
  for (let i = 0; i < roots.length; i++) {
    try { const f = subFolder_(roots[i], p.dir, false); if (!f) continue; const files = f.getFilesByName(p.name); if (files.hasNext()) return send(files.next()); } catch (e) { /* no access */ }
  }
  throw new Error('Photo not found: ' + path);
}

/** Customers may only load photos referenced by their own rows. */
function pathBelongsTo_(ss, path, contractor) {
  const tabs = ['Findings', 'Mast Inspection', 'Substructure Inspection'];
  for (let t = 0; t < tabs.length; t++) {
    const sh = ss.getSheetByName(tabs[t]); if (!sh || sh.getLastRow() < 2) continue;
    const h = headerMap_(sh); const ci = h.map['Drilling Contractor'];
    const vals = sh.getRange(2, 1, sh.getLastRow() - 1, h.width).getValues();
    for (let i = 0; i < vals.length; i++) {
      if (!sameContractor_(vals[i][ci], contractor)) continue;
      if (vals[i].indexOf(path) >= 0) return true;
    }
  }
  return false;
}
function sameContractor_(a, b) { return String(a || '').trim().split(' ')[0].toLowerCase() === String(b || '').trim().split(' ')[0].toLowerCase(); }

// ======================================================================================================
// AppSheet rows
// ======================================================================================================
function headerMap_(sh) {
  const lastCol = sh.getLastColumn();
  const hdr = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  const map = {};
  hdr.forEach((h, i) => { const k = String(h).trim(); if (k && !(k in map)) map[k] = i; }); // first of duplicate headers
  return { hdr, map, width: lastCol };
}

// Columns Sheets must keep as text: an all-digit rig name or ID ("00101", "48583726") would otherwise become a number
// and lose its leading zeros. A leading apostrophe stores it as text (the apostrophe itself isn't shown or read back).
const TEXT_COLS = { 'ID': 1, 'Rig ID No': 1, 'Inspection ID': 1, 'Rig Name': 1, 'Mast Serial Number': 1, 'Substructure Serial Number': 1 };

function toCell_(header, v) {
  if (v === null || v === undefined) return '';
  if (TEXT_COLS[header] && /^[\d.eE+-]+$/.test(String(v).trim())) return "'" + String(v).trim();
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
  // Cells we don't change are written back as they were; text that looks like a number stays text.
  const keepText = (v) => (typeof v === 'string' && v.trim() !== '' && /^[\d.eE+-]+$/.test(v.trim()) ? "'" + v : v);
  const row = at >= 0 ? sh.getRange(rowNo, 1, 1, h.width).getValues()[0].map(keepText) : new Array(h.width).fill('');
  const unknown = [];
  Object.keys(obj).forEach((k) => { if (k in h.map) row[h.map[k]] = toCell_(k, obj[k]); else unknown.push(k); });
  sh.getRange(rowNo, 1, 1, h.width).setValues([row]);
  return { action: at >= 0 ? 'updated' : 'added', row: rowNo, unknown: unknown };
}

function pushRows_(ss, tables) {
  if (!tables || !tables.Inspections || !tables.Inspections.ID) throw new Error('Missing inspection');
  const insId = String(tables.Inspections.ID);
  const tab = (n) => { const s = ss.getSheetByName(n); if (!s) throw new Error('Tab not found: ' + n); return s; };
  const written = []; const unknown = {};
  const note = (n, r) => { if (r.unknown && r.unknown.length) unknown[n] = r.unknown; };
  if (tables.Rigs) { const r = upsert_(tab('Rigs'), tables.Rigs, { insertOnly: true }); if (r.action === 'added') written.push('Rigs +1'); }
  ['Inspections', 'Mast Inspection', 'Substructure Inspection'].forEach((n) => { const r = upsert_(tab(n), tables[n]); note(n, r); written.push(n + ' ' + r.action); });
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
  return { written: written, unknownColumns: unknown };
}

function payloadIds_(t) {
  return [t.Inspections.ID, t['Mast Inspection'].ID, t['Substructure Inspection'].ID].concat((t.Findings || []).map((f) => f.ID)).map(String);
}

/** Write one checked inspection to AppSheet: copy its photos into the AppSheet folders, then upsert its rows. */
function writeAppSheet_(c, ss, id) {
  const setResult = (fields) => withLock_(() => {
    const idx = readIndex_(c); const r = idx.byId[id]; if (!r) return;
    Object.assign(r, fields, { seq: nextSeq_() }); writeRow_(idx, r);
  });
  let payload;
  try {
    const it = dataFolder_(c, 'RigCheck_AppSheet').getFilesByName(id + '.json');
    if (!it.hasNext()) return { ok: false, error: 'No AppSheet data saved for this inspection' };
    payload = JSON.parse(it.next().getBlob().getDataAsString());
    const r = readIndex_(c).byId[id];
    if (!r || r.status !== 'checked') return { ok: false, error: 'Not checked' };
    if (Number(r.appsheetVersion) >= Number(payload.version)) return { ok: true, already: true };
    const t = payload.tables;
    if (!Number(r.appsheetVersion) && !payload.known) {
      // First write: make sure none of our row IDs is already used by another AppSheet row.
      const taken = idsExist_(ss, payloadIds_(t)).taken;
      const clash = Object.keys(taken);
      if (clash.length) throw new Error('ID clash: ' + clash.join(','));
    }
    const src = dataFolder_(c, 'RigCheck_Images');
    (payload.photos || []).forEach((p) => {
      const sp = splitPath_(p.path);
      const files = src.getFilesByName(photoName_(p.id));
      if (!files.hasNext()) throw new Error('Photo not uploaded yet: ' + p.id);
      const dest = appSheetPhotoFolder_(c, sp.dir);
      const old = dest.getFilesByName(sp.name); while (old.hasNext()) old.next().setTrashed(true);
      files.next().makeCopy(sp.name, dest);
    });
    const out = withLock_(() => pushRows_(ss, t));
    setResult({ appsheetVersion: payload.version, appsheetAt: Date.now(), appsheetError: '', appsheetId: String(t.Inspections.ID) });
    log_(c, 'appsheet', id, '', '', out.written.join('; ') + (Object.keys(out.unknownColumns).length ? ' · unknown columns: ' + JSON.stringify(out.unknownColumns) : ''));
    return { ok: true, written: out.written, unknownColumns: out.unknownColumns, photos: (payload.photos || []).length };
  } catch (err) {
    const msg = String(err && err.message || err);
    setResult({ appsheetError: msg });
    log_(c, 'appsheet failed', id, '', '', msg);
    return { ok: false, error: msg };
  }
}

/** Retry every checked inspection that isn't in AppSheet yet (or just one). Runs every 10 minutes on a timer. */
function retryAppSheet_(c, ss, onlyId) {
  const idx = readIndex_(c); const done = [];
  idx.rows.forEach((r) => {
    if (onlyId && String(r.id) !== String(onlyId)) return;
    if (r.status === 'checked' && Number(r.appsheetVersion) < Number(r.version) && !/^ID clash/.test(String(r.appsheetError))) {
      done.push({ id: String(r.id), result: writeAppSheet_(c, ss, String(r.id)) });
    }
  });
  return { ok: true, tried: done };
}
function retryAppSheet() { const c = cfg_(); retryAppSheet_(c, sheet_(c)); }

// ======================================================================================================
// Email
// ======================================================================================================
/** e = { key, to: [emails], subject, body, pdf (base64), filename }. Sent once per sign-off (key). */
function emailReport_(c, id, e) {
  const setResult = (fields) => withLock_(() => { const idx = readIndex_(c); const r = idx.byId[id]; if (!r) return; Object.assign(r, fields, { seq: nextSeq_() }); writeRow_(idx, r); });
  try {
    const r = readIndex_(c).byId[id];
    if (r && String(r.emailKey) === String(e.key) && r.emailedAt) return { ok: true, already: true };
    const to = (e.to || []).filter((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(x))).filter((x, i, a) => a.indexOf(x) === i);
    if (!to.length) { setResult({ emailKey: e.key, emailError: 'No email addresses in the profiles' }); return { ok: false, error: 'No email addresses' }; }
    const opts = { name: 'Veristic Manufacturing', htmlBody: e.body || '' };
    const files = (e.files || []).concat(e.pdf ? [{ name: e.filename || (id + '.pdf'), data: e.pdf }] : []);
    if (files.length) opts.attachments = pdfBlobs_(c, files);
    MailApp.sendEmail(to.join(','), e.subject || 'Inspection report', '', opts);
    setResult({ emailKey: e.key, emailedAt: Date.now(), emailError: '' });
    log_(c, 'email', id, '', '', to.join(', '));
    return { ok: true, to: to };
  } catch (err) {
    const msg = String(err && err.message || err);
    setResult({ emailKey: e.key, emailError: msg });
    return { ok: false, error: msg };
  }
}

/** PDFs ([{ name, data (base64) }]) → blobs, also kept in RigCheck_Reports. */
function pdfBlobs_(c, files) {
  const rf = dataFolder_(c, 'RigCheck_Reports');
  return files.map((f) => {
    const name = String(f.name || 'report.pdf').replace(/[\\/:*?"<>|]/g, ' ');
    const blob = Utilities.newBlob(Utilities.base64Decode(f.data), 'application/pdf', name);
    const old = rf.getFilesByName(name); while (old.hasNext()) old.next().setTrashed(true);
    rf.createFile(blob);
    return blob;
  });
}

/** Email documents from Records: b = { to, subject, message, files: [{ name, data }], user, id }. */
function sendEmail_(c, b) {
  const to = String(b.to || '').split(/[,;\s]+/).filter((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x));
  if (!to.length) throw new Error('Enter at least one valid email address');
  if (!(b.files || []).length) throw new Error('Nothing to attach');
  const esc = (x) => String(x || '').replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch]));
  const html = '<p>' + esc(b.message).replace(/\n/g, '<br>') + '</p><p style="color:#888">Sent by ' + esc(b.user || 'RigCheck') + ' · Veristic Manufacturing</p>';
  MailApp.sendEmail(to.join(','), String(b.subject || 'Inspection documents'), String(b.message || ''), { name: 'Veristic Manufacturing', htmlBody: html, attachments: pdfBlobs_(c, b.files) });
  log_(c, 'email (records)', b.id || '', b.device || '', b.user || '', to.join(', ') + ' · ' + b.files.map((f) => f.name).join(', '));
  return { ok: true, to: to };
}

// ======================================================================================================
// Records: the AppSheet tables, as read by every phone
// ======================================================================================================
function sheetData_(ss, stamp, customer) {
  const s = DriveApp.getFileById(ss.getId()).getLastUpdated().getTime();
  if (stamp && Number(stamp) === s) return { ok: true, unchanged: true, stamp: s };
  const tz = ss.getSpreadsheetTimeZone();
  const tables = {};
  TABLES.forEach((n) => {
    const sh = ss.getSheetByName(n); if (!sh) return;
    const vals = sh.getDataRange().getValues();
    const headers = vals[0].map((h) => String(h).trim());
    const ci = headers.indexOf('Drilling Contractor');
    let rows = vals.slice(1).filter((r) => r[0] !== '' && r[0] !== null);
    if (customer) rows = rows.filter((r) => ci >= 0 && sameContractor_(r[ci], customer));
    rows = rows.map((r) => r.map((v) => (v instanceof Date ? Utilities.formatDate(v, tz, 'yyyy-MM-dd') : v)));
    tables[n] = { headers: headers, rows: rows };
  });
  return { ok: true, stamp: s, tables: tables };
}

// ---------- ID safety ----------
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

// ======================================================================================================
// One-time setup (run from the editor). Safe to run again after every update.
// ======================================================================================================
function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (ss.getId() === LIVE_SHEET_ID) throw new Error('This is the live sheet. Run setupLive() here instead, or open the TEST copy.');
  if (PROPS.getProperty('MODE') === 'LIVE') throw new Error('This script is set to LIVE. Run setupLive() instead.');
  PROPS.setProperty('MODE', 'TEST');
  common_(ss, 'RigCheck TEST photos', true);
}

/** Sets this script up for the live AppSheet sheet: MODE=LIVE, locked to this sheet, AppSheet photo folders for writing. */
function setupLive() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (ss.getName().toUpperCase().indexOf('TEST') >= 0) throw new Error('This looks like the TEST sheet. Open the live sheet and run setupLive() there.');
  if (ss.getId() !== LIVE_SHEET_ID) Logger.log('Note: this sheet is not "API RP 4G 02" (' + LIVE_SHEET_ID + '). Continuing because you ran setupLive() on it.');
  PROPS.setProperty('MODE', 'LIVE');
  PROPS.setProperty('ALLOWED_SHEET_ID', ss.getId());
  PROPS.setProperty('APPSHEET_FOLDERS', JSON.stringify(APPSHEET_FOLDERS_DEFAULT));
  Object.keys(APPSHEET_FOLDERS_DEFAULT).forEach((k) => { const f = DriveApp.getFolderById(APPSHEET_FOLDERS_DEFAULT[k]); Logger.log('Photos for ' + k + ' -> ' + f.getName()); });
  common_(ss, 'RigCheck (live)', false);
}

function common_(ss, folderName, testDirs) {
  if (!PROPS.getProperty('API_KEY')) PROPS.setProperty('API_KEY', Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 8));
  if (!PROPS.getProperty('CUSTOMER_TOKENS')) PROPS.setProperty('CUSTOMER_TOKENS', '{}');
  if (!PROPS.getProperty('PHOTO_FOLDER_ID')) {
    const parents = DriveApp.getFileById(ss.getId()).getParents();
    const parent = parents.hasNext() ? parents.next() : DriveApp.getRootFolder();
    const f = parent.createFolder(folderName);
    if (testDirs) PHOTO_DIRS.forEach((d) => f.createFolder(d));
    PROPS.setProperty('PHOTO_FOLDER_ID', f.getId());
  }
  const c = cfg_();
  ensureIndex_(c);
  const moved = migrateShared_(c);
  ScriptApp.getProjectTriggers().filter((t) => t.getHandlerFunction() === 'retryAppSheet').forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('retryAppSheet').timeBased().everyMinutes(10).create();
  MailApp.getRemainingDailyQuota(); // asks for the email permission now rather than on the first sign-off
  Logger.log('MODE: ' + c.mode + ' · server ' + SERVER_VERSION);
  Logger.log('API_KEY (paste into RigCheck → Settings): ' + c.key);
  Logger.log('Data folder: ' + dataRoot_(c).getUrl());
  Logger.log('Index (open this to see what the server has): https://docs.google.com/spreadsheets/d/' + PROPS.getProperty('INDEX_SHEET_ID'));
  if (moved) Logger.log('Moved ' + moved + ' inspection(s) shared by the old version into the index.');
  Logger.log('Next: Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy. (First time: Deploy → New deployment → Web app → Execute as: Me, Who has access: Anyone.)');
}

/** Inspections shared by v11 (files in RigCheck_Inspections with a summary in the description) → index rows. */
function migrateShared_(c) {
  return withLock_(() => {
    const idx = readIndex_(c); let n = 0;
    const it = dataFolder_(c, 'RigCheck_Inspections').getFiles();
    while (it.hasNext()) {
      const f = it.next(); const id = f.getName().replace(/\.json$/, '');
      if (idx.byId[id] || !/^[\w-]{4,40}$/.test(id)) continue;
      let ins; try { ins = JSON.parse(f.getBlob().getDataAsString()); } catch (e) { continue; }
      const row = Object.assign({ id: id, created: f.getDateCreated().getTime() }, summary_(ins),
        { version: 1, updated: f.getLastUpdated().getTime(), updatedBy: 'v11 share', fileId: f.getId(), seq: nextSeq_() });
      writeRow_(idx, row); n++;
    }
    return n;
  });
}

/** Adds "Series" and "Modifier" as the last two columns of the Rigs tab if they aren't there. Then regenerate the Rigs table in AppSheet. */
function addSeriesColumns() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Rigs');
  const h = headerMap_(sh); let col = h.width;
  ['Series', 'Modifier'].forEach((n) => { if (!(n in h.map)) { col++; sh.getRange(1, col).setValue(n); Logger.log('Added column ' + n); } else Logger.log(n + ' already there'); });
}

/** Give a customer login read-only access to its own records and photos. Run e.g. addCustomerToken('Cactus Drilling'). */
function addCustomerToken(contractor) {
  const t = JSON.parse(PROPS.getProperty('CUSTOMER_TOKENS') || '{}');
  const token = Utilities.getUuid().replace(/-/g, '');
  t[token] = contractor; PROPS.setProperty('CUSTOMER_TOKENS', JSON.stringify(t));
  Logger.log(contractor + ' token: ' + token);
}

/** Sets an extra AppSheet image folder the script may READ past photos from. */
function setAppSheetFolder(folderId) { DriveApp.getFolderById(folderId); PROPS.setProperty('APPSHEET_FOLDER_ID', folderId); Logger.log('ok'); }
