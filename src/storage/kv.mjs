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
