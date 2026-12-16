// Connection to the RigCheck server (the Google Apps Script in apps-script/Code.gs, one per environment).
// - call(): every request to the server.
// - buildRows(): an inspection in AppSheet's column layout (the server writes it to the sheet when checked).
// - sheetData(): the AppSheet tables, for Records.
// - remotePhoto(): photos from AppSheet or other phones, cached on this phone for offline use.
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

export async function call(action, body = {}, { photoOnly = false, timeout = 45000, keepalive = false } = {}) {
  const c = await getConfig();
  if (!c.url) throw new Error('Server link not set up yet (Settings → Connection).');
  const auth = photoOnly && !c.key ? { token: c.photoToken } : { key: c.key };
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeout);
  let r;
  try {
    // text/plain keeps this a "simple" request, so Apps Script works without a CORS preflight.
    r = await fetch(c.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, ...auth, ...body }), redirect: 'follow', signal: ctl.signal, keepalive });
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? `the server took too long (${action})` : `can't reach the server (${navigator.onLine ? 'check the URL in Settings' : 'offline'})`);
  } finally { clearTimeout(t); }
  if (!r.ok) throw new Error(`server answered ${r.status}`);
  let j; try { j = await r.json(); } catch (e) { throw new Error('the server did not answer with data — is the URL the /exec link of the deployment?'); }
  if (!j.ok) {
    if (/^Unknown action/.test(j.error || '')) throw new Error('the server script is an older version — paste the new Code.gs, run setup, and deploy a new version (SETUP.md, part A)');
    throw new Error(j.error || 'server error');
  }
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
          if (String(pid).startsWith('remote:')) { row[it.keys[i]] = pid.slice(7); return; }   // already in AppSheet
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
        if (String(pid).startsWith('remote:')) return;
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
    const ph = (id, col) => { if (!id) return ''; if (String(id).startsWith('remote:')) return id.slice(7); const path = `Findings_Images/${fid}.${col}.${t}.jpg`; photos.push({ id, path }); return path; };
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

/** The AppSheet tables (Rigs, Inspections, Mast/Substructure Inspection, Findings). `stamp` skips the download when unchanged. */
export const sheetData = (stamp) => call('sheetData', { stamp }, { photoOnly: true, timeout: 90000 });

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
      const j = await call('getPhoto', cacheId && !path.includes('/') ? { id: path } : { path }, { photoOnly: true });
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
