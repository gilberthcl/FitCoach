// src/training/session.mjs
// FitCoach 2.1 — session request / plan shapes + cache fingerprint.
// A SessionPlan is an immutable snapshot (what was proposed). What actually happened
// is an Execution (G4). No plan ever carries calories, a deficit, or a target date.

import { CATALOG_REVISION, MovementType, getExercise } from './catalog.mjs';

export const POLICY_VERSION = '2.1.0-g2';

export const Mode = Object.freeze({ CALISTHENICS: 'calisthenics', GYM: 'gym', MIXED: 'mixed' });
export const Phase = Object.freeze({ WARMUP: 'warmup', WORK: 'work', COOLDOWN: 'cooldown' });
export const Provenance = Object.freeze({ AI: 'ai', LOCAL: 'local' });
export const PlanType = Object.freeze({ REST: 'rest', TRAINING: 'training' });

/** Normalize a request with safe defaults. instances are EquipmentInstance objects. */
export function makeRequest({
  mode = Mode.CALISTHENICS, locationId = null, instances = [],
  timeBudgetMin = 30, readiness = null, confirmedRestrictions = [],
  preferences = {}, history = [], restDay = false, policy = {}, dateLocal = null,
  includeCardio = true, feedbackHistory = [], painResolved = [],
} = {}) {
  return {
    mode, locationId,
    instances: Array.isArray(instances) ? instances : [],
    timeBudgetMin: clampInt(timeBudgetMin, 5, 180, 30),
    readiness,
    // §2 (2.2): cardio is OPTIONAL. The user's explicit choice is part of the request, so
    // both the offline engine and the validated AI path honor it, and it is in the cache
    // fingerprint. Default true preserves 2.1 behavior (cardio suggested on) for any caller
    // that does not set it. false means: no cardio WORK block at all, and no walk/march used
    // as disguised cardio — warmup/cooldown floor movement is unaffected.
    includeCardio: includeCardio !== false,
    confirmedRestrictions: Array.isArray(confirmedRestrictions) ? confirmedRestrictions.slice() : [],
    preferences: preferences || {},
    history: Array.isArray(history) ? history : [],
    restDay: !!restDay,
    // §3: confirmed per-exercise feedback history (oldest→newest) + ids the user has marked
    // pain-resolved. Used by the deterministic adaptive loop; absence is never a signal.
    feedbackHistory: Array.isArray(feedbackHistory) ? feedbackHistory : [],
    painResolved: Array.isArray(painResolved) ? painResolved.slice() : [],
    dateLocal: dateLocal || localDateKey(),
    catalogRevision: CATALOG_REVISION,
    policyVersion: POLICY_VERSION,
    policy: {
      requireConfirmed: policy.requireConfirmed !== false,   // default true
      allowPendingContent: !!policy.allowPendingContent,
      allowSupervised: !!policy.allowSupervised,
      maxExperience: policy.maxExperience || null,
    },
  };
}

/** Stable cache fingerprint: identical material inputs → identical key. */
export function requestFingerprint(req) {
  const instSig = req.instances
    .map(i => [i.id, i.typeId, i.confirmationStatus, i.condition, i.availableNow, (i.capabilitiesConfirmed || []).slice().sort().join('|')].join(':'))
    .sort();
  // Restrictions may be plain strings or structured {rawLabel, excludeExerciseIds,
  // excludePatterns}; fold each to a stable signature so the fingerprint is order- and
  // shape-independent and changes whenever the effective restriction set changes.
  const rxSig = (req.confirmedRestrictions || []).map(r =>
    (r && typeof r === 'object')
      ? JSON.stringify([r.rawLabel || '', (r.excludeExerciseIds || []).slice().sort(), (r.excludePatterns || []).slice().sort()])
      : String(r)
  ).sort();
  const payload = JSON.stringify({
    d: req.dateLocal, m: req.mode, l: req.locationId, t: req.timeBudgetMin,
    r: readinessBucket(req.readiness), rx: rxSig, cardio: req.includeCardio !== false,
    rest: req.restDay, inst: instSig, cat: req.catalogRevision, pol: req.policyVersion,
    pp: !!req.policy.allowPendingContent, sup: !!req.policy.allowSupervised, xp: req.policy.maxExperience || '',
    // §3: fold the confirmed feedback + resolved-pain set into the key so adaptation changes
    // (a new discomfort, an easy/hard streak, a resolution) produce a fresh plan, not a stale
    // cached one. Only confirmed sessions and the exercise-level feedback/pain matter here.
    fb: (req.feedbackHistory || []).filter(s => s && s.confirmed === true).map(s =>
      Object.keys(s.perExercise || {}).sort().map(id => id + ':' + (s.perExercise[id].feedback || '') + (s.perExercise[id].pain ? '!' : '')).join(',')
    ).join(';'),
    pr: (req.painResolved || []).slice().sort().join(','),
  });
  return 'plan_' + djb2(payload);
}

