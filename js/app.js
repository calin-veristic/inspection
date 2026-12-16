import { CONFIG } from './config.js';
import { db, kvGet, kvSet, persist, setEnv, syncStore } from './db.js';
import {
  RATING_INFO, ISSUE, ACTION, MAST_POSITIONS, SUB_POSITIONS, INSPECTION_TYPES, AREAS, LOCATION_CHIPS,
  newInspection, stats, result, nextDue, issues, rigTitle, fmtDate, uid, today, rateItems, dueDates, certIssued,
  reapplyDefaults, setSection, defaultSectionsOff,
} from './model.js';
import { savePhoto, saveBlob, photoURL, exportPackage, importPackage, exportExcel } from './io.js';
import { SERIES, MODIFIERS, ROCKET, defaultSeries, seriesOf as rigSeries, seriesLabel } from './presets.js';
import { openMarkup, renderMarked } from './markup.js';
import { setBundleConfig, getConfig, getRaw, saveRaw, ping, cacheStats, clearCache, placeFromLink, countyFor, buildRows, sheetData, call } from './appsheet.js';
import * as sync from './sync.js';
import { fromSheet } from './sheetdata.js';
import { reportPdf } from './pdf.js';
import { takePhotos, framePhoto, canUseCamera } from './camera.js';
import { initFinding, openFinding } from './finding.js';
import { renderReport } from './report.js';
import { unlockSaved, unlock, signOut } from './crypto.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const app = $('#app');

const S = {
  checklist: null, rigs: [], history: {}, damage: {}, ins: null,
  tab: 'setup', filter: 'all', openSec: {}, xOpen: {}, itemIndex: [], search: '', contractor: 'All',
};

// ---------- icons (inline stroke SVG) ----------
const I = {
  back: '<path d="M15 18l-6-6 6-6"/>', plus: '<path d="M12 5v14M5 12h14"/>', cam: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  chev: '<path d="M6 9l6 6 6-6"/>', pin: '<path d="M12 21s7-6.1 7-11.5A7 7 0 0 0 5 9.5C5 14.9 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', flag: '<path d="M5 21V4h11l-2 4 2 4H5"/>', doc: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/>',
  down: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>', up: '<path d="M12 20V9M7 14l5-5 5 5M5 4h14"/>', trash: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  next: '<path d="M5 12h14M13 6l6 6-6 6"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>', search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.5-4.5"/>',
  wifi: '<path d="M2 9a15 15 0 0 1 20 0M5.5 12.5a10 10 0 0 1 13 0M9 16a5 5 0 0 1 6 0"/><circle cx="12" cy="19.5" r="1"/>',
  mast: '<path d="M9 21l3-18 3 18M10.2 14h3.6M10.8 9h2.4M7 21h10"/>', box: '<rect x="4" y="9" width="16" height="11"/><path d="M4 14.5h16M9 9v11M15 9v11"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  award: '<circle cx="12" cy="9" r="5.5"/><path d="M8.5 13.5L7 21l5-2.5 5 2.5-1.5-7.5"/>',
  rows: '<rect x="3" y="4" width="18" height="4" rx="1"/><rect x="3" y="10" width="18" height="4" rx="1"/><rect x="3" y="16" width="18" height="4" rx="1"/>',
  board: '<rect x="3" y="4" width="5" height="16" rx="1"/><rect x="9.5" y="4" width="5" height="11" rx="1"/><rect x="16" y="4" width="5" height="7" rx="1"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
  rig: '<path d="M8 21l4-18 4 18M9.3 15h5.4M10.3 10h3.4M6 21h12"/><circle cx="12" cy="3" r="1"/>',
  gear: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  img: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-8 8"/>',
  sync: '<path d="M20 11A8 8 0 0 0 5.3 6.3L3 8.5M4 13a8 8 0 0 0 14.7 4.7L21 15.5"/><path d="M3 4v4.5h4.5M21 20v-4.5h-4.5"/>',
  qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 17h4v4h-4z"/>',
  bug: '<path d="M8 8a4 4 0 0 1 8 0v1H8zM6 13h12M12 9v12M5 9l3 2M19 9l-3 2M5 20l3-3M19 20l-3-3"/><rect x="7" y="9" width="10" height="11" rx="5"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
  pen: '<path d="M4 20l4-1 11-11-3-3L5 16z"/>', send: '<path d="M4 12l16-8-6 16-2-6z"/>', sig: '<path d="M3 17c3-3 4-9 6-9s0 9 3 9 3-5 5-5 2 3 4 3"/>',
};
const logoImg = (cls = '') => `<img src="assets/logo-white.svg" alt="Veristic Manufacturing" class="logo-img on-dark ${cls}"><img src="assets/logo-full.svg" alt="Veristic Manufacturing" class="logo-img on-light ${cls}">`;
const icon = (n, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${I[n]}</svg>`;

window.__rcMore = (o) => { S.openMore = o; };
window.addEventListener('pagehide', () => flushSave());
document.addEventListener('visibilitychange', () => { if (document.hidden) flushSave(); });
const applyHand = () => document.body.classList.toggle('lefty', S.profile?.hand === 'left');

// ---------- boot ----------
async function boot() {
  const theme = await kvGet('theme', 'dark');
  document.documentElement.dataset.theme = theme;
  window.addEventListener('hashchange', route);
  window.addEventListener('online', netPill); window.addEventListener('offline', netPill);
  registerSW();
  setEnv((await getRaw()).mode);
  let data = null;
  try { data = await unlockSaved(); } catch (e) { /* no saved key or no data yet */ }
  if (data) await start(data); else renderLogin();
}

async function start(data) {
  const role = data.role || 'admin';
  Object.assign(S, { role, customer: data.contractor || null, displayName: data.displayName || '',
    checklist: data.checklist, bundle: { rigs: data.rigs, history: data.history, past: data.past }, damage: data.damage, pastCache: {} });
  setBundleConfig(data.appsheet);
  S.profile = await kvGet('profile', {});
  S.asMode = (await getRaw()).mode;
  await applySheet(await syncStore.get('sheet', null));
  if (role === 'admin') await sync.init(syncHooks);
  sync.subscribe(syncPill);
  // After each sync, check whether the AppSheet sheet changed (a quick "unchanged" answer most of the time).
  let lastSheetCheck = 0;
  sync.subscribe((st) => { if (st.state === 'idle' && st.last?.ok && Date.now() - lastSheetCheck > 90000) { lastSheetCheck = Date.now(); refreshSheet(); } });
  applyHand();
  initFinding({ S, icon, esc, save, toast, buzz, uid, hydrateThumbs, viewPhoto, markupLocation,
    pick: (target, camera) => getPhotos(target, { camera, multi: !target.endsWith(':loc') }),
    refresh: () => { if (S.tab === 'findings' || S.tab === 'setup') renderInspection(); else { rerenderChrome(); drawDock(); } } });
  document.body.classList.toggle('customer', role === 'customer');
  persist();
  route();
  if (role === 'admin') sync.syncNow('app opened');
  refreshSheet();
  checkForUpdate(false);
}

/** Rig names compared loosely: case, a leading "Rig" and leading zeros don't matter ("Rig 00101" = "101"). */
const rigKey = (n) => String(n ?? '').trim().toLowerCase().replace(/^rig\s*/, '').replace(/^0+(?=\d)/, '');

// ---------- records data: the AppSheet sheet (cached on the phone), falling back to the data built into the app ----------
async function applySheet(cache) {
  let src = S.bundle;
  if (cache?.tables) { try { src = fromSheet(cache.tables, S.checklist); S.sheetAt = cache.at; } catch (e) { sync.log(`Could not read the AppSheet data: ${e.message}`, 'error'); } }
  const userRigs = S.role === 'admin' ? await db.all('rigs') : [];
  const rigs = [...src.rigs];
  const add = (r) => {
    if (!r || !r.id) return;
    const i = rigs.findIndex((x) => x.id === r.id);
    if (i < 0) rigs.push(r);
    else if (rigs[i].name !== r.name && rigKey(rigs[i].name) === rigKey(r.name) && String(r.name).length > String(rigs[i].name).length) rigs[i] = { ...rigs[i], name: r.name };  // "00101" read back from Sheets as 101
  };
  userRigs.forEach(add);
  if (S.role === 'admin') (await db.all('inspections')).forEach((i) => add(i.rig && { ...i.rig, id: i.rigId || i.rig.id }));
  Object.assign(S, { rigs, history: src.history, past: src.past, pastCache: {} });
}
let sheetBusy = false;
async function refreshSheet(force) {
  if (sheetBusy || !navigator.onLine) return;
  const c = await getConfig(); if (!c.url || !(c.key || c.photoToken)) return;
  sheetBusy = true;
  try {
    const cache = await syncStore.get('sheet', null);
    const res = await sheetData(force ? 0 : cache?.stamp);
    if (res.unchanged) { cache.at = Date.now(); await syncStore.set('sheet', cache); S.sheetAt = cache.at; return; }
    const next = { stamp: res.stamp, at: Date.now(), tables: res.tables };
    await syncStore.set('sheet', next); await applySheet(next);
    sync.log(`Records updated from the AppSheet sheet (${res.tables.Inspections?.rows.length || 0} inspections)`);
    rerouteIfList();
  } catch (e) { sync.log(`Records not updated from AppSheet: ${e.message}`, 'error'); }
  finally { sheetBusy = false; }
}
/** Re-draw the current screen if it's a list (Home, Records, portal) so new data shows. */
let rerouteT;
function rerouteIfList() {
  clearTimeout(rerouteT);
  rerouteT = setTimeout(() => { const h = location.hash.replace(/^#\/?/, '').split('/')[0]; if (['', 'records', 'debug'].includes(h) || S.role === 'customer') route(); }, 250);
}

// ---------- sync hooks ----------
const syncHooks = {
  user: () => ({ name: S.profile?.name || '', email: S.profile?.email || '' }),
  appsheet: (ins) => {
    const { tables, photos } = buildRows(JSON.parse(JSON.stringify(ins)), S.checklist, { inspectorEmail: ins.inspectorEmail || '' });
    return { tables, photos, known: !!ins.appsheet?.sent };
  },
  email: async (ins, meta) => {
    if (!(await kvGet('emailOnCheck', true))) return null;
    const key = `${ins.review.name}|${ins.review.date}|${ins.review.at || ''}`;
    if (meta && meta.emailKey === key && meta.emailedAt) return null;
    const to = [ins.inspectorEmail, ins.review.email].filter(Boolean);
    if (!to.length) return null;
    const name = reportName(ins);
    let files = [];
    try { files = await docFiles(ins, { report: true, cert: true }); } catch (e) { sync.log(`PDF not made for rig ${ins.rig.name}: ${e.message} — emailing without it`, 'error'); }
    const pdf = files.length;
    return { key, to, files,
      subject: `${name} — checked`,
      body: `<p>Rig ${esc(ins.rig.name)} (${esc(ins.rig.contractor)}) ${esc(ins.type)} inspection of ${fmtDate(ins.date)} was checked by ${esc(ins.review.name)} on ${fmtDate(ins.review.date)}.</p>
        <p>Inspector: ${esc(ins.inspector)}${ins.inspectorEmail ? ` (${esc(ins.inspectorEmail)})` : ''}<br>${pdf ? 'The report' + (certIssued(ins, result(ins, stats(ins, S.checklist))) ? ' and certificate are' : ' is') + ' attached.' : 'The PDF could not be made on the phone — open the inspection in RigCheck to print it.'}</p>
        <p style="color:#888">Sent by RigCheck · Veristic Manufacturing</p>` };
  },
  merge: (server, local) => mergeTwo(server, local),
  onRemote: (ids) => {
    syncStore.get('sheet', null).then(applySheet).catch(() => {});
    if (S.ins && ids.includes(S.ins.id) && location.hash.startsWith(`#/i/${S.ins.id}`)) {
      db.get('inspections', S.ins.id).then((fresh) => {
        if (!fresh) { toast('This inspection was deleted on another phone'); S.ins = null; go('#/'); return; }
        if (S.readOnly || !sync.isDirty(fresh.id)) { S.ins = fresh; if (!location.hash.endsWith('/report')) renderInspection(); }
      });
    }
    rerouteIfList();
    fixIdClashes(ids);
  },
  onBlocked: (id, meta) => blockedDialog(id, meta),
  onResume: (id, r) => lockChanged(id, r.editable, r.meta),
  onLockLost: (id, meta) => lockChanged(id, false, meta),
};

/** The editing lock changed while the inspection is open (came back to the app, or someone took over). */
async function lockChanged(id, editable, meta) {
  if (S.ins?.id !== id || !location.hash.startsWith(`#/i/${id}`)) return;
  const was = S.readOnly; S.readOnly = !editable; S.lockMeta = meta || sync.metaFor(id);
  const fresh = await db.get('inspections', id); if (fresh && (S.readOnly || !sync.isDirty(id))) S.ins = fresh;
  if (was !== S.readOnly) { if (S.readOnly) toast(`${S.lockMeta?.lockUser || 'Someone else'} is editing this now — read-only`, 4500); if (!location.hash.endsWith('/report')) renderInspection(); }
}

/** Combine two copies of one inspection after a conflict: nothing is dropped, the worst rating wins. */
function mergeTwo(server, local) {
  const base = JSON.parse(JSON.stringify(server));
  const o = local;
  for (const [k, v] of Object.entries(o.ratings || {})) {
    if (!base.ratings[k] || RANK[v] > RANK[base.ratings[k]]) { base.ratings[k] = v; if (o.auto?.[k]) base.auto[k] = o.auto[k]; else if (base.auto) delete base.auto[k]; }
  }
  for (const [k, v] of Object.entries(o.notes || {})) if (v && !(base.notes[k] || '').includes(v)) base.notes[k] = [base.notes[k], v].filter(Boolean).join('; ');
  for (const [k, v] of Object.entries(o.text || {})) if (v && !(base.text[k] || '').includes(v)) base.text[k] = [base.text[k], v].filter(Boolean).join('\n');
  for (const [k, v] of Object.entries(o.photos || {})) base.photos[k] = [...new Set([...(base.photos[k] || []), ...v])];
  for (const f of o.findings || []) { const i = base.findings.findIndex((x) => x.id === f.id); if (i < 0) base.findings.push(f); else if ((f.updated || 0) > (base.findings[i].updated || 0)) base.findings[i] = f; }
  for (const c of o.carried || []) { const bc = (base.carried || []).find((x) => x.id === c.id); if (bc && !bc.verify && c.verify) bc.verify = c.verify; }
  for (const [k, v] of Object.entries(o.conditions || {})) if (base.conditions[k] == null || base.conditions[k] === '') base.conditions[k] = v;
  base.repairs = { ...(o.repairs || {}), ...(base.repairs || {}) };
  base.gps ||= o.gps; base.place ||= o.place;
  base.sectionsOff = (base.sectionsOff || []).filter((x) => (o.sectionsOff || []).includes(x));
  if (!base.review && o.review) base.review = o.review;
  if (o.status === 'complete' && base.status !== 'complete') Object.assign(base, { status: 'complete', signature: o.signature, inspectorStamp: o.inspectorStamp, inspectorLicense: o.inspectorLicense, inspectorEmail: o.inspectorEmail, inspector: o.inspector });
  base.appsheet = { ...(o.appsheet || {}), ...(base.appsheet || {}) };
  base.updated = Date.now();
  return base;
}

/** The server found one of our AppSheet row IDs already used: pick new ones (once) and save again. */
async function fixIdClashes(ids) {
  for (const id of ids) {
    const m = sync.metaFor(id); const err = String(m?.appsheetError || '');
    if (!/^ID clash: /.test(err) || sync.lockedByOther(id)) continue;
    const ins = await db.get('inspections', id); if (!ins) continue;
    const bad = err.slice(10).split(',');
    ins.appsheet ||= {};
    if (bad.includes(ins.appsheet.insId || ins.id)) ins.appsheet.insId = uid();
    if (bad.includes(ins.appsheet.mastRowId)) ins.appsheet.mastRowId = uid();
    if (bad.includes(ins.appsheet.subRowId)) ins.appsheet.subRowId = uid();
    ins.findings.forEach((f) => { if (bad.includes(f.asId || f.id)) f.asId = uid(); });
    await db.put('inspections', ins);
    sync.log(`Rig ${ins.rig.name}: AppSheet row ID already used — picked new IDs and saved again`, 'warn');
  }
}

function blockedDialog(id, meta) {
  if (document.querySelector('.blocked-dlg')) return;
  const w = document.createElement('div'); w.className = 'qf-wrap blocked-dlg';
  w.innerHTML = `<div class="qf done" role="dialog"><div class="qf-saved">${icon('lock')}<b>${esc(meta.lockUser || 'Someone')} took over Rig ${esc(meta.rig)}</b></div>
    <p class="muted" style="padding:0 18px">Your latest changes on this phone are not on the server. Take it back (their edits since then are merged with yours), or drop your changes and use their version.</p>
    <div class="qf-again"><button class="btn primary xl" data-c="mine">Take it back — keep my changes</button><button class="btn ghost xl" data-c="theirs">Use their version</button></div></div>`;
  document.body.appendChild(w); requestAnimationFrame(() => w.classList.add('in'));
  w.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-c]'); if (!b) return; w.remove();
    await sync.resolveBlocked(id, b.dataset.c === 'mine');
    if (S.ins?.id === id) { S.ins = await db.get('inspections', id); S.readOnly = b.dataset.c !== 'mine'; S.lockMeta = sync.metaFor(id); if (S.ins) renderInspection(); }
  });
}

/** File name for printing / emailing: customer, rig, CAT type + ID, COI + certificate number (same as the report's title). */
function reportName(ins) {
  const res = result(ins, stats(ins, S.checklist)); const r = ins.rig;
  const safe = (x) => String(x ?? '').replace(/[^\p{L}\p{N} ._-]/gu, '').trim();
  const certNo = `${(r.contractor || 'XX').slice(0, 3).toUpperCase()}${r.name}-${ins.date.replace(/-/g, '').slice(2)}`;
  return [safe(r.contractor), `Rig ${safe(r.name)}`, `${safe(ins.type).toUpperCase()} ${ins.id}`, certIssued(ins, res) ? `COI ${safe(certNo)}` : ''].filter(Boolean).join(' - ');
}

// ---------- DOCUMENTS: report and certificate as separate PDFs, and emailing them ----------
/** Base64 PDFs for an inspection: [{ name, data }]. The certificate is only included when one was issued. */
async function docFiles(ins, { report = true, cert = true } = {}) {
  const res = result(ins, stats(ins, S.checklist)); const hasCert = certIssued(ins, res);
  const base = reportName({ ...ins, certMode: 'none' });            // customer - rig - CAT type id
  const certNo = `${(ins.rig.contractor || 'XX').slice(0, 3).toUpperCase()}${ins.rig.name}-${ins.date.replace(/-/g, '').slice(2)}`;
  const out = [];
  if (report) out.push({ name: `${base}${hasCert ? ' - Report' : ''}.pdf`, data: await reportPdf(ins, { S, esc, photoURL }, 'report') });
  if (cert && hasCert) out.push({ name: `${base} - COI ${certNo.replace(/[^\p{L}\p{N} ._-]/gu, '')}.pdf`, data: await reportPdf(ins, { S, esc, photoURL }, 'cert') });
  return out;
}

async function insFor(src, id) {
  if (src === 'App') return (S.ins?.id === id ? S.ins : null) || db.get('inspections', id);
  return pastInspection(id);
}

/** Email the report and/or certificate of one inspection, with your own subject and message. */
async function emailDialog(src, id) {
  if (S.role !== 'admin') return;
  const ins = await insFor(src, id); if (!ins) { toast('Inspection not found'); return; }
  const res = result(ins, stats(ins, S.checklist)); const hasCert = certIssued(ins, res);
  const last = await kvGet('lastEmailTo', '');
  const w = document.createElement('div'); w.className = 'qf-wrap email-dlg';
  w.innerHTML = `<form class="qf done" role="dialog" style="padding:6px 16px 16px">
    <div class="qf-saved">${icon('mail')}<b>Email documents</b><span>Rig ${esc(ins.rig.name)} · ${esc(ins.rig.contractor)} · ${esc(ins.type)} · ${fmtDate(ins.date)}</span></div>
    <label class="field"><span>To <small class="muted">(separate several with commas)</small></span><input name="to" type="email" multiple inputmode="email" autocomplete="email" value="${esc(last)}" placeholder="name@company.com" required></label>
    <label class="field"><span>Subject</span><input name="subject" value="${esc(`${ins.rig.contractor} - Rig ${ins.rig.name} - ${ins.type} inspection ${fmtDate(ins.date)}`)}"></label>
    <label class="field"><span>Message</span><textarea name="message" rows="5">${esc(`Hello,\n\nPlease find attached the API RP 4G ${ins.type} inspection ${hasCert ? 'report and certificate' : 'report'} for Rig ${ins.rig.name}, inspected ${fmtDate(ins.date)}.\n\nBest regards,\n${S.profile?.name || ''}\nVeristic Manufacturing`)}</textarea></label>
    <div class="field"><span>Attach</span>
      <label class="chk"><input type="checkbox" name="report" checked> Inspection report (PDF)</label>
      ${hasCert ? '<label class="chk"><input type="checkbox" name="cert" checked> Certificate of inspection (PDF)</label>' : '<p class="muted sm">No certificate was issued for this inspection.</p>'}
    </div>
    <div class="actions row"><button type="button" class="btn ghost" data-c="close">Cancel</button><button type="submit" class="btn primary grow">${icon('send')} Send</button></div>
    <p class="muted sm">Sent from the Google account that runs the RigCheck server. Needs signal.</p>
  </form>`;
  document.body.appendChild(w); requestAnimationFrame(() => w.classList.add('in'));
  const f = w.querySelector('form');
  w.addEventListener('click', (e) => { if (e.target.closest('[data-c="close"]') || e.target === w) w.remove(); });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!navigator.onLine) { toast('Emailing needs signal'); return; }
    const want = { report: f.report.checked, cert: !!f.cert?.checked };
    if (!want.report && !want.cert) { toast('Pick at least one document'); return; }
    const btn = f.querySelector('[type="submit"]'); btn.disabled = true; btn.textContent = 'Making PDFs…';
    try {
      const files = await docFiles(ins, want);
      btn.textContent = 'Sending…';
      const dev = await sync.device();
      const r = await call('email', { to: f.to.value, subject: f.subject.value, message: f.message.value, files, id: ins.id, user: S.profile?.name || dev.name, device: dev.id }, { timeout: 120000 });
      await kvSet('lastEmailTo', f.to.value);
      w.remove(); toast(`Sent to ${r.to.join(', ')}`, 4000);
      sync.log(`Emailed ${files.map((x) => x.name).join(' + ')} to ${r.to.join(', ')}`);
    } catch (err) { toast(`Not sent: ${err.message}`, 5000); btn.disabled = false; btn.innerHTML = `${icon('send')} Send`; }
  });
}

// ---------- CONTINUE AN INSPECTION STARTED IN APPSHEET ----------
/**
 * Turns an in-progress AppSheet inspection into a RigCheck inspection. It keeps AppSheet's own row IDs
 * (inspection, mast row, substructure row, findings) so that when it's checked the server updates those same rows
 * instead of adding new ones. Photos already in AppSheet stay where they are.
 */
