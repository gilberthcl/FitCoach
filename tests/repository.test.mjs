// tests/repository.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryKV } from '../src/storage/kv.mjs';
import { Repository, RecoveryModeError } from '../src/storage/repository.mjs';
import { makeRecord, Kind, Source } from '../src/domain/records.mjs';

const PW = 'test-passphrase';
const rec = (id, data = {}) => makeRecord(Kind.WEIGHT, id, data, { source: Source.MANUAL });

test('commit persists and reloads encrypted', async () => {
  const kv = new MemoryKV();
  const repo = await new Repository(kv, PW).init();
  await repo.upsert([rec('wobs_1', { n: 1 })]);

  // stored blob is encrypted (not plaintext)
  const raw = await kv.getItem('fc2_store');
  assert.ok(!raw.includes('wobs_1'));

  const repo2 = await new Repository(kv, PW).init();
  assert.equal(repo2.listByKind(Kind.WEIGHT).length, 1);
  assert.equal(repo2.getSnapshot().meta.revision, 1);
});

test('upsert is idempotent by id', async () => {
  const repo = await new Repository(new MemoryKV(), PW).init();
  await repo.upsert([rec('wobs_1', { n: 1 })]);
  await repo.upsert([rec('wobs_1', { n: 2 })]);
  const all = repo.listByKind(Kind.WEIGHT);
  assert.equal(all.length, 1);
  assert.equal(all[0].data.n, 2);
});

test('a throwing mutator rolls back (nothing persisted)', async () => {
  const kv = new MemoryKV();
  const repo = await new Repository(kv, PW).init();
  await repo.upsert([rec('wobs_1', { n: 1 })]);
  const before = await kv.getItem('fc2_store');
  await assert.rejects(() => repo.commit(async (draft) => {
    draft.records['wobs_2'] = rec('wobs_2');
    throw new Error('boom');
  }));
  assert.equal(await kv.getItem('fc2_store'), before);  // unchanged
  assert.equal(repo.listByKind(Kind.WEIGHT).length, 1);  // in-memory unchanged
});

test('wrong passphrase -> recovery mode, never a silent reset', async () => {
  const kv = new MemoryKV();
  const repo = await new Repository(kv, PW).init();
  await repo.upsert([rec('wobs_1')]);
  const repo2 = new Repository(kv, 'wrong-passphrase');
  await assert.rejects(() => repo2.init(), RecoveryModeError);
  assert.equal(repo2.inRecoveryMode, true);
  // data blob is still intact for recovery
  assert.ok((await kv.getItem('fc2_store')).length > 0);
});

test('corrupt blob -> recovery mode (not wiped)', async () => {
  const kv = new MemoryKV({ fc2_store: 'not-json{' });
  const repo = new Repository(kv, PW);
  await assert.rejects(() => repo.init(), RecoveryModeError);
  assert.equal(await kv.getItem('fc2_store'), 'not-json{');  // preserved
});

test('concurrent commits are serialized (no lost update)', async () => {
  const repo = await new Repository(new MemoryKV(), PW).init();
  // Fire two commits without awaiting between them; each mutates a different key.
  await Promise.all([
    repo.commit(async (d) => { d.records.a = rec('a'); }),
    repo.commit(async (d) => { d.records.b = rec('b'); }),
  ]);
  const snap = repo.getSnapshot();
  assert.ok(snap.records.a && snap.records.b, 'both concurrent writes must survive');
  // revisions advanced by exactly two (serialized, not clobbered)
  assert.equal(snap.meta.revision, 2);
});

test('a throwing commit does not stall the queue', async () => {
  const repo = await new Repository(new MemoryKV(), PW).init();
  const bad = repo.commit(async () => { throw new Error('boom'); });
  await assert.rejects(() => bad, /boom/);
  await repo.commit(async (d) => { d.records.ok = rec('ok'); });  // still works
  assert.ok(repo.getSnapshot().records.ok);
});