/** Does a training plan satisfy the §14 mandatory-cardio rule? */
export function hasCardioWorkBlock(plan) {
  if (!plan || plan.type !== PlanType.TRAINING) return false;
  return (plan.blocks || []).some(b => b.phase === Phase.WORK && b.type === MovementType.CARDIO);
}

/** Rough time estimate (minutes) for budgeting; never used as a performance metric. */
export function estimatePlanMinutes(plan) {
  if (!plan || !Array.isArray(plan.blocks)) return 0;
  let sec = 0;
  for (const b of plan.blocks) {
    // FC21-H03: trust the CATALOG's movement type, not a (possibly omitted/forged) b.type.
    // Otherwise a timed/cardio block with no `type` is mis-counted as ~0 min and a huge
    // durationSec slips under the time-budget check.
    const ex = getExercise(b.exerciseId);
    const mt = ex ? ex.movementType : b.type;
    const timed = (mt === MovementType.CARDIO || mt === MovementType.TIMED || mt === MovementType.ISOMETRIC) || (b.durationSec != null && b.sets == null);
    if (timed) {
      sec += (b.durationSec || 0) + (b.restSec || 0);
    } else {
      const sets = b.sets || 0, reps = (typeof b.reps === 'number' ? b.reps : (b.reps?.max || 10));
      sec += sets * (reps * 4 + (b.restSec || 45));   // ~4 s/rep + rest
    }
  }
  return Math.round(sec / 60);
}

export function makeBlock({ phase, exerciseId, instanceId = null, sets = null, reps = null, durationSec = null, restSec = null, settings = null }) {
  const ex = getExercise(exerciseId);
  const b = { phase, exerciseId, instanceId, type: ex ? ex.movementType : null };
  if (sets != null) b.sets = sets;
  if (reps != null) b.reps = reps;
  if (durationSec != null) b.durationSec = durationSec;
  if (restSec != null) b.restSec = restSec;
  if (settings) b.settings = settings;
  return b;
}

export function makePlan({ mode, locationId, provenance, type, blocks, requestHash, note = '' }) {
  return {
    id: 'splan_' + (globalThis.crypto?.randomUUID?.() || (Date.now().toString(36) + Math.random().toString(36).slice(2, 8))),
    revision: 1,
    mode, locationId,
    createdAt: new Date().toISOString(),
    provenance, type,
    requestHash: requestHash || null,
    catalogRevision: CATALOG_REVISION,
    policyVersion: POLICY_VERSION,
    blocks: Array.isArray(blocks) ? blocks : [],
    note: typeof note === 'string' ? note : '',
  };
}

// ── helpers ──
function clampInt(n, lo, hi, dflt) { n = Math.round(Number(n)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : dflt; }
function readinessBucket(r) {
  if (r == null) return 'unknown';
  const v = typeof r === 'number' ? r : (r.score ?? r.level);
  if (typeof v !== 'number') return 'unknown';
  if (v <= 3) return 'low';
  if (v <= 6) return 'mid';
  return 'high';
}
function localDateKey(d = new Date()) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function djb2(s) { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }
