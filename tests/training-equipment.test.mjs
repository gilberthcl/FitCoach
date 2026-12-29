// tests/training-equipment.test.mjs — G1 equipment model + ALL/ANY eligibility.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EXERCISES, getExercise, isCardio, Capability, ContentStatus } from '../src/training/catalog.mjs';
import {
  makeInstance, resolveEligibility, contentSelectable, eligibleExercises,
  ConfirmationStatus, Condition, LoadScaleKind,
} from '../src/training/equipment.mjs';

const confirmed = (over) => makeInstance({ confirmationStatus: ConfirmationStatus.CONFIRMED, condition: Condition.OK, availableNow: true, ...over });

test('fresh instance defaults to pending + unknown load + no fabricated capabilities', () => {
  const inst = makeInstance({ typeId: 'functional_trainer', locationId: 'gym' });
  assert.equal(inst.confirmationStatus, ConfirmationStatus.PENDING);
  assert.equal(inst.loadScale.kind, LoadScaleKind.UNKNOWN);
  assert.deepEqual(inst.capabilitiesConfirmed, []);        // nothing assumed until owner confirms
  assert.ok(inst.id && typeof inst.id === 'string');
});

test('two spin bikes / two multi-gyms are distinct instances', () => {
  const a = confirmed({ typeId: 'spin_bike', capabilitiesConfirmed: [Capability.BIKE_SPIN] });
  const b = confirmed({ typeId: 'spin_bike', capabilitiesConfirmed: [Capability.BIKE_SPIN] });
  assert.notEqual(a.id, b.id);
});

test('F2 regression: inverted_row is NOT enabled by bodyweight alone', () => {
  const res = resolveEligibility(getExercise('inverted_row'), []);   // no equipment at all
  assert.equal(res.eligible, false);
  assert.match(res.reasons[0], /fixed_bar|smith_bar|rings|suspension_anchor/);
});

test('inverted_row becomes eligible with a confirmed bar/anchor instance', () => {
  const bar = confirmed({ typeId: 'pullup_bar', capabilitiesConfirmed: [Capability.FIXED_BAR] });
  const res = resolveEligibility(getExercise('inverted_row'), [bar]);
  assert.equal(res.eligible, true);
  assert.equal(res.instanceId, bar.id);
});

test('goblet squat: ANY of dumbbell OR kettlebell satisfies the group', () => {
  const db = confirmed({ typeId: 'dumbbells', capabilitiesConfirmed: [Capability.DUMBBELL] });
  assert.equal(resolveEligibility(getExercise('goblet_squat'), [db]).eligible, true);
});

test('cable row: requires cable AND an attachment (allOf of two groups)', () => {
  const cableNoAttach = confirmed({ typeId: 'functional_trainer', capabilitiesConfirmed: [Capability.CABLE] });
  assert.equal(resolveEligibility(getExercise('cable_row'), [cableNoAttach]).eligible, false);

  const cableWithHandle = confirmed({ typeId: 'functional_trainer', capabilitiesConfirmed: [Capability.CABLE], accessoryCapabilities: [Capability.CABLE_HANDLE] });
  const res = resolveEligibility(getExercise('cable_row'), [cableWithHandle]);
  assert.equal(res.eligible, true);
  assert.equal(res.instanceId, cableWithHandle.id);         // bound to the cable instance
});

test('confirmation gating: a pending instance is not eligible until confirmed', () => {
  const pending = makeInstance({ typeId: 'leg_press_seated', capabilitiesConfirmed: [Capability.LEG_PRESS_MACHINE], confirmationStatus: ConfirmationStatus.PENDING, condition: Condition.OK });
  assert.equal(resolveEligibility(getExercise('leg_press'), [pending]).eligible, false);

  const ok = confirmed({ typeId: 'leg_press_seated', capabilitiesConfirmed: [Capability.LEG_PRESS_MACHINE] });
  assert.equal(resolveEligibility(getExercise('leg_press'), [ok]).eligible, true);
});

