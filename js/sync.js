// Sync engine: keeps this phone's inspections in step with the server (the Apps Script for TEST or LIVE).
//
// How it works
//  - Every local change marks the inspection "dirty" (an edit counter). Dirty inspections are uploaded:
//    photos first, then the inspection JSON with the version it was based on.
//  - The server only accepts a save on top of its latest version. If someone else saved in between, it answers
//    "conflict" with its copy; we merge (worst rating wins, nothing is dropped) and save again.
//  - Downloads ask "what changed since <cursor>?" and only get those inspections.
//  - One person edits at a time: opening an inspection asks for the editing lock. Others see it read-only.
//  - Runs when the app opens, comes back to the front, goes online, every few minutes, right after changes,
//    and on "Sync now". Everything is written to a log you can see in Settings → Sync & debug.
import { db, syncStore, kvGet, kvSet, onLocalChange, currentEnv } from './db.js';
import { call, getConfig } from './appsheet.js';

const S = {
  cursor: 0, meta: {}, local: {}, uploaded: {}, log: [], last: null,
  device: null, running: null, again: false, editing: null, timer: null, interval: null,
  listeners: [], hooks: {}, state: 'idle', error: '', blocked: {}, enabled: false,
};
const now = () => Date.now();
const LEASE = 20 * 60 * 1000;          // same as the server: a lock lapses 20 min after the editor's phone last checked in

export function log(msg, level = 'info') {
  S.log.unshift({ t: now(), level, msg: String(msg).slice(0, 400) });
  if (S.log.length > 300) S.log.length = 300;
  clearTimeout(S.logT); S.logT = setTimeout(() => syncStore.set('log', S.log), 500);
  if (level === 'error') console.warn('[sync]', msg);
}

function notify() { const st = status(); S.listeners.forEach((fn) => { try { fn(st); } catch (e) { /* ignore */ } }); }
export function subscribe(fn) { S.listeners.push(fn); return () => { S.listeners = S.listeners.filter((x) => x !== fn); }; }

const saveState = () => Promise.all([syncStore.set('cursor', S.cursor), syncStore.set('meta', S.meta), syncStore.set('local', S.local), syncStore.set('uploaded', S.uploaded)]);

export async function device() {
  if (S.device) return S.device;
  let d = await kvGet('device', null);
  if (!d) {
    const ua = navigator.userAgent;
    const kind = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows PC' : /Mac/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux PC' : 'Device';
    d = { id: [...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, '0')).join(''), name: kind };
    await kvSet('device', d);
  }
  S.device = d; return d;
}
export async function renameDevice(name) { const d = await device(); d.name = name || d.name; await kvSet('device', d); S.device = d; }

/**
 * hooks: {
 *   user(): { name, email }               who is saving (from the profile)
 *   appsheet(ins): payload | null          AppSheet rows + photo paths for a checked inspection
 *   email(ins, meta): Promise<obj|null>     email (with PDF) to send for a new sign-off, or null
 *   merge(server, local): ins              combine two copies after a conflict
 *   onRemote(ids): void                    inspections changed by someone else (refresh the screen)
 *   onBlocked(id, meta): void              someone else took over while we had unsaved changes
 * }
 */
export async function init(hooks) {
  S.hooks = hooks;
  const c = await getConfig();
  S.enabled = !!(c.url && c.key); S.conn = { url: c.url, key: c.key };
  [S.cursor, S.meta, S.local, S.uploaded, S.log, S.last] = await Promise.all([
    syncStore.get('cursor', 0), syncStore.get('meta', {}), syncStore.get('local', {}), syncStore.get('uploaded', {}), syncStore.get('log', []), syncStore.get('last', null)]);
  await device();
  await migrateOld();
  if (!S.inited) {
    S.inited = true;
    onLocalChange(({ id, deleted }) => {
      const l = S.local[id] || (S.local[id] = { base: 0, dirty: 0 });
      l.dirty = (l.dirty || 0) + 1; if (deleted) l.deleted = true;
      syncStore.set('local', S.local); notify(); schedule(2500);
    });
    window.addEventListener('online', () => { log('Back online'); syncNow('online'); });
    window.addEventListener('offline', () => { log('Went offline'); notify(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); else resume(); });
    window.addEventListener('pagehide', () => pause(true));
  }
  clearInterval(S.interval);
  S.interval = setInterval(() => { if (!document.hidden) syncNow('timer'); }, 3 * 60 * 1000);
  notify();
}

