// ============================================================================
// JOBORA IndexedDB Database Layer
// Real browser-side structured database with graceful localStorage fallback
// ============================================================================

const DB_NAME = 'jobora_db';
const DB_VERSION = 1;
const STORE_NAME = 'collections';

let dbPromise = null;

function isIndexedDbAvailable() {
  return typeof indexedDB !== 'undefined';
}

export function openDatabase() {
  if (!isIndexedDbAvailable()) {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'key' });
        }
      };

      request.onsuccess = (event) => {
        resolve(event.target.result);
      };

      request.onerror = () => {
        resolve(null);
      };
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

export async function dbSet(key, value) {
  const db = await openDatabase();
  if (!db) return false;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put({ key, value, updatedAt: new Date().toISOString() });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function dbGet(key) {
  const db = await openDatabase();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result?.value ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function dbSyncSnapshot(snapshot) {
  const entries = Object.entries(snapshot || {});
  const results = await Promise.all(entries.map(([k, v]) => dbSet(k, v)));
  return {
    ok: results.every(Boolean),
    engine: isIndexedDbAvailable() ? 'IndexedDB' : 'localStorage',
    collections: entries.length,
    syncedAt: new Date().toISOString(),
  };
}

export async function dbLoadSnapshot(keys = []) {
  const db = await openDatabase();
  if (!db) return null;
  const out = {};
  let found = 0;
  for (const key of keys) {
    const val = await dbGet(key);
    if (val !== null && val !== undefined) {
      out[key] = val;
      found += 1;
    }
  }
  return found > 0 ? out : null;
}

export async function dbClear() {
  const db = await openDatabase();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function dbGetHealth() {
  const db = await openDatabase();
  if (!db) {
    return { connected: false, engine: 'localStorage (fallback)', name: DB_NAME, version: DB_VERSION };
  }
  return { connected: true, engine: 'IndexedDB', name: DB_NAME, version: DB_VERSION };
}
