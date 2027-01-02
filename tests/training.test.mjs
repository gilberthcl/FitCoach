// tests/training.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATALOG, getExercise, validatePlan, proposeSession, sanitizeAiPlan, Pattern } from '../src/training/engine.mjs';
import * as engine from '../src/training/engine.mjs';

test('catalog lookups by stable id', () => {
  assert.equal(getExercise('bw_squat').pattern, Pattern.SQUAT);
  assert.equal(getExercise('does_not_exist'), null);
});

test('no function converts time/effort into calories', () => {
  // the legacy kcal = elapsed*7 behavior must not exist anywhere in the engine
  const names = Object.keys(engine).join(' ').toLowerCase();
  assert.ok(!/calor|kcal|burn/.test(names));
});

test('validatePlan rejects unknown ids, bad ranges, and forbidden fields', () => {
  assert.equal(validatePlan({ type: 'training', blocks: [{ exerciseId: 'bw_squat', sets: 3, reps: 10 }] }).valid, true);
  assert.equal(validatePlan({ type: 'training', blocks: [{ exerciseId: 'made_up', sets: 3, reps: 10 }] }).valid, false);
  assert.equal(validatePlan({ type: 'training', blocks: [{ exerciseId: 'bw_squat', sets: 99, reps: 10 }] }).valid, false);
  // compensation / calorie fields are rejected at plan and block level
  assert.equal(validatePlan({ type: 'training', kcalBurn: 300, blocks: [{ exerciseId: 'bw_squat', sets: 3, reps: 10 }] }).valid, false);
  assert.equal(validatePlan({ type: 'training', blocks: [{ exerciseId: 'bw_squat', sets: 3, reps: 10, compensate: true }] }).valid, false);
});

test('a rest day (zero activity) is a valid plan', () => {
  const r = validatePlan({ type: 'rest', blocks: [] });
  assert.equal(r.valid, true);
  assert.equal(validatePlan({ type: 'rest', blocks: [{ exerciseId: 'bw_squat', sets: 1, reps: 1 }] }).valid, false);
});

test('proposeSession: respects equipment, no calories, moderate bounded reps', () => {
  const s = proposeSession({ equipment: ['bodyweight'] });
  assert.equal(s.type, 'training');
  assert.ok(s.blocks.length >= 1 && s.blocks.length <= 3);
  assert.ok(s.blocks.every(b => getExercise(b.exerciseId).equipment.includes('bodyweight')));
  assert.ok(s.blocks.every(b => b.reps <= 12 && b.sets === 3));           // bounded, moderate
  assert.ok(!JSON.stringify(s).toLowerCase().match(/kcal|calor|compensa/));
  assert.equal(validatePlan(s).valid, true);                              // always a valid plan
});

test('proposeSession rest day returns a first-class rest plan', () => {
  const s = proposeSession({ restDay: true });
  assert.equal(s.type, 'rest');
  assert.deepEqual(s.blocks, []);
  assert.equal(validatePlan(s).valid, true);
});

test('proposeSession avoids patterns trained most recently (recovery)', () => {
  // history: last session trained squat + push -> next session should avoid those patterns
  const s = proposeSession({ equipment: ['bodyweight', 'dumbbell'], history: [{ patterns: [Pattern.SQUAT, Pattern.PUSH], perExercise: {} }] });
  const patterns = s.blocks.map(b => getExercise(b.exerciseId).pattern);
  assert.ok(!patterns.includes(Pattern.SQUAT));
  assert.ok(!patterns.includes(Pattern.PUSH));
});

test('proposeSession progression: +1 rep from history, capped at 12 with load note', () => {
  const s = proposeSession({ equipment: ['bodyweight'], history: [{ patterns: [], perExercise: { bw_squat: 11 } }] });
  const sq = s.blocks.find(b => b.exerciseId === 'bw_squat');
  assert.equal(sq.reps, 12);
  assert.ok(sq.loadNote);                                                 // nudges load, not endless reps
});

test('sanitizeAiPlan drops invented movements and strips forbidden fields', () => {
  const ai = { type: 'training', blocks: [
    { exerciseId: 'bw_squat', sets: 3, reps: 10, kcalBurn: 200 },         // forbidden field stripped
    { exerciseId: 'jetpack_burpee', sets: 5, reps: 50 },                  // invented -> dropped
    { exerciseId: 'pushup', sets: 99, reps: 99, compensate: true },       // clamped + stripped
  ] };
  const clean = sanitizeAiPlan(ai);
  assert.equal(clean.blocks.length, 2);
  assert.ok(clean.blocks.every(b => !('kcalBurn' in b) && !('compensate' in b)));
  const push = clean.blocks.find(b => b.exerciseId === 'pushup');
  assert.ok(push.sets <= 6 && push.reps <= 30);
  assert.equal(validatePlan(clean).valid, true);                          // result is always valid
});
