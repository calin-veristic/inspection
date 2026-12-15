// Link to the AppSheet Google Sheet through a small Google Apps Script web app (apps-script/Code.gs).
// - Admin: send a finished inspection (rows + photos) to the sheet. Locked to the TEST sheet until Live is enabled.
// - Everyone: load photos from past AppSheet inspections (Findings_Images/…), cached on the device for offline use.
import { db, kvGet, kvSet } from './db.js';
import { RATING_INFO, uid } from './model.js';

let fromBundle = null;               // connection details shipped inside the encrypted login file, if any
export function setBundleConfig(c) { fromBundle = c || null; }

// Two connections are kept: TEST (script on the TEST copy) and LIVE (script on the live AppSheet sheet).
// `mode` says which one every call uses. Older single-connection settings count as TEST.
export async function getRaw() {
  const r = (await kvGet('appsheet', null)) || {};
  if (!r.test && (r.url || r.key)) { r.test = { url: r.url || '', key: r.key || '' }; delete r.url; delete r.key; }
  return { mode: 'TEST', test: { url: '', key: '' }, live: { url: '', key: '' }, inspectorEmail: '', photoToken: '', ...r };
}
export async function getConfig() {
  const r = await getRaw(); const b = fromBundle || {};
  const conn = r.mode === 'LIVE' ? r.live : r.test;
  return { mode: r.mode, url: conn.url || (r.mode === 'TEST' ? b.url || '' : b.liveUrl || ''), key: conn.key || (r.mode === 'TEST' ? b.key || '' : b.liveKey || ''),
    photoToken: r.photoToken || b.photoToken || '', inspectorEmail: r.inspectorEmail || '' };
}
export async function saveRaw(r) { await kvSet('appsheet', r); }
export async function isConnected() { const c = await getConfig(); return !!(c.url && (c.key || c.photoToken)); }

async function call(action, body = {}, { photoOnly = false } = {}) {
  const c = await getConfig();
  if (!c.url) throw new Error('AppSheet link not set up yet (Settings → AppSheet).');
  const auth = photoOnly && !c.key ? { token: c.photoToken } : { key: c.key };
  // text/plain keeps this a "simple" request, so Apps Script works without a CORS preflight.
  const r = await fetch(c.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, ...auth, ...body }), redirect: 'follow' });
  if (!r.ok) throw new Error(`AppSheet script answered ${r.status}`);
  const j = await r.json();
  if (!j.ok) throw new Error(j.error || 'AppSheet script error');
  return j;
}

export const ping = () => call('ping');

// ---------- rows in the AppSheet column layout ----------
const hhmmss = (t) => { const d = new Date(t || Date.now()); return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(''); };
const rating = (v) => (v ? (RATING_INFO[v].excel || v) : '');

/**
 * Everything AppSheet needs for one inspection: one row per table (objects keyed by the sheet's header names)
 * and the list of photos with the paths AppSheet expects (e.g. "Findings_Images/<id>.Damage Picture.<hhmmss>.jpg").
 * The same row IDs are reused on every send, so sending again replaces the rows instead of duplicating them.
 */