/** Inspections saved by earlier versions (no sync state yet) are uploaded on the first sync. */
async function migrateOld() {
  if (await syncStore.get('migrated', false)) return;
  const list = await db.all('inspections');
  for (const ins of list) if (!S.local[ins.id]) S.local[ins.id] = { base: 0, dirty: 1 };
  await syncStore.set('local', S.local); await syncStore.set('migrated', true);
  if (list.length) log(`First run of the new sync: ${list.length} inspection(s) on this phone will be uploaded`);
}

export function schedule(ms = 1500) { clearTimeout(S.timer); S.timer = setTimeout(() => syncNow('changes'), ms); }

export function status() {
  const pending = Object.values(S.local).filter((l) => l.dirty).length;
  const state = !S.enabled ? 'off' : !navigator.onLine ? 'offline' : S.running ? 'syncing' : S.error ? 'error' : 'idle';
  return { state, pending, last: S.last, error: S.error, env: currentEnv(), blocked: Object.keys(S.blocked).length };
}

export const metaFor = (id) => S.meta[id] || null;
export const localFor = (id) => S.local[id] || null;
export const allMeta = () => S.meta;
export const isDirty = (id) => !!S.local[id]?.dirty;
export async function deviceId() { return (await device()).id; }
export function lockedByOther(id) {
  const m = S.meta[id];
  return !!(m && m.lockDevice && m.lockDevice !== S.device?.id && m.lockAt > now() - LEASE);
}

/** Run a sync (push then pull). Calls made while one is running queue one more run. */
export function syncNow(reason = 'manual') {
  if (!S.enabled || !navigator.onLine) { notify(); return Promise.resolve(false); }
  if (S.running) { S.again = true; return S.running; }
  S.running = (async () => {
    notify();
    const t0 = now(); let pushed = 0; let pulled = 0;
    try {
      pushed = await pushAll();
      await heartbeat();
      pulled = await pull();
      if (pushed) pulled += await pull();      // pick up what the server did with our saves (AppSheet status etc.)
      S.error = '';
      S.last = { at: now(), ok: true, pushed, pulled, ms: now() - t0, reason };
      if (pushed || pulled) log(`Synced (${reason}): sent ${pushed}, received ${pulled} · ${now() - t0} ms`);
    } catch (e) {
      S.error = e.message || String(e);
      S.last = { at: now(), ok: false, error: S.error, reason };
      log(`Sync failed (${reason}): ${S.error}`, 'error');
    }
    await syncStore.set('last', S.last); await saveState();
    S.running = null; notify();
    if (S.again) { S.again = false; return syncNow('queued'); }
    return !S.error;
  })();
  return S.running;
}

// ---------- upload ----------
function photoIds(ins) {
  const ids = new Set();
  Object.values(ins.photos || {}).flat().forEach((x) => ids.add(x));
  (ins.findings || []).forEach((f) => [f.locationPhoto, f.locationOriginal, ...(f.damagePhotos || []), ...(f.repairPhotos || [])].forEach((x) => ids.add(x)));
  (ins.carried || []).forEach((f) => (f.verify?.photos || []).forEach((x) => ids.add(x)));
  Object.values(ins.repairs || {}).forEach((r) => (r.photos || []).forEach((x) => ids.add(x)));
  return [...ids].filter((x) => x && !String(x).startsWith('remote:'));
}

