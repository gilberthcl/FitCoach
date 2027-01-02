// FitCoach 2.2 — catalog taxonomy + pinned source-candidate manifest (spec 04 / ref 03).
import test from 'node:test';
import assert from 'node:assert/strict';
import { EXERCISES, getExercise, Capability } from '../src/training/catalog.mjs';
import {
  EXERCISE_SOURCE_CANDIDATES, SOURCE_PROVIDERS, candidateFor, coverageReport, ReviewState,
} from '../src/training/sources.mjs';

test('catalog reaches the 50–80 target (64) with no duplicate ids/variants', () => {
  assert.ok(EXERCISES.length >= 50 && EXERCISES.length <= 80, 'definitions in 50–80: ' + EXERCISES.length);
  const ids = EXERCISES.map(e => e.exerciseId);
  const vids = EXERCISES.map(e => e.variantId);
  assert.equal(new Set(ids).size, ids.length, 'no duplicate exerciseId');
  assert.equal(new Set(vids).size, vids.length, 'no duplicate variantId');
});

test('nothing is auto-activated: every definition ships contentStatus pending', () => {
  assert.ok(EXERCISES.every(e => e.contentStatus === 'pending'));
});

test('exact-variant splits exist as DISTINCT definitions (ref/03 §3 non-collapse list)', () => {
  const pairs = [
    ['cable_row', 'seated_cable_row'],          // standing vs seated cable row
    ['inverted_row', 'ring_row'],               // fixed bar vs rings
    ['inverted_row', 'suspension_row'],         // fixed bar vs suspension
    ['ring_row', 'suspension_row'],             // rings vs suspension
    ['barbell_squat', 'smith_machine_squat'],   // free bar vs Smith
    ['pallof_press', 'band_pallof_press'],      // cable vs band Pallof
    ['pushup', 'pushup_knees'],                 // full vs kneeling
    ['pushup', 'wall_push_up'],                 // full vs wall
    ['goblet_squat', 'db_squat'],               // goblet vs side-held dumbbell squat
  ];
  for (const [a, b] of pairs) {
    const ea = getExercise(a), eb = getExercise(b);
    assert.ok(ea, 'missing ' + a); assert.ok(eb, 'missing ' + b);
    assert.notEqual(ea.variantId, eb.variantId, a + ' and ' + b + ' must be distinct variants');
  }
});

test('splits carry distinct, exact equipment requirements (not interchangeable)', () => {
  const caps = ex => ex.eligibility.allOf.flatMap(g => g.anyOf);
  // seated row needs a dedicated seated-row machine; standing row needs a cable + handle/bar
  assert.ok(caps(getExercise('seated_cable_row')).includes(Capability.SEATED_ROW_MACHINE));
  assert.ok(caps(getExercise('cable_row')).includes(Capability.CABLE));
  // ring vs suspension require their own anchors
  assert.ok(caps(getExercise('ring_row')).includes(Capability.RINGS));
  assert.ok(caps(getExercise('suspension_row')).includes(Capability.SUSPENSION_ANCHOR));
  // free-bar squat no longer satisfied by the Smith bar; Smith squat needs the Smith bar
  assert.ok(caps(getExercise('barbell_squat')).includes(Capability.BARBELL));
  assert.ok(!caps(getExercise('barbell_squat')).includes(Capability.SMITH_BAR));
  assert.ok(caps(getExercise('smith_machine_squat')).includes(Capability.SMITH_BAR));
  // cable vs band Pallof
  assert.ok(caps(getExercise('pallof_press')).includes(Capability.CABLE));
  assert.ok(caps(getExercise('band_pallof_press')).includes(Capability.BAND));
  assert.ok(!caps(getExercise('pallof_press')).includes(Capability.BAND));
});

test('supervised free/Smith variants stay supervision + experience gated', () => {
  for (const id of ['barbell_squat', 'smith_machine_squat', 'barbell_bench_press']) {
    const e = getExercise(id);
    assert.equal(e.supervisionRequired, true, id + ' supervisionRequired');
    assert.equal(e.minExperience, 'familiar', id + ' minExperience');
  }
});

test('source candidates: one per exercise, providers known, reviews all pending (no fake approval)', () => {
  // every exercise has a candidate row
  for (const e of EXERCISES) assert.ok(candidateFor(e.exerciseId), 'no source candidate for ' + e.exerciseId);
  for (const row of EXERCISE_SOURCE_CANDIDATES) {
    // rights + technique review are NEVER pre-approved by this map
    assert.equal(row.rightsReview, ReviewState.PENDING, row.exerciseId + ' rights must be pending');
    assert.equal(row.techniqueReview, ReviewState.PENDING, row.exerciseId + ' technique must be pending');
    // a non-gap row names a known provider
    if (!row.gap) assert.ok(SOURCE_PROVIDERS[row.provider], 'unknown provider ' + row.provider);
    // a gap names no provider/asset
    if (row.gap) assert.equal(row.provider, null);
  }
});

test('documented GAP variants have no animated candidate (honest, not hidden)', () => {
  const gaps = ['hip_hinge', 'march_in_place', 'treadmill_curved_walk', 'cycle_recumbent', 'cycle_fan'];
  for (const id of gaps) {
    const row = candidateFor(id);
    assert.ok(row && row.gap === true && row.provider === null, id + ' should be a declared GAP');
  }
});

test('coverage report separates candidates from reviewed-ready (0 until a human reviews media)', () => {
  const rep = coverageReport(EXERCISES, null);
  assert.equal(rep.totalDefinitions, EXERCISES.length);
  assert.ok(rep.knownCandidates >= 50, 'at least 50 candidate mappings: ' + rep.knownCandidates);
  assert.equal(rep.knownCandidates + rep.gaps, EXERCISES.length);
  // the honest bottom line: nothing is reviewed/ready or rights-cleared without real human review
  assert.equal(rep.reviewedReady, 0);
  assert.equal(rep.rightsCleared, 0);
});

test('SOURCE_PROVIDERS keep provenance but no pinned revision/clearance asserted', () => {
  for (const key of Object.keys(SOURCE_PROVIDERS)) {
    const p = SOURCE_PROVIDERS[key];
    assert.ok(/^https:\/\//.test(p.repository), key + ' has a repo URL');
    assert.equal(p.pinnedRevision, null, key + ' revision is pinned only at vendor-time');
    assert.ok(/verify|public-domain ONLY/i.test(p.rightsPosture), key + ' rights posture is cautious');
  }
});
