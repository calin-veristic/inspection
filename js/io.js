// Photos, export and import.
import { db } from './db.js';
import { RATING_INFO, uid, nextDue } from './model.js';
import { remotePhoto, buildRows } from './appsheet.js';

// ---------- photos ----------
export async function savePhoto(file, inspectionId) {
  const blob = await shrink(file, 1600, 0.82);
  const p = { id: uid(), inspectionId, blob, created: Date.now(), name: file.name || 'photo.jpg' };
  await db.put('photos', p);
  return p.id;
}

/** Store an already-prepared image (e.g. a marked-up location photo). */
export async function saveBlob(blob, inspectionId, name = 'photo.jpg') {
  const p = { id: uid(), inspectionId, blob, created: Date.now(), name };
  await db.put('photos', p);
  return p.id;
}

function shrink(file, max, q) {
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob((b) => resolve(b || file), 'image/jpeg', q);
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
    img.src = url;
  });
}

const urlCache = new Map();
export const PLACEHOLDER = 'assets/photo-placeholder.svg';
// ids starting "remote:" are AppSheet paths (Findings_Images/…); they load through the Apps Script and are cached.
export async function photoURL(id) {
  if (urlCache.has(id)) return urlCache.get(id);
  let blob;
  if (String(id).startsWith('remote:')) { blob = await remotePhoto(id.slice(7)); if (!blob) return PLACEHOLDER; }
  else {
    const p = await db.get('photos', id);
    if (p) blob = p.blob;
    else { blob = await remotePhoto(`RigCheck_Images/${id}.jpg`, id); if (!blob) return PLACEHOLDER; }   // photo of a shared inspection
  }
  const u = URL.createObjectURL(blob);
  urlCache.set(id, u);
  return u;
}

// ---------- downloads ----------
export function download(name, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

const blobToDataURL = (b) => new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); });
const dataURLToBlob = async (d) => (await fetch(d)).blob();

// A single file holding one inspection and its photos, for moving it to another device or the office.
export async function exportPackage(ins) {
  const photos = await db.photosFor(ins.id);
  const pkg = { format: 'rigcheck-inspection', version: 1, inspection: ins, photos: [] };
  for (const p of photos) pkg.photos.push({ id: p.id, name: p.name, created: p.created, data: await blobToDataURL(p.blob) });
  const name = `RigCheck_${ins.rig.contractor}_Rig${ins.rig.name}_${ins.date}.json`.replace(/[^\w.\-]+/g, '_');
  download(name, new Blob([JSON.stringify(pkg)], { type: 'application/json' }));
}

export async function importPackage(file) {
  const pkg = JSON.parse(await file.text());
  if (pkg.format !== 'rigcheck-inspection') throw new Error('Not a RigCheck inspection file');
  for (const p of pkg.photos) await db.put('photos', { id: p.id, inspectionId: pkg.inspection.id, name: p.name, created: p.created, blob: await dataURLToBlob(p.data) });
  await db.put('inspections', pkg.inspection);
  return pkg.inspection;
}

// ---------- Excel export in the same column layout as the master workbook ----------
export async function exportExcel(ins, checklist) {
  if (!window.XLSX) throw new Error('Excel library not loaded');
  const X = window.XLSX;
  const val = (part, key) => { const v = ins.ratings[`${part}:${key}`]; return v ? (RATING_INFO[v].excel || v) : ''; };
  const photoName = (part, key, i) => { const ids = ins.photos[`${part}:${key}`] || []; return ids[i] ? `${ins.id}_${ids[i]}.jpg` : ''; };

  const inspections = [[
    'ID', 'Rig ID No', 'Drilling Contractor', 'Rig Name', 'Inspection Type', 'Inspector', 'Inspection Date', 'GPS Location',
    'Mast Drawings Used in Inspection', 'Mast Position', 'Mast Nameplate', 'Component Numbers Present', 'Substructure Position',
    'Substructure Drawing Available', 'Substructure Assembly Drawings Used in Inspection', 'Substructure Nameplate on Structure',
    'Substructure Component Numbers Present', 'Status'],
  [ins.id, ins.rigId, ins.rig.contractor, ins.rig.name, ins.type, ins.inspector, ins.date,
    ins.gps ? `${ins.gps.lat.toFixed(6)}, ${ins.gps.lng.toFixed(6)}` : '',
    ins.conditions.mastDrawings, ins.conditions.mastPosition, ins.conditions.mastNameplate, ins.conditions.mastCompNums,
    ins.conditions.subPosition, ins.conditions.subDrawingAvail, ins.conditions.subDrawings, ins.conditions.subNameplate,
    ins.conditions.subCompNums, ins.status === 'complete' ? 'Complete' : 'In Progress']];

  function partSheet(part, headers) {
    const row = [uid(), ins.rigId, ins.id, ins.rig.contractor, ins.rig.name];
    // map photo columns: each photo field lists several header keys
    const photoCols = {};
    for (const sec of checklist[part]) for (const g of sec.groups) for (const it of g.items) {
      if (it.kind === 'photo') it.keys.forEach((k, i) => { photoCols[k] = [it.key, i]; });
    }
    for (const h of headers) {
      if (!h) { row.push(''); continue; }
      if (photoCols[h]) { row.push(photoName(part, ...photoCols[h])); continue; }
      const t = ins.text[`${part}:${h}`];
      if (t !== undefined) { row.push(t); continue; }
      row.push(val(part, h));
    }
    return [['ID', 'Rig ID No', 'Inspection ID', 'Drilling Contractor', 'Rig Name', ...headers], row];
  }

  // Findings use the same layout and photo names as the AppSheet sync (Notes holds the location text).
  const fh = ['ID', 'Inspection ID', 'Drilling Contractor', 'Rig Name', 'Inspection Date', 'Damage Type', 'Damage Description',
    'Damage Location', 'Damage Picture', 'Repair Picture', 'Notes', 'Status'];
  const { tables } = buildRows(JSON.parse(JSON.stringify(ins)), checklist);
  const findings = [fh, ...tables.Findings.map((f) => fh.map((h) => f[h] ?? ''))];

  const wb = X.utils.book_new();
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(inspections), 'Inspections');
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(partSheet('mast', checklist.mastHeaders)), 'Mast Inspection');
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(partSheet('sub', checklist.subHeaders)), 'Substructure Inspection');
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(findings), 'Findings');
  const out = X.write(wb, { bookType: 'xlsx', type: 'array' });
  download(`RigCheck_Rig${ins.rig.name}_${ins.date}.xlsx`.replace(/[^\w.\-]+/g, '_'),
    new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
}

export { nextDue };
