// src/training/catalog.mjs
// FitCoach 2.1 — canonical, data-driven training catalog.
//
// Design rules (contract §5, §6, §13):
//  - Identity is by STABLE id, never by fuzzy label. variantId distinguishes
//    variants; revision tracks content changes.
//  - Equipment eligibility is an explicit expression: allOf of anyOf-groups. A
//    group is satisfied when the active equipment set provides ANY capability in
//    it; the exercise is eligible only when ALL groups are satisfied. Shared units
//    (kg) never imply identity, and "bodyweight" never satisfies a machine group.
//  - No exercise is "active" (selectable for a real session) until it has reviewed,
//    licensed, LOCAL media + setup/technique guides. Everything here ships
//    `contentStatus:'pending'` — honestly not yet verified. The planner may include
//    pending content only under an explicit dev policy, never in a release build.
//  - Nothing here encodes a user's body, loads, medical data, or a prescription.

export const Capability = Object.freeze({
  // free weights / bars
  DUMBBELL: 'dumbbell', KETTLEBELL: 'kettlebell', BARBELL: 'barbell',
  FIXED_BAR: 'fixed_bar',            // rack j-hooks / wall-mounted pull-up bar
  SMITH_BAR: 'smith_bar',
  PULLUP_BAR: 'pullup_bar', RINGS: 'rings', SUSPENSION_ANCHOR: 'suspension_anchor',
  BENCH_FLAT: 'bench_flat', BENCH_ADJUSTABLE: 'bench_adjustable',
  // cable / selectorized machines
  CABLE: 'cable',
  LEG_PRESS_MACHINE: 'leg_press_machine', LEG_EXTENSION_MACHINE: 'leg_extension_machine',
  CHEST_PRESS_MACHINE: 'chest_press_machine', PEC_DECK_MACHINE: 'pec_deck_machine',
  LAT_PULLDOWN_MACHINE: 'lat_pulldown_machine', SEATED_ROW_MACHINE: 'seated_row_machine',
  // cardio
  TREADMILL_MOTOR: 'treadmill_motor', TREADMILL_CURVED: 'treadmill_curved',
  BIKE_RECUMBENT: 'bike_recumbent', BIKE_SPIN: 'bike_spin', BIKE_FAN: 'bike_fan',
  ELLIPTICAL: 'elliptical',
  // accessories / misc
  BAND: 'band', MED_BALL: 'med_ball', STABILITY_BALL: 'stability_ball',
  STEP_BOX: 'step_box', MAT: 'mat', PUNCHING_BAG: 'punching_bag',
  // cable accessories (accessory capabilities, attached to a cable instance)
  CABLE_ROPE: 'cable_rope', CABLE_HANDLE: 'cable_handle', CABLE_STRAIGHT_BAR: 'cable_straight_bar',
});

// "bodyweight" is implicit (the user's own body + floor) and is NEVER stored as an
// equipment capability — so it can never accidentally satisfy a machine requirement.
export const BODYWEIGHT = 'bodyweight';

export const Pattern = Object.freeze({
  SQUAT: 'squat', HINGE: 'hinge', PUSH: 'push', PULL: 'pull',
  CORE: 'core', CARRY: 'carry', CONDITIONING: 'conditioning', ARMS: 'arms',
});

export const MovementType = Object.freeze({
  REPS: 'reps', TIMED: 'timed', CARDIO: 'cardio', ISOMETRIC: 'isometric',
});

export const Modality = Object.freeze({
  STRENGTH: 'strength', CALISTHENICS: 'calisthenics', CARDIO: 'cardio', MOBILITY: 'mobility',
});

export const Experience = Object.freeze({ NEW: 'new', LEARNING: 'learning', FAMILIAR: 'familiar' });

export const ContentStatus = Object.freeze({ ACTIVE: 'active', PENDING: 'pending', INACTIVE: 'inactive' });

// ─────────────────────────── Equipment types ───────────────────────────
// Families mirror the 17-photo inventory (contract §3). `capabilities` is what the
// type CAN provide; a real instance confirms a subset (capabilitiesConfirmed).

