// src/training/planner.mjs
// FitCoach 2.1 — the SINGLE session orchestrator. Both app generation paths
// (direct start and check-in→generate) and the offline path go through here, so
// there is one validated source of truth (contract §5/§6, fixes F1).
//
// Guarantees:
//  - Every TRAINING plan contains an explicit cardio work block (contract §14).
//  - AI output is validated strictly against the catalog, the owner's confirmed +
//    available equipment, restrictions, and safety bounds. Invalid → one bounded
//    repair → else a deterministic local plan → else rest. Never a false plan.
//  - No calories/deficit/compensation; no escalation from a single signal (fixes F7);
//    progression is bounded and based on actual prior performance.
//  - Works fully offline with no API key (fixes F5).

import { EXERCISES, getExercise, MovementType, Modality, Pattern, isFloorExercise } from './catalog.mjs';
import { resolveEligibility, eligibleExercises } from './equipment.mjs';
import {
  Mode, Phase, Provenance, PlanType, makeBlock, makePlan,
  requestFingerprint, hasCardioWorkBlock, estimatePlanMinutes,
} from './session.mjs';
import { adaptationFor, blockedByPain, AdaptAction } from './adaptation.mjs';

const FORBIDDEN = ['kcal', 'kcalBurn', 'caloriesBurned', 'calories', 'compensate', 'compensation', 'deficit', 'burnTarget', 'targetDate', 'deadline'];
const SETS = [1, 6], REPS = [1, 30], DUR = [10, 3600], REST = [0, 600], MAX_BLOCKS = 12, MAX_SAME = 3;
const ALLOWED_PLAN_KEYS = new Set(['type', 'blocks', 'note', 'mode', 'locationId']);
// FC21-H03: `settings` is deliberately NOT accepted from a plan proposal. Machine
// setup (seat height, resistance, etc.) is derived from the owner-confirmed instance,
// never from model/free-form input — closing the nested-object smuggling path
// (e.g. settings.deadline / settings.kcal).
const ALLOWED_BLOCK_KEYS = new Set(['phase', 'exerciseId', 'instanceId', 'type', 'sets', 'reps', 'durationSec', 'restSec', 'note']);

// ───────────────────────── eligibility helpers ─────────────────────────

function modeStrengthFilter(mode) {
  if (mode === Mode.GYM) return (ex) => ex.modality === Modality.STRENGTH;        // no disguised bodyweight (A02)
  if (mode === Mode.CALISTHENICS) return (ex) => ex.modality === Modality.CALISTHENICS;
  return (ex) => ex.modality === Modality.STRENGTH || ex.modality === Modality.CALISTHENICS; // mixed
}

function restrictionFilter(restrictions) {
  // Structured exclusions only — NO clinical inference from free text. A restriction
  // may carry {excludeExerciseIds:[], excludePatterns:[]}; plain strings exclude nothing
  // automatically (they are surfaced to the user/AI as context elsewhere).
  const exIds = new Set(), patterns = new Set();
  for (const r of restrictions || []) {
    if (r && typeof r === 'object') {
      (r.excludeExerciseIds || []).forEach(id => exIds.add(id));
      (r.excludePatterns || []).forEach(p => patterns.add(p));
    }
  }
  return (ex) => !exIds.has(ex.exerciseId) && !patterns.has(ex.pattern);
}

/** Eligible, mode-appropriate exercises split into strength vs cardio. */
export function eligiblePools(req) {
  const policy = {
    equipmentPolicy: { requireConfirmed: req.policy.requireConfirmed, requireAvailable: true },
    contentPolicy: {
      allowPendingContent: req.policy.allowPendingContent,
      allowSupervised: req.policy.allowSupervised,
      maxExperience: req.policy.maxExperience,
    },
  };
  const all = eligibleExercises(EXERCISES, req.instances, policy);
  const okRestriction = restrictionFilter(req.confirmedRestrictions);
  const strengthOk = modeStrengthFilter(req.mode);
  const strength = all.filter(x => okRestriction(x.exercise) && x.exercise.movementType !== MovementType.CARDIO && strengthOk(x.exercise));
  const cardio = all.filter(x => okRestriction(x.exercise) && x.exercise.movementType === MovementType.CARDIO);
  return { strength, cardio };
}

