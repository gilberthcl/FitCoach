// FitCoach 2.2 — derive per-exercise muscle data from OpenReps (pinned), traceably.
//
// OpenReps ships structured exercise data (names, muscles, instructions) under CC BY 4.0;
// the English muscle data originates from free-exercise-db (public domain). Muscle TARGETING
// is a function of the movement, so each of our canonical variants is mapped to an OpenReps
// exemplar of the SAME movement and we copy only its primary/secondary muscle lists. The
// `src` id is recorded for every entry so the derivation is auditable. Variants with no
// faithful exemplar (carries, mobility drills, steady-state cardio) are left absent — the UI
// shows "sin dato", never an invented muscle.
//
// Regenerate:  node scripts/import-muscles.mjs <path-to-openreps/exercises.json>
// Pinned source commit is recorded in SOURCE below and must match the file you pass.

import { readFileSync, writeFileSync } from 'node:fs';

const SOURCE = {
  repo: 'murillowelsi/openreps',
  commit: 'b08373dd56caa93510855110c685fb18e010785e',
  dataFile: 'exercises.json',
  license: 'CC BY 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
  attributionEs: 'Datos de músculos por OpenReps (CC BY 4.0); texto en inglés de free-exercise-db (dominio público).',
};

// our variantId -> OpenReps exemplar id (same movement / same target muscles)
const MAP = {
  bw_squat: 'bodyweight-squat',
  band_squat: 'bodyweight-squat',
  pushup: 'push-ups',
  pushup_knees: 'push-ups',
  wall_push_up: 'push-ups',
  incline_push_up: 'push-ups',
  plank: 'plank',
  side_plank: 'side-plank',
  dead_bug: 'dead-bug',
  glute_bridge: 'glute-bridge',
  hip_hinge: 'stiff-legged-deadlift',
  goblet_squat: 'goblet-squat',
  rdl_db: 'stiff-legged-deadlift',
  db_press: 'dumbbell-shoulder-press',
  band_shoulder_press: 'dumbbell-shoulder-press',
  db_row: 'one-arm-dumbbell-row',
  chest_supported_db_row: 'bent-over-dumbbell-row',
  band_row: 'bent-over-dumbbell-row',
  ring_row: 'bent-over-dumbbell-row',
  suspension_row: 'bent-over-dumbbell-row',
  inverted_row: 'bent-over-dumbbell-row',
  db_curl_supported: 'seated-dumbbell-curl',
  db_hammer_curl: 'hammer-curl',
  cable_hammer_curl: 'hammer-curl',
  cable_curl: 'cable-curl',
  lateral_raise: 'side-lateral-raise',
  face_pull: 'reverse-flyes',
  leg_press: 'leg-press',
  leg_extension: 'leg-extensions',
  pec_deck: 'butterfly',
  lat_pulldown: 'lat-pulldown',
  cable_row: 'seated-cable-row',
  seated_cable_row: 'seated-cable-row',
  rope_triceps_pushdown: 'rope-pushdown',
  rope_overhead_triceps_extension: 'standing-dumbbell-triceps-extension',
  barbell_squat: 'barbell-squat',
  smith_machine_squat: 'barbell-squat',
  db_squat: 'dumbbell-squat',
  db_bench_press: 'dumbbell-bench-press',
  db_floor_press: 'dumbbell-bench-press',
  machine_chest_press: 'dumbbell-bench-press',
  standing_cable_chest_press: 'dumbbell-bench-press',
  db_incline_press: 'incline-dumbbell-press',
  cable_crossover: 'cable-crossover',
  low_cable_crossover: 'cable-crossover',
  db_calf_raise: 'dumbbell-calf-raise',
  stability_ball_crunch: 'crunches',
  bw_walking_lunge: 'dumbbell-lunge',
  pallof_press: 'side-plank',
  band_pallof_press: 'side-plank',
  cable_wood_chop: 'side-plank',
  barbell_bench_press: 'barbell-bench-press',
};

// Spanish labels for the muscle keys OpenReps uses.
const ES = {
  abdominals: 'Abdominales', abductors: 'Abductores', adductors: 'Aductores',
  biceps: 'Bíceps', calves: 'Pantorrillas', chest: 'Pecho', forearms: 'Antebrazos',
  glutes: 'Glúteos', hamstrings: 'Isquiotibiales', lats: 'Dorsales',
  'lower back': 'Zona lumbar', 'middle back': 'Espalda media', quadriceps: 'Cuádriceps',
  shoulders: 'Hombros', traps: 'Trapecios', triceps: 'Tríceps',
};

const srcPath = process.argv[2];
if (!srcPath) { console.error('usage: import-muscles.mjs <exercises.json>'); process.exit(1); }
const arr = JSON.parse(readFileSync(srcPath, 'utf8'));
const byId = {}; for (const e of arr) byId[e.id] = e;

const DATA = {};
const unknownMuscles = new Set();
for (const [vid, srcId] of Object.entries(MAP)) {
  const e = byId[srcId];
  if (!e) { console.error('MISSING OpenReps id for', vid, '->', srcId); process.exit(1); }
  const primary = (e.primaryMuscles || []).slice();
  const secondary = (e.secondaryMuscles || []).slice();
  [...primary, ...secondary].forEach(m => { if (!ES[m]) unknownMuscles.add(m); });
  DATA[vid] = { src: srcId, primary, secondary };
}
if (unknownMuscles.size) { console.error('muscle keys with no ES label:', [...unknownMuscles]); process.exit(1); }

const header = `// AUTO-DERIVED — do not edit by hand. Regenerate with scripts/import-muscles.mjs.
// Per-exercise muscle targeting derived from OpenReps (pinned ${SOURCE.commit.slice(0, 10)}),
// CC BY 4.0. English muscle data originates from free-exercise-db (public domain). Each entry
// records the OpenReps exemplar id it was derived from. Variants absent here have no faithful
// exemplar and intentionally show no muscle data.
`;
const body = `${header}
export const MUSCLE_SOURCE = ${JSON.stringify(SOURCE, null, 2)};

export const MUSCLE_ES = ${JSON.stringify(ES, null, 2)};

export const MUSCLE_DATA = ${JSON.stringify(DATA, null, 2)};

// Return Spanish-labelled { primary:[], secondary:[] } for a variant, or null when absent.
export function getMuscles(variantId) {
  const d = MUSCLE_DATA[variantId];
  if (!d) return null;
  const toEs = (list) => (list || []).map((m) => MUSCLE_ES[m] || m);
  return { primary: toEs(d.primary), secondary: toEs(d.secondary), src: d.src };
}
`;

const outPath = new URL('../src/training/muscles.mjs', import.meta.url);
writeFileSync(outPath, body);
console.log('wrote', outPath.pathname, '—', Object.keys(DATA).length, 'mapped variants');