export const EQUIPMENT_TYPES = Object.freeze([
  { id: 'treadmill_motor', family: 'cardio', labels: { es: 'Caminadora eléctrica', en: 'Motorized treadmill' }, capabilities: [Capability.TREADMILL_MOTOR], accessoryTypes: [] },
  { id: 'treadmill_curved', family: 'cardio', labels: { es: 'Caminadora curva', en: 'Curved treadmill' }, capabilities: [Capability.TREADMILL_CURVED], accessoryTypes: [] },
  { id: 'recumbent_bike', family: 'cardio', labels: { es: 'Bicicleta reclinada', en: 'Recumbent bike' }, capabilities: [Capability.BIKE_RECUMBENT], accessoryTypes: [] },
  { id: 'spin_bike', family: 'cardio', labels: { es: 'Bicicleta spinning', en: 'Spin bike' }, capabilities: [Capability.BIKE_SPIN], accessoryTypes: [] },
  { id: 'fan_bike', family: 'cardio', labels: { es: 'Bicicleta de aire', en: 'Fan bike' }, capabilities: [Capability.BIKE_FAN], accessoryTypes: [] },
  { id: 'elliptical', family: 'cardio', labels: { es: 'Elíptica', en: 'Elliptical' }, capabilities: [Capability.ELLIPTICAL], accessoryTypes: [] },
  { id: 'leg_press_seated', family: 'machine', labels: { es: 'Prensa de piernas sentada', en: 'Seated leg press' }, capabilities: [Capability.LEG_PRESS_MACHINE], accessoryTypes: [] },
  { id: 'multigym', family: 'machine', labels: { es: 'Multiestación', en: 'Multi-gym station' }, capabilities: [Capability.CHEST_PRESS_MACHINE, Capability.PEC_DECK_MACHINE, Capability.LEG_EXTENSION_MACHINE, Capability.SEATED_ROW_MACHINE], accessoryTypes: [] },
  { id: 'functional_trainer', family: 'cable', labels: { es: 'Estación de poleas', en: 'Functional trainer' }, capabilities: [Capability.CABLE], accessoryTypes: [Capability.CABLE_ROPE, Capability.CABLE_HANDLE, Capability.CABLE_STRAIGHT_BAR] },
  { id: 'smith', family: 'barbell', labels: { es: 'Máquina Smith', en: 'Smith machine' }, capabilities: [Capability.SMITH_BAR], accessoryTypes: [] },
  { id: 'squat_rack', family: 'barbell', labels: { es: 'Rack de sentadilla', en: 'Squat rack' }, capabilities: [Capability.BARBELL, Capability.FIXED_BAR], accessoryTypes: [] },
  { id: 'bench_press_station', family: 'barbell', labels: { es: 'Banco de press', en: 'Bench press station' }, capabilities: [Capability.BARBELL, Capability.BENCH_FLAT], accessoryTypes: [] },
  { id: 'dumbbells', family: 'free_weight', labels: { es: 'Mancuernas', en: 'Dumbbells' }, capabilities: [Capability.DUMBBELL], accessoryTypes: [] },
  { id: 'adjustable_bench', family: 'free_weight', labels: { es: 'Banco ajustable', en: 'Adjustable bench' }, capabilities: [Capability.BENCH_ADJUSTABLE, Capability.BENCH_FLAT], accessoryTypes: [] },
  { id: 'pullup_bar', family: 'calisthenics', labels: { es: 'Barra de dominadas', en: 'Pull-up bar' }, capabilities: [Capability.PULLUP_BAR, Capability.FIXED_BAR], accessoryTypes: [] },
  { id: 'rings', family: 'calisthenics', labels: { es: 'Anillas', en: 'Rings' }, capabilities: [Capability.RINGS, Capability.SUSPENSION_ANCHOR], accessoryTypes: [] },
  { id: 'suspension_trainer', family: 'calisthenics', labels: { es: 'Entrenador de suspensión', en: 'Suspension trainer' }, capabilities: [Capability.SUSPENSION_ANCHOR], accessoryTypes: [] },
  { id: 'punching_bag', family: 'conditioning', labels: { es: 'Saco', en: 'Punching bag' }, capabilities: [Capability.PUNCHING_BAG], accessoryTypes: [] },
  { id: 'stability_ball', family: 'accessory', labels: { es: 'Balón de estabilidad', en: 'Stability ball' }, capabilities: [Capability.STABILITY_BALL], accessoryTypes: [] },
  { id: 'medicine_ball', family: 'accessory', labels: { es: 'Balón medicinal', en: 'Medicine ball' }, capabilities: [Capability.MED_BALL], accessoryTypes: [] },
  { id: 'bands', family: 'accessory', labels: { es: 'Bandas', en: 'Bands' }, capabilities: [Capability.BAND], accessoryTypes: [] },
  { id: 'step_box', family: 'accessory', labels: { es: 'Step / caja', en: 'Step / box' }, capabilities: [Capability.STEP_BOX], accessoryTypes: [] },
  { id: 'mat', family: 'accessory', labels: { es: 'Colchoneta', en: 'Mat' }, capabilities: [Capability.MAT], accessoryTypes: [] },
]);