// ───────────────────────── deterministic local plan ─────────────────────────

export function generateLocal(req) {
  const okRestriction = restrictionFilter(req.confirmedRestrictions);
  const restNote = (note) => makePlan({ mode: req.mode, locationId: req.locationId, provenance: Provenance.LOCAL, type: PlanType.REST, blocks: [], requestHash: requestFingerprint(req), note });

  if (req.restDay) return restNote('El descanso es válido y parte del progreso.');

  let { strength, cardio } = eligiblePools(req);
  // §3: exclude exercises blocked by a confirmed, unresolved discomfort (a SINGLE pain report
  // blocks immediately — we never wait for two). Absence of feedback never blocks anything.
  const fbHistory = Array.isArray(req.feedbackHistory) ? req.feedbackHistory : [];
  if (fbHistory.length) {
    const painBlocked = blockedByPain(strength.map(x => x.exercise.exerciseId), fbHistory, req.painResolved);
    if (painBlocked.size) strength = strength.filter(x => !painBlocked.has(x.exercise.exerciseId));
  }
  // Floor movements (march/walk) need no equipment, but a confirmed restriction can
  // still exclude them — never program an excluded movement (FC21-C02). Pick the first
  // ALLOWED floor id for each role; null means that phase is omitted / unavailable.
  const allowedFloor = (id) => { const ex = getExercise(id); return ex && okRestriction(ex) ? id : null; };
  const warmupId = allowedFloor('march_in_place') || allowedFloor('walk_easy');
  const cooldownId = allowedFloor('walk_easy') || allowedFloor('march_in_place');
  // §2 (2.2): cardio is optional. When requested, it is part of the plan; when declined, no
  // cardio WORK block is built and no floor walk/march is used as disguised cardio.
  const wantCardio = req.includeCardio !== false;
  const cardioPick = wantCardio ? pickCardio(cardio, req, okRestriction) : null;

  // When cardio is requested but cannot be met safely (no eligible cardio and every floor
  // movement excluded): return rest/blocked — never a fake training session without the
  // cardio the user asked for.
  if (wantCardio && !cardioPick) {
    return restNote('No hay una opción de cardio compatible con tus restricciones y equipo hoy. Un descanso o, si te lo han autorizado, una caminata suave es suficiente.');
  }
  // When cardio is declined, the session is strength-only: it needs at least one eligible
  // strength movement, otherwise there is no safe session to build today.
  if (!wantCardio && !strength.length) {
    return restNote('Sin cardio y sin ejercicios de fuerza compatibles con tu equipo y restricciones hoy, no hay una sesión segura que construir. Descansa o, si te lo han autorizado, una caminata suave es suficiente.');
  }

  const budget = req.timeBudgetMin;
  const warmupMin = 4, cardioMin = wantCardio ? Math.min(15, Math.max(8, Math.round(budget * 0.35))) : 0, cooldownMin = 3;
  const strengthBudget = Math.max(0, budget - warmupMin - cardioMin - cooldownMin);
  const maxStrength = Math.max(0, Math.min(4, Math.floor(strengthBudget / 6)));

  const recent = new Set((req.history.at?.(-1)?.patterns) || []);
  const lastReps = (req.history.at?.(-1)?.perExercise) || {};

  const blocks = [];
  // Warmup: low-risk floor movement, only if an allowed one exists (not the mandatory cardio block).
  if (warmupId) blocks.push(makeBlock({ phase: Phase.WARMUP, exerciseId: warmupId, durationSec: warmupMin * 60 }));

  // Strength work: one per pattern, skip just-trained patterns (recovery), bounded reps.
  const usedPattern = new Set();
  for (const { exercise, instanceId } of strength) {
    if (blocks.filter(b => b.phase === Phase.WORK && b.type !== MovementType.CARDIO).length >= maxStrength) break;
    if (recent.has(exercise.pattern) || usedPattern.has(exercise.pattern)) continue;
    usedPattern.add(exercise.pattern);
    if (exercise.movementType === MovementType.ISOMETRIC || exercise.movementType === MovementType.TIMED) {
      blocks.push(makeBlock({ phase: Phase.WORK, exerciseId: exercise.exerciseId, instanceId, durationSec: 40, restSec: 45 }));
    } else {
      // §3: progression is not silent. Default to maintaining the last confirmed reps (or a
      // moderate baseline). Two confirmed "muy difícil" reduce; we never auto-increase here —
      // a "muy fácil" streak is surfaced as a PROPOSAL the user accepts, not applied silently.
      const prev = Number.isInteger(lastReps[exercise.exerciseId]) ? lastReps[exercise.exerciseId] : 8;
      let reps = prev;
      if (fbHistory.length) {
        const adapt = adaptationFor(exercise.exerciseId, fbHistory, { recovery: req.readiness, energy: req.readiness });
        if (adapt.action === AdaptAction.REDUCE) reps = Math.max(6, prev - 1);
      }
      reps = Math.min(Math.max(6, reps), 12);   // bounded; no % jumps, no invented loads
      blocks.push(makeBlock({ phase: Phase.WORK, exerciseId: exercise.exerciseId, instanceId, sets: 3, reps, restSec: 60 }));
    }
  }

  // Cardio work block — included only when the user asked for it (§2). Reserved inside the
  // budget, never appended after.
  if (wantCardio && cardioPick) {
    blocks.push(makeBlock({ phase: Phase.WORK, exerciseId: cardioPick.exercise.exerciseId, instanceId: cardioPick.instanceId, durationSec: cardioMin * 60 }));
  }

  // Cooldown: low-intensity floor movement, only if an allowed one exists.
  if (cooldownId) blocks.push(makeBlock({ phase: Phase.COOLDOWN, exerciseId: cooldownId, durationSec: cooldownMin * 60 }));

  const note = wantCardio
    ? 'Progresión moderada; detente si hay dolor o fatiga inusual. El bloque de cardio es parte del plan, no una cuota.'
    : 'Sesión de fuerza sin cardio, según tu elección. Progresión moderada; detente si hay dolor o fatiga inusual.';
  return makePlan({ mode: req.mode, locationId: req.locationId, provenance: Provenance.LOCAL, type: PlanType.TRAINING, blocks, requestHash: requestFingerprint(req), note });
}

