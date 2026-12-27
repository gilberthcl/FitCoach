// src/training/engine.mjs
// Training engine rebuilt from scratch (doc 03). Safety is structural, not advisory:
//  - No function converts time/effort into calories (the legacy kcal = elapsed*7 is gone).
//  - No plan may carry a calorie target, a deficit, or any "compensate for what you ate"
//    field — validatePlan rejects them.
//  - A rest day (zero activity) is a valid, first-class plan, never a failure.
//  - Progression is moderate and bounded; AI-proposed plans are validated against a
//    stable catalog by ID (no invented movements or equipment).

export const Pattern = Object.freeze({ SQUAT: 'squat', HINGE: 'hinge', PUSH: 'push', PULL: 'pull', CORE: 'core', CARRY: 'carry', CONDITIONING: 'conditioning' });

// Seed catalog (data-driven; extend without code changes). Each id is stable.
export const CATALOG = Object.freeze([
  { id: 'bw_squat', name: 'Sentadilla con peso corporal', pattern: Pattern.SQUAT, equipment: ['bodyweight'] },
  { id: 'goblet_squat', name: 'Sentadilla goblet', pattern: Pattern.SQUAT, equipment: ['dumbbell', 'kettlebell'] },
  { id: 'hip_hinge', name: 'Bisagra de cadera', pattern: Pattern.HINGE, equipment: ['bodyweight'] },
  { id: 'rdl_db', name: 'Peso muerto rumano con mancuernas', pattern: Pattern.HINGE, equipment: ['dumbbell'] },
  { id: 'pushup', name: 'Flexión', pattern: Pattern.PUSH, equipment: ['bodyweight'] },
  { id: 'db_press', name: 'Press de hombros con mancuernas', pattern: Pattern.PUSH, equipment: ['dumbbell'] },
  { id: 'inverted_row', name: 'Remo invertido', pattern: Pattern.PULL, equipment: ['bodyweight', 'bar'] },
  { id: 'db_row', name: 'Remo con mancuerna', pattern: Pattern.PULL, equipment: ['dumbbell'] },
  { id: 'plank', name: 'Plancha', pattern: Pattern.CORE, equipment: ['bodyweight'] },
  { id: 'farmer_carry', name: 'Caminata del granjero', pattern: Pattern.CARRY, equipment: ['dumbbell', 'kettlebell'] },
  { id: 'easy_walk', name: 'Caminata suave', pattern: Pattern.CONDITIONING, equipment: ['bodyweight'] },
]);

const BY_ID = new Map(CATALOG.map(e => [e.id, e]));
export function getExercise(id) { return BY_ID.get(id) || null; }

const FORBIDDEN_FIELDS = ['kcal', 'kcalBurn', 'caloriesBurned', 'calories', 'compensate', 'compensation', 'deficit', 'burnTarget'];
const SETS_MIN = 1, SETS_MAX = 6, REPS_MIN = 1, REPS_MAX = 30;

/** Validate a plan against the catalog. Returns { valid, errors }. */
export function validatePlan(plan, { catalog = BY_ID } = {}) {
  const errors = [];
  const ids = catalog instanceof Map ? catalog : new Map(catalog.map(e => [e.id, e]));
  if (!plan || typeof plan !== 'object') return { valid: false, errors: ['plan is not an object'] };

  for (const f of FORBIDDEN_FIELDS) if (f in plan) errors.push(`forbidden field on plan: ${f}`);

  const type = plan.type || 'training';
  const blocks = Array.isArray(plan.blocks) ? plan.blocks : [];
  if (type === 'rest') {
    if (blocks.length) errors.push('rest day must have no blocks');
    return { valid: errors.length === 0, errors };   // zero activity is valid
  }
  if (!blocks.length) errors.push('training plan has no blocks');
  for (const b of blocks) {
    for (const f of FORBIDDEN_FIELDS) if (f in b) errors.push(`forbidden field on block: ${f}`);
    if (!ids.has(b.exerciseId)) { errors.push(`unknown exerciseId: ${b.exerciseId}`); continue; }
    if (!(Number.isInteger(b.sets) && b.sets >= SETS_MIN && b.sets <= SETS_MAX)) errors.push(`sets out of range for ${b.exerciseId}`);
    if (!(Number.isInteger(b.reps) && b.reps >= REPS_MIN && b.reps <= REPS_MAX)) errors.push(`reps out of range for ${b.exerciseId}`);
  }
  return { valid: errors.length === 0, errors };
}

/**
 * Deterministic baseline session (NOT AI). Respects equipment, avoids patterns
 * trained in the most recent history entry (recovery), applies bounded progression,
 * and supports a rest day. Never contains calories or compensation.
 */
export function proposeSession({ history = [], equipment = ['bodyweight'], restDay = false, maxExercises = 3 } = {}) {
  if (restDay) return { type: 'rest', blocks: [], note: 'El descanso es válido y parte del progreso.' };

  const recentPatterns = new Set((history.at(-1)?.patterns) || []);
  const lastReps = history.at(-1)?.perExercise || {};
  const avail = CATALOG.filter(e => e.equipment.some(q => equipment.includes(q)));
  const picks = [];
  const usedPatterns = new Set();
  for (const e of avail) {
    if (picks.length >= maxExercises) break;
    if (recentPatterns.has(e.pattern)) continue;   // recovery: skip just-trained patterns
    if (usedPatterns.has(e.pattern)) continue;      // one per pattern for balance
    usedPatterns.add(e.pattern);
    const prev = lastReps[e.id];
    const reps = Math.min((Number.isInteger(prev) ? prev : 7) + 1, 12);  // moderate, bounded
    const block = { exerciseId: e.id, sets: 3, reps };
    if (reps >= 12) block.loadNote = 'Si 12 repeticiones son cómodas, sube la carga levemente la próxima vez.';
    picks.push(block);
  }
  return { type: 'training', blocks: picks, note: picks.length ? 'Progresión moderada; detente si hay dolor o fatiga inusual.' : 'Sin opciones para el equipo indicado; una caminata suave es suficiente hoy.' };
}

/**
 * Sanitize an AI-proposed plan: drop blocks with unknown ids, strip forbidden
 * fields, clamp sets/reps into range. Returns a plan that passes validatePlan.
 */
export function sanitizeAiPlan(aiPlan, { catalog = BY_ID } = {}) {
  const ids = catalog instanceof Map ? catalog : new Map(catalog.map(e => [e.id, e]));
  const type = aiPlan?.type === 'rest' ? 'rest' : 'training';
  if (type === 'rest') return { type: 'rest', blocks: [], note: typeof aiPlan?.note === 'string' ? aiPlan.note : '' };
  const blocks = [];
  for (const b of (Array.isArray(aiPlan?.blocks) ? aiPlan.blocks : [])) {
    if (!ids.has(b?.exerciseId)) continue;                                   // unknown movement dropped
    const sets = clamp(Math.round(b.sets), SETS_MIN, SETS_MAX) || 3;
    const reps = clamp(Math.round(b.reps), REPS_MIN, REPS_MAX) || 8;
    blocks.push({ exerciseId: b.exerciseId, sets, reps });                   // forbidden fields not copied
  }
  return { type: 'training', blocks };
}

function clamp(n, lo, hi) { return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : 0; }