async function continuePast(id) {
  if (S.role !== 'admin') return;
  await sync.syncNow('before continuing an AppSheet inspection');
  const mine = (await db.all('inspections')).find((i) => !i.deleted && (i.appsheet?.insId === id || i.id === id));
  if (mine) { toast('Already continued in RigCheck — opening it'); go(`#/i/${mine.id}/mast`); return; }
  const p = S.past.find((x) => x.id === id); const src = pastInspection(id);
  if (!p || !src) { toast('Inspection not found'); return; }
  if (!confirm(`Continue Rig ${p.rig.name} (${fmtDate(p.date)}) in RigCheck?\n\nFrom now on finish it in RigCheck only — don't keep editing it in AppSheet, or one will overwrite the other. When it's checked, RigCheck updates the same AppSheet rows (no duplicate).`)) return;
  const rig = S.rigs.find((r) => r.id === p.rigId) || p.rig;
  const now = Date.now();
  const ins = {
    id: uid(), created: now, updated: now, status: 'draft',
    rigId: p.rigId, rig: { ...rig }, type: p.type || 'Cat III', date: p.date, inspector: S.profile?.name || p.inspector || '',
    gps: p.gps || null, previous: null,
    conditions: { mastPosition: '', subPosition: '', mastNameplate: null, mastCompNums: null, mastDrawings: null, subNameplate: null, subCompNums: null, subDrawingAvail: null, subDrawings: null, ...(p.conditions || {}) },
    ratings: { ...src.ratings }, auto: {}, hints: {}, sectionsOff: [], notes: {}, text: { ...(p.text || {}) }, photos: JSON.parse(JSON.stringify(src.photos || {})),
    findings: src.findings.map((f) => ({ ...f, asId: f.id, id: uid(), updated: now })), carried: [], signature: null, completedAt: null,
    appsheet: { insId: id, mastRowId: p.mastRowId || undefined, subRowId: p.subRowId || undefined, sent: { imported: now } },
    importedFrom: { id, at: now },
  };
  await db.put('inspections', ins);
  S.ins = ins; S.openSec = {}; S.readOnly = false; sync.beginEdit(ins.id);
  sync.log(`Continued AppSheet inspection ${id} (rig ${p.rig.name}) in RigCheck as ${ins.id}`);
  toast(`Rig ${p.rig.name} — continue where AppSheet left off`, 4000);
  go(`#/i/${ins.id}/mast`);
}

// ---------- RIG LOOKUP ----------
function renderRigs() {
  const contractors = ['All', ...new Set(S.rigs.map((r) => r.contractor))];
  S.rigQ ??= ''; S.rigC ??= S.role === 'customer' ? 'All' : 'All';
  app.innerHTML = `${S.role === 'customer' ? topbarCustomer() : topbar()}
  <main class="wrap">
    <a class="back" href="#/">${icon('back')} Home</a>
    <h1 class="page-title">Look up a rig</h1>
    <div class="search">${icon('search')}<input id="rq" type="search" placeholder="Rig number, serial or contractor" value="${esc(S.rigQ)}" autocomplete="off"></div>
    ${contractors.length > 2 ? `<div class="chips scroll">${contractors.map((c) => `<button class="chip-btn ${S.rigC === c ? 'on' : ''}" data-rc="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''}
    <div id="rlist" class="riglist"></div>
  </main>`;
  netPill();
  const draw = () => {
    const q = S.rigQ.toLowerCase(); const k = rigKey(S.rigQ);
    const rigs = S.rigs.filter((r) => (S.rigC === 'All' || r.contractor === S.rigC)
      && (!q || rigKey(r.name).startsWith(k) || [r.name, r.contractor, r.mastSerial, r.subSerial].join(' ').toLowerCase().includes(q)))
      .sort((a, b) => a.contractor.localeCompare(b.contractor) || (parseFloat(a.name) - parseFloat(b.name)) || String(a.name).localeCompare(String(b.name)));
    $('#rlist').innerHTML = rigs.map((r) => {
      const dd = dueDates(r.id, S.past); const days = dd.cat3 ? Math.round((new Date(dd.cat3) - Date.now()) / 864e5) : null;
      return `<a class="card rig-card" href="#/rig/${encodeURIComponent(r.id)}">
        <div class="rig-no"><small>Rig</small>${esc(r.name)}</div>
        <div class="rig-info"><b>${esc(r.contractor)} <span class="schip">${esc(seriesLabel(rigSeries(r)))}</span></b>
          <span class="mono sm">${esc(r.mastSerial || '—')} / ${esc(r.subSerial || '—')}</span></div>
        <div class="rig-last">${days == null ? '<small>No Cat III</small>' : `<small>Cat III due</small><span class="${days < 0 ? 'err-text' : days < 90 ? 'warn-text' : ''}">${fmtDate(dd.cat3)}</span>`}</div>
      </a>`;
    }).join('') || '<div class="empty">No rigs match.</div>';
  };
  draw();
  $('#rq').addEventListener('input', (e) => { S.rigQ = e.target.value; draw(); });
  $$('[data-rc]').forEach((b) => b.addEventListener('click', () => { S.rigC = b.dataset.rc; renderRigs(); }));
}
const topbarCustomer = () => topbar();

async function renderRig(id) {
  const rig = S.rigs.find((r) => r.id === id);
  if (!rig) { app.innerHTML = `${topbar()}<main class="wrap"><a class="back" href="#/rigs">${icon('back')} Rigs</a><div class="empty">Rig not found.</div></main>`; return; }
  S.lastList = `#/rig/${encodeURIComponent(id)}`;
  const local = S.role === 'admin' ? (await db.all('inspections')).filter((i) => !i.deleted && (i.rigId || i.rig?.id) === id) : [];
  const inApp = new Set(local.map((i) => i.appsheet?.insId || i.id));
  const rows = [...local.map((i) => ({ ins: i, src: 'App' })), ...S.past.filter((p) => p.rigId === id && !inApp.has(p.id)).map((p) => ({ ins: pastInspection(p.id), src: 'AppSheet' }))]
    .sort((a, b) => (a.ins.date < b.ins.date ? 1 : -1));
  const dd = dueDates(id, S.past); const now = Date.now();
  const days = (d) => (d ? Math.round((new Date(d) - now) / 864e5) : null);
  const dueTxt = (d) => { const n = days(d); return d ? `${fmtDate(d)} <span class="${n < 0 ? 'err-text' : n < 90 ? 'warn-text' : 'muted'}">(${n < 0 ? `${-n} days overdue` : `in ${n} days`})</span>` : '<span class="muted">—</span>'; };
  const lastOf = (t) => rows.find((x) => x.ins.type === t && (x.src === 'App' ? x.ins.review : x.ins.status === 'Complete'));
  const spec = (k, label) => { const v = rig[k]; return v === null || v === undefined || v === '' ? '' : `<div><dt>${esc(label)}</dt><dd>${esc(v)}${/Load/.test(label) ? ' kip' : ''}</dd></div>`; };
  const status = (x) => (x.src === 'App' ? (x.ins.review ? 'Checked' : x.ins.status === 'complete' ? 'Ready for check' : 'In progress') : x.ins.status);
  app.innerHTML = `${topbar()}
  <main class="wrap rig-page">
    <a class="back" href="#/rigs" data-act="back">${icon('back')} Back</a>
    <div class="rig-hero card"><div class="rig-no big"><small>Rig</small>${esc(rig.name)}</div>
      <div><h1>${esc(rig.contractor)}</h1><span class="schip">${esc(seriesLabel(rigSeries(rig)))}${rig.modifier ? ` · ${esc(rig.modifier)}` : ''}</span>
      <div class="mono sm muted">Mast ${esc(rig.mastSerial || '—')} · Sub ${esc(rig.subSerial || '—')}</div></div></div>
    <section class="card"><h2>Due dates</h2>
      <dl class="kv2"><dt>Next Cat III</dt><dd>${dueTxt(dd.cat3)}</dd><dt>Next Cat IV</dt><dd>${dueTxt(dd.cat4)}</dd>
        <dt>Last Cat III</dt><dd>${lastOf('Cat III') ? fmtDate(lastOf('Cat III').ins.date) : '—'}</dd><dt>Last Cat IV</dt><dd>${lastOf('Cat IV') ? fmtDate(lastOf('Cat IV').ins.date) : '—'}</dd></dl>
      ${S.role === 'admin' ? `<button class="btn primary" data-act="rig-start" data-rig="${esc(rig.id)}">${icon('plus')} Start an inspection</button>` : ''}
    </section>
    <section class="card"><h2>Inspections · ${rows.length}</h2>
      ${rows.length ? `<div class="rig-ins">${rows.map((x) => {
        const st = stats(x.ins, S.checklist); const res = st.done ? result(x.ins, st) : null; const done = status(x) === 'Complete' || status(x) === 'Checked';
        const href = x.src === 'App' ? `#/i/${x.ins.id}/review` : `#/past/${x.ins.id}`;
        return `<div class="ri-row"><a href="${href}" class="ri-main"><b>${fmtDate(x.ins.date)} · ${esc(x.ins.type || '—')}</b>
          <span class="muted sm">${esc(x.ins.inspector || '—')} · ${x.ins.findings.length} finding${x.ins.findings.length === 1 ? '' : 's'}${x.ins.findings.filter((f) => f.status !== 'Repaired').length ? ` (${x.ins.findings.filter((f) => f.status !== 'Repaired').length} open)` : ''}</span></a>
          <span class="ri-side">${x.src === 'AppSheet' && !done && S.role === 'admin' ? `<button class="btn primary sm" data-act="continue-past" data-id="${esc(x.ins.id)}">Continue</button>` : ''}${done && res ? `<span class="chip t-${res.tone}">${{ ok: 'Fit', m: 'Conditions', x: 'Not fit' }[res.tone]}</span>` : `<span class="chip draft">${esc(status(x))}</span>`}
            ${done ? `<a class="iconbtn sm" href="${x.src === 'App' ? `#/i/${x.ins.id}/report` : `#/past/${x.ins.id}`}" title="Documents">${icon('doc')}</a>${S.role === 'admin' ? `<button class="iconbtn sm" data-act="email-doc" data-src="${x.src}" data-id="${esc(x.ins.id)}" title="Email documents">${icon('mail')}</button>` : ''}` : ''}</span></div>`;
      }).join('')}</div>` : '<p class="muted">No inspections on record.</p>'}
    </section>
    <section class="card"><h2>Specs</h2><dl class="specs">
      ${RIG_FIELDS.filter(([k]) => !['contractor', 'name', 'series', 'modifier'].includes(k)).map(([k, l]) => spec(k, l)).join('') || '<p class="muted">No specs recorded.</p>'}
    </dl></section>
  </main>`;
  netPill();
}

async function renderLogin(err) {
  const last = await kvGet('user', '');
  app.innerHTML = `<main class="login">
    <form class="login-card ${err ? 'shake' : ''}" id="login" autocomplete="on">
      ${logoImg('lg')}
      <h1>${CONFIG.appName}</h1>
      <p class="muted">${CONFIG.standard} inspections · sign in to unlock rig data</p>
      <label class="field"><span>Username</span><input name="user" autocomplete="username" autocapitalize="none" value="${esc(last)}" required></label>
      <label class="field"><span>Password</span><input name="pass" type="password" autocomplete="current-password" required></label>
      <label class="remember"><input type="checkbox" name="remember" checked> Keep me signed in on this device</label>
      ${err ? `<div class="login-err">${esc(err)}</div>` : ''}
      <button class="btn primary block xl" type="submit">Sign in</button>
      <p class="muted sm">Works offline once you've signed in here with signal.</p>
    </form></main>`;
  const f = $('#login');
  (last ? f.pass : f.user).focus();
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('button[type="submit"]', f); btn.disabled = true; btn.textContent = 'Unlocking…';
    try {
      const data = await unlock(f.user.value, f.pass.value, f.remember.checked);
      await start(data);
    } catch (er) {
      renderLogin(er.message === 'bad-login' ? 'Wrong username or password.' : 'Could not load the app data. Connect once to download it, then try again.');
    }
  });
}

function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('sw.js').then((reg) => {
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w.addEventListener('statechange', () => {
        if (w.state === 'installed' && navigator.serviceWorker.controller) toast('Update ready — reopen the app to load it.', 6000);
        if (w.state === 'activated' && !navigator.serviceWorker.controller) toast('Ready to work offline');
      });
    });
  }).catch(() => {});
}

let deferredInstall = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; const b = $('#install'); if (b) b.hidden = false; });

// ---------- routing ----------
async function route() {
  if (!S.checklist) return renderLogin();
  flushSave();
  document.title = CONFIG.appName;
  const parts = location.hash.replace(/^#\/?/, '').split('/');
  document.body.classList.remove('print-mode');
  if (parts[0] === 'records') return renderRecords();
  if (parts[0] === 'past' && parts[1]) {
    const ins = pastInspection(parts[1]); if (!ins) { go('#/records'); return; }
    document.body.classList.add('print-mode');
    const back = S.lastList || '#/records';
    const unfinished = !/^complete$/i.test(ins.status || '');
    await renderReport(app, { ...S, ins }, { esc, photoURL, back, certOnly: parts[2] === 'cert', email: S.role === 'admin' && !unfinished ? `data-src="AppSheet" data-id="${esc(ins.id)}"` : '' });
    if (S.role === 'admin' && unfinished) {
      const mine = (await db.all('inspections')).find((i) => !i.deleted && i.appsheet?.insId === ins.id);
      $('.rp-toolbar .grow')?.insertAdjacentHTML('afterend', mine ? `<a class="btn primary" href="#/i/${mine.id}/review">Open in RigCheck</a>` : `<button class="btn primary" data-act="continue-past" data-id="${esc(ins.id)}">Continue in RigCheck</button>`);
    }
    return;
  }
  if (S.ins && !(parts[0] === 'i' && parts[1] === S.ins.id)) { sync.endEdit(S.ins.id); S.readOnly = false; S.ins = null; }
  if (parts[0] === 'rigs') return renderRigs();
  if (parts[0] === 'rig' && parts[1]) return renderRig(decodeURIComponent(parts[1]));
  if (S.role === 'customer') { if (parts[0] === 'settings') return renderSettings(); if (parts[0] === 'debug') return renderDebug(); return renderCustomerHome(); }
  if (parts[0] === 'new') return renderNew();
  if (parts[0] === 'settings') return renderSettings();
  if (parts[0] === 'debug') return renderDebug();
  if (parts[0] === 'setup' || location.hash.startsWith('#setup=')) return renderSetupLink();
  if (parts[0] === 'add-rig') return renderAddRig();
  if (parts[0] === 'i' && parts[1]) {
    if (!S.ins || S.ins.id !== parts[1]) {
      S.ins = await db.get('inspections', parts[1]);
      S.openSec = {}; S.filter = 'all';
      if (!S.ins) { location.hash = '#/'; return; }
      openForEdit(S.ins.id);
    }
    if (parts[2] === 'report') { document.body.classList.add('print-mode'); return renderReport(app, S, { esc, photoURL, back: `#/i/${S.ins.id}/review`, openHref: `#/i/${S.ins.id}/review`, email: `data-src="App" data-id="${esc(S.ins.id)}"` }); }
    S.tab = parts[2] || 'setup';
    return renderInspection();
  }
  return renderHome();
}
const go = (h) => { location.hash = h; };

/** Ask for the editing lock. Shows the inspection right away; switches to read-only if someone else is editing. */
async function openForEdit(id, force = false) {
  S.readOnly = sync.lockedByOther(id) && !force; S.lockMeta = sync.metaFor(id);
  if (S.role !== 'admin') { S.readOnly = true; return; }
  const r = await sync.beginEdit(id, { force });
  if (S.ins?.id !== id) return;
  const was = S.readOnly;
  S.readOnly = !r.editable; S.lockMeta = r.meta || sync.metaFor(id);
  const fresh = await db.get('inspections', id);
  const newer = fresh && fresh.updated !== S.ins.updated;
  if (fresh) S.ins = fresh;
  if ((was !== S.readOnly || newer || force) && location.hash.startsWith(`#/i/${id}`) && !location.hash.endsWith('/report')) renderInspection();
}

/** Who holds the editing lock, for the read-only banner. */
function lockBanner() {
  if (!S.readOnly) return '';
  const m = S.lockMeta || {};
  const who = m.lockUser || 'Someone';
  return `<div class="ro-banner">${icon('lock')}<div><b>Read-only — ${esc(who)} is editing this</b><span class="muted sm">since ${m.lockAt ? new Date(m.lockAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '—'}${m.lockAt && Date.now() - m.lockAt > 864e5 ? ` on ${fmtDate(new Date(m.lockAt).toISOString().slice(0, 10))}` : ''}. You see their changes as they save.</span></div>
    <button class="btn ghost sm" data-act="takeover">Take over</button></div>`;
}

// ---------- shared chrome ----------
function topbar(inner = '') {
  return `<header class="topbar">
    <a class="brand" href="#/">${logoImg()}<span><b>${CONFIG.appName}</b><small>${S.role === 'customer' ? esc(S.displayName) + ' · portal' : CONFIG.standard + ' inspections'}</small></span></a>
    <div class="top-actions">${inner}
      <a class="btn ghost sm hide-xs" href="#/records">${icon('list')} Records</a>
      <a class="net" id="net" href="#/debug" title="Sync status"></a>
      <button class="iconbtn" data-act="theme" aria-label="Toggle sunlight mode">${icon('sun')}</button>
      <a class="iconbtn" href="#/settings" aria-label="Settings" title="Settings">${icon('gear')}</a>
    </div></header>`;
}
function netPill() { syncPill(sync.status()); }
const ago = (t) => { const s = Math.round((Date.now() - t) / 1000); return s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : fmtDate(new Date(t).toISOString().slice(0, 10)); };
function syncPill(st) {
  for (const el of $$('#net, .net-pill')) {
    const env = st.env === 'LIVE' ? '<i class="envtag live">LIVE</i>' : '<i class="envtag">TEST</i>';
    const map = {
      off: ['off', 'Not connected'], offline: ['off', st.pending ? `Offline · ${st.pending} to send` : 'Offline'],
      syncing: ['busy', 'Syncing…'], error: ['err', 'Sync problem'],
      idle: ['on', st.pending ? `${st.pending} to send` : st.last?.at ? `Synced ${ago(st.last.at)}` : 'Online'],
    };
    const [cls, txt] = S.role === 'customer' ? (navigator.onLine ? ['on', 'Online'] : ['off', 'Offline']) : map[st.state] || map.idle;
    el.className = `net ${cls} ${el.classList.contains('net-pill') ? 'net-pill' : ''}`;
    el.innerHTML = `${icon(st.state === 'syncing' ? 'sync' : 'wifi')}<span>${txt}</span>${S.role === 'admin' ? env : ''}`;
  }
}

let toastT;
function toast(msg, ms = 2600) {
  let t = $('#toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms);
}
const buzz = () => { try { navigator.vibrate && navigator.vibrate(8); } catch (e) { /* no-op */ } };

let saveT; let pendingSave = null;
// Write a pending (debounced) save right away — used before leaving a screen so nothing is lost.
function flushSave() { if (saveT) { clearTimeout(saveT); saveT = null; pendingSave && pendingSave(); } }
function save(now = false) {
  if (!S.ins) return;
  if (S.readOnly) { toast('Read-only — someone else is editing this inspection'); return; }
  S.ins.updated = Date.now();
  clearTimeout(saveT);
  const doSave = () => db.put('inspections', S.ins).then(() => { const s = $('#saved'); if (s) { s.textContent = 'Saved'; s.classList.add('flash'); setTimeout(() => s.classList.remove('flash'), 600); } });
  if (now) { saveT = null; return doSave(); }
  saveT = setTimeout(() => { saveT = null; doSave(); }, 350);
  pendingSave = doSave;
}

// ---------- HOME ----------
async function renderHome() {
  const list = (await db.all('inspections')).filter((i) => !i.deleted).sort((a, b) => b.updated - a.updated);
  const open = list.filter((i) => i.status !== 'complete');
  const ready = list.filter((i) => i.status === 'complete' && !i.review);
  const notIn = list.filter((i) => i.review && appsheetState(i).state !== 'ok');
  const due = dueList().slice(0, 5);
  app.innerHTML = `${topbar('<button class="btn ghost sm" id="install" hidden data-act="install">Install app</button>')}
  <main class="wrap home">
    ${open.length ? `<section class="cont">${open.map((i) => { const lk = sync.lockedByOther(i.id) ? sync.metaFor(i.id) : null; return `<div class="card cont-card">
        <a class="cont-main" href="#/i/${i.id}/${S.lastTab?.[i.id] || 'findings'}"><small>${lk ? `${icon('lock')} ${esc(lk.lockUser)} is editing` : 'Continue'}</small><b>Rig ${esc(i.rig.name)}</b>
          <span class="muted sm">${esc(i.rig.contractor)} · ${fmtDate(i.date)}${i.inspector ? ` · ${esc(i.inspector)}` : ''} · ${i.findings.length} finding${i.findings.length === 1 ? '' : 's'} · ${stats(i, S.checklist).pct}% rated</span></a>
        ${lk ? '' : `<button class="btn primary cont-add" data-act="quick-finding" data-id="${i.id}">${icon('plus')} Finding</button>`}</div>`; }).join('')}</section>` : ''}

    <section class="quickstart card">
      <label for="rigno"><b>Start an inspection</b><span class="muted sm">Type the rig number — everything else fills in.</span></label>
      <div class="qs-row"><input id="rigno" inputmode="numeric" placeholder="Rig #" autocomplete="off" enterkeyhint="go"><button class="btn primary" data-act="rigno-go">${icon('next')}</button></div>
      <div id="rigno-hits" class="qs-hits"></div>
      <a class="link sm" href="#/new">Browse all rigs</a>
    </section>

    <section id="checks">${ready.length ? `<div class="row-head"><h2>Ready for check</h2><span class="muted sm">${ready.length} waiting</span></div>
      <div class="cards">${ready.map(insCard).join('')}</div>` : ''}</section>

    ${notIn.length ? `<section><div class="row-head"><h2>Not in AppSheet yet</h2><a class="link sm" href="#/debug">Details</a></div>
      <div class="cards">${notIn.map((i) => { const a = appsheetState(i); return `<a class="card ins-card" href="#/i/${i.id}/review">
        <div class="ins-top"><div><b>Rig ${esc(i.rig.name)}</b><span class="muted"> · ${esc(i.rig.contractor)}</span></div><span class="chip ${a.state === 'error' ? 'x' : 'm'}">${esc(a.short)}</span></div>
        <div class="muted sm">${esc(a.long)}</div></a>`; }).join('')}</div></section>` : ''}

    ${due.length ? `<section>
      <div class="row-head"><h2>Coming due</h2></div>
      <div class="due">${due.map((d) => `<button class="due-row ${d.days < 0 ? 'over' : d.days < 90 ? 'soon' : ''}" data-act="start-rig" data-rig="${esc(d.rig.id)}">
        <span><b>Rig ${esc(d.rig.name)}</b><small>${esc(d.rig.contractor)} · ${esc(seriesLabel(rigSeries(d.rig)))}</small></span>
        <span class="due-when"><b>${d.days < 0 ? `${-d.days} days overdue` : `in ${d.days} days`}</b><small>Cat III ${fmtDate(d.due)}${d.cat4 ? ` · Cat IV ${fmtDate(d.cat4)}` : ''}</small></span></button>`).join('')}</div>
    </section>` : ''}

    <p class="center"><label class="link sm">${icon('up')} Import a backup file<input type="file" accept=".json,application/json" data-act="import" hidden></label></p>

    <a class="card records-link" href="#/rigs">
      <div class="rl-icon">${icon('rig')}</div>
      <div><b>Look up a rig</b><span class="muted sm">Specs, due dates and every inspection of one rig</span></div>
      ${icon('next')}
    </a>
    <a class="card records-link" href="#/records">
      <div class="rl-icon">${icon('list')}</div>
      <div><b>Inspection records</b><span class="muted sm">${S.past.filter((p) => p.status === 'Complete').length} completed in AppSheet${S.sheetAt ? ` · updated ${ago(S.sheetAt)}` : ''} · search and reprint</span></div>
      ${icon('next')}
    </a>
  </main>`;
  netPill();
  if (deferredInstall) $('#install').hidden = false;
  const inp = $('#rigno');
  const hits = () => {
    const q = inp.value.trim().replace(/^rig\s*/i, '');
    const k = rigKey(q);
    const m = q ? S.rigs.filter((r) => rigKey(r.name) === k || rigKey(r.name).startsWith(k) || String(r.name).toLowerCase().startsWith(q.toLowerCase())).slice(0, 4) : [];
    $('#rigno-hits').innerHTML = !q ? '' : m.map((r) => `<button class="qs-hit" data-act="start-rig" data-rig="${esc(r.id)}"><b>Rig ${esc(r.name)}</b><span>${esc(r.contractor)} · ${esc(seriesLabel(rigSeries(r)))}</span>${icon('next')}</button>`).join('')
      + (m.some((r) => rigKey(r.name) === k) ? '' : `<button class="qs-hit new" data-act="add-rig-no" data-v="${esc(q)}"><b>New rig ${esc(q)}</b><span>Add it — specs filled in for you</span>${icon('plus')}</button>`);
  };
  inp.addEventListener('input', hits);
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#rigno-hits .qs-hit')?.click(); } });
}

/** Where a checked inspection stands with AppSheet: ok / waiting / error, with words for the screen. */
function appsheetState(ins) {
  const m = sync.metaFor(ins.id);
  if (sync.isDirty(ins.id) || !m) return { state: 'wait', short: 'Waiting to sync', long: 'Saved on this phone — goes to the server (and AppSheet) at the next sync.' };
  if (m.appsheetVersion >= m.version && m.appsheetVersion) return { state: 'ok', short: 'In AppSheet', long: `Written to AppSheet ${ago(m.appsheetAt)}.` };
  if (m.appsheetError && m.appsheetError !== 'waiting') return { state: 'error', short: 'AppSheet problem', long: `${m.appsheetError} — the server retries every 10 minutes.` };
  return { state: 'wait', short: 'Being written', long: 'The server is writing it to AppSheet.' };
}

function insCard(ins) {
  const st = stats(ins, S.checklist);
  const done = ins.status === 'complete';
  const label = ins.review ? 'Checked' : done ? 'Ready for check' : 'In progress';
  return `<a class="card ins-card" href="#/i/${ins.id}/${done ? 'review' : 'setup'}">
    <div class="ins-top"><div><b>Rig ${esc(ins.rig.name)}</b><span class="muted"> · ${esc(ins.rig.contractor)}</span></div>
      <span class="chip ${ins.review ? 'ok' : done ? 'm' : 'draft'}">${label}</span></div>
    <div class="muted sm">${esc(ins.type)} · ${fmtDate(ins.date)}${ins.inspector ? ` · ${esc(ins.inspector)}` : ''}${sync.lockedByOther(ins.id) ? ` · ${icon('lock')} ${esc(sync.metaFor(ins.id).lockUser)}` : ''}</div>
    <div class="bar"><i style="width:${st.pct}%"></i></div>
    <div class="ins-meta"><span>${st.pct}% rated</span><span>${ins.findings.length} findings</span><span>${st.counts.X1 + st.counts.X2 + st.counts.X3 + st.counts.X4} action items</span></div>
  </a>`;
}

function dueList() {
  const now = Date.now();
  return Object.entries(S.history).map(([rid, h]) => {
    const rig = S.rigs.find((r) => r.id === rid); if (!rig) return null;
    const dd = dueDates(rid, S.past); const due = dd.cat3 || nextDue(h.date);
    return { rig, due, cat4: dd.cat4, days: Math.round((new Date(due) - now) / 864e5) };
  }).filter(Boolean).sort((a, b) => a.days - b.days);
}

// ---------- NEW: pick a rig ----------
function renderNew() {
  const contractors = ['All', ...new Set(S.rigs.map((r) => r.contractor))];
  app.innerHTML = `${topbar()}
  <main class="wrap">
    <a class="back" href="#/">${icon('back')} Inspections</a>
    <h1 class="page-title">Which rig?</h1>
    <div class="search">${icon('search')}<input id="q" type="search" placeholder="Rig number, serial or contractor" value="${esc(S.search)}" autocomplete="off"></div>
    <div class="chips scroll">${contractors.map((c) => `<button class="chip-btn ${S.contractor === c ? 'on' : ''}" data-act="contractor" data-v="${esc(c)}">${esc(c)}</button>`).join('')}</div>
    <div id="riglist" class="riglist"></div>
    <a class="btn ghost block" href="#/add-rig">${icon('plus')} Rig not listed? Add it</a>
  </main>`;
  netPill();
  const draw = () => {
    const q = S.search.toLowerCase();
    const rigs = S.rigs.filter((r) => (S.contractor === 'All' || r.contractor === S.contractor)
      && (!q || [r.name, rigKey(r.name), r.contractor, r.mastSerial, r.subSerial].join(' ').toLowerCase().includes(rigKey(q)) || [r.name, r.contractor, r.mastSerial, r.subSerial].join(' ').toLowerCase().includes(q)))
      .sort((a, b) => a.contractor.localeCompare(b.contractor) || (parseFloat(a.name) - parseFloat(b.name)) || a.name.localeCompare(b.name));
    $('#riglist').innerHTML = rigs.map((r) => {
      const h = S.history[r.id];
      return `<button class="card rig-card" data-act="start-rig" data-rig="${esc(r.id)}">
        <div class="rig-no"><small>Rig</small>${esc(r.name)}</div>
        <div class="rig-info"><b>${esc(r.contractor)} <span class="schip">${esc(seriesLabel(rigSeries(r)))}${r.modifier ? ` · ${esc(r.modifier)}` : ''}</span></b>
          <span class="muted sm">${[r.mastType, r.subType, r.hookLoad ? `${r.hookLoad} kip` : ''].filter(Boolean).map(esc).join(' · ') || 'Specs not recorded'}</span>
          <span class="mono sm">${esc(r.mastSerial || '—')} / ${esc(r.subSerial || '—')}</span></div>
        <div class="rig-last">${h ? `<small>Last ${esc(h.type)}</small>${fmtDate(h.date)}` : '<small>No history</small>'}</div>
      </button>`;
    }).join('') || '<div class="empty">No rigs match.</div>';
  };
  draw();
  $('#q').addEventListener('input', (e) => { S.search = e.target.value; draw(); });
}

async function startRig(rigId, force) {
  const rig = S.rigs.find((r) => r.id === rigId);
  if (!force) {
    const open = (await db.all('inspections')).filter((i) => i.rigId === rigId && i.status !== 'complete' && !i.deleted).sort((a, b) => b.updated - a.updated);
    if (open.length) { chooseOpen(rig, open); return; }
  }
  const ins = newInspection({ rig, hist: S.history[rigId], checklist: S.checklist, inspector: S.profile?.name || await kvGet('inspector', '') });
  await db.put('inspections', ins);
  S.ins = ins; S.openSec = {}; S.dockKey = null; S.readOnly = false; sync.beginEdit(ins.id);
  // grab the location quietly; the inspector never has to think about it
  if (navigator.geolocation) navigator.geolocation.getCurrentPosition((p) => { if (S.ins?.id === ins.id && !S.ins.gps) { S.ins.gps = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }; save(); } }, () => {}, { enableHighAccuracy: true, timeout: 30000 });
  const n = Object.keys(ins.auto).length;
  go(`#/i/${ins.id}/setup`);
  setTimeout(() => toast(`${seriesLabel(rigSeries(rig))}: ${ins.sectionsOff.length} sections off · ${n} items pre-set to N/A${ins.carried.length ? ` · ${ins.carried.length} open findings carried forward` : ''}`, 4600), 300);
}

/** A rig already has an inspection in progress: resume it, start a new one, or merge duplicates. */
function chooseOpen(rig, open) {
  const w = document.createElement('div'); w.className = 'qf-wrap';
  w.innerHTML = `<div class="qf done" role="dialog"><div class="qf-saved">${icon('flag')}<b>Rig ${esc(rig.name)} has ${open.length === 1 ? 'an inspection' : `${open.length} inspections`} in progress</b></div>
    <div class="qf-again">
      ${open.map((i) => `<button class="btn primary xl" data-c="resume" data-id="${i.id}">Resume · ${fmtDate(i.date)}</button>`).join('')}
      ${open.length > 1 && !open.some((i) => sync.lockedByOther(i.id)) ? `<button class="btn ghost xl" data-c="merge">Merge these ${open.length} into one</button>` : ''}
      <button class="btn ghost xl" data-c="new">${icon('plus')} Start a new inspection</button>
      <button class="btn ghost" data-c="close">Cancel</button>
    </div></div>`;
  document.body.appendChild(w); requestAnimationFrame(() => w.classList.add('in'));
  w.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-c]'); if (!b && e.target !== w) return;
    const c = b ? b.dataset.c : 'close'; w.remove();
    if (c === 'resume') go(`#/i/${b.dataset.id}/${S.lastTab?.[b.dataset.id] || 'setup'}`);
    if (c === 'new') startRig(rig.id, true);
    if (c === 'merge') { const m = await mergeInspections(open); toast(`Merged into one inspection · ${m.findings.length} findings`); go(`#/i/${m.id}/review`); }
  });
}