const ET_BY_ID = new Map(EQUIPMENT_TYPES.map(t => [t.id, t]));
export function getEquipmentType(id) { return ET_BY_ID.get(id) || null; }

// helper to build an eligibility group (satisfied by ANY of these capabilities)
const any = (...caps) => ({ anyOf: caps });

// ─────────────────────────── Exercises ───────────────────────────
// eligibility.allOf: every group must be satisfied by the active capability set.
// An empty allOf means "floor only" (pure bodyweight) — always eligible.
// movementType cardio marks the cardio block the planner must include every day.

export const EXERCISES = Object.freeze([
  // — Calisthenics / floor (no equipment) —
  ex('bw_squat', 'Sentadilla con peso corporal', 'Bodyweight squat', Pattern.SQUAT, MovementType.REPS, Modality.CALISTHENICS, []),
  ex('pushup', 'Flexión', 'Push-up', Pattern.PUSH, MovementType.REPS, Modality.CALISTHENICS, []),
  ex('pushup_knees', 'Flexión en rodillas', 'Knee push-up', Pattern.PUSH, MovementType.REPS, Modality.CALISTHENICS, [], { variantOf: 'pushup', minExperience: Experience.NEW }),
  ex('hip_hinge', 'Bisagra de cadera', 'Hip hinge', Pattern.HINGE, MovementType.REPS, Modality.CALISTHENICS, []),
  ex('plank', 'Plancha', 'Plank', Pattern.CORE, MovementType.ISOMETRIC, Modality.CALISTHENICS, []),
  // — Dumbbell / kettlebell —
  ex('goblet_squat', 'Sentadilla goblet', 'Goblet squat', Pattern.SQUAT, MovementType.REPS, Modality.STRENGTH, [any(Capability.DUMBBELL, Capability.KETTLEBELL)]),
  ex('rdl_db', 'Peso muerto rumano con mancuernas', 'Dumbbell RDL', Pattern.HINGE, MovementType.REPS, Modality.STRENGTH, [any(Capability.DUMBBELL)]),
  ex('db_press', 'Press de hombros con mancuernas', 'Dumbbell shoulder press', Pattern.PUSH, MovementType.REPS, Modality.STRENGTH, [any(Capability.DUMBBELL)]),
  ex('db_row', 'Remo con mancuerna', 'Dumbbell row', Pattern.PULL, MovementType.REPS, Modality.STRENGTH, [any(Capability.DUMBBELL)], { laterality: 'unilateral' }),
  ex('db_curl_supported', 'Curl con mancuerna apoyado', 'Supported dumbbell curl', Pattern.ARMS, MovementType.REPS, Modality.STRENGTH, [any(Capability.DUMBBELL)]),
  ex('lateral_raise', 'Elevación lateral', 'Lateral raise', Pattern.PUSH, MovementType.REPS, Modality.STRENGTH, [any(Capability.DUMBBELL)]),
  ex('farmer_carry', 'Caminata del granjero', 'Farmer carry', Pattern.CARRY, MovementType.TIMED, Modality.STRENGTH, [any(Capability.DUMBBELL, Capability.KETTLEBELL)]),
  // — Machines —
  ex('leg_press', 'Prensa de piernas', 'Leg press', Pattern.SQUAT, MovementType.REPS, Modality.STRENGTH, [any(Capability.LEG_PRESS_MACHINE)]),
  ex('leg_extension', 'Extensión de rodilla', 'Leg extension', Pattern.SQUAT, MovementType.REPS, Modality.STRENGTH, [any(Capability.LEG_EXTENSION_MACHINE)]),
  ex('machine_chest_press', 'Press de pecho en máquina', 'Machine chest press', Pattern.PUSH, MovementType.REPS, Modality.STRENGTH, [any(Capability.CHEST_PRESS_MACHINE)]),
  ex('pec_deck', 'Pec deck', 'Pec deck', Pattern.PUSH, MovementType.REPS, Modality.STRENGTH, [any(Capability.PEC_DECK_MACHINE)]),
  ex('lat_pulldown', 'Jalón al pecho', 'Lat pulldown', Pattern.PULL, MovementType.REPS, Modality.STRENGTH, [any(Capability.LAT_PULLDOWN_MACHINE)]),
  // — Cable (requires the cable AND an appropriate attachment: allOf of two groups) —
  ex('cable_row', 'Remo en polea de pie', 'Standing cable row', Pattern.PULL, MovementType.REPS, Modality.STRENGTH, [any(Capability.CABLE), any(Capability.CABLE_HANDLE, Capability.CABLE_STRAIGHT_BAR)]),
  ex('rope_triceps_pushdown', 'Extensión de tríceps con cuerda', 'Rope triceps pushdown', Pattern.ARMS, MovementType.REPS, Modality.STRENGTH, [any(Capability.CABLE), any(Capability.CABLE_ROPE)]),
  ex('cable_curl', 'Curl en polea', 'Cable curl', Pattern.ARMS, MovementType.REPS, Modality.STRENGTH, [any(Capability.CABLE), any(Capability.CABLE_HANDLE, Capability.CABLE_STRAIGHT_BAR)]),
  // Pallof: the cable variant. The band variant is a DISTINCT exercise (band_pallof_press)
  // with its own setup/anchor and media — ref/03 forbids collapsing cable and band Pallof.
  ex('pallof_press', 'Press Pallof en polea', 'Cable Pallof press', Pattern.CORE, MovementType.REPS, Modality.STRENGTH, [any(Capability.CABLE), any(Capability.CABLE_HANDLE)], { laterality: 'unilateral' }),
  // — Pull requiring a bar/anchor AND supports (allOf): inverted row —
  //   bodyweight alone must NOT enable this (the F2 bug). It needs a secure bar/anchor.
  // Inverted row on a FIXED BAR or Smith bar. Ring and suspension rows are DISTINCT
  // variants (ring_row, suspension_row) — ref/03 forbids reusing one asset across
  // fixed-bar, ring and strap setups.
  ex('inverted_row', 'Remo invertido en barra', 'Bar inverted row', Pattern.PULL, MovementType.REPS, Modality.CALISTHENICS, [any(Capability.FIXED_BAR, Capability.SMITH_BAR)]),
  // — Barbell / Smith (supervision-gated) —
  // Free-bar squat ONLY. The Smith-machine squat is a separate supervised variant
  // (smith_machine_squat) — ref/03 forbids collapsing free bar and Smith.
  ex('barbell_squat', 'Sentadilla con barra libre', 'Free-bar back squat', Pattern.SQUAT, MovementType.REPS, Modality.STRENGTH, [any(Capability.BARBELL)], { supervisionRequired: true, minExperience: Experience.FAMILIAR }),
  // ═══════════ 2.2 catalog expansion (spec 04 / ref 03): exact-variant additions ═══════════
  // Every entry below is a DISTINCT canonical definition, not an alias. All remain
  // contentStatus PENDING (no shipped reviewed media). Equipment requirements are exact;
  // an unavailable capability simply excludes the exercise from a session.
  // — Calisthenics / floor / mobility —
  ex('wall_push_up', 'Flexión en pared', 'Wall push-up', Pattern.PUSH, MovementType.REPS, Modality.CALISTHENICS, [], { variantOf: 'pushup', minExperience: Experience.NEW }),
  ex('incline_push_up', 'Flexión inclinada', 'Incline push-up', Pattern.PUSH, MovementType.REPS, Modality.CALISTHENICS, [any(Capability.BENCH_FLAT, Capability.BENCH_ADJUSTABLE, Capability.STEP_BOX)], { variantOf: 'pushup' }),
  ex('dead_bug', 'Dead bug', 'Dead bug', Pattern.CORE, MovementType.REPS, Modality.CALISTHENICS, []),
  ex('bird_dog', 'Bird dog', 'Bird dog', Pattern.CORE, MovementType.REPS, Modality.CALISTHENICS, []),
  ex('glute_bridge', 'Puente de glúteos', 'Glute bridge', Pattern.HINGE, MovementType.REPS, Modality.CALISTHENICS, []),
  ex('side_plank', 'Plancha lateral', 'Side plank', Pattern.CORE, MovementType.ISOMETRIC, Modality.CALISTHENICS, [], { laterality: 'unilateral' }),
  ex('ankle_circles', 'Círculos de tobillo', 'Ankle circles', Pattern.CORE, MovementType.TIMED, Modality.MOBILITY, []),
  ex('bw_walking_lunge', 'Zancada caminando', 'Bodyweight walking lunge', Pattern.SQUAT, MovementType.REPS, Modality.CALISTHENICS, [], { laterality: 'unilateral' }),
  // — Dumbbell + bench —
  ex('db_bench_press', 'Press de banca con mancuernas', 'Dumbbell bench press', Pattern.PUSH, MovementType.REPS, Modality.STRENGTH, [any(Capability.DUMBBELL), any(Capability.BENCH_FLAT, Capability.BENCH_ADJUSTABLE)]),
  ex('db_incline_press', 'Press inclinado con mancuernas', 'Dumbbell incline press', Pattern.PUSH, MovementType.REPS, Modality.STRENGTH, [any(Capability.DUMBBELL), any(Capability.BENCH_ADJUSTABLE)]),
  ex('chest_supported_db_row', 'Remo con pecho apoyado', 'Chest-supported dumbbell row', Pattern.PULL, MovementType.REPS, Modality.STRENGTH, [any(Capability.DUMBBELL), any(Capability.BENCH_ADJUSTABLE)]),
  ex('db_hammer_curl', 'Curl martillo con mancuernas', 'Dumbbell hammer curl', Pattern.ARMS, MovementType.REPS, Modality.STRENGTH, [any(Capability.DUMBBELL)]),
  ex('db_squat', 'Sentadilla con mancuernas', 'Dumbbell squat', Pattern.SQUAT, MovementType.REPS, Modality.STRENGTH, [any(Capability.DUMBBELL)]),
  ex('db_calf_raise', 'Elevación de pantorrilla con mancuernas', 'Dumbbell calf raise', Pattern.SQUAT, MovementType.REPS, Modality.STRENGTH, [any(Capability.DUMBBELL)]),
  ex('db_floor_press', 'Press en el suelo con mancuernas', 'Dumbbell floor press', Pattern.PUSH, MovementType.REPS, Modality.STRENGTH, [any(Capability.DUMBBELL)]),
  // — Cable (exact attachment; dual-pulley station) —
  ex('seated_cable_row', 'Remo sentado en máquina', 'Seated cable row', Pattern.PULL, MovementType.REPS, Modality.STRENGTH, [any(Capability.SEATED_ROW_MACHINE)]),
  ex('standing_cable_chest_press', 'Press de pecho en polea de pie', 'Standing cable chest press', Pattern.PUSH, MovementType.REPS, Modality.STRENGTH, [any(Capability.CABLE), any(Capability.CABLE_HANDLE)]),
  ex('cable_crossover', 'Cruce de poleas alto', 'Cable crossover', Pattern.PUSH, MovementType.REPS, Modality.STRENGTH, [any(Capability.CABLE), any(Capability.CABLE_HANDLE)]),
  ex('low_cable_crossover', 'Cruce de poleas bajo', 'Low cable crossover', Pattern.PUSH, MovementType.REPS, Modality.STRENGTH, [any(Capability.CABLE), any(Capability.CABLE_HANDLE)]),
  ex('face_pull', 'Face pull', 'Face pull', Pattern.PULL, MovementType.REPS, Modality.STRENGTH, [any(Capability.CABLE), any(Capability.CABLE_ROPE)]),
  ex('rope_overhead_triceps_extension', 'Extensión de tríceps sobre la cabeza con cuerda', 'Rope overhead triceps extension', Pattern.ARMS, MovementType.REPS, Modality.STRENGTH, [any(Capability.CABLE), any(Capability.CABLE_ROPE)]),
  ex('cable_hammer_curl', 'Curl martillo en polea', 'Cable hammer curl', Pattern.ARMS, MovementType.REPS, Modality.STRENGTH, [any(Capability.CABLE), any(Capability.CABLE_ROPE)]),
  ex('cable_wood_chop', 'Leñador en polea', 'Cable wood chop', Pattern.CORE, MovementType.REPS, Modality.STRENGTH, [any(Capability.CABLE), any(Capability.CABLE_HANDLE)], { laterality: 'unilateral' }),
  // — Resistance bands (confirmed anchor) —
  ex('band_row', 'Remo con banda', 'Band row', Pattern.PULL, MovementType.REPS, Modality.STRENGTH, [any(Capability.BAND)]),
  ex('band_squat', 'Sentadilla con banda', 'Band squat', Pattern.SQUAT, MovementType.REPS, Modality.STRENGTH, [any(Capability.BAND)]),
  ex('band_shoulder_press', 'Press de hombros con banda', 'Band shoulder press', Pattern.PUSH, MovementType.REPS, Modality.STRENGTH, [any(Capability.BAND)]),
  ex('band_pallof_press', 'Press Pallof con banda', 'Band Pallof press', Pattern.CORE, MovementType.REPS, Modality.STRENGTH, [any(Capability.BAND)], { laterality: 'unilateral' }),
  // — Rings / suspension (distinct from fixed-bar inverted row) —
  ex('ring_row', 'Remo en anillas', 'Ring row', Pattern.PULL, MovementType.REPS, Modality.CALISTHENICS, [any(Capability.RINGS)]),
  ex('suspension_row', 'Remo en suspensión', 'Suspension row', Pattern.PULL, MovementType.REPS, Modality.CALISTHENICS, [any(Capability.SUSPENSION_ANCHOR)]),
  // — Stability ball —
  ex('stability_ball_crunch', 'Abdominal en balón', 'Stability-ball crunch', Pattern.CORE, MovementType.REPS, Modality.STRENGTH, [any(Capability.STABILITY_BALL)]),
  // — Supervised free/Smith (gated; distinct from their counterparts) —
  ex('smith_machine_squat', 'Sentadilla en máquina Smith', 'Smith machine squat', Pattern.SQUAT, MovementType.REPS, Modality.STRENGTH, [any(Capability.SMITH_BAR)], { supervisionRequired: true, minExperience: Experience.FAMILIAR }),
  ex('barbell_bench_press', 'Press de banca con barra', 'Barbell bench press', Pattern.PUSH, MovementType.REPS, Modality.STRENGTH, [any(Capability.BARBELL), any(Capability.BENCH_FLAT)], { supervisionRequired: true, minExperience: Experience.FAMILIAR }),

  // — Cardio (one of these satisfies the daily cardio requirement; §14) —
  ex('walk_easy', 'Caminata suave', 'Easy walk', Pattern.CONDITIONING, MovementType.CARDIO, Modality.CARDIO, []),
  ex('march_in_place', 'Marcha en el lugar', 'March in place', Pattern.CONDITIONING, MovementType.CARDIO, Modality.CARDIO, []),
  ex('step_ups', 'Subidas al step', 'Step-ups', Pattern.CONDITIONING, MovementType.CARDIO, Modality.CARDIO, [any(Capability.STEP_BOX)]),
  ex('treadmill_walk', 'Caminata en caminadora', 'Treadmill walk', Pattern.CONDITIONING, MovementType.CARDIO, Modality.CARDIO, [any(Capability.TREADMILL_MOTOR)]),
  ex('treadmill_curved_walk', 'Marcha en caminadora curva', 'Curved-treadmill walk', Pattern.CONDITIONING, MovementType.CARDIO, Modality.CARDIO, [any(Capability.TREADMILL_CURVED)], { minExperience: Experience.FAMILIAR }),
  ex('cycle_recumbent', 'Pedaleo reclinado', 'Recumbent cycling', Pattern.CONDITIONING, MovementType.CARDIO, Modality.CARDIO, [any(Capability.BIKE_RECUMBENT)]),
  ex('cycle_spin', 'Pedaleo spinning', 'Spin cycling', Pattern.CONDITIONING, MovementType.CARDIO, Modality.CARDIO, [any(Capability.BIKE_SPIN)]),
  ex('cycle_fan', 'Pedaleo en bici de aire', 'Fan-bike cycling', Pattern.CONDITIONING, MovementType.CARDIO, Modality.CARDIO, [any(Capability.BIKE_FAN)]),
  ex('elliptical_cardio', 'Elíptica', 'Elliptical', Pattern.CONDITIONING, MovementType.CARDIO, Modality.CARDIO, [any(Capability.ELLIPTICAL)]),
]);

