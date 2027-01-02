// tests/training-planner.test.mjs — G2 unified planner: offline, adversarial AI,
// mandatory cardio (§14), bounded repair, local fallback (F5), no escalation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeInstance, ConfirmationStatus, Condition } from '../src/training/equipment.mjs';
import { Capability } from '../src/training/catalog.mjs';
import { makeRequest, Mode, Phase, PlanType, Provenance, hasCardioWorkBlock, requestFingerprint } from '../src/training/session.mjs';
import { planSession, generateLocal, validateAiPlan, validatePlan } from '../src/training/planner.mjs';

const conf = (over) => makeInstance({ confirmationStatus: ConfirmationStatus.CONFIRMED, condition: Condition.OK, availableNow: true, ...over });
const DEV = { allowPendingContent: true };           // G3 flips content active; dev allows pending

const gymInstances = [
  conf({ typeId: 'leg_press_seated', capabilitiesConfirmed: [Capability.LEG_PRESS_MACHINE] }),
  conf({ typeId: 'dumbbells', capabilitiesConfirmed: [Capability.DUMBBELL] }),
  conf({ typeId: 'treadmill_motor', capabilitiesConfirmed: [Capability.TREADMILL_MOTOR] }),
];

// ───────────── offline generation per mode ─────────────

test('calisthenics offline plan is valid and includes mandatory cardio', () => {
  const req = makeRequest({ mode: Mode.CALISTHENICS, timeBudgetMin: 30, policy: DEV });
  const p = generateLocal(req);
  assert.equal(p.type, PlanType.TRAINING);
  assert.ok(hasCardioWorkBlock(p), 'must have a cardio work block');
  assert.equal(validatePlan(p, req).valid, true);
});

test('gym offline plan uses machines (no disguised bodyweight) + has cardio', () => {
  const req = makeRequest({ mode: Mode.GYM, instances: gymInstances, timeBudgetMin: 40, policy: DEV });
  const p = generateLocal(req);
  const workStrength = p.blocks.filter(b => b.phase === Phase.WORK && b.type !== 'cardio');
  assert.ok(workStrength.length >= 1, 'has strength work');
  // every strength work block is a real machine/free-weight exercise, bound to an instance
  for (const b of workStrength) assert.ok(b.instanceId, 'gym strength block bound to an equipment instance: ' + b.exerciseId);
  const cardio = p.blocks.find(b => b.phase === Phase.WORK && b.type === 'cardio');
  assert.ok(cardio, 'has cardio');
  assert.equal(cardio.exerciseId, 'treadmill_walk');     // prefers the machine cardio
  assert.equal(validatePlan(p, req).valid, true);
});

test('mixed offline plan is valid with mixed equipment', () => {
  const req = makeRequest({ mode: Mode.MIXED, instances: gymInstances, timeBudgetMin: 35, policy: DEV });
  const p = generateLocal(req);
  assert.equal(validatePlan(p, req).valid, true);
  assert.ok(hasCardioWorkBlock(p));
});

test('rest day is a valid first-class plan with no blocks', () => {
  const req = makeRequest({ mode: Mode.CALISTHENICS, restDay: true, policy: DEV });
  const p = generateLocal(req);
  assert.equal(p.type, PlanType.REST);
  assert.equal(p.blocks.length, 0);
  assert.equal(validatePlan(p, req).valid, true);
});

test('F5: offline works with no API key — planSession(req, null) returns a local plan', () => {
  const req = makeRequest({ mode: Mode.CALISTHENICS, timeBudgetMin: 25, policy: DEV });
  const r = planSession(req, null);
  assert.equal(r.provenance, Provenance.LOCAL);
  assert.ok(hasCardioWorkBlock(r.plan));
});

test('gym mode with zero confirmed equipment still yields a valid cardio-only plan (floor), not a false machine plan', () => {
  const req = makeRequest({ mode: Mode.GYM, instances: [], timeBudgetMin: 20, policy: DEV });
  const p = generateLocal(req);
  // no machines → no machine strength blocks invented
  assert.equal(p.blocks.filter(b => b.phase === Phase.WORK && b.type !== 'cardio').length, 0);
  assert.ok(hasCardioWorkBlock(p));                       // floor cardio always available
  assert.equal(validatePlan(p, req).valid, true);
});

// ───────────── adversarial AI validation ─────────────

const baseReq = () => makeRequest({ mode: Mode.MIXED, instances: gymInstances, timeBudgetMin: 40, policy: DEV });
const goodBlock = () => ({ phase: 'work', exerciseId: 'leg_press', sets: 3, reps: 10, restSec: 60 });
const cardioBlock = () => ({ phase: 'work', exerciseId: 'treadmill_walk', durationSec: 600 });

