// src/training/execution.mjs
// FitCoach 2.1 — what the user ACTUALLY did (per set and per cardio bout), distinct
// from the planned SessionPlan. Core safety rules (contract §5/§13):
//  - Performance is NEVER inferred from elapsed time. A set not recorded stays null.
//  - Loads are only comparable within the SAME unit and reference; kg and lb are
//    never summed, levels/stack indices are never converted or cross-compared.
//  - Missing data is explicit null, never zero. No calories are derived from time.
//  - Events are idempotent (resumable after an Android process death / lock).

import { Kind, makeRecord, Source } from '../domain/records.mjs';
import { getExercise, MovementType } from './catalog.mjs';

export const ExecStatus = Object.freeze({ INCOMPLETE: 'incomplete', COMPLETE: 'complete', CANCELLED: 'cancelled', REST: 'rest' });
export const LoadRef = Object.freeze({ PER_HAND: 'per_hand', TOTAL: 'total' });
export const CardioSource = Object.freeze({ MANUAL: 'manual', DEVICE: 'device' });
export const LB_PER_KG = 0.45359237;   // exact

function uuid(prefix) {
  const r = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : (Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
  return (prefix || '') + r;
}

/** Start an execution bound to an immutable plan snapshot. */
export function startExecution({ plan, planId = null, mode = null, locationId = null } = {}) {
  return {
    id: uuid('exec_'),
    planId: planId || plan?.id || null,
    planRevision: plan?.revision ?? null,
    mode: mode || plan?.mode || null,
    locationId: locationId || plan?.locationId || null,
    startedAt: new Date().toISOString(),
    endedAt: null,
    status: ExecStatus.INCOMPLETE,
    sets: [],
    cardio: [],
  };
}

/**
 * Record (or replace, by eventId) one strength set. actualReps/observedLoad stay
 * null when not entered — they are never derived from the timer. A set "ended" by
 * the rest timer is NOT a completed set.
 */
export function recordSet(exec, {
  eventId = null, exerciseId, instanceId = null, setIndex,
  plannedReps = null, actualReps = null, observedLoad = null,
  side = null, elapsedSec = null, effort = null, pain = null, omittedReason = null, settingsSnapshot = null,
}) {
  const ex = getExercise(exerciseId);
  if (!ex) throw new Error('recordSet: unknown exerciseId ' + exerciseId);
  const evt = {
    eventId: eventId || uuid('set_'),
    exerciseId, instanceId,
    setIndex: Number.isInteger(setIndex) ? setIndex : exec.sets.length,
    side: side || (ex.laterality === 'unilateral' ? 'unspecified' : null),
    plannedReps: numOrNull(plannedReps),
    actualReps: numOrNull(actualReps),                 // null = not measured (NOT zero)
    observedLoad: normalizeLoad(observedLoad),
    elapsedSec: numOrNull(elapsedSec),                 // informational only; not performance
    effort: numOrNull(effort),
    pain: numOrNull(pain),
    omittedReason: omittedReason || null,
    settingsSnapshot: settingsSnapshot || null,
  };
  upsertEvent(exec.sets, evt);
  return evt;
}

/**
 * Record (or replace) one cardio bout. Only observed values are stored; absent
 * sensors stay null and units are kept as reported (never invented/converted).
 */
export function recordCardio(exec, {
  eventId = null, exerciseId, instanceId = null,
  activeDurationSec = null, distance = null, distanceUnit = null,
  speed = null, speedUnit = null, incline = null, resistance = null,
  effort = null, source = CardioSource.MANUAL,
}) {
  const ex = getExercise(exerciseId);
  if (!ex) throw new Error('recordCardio: unknown exerciseId ' + exerciseId);
  if (ex.movementType !== MovementType.CARDIO) throw new Error('recordCardio: not a cardio exercise ' + exerciseId);
  const evt = {
    eventId: eventId || uuid('cardio_'),
    exerciseId, instanceId,
    activeDurationSec: numOrNull(activeDurationSec),
    distance: numOrNull(distance), distanceUnit: distance != null ? (distanceUnit || null) : null,
    speed: numOrNull(speed), speedUnit: speed != null ? (speedUnit || null) : null,
    incline: numOrNull(incline),
    resistance: numOrNull(resistance),
    effort: numOrNull(effort),
    source: source === CardioSource.DEVICE ? CardioSource.DEVICE : CardioSource.MANUAL,
  };
  upsertEvent(exec.cardio, evt);
  return evt;
}

export function finalize(exec, status = ExecStatus.COMPLETE) {
  exec.status = Object.values(ExecStatus).includes(status) ? status : ExecStatus.INCOMPLETE;
  exec.endedAt = new Date().toISOString();
  return exec;
}

// ── persistence ──
export function executionToRecord(exec) {
  return makeRecord(Kind.EXECUTION, exec.id, exec, { source: Source.MANUAL, date: (exec.startedAt || '').slice(0, 10) || null, recordedAt: exec.startedAt });
}
export function readExecutions(repo) { return repo.listByKind(Kind.EXECUTION).map(r => r.data).filter(Boolean); }
/** Idempotent save (resume-safe): re-saving the same exec id overwrites cleanly. */
export async function saveExecution(repo, exec) { await repo.upsert([executionToRecord(exec)]); return exec; }

// ── units & comparison ──
export function normalizeLoad(load) {
  if (!load || typeof load !== 'object') return null;
  if (typeof load.value !== 'number' || !isFinite(load.value)) return null;
  const unit = load.unit || 'unknown';
  const ref = load.perHandOrTotal === LoadRef.PER_HAND ? LoadRef.PER_HAND : (load.perHandOrTotal === LoadRef.TOTAL ? LoadRef.TOTAL : null);
  return { value: load.value, unit, perHandOrTotal: ref };
}

/** Convert mass between kg and lb ONLY. Returns null for level/stack/none/unknown. */
export function convertMass(value, from, to) {
  if (typeof value !== 'number' || !isFinite(value)) return null;
  if (from === to) return value;
  if (from === 'kg' && to === 'lb') return value / LB_PER_KG;
  if (from === 'lb' && to === 'kg') return value * LB_PER_KG;
  return null;   // never convert levels/stack indices/unknown
}

/** Two loads are comparable only within the same unit family + reference + (for
 *  non-mass scales) the same instance. kg↔lb are comparable after exact conversion. */
export function comparableLoads(a, b, { instanceA = null, instanceB = null } = {}) {
  if (!a || !b) return false;
  const massUnits = new Set(['kg', 'lb']);
  if (massUnits.has(a.unit) && massUnits.has(b.unit)) return a.perHandOrTotal === b.perHandOrTotal;
  // level / stack_index / none / unknown: only within the same unit AND same instance
  if (a.unit !== b.unit) return false;
  if (['level', 'stack_index'].includes(a.unit)) return instanceA != null && instanceA === instanceB;
  return a.perHandOrTotal === b.perHandOrTotal;
}

// ── history aggregation (no unit mixing, no inference) ──
/** Per-exercise series keyed by (unit, perHandOrTotal, instanceId) so incompatible
 *  loads are never plotted on the same axis. Only recorded (non-null) values appear. */
export function strengthHistory(executions) {
  const out = {};
  for (const ex of executions || []) {
    const date = (ex.startedAt || '').slice(0, 10);
    for (const s of ex.sets || []) {
      const key = `${s.exerciseId}`;
      (out[key] = out[key] || []);
      const load = s.observedLoad;
      const seriesKey = load ? `${load.unit}|${load.perHandOrTotal || ''}|${['level', 'stack_index'].includes(load.unit) ? (s.instanceId || '') : ''}` : 'none';
      out[key].push({ date, seriesKey, actualReps: s.actualReps, load: load ? load.value : null, unit: load ? load.unit : null, ref: load ? load.perHandOrTotal : null, instanceId: s.instanceId || null });
    }
  }
  return out;
}

/** Cardio minutes actually performed, grouped by local date then modality/exercise.
 *  Never fabricates duration; only sums recorded activeDurationSec. */
export function cardioMinutes(executions) {
  const byDate = {};
  for (const ex of executions || []) {
    const date = (ex.startedAt || '').slice(0, 10);
    for (const c of ex.cardio || []) {
      if (typeof c.activeDurationSec !== 'number') continue;   // not recorded → not counted
      byDate[date] = byDate[date] || { totalMin: 0, byExercise: {} };
      const m = c.activeDurationSec / 60;
      byDate[date].totalMin += m;
      byDate[date].byExercise[c.exerciseId] = (byDate[date].byExercise[c.exerciseId] || 0) + m;
    }
  }
  return byDate;
}

// ── backward compatibility with 2.0 'workout_session' records ──
/** Normalize a legacy 2.0 session into a read-only execution-shaped view. Legacy
 *  sessions have no per-set data and an unknown mode — we do NOT fabricate any. */
export function fromLegacySession(rec) {
  const d = rec?.data || {};
  return {
    id: rec?.id || uuid('exec_legacy_'),
    legacy: true,
    planId: null, planRevision: null,
    mode: 'unknown',
    locationId: null,
    startedAt: rec?.recordedAt || (d.date ? d.date + 'T00:00:00.000Z' : null),
    endedAt: null,
    status: ExecStatus.COMPLETE,
    sets: [],                  // no per-set history existed
    cardio: [],
    legacySummary: { focusArea: d.focusArea ?? null, resistance: d.resistance ?? null, date: d.date ?? null },
  };
}

// ── helpers ──
function numOrNull(n) { return (typeof n === 'number' && isFinite(n)) ? n : null; }
function upsertEvent(list, evt) {
  const i = list.findIndex(e => e.eventId === evt.eventId);
  if (i >= 0) list[i] = evt; else list.push(evt);
}