const EX_BY_ID = new Map(EXERCISES.map(e => [e.exerciseId, e]));
export function getExercise(id) { return EX_BY_ID.get(id) || null; }

// Floor movements: universally-known, trivially-safe low-impact movements (a march
// in place, an easy walk) that need no licensed media or biomechanical review. They
// are exempt from the content-readiness gate the way they are already exempt from the
// equipment gate, so a safe baseline session (warmup/cardio/cooldown) is always
// programmable even before reviewed exercise media exists. NOT an exemption for any
// loaded, skilled, or supervised movement — those stay gated.
export const FLOOR_EXERCISE_IDS = Object.freeze(new Set(['march_in_place', 'walk_easy']));
export function isFloorExercise(id) { return FLOOR_EXERCISE_IDS.has(id); }

export function isCardio(exerciseOrId) {
  const e = typeof exerciseOrId === 'string' ? getExercise(exerciseOrId) : exerciseOrId;
  return !!e && e.movementType === MovementType.CARDIO;
}

/** Catalog revision tag — bump when the catalog changes so caches invalidate. */
export const CATALOG_REVISION = '2.2.0-c3';

// ─────────────────────────── factory ───────────────────────────
function ex(id, es, en, pattern, movementType, modality, eligibilityGroups, opts = {}) {
  return Object.freeze({
    exerciseId: id,
    variantId: opts.variantId || id,
    variantOf: opts.variantOf || null,
    revision: 1,
    labels: { es, en },
    pattern,
    movementType,
    modality,
    laterality: opts.laterality || 'bilateral',
    // explicit allOf/anyOf expression; empty ⇒ floor/bodyweight only
    eligibility: Object.freeze({ allOf: Object.freeze((eligibilityGroups || []).map(g => Object.freeze({ anyOf: Object.freeze([...g.anyOf]) }))) }),
    minExperience: opts.minExperience || Experience.NEW,
    supervisionRequired: !!opts.supervisionRequired,
    restrictions: Object.freeze(opts.restrictions || []),
    // Content is NOT ready until reviewed local media + both guides exist (G3).
    mediaId: null,
    setupGuideId: null,
    movementGuideId: null,
    contentStatus: ContentStatus.PENDING,
    substitutionsPattern: pattern,   // substitute within the same movement pattern
  });
}