// Merge rank: an issue beats OK, OK beats N/A, and the more urgent X wins.
const RANK = { NA: 1, OK: 2, U: 3, M: 4, X4: 5, X3: 6, X2: 7, X1: 8 };
async function mergeInspections(list) {
  const [base, ...rest] = [...list].sort((a, b) => b.updated - a.updated);
  for (const o of rest) {
    for (const [k, v] of Object.entries(o.ratings)) {
      if (!base.ratings[k] || RANK[v] > RANK[base.ratings[k]]) { base.ratings[k] = v; if (o.auto[k]) base.auto[k] = o.auto[k]; else delete base.auto[k]; }
    }
    for (const [k, v] of Object.entries(o.notes || {})) if (v && !(base.notes[k] || '').includes(v)) base.notes[k] = [base.notes[k], v].filter(Boolean).join('; ');
    for (const [k, v] of Object.entries(o.text || {})) if (v && !(base.text[k] || '').includes(v)) base.text[k] = [base.text[k], v].filter(Boolean).join('\n');
    for (const [k, v] of Object.entries(o.photos || {})) base.photos[k] = [...new Set([...(base.photos[k] || []), ...v])];
    const same = (a, b) => a.id === b.id || (a.part === b.part && a.damage === b.damage && (a.location || '') === (b.location || ''));
    for (const f of o.findings) if (!base.findings.some((x) => same(x, f))) base.findings.push(f);
    for (const c of o.carried || []) { const bc = base.carried.find((x) => x.id === c.id); if (bc && !bc.verify && c.verify) bc.verify = c.verify; }
    for (const [k, v] of Object.entries(o.conditions || {})) if (base.conditions[k] == null || base.conditions[k] === '') base.conditions[k] = v;
    base.gps ||= o.gps; base.place ||= o.place; base.signature ||= o.signature;
    base.sectionsOff = (base.sectionsOff || []).filter((x) => (o.sectionsOff || []).includes(x));   // on in either → on
    for (const p of await db.photosFor(o.id)) await db.put('photos', { ...p, inspectionId: base.id });
    await db.del('inspections', o.id);
  }
  base.updated = Date.now(); await db.put('inspections', base);
  return base;
}

// ---------- ADD RIG ----------
const RIG_FIELDS = [
  ['contractor', 'Drilling contractor', 'text'], ['name', 'Rig name / number', 'text'],
  ['series', 'Series (sets the default sections)', `select:${SERIES.join(',')}`], ['modifier', 'Modifier', `select:${MODIFIERS.join(',')}`],
  ['mastSerial', 'Mast serial no.', 'text'], ['subSerial', 'Substructure serial no.', 'text'],
  ['hookLoad', 'Hook load (kip)', 'number'], ['rotaryLoad', 'Rotary load (kip)', 'number'], ['setbackLoad', 'Setback load (kip)', 'number'],
  ['mastMfr', 'Mast manufacturer', 'text'], ['mastDate', 'Mast date of manufacture', 'date'], ['clearHeight', 'Clear height (ft)', 'number'],
  ['mastType', 'Mast type', 'select:Cantilever,Telescoping,Box,Other'],
  ['mainSheaveQty', 'Main cluster sheaves (qty)', 'number'], ['mainSheaveDia', 'Main cluster sheave dia. (in)', 'number'],
  ['fastSheaveQty', 'Fast line sheaves (qty)', 'number'], ['fastSheaveDia', 'Fast line sheave dia. (in)', 'number'],
  ['deadSheaveQty', 'Dead line sheaves (qty)', 'number'], ['deadSheaveDia', 'Dead line sheave dia. (in)', 'number'],
  ['subMfr', 'Substructure manufacturer', 'text'], ['subDate', 'Substructure date of manufacture', 'date'],
  ['subHeight', 'Substructure height (ft)', 'number'], ['subType', 'Substructure type', 'select:Box on Box,Self Elevating,Telescoping,Other'],
];
function fieldInput(f, v, attrs) {
  const [k, label, type] = f;
  if (type.startsWith('select:')) {
    const opts = type.slice(7).split(',');
    return `<label class="field"><span>${label}</span><select ${attrs(k)}><option value=""></option>${opts.map((o) => `<option ${v === o ? 'selected' : ''}>${o}</option>`).join('')}</select></label>`;
  }
  return `<label class="field"><span>${label}</span><input type="${type}" ${type === 'number' ? 'inputmode="decimal"' : ''} value="${esc(v ?? '')}" ${attrs(k)}></label>`;
}
// Typical specs for a rig of the same series (most common value of each field among existing rigs).
function rigTemplate(contractor, series) {
  const pool = S.rigs.filter((r) => rigSeries(r) === series && (series !== 'Conventional' || r.contractor === contractor));
  const t = {}; const src = pool.length;
  for (const [k] of RIG_FIELDS) {
    if (['contractor', 'name', 'series', 'modifier', 'mastSerial', 'subSerial', 'mastDate', 'subDate'].includes(k)) continue;
    const c = {}; pool.forEach((r) => { const v = r[k]; if (v !== null && v !== undefined && v !== '') c[v] = (c[v] || 0) + 1; });
    const best = Object.entries(c).sort((a, b) => b[1] - a[1])[0];
    if (best) t[k] = typeof pool.find((r) => r[k] !== null && r[k] !== '' && r[k] !== undefined)[k] === 'number' ? Number(best[0]) : best[0];
  }
  return { t, src };
}
function renderAddRig() {
  const pre = S.newRigNo || ''; S.newRigNo = '';
  const contractors = [...new Set(S.rigs.map((r) => r.contractor))].sort((a, b) => (a === 'Cactus Drilling' ? -1 : b === 'Cactus Drilling' ? 1 : a.localeCompare(b)));
  const rig = { contractor: 'Cactus Drilling', name: pre };
  app.innerHTML = `${topbar()}<main class="wrap">
    <a class="back" href="#/">${icon('back')} Home</a>
    <h1 class="page-title">New rig</h1>
    <section class="card">
      <label class="field"><span>Rig number</span><input id="nr-name" inputmode="numeric" value="${esc(pre)}" placeholder="e.g. 157" autocomplete="off"></label>
      <div class="field"><span>Contractor</span><div class="chips multi" id="nr-con">${contractors.map((c) => `<button type="button" class="chip-btn ${c === rig.contractor ? 'on' : ''}" data-v="${esc(c)}">${esc(c.replace(/ (Drilling|Company).*$/, ''))}</button>`).join('')}
        <button type="button" class="chip-btn" data-v="__other">Other…</button></div>
        <input id="nr-con-other" type="text" placeholder="Contractor name" hidden></div>
      <div id="nr-guess" class="nr-guess"></div>
    </section>
    <details class="card nr-specs"><summary><b>Specs</b> <span class="muted sm" id="nr-src"></span></summary><div class="form-grid" id="nr-form"></div></details>
    <div class="sticky-cta"><button class="btn primary block xl" id="nr-go" disabled>Start inspection ${icon('next')}</button></div>
  </main>`;
  netPill();
  const fill = () => {
    rig.name = $('#nr-name').value.trim();
    const series = rig.seriesPicked || defaultSeries(rig);
    const { t, src } = rigTemplate(rig.contractor, series);
    const dup = rig.name && S.rigs.find((r) => r.contractor === rig.contractor && rigKey(r.name) === rigKey(rig.name));
    $('#nr-guess').innerHTML = !rig.name ? '<p class="muted sm">Type the number and pick the contractor. Series, mast and substructure specs are filled in from rigs of the same series.</p>'
      : dup ? `<div class="banner">${icon('check')}<div><b>Rig ${esc(rig.name)} is already on file</b><span>${esc(seriesLabel(rigSeries(dup)))} · ${esc(dup.mastSerial || '')}</span></div></div>
        <button class="btn primary block" data-act="start-rig" data-rig="${esc(dup.id)}">Inspect Rig ${esc(rig.name)} ${icon('next')}</button>`
      : `<div class="field"><span>Series <small class="muted">${rig.seriesPicked ? '' : '(from the rig number)'}</small></span><div class="chips multi" id="nr-ser">${SERIES.map((x) => `<button type="button" class="chip-btn ${x === series ? 'on' : ''}" data-v="${x}">${esc(seriesLabel(x))}</button>`).join('')}</div></div>`;
    $('#nr-src').textContent = src ? `filled in from ${src} ${seriesLabel(series)} rig${src > 1 ? 's' : ''} — check if you can` : 'no similar rigs on file — fill in what you know';
    Object.assign(rig, t, { series }); rig.modifier = rig.modifier || '';
    $('#nr-form').innerHTML = RIG_FIELDS.filter(([k]) => !['contractor', 'name', 'series'].includes(k)).map((f) => fieldInput(f, rig[f[0]], (k) => `data-nr="${k}" data-type="${f[2]}"`)).join('');
    $('#nr-go').disabled = !rig.name || !!dup;
  };
  fill();
  $('#nr-name').addEventListener('input', fill);
  $('main').addEventListener('click', (e) => {
    const c = e.target.closest('#nr-con .chip-btn');
    if (c) { if (c.dataset.v === '__other') { $('#nr-con-other').hidden = false; $('#nr-con-other').focus(); rig.contractor = ''; } else { rig.contractor = c.dataset.v; $('#nr-con-other').hidden = true; }
      $$('#nr-con .chip-btn').forEach((x) => x.classList.toggle('on', x === c)); fill(); return; }
    const sb = e.target.closest('#nr-ser .chip-btn'); if (sb) { rig.seriesPicked = sb.dataset.v; fill(); }
  });
  $('#nr-con-other').addEventListener('input', (e) => { rig.contractor = e.target.value.trim(); fill(); });
  $('#nr-form').addEventListener('input', (e) => { const k = e.target.dataset.nr; if (!k) return; const v = e.target.value; rig[k] = e.target.dataset.type === 'number' ? (v === '' ? null : Number(v)) : v; });
  $('#nr-go').addEventListener('click', async () => {
    const r = { id: uid() }; for (const [k] of RIG_FIELDS) r[k] = rig[k] ?? (RIG_FIELDS.find((f) => f[0] === k)[2] === 'number' ? null : '');
    r.series = rig.seriesPicked || rig.series; r.contractor = rig.contractor || 'Unknown';
    await db.put('rigs', r); S.rigs.push(r); startRig(r.id);
  });
}

// ---------- INSPECTION ----------
const TABS = [['setup', 'Setup', 'doc'], ['mast', 'Mast', 'mast'], ['sub', 'Substructure', 'box'], ['findings', 'Findings', 'flag'], ['review', 'Review', 'check']];

function renderInspection() {
  const ins = S.ins; const st = stats(ins, S.checklist);
  const body = { setup: setupTab, mast: () => checklistTab('mast'), sub: () => checklistTab('sub'), findings: findingsTab, review: reviewTab }[S.tab] || setupTab;
  const r = 20, c = 2 * Math.PI * r;
  app.innerHTML = `
  <header class="ins-bar">
    <a class="iconbtn" href="#/" aria-label="All inspections">${icon('back')}</a>
    <div class="ins-title"><b>Rig ${esc(ins.rig.name)}</b><small>${esc(ins.rig.contractor)} · ${esc(ins.type)} · <span id="saved">${S.readOnly ? 'Read-only' : 'Saved'}</span></small></div>
    <a class="net net-pill" href="#/debug" title="Sync status"></a>
    <div class="ring" title="${st.done}/${st.total} items rated"><svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="${r}" class="ring-bg"/><circle cx="24" cy="24" r="${r}" class="ring-fg" style="stroke-dasharray:${c};stroke-dashoffset:${c * (1 - st.pct / 100)}"/></svg><span>${st.pct}%</span></div>
    <button class="iconbtn" data-act="theme" aria-label="Toggle sunlight mode">${icon('sun')}</button>
    <a class="iconbtn" href="#/settings" aria-label="Settings" title="Settings">${icon('gear')}</a>
  </header>
  <nav class="tabs"><a href="#/" class="tab-home" aria-label="Home">${icon('home')}<span>Home</span></a>${TABS.map(([k, l, ic]) => `<a href="#/i/${ins.id}/${k}" data-tab="${k}" class="${S.tab === k ? 'on' : ''}">${icon(ic)}<span>${l}</span>${tabBadge(k, st)}</a>`).join('')}</nav>
  ${lockBanner()}
  <main class="wrap ins-main ${S.tab === 'mast' || S.tab === 'sub' ? 'has-dock' : ''} ${S.readOnly ? 'ro' : ''}" id="tabbody">${body(st)}</main>
  ${S.readOnly ? '' : S.tab === 'mast' || S.tab === 'sub' ? '<div id="dock"></div>' : S.tab !== 'review' && !(S.tab === 'findings' && ins.carried.some((f) => !f.verify)) ? `<button class="fab big" data-act="new-finding" aria-label="Add finding">${icon('plus')}<span>Finding</span></button>` : ''}`;
  if (S.readOnly) $$('#tabbody input, #tabbody textarea, #tabbody select').forEach((el) => { el.disabled = true; });
  S.lastTab = { ...(S.lastTab || {}), [ins.id]: S.tab };
  afterTab();
}

function tabBadge(k, st) {
  if (k === 'mast' || k === 'sub') {
    let t = 0, d = 0;
    for (const sec of S.checklist[k]) { const s = st.bySection[sec.id]; t += s.total; d += s.done; }
    return t - d ? `<em>${t - d}</em>` : `<em class="done">${icon('check')}</em>`;
  }
  if (k === 'findings') { const n = S.ins.findings.length + S.ins.carried.filter((f) => !f.verify).length; return n ? `<em class="neutral">${n}</em>` : ''; }
  return '';
}

function rerenderChrome() {
  // refresh progress ring and tab badges without touching the tab body (keeps scroll position)
  const st = stats(S.ins, S.checklist); const r = 20, c = 2 * Math.PI * r;
  const ring = $('.ring'); if (ring) { $('.ring-fg', ring).style.strokeDashoffset = c * (1 - st.pct / 100); $('span', ring).textContent = `${st.pct}%`; }
  const todoBtn = $('[data-act="filter"][data-v="todo"]');
  if (todoBtn && (S.tab === 'mast' || S.tab === 'sub')) todoBtn.textContent = `To do · ${dockOrder(S.tab).filter((k) => !S.ins.ratings[k]).length}`;
  $$('.tabs a[data-tab]').forEach((a, i) => { const em = $('em', a); const html = tabBadge(TABS[i][0], st); if (em) em.outerHTML = html || ''; else if (html) a.insertAdjacentHTML('beforeend', html); });
  return st;
}