const blobToB64 = (b) => new Promise((res, rej) => { const f = new FileReader(); f.onload = () => res(String(f.result).split(',')[1]); f.onerror = rej; f.readAsDataURL(b); });

async function uploadPhotos(ins) {
  let n = 0;
  for (const pid of photoIds(ins)) {
    if (S.uploaded[pid]) continue;
    const rec = await db.get('photos', pid);
    if (!rec) continue;                                         // not on this phone (came from the server)
    if (rec.inspectionId === 'shared-cache') { S.uploaded[pid] = 1; continue; }
    await call('putPhoto', { id: pid, data: await blobToB64(rec.blob) }, { timeout: 120000 });
    S.uploaded[pid] = 1; n++;
    if (n % 5 === 0) await syncStore.set('uploaded', S.uploaded);
  }
  if (n) log(`Uploaded ${n} photo(s) for rig ${ins.rig?.name}`);
}

async function pushAll() {
  let n = 0;
  const ids = Object.keys(S.local).filter((id) => S.local[id].dirty && !S.blocked[id]);
  for (const id of ids) { if (await pushOne(id)) n++; }
  return n;
}

async function pushOne(id, { force = false } = {}) {
  const dev = await device(); const user = S.hooks.user?.() || {};
  for (let round = 0; round < 3; round++) {
    const l = S.local[id]; if (!l || (!l.dirty && !force)) return false;
    const mark = l.dirty;
    let ins = await db.get('inspections', id);
    if (!ins) {
      if (!l.deleted) { delete S.local[id]; return false; }
      if (!l.base) { delete S.local[id]; return false; }     // never reached the server: nothing to delete there
      const m = S.meta[id] || {};
      ins = { id, deleted: true, rig: { name: m.rig, contractor: m.contractor }, rigId: m.rigId, date: m.date, type: m.type };
    } else await uploadPhotos(ins);
    const body = { id, baseVersion: l.base || 0, json: JSON.stringify(ins), lock: S.editing === id, force, device: dev.id, user: user.name ? `${user.name}${dev.name ? ` (${dev.name})` : ''}` : dev.name };
    if (ins.review && !ins.deleted) {
      body.appsheet = S.hooks.appsheet?.(ins) || undefined;
      if (S.hooks.email) { try { body.email = await S.hooks.email(ins, S.meta[id]) || undefined; } catch (e) { log(`Email/PDF for rig ${ins.rig?.name} not prepared: ${e.message}`, 'error'); } }
    }
    const res = await call('push', body, { timeout: 120000 });
    if (res.locked) {
      S.blocked[id] = res.meta; S.meta[id] = res.meta;
      log(`Rig ${ins.rig?.name}: not saved to the server — ${res.meta.lockUser} is editing it`, 'error');
      S.hooks.onBlocked?.(id, res.meta); notify(); return false;
    }
    if (res.conflict) {
      const server = JSON.parse(res.json);
      const merged = l.deleted ? server : S.hooks.merge ? S.hooks.merge(server, ins) : ins;
      if (l.deleted) { delete l.deleted; l.dirty = 0; }
      await db.put('inspections', merged, undefined, { remote: true });
      l.base = res.meta.version; S.meta[id] = res.meta;
      log(`Rig ${ins.rig?.name}: someone saved first (v${res.meta.version}) — merged their changes with yours`, 'warn');
      S.hooks.onRemote?.([id]);
      continue;
    }
    S.meta[id] = res.meta; l.base = res.meta.version;
    if (l.dirty === mark) l.dirty = 0;
    if (l.deleted && !l.dirty) { delete S.local[id]; }
    if (res.appsheet) log(res.appsheet.ok ? `Rig ${ins.rig?.name}: written to AppSheet (${(res.appsheet.written || []).join(', ') || 'already up to date'})` : `Rig ${ins.rig?.name}: AppSheet write failed — ${res.appsheet.error} (the server retries every 10 min)`, res.appsheet.ok ? 'info' : 'error');
    if (res.email) log(res.email.ok ? (res.email.already ? `Rig ${ins.rig?.name}: report already emailed` : `Rig ${ins.rig?.name}: report emailed to ${res.email.to.join(', ')}`) : `Rig ${ins.rig?.name}: email failed — ${res.email.error}`, res.email.ok ? 'info' : 'error');
    log(`Saved rig ${ins.rig?.name || id} to the server as v${res.meta.version}${force ? ' (takeover)' : ''}`);
    return true;
  }
  return false;
}