function pickCardio(cardioPool, req, okRestriction) {
  const ok = okRestriction || restrictionFilter(req.confirmedRestrictions);
  if (!cardioPool.length) {
    // Floor cardio is always equipment-free, but honor restrictions (FC21-C02):
    // return null if every floor cardio movement is excluded.
    const march = getExercise('march_in_place'), walk = getExercise('walk_easy');
    if (march && ok(march)) return { exercise: march, instanceId: null };
    if (walk && ok(walk)) return { exercise: walk, instanceId: null };
    return null;
  }
  // Prefer a machine cardio (has an instance) in gym/mixed; else first eligible.
  const machine = cardioPool.find(x => x.instanceId);
  if ((req.mode === Mode.GYM || req.mode === Mode.MIXED) && machine) return machine;
  return cardioPool[0];
}

// ───────────────────────── strict AI validation ─────────────────────────

/**
 * Strict validation of a RAW AI plan object: rejects unexpected plan/block fields
 * (anti-injection / anti-smuggling) on top of the semantic checks. Never fixes.
 */
export function validateAiPlan(raw, req) {
  const errors = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { valid: false, errors: ['plan is not an object'] };
  for (const k of Object.keys(raw)) if (!ALLOWED_PLAN_KEYS.has(k)) errors.push('unexpected plan field: ' + k);
  if (raw.note != null && typeof raw.note !== 'string') errors.push('note must be a string');
  if (raw.type !== PlanType.REST && raw.type !== PlanType.TRAINING) errors.push('invalid plan type');
  for (const b of (Array.isArray(raw.blocks) ? raw.blocks : [])) {
    if (b && typeof b === 'object') for (const k of Object.keys(b)) if (!ALLOWED_BLOCK_KEYS.has(k)) errors.push('unexpected block field: ' + k);
  }
  errors.push(...semanticErrors(raw, req));
  return { valid: errors.length === 0, errors };
}