// ----- Setup tab -----
function seg(path, options, value) {
  return `<div class="seg">${options.map((o) => `<button type="button" class="${value === o ? 'on' : ''}" data-act="set" data-path="${path}" data-v="${esc(o)}">${esc(o)}</button>`).join('')}</div>`;
}
function yesno(path, label, value) {
  return `<div class="yn"><span>${label}</span><div class="seg sm">
    <button type="button" class="${value === true ? 'on yes' : ''}" data-act="set" data-path="${path}" data-v="true">Yes</button>
    <button type="button" class="${value === false ? 'on no' : ''}" data-act="set" data-path="${path}" data-v="false">No</button></div></div>`;
}
function setupTab() {
  const ins = S.ins; const r = ins.rig; const c = ins.conditions;
  const sheaves = (q, d) => (q != null ? `${q} × ${d ?? '?'}″` : '—');
  const off = (ins.sectionsOff || []).length;
  const unset = [c.mastPosition, c.subPosition].filter((x) => !x).length;
  return `
  <section class="card rig-sum">
    <div class="rs-top"><div><b>Rig ${esc(r.name)}</b><span class="muted sm">${esc(r.contractor)}</span></div>
      <span class="schip lg">${esc(seriesLabel(rigSeries(r)))}${r.modifier ? ` · ${esc(r.modifier)}` : ''}</span></div>
    <div class="rs-line muted sm">${[r.mastType, r.clearHeight ? `${r.clearHeight} ft` : '', r.hookLoad ? `${r.hookLoad} kip` : '', r.subType].filter(Boolean).map(esc).join(' · ') || 'Specs not recorded'}</div>
    ${ins.previous ? `<div class="rs-line sm">${icon('check')} Filled in from the ${esc(ins.previous.type)} on ${fmtDate(ins.previous.date)}${ins.carried.length ? ` · <b>${ins.carried.length} open finding${ins.carried.length > 1 ? 's' : ''}</b> to check` : ''}</div>` : ''}
    <div class="rs-btns">
      <button class="btn ghost sm" data-act="toggle" data-v="showSpecs">${S.showSpecs ? 'Hide specs' : 'Specs'}</button>
      <button class="btn ghost sm" data-act="toggle" data-v="showSections">${off} section${off === 1 ? '' : 's'} off · change</button>
    </div>
    ${S.showSpecs ? (S.editRig ? `<div class="form-grid">${RIG_FIELDS.map((f) => fieldInput(f, r[f[0]], (k) => `data-bind="rig.${k}" data-type="${f[2]}"`)).join('')}</div><button class="btn ghost sm" data-act="edit-rig">Done</button>` : `
    <div class="specs">
      <div><small>Mast S/N</small><b class="mono">${esc(r.mastSerial || '—')}</b></div>
      <div><small>Substructure S/N</small><b class="mono">${esc(r.subSerial || '—')}</b></div>
      <div><small>Loads (hook / rotary / setback)</small><b>${r.hookLoad ?? '—'} / ${r.rotaryLoad ?? '—'} / ${r.setbackLoad ?? '—'} kip</b></div>
      <div><small>Crown sheaves</small><b>${sheaves(r.mainSheaveQty, r.mainSheaveDia)} · fast ${sheaves(r.fastSheaveQty, r.fastSheaveDia)} · dead ${sheaves(r.deadSheaveQty, r.deadSheaveDia)}</b></div>
      <div><small>Mast mfr.</small><b>${esc(r.mastMfr || '—')}${r.mastDate ? ` · ${r.mastDate.slice(0, 4)}` : ''}</b></div>
      <div><small>Sub mfr.</small><b>${esc(r.subMfr || '—')}${r.subDate ? ` · ${r.subDate.slice(0, 4)}` : ''}</b></div>
    </div><button class="btn ghost sm" data-act="edit-rig">Edit specs</button>`) : ''}
  </section>

  ${S.showSections ? sectionsCard() : ''}

  <section class="card">
    <div class="field"><span>Mast position</span>${seg('conditions.mastPosition', MAST_POSITIONS, c.mastPosition)}</div>
    <div class="field"><span>Substructure position</span>${seg('conditions.subPosition', SUB_POSITIONS, c.subPosition)}</div>
    <details class="more" ${S.openMore ? 'open' : ''} ontoggle="window.__rcMore && window.__rcMore(this.open)"><summary>Type, date, inspector, GPS, nameplates <span class="muted sm">${esc(ins.type)} · ${fmtDate(ins.date)} · ${esc(ins.inspector || 'no name')} · ${ins.gps ? 'GPS ✓' : 'no GPS'}</span></summary>
      <div class="field"><span>Type</span>${seg('type', INSPECTION_TYPES, ins.type)}</div>
      <div class="form-grid">
        <label class="field"><span>Date</span><input type="date" value="${esc(ins.date)}" data-bind="date"></label>
        <label class="field"><span>Inspector</span><input type="text" value="${esc(ins.inspector)}" data-bind="inspector" placeholder="Your name" autocomplete="name"></label>
      </div>
      <div class="gps"><div>${icon('pin')}<span>${ins.gps ? `<b class="mono">${ins.gps.lat.toFixed(5)}, ${ins.gps.lng.toFixed(5)}</b><small>${ins.gps.src === 'link' ? 'from map link' : `±${Math.round(ins.gps.acc)} m`}${ins.place?.county ? ` · ${esc(ins.place.county)}${ins.place.state ? `, ${esc(ins.place.state)}` : ''}` : ''}</small>` : '<span class="muted">Location not captured</span>'}</span></div>
        <button class="btn ghost sm" data-act="gps">${ins.gps ? 'Recapture' : 'Capture GPS'}</button></div>
      <div class="maplink"><input id="maplink" type="url" inputmode="url" placeholder="…or paste a Google Maps link / coordinates"><button class="btn ghost sm" data-act="gps-link">Use</button></div>
      <div class="yn-grid">
        ${yesno('conditions.mastNameplate', 'Mast nameplate present', c.mastNameplate)}
        ${yesno('conditions.subNameplate', 'Substructure nameplate present', c.subNameplate)}
        ${yesno('conditions.mastCompNums', 'Mast component numbers present', c.mastCompNums)}
        ${yesno('conditions.subCompNums', 'Sub component numbers present', c.subCompNums)}
        ${yesno('conditions.mastDrawings', 'Mast drawings used', c.mastDrawings)}
        ${yesno('conditions.subDrawings', 'Sub assembly drawings used', c.subDrawings)}
      </div>
    </details>
  </section>
  ${unset ? '' : ''}
  <div class="setup-go">
    <a class="btn primary block xl" href="#/i/${ins.id}/mast">${icon('mast')} Mast checklist</a>
    <a class="btn ghost block" href="#/i/${ins.id}/findings">${icon('flag')} Findings${ins.carried.filter((f) => !f.verify).length ? ` · ${ins.carried.filter((f) => !f.verify).length} to verify` : ''}</a>
  </div>`;
}

function sectionsCard() {
  const ins = S.ins; const off = new Set(ins.sectionsOff || []); const ser = rigSeries(ins.rig);
  const def = new Set(defaultSectionsOff(ins.rig));
  const changed = [...off].some((x) => !def.has(x)) || [...def].some((x) => !off.has(x));
  const chips = (part) => S.checklist[part].filter((sec) => sec.groups.some((g) => g.items.some((it) => it.kind === 'rate'))).map((sec) => {
    const id = `${part}:${sec.no}`; const on = !off.has(id);
    return `<button type="button" class="sec-chip ${on ? 'on' : 'off'}" data-act="sec-switch" data-part="${part}" data-no="${esc(sec.no)}" aria-pressed="${on}">
      <i>${on ? icon('check') : icon('x')}</i><span><b>${esc(sec.no)}</b> ${esc(sec.title)}</span></button>`;
  }).join('');
  return `<section class="card">
    <div class="card-head"><h2>Sections</h2>${changed ? `<button class="btn ghost sm" data-act="sec-defaults">Reset to ${esc(seriesLabel(ser))} defaults</button>` : ''}</div>
    <p class="muted sm">Tap to switch a section on or off. Off sections are recorded as N/A.${ROCKET.has(ser) ? '' : ' Conventional rigs start with everything on.'}</p>
    <h3 class="grp">Mast</h3><div class="sec-chips">${chips('mast')}</div>
    <h3 class="grp">Substructure</h3><div class="sec-chips">${chips('sub')}</div>
  </section>`;
}

// ----- Checklist tab -----
function checklistTab(part) {
  const st = stats(S.ins, S.checklist);
  S.itemIndex = [];
  const offIds = new Set(S.ins.sectionsOff || []);
  const secs = S.checklist[part].filter((sec) => !offIds.has(`${part}:${sec.no}`));
  const offSecs = S.checklist[part].filter((sec) => offIds.has(`${part}:${sec.no}`));
  let todo = 0; for (const s of secs) todo += st.bySection[s.id].total - st.bySection[s.id].done;
  return `
  <div class="filters">
    <div class="seg sm">${[['all', 'All'], ['todo', `To do · ${todo}`], ['issues', 'Issues']].map(([k, l]) => `<button class="${S.filter === k ? 'on' : ''}" data-act="filter" data-v="${k}">${l}</button>`).join('')}</div>
  </div>
  ${secs.map((sec) => sectionCard(part, sec, st.bySection[sec.id])).join('')}
  ${offSecs.length ? `<details class="off-list"><summary>${offSecs.length} section${offSecs.length > 1 ? 's' : ''} switched off for this rig</summary>
    ${offSecs.map((sec) => `<div class="off-row"><span><b>${esc(sec.no)}</b> ${esc(sec.title)}</span><button class="btn ghost sm" data-act="sec-switch" data-part="${part}" data-no="${esc(sec.no)}">Switch on</button></div>`).join('')}</details>` : ''}`;
}

function sectionCard(part, sec, s) {
  const open = !!S.openSec[sec.id];
  const isOff = (S.ins.sectionsOff || []).includes(`${part}:${sec.no}`);
  if (isOff) {
    return `<section class="sec off" id="sec-${sec.id}"><div class="sec-head">
      <span class="sec-no">${esc(sec.no)}</span><span class="sec-t"><b>${esc(sec.title)}</b><small class="muted">Switched off · recorded as N/A</small></span>
      <button class="btn ghost sm" data-act="sec-switch" data-part="${part}" data-no="${esc(sec.no)}">Switch on</button></div></section>`;
  }
  const pct = s.total ? Math.round((s.done / s.total) * 100) : 100;
  const tone = s.worst ? RATING_INFO[s.worst].tone : 'none';
  return `<section class="sec ${open ? 'open' : ''}" id="sec-${sec.id}">
    <button class="sec-head" data-act="toggle-sec" data-sec="${sec.id}">
      <span class="sec-no">${esc(sec.no)}</span>
      <span class="sec-t"><b>${esc(sec.title)}</b><span class="mini"><i style="width:${pct}%"></i></span></span>
      <span class="sec-count ${s.done === s.total && s.total ? 'done' : ''}">${s.total ? `${s.done}/${s.total}` : icon('cam')}</span>
      <i class="dot ${tone}" title="${s.worst ? RATING_INFO[s.worst].long : ''}"></i>
      ${icon('chev', 'chev')}
    </button>
    ${open ? `<div class="sec-body">${sec.groups.map((g) => groupHTML(part, g)).join('')}
      ${s.total - s.done > 0 ? `<button class="btn ok-all" data-act="rest-ok" data-sec="${sec.id}" data-part="${part}">${icon('check')} Mark ${s.total - s.done} remaining OK</button>` : ''}
      <button class="btn ghost sm sec-off-btn" data-act="sec-switch" data-part="${part}" data-no="${esc(sec.no)}">${icon('x')} This rig doesn't have it — switch section off</button></div>` : ''}
  </section>`;
}

function groupHTML(part, g) {
  const items = g.items.map((it) => itemHTML(part, it)).filter(Boolean).join('');
  if (!items) return '';
  return `${g.title ? `<h3 class="grp">${esc(g.title)}</h3>` : ''}${items}`;
}

function itemHTML(part, it, force) {
  const ins = S.ins; const key = `${part}:${it.key}`;
  let idx = S.itemIndex.indexOf(key); if (idx < 0) { S.itemIndex.push(key); idx = S.itemIndex.length - 1; }
  if (it.kind === 'text') {
    return `<div class="item text" id="it-${idx}"><label class="field"><span>${esc(it.label)} <small class="code">${esc(it.code)}</small></span>
      <textarea rows="2" data-bind-text="${idx}" placeholder="Notes">${esc(ins.text[key] || '')}</textarea></label></div>`;
  }
  if (it.kind === 'photo') {
    return `<div class="item photo" id="it-${idx}"><div class="item-head"><span class="lbl">Photos</span></div>${photoStrip(key, idx)}</div>`;
  }
  const v = ins.ratings[key];
  if (!force && S.filter === 'todo' && v) return '';
  if (!force && S.filter === 'issues' && !(v && ISSUE.has(v))) return '';
  const isX = v && v.startsWith('X');
  const auto = ins.auto[key] && v === 'NA';
  const hint = ins.hints[key];
  const xOpen = S.xOpen[key] || (isX && false);
  return `<div class="item ${v ? `rated t-${RATING_INFO[v].tone}` : ''}" id="it-${idx}" data-idx="${idx}">
    <div class="item-head" data-act="focus-item" data-idx="${idx}"><span class="code">${esc(it.code)}</span><span class="lbl">${esc(it.label)}</span>
      ${auto ? `<span class="tag auto" title="${esc(ins.auto[key])}">auto N/A</span>` : ''}
      ${hint ? `<span class="tag hint t-${RATING_INFO[hint].tone}" title="Rating on last inspection">last: ${hint}</span>` : ''}</div>
    <div class="rates">
      ${['OK', 'NA', 'U', 'M'].map((k) => `<button class="r ${RATING_INFO[k].tone} ${v === k ? 'on' : ''}" data-act="rate" data-idx="${idx}" data-v="${k}">${RATING_INFO[k].label}</button>`).join('')}
      <button class="r x ${isX ? `on ${RATING_INFO[v].tone}` : ''}" data-act="xopen" data-idx="${idx}">${isX ? v : 'X'}</button>
    </div>
    ${xOpen ? `<div class="xrow">${['X1', 'X2', 'X3', 'X4'].map((k) => `<button class="xb ${RATING_INFO[k].tone} ${v === k ? 'on' : ''}" data-act="rate" data-idx="${idx}" data-v="${k}"><b>${k}</b><small>${RATING_INFO[k].long.replace('Repair ', '')}</small></button>`).join('')}</div>` : ''}
    ${v && ISSUE.has(v) ? `<div class="issue">
      <input type="text" placeholder="${v === 'U' ? 'Why not inspectable?' : 'Describe the condition'}" value="${esc(ins.notes[key] || '')}" data-bind-note="${idx}">
      ${photoStrip(key, idx)}
      <div class="iss-acts">${ACTION.has(v) ? `<button class="link" data-act="finding-from" data-idx="${idx}">${icon('flag')} Log as finding</button>` : ''}
      ${ACTION.has(v) ? `<button class="btn ${ins.repairs?.[key] ? 'ok-btn' : 'ghost'} sm" data-act="repair-item" data-key="${esc(key)}">${icon('check')} ${ins.repairs?.[key] ? `Repaired ${fmtDate(ins.repairs[key].date)}` : 'Mark repaired'}</button>` : ''}</div>
    </div>` : ''}
  </div>`;
}

function photoStrip(key, idx) {
  const ids = S.ins.photos[key] || [];
  return `<div class="photos">${ids.map((p) => `<button class="thumb" data-act="view-photo" data-photo="${p}" data-key-idx="${idx}"><img data-src="${p}" alt=""></button>`).join('')}
    <button class="thumb add" data-act="add-photo" data-target="item:${idx}" aria-label="Add photo">${icon('cam')}</button></div>`;
}

function rerenderItem(idx) {
  const key = S.itemIndex[idx]; const [part, ...rest] = key.split(':'); const k = rest.join(':');
  const it = findItem(part, k);
  const el = $(`#it-${idx}`); if (!el) return;
  el.outerHTML = itemHTML(part, it, true);
  hydrateThumbs($(`#it-${idx}`));
  const st = rerenderChrome();
  // update the section header counts
  const sec = S.checklist[part].find((s) => s.groups.some((g) => g.items.includes(it)));
  const s = st.bySection[sec.id]; const head = $(`#sec-${sec.id} .sec-head`);
  if (head) {
    $('.sec-count', head).textContent = `${s.done}/${s.total}`; $('.sec-count', head).classList.toggle('done', s.done === s.total);
    $('.mini i', head).style.width = `${Math.round((s.done / s.total) * 100)}%`;
    $('.dot', head).className = `dot ${s.worst ? RATING_INFO[s.worst].tone : 'none'}`;
    const ok = $(`#sec-${sec.id} .ok-all`);
    if (ok) { if (s.total - s.done > 0) ok.innerHTML = `${icon('check')} Mark ${s.total - s.done} remaining OK`; else ok.remove(); }
  }
}

function findItem(part, key) {
  for (const s of S.checklist[part]) for (const g of s.groups) for (const it of g.items) if (it.key === key) return it;
  return null;
}

// ----- Findings tab -----
function findingsTab() {
  const ins = S.ins;
  const carried = ins.carried.filter((f) => !f.verify);
  return `
  ${carried.length ? `<section class="card carried"><h2>Still open from ${fmtDate(ins.previous?.date)}</h2>
    ${carried.map((f) => `<div class="carry"><div><b>${esc(f.part || 'Component')} · ${esc(f.damage || '')}</b><span class="muted sm">${esc(f.notes || 'No location recorded')}</span></div>
      <div class="carry-btns"><button class="btn ghost" data-act="verify" data-i="${ins.carried.indexOf(f)}" data-v="Repaired">${icon('check')} Fixed</button><button class="btn ghost" data-act="verify" data-i="${ins.carried.indexOf(f)}" data-v="Damaged">Still there</button></div></div>`).join('')}
  </section>` : ''}
  <div class="row-head"><h2>Findings · ${ins.findings.length}</h2>${carried.length ? `<button class="btn primary" data-act="new-finding">${icon('plus')} Finding</button>` : ''}</div>
  ${ins.findings.length ? ins.findings.map((f, i) => `<div class="card finding" role="button" tabindex="0" data-act="edit-finding" data-id="${f.id}">
      <div class="f-no">F-${i + 1}</div>
      <div class="f-body"><b>${esc(f.label || `${f.part || 'Component'} · ${f.damage || '—'}`)}</b>
        <span class="muted sm">${esc(f.location || 'No location')}</span>
        ${f.carriedFrom ? '<span class="tag hint">carried forward</span>' : ''}</div>
      <div class="f-side"><button class="chip ${f.status === 'Repaired' ? 'ok' : 'x'} chip-btn2" data-act="repair-finding" data-id="${f.id}">${f.status === 'Repaired' ? `${icon('check')} Repaired` : 'Open · repair?'}</button>
        ${f.locationPhoto || (f.damagePhotos || [])[0] ? `<img class="f-thumb" data-src="${f.locationPhoto || f.damagePhotos[0]}" alt="">` : ''}</div>
    </div>`).join('') : `<div class="empty big">${icon('flag')}<b>No findings yet</b><span>Tap <b>+ Finding</b> — it's three taps: what, where, photo.</span></div>`}`;
}

