// tests/training-inventory.test.mjs — G1 persistence round-trip on the real store.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryKV } from '../src/storage/kv.mjs';
import { Repository } from '../src/storage/repository.mjs';
import { Kind } from '../src/domain/records.mjs';
import { makeInstance, ConfirmationStatus, Condition, resolveEligibility } from '../src/training/equipment.mjs';
import { getExercise, Capability } from '../src/training/catalog.mjs';
import {
  locationToRecord, readLocations, upsertInstance, readInstances,
  removeInstance, confirmInstance, setInstanceState,
} from '../src/training/inventory.mjs';

async function freshRepo() { return new Repository(new MemoryKV(), 'pw').init(); }

test('locations and instances persist and read back', async () => {
  const repo = await freshRepo();
  await repo.upsert([locationToRecord({ id: 'home', name: 'Casa', kind: 'home' })]);
  await upsertInstance(repo, makeInstance({ typeId: 'dumbbells', locationId: 'loc_home', capabilitiesConfirmed: [Capability.DUMBBELL] }));
  assert.equal(readLocations(repo).length, 1);
  assert.equal(readInstances(repo).length, 1);
  assert.equal(readInstances(repo)[0].typeId, 'dumbbells');
});

test('two instances of the same type are stored separately and filter by location', async () => {
  const repo = await freshRepo();
  await upsertInstance(repo, makeInstance({ typeId: 'spin_bike', locationId: 'loc_gymA' }));
  await upsertInstance(repo, makeInstance({ typeId: 'spin_bike', locationId: 'loc_gymB' }));
  assert.equal(readInstances(repo).length, 2);
  assert.equal(readInstances(repo, { locationId: 'loc_gymA' }).length, 1);
});

test('confirmInstance flips pending→confirmed and makes the exercise eligible', async () => {
  const repo = await freshRepo();
  const inst = await upsertInstance(repo, makeInstance({ typeId: 'leg_press_seated', locationId: 'loc_gym', capabilitiesConfirmed: [Capability.LEG_PRESS_MACHINE] }));
  // pending → not eligible
  assert.equal(resolveEligibility(getExercise('leg_press'), readInstances(repo)).eligible, false);
  await confirmInstance(repo, inst.id, { condition: Condition.OK });
  const after = readInstances(repo);
  assert.equal(after[0].confirmationStatus, ConfirmationStatus.CONFIRMED);
  assert.ok(after[0].confirmedAt);
  assert.equal(resolveEligibility(getExercise('leg_press'), after).eligible, true);
});

test('FC21-M02: confirming existence does NOT silently promote NEEDS_CHECK to OK', async () => {
  const repo = await freshRepo();
  // makeInstance defaults condition to NEEDS_CHECK
  const inst = await upsertInstance(repo, makeInstance({ typeId: 'leg_press_seated', locationId: 'loc_gym', capabilitiesConfirmed: [Capability.LEG_PRESS_MACHINE] }));
  await confirmInstance(repo, inst.id);   // confirm existence WITHOUT asserting it works
  const after = readInstances(repo)[0];
  assert.equal(after.confirmationStatus, ConfirmationStatus.CONFIRMED);
  assert.equal(after.condition, Condition.NEEDS_CHECK);          // not auto-flipped to OK
  assert.equal(resolveEligibility(getExercise('leg_press'), [after]).eligible, false); // still not eligible
  // only an explicit OK makes it eligible
  await confirmInstance(repo, inst.id, { condition: Condition.OK });
  assert.equal(resolveEligibility(getExercise('leg_press'), readInstances(repo)).eligible, true);
});

test('setInstanceState marks out-of-service, removing eligibility without deleting it', async () => {
  const repo = await freshRepo();
  const inst = await upsertInstance(repo, makeInstance({ typeId: 'leg_press_seated', confirmationStatus: ConfirmationStatus.CONFIRMED, condition: Condition.OK, capabilitiesConfirmed: [Capability.LEG_PRESS_MACHINE] }));
  assert.equal(resolveEligibility(getExercise('leg_press'), readInstances(repo)).eligible, true);
  await setInstanceState(repo, inst.id, { condition: Condition.OUT_OF_SERVICE });
  assert.equal(readInstances(repo).length, 1);                 // still on record
  assert.equal(resolveEligibility(getExercise('leg_press'), readInstances(repo)).eligible, false);
});

test('removeInstance deletes only that instance', async () => {
  const repo = await freshRepo();
  const a = await upsertInstance(repo, makeInstance({ typeId: 'dumbbells' }));
  await upsertInstance(repo, makeInstance({ typeId: 'adjustable_bench' }));
  await removeInstance(repo, a.id);
  const left = readInstances(repo);
  assert.equal(left.length, 1);
  assert.equal(left[0].typeId, 'adjustable_bench');
});

test('no hardcoded inventory: a fresh store has zero equipment', async () => {
  const repo = await freshRepo();
  assert.equal(readInstances(repo).length, 0);
  assert.equal(repo.listByKind(Kind.EQUIPMENT).length, 0);
});
