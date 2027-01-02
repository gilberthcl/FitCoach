// FitCoach 2.2 — deterministic adaptive loop (§3).
//
// Turns CONFIRMED execution feedback into a bounded, explainable adaptation signal per
// exercise. It decides nothing about safety on its own authority and never invents data:
//   - It reads ONLY confirmed sessions. Absence of a session is not inactivity and never
//     counts as easy/hard/pain.
//   - Pain is treated first and on a SINGLE occurrence: one confirmed discomfort blocks the
//     exercise (substitute) until the user confirms it resolved. We never "wait for two".
//   - Progression is bounded and only ever PROPOSED (never auto-applied): two consecutive
//     confirmed "muy fácil", no pain, and adequate recovery/energy propose a small +1-rep
//     increment that the user must accept and that the planner/validator still bounds.
//   - Two consecutive confirmed "muy difícil" reduce (or hold) — the safe direction, applied.
//   - Low energy / low recovery never increase load; they hold.
// Every decision carries a machine-stable `code` and a Spanish `reasonEs` for local display
// (no model text, no clinical claims).

export const Feedback = Object.freeze({ EASY: 'easy', RIGHT: 'right', HARD: 'hard' });

export const AdaptAction = Object.freeze({
  MAINTAIN: 'maintain',
  REDUCE: 'reduce',
  INCREMENT_PROPOSED: 'increment_proposed',
  BLOCK: 'block',   // substitute until the user confirms the discomfort is resolved
  HOLD: 'hold',     // eligible to progress but withheld (low recovery/energy)
});

function isLow(v) { return v === 'low' || v === 'muy_baja' || v === 'baja'; }

/**
 * Normalize a raw feedback history into confirmed per-exercise entries, oldest→newest.
 * Each input session: { date, confirmed, perExercise: { [id]: { feedback, pain } } }.
 * Only confirmed sessions that actually recorded this exercise contribute.
 */
export function exerciseFeedbackSeries(exerciseId, history) {
  const out = [];
  for (const s of Array.isArray(history) ? history : []) {
    if (!s || s.confirmed !== true) continue;             // absence/unconfirmed ≠ data
    const pe = s.perExercise && s.perExercise[exerciseId];
    if (!pe) continue;
    const fb = [Feedback.EASY, Feedback.RIGHT, Feedback.HARD].includes(pe.feedback) ? pe.feedback : null;
    out.push({ date: s.date || null, feedback: fb, pain: pe.pain === true });
  }
  return out;
}

/**
 * Compute the adaptation for one exercise. `opts`:
 *   - recovery, energy: 'low' | anything else | null   (low blocks increases)
 *   - painResolved: true when the user has confirmed a prior discomfort is resolved
 * Returns { action, code, reasonEs, increment }  (increment only for INCREMENT_PROPOSED).
 */
export function adaptationFor(exerciseId, history, opts = {}) {
  const series = exerciseFeedbackSeries(exerciseId, history);
  const n = series.length;
  const last = n ? series[n - 1] : null;
  const prev = n > 1 ? series[n - 2] : null;

  // 1) Pain — single confirmed occurrence in the most recent confirmed session blocks the
  //    exercise until explicitly resolved. Safety first, never "wait for two".
  if (last && last.pain && opts.painResolved !== true) {
    return {
      action: AdaptAction.BLOCK, code: 'pain_block',
      reasonEs: 'Reportaste una molestia en este ejercicio. Lo sustituyo hasta que confirmes que se resolvió.',
    };
  }

  // 2) Two consecutive confirmed "muy difícil" → reduce (safe, applied).
  if (last && prev && last.feedback === Feedback.HARD && prev.feedback === Feedback.HARD) {
    return {
      action: AdaptAction.REDUCE, code: 'two_hard_reduce',
      reasonEs: 'Dos sesiones seguidas marcadas como "muy difícil": reduzco la intensidad.',
    };
  }

  // 3) Two consecutive confirmed "muy fácil", no pain in either → consider progression.
  if (last && prev && last.feedback === Feedback.EASY && prev.feedback === Feedback.EASY && !last.pain && !prev.pain) {
    if (isLow(opts.recovery) || isLow(opts.energy)) {
      return {
        action: AdaptAction.HOLD, code: 'easy_but_low_readiness',
        reasonEs: 'Va fácil, pero hoy tu energía o recuperación es baja: mantengo la carga, sin subir.',
      };
    }
    return {
      action: AdaptAction.INCREMENT_PROPOSED, code: 'two_easy_increment',
      reasonEs: 'Dos sesiones seguidas "muy fácil": te propongo subir una repetición. Tú decides si lo aceptas.',
      increment: { repsDelta: 1 },
    };
  }

  // 4) Otherwise keep as-is.
  return { action: AdaptAction.MAINTAIN, code: 'maintain', reasonEs: 'Mantengo este ejercicio igual.' };
}

/**
 * Exercises to exclude from generation right now: those whose most recent confirmed session
 * reported pain and the user has not confirmed resolution. Returns a Set of exerciseIds.
 * `painResolvedSet` is an optional Set/array of ids the user marked resolved.
 */
export function blockedByPain(exerciseIds, history, painResolvedSet = null) {
  const resolved = painResolvedSet instanceof Set ? painResolvedSet : new Set(painResolvedSet || []);
  const blocked = new Set();
  for (const id of exerciseIds || []) {
    const r = adaptationFor(id, history, { painResolved: resolved.has(id) });
    if (r.action === AdaptAction.BLOCK) blocked.add(id);
  }
  return blocked;
}

/**
 * Confirmed-coverage summary. Counts ONLY confirmed sessions; never infers activity from
 * absence. Returns { confirmedSessions, byPattern:{pattern:count}, lastConfirmedDate }.
 */
export function confirmedCoverage(history, patternOf) {
  let confirmedSessions = 0;
  let lastConfirmedDate = null;
  const byPattern = {};
  for (const s of Array.isArray(history) ? history : []) {
    if (!s || s.confirmed !== true) continue;
    confirmedSessions += 1;
    if (s.date && (!lastConfirmedDate || s.date > lastConfirmedDate)) lastConfirmedDate = s.date;
    const pe = s.perExercise || {};
    const seen = new Set();
    for (const id of Object.keys(pe)) {
      const p = typeof patternOf === 'function' ? patternOf(id) : null;
      if (p && !seen.has(p)) { byPattern[p] = (byPattern[p] || 0) + 1; seen.add(p); }
    }
  }
  return { confirmedSessions, byPattern, lastConfirmedDate };
}