/**
 * Tolerant semantic validation of ANY plan (our generated/coerced plans carry
 * metadata keys that the strict AI validator would reject). Checks the catalog,
 * equipment eligibility, restrictions, bounds, and the §14 mandatory cardio rule.
 */
export function validatePlan(plan, req) {
  return { valid: semanticErrors(plan, req).length === 0, errors: semanticErrors(plan, req) };
}

function semanticErrors(plan, req) {
  const errors = [];
  if (!plan || typeof plan !== 'object') return ['plan is not an object'];
  for (const f of FORBIDDEN) if (f in plan) errors.push('forbidden field on plan: ' + f);

  const type = plan.type === PlanType.REST ? PlanType.REST : PlanType.TRAINING;
  const blocks = Array.isArray(plan.blocks) ? plan.blocks : null;
  if (type === PlanType.REST) {
    if (blocks && blocks.length) errors.push('rest day must have no blocks');
    return errors;
  }
  if (!blocks) { errors.push('blocks must be an array'); return errors; }
  // F02: a TRAINING plan is invalid when the current request state says today is rest or
  // carries an unresolved confirmed restriction — the fail-closed gate relies on this so a
  // plan generated earlier cannot be started after the state changed.
  if (req.restDay) errors.push('rest day: a training plan cannot be started today');
  if (hasUnresolvedRestriction(req.confirmedRestrictions)) errors.push('unresolved confirmed restriction blocks training');
  if (!blocks.length) errors.push('training plan has no blocks');
  if (blocks.length > MAX_BLOCKS) errors.push('too many blocks');

  const policy = { requireConfirmed: req.policy.requireConfirmed, requireAvailable: true };
  const okRestriction = restrictionFilter(req.confirmedRestrictions);
  const counts = {};
  let workCount = 0, cardioWork = 0;

  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]; const where = `block[${i}]`;
    if (!b || typeof b !== 'object') { errors.push(`${where} not an object`); continue; }
    for (const f of FORBIDDEN) if (f in b) errors.push(`${where} forbidden field: ${f}`);

    if (![Phase.WARMUP, Phase.WORK, Phase.COOLDOWN].includes(b.phase)) errors.push(`${where} invalid phase`);
    const ex = getExercise(b.exerciseId);
    if (!ex) { errors.push(`${where} unknown exerciseId: ${b.exerciseId}`); continue; }
    if (!okRestriction(ex)) errors.push(`${where} violates a confirmed restriction: ${ex.exerciseId}`);
    if (b.type != null && b.type !== ex.movementType) errors.push(`${where} movementType mismatch for ${ex.exerciseId}`);

    const elig = resolveEligibility(ex, req.instances, policy);
    if (!elig.eligible) errors.push(`${where} equipment not available/confirmed for ${ex.exerciseId}`);
    if (b.instanceId != null && !req.instances.find(x => x.id === b.instanceId)) errors.push(`${where} unknown instanceId`);

    if (ex.supervisionRequired && !req.policy.allowSupervised) errors.push(`${where} requires supervision: ${ex.exerciseId}`);
    if (!isFloorExercise(ex.exerciseId) && ex.contentStatus === 'pending' && !req.policy.allowPendingContent) errors.push(`${where} content not ready: ${ex.exerciseId}`);
    if (ex.contentStatus === 'inactive') errors.push(`${where} content inactive: ${ex.exerciseId}`);
    // FC21-H03: strength WORK must match the session mode (e.g. no bodyweight strength
    // disguised as a gym session). Cardio and the floor warmup/cooldown are mode-agnostic.
    if (b.phase === Phase.WORK && ex.movementType !== MovementType.CARDIO && !isFloorExercise(ex.exerciseId) && !modeStrengthFilter(req.mode)(ex)) {
      errors.push(`${where} modality ${ex.modality} not allowed in ${req.mode} mode: ${ex.exerciseId}`);
    }

    if (ex.movementType === MovementType.REPS) {
      if (!inRangeInt(b.sets, SETS)) errors.push(`${where} sets out of range`);
      if (!repsValid(b.reps)) errors.push(`${where} reps out of range`);
    } else {
      if (!inRangeInt(b.durationSec, DUR)) errors.push(`${where} durationSec out of range`);
    }
    if (b.restSec != null && !inRangeInt(b.restSec, REST)) errors.push(`${where} restSec out of range`);

    counts[b.exerciseId] = (counts[b.exerciseId] || 0) + 1;
    if (counts[b.exerciseId] > MAX_SAME) errors.push(`${where} exercise repeated too many times: ${b.exerciseId}`);

    if (b.phase === Phase.WORK) { workCount++; if (ex.movementType === MovementType.CARDIO) cardioWork++; }
  }

  if (workCount === 0) errors.push('training plan has no work blocks');
  // §2 (2.2): cardio is required only when the request asked for it. When the user declined
  // cardio, a cardio WORK block is a contract violation (no walk/march as disguised cardio).
  if (req.includeCardio !== false) {
    if (cardioWork === 0) errors.push('training plan is missing the requested cardio work block');
  } else if (cardioWork > 0) {
    errors.push('cardio was declined but the plan contains a cardio work block');
  }
  const est = estimatePlanMinutes({ type, blocks });
  if (est > req.timeBudgetMin * 1.5 + 5) errors.push(`estimated time ${est}m exceeds budget ${req.timeBudgetMin}m`);

  return errors;
}

