// src/training/sources.mjs
// FitCoach 2.2 — pinned EXERCISE MEDIA SOURCE CANDIDATES (spec 04 / reference 03).
//
// This is a development-time provenance map: for each canonical exercise/variant it
// records which free, rights-declared upstream asset is a CANDIDATE to become that
// variant's reviewed demonstration. It is NOT media and NOT approval:
//   • No bytes are vendored here; nothing is downloaded into the app by this file.
//   • rights review and technique/setup review BOTH start 'pending'. A named source,
//     a declared license, or a file merely existing upstream is explicitly NOT a
//     professional review (spec 04 "Asset approval workflow").
//   • A variant becomes selectable ONLY once media.mjs confirms a reviewed+licensed+
//     LOCAL asset plus approved guides — this map never flips contentStatus.
//
// Use it to: (1) drive an honest coverage report (candidates vs reviewed vs ready),
// (2) pin the exact upstream id/revision when a human later vendors and reviews an
// asset. Do not treat a 'candidate' as an available exercise.

export const ReviewState = Object.freeze({ PENDING: 'pending', REVIEWED: 'reviewed', REJECTED: 'rejected' });

// Upstream providers, with the rights POSTURE we must honor (not a clearance).
export const SOURCE_PROVIDERS = Object.freeze({
  openreps: Object.freeze({
    id: 'openreps',
    repository: 'https://github.com/murillowelsi/openreps',
    catalog: 'https://github.com/murillowelsi/openreps/blob/main/EXERCISES.md',
    pinnedRevision: null,                 // pin the exact commit when an asset is vendored+reviewed
    declaredMediaLicense: 'CC BY 4.0',    // declared by the repo; per-file rights still to verify
    mediaFormat: '3D animated WebP + PNG (transparent)',
    rightsPosture: 'declared CC BY 4.0; verify per-file rights + exact variant/geometry before use',
  }),
  laurent_wu: Object.freeze({
    id: 'laurent_wu',
    repository: 'https://github.com/laurentwu/open-exercises-dataset',
    filePattern: 'https://github.com/laurentwu/open-exercises-dataset/blob/main/media/<id>.webp',
    pinnedRevision: null,
    declaredMediaLicense: 'CC BY 4.0',
    mediaFormat: 'GIF/WebP where present (not all records animated)',
    rightsPosture: 'declared CC BY 4.0; light backdrop; verify per-file rights + frames before use',
  }),
  cdc_commons: Object.freeze({
    id: 'cdc_commons',
    repository: 'https://commons.wikimedia.org/wiki/Category:CDC_videos_about_physical_activity',
    pinnedRevision: null,
    declaredMediaLicense: 'file-specific public domain (verify per file)',
    mediaFormat: 'older demonstration footage',
    rightsPosture: 'public-domain ONLY where the specific file confirms it; credit in app',
  }),
});

// L assets whose WebP binary existence was verified upstream in the reference
// investigation (reference/03). Existence is NOT review — listed only to prioritize
// which candidates a human can vendor+review first.
export const L_BINARY_VERIFIED = Object.freeze(new Set([
  'treadmill-walking', 'elliptical', 'stationary-bike', 'suspension-row', 'band-row',
  'step-up', 'dumbbell-romanian-deadlift', 'ring-row', 'ring-push-up', 'suspension-push-up',
  'walking', 'wall-push-up', 'medicine-ball-chest-pass', 'band-pallof-press',
  'dumbbell-concentration-curl', 'dumbbell-farmers-walk', 'band-squat', 'kneeling-push-up',
  'stability-ball-crunch', 'band-shoulder-press', 'dumbbell-goblet-squat', 'cable-standing-row',
]));

// candidate(exerciseId, provider, upstreamId, note) — one CANDIDATE mapping. provider
// null = GAP (no suitable free animated candidate; needs original or rights-cleared footage).
function c(exerciseId, provider, upstreamId, note) {
  return Object.freeze({
    exerciseId,
    variantId: exerciseId,                // canonical variant == exerciseId in the current catalog
    provider: provider || null,
    upstreamAssetId: upstreamId || null,
    gap: !provider,
    lBinaryVerified: provider === 'laurent_wu' && L_BINARY_VERIFIED.has(upstreamId),
    rightsReview: ReviewState.PENDING,    // honest: nothing is cleared
    techniqueReview: ReviewState.PENDING, // honest: nothing is professionally reviewed
    note: note || '',
  });
}