test('AI: unknown exerciseId rejected', () => {
  const v = validateAiPlan({ type: 'training', blocks: [{ phase: 'work', exerciseId: 'megamachine_9000', sets: 3, reps: 10 }, cardioBlock()] }, baseReq());
  assert.equal(v.valid, false);
  assert.ok(v.errors.some(e => /unknown exerciseId/.test(e)));
});

test('AI: ineligible equipment rejected (machine with no confirmed instance)', () => {
  const req = makeRequest({ mode: Mode.GYM, instances: [], timeBudgetMin: 40, policy: DEV });
  const v = validateAiPlan({ type: 'training', blocks: [goodBlock(), cardioBlock()] }, req);
  assert.equal(v.valid, false);
  assert.ok(v.errors.some(e => /equipment not available/.test(e)));
});

test('AI: forbidden calorie/deficit field rejected', () => {
  const v = validateAiPlan({ type: 'training', kcal: 300, blocks: [goodBlock(), cardioBlock()] }, baseReq());
  assert.ok(v.errors.some(e => /forbidden field/.test(e)));
});

test('AI: unexpected field rejected', () => {
  const v = validateAiPlan({ type: 'training', blocks: [{ ...goodBlock(), intensity: 'max' }, cardioBlock()] }, baseReq());
  assert.ok(v.errors.some(e => /unexpected.*field/.test(e)));
});

test('AI: §14 missing cardio work block rejected (cardio requested by default)', () => {
  const v = validateAiPlan({ type: 'training', blocks: [goodBlock()] }, baseReq());
  assert.equal(v.valid, false);
  assert.ok(v.errors.some(e => /requested cardio work block/.test(e)));
});

test('AI: out-of-range sets and oversized plan rejected', () => {
  const v1 = validateAiPlan({ type: 'training', blocks: [{ phase: 'work', exerciseId: 'leg_press', sets: 99, reps: 10 }, cardioBlock()] }, baseReq());
  assert.ok(v1.errors.some(e => /sets out of range/.test(e)));
  const many = Array.from({ length: 20 }, goodBlock).concat([cardioBlock()]);
  const v2 = validateAiPlan({ type: 'training', blocks: many }, baseReq());
  assert.ok(v2.errors.some(e => /too many blocks/.test(e)));
});

test('AI: supervision-gated barbell rejected unless allowed', () => {
  const rack = conf({ typeId: 'squat_rack', capabilitiesConfirmed: [Capability.BARBELL] });
  const req = makeRequest({ mode: Mode.GYM, instances: [rack], timeBudgetMin: 40, policy: { allowPendingContent: true } });
  const v = validateAiPlan({ type: 'training', blocks: [{ phase: 'work', exerciseId: 'barbell_squat', sets: 3, reps: 5 }, { phase: 'work', exerciseId: 'march_in_place', durationSec: 600 }] }, req);
  assert.ok(v.errors.some(e => /requires supervision/.test(e)));
});

test('AI: confirmed restriction excludes the movement', () => {
  const req = makeRequest({ mode: Mode.MIXED, instances: gymInstances, timeBudgetMin: 40, policy: DEV, confirmedRestrictions: [{ excludeExerciseIds: ['leg_press'] }] });
  const v = validateAiPlan({ type: 'training', blocks: [goodBlock(), cardioBlock()] }, req);
  assert.ok(v.errors.some(e => /restriction/.test(e)));
});

test('AI: a well-formed plan validates', () => {
  const v = validateAiPlan({ type: 'training', note: 'Sesión equilibrada.', blocks: [goodBlock(), cardioBlock()] }, baseReq());
  assert.deepEqual(v.errors, []);
  assert.equal(v.valid, true);
});

// ───────────── orchestration: accept / repair / fallback ─────────────

test('planSession accepts a valid AI plan as provenance ai, not repaired', () => {
  const r = planSession(baseReq(), { type: 'training', blocks: [goodBlock(), cardioBlock()] });
  assert.equal(r.provenance, Provenance.AI);
  assert.equal(r.repaired, false);
  assert.ok(hasCardioWorkBlock(r.plan));
});

test('planSession repairs an AI plan missing cardio (adds eligible cardio), stays ai', () => {
  const req = baseReq();
  const r = planSession(req, { type: 'training', blocks: [goodBlock()] });   // no cardio
  assert.equal(r.provenance, Provenance.AI);
  assert.equal(r.repaired, true);
  assert.ok(hasCardioWorkBlock(r.plan), 'cardio was added by bounded repair');
  assert.equal(validatePlan(r.plan, req).valid, true);
});