// ----- Review tab -----
function reviewTab(st) {
  const ins = S.ins; const res = result(ins, st);
  const iss = issues(ins, S.checklist);
  const open = ins.findings.filter((f) => f.status !== 'Repaired');
  const unrated = st.total - st.done;
  const pendingCarried = ins.carried.filter((f) => !f.verify).length;
  return `
  <section class="result t-${res.tone}">
    <small>Overall result</small><h2>${res.title}</h2><p>${esc(res.sub)}</p>
    <div class="result-due">${certIssued(ins, res) ? `Next Cat III due <b>${fmtDate(nextDue(ins.date))}</b>` : 'No certificate — the inspection stays due'}</div>
  </section>

  ${unrated || pendingCarried || !ins.inspector ? `<section class="card warn"><h2>Before you finish</h2>
    ${unrated ? `<button class="todo" data-act="goto-unrated">${icon('list')} <span>${unrated} checklist items not rated yet</span>${icon('next')}</button>` : ''}
    ${pendingCarried ? `<a class="todo" href="#/i/${ins.id}/findings">${icon('flag')} <span>${pendingCarried} carried-forward findings to verify</span>${icon('next')}</a>` : ''}
    ${!ins.inspector ? `<a class="todo" href="#/i/${ins.id}/setup">${icon('doc')} <span>Inspector name missing</span>${icon('next')}</a>` : ''}
  </section>` : ''}

  <section class="tiles">
    ${[['OK', st.counts.OK, 'ok'], ['N/A', st.counts.NA, 'na'], ['U', st.counts.U, 'u'], ['M', st.counts.M, 'm'], ['X', st.counts.X1 + st.counts.X2 + st.counts.X3 + st.counts.X4, 'x'], ['Findings', ins.findings.length, 'neutral']]
    .map(([l, n, t]) => `<div class="tile t-${t}"><b>${n}</b><small>${l}</small></div>`).join('')}
  </section>

  ${iss.filter((i) => i.rating !== 'U').length ? `<section class="card"><h2>Action &amp; monitor items <small class="muted">tap to mark repaired</small></h2>
    ${iss.filter((i) => i.rating !== 'U').sort((a, b) => a.rating.localeCompare(b.rating)).map((i) => { const rp = ins.repairs?.[i.key]; return `<button class="iss tap ${rp ? 'done' : ''}" data-act="repair-item" data-key="${esc(i.key)}"><span class="chip t-${RATING_INFO[i.rating].tone}">${i.rating}</span>
      <div><b>${i.part === 'mast' ? 'Mast' : 'Sub'} ${esc(i.item.code)} · ${esc(i.item.label)}</b><span class="muted sm">${esc(i.note || RATING_INFO[i.rating].long)}</span></div>
      <span class="rp-state">${rp ? `${icon('check')} Repaired` : 'Open'}</span></button>`; }).join('')}</section>` : ''}
  ${ins.findings.length ? `<section class="card"><h2>Findings <small class="muted">tap to mark repaired</small></h2>${ins.findings.map((f, n) => `<button class="iss tap ${f.status === 'Repaired' ? 'done' : ''}" data-act="repair-finding" data-id="${f.id}"><span class="chip ${f.status === 'Repaired' ? 'ok' : 'x'}">F-${n + 1}</span><div><b>${esc(f.label || `${f.part} · ${f.damage}`)}</b><span class="muted sm">${esc(f.location || '')}</span></div><span class="rp-state">${f.status === 'Repaired' ? `${icon('check')} Repaired` : 'Open'}</span></button>`).join('')}</section>` : ''}

  <section class="card">
    <h2>Certificate</h2>
    ${res.cert ? `<div class="seg">${[['issue', 'Issue certificate'], ['none', 'Report only']].map(([k, l]) => `<button class="${(ins.certMode || 'issue') === k ? 'on' : ''}" data-act="cert-mode" data-v="${k}">${l}</button>`).join('')}</div>
      <p class="muted sm">${ins.certMode === 'none' ? 'The customer gets the report for their records and repair planning. No certificate, and no "next due" date — the inspection stays due.' : 'Report and certificate, with the next Cat III due date.'}</p>`
    : `<p class="muted sm"><b>Report only.</b> A certificate can't be issued while X1 items are open. Mark them repaired here once fixed and the certificate becomes available.</p>`}
  </section>

  ${signoffCard(ins)}

  <div class="actions">
    ${ins.status !== 'complete'
    ? `<button class="btn primary xl" data-act="complete">${icon('check')} Finish — ready for check</button>`
    : !ins.review
      ? `<button class="btn primary xl" data-act="review-sign">${icon('sig')} Check &amp; sign</button>
         <button class="btn ghost" data-act="reopen">Reopen for edits</button>`
      : `<button class="btn ghost" data-act="reopen">Reopen for edits (removes the check)</button>`}
    <a class="btn ${ins.status === 'complete' ? 'primary' : 'ghost'}" href="#/i/${ins.id}/report">${icon('doc')} Documentation</a>
    ${S.role === 'admin' ? reviewSyncNote(ins) : ''}
    <button class="btn ghost" data-act="export-xlsx">${icon('down')} Excel (workbook format)</button>
    <button class="btn ghost" data-act="export-pkg">${icon('down')} Backup file</button>
    <button class="btn ghost danger" data-act="delete-ins">${icon('trash')} Delete inspection</button>
  </div>`;
}

function reviewSyncNote(ins) {
  const m = sync.metaFor(ins.id); const dirty = sync.isDirty(ins.id);
  const lines = [];
  lines.push(dirty ? 'Saved on this phone · goes to the server at the next sync.' : m ? `On the server as version ${m.version}${m.updatedBy ? ` (last saved by ${esc(m.updatedBy)})` : ''}.` : 'Not on the server yet.');
  if (ins.review) { const a = appsheetState(ins); lines.push(`AppSheet: ${esc(a.long)}`); if (a.state === 'error') lines.push('<button class="btn ghost sm" data-act="as-retry">Retry AppSheet now</button>'); }
  if (ins.review && m?.emailedAt) lines.push(`Report emailed ${ago(m.emailedAt)}.`);
  if (ins.review && m?.emailError) lines.push(`Email: ${esc(m.emailError)}`);
  return `<div class="sent-note muted sm">${lines.join('<br>')}</div>`;
}

// ---------- SIGN-OFF (inspector before finishing, reviewer for the check) ----------
// Each signer fills name / license / signature / stamp once; it starts from their profile and can be saved back to it.
function signer(role) {
  S.sign ||= {};
  if (!S.sign[role] || S.sign[role].insId !== S.ins.id) {
    const p = S.profile || {}; const ins = S.ins;
    const own = role === 'inspector' && ins.signature && !p.signature;
    S.sign[role] = { insId: ins.id, name: p.name || (role === 'inspector' ? ins.inspector || '' : ''), license: p.license || '', email: p.email || '',
      sig: own ? ins.signature : p.signature || null, stamp: p.stamp || null, mode: own || p.signature ? 'image' : 'draw', drawn: null, save: true };
  }
  return S.sign[role];
}
function signerHTML(role) {
  const g = signer(role); const p = S.profile || {};
  const differs = g.name !== (p.name || '') || g.license !== (p.license || '') || g.email !== (p.email || '') || (g.mode === 'draw' ? !!g.drawn : g.sig !== (p.signature || null)) || g.stamp !== (p.stamp || null);
  return `<div class="signer" data-role="${role}">
    <div class="form-grid">
      <label class="field"><span>Name</span><input data-sg="name" data-role="${role}" value="${esc(g.name)}" autocomplete="name" placeholder="Full name"></label>
      <label class="field"><span>PE license no. <small class="muted">(optional)</small></span><input data-sg="license" data-role="${role}" value="${esc(g.license)}"></label>
      <label class="field"><span>Email <small class="muted">(for the report)</small></span><input data-sg="email" data-role="${role}" type="email" value="${esc(g.email)}" autocomplete="email" inputmode="email"></label>
    </div>
    ${g.mode === 'draw'
    ? `<div class="sigpad"><canvas data-sigpad="${role}" width="900" height="260"></canvas><span class="sig-hint">${g.drawn ? '' : 'Sign here'}</span>${g.stamp ? `<img class="stamp-ov" src="${g.stamp}" alt="">` : ''}</div>`
    : `<div class="sig-show">${g.sig ? `<img class="sig" src="${g.sig}" alt="Signature">` : '<span class="muted sm">No signature</span>'}${g.stamp ? `<img class="stamp" src="${g.stamp}" alt="">` : ''}</div>`}
    <div class="sg-btns">
      ${g.mode === 'draw' ? `${p.signature || g.sig ? `<button class="btn ghost sm" data-act="sg-image" data-role="${role}">${icon('img')} Use saved signature</button>` : ''}<button class="btn ghost sm" data-act="sg-clear" data-role="${role}">Clear</button>`
      : `<button class="btn ghost sm" data-act="sg-draw" data-role="${role}">${icon('pen')} Draw instead</button>`}
      <button class="btn ghost sm" data-act="sg-up" data-role="${role}" data-v="sig">${icon('up')} Upload signature</button>
      <button class="btn ghost sm" data-act="sg-up" data-role="${role}" data-v="stamp">${icon('up')} ${g.stamp ? 'Change' : 'Add'} PE stamp</button>
      ${g.stamp ? `<button class="btn ghost sm" data-act="sg-rmstamp" data-role="${role}" aria-label="Remove stamp">${icon('trash')} Stamp</button>` : ''}
    </div>
    ${differs || !p.name ? `<label class="chk"><input type="checkbox" data-sg="save" data-role="${role}" ${g.save ? 'checked' : ''}> Save to my profile for next time</label>` : '<p class="muted sm">From your profile.</p>'}
  </div>`;
}
/** The signer's details, or an error message. Saves to the profile when asked. */
async function takeSigner(role) {
  const g = signer(role);
  const sig = g.mode === 'draw' ? g.drawn : g.sig;
  if (!g.name.trim()) return { error: 'Enter your name to sign' };
  if (!sig) return { error: 'Add a signature (draw or upload) to sign' };
  if (g.save) {
    S.profile = { ...S.profile, name: g.name.trim(), license: g.license.trim() || S.profile?.license || '', email: g.email.trim() || S.profile?.email || '', signature: sig, stamp: g.stamp || S.profile?.stamp || null };
    await kvSet('profile', S.profile); kvSet('inspector', S.profile.name);
  }
  return { name: g.name.trim(), license: g.license.trim(), email: g.email.trim(), signature: sig, stamp: g.stamp || null };
}

function signoffCard(ins) {
  const show = (src, stamp) => `<div class="sig-show">${src ? `<img class="sig" src="${src}" alt="Signature">` : ''}${stamp ? `<img class="stamp" src="${stamp}" alt="">` : ''}</div>`;
  const rv = ins.review;
  return `<section class="card signoff">
    <h2>Sign-off</h2>
    <div class="sign-row"><small>Inspected by</small>
      ${ins.status === 'complete' ? `${show(ins.signature, ins.inspectorStamp)}<b>${esc(ins.inspector || '—')}${ins.inspectorLicense ? ', P.E.' : ''}</b>` : signerHTML('inspector')}
    </div>
    ${ins.status === 'complete' ? `<div class="sign-row"><small>Checked by</small>
      ${rv ? `${show(rv.signature, rv.stamp)}<b>${esc(rv.name)}${rv.license ? ', P.E.' : ''}</b><span class="muted sm">${fmtDate(rv.date)}</span>` : signerHTML('reviewer')}
    </div>` : ''}
  </section>`;
}

function setupSignature() {
  for (const cv of $$('canvas[data-sigpad]')) {
    const role = cv.dataset.sigpad; const g = signer(role); const ctx = cv.getContext('2d');
    if (g.drawn) { const img = new Image(); img.onload = () => ctx.drawImage(img, 0, 0); img.src = g.drawn; }
    let drawing = false, last = null;
    const pos = (e) => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * (cv.width / r.width), (e.clientY - r.top) * (cv.height / r.height)]; };
    cv.addEventListener('pointerdown', (e) => { drawing = true; last = pos(e); cv.setPointerCapture(e.pointerId); cv.parentElement.querySelector('.sig-hint').textContent = ''; });
    cv.addEventListener('pointermove', (e) => {
      if (!drawing) return; const p = pos(e);
      ctx.strokeStyle = '#14185A'; ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(...last); ctx.lineTo(...p); ctx.stroke(); last = p;
    });
    const end = () => { if (!drawing) return; drawing = false; g.drawn = cv.toDataURL('image/png'); };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  }
}

// ---------- after render ----------
function afterTab() {
  hydrateThumbs(app);
  if (S.tab === 'mast' || S.tab === 'sub') drawDock();
  if (S.tab === 'review') setupSignature();
}
async function hydrateThumbs(root) {
  for (const img of $$('img[data-src]', root)) { if (!img.src) img.src = await photoURL(img.dataset.src); }
}

function setPath(obj, path, v) {
  const ks = path.split('.'); let o = obj;
  while (ks.length > 1) o = o[ks.shift()];
  o[ks[0]] = v;
}

// ---------- events ----------
let photoTarget = null;
// Two pickers: the gallery one (no "capture") lets phones offer camera OR photo library; the camera one opens the camera.
const fileInput = document.createElement('input');
fileInput.type = 'file'; fileInput.accept = 'image/*'; fileInput.multiple = true;
const camInput = document.createElement('input');
camInput.type = 'file'; camInput.accept = 'image/*'; camInput.setAttribute('capture', 'environment');
/** Get photos for a target: in-app camera (4:3 frame shown live) or the gallery / phone camera (then a framing step). */
async function getPhotos(target, { camera = false, multi = true } = {}) {
  photoTarget = target;
  if (camera && canUseCamera() && !S.nativeCamera) {
    const shots = await takePhotos({ multi });
    if (shots === 'gallery') { fileInput.multiple = multi; fileInput.click(); return; }
    if (shots === null) { camInput.click(); return; }   // camera blocked or "Phone camera" tapped
    if (shots.length) await usePhotos(shots);
    return;
  }
  const inp = camera ? camInput : fileInput; inp.multiple = !camera && multi; inp.click();
}

async function onPicked(input) {
  const files = [...input.files]; input.value = '';
  if (!files.length || !photoTarget) return;
  const items = []; let whole = false;
  for (let i = 0; i < files.length; i++) {
    if (whole) { items.push({ blob: files[i], full: files[i] }); continue; }
    const r = await framePhoto(files[i], { rest: files.length - 1 - i });
    if (r.allWhole) { whole = true; items.push({ blob: files[i], full: files[i] }); } else items.push(r);
  }
  await usePhotos(items);
}

/** Save framed photos (the full original is kept on this phone only) and attach them to the target. */
async function usePhotos(items) {
  const ids = [];
  for (const it of items) {
    const id = await savePhoto(it.blob, S.ins.id);
    if (it.full && it.full !== it.blob) { try { await saveBlob(it.full, S.ins.id, `original-${id}.jpg`, `${id}.orig`); } catch (e) { /* storage full: the framed photo is what matters */ } }
    ids.push(id);
  }
  if (!ids.length) return;
  const [kind, a] = photoTarget.split(':');
  if (kind === 'finding' && a === 'loc' && S.sheetFinding) {
    const f = S.sheetFinding.f; const id = ids[0];
    f.locationOriginal = id; f.locationPhoto = id; f.locationMarks = [];
    S.sheetFinding.drawPhotos();
    markupLocation(f, S.sheetFinding.drawPhotos);
    return;
  }
  if (photoTarget.startsWith('repair|') && S.repairTarget) { S.repairTarget.add(ids); toast('Repair photo saved'); return; }
  if (photoTarget.startsWith('key|')) {
    const key = photoTarget.slice(4); S.ins.photos[key] = [...(S.ins.photos[key] || []), ...ids]; save(); refreshItem(key); drawDock();
  } else if (kind === 'item') {
    const key = S.itemIndex[+a]; S.ins.photos[key] = [...(S.ins.photos[key] || []), ...ids]; save(); rerenderItem(+a);
  } else if (kind === 'finding' && S.sheetFinding) {
    const f = S.sheetFinding.f; f[a] = [...(f[a] || []), ...ids]; S.sheetFinding.drawPhotos();
  }
  toast(`${ids.length} photo${ids.length > 1 ? 's' : ''} saved`);
}
fileInput.addEventListener('change', () => onPicked(fileInput));
camInput.addEventListener('change', () => onPicked(camInput));

/** Open the mark-up editor on the untouched original; save the marked copy as the finding's location photo. */
async function markupLocation(f, redraw) {
  const orig = await db.get('photos', f.locationOriginal || f.locationPhoto);
  if (!orig) { toast('Photo not found on this device'); return; }
  const res = await openMarkup(orig.blob, f.locationMarks || []);
  if (!res) return;
  f.locationOriginal = orig.id; f.locationMarks = res.marks;
  if (res.marks.length) {
    const old = f.locationPhoto !== orig.id ? f.locationPhoto : null;
    f.locationPhoto = await saveBlob(await renderMarked(orig.blob, res.marks), S.ins.id, 'location-marked.jpg');
    if (old) db.del('photos', old);
  } else f.locationPhoto = orig.id;
  redraw(); toast(res.marks.length ? 'Marks saved' : 'Saved without marks');
}

document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]'); if (!b || b.closest('.sheet, .qf-wrap')) return;
  if (b.dataset.act === 'edit-finding' && e.target.closest('[data-act="repair-finding"]')) return;
  const act = b.dataset.act; const d = b.dataset;
  const ins = S.ins;
  if (S.readOnly && ins && location.hash.startsWith(`#/i/${ins.id}`) && RO_BLOCK.has(act)) { toast('Read-only — tap Take over to edit'); return; }
  if (act === 'quick-finding' && sync.lockedByOther(d.id)) { toast(`${sync.metaFor(d.id).lockUser} is editing that inspection`); return; }
  switch (act) {
    case 'theme': {
      const t = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
      document.documentElement.dataset.theme = t; kvSet('theme', t); toast(t === 'light' ? 'Sunlight mode on' : 'Dark mode on'); break;
    }
    case 'signout':
      if (confirm('Sign out? Inspections saved on this device stay here, but you will need the password to open the app again.')) { await signOut(); location.hash = '#/'; location.reload(); }
      break;
    case 'sort': S.recSort = S.recSort?.key === d.key ? { key: d.key, dir: -S.recSort.dir } : { key: d.key, dir: d.key === 'date' ? -1 : 1 }; drawRecords(); break;
    case 'rec-csv': recordsCSV(); break;
    case 'pview': S.pv.view = d.v; kvSet('portalView', d.v); $$('.views button').forEach((x) => x.classList.toggle('on', x.dataset.v === d.v)); drawPortal(); break;
    case 'pstatus': S.pv.status = S.pv.status === d.v ? 'all' : d.v; drawPortal(); break;
    case 'psort': S.pv.sort = S.pv.sort.key === d.v ? { key: d.v, dir: -S.pv.sort.dir } : { key: d.v, dir: d.v === 'last' ? -1 : 1 }; { const sel = $('[data-pv="sort"]'); if (sel) sel.value = d.v; } drawPortal(); break;
    case 'pv-reset': S.pv = { ...S.pv, status: 'all', series: 'All', year: 'All', q: '' }; renderCustomerHome(); break;
    case 'rig-history': S.recF = { q: `rig ${d.rig} `, contractor: 'All', type: 'All', status: 'Complete', year: 'All' }; go('#/records'); break;
    case 'install': if (deferredInstall) { deferredInstall.prompt(); deferredInstall = null; b.hidden = true; } break;
    case 'contractor': S.contractor = d.v; renderNew(); break;
    case 'start-rig': startRig(d.rig); break;
    case 'set': {
      let v = d.v; if (v === 'true') v = true; else if (v === 'false') v = false;
      const cur = d.path.split('.').reduce((o, k) => o?.[k], ins);
      setPath(ins, d.path, cur === v && typeof v === 'boolean' ? null : v);
      $$(`[data-path="${d.path}"]`).forEach((x) => { x.classList.remove('on', 'yes', 'no'); });
      const nv = d.path.split('.').reduce((o, k) => o?.[k], ins);
      $$(`[data-path="${d.path}"]`).forEach((x) => { let xv = x.dataset.v; if (xv === 'true') xv = true; else if (xv === 'false') xv = false; if (xv === nv) x.classList.add('on', ...(typeof nv === 'boolean' ? [nv ? 'yes' : 'no'] : [])); });
      if (d.path === 'type') { const t = $('.ins-title small'); if (t) t.innerHTML = `${esc(ins.rig.contractor)} · ${esc(ins.type)} · <span id="saved">Saved</span>`; }
      buzz(); save(); break;
    }
    case 'edit-rig': S.editRig = !S.editRig; renderInspection(); break;
    case 'sec-switch': {
      const on = (ins.sectionsOff || []).includes(`${d.part}:${d.no}`);
      const sec = S.checklist[d.part].find((x) => x.no === d.no);
      if (!on) {
        const rated = sec.groups.flatMap((g) => g.items).filter((it) => it.kind === 'rate' && ins.ratings[`${d.part}:${it.key}`] && !ins.auto[`${d.part}:${it.key}`] && ins.ratings[`${d.part}:${it.key}`] !== 'NA').length;
        if (rated && !confirm(`${rated} item(s) in “${sec.title}” are already rated. Switch the section off anyway? Rated items keep their rating.`)) break;
      }
      const n = setSection(ins, S.checklist, d.part, d.no, on);
      save(); renderInspection(); toast(on ? `${sec.title} switched on · ${n} items to rate` : `${sec.title} switched off · ${n} items set to N/A`); break;
    }
    case 'sec-defaults': {
      ins.sectionsOff = defaultSectionsOff(ins.rig); const n = reapplyDefaults(ins, S.checklist);
      save(); renderInspection(); toast(`${seriesLabel(rigSeries(ins.rig))} defaults applied · ${n} items N/A`); break;
    }
    case 'email-doc': await emailDialog(d.src, d.id); break;
    case 'continue-past': await continuePast(d.id); break;
    case 'rig-start': startRig(d.rig); break;
    case 'as-save': await saveSettings(); break;
    case 'as-test': await saveSettings(true); break;
    case 'env-switch': await switchEnv(d.v); break;
    case 'upd-check': await checkForUpdate(true); break;
    case 'qr-show': await showSetupQR(); break;
    case 'qr-scan': await scanSetupQR(); break;
    case 'setup-paste': { const t = prompt('Paste the setup link or code'); if (t) await applySetup(t.trim()); break; }
    case 'prof-export': await exportProfile(); break;
    case 'prof-import': profFileInput.click(); break;
    case 'email-toggle': await kvSet('emailOnCheck', d.v === 'on'); renderSettings(); break;
    case 'dev-name': { const n = prompt('Name this phone (shown to others when you are editing)', (await sync.device()).name); if (n) { await sync.renameDevice(n.trim()); renderSettings(); } break; }
    case 'sync-now': b.disabled = true; await sync.syncNow('manual'); await refreshSheet(); route(); break;
    case 'sync-full': if (confirm('Download everything from the server again? Changes not yet sent are kept.')) { await sync.fullResync(); await refreshSheet(true); route(); } break;
    case 'log-copy': await copyDebug(); break;
    case 'log-clear': sync.clearLog(); renderDebug(); break;
    case 'server-log': await showServerLog(); break;
    case 'back': if (history.length > 1) { e.preventDefault(); history.back(); } break;
    case 'as-clear-cache': await clearCache(); toast('Photo cache cleared'); renderSettings(); break;
    case 'gps':
      if (!navigator.geolocation) { toast('GPS not available on this device'); break; }
      b.textContent = 'Locating…';
      navigator.geolocation.getCurrentPosition((p) => { ins.gps = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }; ins.place = null; save(); renderInspection(); toast('Location captured'); fillCounty(ins); },
        () => { toast('Could not get a GPS fix'); renderInspection(); }, { enableHighAccuracy: true, timeout: 20000 });
      break;
    case 'filter': S.filter = d.v; renderInspection(); break;
    case 'toggle-sec': S.openSec[d.sec] = !S.openSec[d.sec]; {
      const part = d.sec[0] === 'M' ? 'mast' : 'sub'; const sec = S.checklist[part].find((s) => s.id === d.sec);
      const st = stats(ins, S.checklist); const el = $(`#sec-${d.sec}`);
      el.outerHTML = sectionCard(part, sec, st.bySection[sec.id]); hydrateThumbs($(`#sec-${d.sec}`));
      if (S.openSec[d.sec]) $(`#sec-${d.sec}`).scrollIntoView({ block: 'start', behavior: 'smooth' });
    } break;
    case 'expand-all': { const all = S.checklist[d.part].every((s) => S.openSec[s.id]); S.checklist[d.part].forEach((s) => { S.openSec[s.id] = !all; }); renderInspection(); break; }
    case 'rate': {
      const key = S.itemIndex[+d.idx];
      ins.ratings[key] = ins.ratings[key] === d.v && !d.v.startsWith('X') ? undefined : d.v;
      if (ins.ratings[key] === undefined) delete ins.ratings[key];
      if (d.v.startsWith('X')) S.xOpen[key] = false;
      delete ins.auto[key];
      buzz(); save(true); rerenderItem(+d.idx);
      if (key === S.dockKey && (d.v === 'OK' || d.v === 'NA')) dockMove(1, true); else drawDock();
      break;
    }
    case 'xopen': { const key = S.itemIndex[+d.idx]; S.xOpen[key] = !S.xOpen[key]; rerenderItem(+d.idx); break; }
    case 'rest-ok': {
      const sec = S.checklist[d.part].find((s) => s.id === d.sec); let n = 0;
      for (const g of sec.groups) for (const it of g.items) { const k = `${d.part}:${it.key}`; if (it.kind === 'rate' && !ins.ratings[k]) { ins.ratings[k] = 'OK'; n++; } }
      save(); buzz(); renderInspection(); toast(`${n} items marked OK`); break;
    }
    case 'next-unrated': nextUnrated(d.part); break;
    case 'toggle': S[d.v] = !S[d.v]; renderInspection(); break;
    case 'quick-finding': go(`#/i/${d.id}/findings`); setTimeout(() => openFinding({ id: uid(), _new: true, status: 'Damaged', damagePhotos: [] }), 150); break;
    case 'rigno-go': $('#rigno-hits .qs-hit')?.click(); break;
    case 'add-rig-no': S.newRigNo = d.v; go('#/add-rig'); break;
    case 'dock-rate': dockRate(d.v); break;
    case 'dock-x': S.dockX = !S.dockX; drawDock(); break;
    case 'dock-skip': dockMove(1, true); break;
    case 'dock-prev': dockMove(-1, false); break;
    case 'dock-rest': dockRest(); break;
    case 'dock-hide': S.dockHidden = true; drawDock(); break;
    case 'dock-show': S.dockHidden = false; drawDock(); break;
    case 'dock-photo': getPhotos(`key|${S.dockKey}`, { camera: true }); break;
    case 'dock-finding': findingFrom(S.dockKey); break;
    case 'focus-item': S.dockKey = S.itemIndex[+d.idx]; S.dockHidden = false; drawDock(); break;
    case 'goto-unrated': {
      for (const part of ['mast', 'sub']) for (const s of S.checklist[part]) for (const g of s.groups) for (const it of g.items) {
        if (it.kind === 'rate' && !ins.ratings[`${part}:${it.key}`]) { S.filter = 'todo'; go(`#/i/${ins.id}/${part}`); setTimeout(() => nextUnrated(part), 60); return; }
      }
      break;
    }
    case 'add-photo': getPhotos(d.target, { camera: true }); break;
    case 'view-photo': viewPhoto(d.photo, S.itemIndex[+d.keyIdx]); break;
    case 'finding-from': findingFrom(S.itemIndex[+d.idx]); break;
    case 'new-finding': openFinding({ id: uid(), _new: true, status: 'Damaged', damagePhotos: [] }); break;
    case 'edit-finding': openFinding(JSON.parse(JSON.stringify(ins.findings.find((f) => f.id === d.id)))); break;
    case 'verify': {
      const f = ins.carried[+d.i]; if (!f) break; f.verify = d.v;
      ins.findings.push({ id: uid(), carriedFrom: f.id, part: f.part, damage: f.damage, location: f.notes || '', notes: `Carried forward from ${fmtDate(ins.previous?.date)}.`, status: d.v, damagePhotos: [] });
      save(); renderInspection(); toast(d.v === 'Repaired' ? 'Logged as repaired' : 'Logged as still damaged'); break;
    }
    case 'sg-draw': signer(d.role).mode = 'draw'; renderInspection(); break;
    case 'sg-image': { const g = signer(d.role); g.mode = 'image'; g.sig ||= S.profile?.signature || null; renderInspection(); break; }
    case 'sg-clear': signer(d.role).drawn = null; renderInspection(); break;
    case 'sg-rmstamp': signer(d.role).stamp = null; renderInspection(); break;
    case 'sg-up': profImgTarget = `sign:${d.role}:${d.v}`; profInput.click(); break;
    case 'complete': {
      const st = stats(ins, S.checklist);
      const who = await takeSigner('inspector'); if (who.error) { toast(who.error); break; }
      if (st.total - st.done && !confirm(`${st.total - st.done} items are not rated. Finish anyway?`)) break;
      Object.assign(ins, { inspector: who.name, signature: who.signature, inspectorStamp: who.stamp, inspectorLicense: who.license, inspectorEmail: who.email });
      ins.status = 'complete'; ins.completedAt = Date.now(); S.sign = {}; await save(true); renderInspection();
      toast(navigator.onLine ? 'Finished · the team sees it under Ready for check' : 'Finished · it goes to the team when you have signal', 4000);
      sync.syncNow('finished');
      break;
    }
    case 'review-sign': {
      const who = await takeSigner('reviewer'); if (who.error) { toast(who.error); break; }
      if (who.name === ins.inspector && !confirm('You are also the inspector. Sign the check anyway?')) break;
      ins.review = { ...who, date: today(), at: Date.now() }; S.sign = {};
      buildRows(ins, S.checklist);      // fixes this inspection's AppSheet row IDs before it is saved
      await save(true); renderInspection();
      toast(navigator.onLine ? 'Checked and signed · going to AppSheet now' : 'Checked and signed · goes to AppSheet when you have signal', 4000);
      sync.syncNow('checked');
      break;
    }
    case 'as-retry': b.disabled = true; try { await call('retryAppSheet', { id: ins.id }); } catch (err) { toast(err.message); } await sync.syncNow('retry AppSheet'); renderInspection(); break;
    case 'takeover': {
      const m = S.lockMeta || {};
      if (!navigator.onLine) { toast('Taking over needs signal'); break; }
      if (!confirm(`Take over from ${m.lockUser || 'the other person'}?\n\nThey will be switched to read-only. Anything they haven't synced yet will be merged in when their phone next syncs — but tell them, so you aren't both working on it.`)) break;
      await openForEdit(ins.id, true); toast(S.readOnly ? 'Could not take over' : 'You are editing now'); break;
    }
    case 'cert-mode': ins.certMode = d.v; save(true); renderInspection(); break;
    case 'repair-item': openRepair({ key: d.key }); break;
    case 'repair-finding': openRepair({ fid: d.id }); break;
    case 'reopen':
      if (ins.review && !confirm('Reopening removes the engineer check. Continue?')) break;
      ins.status = 'draft'; delete ins.review; save(true); renderInspection(); break;
    case 'gps-link': await gpsFromLink(); break;
    case 'prof-save': await saveProfile(); break;
    case 'prof-img': profImgTarget = d.v; profInput.click(); break;
    case 'prof-rm': S.profile[d.v] = null; await kvSet('profile', S.profile); renderSettings(); break;
    case 'hand': S.profile.hand = d.v; await kvSet('profile', S.profile); applyHand(); renderSettings(); break;
    case 'export-xlsx': try { await exportExcel(ins, S.checklist); } catch (err) { toast(err.message); } break;
    case 'export-pkg': await exportPackage(ins); toast('Backup file downloaded'); break;
    case 'delete-ins': if (confirm('Delete this inspection for everyone? It is removed from the server and from every phone at their next sync. (Anything already in AppSheet stays there.)')) { await sync.endEdit(ins.id); await db.deleteInspection(ins.id); S.ins = null; go('#/'); sync.syncNow('deleted'); } break;
    default: break;
  }
});

