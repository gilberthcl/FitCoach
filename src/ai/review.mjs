// src/ai/review.mjs
// B01 (C03/H05): the daily review is built by the APP from measured facts plus a FIXED,
// reviewed local message set. The model may only SELECT safe message/badge IDs from a
// closed whitelist — it never supplies free text, a numeric score, a grade, or any food
// judgement. Missing data is unknown (null), never zero. Nothing here rewards skipping
// meals, eating less, rapid loss, compensation, or maximal effort.

/** Closed set of review message IDs the model is allowed to select. */
export const REVIEW_MESSAGE_IDS = Object.freeze([
  'hydration_good', 'hydration_low',
  'movement_logged', 'movement_rest_ok',
  'sleep_adequate', 'sleep_short',
  'consistent_logging', 'missing_data',
]);

/** Closed set of badge IDs; their text is local, never from the model. */
export const REVIEW_BADGE_IDS = Object.freeze(['hydration', 'movement', 'sleep', 'consistency']);

export const GRADES = Object.freeze(['A', 'B', 'C', 'D', 'F']);

// Local, reviewed Spanish copy. The model never writes any of this.
const MESSAGE_TEXT = Object.freeze({
  hydration_good: 'Buena hidratación ayer.',
  hydration_low: 'La hidratación quedó baja; intenta sumar agua hoy.',
  movement_logged: 'Registraste movimiento ayer.',
  movement_rest_ok: 'Descansar también es parte del plan.',
  sleep_adequate: 'Dormiste lo suficiente.',
  sleep_short: 'El descanso fue corto; prioriza dormir hoy.',
  consistent_logging: 'Mantienes la constancia en tu registro.',
  missing_data: 'Faltan datos de ayer para un resumen completo.',
});
const BADGE_TEXT = Object.freeze({
  hydration: 'Hidratación', movement: 'Movimiento', sleep: 'Descanso', consistency: 'Constancia',
});

const PROTO_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
function finiteNum(v) { return typeof v === 'number' && Number.isFinite(v); }

/**
 * Validate a model review response. Accepts ONLY:
 *   { messageIds?: string[] (from whitelist), badgeIds?: string[] (from whitelist),
 *     grade?: one of GRADES }
 * Any free text, score, extra field, wrong type, prototype key, non-finite number, or
 * nested object is rejected. The model cannot smuggle authority through this contract.
 * @returns {{ ok:true, messageIds:string[], badgeIds:string[], grade:(string|null) }
 *          | { ok:false, reason:string }}
 */