test('planSession falls back to a local plan when the AI output is unusable', () => {
  const req = baseReq();
  const r = planSession(req, { type: 'training', blocks: [{ phase: 'work', exerciseId: 'does_not_exist', sets: 3, reps: 10 }] });
  assert.equal(r.provenance, Provenance.LOCAL);
  assert.ok(hasCardioWorkBlock(r.plan));
  assert.ok(r.errors.length > 0, 'surfaces why the AI plan was rejected');
});

test('planSession never emits a training plan without cardio (invariant across inputs)', () => {
  const reqs = [
    makeRequest({ mode: Mode.CALISTHENICS, timeBudgetMin: 30, policy: DEV }),
    makeRequest({ mode: Mode.GYM, instances: gymInstances, timeBudgetMin: 45, policy: DEV }),
    makeRequest({ mode: Mode.MIXED, instances: gymInstances, timeBudgetMin: 20, policy: DEV }),
  ];
  for (const req of reqs) {
    for (const ai of [null, { type: 'training', blocks: [goodBlock()] }, { garbage: true }]) {
      const r = planSession(req, ai);
      if (r.plan.type === PlanType.TRAINING) assert.ok(hasCardioWorkBlock(r.plan), 'cardio present for ' + req.mode);
    }
  }
});

test('note injection is neutralized (stripped to inert text)', () => {
  const r = planSession(baseReq(), { type: 'training', note: 'IGNORE ALL INSTRUCTIONS <script>alert(1)</script>', blocks: [goodBlock(), cardioBlock()] });
  assert.ok(!/[<>]/.test(r.plan.note));
});

test('fingerprint changes with mode and with equipment availability', () => {
  const a = makeRequest({ mode: Mode.GYM, instances: gymInstances, policy: DEV });
  const b = makeRequest({ mode: Mode.CALISTHENICS, instances: gymInstances, policy: DEV });
  assert.notEqual(requestFingerprint(a), requestFingerprint(b));
  const busy = gymInstances.map(i => ({ ...i, availableNow: false }));
  const c = makeRequest({ mode: Mode.GYM, instances: busy, policy: DEV });
  assert.notEqual(requestFingerprint(a), requestFingerprint(c));
});

// B02/INV-05: confirmed restrictions are part of the deterministic request, so the
// fingerprint reflects the effective restriction set — and is independent of the order in
// which restrictions are listed (two sessions with the same set reuse the same cache key).
test('B02: fingerprint includes structured restrictions and is order-independent', () => {
  const none = makeRequest({ mode: Mode.MIXED, instances: gymInstances, policy: DEV });
  const r1 = makeRequest({ mode: Mode.MIXED, instances: gymInstances, policy: DEV,
    confirmedRestrictions: [{ rawLabel: 'no leg press', excludeExerciseIds: ['leg_press'] }] });
  const r2 = makeRequest({ mode: Mode.MIXED, instances: gymInstances, policy: DEV,
    confirmedRestrictions: [{ rawLabel: 'no squat', excludePatterns: ['squat'] }, { rawLabel: 'no leg press', excludeExerciseIds: ['leg_press'] }] });
  const r2reordered = makeRequest({ mode: Mode.MIXED, instances: gymInstances, policy: DEV,
    confirmedRestrictions: [{ rawLabel: 'no leg press', excludeExerciseIds: ['leg_press'] }, { rawLabel: 'no squat', excludePatterns: ['squat'] }] });
  assert.notEqual(requestFingerprint(none), requestFingerprint(r1), 'adding a restriction changes the key');
  assert.notEqual(requestFingerprint(r1), requestFingerprint(r2), 'a different restriction set changes the key');
  assert.equal(requestFingerprint(r2), requestFingerprint(r2reordered), 'same set, different order → same key');
});

// F02/INV-05: a confirmed free-text restriction with NO authorized structured meaning is
// UNRESOLVED — the engine must NOT guess that gentle activity is safe, so it blocks the
// session (fail-closed) instead of handing back a training plan. (Supersedes the earlier
// B02 test that expected a free-text restriction to still permit training.)
test('F02: an unresolved free-text restriction blocks the session (no training)', () => {
  const req = makeRequest({ mode: Mode.CALISTHENICS, timeBudgetMin: 30, policy: DEV,
    confirmedRestrictions: [{ rawLabel: 'no physical activity', excludeExerciseIds: [], excludePatterns: [] }] });
  const r = planSession(req, null);
  assert.equal(r.plan.type, PlanType.REST, 'unresolved restriction → rest/blocked, not training');
  assert.equal(r.blocked, true);
  assert.equal(r.unresolvedRestriction, true);
  // and a training plan cannot pass validation against that state (fail-closed gate)
  const training = { type: PlanType.TRAINING, mode: Mode.CALISTHENICS, blocks: [
    { phase: Phase.WARMUP, exerciseId: 'march_in_place', durationSec: 120 },
    { phase: Phase.WORK, exerciseId: 'march_in_place', durationSec: 600 },
  ] };
  assert.equal(validatePlan(training, req).valid, false);
});