document.addEventListener('change', async (e) => {
  if (e.target.matches('[data-act="import"]')) {
    try { const ins = await importPackage(e.target.files[0]); toast(`Imported Rig ${ins.rig.name}`); renderHome(); } catch (err) { toast(err.message); }
  }
});

const RO_BLOCK = new Set(['set', 'edit-rig', 'sec-switch', 'sec-defaults', 'gps', 'rate', 'rest-ok', 'toggle', 'quick-finding', 'dock-rate', 'dock-x', 'dock-rest',
  'dock-photo', 'dock-finding', 'add-photo', 'finding-from', 'new-finding', 'edit-finding', 'verify', 'sg-draw', 'sg-image', 'sg-clear', 'sg-rmstamp', 'sg-up',
  'complete', 'review-sign', 'cert-mode', 'repair-item', 'repair-finding', 'reopen', 'gps-link', 'delete-ins', 'as-retry']);
document.addEventListener('input', (e) => {
  const t = e.target; if (!S.ins) return;
  if (S.readOnly && !t.dataset.sg) return;
  if (t.dataset.bind) {
    let v = t.value; if (t.dataset.type === 'number') v = v === '' ? null : Number(v);
    setPath(S.ins, t.dataset.bind, v);
    if (t.dataset.bind === 'inspector') kvSet('inspector', v);
    if (t.dataset.bind === 'rig.series') {
      S.ins.sectionsOff = defaultSectionsOff(S.ins.rig); const n = reapplyDefaults(S.ins, S.checklist);
      toast(`Now ${seriesLabel(rigSeries(S.ins.rig))}: defaults re-applied · ${n} items N/A (your ratings kept)`, 4200);
    }
    save();
  } else if (t.dataset.sg) { const g = signer(t.dataset.role); g[t.dataset.sg] = t.type === 'checkbox' ? t.checked : t.value; }
  else if (t.dataset.dockNote !== undefined) { S.ins.notes[S.dockKey] = t.value; save(); }
  else if (t.dataset.bindNote !== undefined) { S.ins.notes[S.itemIndex[+t.dataset.bindNote]] = t.value; save(); }
  else if (t.dataset.bindText !== undefined) { S.ins.text[S.itemIndex[+t.dataset.bindText]] = t.value; save(); }
});

function autoAdvance(idx) {
  // gently bring the next unrated item in this section into view
  const el = $(`#it-${idx}`); if (!el) return;
  let n = el.nextElementSibling;
  while (n && !(n.classList.contains('item') && !n.classList.contains('rated') && n.querySelector('.rates'))) n = n.nextElementSibling;
  if (n) { const r = n.getBoundingClientRect(); if (r.bottom > window.innerHeight - 90) window.scrollBy({ top: r.bottom - window.innerHeight + 110, behavior: 'smooth' }); }
}

function nextUnrated(part) {
  for (const s of S.checklist[part]) for (const g of s.groups) for (const it of g.items) {
    const k = `${part}:${it.key}`;
    if (it.kind === 'rate' && !S.ins.ratings[k]) {
      if (!S.openSec[s.id]) { S.openSec[s.id] = true; renderInspection(); }
      const idx = S.itemIndex.indexOf(k); const el = $(`#it-${idx}`);
      if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.classList.add('pulse'); setTimeout(() => el.classList.remove('pulse'), 1200); }
      return;
    }
  }
  toast(`All ${part === 'mast' ? 'mast' : 'substructure'} items are rated`);
}

async function viewPhoto(id, key) {
  const url = await photoURL(id);
  const w = document.createElement('div'); w.className = 'lightbox';
  w.innerHTML = `<img src="${url}" alt=""><div class="lb-bar">${key ? `<button class="btn ghost" data-lb="del">${icon('trash')} Remove</button>` : ''}<button class="btn primary" data-lb="close">Close</button></div>`;
  document.body.appendChild(w);
  w.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-lb]')?.dataset.lb;
    if (a === 'del' && key) { S.ins.photos[key] = (S.ins.photos[key] || []).filter((p) => p !== id); await db.del('photos', id); save(); rerenderItem(S.itemIndex.indexOf(key)); }
    if (a || e.target === w) w.remove();
  });
}

// ---------- QUICK-RATE DOCK (checklist, one thumb) ----------
function dockOrder(part) {
  const off = new Set(S.ins.sectionsOff || []); const out = [];
  for (const sec of S.checklist[part]) { if (off.has(`${part}:${sec.no}`)) continue; for (const g of sec.groups) for (const it of g.items) if (it.kind === 'rate') out.push(`${part}:${it.key}`); }
  return out;
}
const secOf = (part, key) => S.checklist[part].find((s) => s.groups.some((g) => g.items.some((it) => `${part}:${it.key}` === key)));

function drawDock() {
  const el = $('#dock'); if (!el || !S.ins) return;
  const part = S.tab; const ins = S.ins;
  if (S.dockHidden) { el.innerHTML = `<button class="dock-pill" data-act="dock-show">${icon('up')} Quick rate</button><button class="fab big" data-act="new-finding" aria-label="Add finding">${icon('plus')}<span>Finding</span></button>`; return; }
  const order = dockOrder(part);
  let key = S.dockKey && order.includes(S.dockKey) ? S.dockKey : order.find((k) => !ins.ratings[k]);
  $$('.item.cur').forEach((x) => x.classList.remove('cur'));
  const fab = `<button class="dk-fab" data-act="new-finding" aria-label="Add finding">${icon('plus')}<span>Finding</span></button>`;
  if (!key) {
    el.innerHTML = `${fab}<div class="dock all-done"><div class="dk-done">${icon('check')}<b>All ${part === 'mast' ? 'mast' : 'substructure'} items rated</b></div>
      <div class="dk-rates">
      <a class="btn primary grow" href="#/i/${ins.id}/${part === 'mast' ? 'sub' : 'review'}">${part === 'mast' ? 'Substructure' : 'Review'} ${icon('next')}</a></div></div>`;
    return;
  }
  S.dockKey = key;
  const sec = secOf(part, key); const it = findItem(part, key.slice(part.length + 1));
  const v = ins.ratings[key]; const issue = v && ISSUE.has(v); const hint = ins.hints[key];
  const left = order.filter((k) => !ins.ratings[k]).length;
  const secLeft = sec.groups.flatMap((g) => g.items).filter((x) => x.kind === 'rate' && !ins.ratings[`${part}:${x.key}`]).length;
  const grp = sec.groups.find((g) => g.items.includes(it))?.title;
  const r = (k, cls = '') => `<button class="dk-r ${RATING_INFO[k].tone} ${v === k ? 'on' : ''} ${cls}" data-act="dock-rate" data-v="${k}">${RATING_INFO[k].label}</button>`;
  el.innerHTML = `${fab}<div class="dock">
    <div class="dk-item">
      <div class="dk-meta"><span>${esc(sec.no)} · ${esc(sec.title)}${grp ? ` · ${esc(grp)}` : ''}</span><span>${left} left</span></div>
      <div class="dk-label"><span class="code">${esc(it.code)}</span><b>${esc(it.label)}</b>${hint ? `<span class="tag hint t-${RATING_INFO[hint].tone}">last: ${hint}</span>` : ''}${v ? `<span class="chip t-${RATING_INFO[v].tone}">${v}</span>` : ''}</div>
    </div>
    ${S.dockX ? `<div class="dk-x">${['X1', 'X2', 'X3', 'X4'].map((k) => `<button class="xb ${RATING_INFO[k].tone} ${v === k ? 'on' : ''}" data-act="dock-rate" data-v="${k}"><b>${k}</b><small>${RATING_INFO[k].long.replace('Repair ', '')}</small></button>`).join('')}</div>` : ''}
    ${issue ? `<div class="dk-issue"><input type="text" data-dock-note placeholder="${v === 'U' ? 'Why not inspectable? (optional)' : 'What did you see? (optional)'}" value="${esc(ins.notes[key] || '')}">
      <button class="iconbtn" data-act="dock-photo" aria-label="Photo">${icon('cam')}${(ins.photos[key] || []).length ? `<em>${ins.photos[key].length}</em>` : ''}</button>
      ${ACTION.has(v) ? `<button class="btn ghost sm" data-act="dock-finding">${icon('flag')} Finding</button>` : ''}</div>` : ''}
    <div class="dk-rates">
      ${r('NA')}${r('U')}${r('M')}
      <button class="dk-r x ${v && v.startsWith('X') ? 'on' : ''}" data-act="dock-x">${v && v.startsWith('X') ? v : 'X'}</button>
      ${r('OK', `ok-big ${issue ? 'dim' : ''}`)}
    </div>
    ${issue ? `<button class="dk-next" data-act="dock-skip">Next item ${icon('next')}</button>` : ''}
    <div class="dk-sub"><button data-act="dock-prev">${icon('back')} Back</button>${secLeft > 1 && !issue ? `<button data-act="dock-rest">All OK (${secLeft})</button>` : ''}${issue ? '' : `<button data-act="dock-skip">Skip ${icon('next')}</button>`}<button data-act="dock-hide" aria-label="Hide">${icon('chev')}</button></div>
  </div>`;
  reveal(part, key);
}

function reveal(part, key) {
  const sec = secOf(part, key);
  if (!S.openSec[sec.id]) {
    S.openSec[sec.id] = true; const st = stats(S.ins, S.checklist); const el = $(`#sec-${sec.id}`);
    if (el) { el.outerHTML = sectionCard(part, sec, st.bySection[sec.id]); hydrateThumbs($(`#sec-${sec.id}`)); }
  }
  const idx = S.itemIndex.indexOf(key); const el = idx >= 0 && $(`#it-${idx}`);
  if (el) {
    el.classList.add('cur');
    const r = el.getBoundingClientRect(); const dock = $('#dock .dock'); const bottom = dock ? dock.getBoundingClientRect().top : window.innerHeight;
    if (r.top < 70 || r.bottom > bottom - 10) window.scrollBy({ top: r.top - (bottom - 70) / 2 + 20, behavior: 'smooth' });
  }
}

function refreshItem(key) {
  const idx = S.itemIndex.indexOf(key);
  if (idx >= 0 && $(`#it-${idx}`)) rerenderItem(idx); else rerenderChrome();
}

function dockRate(v) {
  const key = S.dockKey; if (!key) return;
  const ins = S.ins;
  if (ins.ratings[key] === v && !v.startsWith('X')) { delete ins.ratings[key]; } else ins.ratings[key] = v;
  delete ins.auto[key];
  S.dockX = false; buzz(); save(true); refreshItem(key);
  if (v === 'OK' || v === 'NA') dockMove(1, true); else drawDock();
}

function dockMove(dir, unratedOnly) {
  if (S.dockKey) refreshItem(S.dockKey);   // show any note typed in the dock on the list item too
  const order = dockOrder(S.tab); let i = order.indexOf(S.dockKey);
  for (let n = 0; n < order.length; n++) {
    i = (i + dir + order.length) % order.length;
    if (!unratedOnly || !S.ins.ratings[order[i]]) { S.dockKey = order[i]; break; }
  }
  if (unratedOnly && order.every((k) => S.ins.ratings[k])) S.dockKey = null;
  S.dockX = false; drawDock();
}

function dockRest() {
  const part = S.tab; const sec = secOf(part, S.dockKey); let n = 0;
  for (const g of sec.groups) for (const it of g.items) { const k = `${part}:${it.key}`; if (it.kind === 'rate' && !S.ins.ratings[k]) { S.ins.ratings[k] = 'OK'; n++; } }
  save(); buzz();
  const st = stats(S.ins, S.checklist); const el = $(`#sec-${sec.id}`);
  if (el) { el.outerHTML = sectionCard(part, sec, st.bySection[sec.id]); hydrateThumbs($(`#sec-${sec.id}`)); }
  rerenderChrome(); toast(`${n} items marked OK`); dockMove(1, true);
}

function findingFrom(key) {
  const ins = S.ins; const [part, ...r] = key.split(':'); const it = findItem(part, r.join(':'));
  const sec = S.checklist[part].find((s) => s.groups.some((g) => g.items.includes(it)));
  openFinding({ id: uid(), _new: true, area: part === 'mast' ? 'Mast' : 'Substructure', location: `${part === 'mast' ? 'Mast' : 'Substructure'} ${sec.title.toLowerCase()} — ${it.label.toLowerCase()}`,
    notes: ins.notes[key] || '', status: 'Damaged', linked: key, damagePhotos: [...(ins.photos[key] || [])] });
}

// ---------- REPAIRS (checklist X items and findings) ----------
function openRepair({ key, fid }) {
  const ins = S.ins;
  const f = fid ? ins.findings.find((x) => x.id === fid) : null;
  const [part, ...r] = key ? key.split(':') : [];
  const it = key ? findItem(part, r.join(':')) : null;
  const isDone = () => (f ? f.status === 'Repaired' : !!ins.repairs?.[key]);
  const photosOf = () => (f ? f.repairPhotos || [] : ins.repairs?.[key]?.photos || []);
  const w = document.createElement('div'); w.className = 'qf-wrap';
  const draw = () => {
    w.innerHTML = `<div class="qf done" role="dialog"><div class="qf-head"><button class="iconbtn" data-r="close">${icon('x')}</button>
      <div class="qf-title"><b>${f ? `Finding F-${ins.findings.indexOf(f) + 1}` : `${part === 'mast' ? 'Mast' : 'Sub'} ${esc(it.code)} · ${ins.ratings[key]}`}</b>
      <div class="qf-q" style="margin:4px 0 0;font-size:19px">${esc(f ? (f.label || `${f.part} · ${f.damage}`) : it.label)}</div>
      <span class="muted sm">${esc(f ? f.location || '' : ins.notes[key] || '')}</span></div></div>
      <div class="qf-body"><div class="qf-inner">
        <div class="qlbl">Repair photo <small>(optional)</small></div>
        <div class="photos">${photosOf().map((p) => `<span class="thumb"><img data-src="${p}" alt=""></span>`).join('')}
          <button class="thumb add big" data-r="photo">${icon('cam')}</button></div>
      </div></div>
      <div class="qf-foot">${isDone() ? `<button class="btn ghost qback" data-r="undo">Not repaired</button><button class="btn primary qnext" data-r="close">${icon('check')} Done</button>`
      : `<button class="btn ghost qback" data-r="close">Cancel</button><button class="btn ok-btn qnext" data-r="done">${icon('check')} Mark repaired</button>`}</div></div>`;
    hydrateThumbs(w);
  };
  const markDone = () => {
    if (f) { f.status = 'Repaired'; f.repairedDate = today(); f.repairPhotos ||= []; }
    else { ins.repairs ||= {}; ins.repairs[key] ||= { date: today(), photos: [] }; }
  };
  S.repairTarget = { add: (ids) => { markDone(); if (f) f.repairPhotos.push(...ids); else ins.repairs[key].photos.push(...ids); save(true); draw(); } };
  document.body.appendChild(w); requestAnimationFrame(() => w.classList.add('in')); draw();
  w.addEventListener('click', (e) => {
    const b = e.target.closest('[data-r]'); if (!b && e.target !== w) return;
    const a = b ? b.dataset.r : 'close';
    if (a === 'photo') { getPhotos('repair|x', { camera: true, multi: false }); return; }
    if (a === 'done') { markDone(); save(true); buzz(); toast('Marked repaired'); }
    if (a === 'undo') { if (f) { f.status = 'Damaged'; delete f.repairedDate; } else delete ins.repairs[key]; save(true); toast('Marked not repaired'); }
    w.remove(); S.repairTarget = null; renderInspection();
  });
}

// ---------- LOCATION FROM A LINK ----------
function coordsIn(text) {
  const t = decodeURIComponent(String(text || ''));
  const m = /@(-?\d+\.\d+),\s*(-?\d+\.\d+)/.exec(t) || /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/.exec(t)
    || /[?&](?:q|query|ll|destination)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/.exec(t) || /^\s*(-?\d{1,2}\.\d+)\s*[, ]\s*(-?\d{1,3}\.\d+)\s*$/.exec(t);
  return m ? { lat: Number(m[1]), lng: Number(m[2]) } : null;
}
async function gpsFromLink() {
  const v = $('#maplink').value.trim(); if (!v) { toast('Paste a Google Maps link first'); return; }
  let c = coordsIn(v); let place = null;
  if (!c) {
    if (!/goo\.gl|google\./.test(v)) { toast('That does not look like a map link or coordinates'); return; }
    if (!navigator.onLine || !(await getConfig()).url) { toast('Short links need signal and the AppSheet link. Open it in Maps and copy the long link instead.', 5000); return; }
    try { const r = await placeFromLink(v); c = { lat: r.lat, lng: r.lng }; place = { county: r.county, state: r.state }; } catch (err) { toast(`Could not read that link: ${err.message}`, 5000); return; }
  }
  S.ins.gps = { lat: c.lat, lng: c.lng, acc: 0, src: 'link' }; S.ins.place = place; save(); renderInspection(); toast('Location set from link');
  if (!place) fillCounty(S.ins);
}
async function fillCounty(ins) {
  if (!ins.gps || ins.place?.county || !navigator.onLine || !(await getConfig()).url) return;
  try { const r = await countyFor(ins.gps.lat, ins.gps.lng); if (r.county) { ins.place = { county: r.county, state: r.state }; if (S.ins === ins) { save(); if (S.tab === 'setup') renderInspection(); } } } catch (e) { /* offline or quota */ }
}

// ---------- PROFILE (name, licence, signature, PE stamp, hand) ----------
let profImgTarget = null;
const profInput = document.createElement('input'); profInput.type = 'file'; profInput.accept = 'image/*';
profInput.addEventListener('change', async () => {
  const f = profInput.files[0]; profInput.value = ''; if (!f || !profImgTarget) return;
  if (profImgTarget.startsWith('sign:')) {
    const [, role, what] = profImgTarget.split(':'); const g = signer(role); const img = await toPNG(f, what === 'stamp' ? 700 : 1000);
    if (what === 'stamp') g.stamp = img; else { g.sig = img; g.mode = 'image'; }
    renderInspection(); return;
  }
  S.profile[profImgTarget] = await toPNG(f, profImgTarget === 'stamp' ? 600 : 900);
  await kvSet('profile', S.profile); renderSettings(); toast(profImgTarget === 'stamp' ? 'Stamp saved' : 'Signature saved');
});
// Keep transparency; make a white paper background transparent so the signature sits cleanly on the report.
function toPNG(file, max) {
  return new Promise((res) => {
    const img = new Image(); img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height)); const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const x = c.getContext('2d'); x.drawImage(img, 0, 0, c.width, c.height);
      const d = x.getImageData(0, 0, c.width, c.height); const a = d.data;
      for (let i = 0; i < a.length; i += 4) { const l = Math.min(a[i], a[i + 1], a[i + 2]); if (l > 225) a[i + 3] = 0; else if (l > 180) a[i + 3] = Math.min(a[i + 3], Math.round(((225 - l) / 45) * 255)); }
      x.putImageData(d, 0, 0); res(c.toDataURL('image/png')); URL.revokeObjectURL(img.src);
    };
    img.src = URL.createObjectURL(file);
  });
}
async function saveProfile() {
  S.profile = { ...S.profile, name: $('#pf-name').value.trim(), license: $('#pf-lic').value.trim(), email: $('#pf-email').value.trim() };
  await kvSet('profile', S.profile); if (S.profile.name) kvSet('inspector', S.profile.name); toast('Profile saved');
}

// ---------- SETTINGS ----------
const loadScript = (src) => new Promise((res, rej) => { if (document.querySelector(`script[src="${src}"]`)) return res(); const sc = document.createElement('script'); sc.src = src; sc.onload = res; sc.onerror = () => rej(new Error(`Could not load ${src}`)); document.head.appendChild(sc); });

