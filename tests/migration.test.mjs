// tests/migration.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryKV } from '../src/storage/kv.mjs';
import { migrateLegacy } from '../src/storage/migration.mjs';
import { Repository } from '../src/storage/repository.mjs';
import { Kind, Status } from '../src/domain/records.mjs';
import { legacySeed } from './fixtures/legacy.mjs';

function counts(snapshot) {
  const c = {};
  for (const r of Object.values(snapshot.records)) c[r.kind] = (c[r.kind] || 0) + 1;
  return c;
}

test('maps every legacy record kind without loss', async () => {
  const src = new MemoryKV(legacySeed());
  const { snapshot, report } = await migrateLegacy(src);
  const c = counts(snapshot);
  assert.equal(c[Kind.PROFILE], 1);
  assert.equal(c[Kind.WEIGHT], 3);    // 3 weigh-ins
  assert.equal(c[Kind.SESSION], 2);   // 2 sessions
  assert.equal(c[Kind.DAYLOG], 2);    // 2 day logs
  assert.equal(report.counts.weight, 3);
});

test('NEVER migrates the API key, its backup, or the PIN', async () => {
  const src = new MemoryKV(legacySeed());
  const { snapshot, report } = await migrateLegacy(src);
  const blob = JSON.stringify(snapshot);
  assert.ok(!blob.includes('sk-ant-SECRET'));
  assert.ok(!blob.includes('SECRET-backup'));
  assert.ok(!blob.includes('1234'));                 // raw pin
  assert.ok(report.secretsSkipped >= 2);             // apiKey field + backup key (+ pin)
  const profile = snapshot.records['profile_main'].data;
  assert.ok(!('apiKey' in profile));
  assert.ok(!('pin' in profile));
  assert.equal(profile.pinEnabled.value, true);      // flag kept, value dropped
});

test('is NON-DESTRUCTIVE: source KV is untouched', async () => {
  const seed = legacySeed();
  const src = new MemoryKV(seed);
  const before = JSON.stringify(await snapshotKV(src));
  await migrateLegacy(src);
  const after = JSON.stringify(await snapshotKV(src));
  assert.equal(after, before);
});

test('is IDEMPOTENT: running twice yields identical record ids (no duplicates)', async () => {
  const src = new MemoryKV(legacySeed());
  const a = (await migrateLegacy(src)).snapshot;
  const b = (await migrateLegacy(src)).snapshot;
  assert.deepEqual(Object.keys(a.records).sort(), Object.keys(b.records).sort());
  assert.equal(Object.keys(a.records).length, Object.keys(b.records).length);
});

test('canonicalizes weights to kg and keeps weigh-ins as reported, not measured-by-device', async () => {
  const src = new MemoryKV(legacySeed());
  const { snapshot } = await migrateLegacy(src);
  const w = Object.values(snapshot.records).find(r => r.kind === Kind.WEIGHT);
  assert.equal(w.data.mass.unit, 'kg');
  assert.equal(w.data.mass.status, Status.REPORTED);
});

test('legacy kcal kept as estimated-legacy, never presented as measured; sets/reps absent', async () => {
  const src = new MemoryKV(legacySeed());
  const { snapshot } = await migrateLegacy(src);
  const s = Object.values(snapshot.records).find(r => r.kind === Kind.SESSION);
  assert.equal(s.data.legacyKcal.status, Status.ESTIMATED);
  assert.equal(s.data.legacyKcal.legacy, true);
  assert.equal(s.data.sets.value, undefined);   // never fabricated
  assert.equal(s.data.reps.value, undefined);
});

test('transient cache keys are skipped', async () => {
  const src = new MemoryKV(legacySeed());
  const { report } = await migrateLegacy(src);
  assert.ok(report.skipped.some(s => s.key === 'fc_today_workouts'));
});

test('end-to-end: migrated snapshot persists into the encrypted repository', async () => {
  const src = new MemoryKV(legacySeed());
  const { snapshot } = await migrateLegacy(src);
  const kv = new MemoryKV();
  const repo = await new Repository(kv, 'pw').init();
  await repo.replaceSnapshot(snapshot);
  const repo2 = await new Repository(kv, 'pw').init();
  assert.equal(repo2.listByKind(Kind.WEIGHT).length, 3);
  // and the API key never reaches the encrypted store either
  assert.ok(!(await kv.getItem('fc2_store')).includes('sk-ant'));
});

async function snapshotKV(kv) {
  const out = {};
  for (const k of await kv.keys()) out[k] = await kv.getItem(k);
  return out;
}
