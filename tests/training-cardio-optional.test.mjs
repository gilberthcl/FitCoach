// tests/training-cardio-optional.test.mjs — 2.2 §2: cardio is OPTIONAL.
// Contract: includeCardio=true → every valid training plan has a cardio WORK block
// (2.1 behavior, the default). includeCardio=false → no cardio WORK block, and no
// walk/march used as disguised cardio; a plan that still carries a cardio work block is
// invalid and the repair path strips it. Warmup/cooldown floor movement is unaffected.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeInstance, ConfirmationStatus, Condition } from '../src/training/equipment.mjs';
import { Capability, MovementType, getExercise } from '../src/training/catalog.mjs';
import { makeRequest, Mode, Phase, PlanType, hasCardioWorkBlock, requestFingerprint } from '../src/training/session.mjs';
import { planSession, generateLocal, validatePlan, validateAiPlan } from '../src/training/planner.mjs';

const DEV = { allowPendingContent: true };
const conf = (over) => makeInstance({ confirmationStatus: ConfirmationStatus.CONFIRMED, condition: Condition.OK, availableNow: true, ...over });
const isCardioWork = (b) => b.phase === Phase.WORK && (getExercise(b.exerciseId)?.movementType === MovementType.CARDIO);

test('default request keeps cardio (includeCardio defaults true)', () => {
  const req = makeRequest({ mode: Mode.CALISTHENICS, timeBudgetMin: 30, policy: DEV });
  assert.equal(req.includeCardio, true);
  const p = generateLocal(req);
  assert.ok(hasCardioWorkBlock(p), 'default plan has cardio');
  assert.equal(validatePlan(p, req).valid, true);
});

test('includeCardio=false: offline plan is valid and has NO cardio work block', () => {
  const req = makeRequest({ mode: Mode.CALISTHENICS, timeBudgetMin: 30, policy: DEV, includeCardio: false });
  assert.equal(req.includeCardio, false);
  const p = generateLocal(req);
  assert.equal(p.type, PlanType.TRAINING);
  assert.ok(!hasCardioWorkBlock(p), 'no cardio work block when declined');
  assert.ok(!p.blocks.some(isCardioWork), 'no walk/march used as cardio work');
  assert.ok(p.blocks.some(b => b.phase === Phase.WORK), 'still has strength work');
  assert.equal(validatePlan(p, req).valid, true);
});

test('includeCardio=false: warmup/cooldown floor movement is still allowed', () => {
  const req = makeRequest({ mode: Mode.CALISTHENICS, timeBudgetMin: 30, policy: DEV, includeCardio: false });
  const p = generateLocal(req);
  // march_in_place / walk_easy may appear as WARMUP/COOLDOWN (they are MovementType.CARDIO)
  // but never as a WORK block — that is the disguised-cardio the contract forbids.
  for (const b of p.blocks) {
    if (getExercise(b.exerciseId)?.movementType === MovementType.CARDIO) {
      assert.notEqual(b.phase, Phase.WORK, 'floor cardio only as warmup/cooldown, never work');
    }
  }
});

test('includeCardio=false: a plan that still has a cardio work block is INVALID', () => {
  const req = makeRequest({ mode: Mode.CALISTHENICS, timeBudgetMin: 30, policy: DEV, includeCardio: false });
  const plan = { type: 'training', blocks: [
    { phase: 'work', exerciseId: 'push_up', sets: 3, reps: 10, restSec: 60 },
    { phase: 'work', exerciseId: 'march_in_place', durationSec: 600 },   // disguised cardio
  ]};
  const v = validatePlan(plan, req);
  assert.equal(v.valid, false);
  assert.ok(v.errors.some(e => /cardio was declined/.test(e)), 'declined-cardio violation reported');
});

test('includeCardio=false: planSession strips an AI cardio work block and returns a valid no-cardio plan', () => {
  const req = makeRequest({ mode: Mode.CALISTHENICS, timeBudgetMin: 30, policy: DEV, includeCardio: false });
  const aiRaw = { type: 'training', note: 'x', blocks: [
    { phase: 'warmup', exerciseId: 'march_in_place', durationSec: 180 },
    { phase: 'work', exerciseId: 'push_up', sets: 3, reps: 10, restSec: 60 },
    { phase: 'work', exerciseId: 'walk_easy', durationSec: 600 },        // model tries to force cardio
    { phase: 'cooldown', exerciseId: 'walk_easy', durationSec: 120 },
  ]};
  const r = planSession(req, aiRaw);
  assert.equal(r.plan.type, PlanType.TRAINING);
  assert.ok(!r.plan.blocks.some(isCardioWork), 'no cardio work block survives');
  assert.equal(validatePlan(r.plan, req).valid, true);
});

test('includeCardio=true: planSession still guarantees a cardio work block', () => {
  const req = makeRequest({ mode: Mode.CALISTHENICS, timeBudgetMin: 30, policy: DEV, includeCardio: true });
  const aiRaw = { type: 'training', note: 'x', blocks: [
    { phase: 'work', exerciseId: 'push_up', sets: 3, reps: 10, restSec: 60 },  // no cardio given
  ]};
  const r = planSession(req, aiRaw);
  assert.ok(hasCardioWorkBlock(r.plan), 'engine restores the requested cardio');
  assert.equal(validatePlan(r.plan, req).valid, true);
});

test('includeCardio changes the cache fingerprint', () => {
  const base = { mode: Mode.CALISTHENICS, timeBudgetMin: 30, policy: DEV, dateLocal: '2027-01-02' };
  const withC = requestFingerprint(makeRequest({ ...base, includeCardio: true }));
  const without = requestFingerprint(makeRequest({ ...base, includeCardio: false }));
  assert.notEqual(withC, without);
});

test('cardio was never forced to compensate: rest day stays rest regardless of cardio choice', () => {
  for (const inc of [true, false]) {
    const req = makeRequest({ mode: Mode.CALISTHENICS, restDay: true, policy: DEV, includeCardio: inc });
    const r = planSession(req, null);
    assert.equal(r.plan.type, PlanType.REST);
    assert.equal(r.plan.blocks.length, 0);
  }
});
