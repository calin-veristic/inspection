// IndexedDB wrapper.
// Two kinds of storage:
//  - global (database "rigcheck", store "kv"): profile, theme, connections, device id — shared by TEST and LIVE.
//  - per environment: inspections, photos, rigs and sync state. TEST uses database "rigcheck" (so data from
//    earlier versions stays where it was), LIVE uses "rigcheck-live". Switching environment swaps them, so
//    test inspections can never end up in the live sheet.
const DB_VERSION = 2;
const dbs = {};
let envName = 'rigcheck';
const listeners = [];

export function setEnv(env) { envName = env === 'LIVE' ? 'rigcheck-live' : 'rigcheck'; }
export function currentEnv() { return envName === 'rigcheck-live' ? 'LIVE' : 'TEST'; }
/** fn(change) is called for every local (not from the server) change: { store: 'inspections', id, deleted? } */
export function onLocalChange(fn) { listeners.push(fn); }
const emit = (c) => listeners.forEach((fn) => { try { fn(c); } catch (e) { /* ignore */ } });

function open(name) {
  if (dbs[name]) return dbs[name];
  dbs[name] = new Promise((resolve, reject) => {
    const req = indexedDB.open(name, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('inspections')) db.createObjectStore('inspections', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('photos')) {
        const s = db.createObjectStore('photos', { keyPath: 'id' });
        s.createIndex('inspectionId', 'inspectionId');
      }
      if (!db.objectStoreNames.contains('rigs')) db.createObjectStore('rigs', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      if (!db.objectStoreNames.contains('sync')) db.createObjectStore('sync');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbs[name];
}

async function tx(name, store, mode, fn) {
  const db = await open(name);
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let result;
    Promise.resolve(fn(s)).then((r) => { result = r; });
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

const wrap = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
const E = () => envName;

export const db = {
  async all(store) { return tx(E(), store, 'readonly', (s) => wrap(s.getAll())); },
  async get(store, key) { return tx(E(), store, 'readonly', (s) => wrap(s.get(key))); },
  /** opts.remote = true for data that came from the server (does not mark the inspection as changed here). */
  async put(store, value, key, opts = {}) {
    const r = await tx(E(), store, 'readwrite', (s) => wrap(key === undefined ? s.put(value) : s.put(value, key)));
    if (store === 'inspections' && !opts.remote) emit({ store, id: value.id });
    return r;
  },
  async del(store, key, opts = {}) {
    const r = await tx(E(), store, 'readwrite', (s) => wrap(s.delete(key)));
    if (store === 'inspections' && !opts.remote) emit({ store, id: key, deleted: true });
    return r;
  },
  async photosFor(inspectionId) {
    return tx(E(), 'photos', 'readonly', (s) => wrap(s.index('inspectionId').getAll(inspectionId)));
  },
  async deleteInspection(id, opts = {}) {
    const photos = await this.photosFor(id);
    await tx(E(), 'photos', 'readwrite', (s) => Promise.all(photos.map((p) => wrap(s.delete(p.id)))));
    await this.del('inspections', id, opts);
  },
  async clear(store) { return tx(E(), store, 'readwrite', (s) => wrap(s.clear())); },
};

/** Sync state for the current environment (cursor, per-inspection state, log, sheet cache). */
export const syncStore = {
  get: (k, fb) => tx(E(), 'sync', 'readonly', (s) => wrap(s.get(k))).then((v) => (v === undefined ? fb : v)),
  set: (k, v) => tx(E(), 'sync', 'readwrite', (s) => wrap(s.put(v, k))),
  del: (k) => tx(E(), 'sync', 'readwrite', (s) => wrap(s.delete(k))),
};

// Global settings (same for TEST and LIVE).
export async function kvGet(key, fallback) {
  const v = await tx('rigcheck', 'kv', 'readonly', (s) => wrap(s.get(key)));
  return v === undefined ? fallback : v;
}
export async function kvSet(key, value) { return tx('rigcheck', 'kv', 'readwrite', (s) => wrap(s.put(value, key))); }

// Ask the browser not to evict our data when storage is tight.
export async function persist() {
  try { if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist(); } catch (e) { /* ignore */ }
  return false;
}