async function renderSettings() {
  const admin = S.role === 'admin';
  const raw = admin ? await getRaw() : null; const cs = admin ? await cacheStats() : null;
  const conn = (m) => raw[m === 'LIVE' ? 'live' : 'test'];
  const dev = admin ? await sync.device() : null; const st = sync.status();
  const emailOn = await kvGet('emailOnCheck', true);
  const upd = await kvGet('updateCheck', null);
  app.innerHTML = `${topbar()}<main class="wrap settings">
    <a class="back" href="#/">${icon('back')} Home</a>
    <h1 class="page-title">Settings</h1>

    <section class="card">
      <div class="card-head"><h2>App version</h2><span class="tag">v${esc(CONFIG.version)}</span></div>
      <p class="muted sm">Updated ${fmtDate(CONFIG.built)}${upd ? ` · last checked ${ago(upd.at)}${upd.latest && upd.latest !== CONFIG.version ? ` · <b>v${esc(upd.latest)} available</b>` : ' · up to date'}` : ''}. New versions install automatically when the app opens with signal.</p>
      <button class="btn ghost" data-act="upd-check">${icon('down')} Check for update</button>
    </section>

    ${admin ? `<section class="card">
      <h2>Profile</h2>
      <p class="muted sm">Your name fills the inspector field; your email gets the report when an inspection is checked. Signature and PE stamp go on documents you sign. Kept on this phone — export it to move it to another phone.</p>
      <div class="form-grid">
        <label class="field"><span>Name</span><input id="pf-name" value="${esc(S.profile?.name || '')}" autocomplete="name" placeholder="e.g. Calin Canahai"></label>
        <label class="field"><span>PE license no. <small class="muted">(optional)</small></span><input id="pf-lic" value="${esc(S.profile?.license || '')}"></label>
        <label class="field span2"><span>Email</span><input id="pf-email" type="email" inputmode="email" value="${esc(S.profile?.email || raw.inspectorEmail || '')}" placeholder="you@veristic.com"></label>
      </div>
      <div class="prof-imgs">
        ${['signature', 'stamp'].map((k) => `<div class="prof-img"><small>${k === 'signature' ? 'Signature' : 'PE stamp'}</small>
          <div class="pi-box">${S.profile?.[k] ? `<img src="${S.profile[k]}" alt="">` : `<span class="muted sm">No ${k === 'signature' ? 'signature' : 'stamp'} yet</span>`}</div>
          <div class="pi-btns"><button class="btn ghost sm" data-act="prof-img" data-v="${k}">${icon('up')} Upload</button>${S.profile?.[k] ? `<button class="btn ghost sm" data-act="prof-rm" data-v="${k}">${icon('trash')}</button>` : ''}</div></div>`).join('')}
      </div>
      <div class="actions row"><button class="btn primary" data-act="prof-save">Save profile</button>
        <button class="btn ghost" data-act="prof-export">${icon('down')} Export profile</button><button class="btn ghost" data-act="prof-import">${icon('up')} Import profile</button></div>
    </section>

    <section class="card">
      <h2>One-handed mode</h2>
      <p class="muted sm">Puts the main buttons (OK, Next, Save, + Finding) on your thumb's side.</p>
      <div class="seg">${[['right', 'Right-handed'], ['left', 'Left-handed']].map(([k, l]) => `<button class="${(S.profile?.hand || 'right') === k ? 'on' : ''}" data-act="hand" data-v="${k}">${l}</button>`).join('')}</div>
    </section>

    <section class="card">
      <div class="card-head"><h2>Connection</h2><span class="tag ${raw.mode === 'LIVE' ? 'live' : ''}">${raw.mode}</span></div>
      <p class="muted sm">Everyone on the team must use the same connection. The easy way: one person shows the setup QR code, everyone else scans it.</p>
      <div class="actions row"><button class="btn primary" data-act="qr-scan">${icon('qr')} Scan setup QR</button><button class="btn ghost" data-act="qr-show">${icon('qr')} Show setup QR</button><button class="btn ghost sm" data-act="setup-paste">Paste setup code</button></div>
      <div class="field"><span>Working in</span><div class="seg">${['TEST', 'LIVE'].map((m) => `<button class="${raw.mode === m ? 'on' : ''} ${m === 'LIVE' ? 'live' : ''}" data-act="env-switch" data-v="${m}">${m}</button>`).join('')}</div>
        <small class="muted">TEST and LIVE keep separate inspections on this phone. LIVE writes checked inspections to the real AppSheet sheet and photo folders.</small></div>
      <details ${conn('TEST').url || conn('LIVE').url ? '' : 'open'}><summary>Server links (filled in by the QR code)</summary>
      ${['TEST', 'LIVE'].map((m) => `<fieldset class="conn ${raw.mode === m ? 'cur' : ''}"><legend>${m} server</legend><div class="form-grid">
        <label class="field span2"><span>Web app URL</span><input id="as-url-${m}" type="url" placeholder="https://script.google.com/macros/s/…/exec" value="${esc(conn(m).url || '')}" autocomplete="off"></label>
        <label class="field span2"><span>Access key</span><input id="as-key-${m}" type="password" value="${esc(conn(m).key || '')}" autocomplete="off"></label></div></fieldset>`).join('')}
      <div class="actions row"><button class="btn primary" data-act="as-save">Save</button><button class="btn ghost" data-act="as-test">Save &amp; test ${esc(raw.mode)}</button></div>
      </details>
      <div id="as-result" class="muted sm"></div>
      <p class="muted sm">This phone shows as <b>${esc(dev.name)}</b> to others. <button class="link sm" data-act="dev-name">Rename</button></p>
    </section>

    <section class="card">
      <div class="card-head"><h2>Sync</h2><a class="net net-pill" href="#/debug"></a></div>
      <p class="muted sm">${st.last?.at ? `Last sync ${ago(st.last.at)}${st.last.ok ? '' : ` — failed: ${esc(st.last.error)}`}` : 'Not synced yet'} · ${st.pending} change${st.pending === 1 ? '' : 's'} waiting to send.</p>
      <div class="actions row"><button class="btn ghost" data-act="sync-now">${icon('sync')} Sync now</button><a class="btn ghost" href="#/debug">${icon('bug')} Sync &amp; debug</a></div>
    </section>

    <section class="card">
      <h2>Email the report when checked</h2>
      <p class="muted sm">When an inspection is checked and signed, the report and certificate are emailed as a PDF to the inspector and the reviewer (the emails in their profiles). Sent from the Google account that runs the server.</p>
      <div class="seg">${[['on', 'On'], ['off', 'Off']].map(([k, l]) => `<button class="${(emailOn ? 'on' : 'off') === k ? 'on' : ''}" data-act="email-toggle" data-v="${k}">${l}</button>`).join('')}</div>
    </section>

    <section class="card">
      <h2>Photos kept on this phone</h2>
      <p class="muted sm">Photos from AppSheet and from other phones are downloaded the first time they're shown, then kept for offline use.</p>
      <p><b>${cs.count}</b> photos · ${(cs.bytes / 1048576).toFixed(1)} MB</p>
      <button class="btn ghost sm" data-act="as-clear-cache">Clear photo cache</button>
    </section>` : ''}

    <section class="card">
      <h2>Account</h2>
      <p class="muted sm">Signed in as <b>${esc(S.role === 'customer' ? S.displayName : 'Veristic (admin)')}</b>${S.role === 'customer' ? ' · portal' : ''}. Inspections saved on this phone stay here after signing out.</p>
      <button class="btn ghost danger" data-act="signout">${icon('lock')} Sign out</button>
    </section>
  </main>`;
  netPill();
}

async function saveSettings(test) {
  const raw = await getRaw();
  for (const m of ['TEST', 'LIVE']) raw[m === 'LIVE' ? 'live' : 'test'] = { url: $(`#as-url-${m}`).value.trim(), key: $(`#as-key-${m}`).value.trim() };
  await saveRaw(raw); toast('Saved');
  await sync.init(syncHooks);
  if (test) await testConnection(raw.mode);
  sync.syncNow('settings saved'); refreshSheet();
}

async function testConnection(mode) {
  const out = $('#as-result'); if (out) out.textContent = 'Testing…';
  try {
    const r = await ping();
    const ok = r.mode === mode;
    const html = `${ok ? '<span class="ok-text">Connected</span>' : '<span class="err-text">Mode mismatch</span>'} to <b>${esc(r.sheet)}</b> — server v${esc(r.server || '?')} in <b>${esc(r.mode)}</b> mode${ok ? '' : `, but this phone is set to ${esc(mode)}`}${r.ready === false ? ' · <span class="err-text">run setup() in the script</span>' : ''}`;
    if (out) out.innerHTML = html; return ok;
  } catch (err) { if (out) out.innerHTML = `<span class="err-text">Not connected:</span> ${esc(err.message)}`; return false; }
}

async function switchEnv(mode) {
  const raw = await getRaw(); if (raw.mode === mode) return;
  if (mode === 'LIVE' && !confirm('Switch to LIVE?\n\nYou will see the live inspections. Checked inspections are written to the real AppSheet sheet and photo folders.\n\nYour TEST inspections stay on this phone under TEST.')) return;
  for (const m of ['TEST', 'LIVE']) { const u = $(`#as-url-${m}`); if (u) raw[m === 'LIVE' ? 'live' : 'test'] = { url: u.value.trim(), key: $(`#as-key-${m}`).value.trim() }; }
  if (S.ins) await sync.endEdit(S.ins.id);
  raw.mode = mode; await saveRaw(raw);
  toast(`Switching to ${mode}…`); setTimeout(() => { location.hash = '#/'; location.reload(); }, 300);
}

// ----- updates -----
/** Look for a newer version on the server; when there is one, send what's waiting, then install it and reload. */
async function checkForUpdate(manual) {
  if (!navigator.onLine) { if (manual) toast('Checking for updates needs signal'); return; }
  try {
    const r = await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' });
    const v = await r.json();
    await kvSet('updateCheck', { at: Date.now(), latest: v.version });
    if (v.version === CONFIG.version) { if (manual) { toast(`Up to date — v${CONFIG.version}`); if (location.hash === '#/settings') renderSettings(); } return; }
    toast(`Updating to v${v.version}…`, 8000);
    if (S.role === 'admin') { flushSave(); await sync.syncNow('before update'); }
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) {
      await reg.update();
      const w = reg.installing || reg.waiting;
      if (w) await new Promise((res) => { if (w.state === 'activated') return res(); w.addEventListener('statechange', () => { if (w.state === 'activated') res(); }); setTimeout(res, 15000); });
    }
    location.reload();
  } catch (e) { if (manual) toast(`Could not check: ${e.message}`); }
}

// ----- setup QR -----
const b64u = { enc: (s) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), dec: (s) => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/')))) };
async function pinKey(pin, salt) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 150000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
const bytesB64 = (u8) => btoa(String.fromCharCode(...u8));
const b64Bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function sealText(text, pin) {
  if (!pin) return { t: text };
  const salt = crypto.getRandomValues(new Uint8Array(16)); const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await pinKey(pin, salt), new TextEncoder().encode(text)));
  return { s: bytesB64(salt), i: bytesB64(iv), c: bytesB64(ct) };
}
async function openText(o, askPin) {
  if (o.t) return o.t;
  const pin = await askPin(); if (!pin) throw new Error('No PIN');
  try { return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64Bytes(o.i) }, await pinKey(pin, b64Bytes(o.s)), b64Bytes(o.c))); } catch (e) { throw new Error('Wrong PIN'); }
}

async function setupLink() {
  const raw = await getRaw();
  const pin = prompt('Optional: a PIN to protect the setup code (others type it after scanning). Leave blank for none.') ?? null;
  if (pin === null) return null;
  const payload = JSON.stringify({ v: 1, mode: raw.mode, test: raw.test, live: raw.live });
  const sealed = await sealText(payload, pin.trim());
  return `${location.origin}${location.pathname}#setup=${b64u.enc(JSON.stringify(sealed))}`;
}

async function showSetupQR() {
  const raw = await getRaw();
  if (!raw.test?.url && !raw.live?.url) { toast('Set up the server links first'); return; }
  const link = await setupLink(); if (!link) return;
  await loadScript('vendor/qrcode.min.js');
  const qr = window.qrcode(0, 'M'); qr.addData(link); qr.make();
  const w = document.createElement('div'); w.className = 'qf-wrap';
  w.innerHTML = `<div class="qf done qr-dlg" role="dialog"><div class="qf-saved">${icon('qr')}<b>Scan in RigCheck → Settings → Scan setup QR</b></div>
    <div class="qr-box">${qr.createSvgTag({ cellSize: 6, margin: 4, scalable: true })}</div>
    <p class="muted sm" style="padding:0 16px">Sets up both servers (TEST and LIVE) and switches the phone to <b>${esc(raw.mode)}</b>. Contains the access keys — only show it to the team.</p>
    <div class="qf-again"><button class="btn ghost" data-c="copy">Copy as text</button><button class="btn primary" data-c="close">Done</button></div></div>`;
  document.body.appendChild(w); requestAnimationFrame(() => w.classList.add('in'));
  w.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-c]'); if (!b && e.target !== w) return;
    if (b?.dataset.c === 'copy') { try { await navigator.clipboard.writeText(link); toast('Copied'); } catch (er) { prompt('Copy this', link); } return; }
    w.remove();
  });
}

async function scanSetupQR() {
  const text = await scanQR(); if (text) await applySetup(text);
}

/** Camera QR scanner (works inside the installed app on iPhone and Android). */
async function scanQR() {
  if (!navigator.mediaDevices?.getUserMedia) { toast('No camera access here — use Paste setup code'); return null; }
  await loadScript('vendor/jsQR.min.js');
  return new Promise((resolve) => {
    const w = document.createElement('div'); w.className = 'cam-wrap';
    w.innerHTML = `<video playsinline muted></video><div class="qr-aim"></div><div class="cam-top"><b>Point at the setup QR code</b></div>
      <div class="cam-bar"><button class="btn ghost" data-c="close">Cancel</button></div>`;
    document.body.appendChild(w);
    const video = w.querySelector('video'); let stream; let done = false;
    const finish = (val) => { if (done) return; done = true; stream?.getTracks().forEach((t) => t.stop()); w.remove(); resolve(val); };
    w.addEventListener('click', (e) => { if (e.target.closest('[data-c="close"]')) finish(null); });
    const det = 'BarcodeDetector' in window ? new window.BarcodeDetector({ formats: ['qr_code'] }) : null;
    const cv = document.createElement('canvas'); const ctx = cv.getContext('2d', { willReadFrequently: true });
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false }).then((s) => {
      stream = s; video.srcObject = s; video.play();
      const tick = async () => {
        if (done) return;
        if (video.readyState >= 2) {
          try {
            if (det) { const r = await det.detect(video); if (r[0]) return finish(r[0].rawValue); }
            else {
              const sc = Math.min(1, 640 / video.videoWidth); cv.width = video.videoWidth * sc; cv.height = video.videoHeight * sc;
              ctx.drawImage(video, 0, 0, cv.width, cv.height);
              const r = window.jsQR(ctx.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height);
              if (r?.data) return finish(r.data);
            }
          } catch (e) { /* keep trying */ }
        }
        setTimeout(tick, 180);
      };
      tick();
    }).catch(() => { toast('Camera blocked — allow camera access, or use Paste setup code', 5000); finish(null); });
  });
}

async function applySetup(text) {
  try {
    const m = /#setup=([\w-]+)/.exec(text) || /^([\w-]{20,})$/.exec(text);
    if (!m) throw new Error('That is not a RigCheck setup code');
    const sealed = JSON.parse(b64u.dec(m[1]));
    const cfg = JSON.parse(await openText(sealed, async () => prompt('Setup PIN')));
    if (cfg.v !== 1) throw new Error('Unknown setup code version');
    const raw = await getRaw();
    const changed = raw.mode !== cfg.mode;
    Object.assign(raw, { test: cfg.test || raw.test, live: cfg.live || raw.live, mode: cfg.mode || raw.mode });
    await saveRaw(raw);
    toast(`Set up · ${raw.mode}`, 4000);
    if (location.hash.startsWith('#setup=')) history.replaceState(null, '', location.pathname + '#/settings');
    if (changed || !S.checklist) { setTimeout(() => location.reload(), 500); return; }
    await sync.init(syncHooks); renderSettings(); await testConnection(raw.mode); sync.syncNow('setup'); refreshSheet(true);
  } catch (e) { toast(e.message, 5000); }
}

/** Opened from a setup link (e.g. scanned with the phone's own camera). */
async function renderSetupLink() {
  const h = location.hash;
  if (S.role !== 'admin') { go('#/'); return; }
  await applySetup(h);
  if (location.hash.startsWith('#setup=')) go('#/settings');
}

// ----- profile export / import -----
async function exportProfile() {
  const p = S.profile || {};
  if (!p.name) { toast('Fill in and save your profile first'); return; }
  const pin = prompt('Optional: a password for the file (asked when importing). Recommended — it contains your signature and stamp.') ?? null;
  if (pin === null) return;
  const data = { app: 'RigCheck', kind: 'profile', v: 1, exported: new Date().toISOString(), sealed: await sealText(JSON.stringify({ profile: p, emailOnCheck: await kvGet('emailOnCheck', true) }), pin.trim()) };
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = `RigCheck profile - ${p.name.replace(/[^\p{L}\p{N} ._-]/gu, '')}.json`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('Profile file downloaded — open it on the other phone with Import profile', 4500);
}
const profFileInput = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,application/json', hidden: true });
document.body.appendChild(profFileInput);
profFileInput.addEventListener('change', async () => {
  const f = profFileInput.files[0]; profFileInput.value = ''; if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    if (d.kind !== 'profile') throw new Error('Not a RigCheck profile file');
    const inner = JSON.parse(await openText(d.sealed, async () => prompt('Password for this profile file')));
    S.profile = { ...S.profile, ...inner.profile }; await kvSet('profile', S.profile);
    if (typeof inner.emailOnCheck === 'boolean') await kvSet('emailOnCheck', inner.emailOnCheck);
    applyHand(); toast(`Profile imported — ${S.profile.name}`); renderSettings();
  } catch (e) { toast(e.message, 4500); }
});