// ---------- download ----------
async function pull() {
  let n = 0; const changed = [];
  for (let guard = 0; guard < 50; guard++) {
    const have = {}; for (const [id, l] of Object.entries(S.local)) if (l.base) have[id] = l.base;
    const res = await call('pull', { since: S.cursor, have }, { timeout: 90000 });
    for (const it of res.items) {
      const m = it.meta; const id = m.id; const l = S.local[id];
      S.meta[id] = m;
      if (S.blocked[id] && !(m.lockLive && m.lockDevice !== S.device.id)) delete S.blocked[id];
      if (m.status === 'deleted') {
        if (!l?.dirty) { const had = await db.get('inspections', id); if (had) { await db.deleteInspection(id, { remote: true }); changed.push(id); n++; } delete S.local[id]; }
        continue;
      }
      if (!it.json) continue;
      const server = JSON.parse(it.json);
      if (!l || !l.dirty) {
        await db.put('inspections', server, undefined, { remote: true });
        S.local[id] = { base: m.version, dirty: 0 };
      } else if (m.version > (l.base || 0)) {
        const mine = await db.get('inspections', id);
        const merged = mine && S.hooks.merge ? S.hooks.merge(server, mine) : server;
        await db.put('inspections', merged, undefined, { remote: true });
        l.base = m.version;
        log(`Rig ${m.rig}: newer copy from ${m.updatedBy || 'another phone'} merged with your unsaved changes`, 'warn');
      }
      changed.push(id); n++;
    }
    S.cursor = res.seq;
    if (!res.more) break;
  }
  if (changed.length) { await saveState(); S.hooks.onRemote?.(changed); }
  return n;
}

// ---------- editing lock ----------
/**
 * Called when an inspection is opened for editing. Returns { editable, meta, offline }.
 * Not editable when someone else holds the lock (unless force = a deliberate takeover).
 */
export async function beginEdit(id, { force = false } = {}) {
  if (!S.enabled) { S.editing = id; return { editable: true, off: true }; }
  if (!navigator.onLine) {
    if (lockedByOther(id) && !force) return { editable: false, offline: true, meta: S.meta[id] };
    S.editing = id; return { editable: true, offline: true };
  }
  try {
    const dev = await device(); const user = S.hooks.user?.() || {};
    const res = await call('lock', { id, device: dev.id, user: user.name ? `${user.name} (${dev.name})` : dev.name, force }, { timeout: 20000 });
    if (res.meta) S.meta[id] = res.meta;
    if (!res.granted) { notify(); return { editable: false, meta: res.meta }; }
    S.editing = id; S.lockedAt = now(); S.paused = null;
    if (force) { delete S.blocked[id]; log(`Took over editing of rig ${res.meta?.rig}`, 'warn'); }
    // Make sure we are editing the latest copy.
    const l = S.local[id];
    if (res.meta && (!l || res.meta.version > (l.base || 0)) && !l?.dirty) await pull();
    await saveState(); notify();
    return { editable: true, meta: res.meta };
  } catch (e) {
    log(`Could not check the editing lock: ${e.message}`, 'error');
    if (lockedByOther(id) && !force) return { editable: false, offline: true, meta: S.meta[id] };
    S.editing = id; return { editable: true, offline: true };
  }
}

