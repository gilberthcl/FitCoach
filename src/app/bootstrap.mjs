// src/app/bootstrap.mjs
// Loaded by index.html as a module. Initializes the canonical encrypted store and
// runs first-run migration, WITHOUT disturbing the existing app: it only reads the
// legacy localStorage and writes a separate IndexedDB store, then exposes a small
// read API at window.fc2. Any failure is contained (the current app keeps working).
//
// This is the transition stepping-stone (G2): the canonical store is populated and
// queryable; replacing the app's own store/load calls with it is a later step.

import { IndexedDbKV, WebStorageKV } from '../storage/kv.mjs';
import { openStore, getOrCreateWebKey } from './storage-service.mjs';
import { importKeyRaw } from '../storage/crypto.mjs';

// Canonical feature modules (G2–G4). Exposed under fc2.lib so the UI can be moved
// onto them incrementally. Importing them has no side effects.
import * as aiClient from '../ai/client.mjs';
import * as aiKeys from '../ai/keys.mjs';
import * as guardrails from '../ai/guardrails.mjs';
import * as consent from '../ai/consent.mjs';
import * as prompts from '../ai/system-prompt.mjs';
import * as ingestion from '../ingestion/extract.mjs';
import * as glp1 from '../glp1/episode.mjs';
import * as analytics from '../analytics/trend.mjs';
import * as training from '../training/engine.mjs';
import * as nutrition from '../nutrition/review.mjs';

const lib = { aiClient, aiKeys, guardrails, consent, prompts, ingestion, glp1, analytics, training, nutrition };

async function nativeKeyProvider(kv) {
  const plugin = globalThis.Capacitor?.Plugins?.SecureKey;
  if (!plugin?.getKey) throw new Error('SecureKey plugin unavailable');
  const { key } = await plugin.getKey();   // base64 raw 256-bit key, protected by Android Keystore
  return importKeyRaw(key);
}

(async () => {
  const api = { ready: false, repo: null, migrated: false, recovery: false, report: null, error: null, platform: 'web', lib };
  globalThis.fc2 = api;
  try {
    const isNative = !!(globalThis.Capacitor?.isNativePlatform?.());
    api.platform = isNative ? 'native' : 'web';

    const kv = new IndexedDbKV();
    const legacyKV = new WebStorageKV(globalThis.localStorage);

    // On native, prefer the Keystore-backed key; fall back to the web key if the
    // plugin isn't present yet (so the app never hard-fails during rollout).
    const keyProvider = isNative
      ? async (k) => {
          try { return await nativeKeyProvider(k); }
          catch (e) { console.warn('[fc2] Keystore key unavailable, using web key:', e.message); return getOrCreateWebKey(k); }
        }
      : undefined;

    const res = await openStore({ kv, legacyKV, keyProvider });
    Object.assign(api, res);
    if (res.recovery) console.warn('[fc2] canonical store in read-only recovery mode:', res.error?.message);
    if (res.migrated) console.log('[fc2] migrated legacy data:', JSON.stringify(res.report?.counts));
  } catch (e) {
    api.error = e;
    console.warn('[fc2] bootstrap failed (app continues on legacy storage):', e?.message);
  } finally {
    api.ready = true;
    try { globalThis.dispatchEvent(new Event('fc2-ready')); } catch {}
  }
})();