// ---------- SYNC & DEBUG ----------
async function renderDebug() {
  const info = await sync.debugInfo(); const st = sync.status();
  const list = (await db.all('inspections')).sort((a, b) => b.updated - a.updated);
  const ids = [...new Set([...list.map((i) => i.id), ...Object.keys(info.meta)])];
  const row = (id) => {
    const ins = list.find((i) => i.id === id); const m = info.meta[id] || {}; const l = info.local[id] || {};
    const lock = m.lockLive ? `${esc(m.lockUser)}${m.lockDevice === info.device.id ? ' (this phone)' : ''}` : '—';
    const as = m.status === 'checked' ? (m.appsheetVersion >= m.version && m.appsheetVersion ? `<span class="ok-text">v${m.appsheetVersion} ✓</span>` : `<span class="err-text">${esc(m.appsheetError || 'pending')}</span>`) : '—';
    return `<tr><td><b>Rig ${esc(ins?.rig?.name || m.rig || '?')}</b><br><span class="muted mono">${esc(id)}</span></td>
      <td>${esc(m.status || ins?.status || '')}${ins?.review ? ' ✓' : ''}</td>
      <td class="mono">${l.base ?? '—'} / ${m.version ?? '—'}${l.dirty ? ' <span class="err-text">●</span>' : ''}${info.blocked[id] ? ' <span class="err-text">blocked</span>' : ''}</td>
      <td>${lock}</td><td>${as}</td><td class="sm">${m.updatedBy ? esc(m.updatedBy) : ''}${m.updated ? `<br><span class="muted">${ago(m.updated)}</span>` : ''}</td></tr>`;
  };
  app.innerHTML = `${topbar()}<main class="wrap debug">
    <a class="back" href="#/" data-act="back">${icon('back')} Back</a>
    <h1 class="page-title">Sync &amp; debug</h1>
    <section class="card">
      <div class="card-head"><h2>Status</h2><a class="net net-pill" href="#/debug"></a></div>
      <dl class="kv2">
        <dt>Environment</dt><dd><b>${esc(info.env)}</b></dd>
        <dt>Server</dt><dd class="mono sm">${info.url ? esc(info.url.replace(/^https:\/\/script\.google\.com\/macros\/s\//, '…/').slice(0, 48)) + '…' : '<span class="err-text">not set</span>'} · key …${esc(info.keyEnd || '—')}</dd>
        <dt>This phone</dt><dd>${esc(info.device.name)} <span class="muted mono">${esc(info.device.id)}</span></dd>
        <dt>Last sync</dt><dd>${info.last ? `${ago(info.last.at)} · ${info.last.ok ? `sent ${info.last.pushed}, received ${info.last.pulled} (${info.last.ms} ms)` : `<span class="err-text">${esc(info.last.error)}</span>`} · ${esc(info.last.reason || '')}` : 'never'}</dd>
        <dt>Waiting to send</dt><dd>${st.pending} inspection${st.pending === 1 ? '' : 's'}</dd>
        <dt>Download position</dt><dd class="mono">${info.cursor}</dd>
        <dt>Photos uploaded</dt><dd>${info.uploadedCount}</dd>
        <dt>Records (AppSheet)</dt><dd>${S.sheetAt ? `${S.past.length} inspections · updated ${ago(S.sheetAt)}` : 'using the copy built into the app'}</dd>
        <dt>Editing now</dt><dd>${info.editing ? esc(info.editing) : '—'}</dd>
      </dl>
      <div class="actions row"><button class="btn primary" data-act="sync-now">${icon('sync')} Sync now</button><button class="btn ghost" data-act="sync-full">Full resync</button>
        <button class="btn ghost" data-act="log-copy">Copy debug log</button><button class="btn ghost" data-act="server-log">Server log</button></div>
      <div id="srv-log"></div>
    </section>
    <section class="card"><h2>Inspections</h2>
      <p class="muted sm">Version: this phone's copy / the server's. <span class="err-text">●</span> = changes on this phone not sent yet.</p>
      <div class="tbl-wrap"><table class="dbg"><thead><tr><th>Inspection</th><th>Status</th><th>Version</th><th>Editing</th><th>AppSheet</th><th>Last saved</th></tr></thead>
      <tbody>${ids.map(row).join('') || '<tr><td colspan="6" class="muted">Nothing yet</td></tr>'}</tbody></table></div>
    </section>
    <section class="card"><div class="card-head"><h2>Log</h2><button class="btn ghost sm" data-act="log-clear">Clear</button></div>
      <ol class="log">${info.log.slice(0, 150).map((e) => `<li class="lv-${e.level}"><time>${new Date(e.t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' })}</time> ${esc(e.msg)}</li>`).join('') || '<li class="muted">Empty</li>'}</ol>
    </section>
  </main>`;
  netPill();
}

async function copyDebug() {
  const info = await sync.debugInfo();
  const text = [`RigCheck v${CONFIG.version} · ${info.env} · ${info.device.name} (${info.device.id}) · ${new Date().toISOString()}`,
    `server ${info.url ? info.url.slice(-20) : 'not set'} · key …${info.keyEnd} · cursor ${info.cursor} · last ${JSON.stringify(info.last)}`,
    'INSPECTIONS (id local/server dirty lock appsheet):',
    ...Object.keys({ ...info.meta, ...info.local }).map((id) => { const m = info.meta[id] || {}; const l = info.local[id] || {}; return `  ${id} rig ${m.rig || '?'} ${m.status || ''} ${l.base ?? '-'}/${m.version ?? '-'}${l.dirty ? ' DIRTY' : ''}${m.lockLive ? ` lock:${m.lockUser}` : ''} as:${m.appsheetVersion ?? '-'} ${m.appsheetError || ''}`; }),
    'LOG:', ...info.log.slice(0, 120).map((e) => `  ${new Date(e.t).toISOString()} ${e.level} ${e.msg}`)].join('\n');
  try { await navigator.clipboard.writeText(text); toast('Debug log copied — paste it into a message'); } catch (e) { prompt('Copy this', text); }
}

async function showServerLog() {
  const el = $('#srv-log'); el.innerHTML = '<p class="muted sm">Loading…</p>';
  try {
    const r = await call('log', { n: 40 });
    el.innerHTML = `<h3>Server log (last ${r.log.length})</h3><ol class="log">${r.log.map((l) => `<li><time>${new Date(l.time).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</time> <b>${esc(l.event)}</b> ${esc(l.id)} ${esc(l.user)} ${esc(l.detail)}</li>`).join('')}</ol>`;
  } catch (e) { el.innerHTML = `<p class="err-text sm">${esc(e.message)}</p>`; }
}

// ---------- CUSTOMER PORTAL HOME ----------
const STATUS = {
  overdue: { label: 'Overdue', tone: 'x' },
  soon: { label: 'Due in 90 days', tone: 'm' },
  progress: { label: 'In progress', tone: 'u' },
  current: { label: 'Current', tone: 'ok' },
  none: { label: 'No Cat III on file', tone: 'na' },
};
const RES_LABEL = { ok: 'Fit', m: 'Conditions', x: 'Not fit' };

function seriesOf(rig) { return seriesLabel(rigSeries(rig)); }

function rigStatus() {
  const now = Date.now();
  return S.rigs.map((rig) => {
    const insps = S.past.filter((p) => p.rigId === rig.id).sort((a, b) => (a.date < b.date ? 1 : -1));
    const complete = insps.filter((p) => p.status === 'Complete');
    const lastC = complete[0] ? pastInspection(complete[0].id) : null;
    const progress = insps[0] && insps[0].status === 'In Progress' ? insps[0] : null;
    const dd = dueDates(rig.id, S.past); const due = dd.cat3; const cat4 = dd.cat4;
    const days = due ? Math.round((new Date(due) - now) / 864e5) : null;
    const res = lastC ? result(lastC, stats(lastC, S.checklist)) : null;
    const status = progress ? 'progress' : days == null ? 'none' : days < 0 ? 'overdue' : days <= 90 ? 'soon' : 'current';
    return { rig, series: seriesOf(rig), insps, complete, lastC, progress, due, cat4, days, res, status };
  });
}

function portalRows() {
  const f = S.pv; const q = f.q.trim().toLowerCase();
  let rows = S.rigRows.filter((r) => (f.series === 'All' || r.series === f.series)
    && (!q || ` rig ${r.rig.name} ${r.rig.mastSerial} ${r.rig.subSerial} `.toLowerCase().includes(q)));
  if (f.year !== 'All') {
    rows = rows.filter((r) => r.insps.some((p) => p.date.startsWith(f.year)))
      .map((r) => { const c = r.complete.find((p) => p.date.startsWith(f.year)); const li = c ? pastInspection(c.id) : null;
        return { ...r, lastC: li, res: li ? result(li, stats(li, S.checklist)) : null }; });
  }
  const statusCounts = Object.fromEntries(Object.keys(STATUS).map((k) => [k, rows.filter((r) => r.status === k).length]));
  const total = rows.length;
  if (f.status !== 'all') rows = rows.filter((r) => r.status === f.status);
  const { key, dir } = f.sort;
  const v = (r) => ({ due: r.days ?? 1e9, rig: parseFloat(r.rig.name) || 0, last: r.lastC ? r.lastC.date : '', series: r.series }[key]);
  rows.sort((a, b) => { const A = v(a), B = v(b); return (A > B ? 1 : A < B ? -1 : 0) * dir || (parseFloat(a.rig.name) - parseFloat(b.rig.name)); });
  return { rows, statusCounts, total };
}

const dueLabel = (r) => (r.days == null ? '<span class="muted">—</span>'
  : r.days < 0 ? `<span class="c-over">${-r.days} days overdue</span>`
    : r.days <= 90 ? `<span class="c-soon">In ${r.days} days</span>` : `<span>${fmtDate(r.due)}</span>`);
const resPill = (r) => (r.res ? `<span class="rpill t-${r.res.tone}"><i class="dot ${r.res.tone}"></i>${RES_LABEL[r.res.tone]}</span>` : '<span class="muted sm">—</span>');
const docBtns = (r, compact) => (r.lastC ? `<a class="dbtn" href="#/past/${r.lastC.id}" title="Inspection report">${icon('doc')}${compact ? '' : '<span>Report</span>'}</a>${r.res && r.res.cert ? `<a class="dbtn" href="#/past/${r.lastC.id}/cert" title="Certificate">${icon('award')}${compact ? '' : '<span>Certificate</span>'}</a>` : ''}` : '<span class="muted sm">No documents yet</span>');

async function renderCustomerHome() {
  S.lastList = '#/';
  S.rigRows = rigStatus();
  S.pv ||= { view: await kvGet('portalView', 'list'), status: 'all', series: 'All', year: 'All', q: '', sort: { key: 'due', dir: 1 } };
  const series = ['All', ...[...new Set(S.rigRows.map((r) => r.series))].sort()];
  const years = ['All', ...[...new Set(S.past.map((p) => p.date.slice(0, 4)))].sort().reverse()];
  const nReports = S.past.filter((p) => p.status === 'Complete').length;
  app.innerHTML = `${topbar()}
  <main class="wrap wide portal">
    <header class="p-head">
      <div class="p-id">${logoImg('p-mark')}
        <div><div class="eyebrow">Customer portal</div><h1>${esc(S.displayName)}</h1>
        <span class="muted sm">${S.rigRows.length} rigs · ${nReports} inspection reports · inspected by ${esc(CONFIG.companyName)}</span></div></div>
      <div class="seg views">${[['list', 'List', 'rows'], ['board', 'Board', 'board'], ['timeline', 'Timeline', 'cal']].map(([k, l, ic]) => `<button class="${S.pv.view === k ? 'on' : ''}" data-act="pview" data-v="${k}">${icon(ic)}<span>${l}</span></button>`).join('')}</div>
    </header>
    <div class="p-status" id="pstatus"></div>
    <div class="p-tools">
      <div class="search slim">${icon('search')}<input id="pq" type="search" placeholder="Rig number or serial" value="${esc(S.pv.q)}" autocomplete="off"></div>
      <label class="psel"><span>Series</span><select data-pv="series">${series.map((o) => `<option ${S.pv.series === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>
      <label class="psel"><span>Year inspected</span><select data-pv="year">${years.map((o) => `<option ${S.pv.year === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>
      <label class="psel"><span>Sort</span><select data-pv="sort">${[['due', 'Next due'], ['rig', 'Rig number'], ['last', 'Last inspected'], ['series', 'Series']].map(([k, l]) => `<option value="${k}" ${S.pv.sort.key === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <button class="link p-reset" data-act="pv-reset">Clear filters</button>
    </div>
    <div id="pview"></div>
    <p class="muted sm portal-note">Need a document that isn't here? Contact ${esc(CONFIG.companyName)} · ${esc(CONFIG.companyContact)}</p>
  </main>`;
  netPill();
  $('#pq').addEventListener('input', (e) => { S.pv.q = e.target.value; drawPortal(); });
  $$('[data-pv]').forEach((x) => x.addEventListener('change', () => {
    if (x.dataset.pv === 'sort') S.pv.sort = { key: x.value, dir: x.value === 'last' ? -1 : 1 }; else S.pv[x.dataset.pv] = x.value;
    drawPortal();
  }));
  drawPortal();
}

function drawPortal() {
  const { rows, statusCounts, total } = portalRows();
  const f = S.pv;
  $('#pstatus').innerHTML = [['all', 'All rigs', null, total], ...['overdue', 'soon', 'progress', 'current'].map((k) => [k, STATUS[k].label, STATUS[k].tone, statusCounts[k]])]
    .map(([k, l, tone, n]) => `<button class="pstat ${f.status === k ? 'on' : ''} ${tone ? `t-${tone}` : ''}" data-act="pstatus" data-v="${k}" ${n === 0 && k !== 'all' ? 'disabled' : ''}>
      ${tone ? `<i class="dot ${tone}"></i>` : ''}<b>${n}</b><span>${l}</span></button>`).join('');
  $('.p-reset').hidden = !(f.q || f.series !== 'All' || f.year !== 'All' || f.status !== 'all');
  const el = $('#pview');
  if (!rows.length) { el.innerHTML = '<div class="empty">No rigs match these filters.</div>'; return; }
  if (f.view === 'board') el.innerHTML = boardView(rows);
  else if (f.view === 'timeline') el.innerHTML = timelineView(rows);
  else el.innerHTML = listView(rows);
}

function listView(rows) {
  const k = S.pv.sort.key; const arrow = (key) => (k === key ? (S.pv.sort.dir > 0 ? ' ↑' : ' ↓') : '');
  return `<div class="plist">
    <div class="plist-h"><button data-act="psort" data-v="rig">Rig${arrow('rig')}</button><button data-act="psort" data-v="series">Series${arrow('series')}</button>
      <button data-act="psort" data-v="last">Last inspection${arrow('last')}</button><span>Result</span><button data-act="psort" data-v="due">Next Cat III${arrow('due')}</button><span class="r">Documents</span></div>
    ${rows.map((r) => `<div class="prow s-${r.status}">
      <div class="pr-rig"><b>Rig ${esc(r.rig.name)}</b><small class="mono">${esc(r.rig.mastSerial || '—')}</small></div>
      <div class="pr-series"><span class="schip">${esc(r.series)}</span></div>
      <div class="pr-last">${r.lastC ? `${fmtDate(r.lastC.date)}<small>${esc(r.lastC.type)}</small>` : '<span class="muted">—</span>'}${r.progress ? '<span class="tagp">Inspection in progress</span>' : ''}</div>
      <div class="pr-res">${resPill(r)}</div>
      <div class="pr-due">${dueLabel(r)}${r.cat4 ? `<small class="muted">Cat IV ${fmtDate(r.cat4)}</small>` : ''}</div>
      <div class="pr-docs">${docBtns(r, false)}</div>
    </div>`).join('')}
  </div>`;
}

function boardView(rows) {
  const cols = ['overdue', 'soon', 'progress', 'current', 'none'].filter((k) => rows.some((r) => r.status === k));
  return `<div class="board">${cols.map((k) => {
    const items = rows.filter((r) => r.status === k);
    return `<section class="bcol t-${STATUS[k].tone}"><header><i class="dot ${STATUS[k].tone}"></i><b>${STATUS[k].label}</b><span>${items.length}</span></header>
      <div class="bcards">${items.map((r) => `<article class="bcard">
        <div class="bc-top"><b>Rig ${esc(r.rig.name)}</b><span class="schip">${esc(r.series)}</span></div>
        <div class="bc-line">${k === 'progress' ? `Started ${fmtDate(r.progress.date)}` : r.days == null ? 'No Cat III on file' : `Next Cat III · ${dueLabel(r)}`}</div>
        <div class="bc-foot">${resPill(r)}<span class="bc-docs">${docBtns(r, true)}</span></div>
      </article>`).join('')}</div></section>`;
  }).join('')}</div>`;
}

function timelineView(rows) {
  const now = new Date(); const months = [];
  for (let i = 0; i < 12; i++) { const d = new Date(now.getFullYear(), now.getMonth() + i, 1); months.push({ key: d.toISOString().slice(0, 7), label: d.toLocaleDateString(undefined, { month: 'short', year: 'numeric' }), rigs: [] }); }
  const overdue = []; const later = []; const none = [];
  for (const r of rows) {
    if (r.days == null) { none.push(r); continue; }
    if (r.days < 0) { overdue.push(r); continue; }
    const m = months.find((x) => x.key === r.due.slice(0, 7)); if (m) m.rigs.push(r); else later.push(r);
  }
  const chip = (r) => `<a class="tchip s-${r.status}" href="${r.lastC ? `#/past/${r.lastC.id}` : '#/'}" title="${esc(r.series)} · due ${fmtDate(r.due)}"><b>Rig ${esc(r.rig.name)}</b><small>${r.due ? fmtDate(r.due).replace(/,? \d{4}$/, '') : ''}</small></a>`;
  const line = (label, list, cls = '') => `<div class="tl-row ${cls} ${list.length ? '' : 'tl-empty'}"><div class="tl-m">${label}<span>${list.length || ''}</span></div><div class="tl-chips">${list.map(chip).join('') || '<span class="muted sm">—</span>'}</div></div>`;
  return `<div class="timeline">
    ${overdue.length ? line('Overdue', overdue, 'over') : ''}
    ${months.map((m) => line(m.label, m.rigs, m.rigs.length ? '' : '')).join('')}
    ${later.length ? line('Later', later, 'later') : ''}
    ${none.length ? line('No Cat III on file', none, 'later') : ''}
  </div>`;
}

// ---------- RECORDS: every inspection in the workbook + this device ----------
const CODE_TO = { o: 'OK', n: 'NA', u: 'U', m: 'M', 1: 'X1', 2: 'X2', 3: 'X3', 4: 'X4' };

function pastInspection(id) {
  if (S.pastCache[id]) return S.pastCache[id];
  const p = S.past.find((x) => x.id === id); if (!p) return null;
  const ratings = {};
  for (const part of ['mast', 'sub']) {
    const codes = p.r[part] || '';
    rateItems(S.checklist, part).forEach((it, i) => { const v = CODE_TO[codes[i]]; if (v) ratings[`${part}:${it.key}`] = v; });
  }
  // AppSheet photos are referenced by path ("remote:Findings_Images/…") and load through the Apps Script when connected.
  const R = (x) => (x ? `remote:${x}` : null);
  const photos = Object.fromEntries(Object.entries(p.rphotos || {}).map(([k, v]) => [k, v.map(R)]));
  const findings = p.findings.map((f) => ({ ...f, locationPhoto: R(f.remote?.location), damagePhotos: f.remote?.damage ? [R(f.remote.damage)] : [], repairPhotos: f.remote?.repair ? [R(f.remote.repair)] : [] }));
  const ins = { ...p, findings, ratings, notes: {}, photos, auto: {}, hints: {}, carried: [], signature: null, source: 'Workbook' };
  S.pastCache[id] = ins;
  return ins;
}

function recordRow(ins, source) {
  const st = stats(ins, S.checklist); const res = result(ins, st);
  const open = ins.findings.filter((f) => f.status !== 'Repaired').length;
  const status = source === 'App' ? (ins.review ? 'Complete' : ins.status === 'complete' ? 'Ready for check' : 'In Progress') : ins.status;
  return {
    id: ins.id, source, date: ins.date, rig: ins.rig.name, rigId: ins.rigId || ins.rig.id, contractor: ins.rig.contractor, type: ins.type || '—',
    inspector: ins.inspector || '', status, findings: ins.findings.length, open,
    actions: st.counts.X1 + st.counts.X2 + st.counts.X3 + st.counts.X4, x1: st.counts.X1, rated: st.done,
    result: st.done ? res : null, mastSerial: ins.rig.mastSerial || '', subSerial: ins.rig.subSerial || '',
    href: source === 'App' ? `#/i/${ins.id}/review` : `#/past/${ins.id}`,
  };
}

async function renderRecords() {
  S.lastList = '#/records';
  const cust = S.role === 'customer';
  const local = cust ? [] : (await db.all('inspections')).filter((i) => !i.deleted);
  // An inspection made in the app and already written to AppSheet appears once (the app's copy, with signatures).
  const inApp = new Set(local.map((i) => i.appsheet?.insId || i.id));
  S.records = [...local.map((i) => recordRow(i, 'App')), ...S.past.filter((p) => !inApp.has(p.id)).map((p) => recordRow(pastInspection(p.id), 'AppSheet'))];
  S.recF ||= { q: '', contractor: 'All', type: 'All', status: cust ? 'All' : 'Complete', year: 'All' };
  S.recSort ||= { key: 'date', dir: -1 };
  const uniq = (k) => ['All', ...[...new Set(S.records.map((r) => r[k]))].filter(Boolean).sort()];
  const years = ['All', ...[...new Set(S.records.map((r) => r.date.slice(0, 4)))].sort().reverse()];
  const sel = (k, opts, label) => `<label class="field"><span>${label}</span><select data-recf="${k}">${opts.map((o) => `<option ${S.recF[k] === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
  app.innerHTML = `${topbar()}
  <main class="wrap wide">
    <a class="back" href="#/">${icon('back')} Home</a>
    <div class="row-head" style="margin-top:4px"><h1 class="page-title" style="margin:0">${cust ? 'Your inspection records' : 'Inspection records'}</h1>
      <button class="btn ghost sm" data-act="rec-csv">${icon('down')} Export CSV</button></div>
    <div class="search">${icon('search')}<input id="rq" type="search" placeholder="Search rig, contractor, serial no., inspector or ID" value="${esc(S.recF.q)}" autocomplete="off"></div>
    <div class="rec-filters ${cust ? 'two' : ''}">
      ${cust ? '' : sel('contractor', uniq('contractor'), 'Contractor')}
      ${sel('type', uniq('type'), 'Type')}
      ${cust ? '' : sel('status', ['All', 'Complete', 'Ready for check', 'In Progress', 'Unknown'], 'Status')}
      ${sel('year', years, 'Year')}
    </div>
    <div class="rec-summary" id="recsum"></div>
    <div class="table-box"><table class="rec">
      <thead><tr>${(cust
    ? [['date', 'Date'], ['rig', 'Rig'], ['type', 'Type'], ['findings', 'Findings', 'hide-sm'], ['actions', 'Action items', 'hide-sm'], ['result', 'Result']]
    : [['date', 'Date'], ['rig', 'Rig'], ['contractor', 'Contractor'], ['type', 'Type'], ['inspector', 'Inspector', 'hide-sm'], ['findings', 'Findings'], ['actions', 'Action items', 'hide-sm'], ['result', 'Result'], ['source', 'Source', 'hide-sm']])
    .map(([k, l, c]) => `<th class="${c || ''}"><button data-act="sort" data-key="${k}">${l}<span class="sort" data-sortkey="${k}"></span></button></th>`).join('')}<th>${cust ? '<span class="th-plain">Documents</span>' : ''}</th></tr></thead>
      <tbody id="recbody"></tbody>
    </table></div>
  </main>`;
  netPill();
  $('#rq').addEventListener('input', (e) => { S.recF.q = e.target.value; drawRecords(); });
  $$('[data-recf]').forEach((x) => x.addEventListener('change', () => { S.recF[x.dataset.recf] = x.value; drawRecords(); }));
  drawRecords();
}

function filteredRecords() {
  const f = S.recF; const q = f.q.trim() ? f.q.toLowerCase().replace(/^\s+/, '') : '';
  const rows = S.records.filter((r) => (f.contractor === 'All' || r.contractor === f.contractor) && (f.type === 'All' || r.type === f.type)
    && (f.status === 'All' || r.status === f.status) && (f.year === 'All' || r.date.startsWith(f.year))
    && (!q || ` ${[`rig ${r.rig}`, r.contractor, r.mastSerial, r.subSerial, r.inspector, r.id].join(' ')} `.toLowerCase().includes(q)));
  const { key, dir } = S.recSort;
  const val = (r) => (key === 'rig' ? (parseFloat(r.rig) || 0) : key === 'result' ? (r.result ? { ok: 0, m: 1, x: 2 }[r.result.tone] : -1) : r[key]);
  return rows.sort((a, b) => { const A = val(a), B = val(b); return (A > B ? 1 : A < B ? -1 : 0) * dir || (a.date < b.date ? 1 : -1); });
}

function drawRecords() {
  const rows = filteredRecords();
  const done = rows.filter((r) => r.status === 'Complete');
  $('#recsum').innerHTML = `<b>${rows.length}</b> inspection${rows.length === 1 ? '' : 's'} · ${new Set(rows.map((r) => `${r.contractor}|${r.rig}`)).size} rigs · ${rows.reduce((a, r) => a + r.findings, 0)} findings (${rows.reduce((a, r) => a + r.open, 0)} open)`;
  $$('.sort').forEach((s) => { s.textContent = s.dataset.sortkey === S.recSort.key ? (S.recSort.dir > 0 ? ' ▲' : ' ▼') : ''; });
  const cust = S.role === 'customer';
  const resChip = (r) => (r.result ? `<span class="chip t-${r.result.tone}">${{ ok: 'Fit', m: 'Conditions', x: 'Not fit' }[r.result.tone]}</span>` : '<span class="muted sm">No checklist</span>');
  $('#recbody').innerHTML = rows.map((r) => (cust ? `<tr data-href="${r.href}" tabindex="0">
      <td class="nowrap">${fmtDate(r.date)}</td>
      <td><b>Rig ${esc(r.rig)}</b><div class="muted sm mono">${esc(r.mastSerial || '')}</div></td>
      <td class="nowrap">${esc(r.type)}</td>
      <td class="num hide-sm">${r.findings}${r.open ? ` <span class="open">· ${r.open} open</span>` : ''}</td>
      <td class="num hide-sm">${r.actions || '–'}</td>
      <td>${r.status !== 'Complete' ? '' : resChip(r)}</td>
      <td class="docs">${r.status !== 'Complete' ? '<span class="tagp">Inspection in progress</span>' : `<a class="dbtn" href="${r.href}">${icon('doc')}<span class="hide-xs">Report</span></a>${r.result && r.result.cert ? `<a class="dbtn" href="${r.href}/cert">${icon('award')}<span class="hide-xs">Certificate</span></a>` : ''}`}</td></tr>`
    : `<tr data-href="${r.href}" tabindex="0">
      <td class="nowrap">${fmtDate(r.date)}</td>
      <td><a class="riglink" href="#/rig/${esc(r.rigId)}"><b>Rig ${esc(r.rig)}</b></a></td>
      <td>${esc(r.contractor)}</td>
      <td class="nowrap">${esc(r.type)}${r.status !== 'Complete' ? ` <span class="chip draft">${esc(r.status)}</span>` : ''}</td>
      <td class="hide-sm">${esc(r.inspector || '—')}</td>
      <td class="num">${r.findings}${r.open ? ` <span class="open">· ${r.open} open</span>` : ''}</td>
      <td class="num hide-sm">${r.actions || '–'}</td>
      <td>${resChip(r)}</td>
      <td class="hide-sm"><span class="src ${r.source === 'App' ? 'app' : ''}">${r.source}</span></td>
      <td class="go">${r.status === 'Complete' ? `<button class="iconbtn sm" data-act="email-doc" data-src="${r.source}" data-id="${esc(r.id)}" aria-label="Email documents" title="Email documents">${icon('mail')}</button>` : ''}${icon('doc')}</td></tr>`)).join('')
    || '<tr><td colspan="10" class="empty-row">No inspections match these filters.</td></tr>';
}

document.addEventListener('click', (e) => {
  if (e.target.closest('a, button')) return;
  const tr = e.target.closest('tr[data-href]'); if (tr) go(tr.dataset.href);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.matches('tr[data-href]')) go(e.target.dataset.href);
});

function recordsCSV() {
  const rows = filteredRecords();
  const head = ['Inspection ID', 'Date', 'Contractor', 'Rig', 'Type', 'Inspector', 'Status', 'Findings', 'Open findings', 'Action items', 'Result', 'Mast S/N', 'Substructure S/N', 'Source'];
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [head.map(q).join(','), ...rows.map((r) => [r.id, r.date, r.contractor, r.rig, r.type, r.inspector, r.status, r.findings, r.open, r.actions, r.result ? r.result.title : '', r.mastSerial, r.subSerial, r.source].map(q).join(','))];
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/csv' }));
  a.download = `RigCheck_records_${today()}.csv`; a.click();
}

boot();
