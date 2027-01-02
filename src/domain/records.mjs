// src/domain/records.mjs
// FitCoach 2.0 canonical record model.
// Typed records with explicit provenance and explicit "unknown" — never a
// fabricated value, never a zero standing in for missing data (doc 02).

export const SCHEMA_VERSION = 2; // legacy v1.x localStorage is treated as v1.

/** How much we trust a value and where it came from. */
export const Status = Object.freeze({
  MEASURED: 'measured',       // directly measured (scale, lab device)
  REPORTED: 'reported',       // user-reported
  ESTIMATED: 'estimated',     // estimated (incl. legacy heuristic) — labelled, never "truth"
  DERIVED: 'derived',         // computed from other confirmed values
  UNKNOWN: 'unknown',         // we don't know (NOT zero)
  NOT_REPORTED: 'not_reported',
  NOT_APPLICABLE: 'not_applicable',
  PENDING: 'pending',         // awaiting confirmation/extraction
});

/** Where a record originated. */
export const Source = Object.freeze({
  MANUAL: 'manual',
  PLAYER: 'player',
  IMPORT: 'import',
  LEGACY: 'legacy',   // migrated from v1.x localStorage
  DEVICE: 'device',
});

export const Kind = Object.freeze({
  PROFILE: 'profile_facts',
  WEIGHT: 'weight_obs',
  SESSION: 'workout_session',
  DAYLOG: 'day_log',
  OBSERVATION: 'observation',
  SETTINGS: 'settings',
  EPISODE: 'glp1_episode',
  DOSE: 'glp1_dose',
  // FitCoach 2.1 — training domain
  LOCATION: 'training_location',       // a place the user trains (home, condo gym, …)
  EQUIPMENT: 'equipment_instance',     // one real equipment unit, owner-confirmed
  PLAN: 'session_plan',                // a generated session (ai|local), immutable snapshot
  EXECUTION: 'session_execution',      // what was actually done (per-set / per-cardio)
});

const KNOWN = new Set([Status.MEASURED, Status.REPORTED, Status.ESTIMATED, Status.DERIVED]);
export function isKnown(status) { return KNOWN.has(status); }

/** A value together with its status/provenance. Missing data stays explicit. */
export function value(v, status = Status.UNKNOWN, extra = {}) {
  if (v === undefined || v === null || (typeof v === 'number' && Number.isNaN(v))) {
    return { status: status === Status.UNKNOWN ? Status.UNKNOWN : Status.NOT_REPORTED, ...extra };
  }
  return { value: v, status, ...extra };
}

export function makeId(prefix) {
  const uuid = globalThis.crypto?.randomUUID?.() ?? Math.random().toString(16).slice(2);
  return `${prefix}_${uuid}`;
}

// --- Unit canonicalization. Mass -> kg, length -> cm. Never guess an absent unit silently. ---
const MASS_TO_KG = { kg: 1, g: 0.001, lb: 0.45359237, lbs: 0.45359237 };
const LEN_TO_CM = { cm: 1, mm: 0.1, m: 100, in: 2.54, inch: 2.54, ft: 30.48 };

export function canonicalizeMass(v, unit = 'kg') {
  const n = Number(v);
  const f = MASS_TO_KG[String(unit).toLowerCase()];
  if (!Number.isFinite(n) || f === undefined) return null;
  return { value: round(n * f, 3), unit: 'kg', originalValue: n, originalUnit: unit };
}

export function canonicalizeLength(v, unit = 'cm') {
  const n = Number(v);
  const f = LEN_TO_CM[String(unit).toLowerCase()];
  if (!Number.isFinite(n) || f === undefined) return null;
  return { value: round(n * f, 2), unit: 'cm', originalValue: n, originalUnit: unit };
}

function round(n, dp) { const m = 10 ** dp; return Math.round(n * m) / m; }

/** Build a canonical record envelope shared by every kind. */
export function makeRecord(kind, id, data, { source = Source.MANUAL, date = null, recordedAt = null } = {}) {
  return {
    id,
    kind,
    schemaVersion: SCHEMA_VERSION,
    source,
    date,                 // date the thing happened / was measured (local ISO or date)
    recordedAt: recordedAt ?? new Date().toISOString(),
    data,
  };
}

/** An empty canonical store snapshot. */
export function emptySnapshot() {
  return {
    schemaVersion: SCHEMA_VERSION,
    meta: { revision: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
    records: {},   // id -> record
  };
}
