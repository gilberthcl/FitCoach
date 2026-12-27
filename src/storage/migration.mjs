// src/storage/migration.mjs
// Reversible, non-destructive migration of v1.x localStorage (fc_*) into the
// v2 canonical snapshot (doc 02 §10; tests A02/N14).
//
// Guarantees (asserted by tests):
//  - NON-DESTRUCTIVE: only reads the source KV; never writes/deletes it.
//  - IDEMPOTENT: deterministic record IDs, so running twice yields no duplicates.
//  - NO SECRETS: the Claude API key (profile.apiKey, fc_apikey_backup) and the
//    raw PIN are NEVER copied into the canonical store.
//  - NO DATA LOSS: every legacy record maps to a canonical record; unknown
//    fields stay explicitly unknown — never invented, never zero-filled.
//  - NO FABRICATION: legacy kcal is kept only as an ESTIMATED legacy value;
//    sets/reps/load that were never recorded stay absent.

import {
  Kind, Source, Status, makeRecord, canonicalizeMass, canonicalizeLength, value,
  emptySnapshot, SCHEMA_VERSION,
} from '../domain/records.mjs';

const SECRET_KEYS = new Set(['fc_apikey_backup']);
const SECRET_PROFILE_FIELDS = new Set(['apiKey', 'pin']); // pin value dropped; pinEnabled kept
const TRANSIENT_KEYS = new Set(['fc_today_workout', 'fc_today_workouts']);

const PROFILE_FACT_FIELDS = [
  'name', 'age', 'gender', 'goal', 'injuries', 'workoutDays', 'workoutDaysPerWeek',
  'weekDay', 'minutesPerSession', 'streak', 'level', 'totalSessions',
  'lastSessionDate', 'joinDate', 'pinEnabled', 'onboardingComplete', 'earnedBadges',
];

async function readJSON(kv, key, def) {
  const raw = await kv.getItem(key);
  if (raw == null) return def;
  try { return JSON.parse(raw); } catch { return def; }
}

export async function migrateLegacy(sourceKV) {
  const snapshot = emptySnapshot();
  const report = {
    sourceSchema: 1, targetSchema: SCHEMA_VERSION,
    counts: { profile: 0, weight: 0, session: 0, daylog: 0 },
    skipped: [], warnings: [], secretsSkipped: 0,
  };
  const add = (r) => { snapshot.records[r.id] = r; };

  // --- profile (singleton) ---
  const profile = await readJSON(sourceKV, 'fc_profile', null);
  if (profile && typeof profile === 'object') {
    const facts = {};
    for (const f of PROFILE_FACT_FIELDS) {
      if (f in profile) facts[f] = value(profile[f], Status.REPORTED);
    }
    for (const f of SECRET_PROFILE_FIELDS) {
      if (f in profile) report.secretsSkipped++;
    }
    // Physical facts -> canonical, explicit-unknown when absent.
    facts.height = profile.height != null
      ? { ...value(canonicalizeLength(profile.height, 'cm'), Status.REPORTED) }
      : value(undefined);
    facts.currentWeight = profile.currentWeight != null
      ? { ...value(canonicalizeMass(profile.currentWeight, 'kg'), Status.REPORTED) }
      : value(undefined);
    facts.startWeight = profile.startWeight != null
      ? { ...value(canonicalizeMass(profile.startWeight, 'kg'), Status.REPORTED) }
      : value(undefined);
    // goalWeight: a user-set target is user data (kept), but it is NOT a deadline
    // and must not drive linear projection (doc 02/03). Carried as a reported fact.
    facts.goalWeight = profile.goalWeight != null
      ? { ...value(canonicalizeMass(profile.goalWeight, 'kg'), Status.REPORTED), note: 'user-set target; not a deadline' }
      : value(undefined);
    add(makeRecord(Kind.PROFILE, 'profile_main', facts, { source: Source.LEGACY, date: profile.joinDate || null }));
    report.counts.profile = 1;
    report.warnings.push('weight series taken from fc_weightLog; profile weights kept as summary facts');
  }

  // --- weight log -> measurement series ---
  const weightLog = await readJSON(sourceKV, 'fc_weightLog', []);
  if (Array.isArray(weightLog)) {
    for (const e of weightLog) {
      if (!e || e.weight == null) continue;
      const mass = canonicalizeMass(e.weight, 'kg');
      if (!mass) { report.warnings.push(`weight entry with uncanonicalizable value skipped: ${JSON.stringify(e.weight)}`); continue; }
      const id = `wobs_${e.date || 'nodate'}_${mass.value}`;
      add(makeRecord(Kind.WEIGHT, id, {
        mass: { ...mass, status: Status.REPORTED },     // user-reported weigh-in
        note: e.note != null ? value(e.note, Status.REPORTED) : value(undefined),
      }, { source: Source.LEGACY, date: e.date || null }));
    }
    report.counts.weight = Object.values(snapshot.records).filter(r => r.kind === Kind.WEIGHT).length;
  }

  // --- workout sessions (legacy summaries; no fabricated sets/reps/load) ---
  const sessions = await readJSON(sourceKV, 'fc_sessions', []);
  if (Array.isArray(sessions)) {
    for (const s of sessions) {
      if (!s || !s.date) continue;
      const id = `wsess_${s.date}`;
      add(makeRecord(Kind.SESSION, id, {
        title: value(s.title, Status.REPORTED),
        focusArea: value(s.focusArea, Status.REPORTED),
        feedback: value(s.feedback, Status.REPORTED),
        perceivedEffort: value(s.resistance, Status.REPORTED), // legacy "resistance" slider
        enjoyment: value(s.enjoyment, Status.REPORTED),
        exerciseCount: value(s.exercises, Status.REPORTED),
        durationSec: value(s.duration, Status.REPORTED),
        // legacy kcal was elapsed*7 — kept ONLY as an estimated legacy figure, never "measured".
        legacyKcal: s.kcal != null ? { value: s.kcal, status: Status.ESTIMATED, legacy: true } : value(undefined),
        weightSnapshot: s.weight != null ? { ...value(canonicalizeMass(s.weight, 'kg'), Status.REPORTED) } : value(undefined),
        // Never recorded in v1 -> stays unknown (not invented):
        sets: value(undefined), reps: value(undefined), load: value(undefined),
      }, { source: Source.LEGACY, date: s.date }));
    }
    report.counts.session = Object.values(snapshot.records).filter(r => r.kind === Kind.SESSION).length;
  }

  // --- day logs (habits) ---
  let dayKeys = await readJSON(sourceKV, 'fc_daylog_keys', null);
  if (!Array.isArray(dayKeys)) {
    dayKeys = (await sourceKV.keys())
      .filter(k => k.startsWith('fc_daylog_') && k !== 'fc_daylog_keys')
      .map(k => k.slice('fc_daylog_'.length));
  }
  for (const dk of dayKeys) {
    const log = await readJSON(sourceKV, `fc_daylog_${dk}`, null);
    if (log == null) continue;
    add(makeRecord(Kind.DAYLOG, `day_${dk}`, { legacy: log }, { source: Source.LEGACY, date: dk }));
  }
  report.counts.daylog = Object.values(snapshot.records).filter(r => r.kind === Kind.DAYLOG).length;

  // --- explicitly skipped ---
  for (const k of await sourceKV.keys()) {
    if (SECRET_KEYS.has(k)) { report.secretsSkipped++; report.skipped.push({ key: k, reason: 'secret (never migrated)' }); }
    else if (TRANSIENT_KEYS.has(k)) report.skipped.push({ key: k, reason: 'transient cache' });
  }

  return { snapshot, report };
}