// One row per canonical exercise. Sources from reference/03 (existing 32) + spec 04 (additions).
export const EXERCISE_SOURCE_CANDIDATES = Object.freeze([
  // ── existing 32 (reference/03 §1) ──
  c('bw_squat', 'openreps', 'bodyweight-squat', 'bodyweight only'),
  c('pushup', 'openreps', 'push-ups', 'standard floor push-up'),
  c('pushup_knees', 'laurent_wu', 'kneeling-push-up', 'knee-supported, not standard'),
  c('hip_hinge', null, null, 'GAP: unloaded standing hip hinge; never a loaded deadlift clip'),
  c('plank', 'openreps', 'plank', 'verify forearm vs high plank'),
  c('goblet_squat', 'laurent_wu', 'dumbbell-goblet-squat', 'dumbbell; kettlebell is a separate variant'),
  c('rdl_db', 'laurent_wu', 'dumbbell-romanian-deadlift', 'dumbbell, not barbell/stiff-leg'),
  c('db_press', 'openreps', 'dumbbell-shoulder-press', 'seated vs standing must be explicit'),
  c('db_row', 'openreps', 'one-arm-dumbbell-row', 'exact single-arm supported variant'),
  c('db_curl_supported', 'laurent_wu', 'dumbbell-concentration-curl', 'only if support posture matches'),
  c('lateral_raise', 'openreps', 'side-lateral-raise', 'standing/seated distinct'),
  c('farmer_carry', 'laurent_wu', 'dumbbell-farmers-walk', 'dumbbells, not kettlebell'),
  c('leg_press', 'openreps', 'leg-press', 'verify seated geometry; CDC seated-leg-press alt'),
  c('leg_extension', 'openreps', 'leg-extensions', 'verify roller/pivot/station'),
  c('machine_chest_press', 'openreps', 'machine-chest-press', 'confirm press mechanism/handles'),
  c('pec_deck', 'openreps', 'butterfly', 'forearm-pad vs handle version must match'),
  c('lat_pulldown', 'openreps', 'lat-pulldown', 'verify top pulley/seat/attachment'),
  c('cable_row', 'laurent_wu', 'cable-standing-row', 'STANDING — seated is a separate variant'),
  c('rope_triceps_pushdown', 'openreps', 'rope-pushdown', 'rope attachment, not bar'),
  c('cable_curl', 'openreps', 'cable-curl', 'straight bar vs rope distinct'),
  c('pallof_press', 'openreps', 'pallof-press', 'cable variant; band is separate'),
  c('inverted_row', 'openreps', 'inverted-row', 'fixed bar/Smith; rings & straps separate'),
  c('barbell_squat', 'openreps', 'barbell-squat', 'free bar; Smith is separate; supervision retained'),
  c('walk_easy', 'laurent_wu', 'walking', 'walking, no machine'),
  c('march_in_place', null, null, 'GAP: original simple march loop; floor-exempt'),
  c('step_ups', 'laurent_wu', 'step-up', 'unloaded step; verify box geometry'),
  c('treadmill_walk', 'laurent_wu', 'treadmill-walking', 'motor treadmill flat; no implied incline'),
  c('treadmill_curved_walk', null, null, 'GAP: non-motor curved belt specific'),
  c('cycle_recumbent', null, null, 'GAP: recumbent apparatus, not upright cycle'),
  c('cycle_spin', 'laurent_wu', 'stationary-bike', 'upright indoor cycle; verify fixed/geometry/braking'),
  c('cycle_fan', null, null, 'GAP animated; RepDB air-bike still only; distinguish air-bike from fan cycle'),
  c('elliptical_cardio', 'laurent_wu', 'elliptical', 'verify pedals/handle path/setup'),

  // ── 2.2 additions (spec 04 §proposed inventory) ──
  c('wall_push_up', 'laurent_wu', 'wall-push-up', 'wall support; not floor knee push-up'),
  c('incline_push_up', 'openreps', 'incline-push-up', 'verified stable support'),
  c('dead_bug', 'openreps', 'dead-bug', 'floor'),
  c('bird_dog', 'openreps', 'bird-dog', 'floor'),
  c('glute_bridge', 'openreps', 'glute-bridge', 'floor'),
  c('side_plank', 'openreps', 'side-plank', 'exact supported/full variant'),
  c('ankle_circles', 'openreps', 'ankle-circles', 'mobility, no load'),
  c('bw_walking_lunge', 'openreps', 'bodyweight-walking-lunge', 'clear space, appropriate level'),
  c('db_bench_press', 'openreps', 'dumbbell-bench-press', 'flat bench + dumbbells'),
  c('db_incline_press', 'openreps', 'incline-dumbbell-press', 'verified adjustable bench'),
  c('chest_supported_db_row', 'openreps', 'chest-supported-dumbbell-row', 'bench + dumbbells'),
  c('db_hammer_curl', 'openreps', 'hammer-curl', 'neutral grip vs standard'),
  c('db_squat', 'openreps', 'dumbbell-squat', 'side-held vs goblet separate'),
  c('db_calf_raise', 'openreps', 'dumbbell-calf-raise', 'observed support/clearance'),
  c('db_floor_press', 'openreps', 'dumbbell-floor-press', 'floor + dumbbells'),
  c('seated_cable_row', 'openreps', 'seated-cable-row', 'seat/foot support; not standing row'),
  c('standing_cable_chest_press', 'openreps', 'standing-cable-chest-press', 'dual handles, verified setup'),
  c('cable_crossover', 'openreps', 'cable-crossover', 'exact pulley height/handles'),
  c('low_cable_crossover', 'openreps', 'low-cable-crossover', 'separate low setup'),
  c('face_pull', 'openreps', 'face-pull', 'verified rope/height'),
  c('rope_overhead_triceps_extension', 'openreps', 'rope-overhead-triceps-extension', 'exact pulley/rope'),
  c('cable_hammer_curl', 'openreps', 'cable-hammer-curl', 'rope attachment'),
  c('cable_wood_chop', 'openreps', 'cable-wood-chop', 'exact position/attachment'),
  c('band_row', 'laurent_wu', 'band-row', 'safe anchor/undamaged band'),
  c('band_squat', 'laurent_wu', 'band-squat', 'exact band placement'),
  c('band_shoulder_press', 'laurent_wu', 'band-shoulder-press', 'exact band placement'),
  c('band_pallof_press', 'laurent_wu', 'band-pallof-press', 'distinct band variant + anchor'),
  c('ring_row', 'laurent_wu', 'ring-row', 'rings/anchor, not suspension straps'),
  c('suspension_row', 'laurent_wu', 'suspension-row', 'rated secure suspension anchor'),
  c('stability_ball_crunch', 'laurent_wu', 'stability-ball-crunch', 'stable space, exact ball variant'),
  c('smith_machine_squat', 'openreps', 'smith-machine-squat', 'separate free-bar; supervised'),
  c('barbell_bench_press', 'openreps', 'barbell-bench-press', 'verified station/safeties/supervision'),
]);

