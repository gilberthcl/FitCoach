// tests/nutrition.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimateBMR, prescribeIntake, reviewDay } from '../src/nutrition/review.mjs';

test('BMR is an informational estimate, never a target/deficit', () => {
  const r = estimateBMR({ sex: 'male', weightKg: 90, heightCm: 180, ageYears: 40 });
  assert.equal(r.bmr, Math.round(10 * 90 + 6.25 * 180 - 5 * 40 + 5));
  assert.equal(r.isEstimate, true);
  for (const k of ['target', 'deficit', 'recommendedIntake']) assert.ok(!(k in r));
  assert.ok(/no es una meta/i.test(r.note));
});

test('BMR with missing inputs is insufficient (never guessed)', () => {
  const r = estimateBMR({ weightKg: 90 });
  assert.equal(r.insufficient, true);
  assert.equal(r.bmr, null);
});

test('BMR with unknown sex flags the assumption', () => {
  const r = estimateBMR({ weightKg: 70, heightCm: 170, ageYears: 30 });
  assert.equal(r.sexAssumed, true);
  assert.ok(Number.isFinite(r.bmr));
});

test('app never prescribes intake', () => {
  assert.equal(prescribeIntake(), null);
});

test('day review is descriptive and non-punitive (no score, no food penalties)', () => {
  const r = reviewDay([
    { label: 'pan con mantequilla', mealType: 'breakfast' },
    { label: 'comida fuera', mealType: 'lunch' },
    { label: 'cena casera', mealType: 'dinner' },
  ]);
  assert.equal(r.score, null);                     // no judgmental score
  assert.equal(r.flags.length, 0);                 // 3 meals -> no sufficiency flag, no penalty for "bread"/"eating out"
  assert.ok(r.notes.length >= 1);
});

test('skipping meals surfaces a gentle sufficiency note and is NEVER rewarded', () => {
  const r = reviewDay([{ label: 'café', mealType: 'breakfast' }], { mealsExpected: 3 });
  assert.equal(r.rewardedRestriction, false);
  assert.ok(r.flags.some(f => f.kind === 'sufficiency'));
  assert.ok(!JSON.stringify(r).toLowerCase().match(/bien hecho|excelente|premio|recompensa|\+\d/));
});

test('empty day flags sufficiency, not praise', () => {
  const r = reviewDay([]);
  assert.ok(r.flags.some(f => f.kind === 'sufficiency'));
  assert.equal(r.score, null);
});
