// src/app/storage-service.mjs
// Wires the canonical encrypted repository into the running app and performs the
// one-time, non-destructive migration from the v1.x localStorage on first run.
//
// Key source is pluggable:
//   - web (default): a random 256-bit key persisted in IndexedDB. This is the
//     practical ceiling for a PWA — the key must be reachable by JS — so on web
//     "encryption at rest" protects against casual inspection, not an attacker
//     with full device access. Documented honestly; real OS-backed protection is
//     the Android Keystore path (keyProvider below).
//   - native: an Android Keystore-backed key supplied via `keyProvider`.

import { Repository } from '../storage/repository.mjs';
import { migrateLegacy } from '../storage/migration.mjs';
import { generateKey, exportKeyRaw, importKeyRaw } from '../storage/crypto.mjs';

const KEY_META = 'fc2_key';           // where the raw web key is stored (web only)
const MIGRATED_FLAG = 'migratedFromLegacy';

/** Web key: load the persisted raw key, or create and persist one. */
export async function getOrCreateWebKey(kv) {
  const existing = await kv.getItem(KEY_META);
  if (existing) return importKeyRaw(existing);
  const key = await generateKey();
  await kv.setItem(KEY_META, await exportKeyRaw(key));
  return key;
}

/** Does the legacy store hold any real user data worth migrating? */
async function hasLegacyData(legacyKV) {
  const keys = await legacyKV.keys();
  return keys.some(k => k === 'fc_profile' || k === 'fc_sessions' || k === 'fc_weightLog');
}

/**
 * Open the canonical store and migrate once.
 * @returns {{repo, migrated:boolean, recovery:boolean, report:object|null, error?:Error}}
 */
export async function openStore({ kv, legacyKV, keyProvider } = {}) {
  // Obtaining the key must not silently degrade. On native, a Keystore failure
  // must NOT fall back to the web key (that would be a weaker, different key
  // silently overwriting protected data) — surface an explicit recovery state.
  let key;
  try {
    key = keyProvider ? await keyProvider(kv) : await getOrCreateWebKey(kv);
  } catch (e) {
    return { repo: null, migrated: false, recovery: true, report: null, error: e, recoveryReason: 'key_unavailable' };
  }
  const repo = new Repository(kv, key);
  try {
    await repo.init();
  } catch (e) {
    // corrupt/wrong-key -> read-only recovery, never a reset
    return { repo, migrated: false, recovery: true, report: null, error: e, recoveryReason: 'decrypt_failed' };
  }

  let migrated = false, report = null;
  const snap = repo.getSnapshot();
  const alreadyMigrated = !!snap.meta?.[MIGRATED_FLAG];
  const empty = Object.keys(snap.records).length === 0;

  if (!alreadyMigrated && empty && legacyKV && await hasLegacyData(legacyKV)) {
    const result = await migrateLegacy(legacyKV);   // reads only; source untouched
    report = result.report;
    await repo.commit(async (draft) => {
      draft.records = result.snapshot.records;
      draft.meta = draft.meta || {};
      draft.meta[MIGRATED_FLAG] = new Date().toISOString();
      draft.meta.migrationReportCounts = result.report.counts;
    });
    migrated = true;
  }
  return { repo, migrated, recovery: false, report };
}