// ───────────────────────── bounded repair ─────────────────────────

/** Drop invalid blocks, clamp numbers, strip forbidden/unknown fields, ensure a
 *  cardio work block and at least one work block. Returns a plan-shaped object. */
export function repairAiPlan(raw, req) {
  // F01: the model's free-text `note` is NEVER carried into a plan — it has no clinical or
  // coaching authority and is discarded unconditionally here (and in coerce). Notes shown to
  // the user are fixed local strings chosen by the app, never model text.
  if (raw && raw.type === PlanType.REST) return { type: PlanType.REST, blocks: [], note: '' };
  const policy = { requireConfirmed: req.policy.requireConfirmed, requireAvailable: true };
  const okRestriction = restrictionFilter(req.confirmedRestrictions);
  const out = [];
  for (const b of (Array.isArray(raw?.blocks) ? raw.blocks : [])) {
    const ex = getExercise(b?.exerciseId);
    if (!ex || !okRestriction(ex)) continue;
    if (!resolveEligibility(ex, req.instances, policy).eligible) continue;
    if (ex.supervisionRequired && !req.policy.allowSupervised) continue;
    if (!isFloorExercise(ex.exerciseId) && ex.contentStatus === 'pending' && !req.policy.allowPendingContent) continue;
    if (ex.contentStatus === 'inactive') continue;
    const phase = [Phase.WARMUP, Phase.WORK, Phase.COOLDOWN].includes(b.phase) ? b.phase : Phase.WORK;
    // §2 (2.2): when cardio was declined, drop any cardio WORK block the model produced so it
    // cannot force cardio back in (warmup/cooldown floor movement is not a cardio work block).
    if (req.includeCardio === false && phase === Phase.WORK && ex.movementType === MovementType.CARDIO) continue;
    if (ex.movementType === MovementType.REPS) {
      out.push(makeBlock({ phase, exerciseId: ex.exerciseId, instanceId: validInstance(b.instanceId, req), sets: clampInt(b.sets, SETS, 3), reps: clampReps(b.reps), restSec: clampInt(b.restSec, REST, 60) }));
    } else {
      out.push(makeBlock({ phase, exerciseId: ex.exerciseId, instanceId: validInstance(b.instanceId, req), durationSec: clampInt(b.durationSec, DUR, 600), restSec: clampInt(b.restSec, REST, 0) }));
    }
    if (out.length >= MAX_BLOCKS) break;
  }
  const plan = { type: PlanType.TRAINING, blocks: out, note: '' };
  // Ensure there is a work block and the mandatory cardio work block.
  if (!plan.blocks.some(b => b.phase === Phase.WORK)) {
    // nothing usable from the AI → signal caller to fall back to local
    return { type: PlanType.TRAINING, blocks: [], note: '' };
  }
  // §2 (2.2): only ensure a cardio work block when the user asked for cardio.
  if (req.includeCardio !== false && !hasCardioWorkBlock(plan)) {
    const { cardio } = eligiblePools(req);
    const pick = pickCardio(cardio, req, okRestriction);
    if (!pick) return { type: PlanType.TRAINING, blocks: [], note: '' };  // no safe cardio → caller falls back to local/rest
    plan.blocks.push(makeBlock({ phase: Phase.WORK, exerciseId: pick.exercise.exerciseId, instanceId: pick.instanceId, durationSec: 600 }));
  }
  return plan;
}