const BY_ID = new Map(EXERCISE_SOURCE_CANDIDATES.map(r => [r.exerciseId, r]));
export function candidateFor(exerciseId) { return BY_ID.get(exerciseId) || null; }

/**
 * Honest coverage report over a catalog. Counts are deliberately separated so no
 * single number can be read as "ready": a candidate mapping is not a reviewed asset,
 * and a reviewed asset is not a shipped one. `reviewedReady` is driven by the media
 * manifest (approved+licensed+local), NOT by this candidate map.
 */
export function coverageReport(exercises, mediaManifestIndex) {
  const total = exercises.length;
  let withCandidate = 0, gaps = 0, lVerified = 0;
  for (const ex of exercises) {
    const cand = BY_ID.get(ex.exerciseId);
    if (cand && cand.provider) { withCandidate++; if (cand.lBinaryVerified) lVerified++; }
    else gaps++;
  }
  // reviewedReady: variants the media manifest marks content-active (approved media + guides).
  let reviewedReady = 0;
  if (mediaManifestIndex && mediaManifestIndex.mediaByVariant) {
    for (const ex of exercises) {
      const m = mediaManifestIndex.mediaByVariant.get(ex.variantId);
      if (m && m.length) reviewedReady++;
    }
  }
  return Object.freeze({
    totalDefinitions: total,
    knownCandidates: withCandidate,
    gaps,
    lBinaryVerifiedCandidates: lVerified,
    reviewedReady,                         // 0 until a human vendors+reviews real local media
    rightsCleared: 0,                      // 0 until per-file rights are verified by a human
  });
}