test('out-of-service / unavailable instances are excluded', () => {
  const broken = confirmed({ typeId: 'leg_press_seated', capabilitiesConfirmed: [Capability.LEG_PRESS_MACHINE], condition: Condition.OUT_OF_SERVICE });
  const busy = confirmed({ typeId: 'leg_press_seated', capabilitiesConfirmed: [Capability.LEG_PRESS_MACHINE], availableNow: false });
  assert.equal(resolveEligibility(getExercise('leg_press'), [broken]).eligible, false);
  assert.equal(resolveEligibility(getExercise('leg_press'), [busy]).eligible, false);
});

test('FC21-M02: a NEEDS_CHECK instance is NOT eligible even when confirmed (only OK counts)', () => {
  const needsCheck = confirmed({ typeId: 'leg_press_seated', capabilitiesConfirmed: [Capability.LEG_PRESS_MACHINE], condition: Condition.NEEDS_CHECK });
  assert.equal(resolveEligibility(getExercise('leg_press'), [needsCheck]).eligible, false);
  const ok = confirmed({ typeId: 'leg_press_seated', capabilitiesConfirmed: [Capability.LEG_PRESS_MACHINE], condition: Condition.OK });
  assert.equal(resolveEligibility(getExercise('leg_press'), [ok]).eligible, true);
});

test('FC21-M02: confirming one capability of a multi-capability type does not grant the others', () => {
  // multigym bundles chest_press + pec_deck + leg_extension. Confirm ONLY chest_press.
  const partial = confirmed({ typeId: 'multigym', capabilitiesConfirmed: [Capability.CHEST_PRESS_MACHINE], condition: Condition.OK });
  assert.equal(resolveEligibility(getExercise('machine_chest_press'), [partial]).eligible, true);
  // exercises needing a capability we did NOT confirm stay ineligible
  assert.equal(resolveEligibility(getExercise('pec_deck'), [partial]).eligible, false);
  assert.equal(resolveEligibility(getExercise('leg_extension'), [partial]).eligible, false);
});

test('floor/bodyweight exercise is eligible with no equipment', () => {
  assert.equal(resolveEligibility(getExercise('pushup'), []).eligible, true);
  assert.equal(resolveEligibility(getExercise('pushup'), []).instanceId, null);
});

test('content gate: pending blocked by default, allowed under dev policy; supervision gated', () => {
  const ex = getExercise('goblet_squat');
  assert.equal(contentSelectable(ex, {}).selectable, false);                       // pending blocked for release
  assert.equal(contentSelectable(ex, { allowPendingContent: true }).selectable, true);

  const barbell = getExercise('barbell_squat');
  assert.equal(contentSelectable(barbell, { allowPendingContent: true }).selectable, false);          // supervision required
  assert.equal(contentSelectable(barbell, { allowPendingContent: true, allowSupervised: true }).selectable, true);
});

test('eligibleExercises combines equipment + content gates and binds instances', () => {
  const db = confirmed({ typeId: 'dumbbells', capabilitiesConfirmed: [Capability.DUMBBELL] });
  const list = eligibleExercises(EXERCISES, [db], { contentPolicy: { allowPendingContent: true } });
  const ids = list.map(x => x.exercise.exerciseId);
  assert.ok(ids.includes('goblet_squat'));        // dumbbell available
  assert.ok(ids.includes('pushup'));              // floor
  assert.ok(!ids.includes('leg_press'));          // no machine
  assert.ok(!ids.includes('barbell_squat'));      // supervision gated (allowSupervised not set)
});

test('catalog invariants: cardio exists; nothing ships content-active yet (release gate)', () => {
  assert.ok(EXERCISES.some(e => isCardio(e)));
  assert.ok(EXERCISES.every(e => e.contentStatus === ContentStatus.PENDING));   // G3 flips these only after review
});
