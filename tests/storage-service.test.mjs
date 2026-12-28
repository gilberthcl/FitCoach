// tests/storage-service.test.mjs
// A5: a Keystore/key-provider failure must surface an explicit protected-recovery
// state and must NOT silently fall back to a different (web) key.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryKV } from '../src/storage/kv.mjs';
import { openStore } from '../src/app/storage-service.mjs';

test('key-provider failure → explicit recovery, NO silent web-key fallback', async () => {
  const kv = new MemoryKV();
  let webKeyTouched = false;
  // If the service silently fell back, it would read/write the web key meta here.
  const spyKv = {
    getItem: async (k) => { if (k === 'fc2_key') webKeyTouched = true; return kv.getItem(k); },
    setItem: async (k, v) => { if (k === 'fc2_key') webKeyTouched = true; return kv.setItem(k, v); },
    removeItem: (k) => kv.removeItem(k),
    keys: () => kv.keys(),
  };
  const failingProvider = async () => { throw new Error('Keystore unavailable'); };

  const res = await openStore({ kv: spyKv, legacyKV: null, keyProvider: failingProvider });

  assert.equal(res.recovery, true, 'must enter recovery');
  assert.equal(res.recoveryReason, 'key_unavailable');
  assert.equal(res.repo, null, 'no repo opened with a wrong key');
  assert.ok(res.error instanceof Error);
  assert.equal(webKeyTouched, false, 'must NOT fall back to the web key');
});

test('successful key provider opens the store normally (no recovery)', async () => {
  const kv = new MemoryKV();
  const res = await openStore({ kv, legacyKV: null, keyProvider: async () => 'native-key-material' });
  assert.equal(res.recovery, false);
  assert.ok(res.repo, 'repo opened');
  assert.equal(typeof res.repo.getSnapshot, 'function');
});
