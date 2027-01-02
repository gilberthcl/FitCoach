// FitCoach 2.2 — deterministic adaptive loop (§3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  Feedback, AdaptAction, adaptationFor, exerciseFeedbackSeries, blockedByPain, confirmedCoverage,
} from '../src/training/adaptation.mjs';

const S = (date, confirmed, perExercise) => ({ date, confirmed, perExercise });
const fb = (feedback, pain = false) => ({ feedback, pain });

test('only confirmed sessions contribute to a feedback series', () => {
  const h = [
    S('2027-01-01', false, { pushup: fb(Feedback.HARD) }),   // unconfirmed → ignored
    S('2027-01-02', true, { pushup: fb(Feedback.EASY) }),
    S('2027-01-03', true, { squat: fb(Feedback.HARD) }),     // different exercise
  ];
  assert.deepEqual(exerciseFeedbackSeries('pushup', h).map((x) => x.feedback), [Feedback.EASY]);
});

test('single confirmed discomfort blocks immediately (does not wait for two)', () => {
  const h = [S('2027-01-02', true, { pushup: fb(Feedback.RIGHT, true) })];
  const r = adaptationFor('pushup', h);
  assert.equal(r.action, AdaptAction.BLOCK);
  assert.equal(r.code, 'pain_block');
});

test('pain block clears only when the user confirms it resolved', () => {
  const h = [S('2027-01-02', true, { pushup: fb(Feedback.RIGHT, true) })];
  assert.equal(adaptationFor('pushup', h, { painResolved: true }).action, AdaptAction.MAINTAIN);
});

test('two consecutive confirmed "muy difícil" reduce', () => {
  const h = [
    S('2027-01-01', true, { pushup: fb(Feedback.HARD) }),
    S('2027-01-03', true, { pushup: fb(Feedback.HARD) }),
  ];
  const r = adaptationFor('pushup', h);
  assert.equal(r.action, AdaptAction.REDUCE);
  assert.equal(r.code, 'two_hard_reduce');
});

test('a single "muy difícil" does not reduce (maintains)', () => {
  const h = [
    S('2027-01-01', true, { pushup: fb(Feedback.RIGHT) }),
    S('2027-01-03', true, { pushup: fb(Feedback.HARD) }),
  ];
  assert.equal(adaptationFor('pushup', h).action, AdaptAction.MAINTAIN);
});

test('two consecutive confirmed "muy fácil" propose a bounded +1-rep increment (user decides)', () => {
  const h = [
    S('2027-01-01', true, { pushup: fb(Feedback.EASY) }),
    S('2027-01-03', true, { pushup: fb(Feedback.EASY) }),
  ];
  const r = adaptationFor('pushup', h);
  assert.equal(r.action, AdaptAction.INCREMENT_PROPOSED);
  assert.deepEqual(r.increment, { repsDelta: 1 });
});

test('easy streak is HELD (never increased) when recovery or energy is low', () => {
  const h = [
    S('2027-01-01', true, { pushup: fb(Feedback.EASY) }),
    S('2027-01-03', true, { pushup: fb(Feedback.EASY) }),
  ];
  assert.equal(adaptationFor('pushup', h, { recovery: 'low' }).action, AdaptAction.HOLD);
  assert.equal(adaptationFor('pushup', h, { energy: 'low' }).action, AdaptAction.HOLD);
});

test('pain takes precedence over an easy streak', () => {
  const h = [
    S('2027-01-01', true, { pushup: fb(Feedback.EASY) }),
    S('2027-01-03', true, { pushup: fb(Feedback.EASY, true) }),
  ];
  assert.equal(adaptationFor('pushup', h).action, AdaptAction.BLOCK);
});

test('no confirmed history → maintain (absence is not a signal)', () => {
  assert.equal(adaptationFor('pushup', []).action, AdaptAction.MAINTAIN);
  assert.equal(adaptationFor('pushup', [S('2027-01-01', false, { pushup: fb(Feedback.HARD) })]).action, AdaptAction.MAINTAIN);
});

