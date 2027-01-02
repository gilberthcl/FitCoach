// src/storage/repository.mjs
// The single canonical, transactional, encrypted store (ADR-0001 §4/§5).
//
// The whole snapshot is persisted as ONE encrypted blob under ONE key, so a
// commit is atomic: it either writes the entire new state or nothing. A failed
// mutator leaves the persisted state untouched (rollback). On a decrypt/parse
// failure the repository refuses to start in write mode and surfaces the error
// — it never silently resets to empty (doc 02 §10: read-only recovery, not wipe).

import { emptySnapshot, SCHEMA_VERSION } from '../domain/records.mjs';
import { passphraseCipher, keyCipher } from './crypto.mjs';

const STORE_KEY = 'fc2_store';

export class RepositoryError extends Error {}
export class RecoveryModeError extends RepositoryError {}

/** Accept a passphrase string, a {seal,open} cipher, or a raw CryptoKey. */
function toCipher(secret) {
  if (typeof secret === 'string') return passphraseCipher(secret);
  if (secret && typeof secret.seal === 'function' && typeof secret.open === 'function') return secret;
  if (secret) return keyCipher(secret); // assume CryptoKey
  throw new RepositoryError('Repository needs a passphrase, cipher, or key');
}

export class Repository {
  constructor(kv, secret, { storeKey = STORE_KEY } = {}) {
    this._kv = kv;
    this._cipher = toCipher(secret);
    this._key = storeKey;
    this._snapshot = null;
    this._recovery = false;
    this._queue = Promise.resolve();   // serializes commits (prevents lost-update races)
  }

  get inRecoveryMode() { return this._recovery; }

  /** Load existing store, or create an empty one. Never resets on corruption. */
  async init() {
    const raw = await this._kv.getItem(this._key);
    if (raw == null) { this._snapshot = emptySnapshot(); return this; }
    let envelope;
    try { envelope = JSON.parse(raw); }
    catch (e) { this._recovery = true; throw new RecoveryModeError('store blob is not valid JSON'); }
    try {
      this._snapshot = await this._cipher.open(envelope);
    } catch (e) {
      this._recovery = true;
      throw new RecoveryModeError('could not decrypt store (wrong key or tampered data)');
    }
    if (this._snapshot?.schemaVersion > SCHEMA_VERSION) {
      this._recovery = true;
      throw new RecoveryModeError(`store schema v${this._snapshot.schemaVersion} is newer than supported v${SCHEMA_VERSION}`);
    }
    return this;
  }

  /** A defensive deep copy of the current in-memory snapshot. */
  getSnapshot() {
    if (!this._snapshot) throw new RepositoryError('init() not called');
    return structuredClone(this._snapshot);
  }

  listByKind(kind) {
    return Object.values(this.getSnapshot().records).filter(r => r.kind === kind);
  }

  /**
   * Atomic transaction. `mutator(draft)` edits a draft copy; on return the draft
   * is validated, encrypted and written in a single setItem. If the mutator
   * throws, nothing is persisted and in-memory state is unchanged.
   */
  /**
   * Commits are serialized: each runs only after the previous one has fully
   * persisted, so concurrent callers can't both clone the same snapshot and
   * clobber each other's changes (lost update). Errors propagate to the caller
   * while keeping the queue alive for later commits.
   */
  commit(mutator) {
    const task = this._queue.then(() => this._doCommit(mutator));
    this._queue = task.catch(() => {});
    return task;
  }

  async _doCommit(mutator) {
    if (this._recovery) throw new RecoveryModeError('repository is in read-only recovery mode');
    if (!this._snapshot) throw new RepositoryError('init() not called');
    const draft = structuredClone(this._snapshot);
    await mutator(draft);                       // may throw -> rollback (nothing written)
    draft.schemaVersion = SCHEMA_VERSION;
    draft.meta = draft.meta || {};
    draft.meta.revision = (this._snapshot.meta?.revision || 0) + 1;
    draft.meta.updatedAt = new Date().toISOString();
    const envelope = await this._cipher.seal(draft);
    await this._kv.setItem(this._key, JSON.stringify(envelope));  // atomic single write
    this._snapshot = draft;                     // only now is in-memory state advanced
    return this.getSnapshot();
  }

  /** Convenience: insert/replace records by id (idempotent by id). */
  async upsert(records) {
    return this.commit(async (draft) => {
      for (const r of records) draft.records[r.id] = r;
    });
  }

  /** Replace the entire snapshot (used by migration commit). */
  async replaceSnapshot(snapshot) {
    return this.commit(async (draft) => {
      draft.records = structuredClone(snapshot.records);
    });
  }
}