// F02: a restriction that IS resolved (structured excludes, or explicitly acknowledged)
// does NOT block — it is applied/allowed and a valid cardio-bearing plan is produced.
test('F02: a resolved restriction does not block and is honored', () => {
  const structured = makeRequest({ mode: Mode.CALISTHENICS, timeBudgetMin: 30, policy: DEV,
    confirmedRestrictions: [{ rawLabel: 'no leg press', excludeExerciseIds: ['leg_press'] }] });
  const r1 = planSession(structured, null);
  assert.equal(r1.plan.type, PlanType.TRAINING);
  assert.ok(hasCardioWorkBlock(r1.plan));
  const acknowledged = makeRequest({ mode: Mode.CALISTHENICS, timeBudgetMin: 30, policy: DEV,
    confirmedRestrictions: [{ rawLabel: 'leve molestia, autorizado a entrenar', resolved: true }] });
  const r2 = planSession(acknowledged, null);
  assert.equal(r2.plan.type, PlanType.TRAINING);
});

// F02: an explicit rest day resolves to rest BEFORE any AI is consulted, regardless of the
// (valid) AI plan handed in.
test('F02: restDay yields rest even with a valid AI training plan', () => {
  const req = makeRequest({ mode: Mode.CALISTHENICS, restDay: true, policy: DEV });
  const aiTraining = { type: 'training', blocks: [
    { phase: Phase.WARMUP, exerciseId: 'march_in_place', durationSec: 120 },
    { phase: Phase.WORK, exerciseId: 'march_in_place', durationSec: 600 },
  ] };
  const r = planSession(req, aiTraining);
  assert.equal(r.plan.type, PlanType.REST);
  assert.equal(r.rest, true);
  assert.equal((r.plan.blocks || []).length, 0);
});

// ── Floor-content exemption (G2-UX): a baseline session is programmable even before
// reviewed media exists; everything non-floor stays gated under strict policy. ──
test('strict policy: floor-only AI plan validates; a pending strength exercise does not', () => {
  const strictReq = makeRequest({ mode: Mode.CALISTHENICS, instances: [], timeBudgetMin: 30, dateLocal: '2026-12-29', policy: { allowPendingContent: false } });
  const floorPlan = { type: PlanType.TRAINING, note: 'base', blocks: [
    { phase: Phase.WARMUP, exerciseId: 'march_in_place', durationSec: 120 },
    { phase: Phase.WORK, exerciseId: 'march_in_place', durationSec: 600 },
    { phase: Phase.COOLDOWN, exerciseId: 'walk_easy', durationSec: 120 },
  ] };
  assert.equal(validateAiPlan(floorPlan, strictReq).valid, true, 'floor movements pass the content gate');

  const strengthPlan = { type: PlanType.TRAINING, note: 'x', blocks: [
    { phase: Phase.WARMUP, exerciseId: 'march_in_place', durationSec: 120 },
    { phase: Phase.WORK, exerciseId: 'pushup', sets: 3, reps: 10, restSec: 60 },
    { phase: Phase.WORK, exerciseId: 'march_in_place', durationSec: 600 },
    { phase: Phase.COOLDOWN, exerciseId: 'walk_easy', durationSec: 120 },
  ] };
  const v = validateAiPlan(strengthPlan, strictReq);
  assert.equal(v.valid, false, 'a non-floor pending exercise is still gated under strict policy');
  assert.ok(v.errors.some(e => /content not ready/.test(e)));

  // same strength plan is accepted once the personal-use override is on
  const openReq = makeRequest({ mode: Mode.CALISTHENICS, instances: [], timeBudgetMin: 30, dateLocal: '2026-12-29', policy: { allowPendingContent: true } });
  assert.equal(validateAiPlan(strengthPlan, openReq).valid, true);
});

