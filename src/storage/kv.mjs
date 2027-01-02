// src/storage/kv.mjs
// Minimal async key/value backend interface used by the repository.
// Adapters: MemoryKV (tests), and in the app a localStorage/Capacitor
// Preferences/IndexedDB adapter implementing the same four methods.

export class MemoryKV {
  constructor(seed = {}) { this._m = new Map(Object.entries(seed)); }
  async getItem(k) { return this._m.has(k) ? this._m.get(k) : null; }
  async setItem(k, v) { this._m.set(k, String(v)); }
  async removeItem(k) { this._m.delete(k); }
  async keys() { return [...this._m.keys()]; }
}

/** Wrap a synchronous Web Storage (localStorage) as the async KV interface. */
export class WebStorageKV {
  constructor(storage) { this._s = storage; }
  async getItem(k) { return this._s.getItem(k); }
  async setItem(k, v) { this._s.setItem(k, v); }
  async removeItem(k) { this._s.removeItem(k); }
  async keys() { return Object.keys(this._s); }
}

/**
 * IndexedDB-backed KV for the web canonical store (doc 02 §10: not localStorage
 * for clinical data). One database, one object store of string values. The
 * values written here are already-encrypted envelopes.
 */
export class IndexedDbKV {
  constructor({ db = 'fitcoach2', store = 'kv' } = {}) { this._dbName = db; this._store = store; this._db = null; }

  async _open() {
    if (this._db) return this._db;
    if (typeof indexedDB === 'undefined') throw new Error('IndexedDbKV: indexedDB unavailable in this environment');
    this._db = await new Promise((resolve, reject) => {
      const req = indexedDB.open(this._dbName, 1);
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(this._store)) req.result.createObjectStore(this._store); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return this._db;
  }

  async _tx(mode, fn) {
    const db = await this._open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(this._store, mode);
      const os = tx.objectStore(this._store);
      let out;
      const r = fn(os);
      if (r) r.onsuccess = () => { out = r.result; };
      tx.oncomplete = () => resolve(out);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }

  async getItem(k) { const v = await this._tx('readonly', (os) => os.get(k)); return v === undefined ? null : v; }
  async setItem(k, v) { await this._tx('readwrite', (os) => os.put(String(v), k)); }
  async removeItem(k) { await this._tx('readwrite', (os) => os.delete(k)); }
  async keys() { const v = await this._tx('readonly', (os) => os.getAllKeys()); return v || []; }
}
