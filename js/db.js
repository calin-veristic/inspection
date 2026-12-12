// Tiny IndexedDB wrapper. Everything the inspector enters lives on the device.
const DB_NAME = 'rigcheck';
const DB_VERSION = 1;
let dbp;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('inspections')) db.createObjectStore('inspections', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('photos')) {
        const s = db.createObjectStore('photos', { keyPath: 'id' });
        s.createIndex('inspectionId', 'inspectionId');
      }
      if (!db.objectStoreNames.contains('rigs')) db.createObjectStore('rigs', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

async function tx(store, mode, fn) {
  const db = await open();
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

export const db = {
  async all(store) { return tx(store, 'readonly', (s) => wrap(s.getAll())); },
  async get(store, key) { return tx(store, 'readonly', (s) => wrap(s.get(key))); },
  async put(store, value, key) { return tx(store, 'readwrite', (s) => wrap(key === undefined ? s.put(value) : s.put(value, key))); },
  async del(store, key) { return tx(store, 'readwrite', (s) => wrap(s.delete(key))); },
  async photosFor(inspectionId) {
    return tx('photos', 'readonly', (s) => wrap(s.index('inspectionId').getAll(inspectionId)));
  },
  async deleteInspection(id) {
    const photos = await this.photosFor(id);
    await tx('photos', 'readwrite', (s) => Promise.all(photos.map((p) => wrap(s.delete(p.id)))));
    await this.del('inspections', id);
  },
};

export async function kvGet(key, fallback) {
  const v = await db.get('kv', key);
  return v === undefined ? fallback : v;
}
export async function kvSet(key, value) { return db.put('kv', value, key); }

// Ask the browser not to evict our data when storage is tight.
export async function persist() {
  try { if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist(); } catch (e) { /* ignore */ }
  return false;
}