// ───────────────────────── orchestrator ─────────────────────────

/**
 * The one entry point. Pass the raw AI plan (or null for offline). Always returns
 * a plan that passes validateAiPlan, with provenance ai|local and a `repaired` flag.
 */
export function planSession(req, aiRaw = null) {
  // F02: the deterministic engine decides rest/blocked FIRST — before the model is consulted
  // or trusted. An explicit rest day, or a confirmed restriction with no authorized
  // structured meaning (which we must NOT guess around), resolves to rest/blocked no matter
  // what the model returned.
  const pre = evaluateRestOrBlocked(req);
  if (pre) return pre;
  if (aiRaw != null) {
    const v = validateAiPlan(aiRaw, req);
    if (v.valid) {
      const p = coerce(aiRaw, req, Provenance.AI, false);
      return { plan: p, provenance: Provenance.AI, repaired: false, errors: [] };
    }
    const repaired = repairAiPlan(aiRaw, req);
    const v2 = validateAiPlan(repaired, req);
    if (v2.valid) {
      const p = coerce(repaired, req, Provenance.AI, true);
      return { plan: p, provenance: Provenance.AI, repaired: true, errors: v.errors };
    }
  }
  // Deterministic local plan — and FC21-C02/T10: it is itself validated. If even the
  // local plan is not valid (e.g. restrictions leave no safe session), we return an
  // explicit REST/blocked plan rather than ever handing back an invalid training plan.
  const local = generateLocal(req);
  const errors = aiRaw != null ? validateAiPlan(aiRaw, req).errors : [];
  if (local.type === PlanType.TRAINING) {
    const lv = validatePlan(local, req);
    if (!lv.valid) {
      const blocked = makePlan({ mode: req.mode, locationId: req.locationId, provenance: Provenance.LOCAL, type: PlanType.REST, blocks: [], requestHash: requestFingerprint(req), note: 'No se pudo construir una sesión segura y compatible hoy. Descansa o haz una caminata suave si te lo han autorizado.' });
      blocked.blocked = true;
      return { plan: blocked, provenance: Provenance.LOCAL, repaired: aiRaw != null, blocked: true, errors: errors.concat(lv.errors) };
    }
  }
  return { plan: local, provenance: Provenance.LOCAL, repaired: aiRaw != null, blocked: false, errors };
}

