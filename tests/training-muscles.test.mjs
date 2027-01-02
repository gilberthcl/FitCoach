// FitCoach 2.2 — muscle data (derived from OpenReps, pinned, CC BY 4.0).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getMuscles, MUSCLE_DATA, MUSCLE_SOURCE, MUSCLE_ES } from '../src/training/muscles.mjs';
import { EXERCISES, getExercise } from '../src/training/catalog.mjs';

test('source provenance is recorded (pinned commit + CC BY 4.0)', () => {
  assert.equal(MUSCLE_SOURCE.repo, 'murillowelsi/openreps');
  assert.match(MUSCLE_SOURCE.commit, /^[0-9a-f]{40}$/);
  assert.equal(MUSCLE_SOURCE.license, 'CC BY 4.0');
  assert.ok(MUSCLE_SOURCE.attributionEs && MUSCLE_SOURCE.attributionEs.length > 0);
});

test('every mapped variant exists in the catalog and records its derivation source', () => {
  for (const [vid, d] of Object.entries(MUSCLE_DATA)) {
    assert.ok(getExercise(vid), `mapped variant ${vid} must be a real catalog id`);
    assert.ok(d.src && typeof d.src === 'string', `${vid} must record its OpenReps src id`);
    assert.ok(Array.isArray(d.primary) && d.primary.length >= 1, `${vid} must have a primary muscle`);
  }
});

test('getMuscles returns Spanish labels, never raw English keys', () => {
  const m = getMuscles('bw_squat');
  assert.ok(m);
  assert.deepEqual(m.primary, ['Cuádriceps']);
  assert.ok(m.secondary.includes('Glúteos'));
  // every label returned must be a known Spanish value, not an English key
  const esValues = new Set(Object.values(MUSCLE_ES));
  for (const label of [...m.primary, ...m.secondary]) assert.ok(esValues.has(label), `${label} must be a Spanish label`);
});

test('absence is honest: unmapped variants return null (never invented muscles)', () => {
  // carries, mobility and steady-state cardio have no faithful exemplar
  for (const vid of ['farmer_carry', 'ankle_circles', 'walk_easy', 'march_in_place', 'treadmill_walk']) {
    assert.equal(getMuscles(vid), null, `${vid} must have no invented muscle data`);
  }
});

test('coverage is a strict subset of the catalog (no orphan ids)', () => {
  const ids = new Set(EXERCISES.map((e) => e.exerciseId));
  for (const vid of Object.keys(MUSCLE_DATA)) assert.ok(ids.has(vid), `${vid} is not a catalog id`);
});