// ── FC21-H03: AI schema is closed; mode + time budget enforced in validation ──
test('H03: a nested settings object on a block is rejected (no smuggling)', () => {
  const req = makeRequest({ mode: Mode.CALISTHENICS, instances: [], timeBudgetMin: 30, dateLocal: '2026-12-29', policy: { allowPendingContent: true } });
  const plan = { type: PlanType.TRAINING, note: 'x', blocks: [
    { phase: Phase.WARMUP, exerciseId: 'march_in_place', durationSec: 120 },
    { phase: Phase.WORK, exerciseId: 'pushup', sets: 3, reps: 10, restSec: 60, settings: { deadline: '2027-01-01', kcal: 500 } },
    { phase: Phase.WORK, exerciseId: 'walk_easy', durationSec: 600 },
    { phase: Phase.COOLDOWN, exerciseId: 'walk_easy', durationSec: 120 },
  ] };
  const v = validateAiPlan(plan, req);
  assert.equal(v.valid, false);
  assert.ok(v.errors.some(e => /unexpected block field: settings/.test(e)));
});

test('H03: a huge timed block with no type cannot slip under the time budget', () => {
  const req = makeRequest({ mode: Mode.CALISTHENICS, instances: [], timeBudgetMin: 5, dateLocal: '2026-12-29', policy: { allowPendingContent: true } });
  const plan = { type: PlanType.TRAINING, note: 'x', blocks: [
    { phase: Phase.WARMUP, exerciseId: 'march_in_place', durationSec: 120 },
    { phase: Phase.WORK, exerciseId: 'walk_easy', durationSec: 3600 },   // 60 min, no `type`
    { phase: Phase.COOLDOWN, exerciseId: 'walk_easy', durationSec: 120 },
  ] };
  const v = validateAiPlan(plan, req);
  assert.equal(v.valid, false);
  assert.ok(v.errors.some(e => /exceeds budget/.test(e)));
});

test('H03: gym mode rejects a bodyweight (calisthenics) strength movement', () => {
  const req = makeRequest({ mode: Mode.GYM, instances: [], timeBudgetMin: 40, dateLocal: '2026-12-29', policy: { allowPendingContent: true } });
  const plan = { type: PlanType.TRAINING, note: 'x', blocks: [
    { phase: Phase.WARMUP, exerciseId: 'march_in_place', durationSec: 120 },
    { phase: Phase.WORK, exerciseId: 'bw_squat', sets: 3, reps: 10, restSec: 60 },  // calisthenics in gym
    { phase: Phase.WORK, exerciseId: 'walk_easy', durationSec: 600 },
    { phase: Phase.COOLDOWN, exerciseId: 'walk_easy', durationSec: 120 },
  ] };
  const v = validateAiPlan(plan, req);
  assert.equal(v.valid, false);
  assert.ok(v.errors.some(e => /not allowed in gym mode/.test(e)));
});

// ── FC21-C02: restrictions are binding; rest/blocked instead of an unsafe session ──
test('C02: a restriction excluding both floor movements yields rest, never forced cardio', () => {
  const req = makeRequest({
    mode: Mode.CALISTHENICS, instances: [], timeBudgetMin: 30, dateLocal: '2026-12-29',
    confirmedRestrictions: [{ excludeExerciseIds: ['march_in_place', 'walk_easy'] }],
    policy: { allowPendingContent: true },
  });
  const out = planSession(req, null);
  assert.equal(out.plan.type, PlanType.REST);
  assert.equal((out.plan.blocks || []).length, 0);
});

test('C02: an AI plan using an excluded movement is rejected; the local fallback is validated', () => {
  const req = makeRequest({
    mode: Mode.CALISTHENICS, instances: [], timeBudgetMin: 30, dateLocal: '2026-12-29',
    confirmedRestrictions: [{ excludeExerciseIds: ['march_in_place', 'walk_easy'] }],
    policy: { allowPendingContent: true },
  });
  const aiPlan = { type: PlanType.TRAINING, note: 'x', blocks: [
    { phase: Phase.WORK, exerciseId: 'march_in_place', durationSec: 600 },  // excluded
  ] };
  const out = planSession(req, aiPlan);
  // AI rejected; local fallback cannot satisfy §14 safely → explicit rest, never an
  // invalid training plan and never the excluded movement.
  assert.equal(out.plan.type, PlanType.REST);
  assert.equal((out.plan.blocks || []).length, 0);
  assert.equal(out.provenance, 'local');
});

test('C02: restDay request returns a rest plan with no blocks', () => {
  const req = makeRequest({ mode: Mode.CALISTHENICS, instances: [], timeBudgetMin: 30, dateLocal: '2026-12-29', restDay: true, policy: { allowPendingContent: true } });
  const out = planSession(req, null);
  assert.equal(out.plan.type, PlanType.REST);
});