/** Leaving an inspection: save what's pending and release the lock. */
export async function endEdit(id) {
  if (S.editing !== id) return;
  S.editing = null;
  if (!S.enabled || !navigator.onLine) return;
  try {
    if (S.local[id]?.dirty) await syncNow('leaving inspection');
    const dev = await device();
    const res = await call('unlock', { id, device: dev.id }, { timeout: 15000 });
    if (res.meta) S.meta[id] = res.meta;
  } catch (e) { /* the lock lapses on its own */ }
}

export const editingId = () => S.editing;

/** While editing, check in every few minutes so the lock doesn't lapse. */
async function heartbeat() {
  if (!S.editing || now() - (S.lockedAt || 0) < 5 * 60 * 1000) return;
  const dev = await device(); const user = S.hooks.user?.() || {};
  const res = await call('lock', { id: S.editing, device: dev.id, user: user.name ? `${user.name} (${dev.name})` : dev.name }, { timeout: 20000 });
  if (res.meta) S.meta[S.editing] = res.meta;
  if (res.granted) S.lockedAt = now(); else { log(`Lost the editing lock on rig ${res.meta?.rig} to ${res.meta?.lockUser}`, 'warn'); S.hooks.onLockLost?.(S.editing, res.meta); }
}

/** The app went to the background or is closing: send what's waiting, then let go of the lock so others can edit. */
function pause(closing = false) {
  const id = S.editing || (closing && S.paused); if (!id || !S.enabled) return;
  S.paused = id; S.editing = null;
  // Sent straight away (no waiting on storage) so it still goes out when the page is closing.
  const release = () => {
    const body = JSON.stringify({ action: 'unlock', key: S.conn.key, id, device: S.device.id });
    try { if (navigator.sendBeacon && navigator.sendBeacon(S.conn.url, new Blob([body], { type: 'text/plain;charset=utf-8' }))) return; } catch (e) { /* fall back */ }
    try { fetch(S.conn.url, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body }).catch(() => {}); } catch (e) { /* ignore */ }
  };
  if (closing) { release(); return; }               // the page is going away: no time to upload (it's saved on the phone)
  if (S.local[id]?.dirty && navigator.onLine) { S.editing = id; syncNow('app hidden').finally(() => { S.editing = null; release(); }); } else release();
}

/** Back in front: take the lock again (or find out someone else has it). */
async function resume() {
  const id = S.paused; S.paused = null;
  if (id) { const r = await beginEdit(id); S.hooks.onResume?.(id, r); }
  syncNow('app opened');
}

/** After "X took over": push ours anyway (force) or drop our changes and take the server copy. */
export async function resolveBlocked(id, keepMine) {
  delete S.blocked[id];
  if (keepMine) { const r = await beginEdit(id, { force: true }); if (r.editable) await pushOne(id, { force: true }); }
  else { if (S.editing === id) S.editing = null; if (S.local[id]) { S.local[id].dirty = 0; S.local[id].base = 0; } await pull(); }
  await saveState(); notify();
}

/** Forget the download cursor so everything is downloaded again (unsaved changes are kept). */
export async function fullResync() {
  S.cursor = 0; for (const l of Object.values(S.local)) if (!l.dirty) l.base = 0;
  S.uploaded = {}; S.blocked = {};
  await saveState(); log('Full resync requested', 'warn');
  return syncNow('full resync');
}

export async function debugInfo() {
  const c = await getConfig(); const d = await device();
  return { env: currentEnv(), url: c.url, keyEnd: c.key ? c.key.slice(-4) : '', device: d, cursor: S.cursor, last: S.last, error: S.error,
    local: S.local, meta: S.meta, blocked: S.blocked, uploadedCount: Object.keys(S.uploaded).length, log: S.log, editing: S.editing };
}
export const getLog = () => S.log;
export function clearLog() { S.log = []; syncStore.set('log', []); }