export function validateReviewResponse(raw) {
  let obj = raw;
  if (typeof raw === 'string') {
    try {
      let t = raw.trim();
      const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
      if (fence) t = fence[1].trim();
      const s = t.indexOf('{'), e = t.lastIndexOf('}');
      if (s === -1 || e === -1 || e < s) return { ok: false, reason: 'no_json' };
      obj = JSON.parse(t.slice(s, e + 1));
    } catch { return { ok: false, reason: 'bad_json' }; }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { ok: false, reason: 'not_object' };
  for (const k of Object.keys(obj)) {
    if (PROTO_KEYS.has(k)) return { ok: false, reason: 'proto_key' };
    if (!['messageIds', 'badgeIds', 'grade'].includes(k)) return { ok: false, reason: 'extra_field:' + k };
  }
  const pickIds = (arr, allowed) => {
    if (arr === undefined) return [];
    if (!Array.isArray(arr)) return null;
    const out = [];
    for (const v of arr) {
      if (typeof v !== 'string' || !allowed.includes(v)) return null; // unknown/typed-wrong id → reject whole response
      if (!out.includes(v)) out.push(v);
    }
    return out;
  };
  const messageIds = pickIds(obj.messageIds, REVIEW_MESSAGE_IDS);
  if (messageIds === null) return { ok: false, reason: 'bad_messageIds' };
  const badgeIds = pickIds(obj.badgeIds, REVIEW_BADGE_IDS);
  if (badgeIds === null) return { ok: false, reason: 'bad_badgeIds' };
  let grade = null;
  if (obj.grade !== undefined) {
    if (typeof obj.grade !== 'string' || !GRADES.includes(obj.grade)) return { ok: false, reason: 'bad_grade' };
    grade = obj.grade;
  }
  return { ok: true, messageIds, badgeIds, grade };
}

/**
 * Derive NEUTRAL measured facts from a day log. Food/calories are never judged here.
 * Every signal is null when not measured (never coerced to 0). `||` defaults are banned.
 */
export function deriveDayFacts(dayData = {}) {
  const d = dayData || {};
  const num = (v) => (finiteNum(v) ? v : null);
  // hydration: bottles of water actually recorded (explicit 0 stays 0)
  const waterBottles = num(d.water_glasses);
  // movement: minutes walked/jogged if recorded
  const movementMin = num(d.walk_duration);
  const didRest = d.walk_yday === 'no' || d.rest_day === true;
  // sleep: either a 0-10 self-score or an "under 6h" flag
  const sleepScore = num(d.sleep_score);
  const sleepShort = d.sleep_under6 === true;
  const logged = !!(d.dateKey || d.wizardComplete || Object.keys(d).length > 2);
  return { waterBottles, movementMin, didRest, sleepScore, sleepShort, logged };
}

/**
 * Build the review the APP will show, from measured facts + the model's SAFE selection.
 * A selected messageId is honored only if (a) whitelisted AND (b) actually supported by
 * the measured facts — the model can never assert a fact that was not measured. Grade is
 * derived by a local, verifiable policy over hydration/movement/sleep/consistency; it is
 * null when nothing was measured. No free text, no food judgement, no score from the model.
 * @returns {{ score:(number|null), grade:(string|null), messageIds:string[],
 *            badges:{id:string,text:string}[] }}
 */
export function buildDayReview(dayData, aiSelection = null) {
  const f = deriveDayFacts(dayData);
  // Which messages the facts SUPPORT (the local source of truth):
  const supported = new Set();
  if (f.waterBottles != null) supported.add(f.waterBottles >= 4 ? 'hydration_good' : 'hydration_low');
  if (f.movementMin != null && f.movementMin > 0) supported.add('movement_logged');
  else if (f.didRest) supported.add('movement_rest_ok');
  if (f.sleepScore != null || f.sleepShort) supported.add(f.sleepShort || (f.sleepScore != null && f.sleepScore < 5) ? 'sleep_short' : 'sleep_adequate');
  if (f.logged) supported.add('consistent_logging');

  // Local verifiable grade: average of the signals we actually measured (0..1 each).
  const parts = [];
  if (f.waterBottles != null) parts.push(Math.max(0, Math.min(1, f.waterBottles / 4)));
  if (f.movementMin != null) parts.push(Math.max(0, Math.min(1, f.movementMin / 30)));
  else if (f.didRest) parts.push(1);                 // a logged rest day is not a penalty
  if (f.sleepScore != null) parts.push(Math.max(0, Math.min(1, f.sleepScore / 10)));
  else if (f.sleepShort) parts.push(0.4);
  let score = null, grade = null;
  if (parts.length) {
    score = Math.round((parts.reduce((a, b) => a + b, 0) / parts.length) * 100);
    grade = score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : score >= 45 ? 'D' : 'F';
  }

  // Honor the model's selection only where it intersects what the facts support.
  const sel = aiSelection && aiSelection.ok ? aiSelection : null;
  let messageIds;
  if (sel) {
    messageIds = sel.messageIds.filter((id) => supported.has(id));
    if (!messageIds.length) messageIds = [...supported];
  } else {
    messageIds = [...supported];
  }
  if (!messageIds.length) messageIds = ['missing_data'];

  // Badges derived from facts (text is always local). The model may narrow via badgeIds.
  const earned = [];
  if (supported.has('hydration_good')) earned.push('hydration');
  if (supported.has('movement_logged')) earned.push('movement');
  if (supported.has('sleep_adequate')) earned.push('sleep');
  if (supported.has('consistent_logging')) earned.push('consistency');
  let badgeIds = earned;
  if (sel && sel.badgeIds.length) badgeIds = earned.filter((id) => sel.badgeIds.includes(id));
  const badges = badgeIds.map((id) => ({ id, text: BADGE_TEXT[id] }));

  return { score, grade, messageIds, badges };
}

/** Local message text for a validated messageId (never model text). */
export function reviewMessageText(id) { return MESSAGE_TEXT[id] || ''; }

/** Local badge text for a validated badgeId (never model/stored text). */
export function reviewBadgeText(id) { return BADGE_TEXT[id] || ''; }

/** A safe neutral review used on any AI failure (never an "approved"/success state). */
export function neutralDayReview(dayData) {
  const r = buildDayReview(dayData, null);
  return r.messageIds.length ? r : { score: null, grade: null, messageIds: ['missing_data'], badges: [] };
}