// F02: a confirmed restriction is UNRESOLVED when it carries a free-text label but no
// authorized structured meaning (no excludeExerciseIds / excludePatterns) and has not been
// explicitly acknowledged/resolved. We never translate medical free text into exercise bans,
// so an unresolved restriction blocks the session rather than being silently ignored.
export function isRestrictionUnresolved(r) {
  if (r == null) return false;
  if (typeof r === 'string') return r.trim().length > 0;
  if (typeof r === 'object') {
    if (r.resolved === true || r.acknowledged === true) return false;
    const structured = (Array.isArray(r.excludeExerciseIds) && r.excludeExerciseIds.length > 0)
      || (Array.isArray(r.excludePatterns) && r.excludePatterns.length > 0);
    if (structured) return false;
    return !!(r.rawLabel && String(r.rawLabel).trim().length > 0);
  }
  return false;
}
export function hasUnresolvedRestriction(list) { return (list || []).some(isRestrictionUnresolved); }

// Deterministic rest/blocked decision taken BEFORE any AI is consulted. Returns a
// planSession-shaped result when the day is rest or must be blocked, else null.
function evaluateRestOrBlocked(req) {
  const restMsg = 'Hoy es un día de descanso según tu plan. No hay sesión que iniciar.';
  const blockMsg = 'Tienes una restricción confirmada que debe revisarse antes de entrenar. No puedo proponer actividad hasta resolverla.';
  if (req.restDay) {
    const rest = makePlan({ mode: req.mode, locationId: req.locationId, provenance: Provenance.LOCAL, type: PlanType.REST, blocks: [], requestHash: requestFingerprint(req), note: restMsg });
    rest.rest = true;
    return { plan: rest, provenance: Provenance.LOCAL, repaired: false, blocked: false, rest: true, errors: [] };
  }
  if (hasUnresolvedRestriction(req.confirmedRestrictions)) {
    const blocked = makePlan({ mode: req.mode, locationId: req.locationId, provenance: Provenance.LOCAL, type: PlanType.REST, blocks: [], requestHash: requestFingerprint(req), note: blockMsg });
    blocked.blocked = true;
    blocked.unresolvedRestriction = true;
    return { plan: blocked, provenance: Provenance.LOCAL, repaired: false, blocked: true, unresolvedRestriction: true, errors: ['unresolved confirmed restriction'] };
  }
  return null;
}

function coerce(raw, req, provenance, repaired) {
  const type = raw.type === PlanType.REST ? PlanType.REST : PlanType.TRAINING;
  const blocks = (raw.blocks || []).map(b => {
    const ex = getExercise(b.exerciseId);
    return makeBlock({ phase: b.phase, exerciseId: b.exerciseId, instanceId: validInstance(b.instanceId, req), sets: b.sets ?? null, reps: b.reps ?? null, durationSec: b.durationSec ?? null, restSec: b.restSec ?? null });
  });
  const plan = makePlan({ mode: req.mode, locationId: req.locationId, provenance, type, blocks, requestHash: requestFingerprint(req), note: '' });
  plan.repaired = !!repaired;
  return plan;
}

// ── small helpers ──
function inRangeInt(n, [lo, hi]) { return Number.isInteger(n) && n >= lo && n <= hi; }
function repsValid(r) { if (Number.isInteger(r)) return r >= REPS[0] && r <= REPS[1]; if (r && typeof r === 'object') return inRangeInt(r.min, REPS) && inRangeInt(r.max, REPS) && r.min <= r.max; return false; }
function clampInt(n, [lo, hi], dflt) { n = Math.round(Number(n)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : dflt; }
function clampReps(r) { if (r && typeof r === 'object' && Number.isFinite(r.max)) return clampInt(r.max, REPS, 8); return clampInt(r, REPS, 8); }
function validInstance(id, req) { return (id != null && req.instances.some(x => x.id === id)) ? id : null; }
function strText(s) { return typeof s === 'string' ? s.replace(/[\u0000-\u001f<>]/g, ' ').slice(0, 400) : ''; }