test('blockedByPain returns exactly the pain-blocked, non-resolved exercises', () => {
  const h = [S('2027-01-02', true, { pushup: fb(Feedback.RIGHT, true), squat: fb(Feedback.EASY) })];
  const blocked = blockedByPain(['pushup', 'squat'], h);
  assert.ok(blocked.has('pushup'));
  assert.ok(!blocked.has('squat'));
  // resolving clears it
  assert.ok(!blockedByPain(['pushup'], h, new Set(['pushup'])).has('pushup'));
});

test('confirmedCoverage counts only confirmed sessions and never infers from absence', () => {
  const patternOf = (id) => ({ pushup: 'push', squat: 'squat' })[id] || null;
  const h = [
    S('2027-01-01', false, { pushup: fb(Feedback.RIGHT) }),   // unconfirmed → excluded
    S('2027-01-02', true, { pushup: fb(Feedback.RIGHT), squat: fb(Feedback.EASY) }),
    S('2027-01-05', true, { squat: fb(Feedback.RIGHT) }),
  ];
  const cov = confirmedCoverage(h, patternOf);
  assert.equal(cov.confirmedSessions, 2);
  assert.equal(cov.lastConfirmedDate, '2027-01-05');
  assert.equal(cov.byPattern.push, 1);
  assert.equal(cov.byPattern.squat, 2);
});

// ── planner integration: adaptation drives generateLocal deterministically ──
import { generateLocal } from '../src/training/planner.mjs';
import { makeRequest } from '../src/training/session.mjs';

const DEV = { requireConfirmed: false, allowPendingContent: true };

test('generateLocal excludes an exercise blocked by confirmed pain', () => {
  const base = makeRequest({ mode: 'calisthenics', timeBudgetMin: 45, includeCardio: false, policy: DEV });
  // find a strength exercise the plan would normally include
  const plain = generateLocal(base);
  const strengthIds = plain.blocks.filter(b => b.phase === 'work' && b.type !== 'cardio').map(b => b.exerciseId);
  assert.ok(strengthIds.length >= 1, 'baseline should have strength');
  const victim = strengthIds[0];
  const withPain = makeRequest({
    mode: 'calisthenics', timeBudgetMin: 45, includeCardio: false, policy: DEV,
    feedbackHistory: [{ date: '2027-01-02', confirmed: true, perExercise: { [victim]: { feedback: 'right', pain: true } } }],
  });
  const adapted = generateLocal(withPain);
  const adaptedIds = adapted.blocks.filter(b => b.phase === 'work').map(b => b.exerciseId);
  assert.ok(!adaptedIds.includes(victim), 'pain-blocked exercise must not appear');
});

test('generateLocal does not silently auto-increment reps (no feedback → maintain baseline)', () => {
  const req = makeRequest({ mode: 'calisthenics', timeBudgetMin: 45, includeCardio: false, policy: DEV });
  const plan = generateLocal(req);
  const repsBlocks = plan.blocks.filter(b => b.phase === 'work' && typeof b.reps === 'number');
  for (const b of repsBlocks) assert.ok(b.reps >= 6 && b.reps <= 12, 'reps stay in the bounded baseline band');
});

test('confirmed pain changes the cache fingerprint (no stale plan reuse)', async () => {
  const { requestFingerprint } = await import('../src/training/session.mjs');
  const a = makeRequest({ mode: 'calisthenics', timeBudgetMin: 45, policy: DEV });
  const b = makeRequest({ mode: 'calisthenics', timeBudgetMin: 45, policy: DEV,
    feedbackHistory: [{ date: '2027-01-02', confirmed: true, perExercise: { pushup: { feedback: 'right', pain: true } } }] });
  assert.notEqual(requestFingerprint(a), requestFingerprint(b));
});