export function buildRows(ins, checklist, { inspectorEmail = '' } = {}) {
  ins.appsheet ||= {};
  ins.appsheet.mastRowId ||= uid();
  ins.appsheet.subRowId ||= uid();
  ins.appsheet.stamp ||= hhmmss();      // fixed per inspection, so re-sent photos overwrite the same files
  const stamp = ins.appsheet.stamp;
  const safe = (h) => String(h).replace(/\//g, '-');
  const photos = [];
  const c = ins.conditions;
  const insId = ins.appsheet.insId || ins.id;
  const inspections = {
    ID: insId, 'Rig ID No': ins.rigId, 'Drilling Contractor': ins.rig.contractor, 'Rig Name': ins.rig.name,
    'Inspection Type': ins.type, Inspector: inspectorEmail || ins.inspector, 'Inspection Date': ins.date,
    'GPS Location': ins.gps ? `${ins.gps.lat.toFixed(6)}, ${ins.gps.lng.toFixed(6)}` : '',
    'Mast Drawings Used in Inspection': c.mastDrawings, 'Mast Position': c.mastPosition, 'Mast Nameplate': c.mastNameplate,
    'Component Numbers Present': c.mastCompNums, 'Substructure Position': c.subPosition,
    'Substructure Drawing Available': c.subDrawingAvail, 'Substructure Assembly Drawings Used in Inspection': c.subDrawings,
    'Substructure Nameplate on Structure': c.subNameplate, 'Substructure Component Numbers Present': c.subCompNums,
    Status: ins.status === 'complete' ? 'Complete' : 'In Progress',
  };
  const part = (p, rowId, sheet) => {
    const row = { ID: rowId, 'Rig ID No': ins.rigId, 'Inspection ID': insId, 'Drilling Contractor': ins.rig.contractor, 'Rig Name': ins.rig.name };
    for (const sec of checklist[p]) for (const g of sec.groups) for (const it of g.items) {
      const k = `${p}:${it.key}`;
      if (it.kind === 'rate') row[it.key] = rating(ins.ratings[k]);
      else if (it.kind === 'text') row[it.key] = ins.text[k] || '';
      else if (it.kind === 'photo') {
        it.keys.forEach((h) => { row[h] = ''; });
        (ins.photos[k] || []).slice(0, it.keys.length).forEach((pid, i) => {
          const path = `${sheet}_Images/${rowId}.${safe(it.keys[i])}.${stamp}.jpg`;
          row[it.keys[i]] = path; photos.push({ id: pid, path });
        });
      }
    }
    return row;
  };
  const mast = part('mast', ins.appsheet.mastRowId, 'Mast Inspection');
  const sub = part('sub', ins.appsheet.subRowId, 'Substructure Inspection');
  // Photos taken on checklist issues: AppSheet has no per-item photo columns, so they go into the free
  // "Pictures" columns of the comments section, with a legend in that section's comments. Every one is uploaded.
  const extra = (p, row, rowId, sheet, slots, commentKey) => {
    const legend = []; let n = 0;
    for (const sec of checklist[p]) for (const g of sec.groups) for (const it of g.items) {
      if (it.kind !== 'rate') continue;
      (ins.photos[`${p}:${it.key}`] || []).forEach((pid, j) => {
        const slot = slots.find((h) => !row[h]);
        const name = slot ? safe(slot) : `Issue ${it.code}${j ? ` (${j + 1})` : ''}`;
        const path = `${sheet}_Images/${rowId}.${name}.${stamp}.jpg`;
        photos.push({ id: pid, path });
        if (slot) row[slot] = path;
        const r = ins.ratings[`${p}:${it.key}`]; const note = ins.notes[`${p}:${it.key}`];
        legend.push(`${slot ? slot.split(' ')[0] : 'Drive'}: ${it.code} ${it.label}${r ? ` (${r}${note ? `: ${note}` : ''})` : ''}`); n++;
      });
    }
    if (n) row[commentKey] = [row[commentKey], `Issue photos — ${legend.join('; ')}`].filter(Boolean).join('\n');
  };
  extra('mast', mast, ins.appsheet.mastRowId, 'Mast Inspection', ['18b Pictures', '18c Pictures', '18d Pictures', '18.0 Comments, Sketches, and/or Pictures'], '18a Comments');
  extra('sub', sub, ins.appsheet.subRowId, 'Substructure Inspection', ['14.0 Comments, Drawings, and/or Pictures', '14.d Pictures', '14.e Pictures'], '14.a Comments');
  const findings = ins.findings.map((f) => {
    const t = stamp;
    const fid = f.asId || f.id;
    const ph = (id, col) => { if (!id) return ''; const path = `Findings_Images/${fid}.${col}.${t}.jpg`; photos.push({ id, path }); return path; };
    return {
      ID: fid, 'Inspection ID': insId, 'Drilling Contractor': ins.rig.contractor, 'Rig Name': ins.rig.name, 'Inspection Date': ins.date,
      'Damage Type': f.part || '', 'Damage Description': f.damage || '',
      'Damage Location': ph(f.locationPhoto, 'Damage Location'),
      'Damage Picture': ph((f.damagePhotos || [])[0], 'Damage Picture'),
      'Repair Picture': ph((f.repairPhotos || [])[0], 'Repair Picture'),
      Notes: [f.area && f.area !== 'Other' ? f.area : '', f.location, f.notes].filter(Boolean).join(' — '),
      Status: f.status === 'Repaired' ? 'Repaired' : 'Damaged',
    };
  });
  const r = ins.rig;
  const rig = {
    ID: ins.rigId, 'Drilling Contractor': r.contractor, 'Rig Name': r.name, 'Mast Serial Number': r.mastSerial || '',
    'Substructure Serial Number': r.subSerial || '', 'Hook Load [kip]': r.hookLoad ?? '', 'Rotary Load [kip]': r.rotaryLoad ?? '',
    'Setback Load [kip]': r.setbackLoad ?? '', 'Mast Manufacturer': r.mastMfr || '', 'Mast Type': r.mastType || '',
    'Substructure Type': r.subType || '', Series: r.series || '', Modifier: r.modifier || '',
  };
  return { tables: { Inspections: inspections, 'Mast Inspection': mast, 'Substructure Inspection': sub, Findings: findings, Rigs: rig }, photos };
}

const blobToB64 = (b) => new Promise((res) => { const f = new FileReader(); f.onload = () => res(String(f.result).split(',')[1]); f.readAsDataURL(b); });

/** Send one inspection. Photos first (one call each, so no request gets too big), then the rows. */
export async function sendInspection(ins, checklist, onProgress = () => {}) {
  const c = await getConfig();
  const p = await ping();
  if (p.mode !== c.mode) throw new Error(`The script answered as ${p.mode}, but the app is set to ${c.mode}. Check the URL in Settings.`);
  buildRows(ins, checklist);
  const chk = `idsChecked_${c.mode}`;
  if (!ins.appsheet[chk]) {
    // Make sure none of our IDs is already used by an AppSheet row before the first send.
    onProgress('Checking IDs…');
    for (let round = 0; round < 5; round++) {
      const ids = [ins.appsheet.insId || ins.id, ins.appsheet.mastRowId, ins.appsheet.subRowId, ...ins.findings.map((f) => f.asId || f.id)];
      const { taken } = await call('idsExist', { ids });
      if (!Object.keys(taken).length) break;
      if (taken[ins.appsheet.insId || ins.id]) ins.appsheet.insId = uid();
      if (taken[ins.appsheet.mastRowId]) ins.appsheet.mastRowId = uid();
      if (taken[ins.appsheet.subRowId]) ins.appsheet.subRowId = uid();
      ins.findings.forEach((f) => { if (taken[f.asId || f.id]) f.asId = uid(); });
    }
    ins.appsheet[chk] = true;
  }
  const { tables, photos } = buildRows(ins, checklist, { inspectorEmail: c.inspectorEmail });
  let i = 0;
  for (const p of photos) {
    onProgress(`Uploading photo ${++i} of ${photos.length}…`);
    const rec = await db.get('photos', p.id);
    if (!rec) continue;
    await call('putPhoto', { path: p.path, data: await blobToB64(rec.blob) });
  }
  onProgress('Writing rows…');
  const res = await call('push', { tables });
  ins.appsheet.sentAt = Date.now(); ins.appsheet.sheet = res.sheet; ins.appsheet.mode = c.mode;
  ins.appsheet.sent = { ...(ins.appsheet.sent || {}), [c.mode]: { at: Date.now(), sheet: res.sheet } };
  return { ...res, photos: photos.length };
}

// ---------- shared inspections (engineer check) ----------
export async function canShare() { const c = await getConfig(); return !!(c.url && c.key); }

/** Upload an inspection (JSON + any photos not uploaded yet) so another engineer can open it. */
export async function shareInspection(ins, onProgress = () => {}) {
  const ids = new Set();
  Object.values(ins.photos || {}).flat().forEach((x) => ids.add(x));
  (ins.findings || []).forEach((f) => { [f.locationPhoto, f.locationOriginal, ...(f.damagePhotos || []), ...(f.repairPhotos || [])].forEach((x) => x && ids.add(x)); });
  ins.shared ||= { photos: [] };
  const todo = [...ids].filter((x) => x && !String(x).startsWith('remote:') && !ins.shared.photos.includes(x));
  let i = 0;
  for (const pid of todo) {
    const rec = await db.get('photos', pid); if (!rec) continue;
    onProgress(`Uploading photo ${++i} of ${todo.length}…`);
    await call('putPhoto', { path: `RigCheck_Images/${pid}.jpg`, data: await blobToB64(rec.blob) });
    ins.shared.photos.push(pid);
  }
  onProgress('Uploading inspection…');
  const meta = { rig: ins.rig.name, contractor: ins.rig.contractor, date: ins.date, type: ins.type, inspector: ins.inspector,
    status: ins.review ? 'checked' : ins.status === 'complete' ? 'ready' : 'draft', reviewer: ins.review?.name || '' };
  ins.shared.at = Date.now();
  await call('putIns', { id: ins.id, meta, json: JSON.stringify(ins) });
  return meta;
}
export async function listShared() { return (await call('listIns')).list; }
export async function fetchShared(id) { return JSON.parse((await call('getIns', { id })).json); }

/** Coordinates (and county) from a Google Maps link, through the script. */
export const placeFromLink = (url) => call('place', { url });
export const countyFor = (lat, lng) => call('place', { lat, lng });

// ---------- photos from past AppSheet inspections ----------
const inflight = new Map();
/** Returns a cached Blob for an AppSheet photo path, fetching it once through the script. null if unavailable. */
export async function remotePhoto(path, cacheId) {
  const id = cacheId || `r:${path}`;
  const hit = await db.get('photos', id);
  if (hit) return hit.blob;
  if (!navigator.onLine || !(await isConnected())) return null;
  if (inflight.has(path)) return inflight.get(path);
  const p = (async () => {
    try {
      const j = await call('getPhoto', { path }, { photoOnly: true });
      const bin = Uint8Array.from(atob(j.data), (ch) => ch.charCodeAt(0));
      const blob = new Blob([bin], { type: j.mime || 'image/jpeg' });
      await db.put('photos', { id, inspectionId: cacheId ? 'shared-cache' : 'appsheet-cache', blob, created: Date.now(), name: path.split('/').pop() });
      return blob;
    } catch (e) { return null; } finally { inflight.delete(path); }
  })();
  inflight.set(path, p);
  return p;
}

export async function cacheStats() {
  const list = await db.photosFor('appsheet-cache');
  return { count: list.length, bytes: list.reduce((n, p) => n + (p.blob?.size || 0), 0) };
}
export async function clearCache() {
  const list = await db.photosFor('appsheet-cache');
  for (const p of list) await db.del('photos', p.id);
}
