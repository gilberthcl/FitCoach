// src/analytics/trend.mjs
// Honest longitudinal analytics. Safety invariants (doc 02 §analytics, doc 06):
//  - Report ONLY changes observed between actual measurements. Never extrapolate a
//    line to a goal weight or a deadline (this replaces the legacy linear projection
//    and the ||75 / ||98 placeholder behaviors).
//  - Insufficient data yields `insufficient:true` and NO fabricated trend — missing
//    data is never treated as zero or as a flat line.
//  - Two measurements are compared only when they are equivalent (same metric, same
//    unit, both actually measured).

/** Build a clean, date-sorted series of {date, kg} from canonical weight observations. */
export function weightSeries(records) {
  const pts = [];
  for (const r of records || []) {
    const kg = r?.data?.canonical?.unit === 'kg' ? r.data.canonical.value
      : (typeof r?.data?.kg === 'number' ? r.data.kg : null);
    const date = r?.date || r?.data?.date || null;
    if (kg != null && date) pts.push({ date, kg });
  }
  pts.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  return pts;
}

/**
 * Changes BETWEEN consecutive real measurements only. No projection, no deadline,
 * no required rate — even when a goal is supplied. <2 points => insufficient.
 */
export function trendReport(points, { goal = null } = {}) {
  const pts = Array.isArray(points) ? points.filter(p => typeof p.kg === 'number' && p.date) : [];
  if (pts.length < 2) {
    return { insufficient: true, points: pts, changes: [], netChangeKg: null, goal: goal ?? null, derivedDeadline: null, requiredWeeklyRate: null };
  }
  const changes = [];
  for (let i = 1; i < pts.length; i++) {
    const days = Math.round((Date.parse(pts[i].date) - Date.parse(pts[i - 1].date)) / 86400000);
    changes.push({ from: pts[i - 1].date, to: pts[i].date, deltaKg: round(pts[i].kg - pts[i - 1].kg, 2), days: Number.isFinite(days) ? days : null });
  }
  return {
    insufficient: false,
    points: pts,
    changes,
    netChangeKg: round(pts.at(-1).kg - pts[0].kg, 2),
    goal: goal ?? null,
    derivedDeadline: null,          // invariant: never project to a date
    requiredWeeklyRate: null,       // invariant: a goal is not a rate
  };
}

/** Are two measurements comparable? Only same metric + same unit + both measured. */
export function compareEquivalent(a, b) {
  const am = a?.metricKey, bm = b?.metricKey;
  const au = a?.unit, bu = b?.unit;
  const measured = a?.status === 'measured' && b?.status === 'measured';
  if (am !== bm) return { comparable: false, reason: 'different metric' };
  if (au !== bu) return { comparable: false, reason: 'different unit' };
  if (!measured) return { comparable: false, reason: 'not both measured' };
  return { comparable: true, deltaValue: round(Number(b.value) - Number(a.value), 3) };
}

function round(n, dp) { const m = 10 ** dp; return Math.round(n * m) / m; }
