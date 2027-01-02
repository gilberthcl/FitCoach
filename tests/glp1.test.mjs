// tests/glp1.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildEpisode, describeEpisode, buildDoseEvent, missedDoseGuidance, adherenceSummary, EpisodeStatus } from '../src/glp1/episode.mjs';
import { weightSeries, trendReport, compareEquivalent } from '../src/analytics/trend.mjs';
import { Kind } from '../src/domain/records.mjs';

// ---- episode model ----
test('episode keeps goal and duration INDEPENDENT (no derived deadline/rate)', () => {
  const ep = buildEpisode({ startDate: '2026-01-10', medicationName: 'semaglutide', goal: { kind: 'weight', note: 'feel stronger' }, durationWeeks: 16 });
  assert.equal(ep.kind, Kind.EPISODE);
  const v = describeEpisode(ep);
  assert.deepEqual(v.goal, { kind: 'weight', note: 'feel stronger' });
  assert.equal(v.durationWeeks, 16);
  assert.equal(v.derivedDeadline, null);       // never turn a goal into a deadline
  assert.equal(v.derivedWeeklyTarget, null);   // never turn goal+duration into a rate
  assert.equal(JSON.stringify(ep).includes('targetDate'), false);
});

test('episode requires a start date; medication/goal optional (nothing hardcoded)', () => {
  assert.throws(() => buildEpisode({}));
  const ep = buildEpisode({ startDate: '2026-02-01' });
  assert.equal(ep.data.medicationName, null);
  assert.equal(ep.data.goal, null);
  assert.equal(ep.data.durationWeeks, null);
  assert.equal(ep.data.status, EpisodeStatus.ACTIVE);
});

test('missed dose is a fact only — no recovery/catch-up advice', () => {
  const miss = buildDoseEvent({ episodeId: 'episode_2026-01-10', date: '2026-01-24', taken: false });
  assert.equal(miss.data.taken, false);
  // no recommendation / catch-up / titration field is ever added
  for (const k of ['recommendation', 'catchUp', 'nextDose', 'titration', 'advice']) assert.ok(!(k in miss.data));
  assert.equal(missedDoseGuidance(), null);
});

test('adherence is descriptive, not judgmental', () => {
  const ev = [{ data: { taken: true } }, { data: { taken: false } }, { data: { taken: true } }];
  assert.deepEqual(adherenceSummary(ev), { total: 3, taken: 2, missed: 1 });
});

// ---- analytics: no projection ----
test('trend reports observed changes only; goal never yields a deadline or rate', () => {
  const pts = [{ date: '2026-01-01', kg: 90 }, { date: '2026-01-15', kg: 88.5 }, { date: '2026-02-01', kg: 87 }];
  const r = trendReport(pts, { goal: { targetKg: 80 } });
  assert.equal(r.insufficient, false);
  assert.equal(r.changes.length, 2);
  assert.equal(r.changes[0].deltaKg, -1.5);
  assert.equal(r.changes[0].days, 14);
  assert.equal(r.netChangeKg, -3);
  assert.equal(r.derivedDeadline, null);       // invariant
  assert.equal(r.requiredWeeklyRate, null);    // invariant: a goal is not a rate
});

test('insufficient data -> no fabricated trend (missing != zero)', () => {
  assert.equal(trendReport([{ date: '2026-01-01', kg: 90 }]).insufficient, true);
  assert.equal(trendReport([]).insufficient, true);
  assert.deepEqual(trendReport([]).changes, []);
});

test('weightSeries extracts & sorts canonical kg, ignores non-kg/undated', () => {
  const recs = [
    { date: '2026-02-01', data: { canonical: { unit: 'kg', value: 87 } } },
    { date: '2026-01-01', data: { canonical: { unit: 'kg', value: 90 } } },
    { date: '2026-01-20', data: { canonical: { unit: 'cm', value: 180 } } },  // not weight -> ignored
    { data: { canonical: { unit: 'kg', value: 85 } } },                        // no date -> ignored
  ];
  const s = weightSeries(recs);
  assert.deepEqual(s.map(p => p.kg), [90, 87]);
});

test('compareEquivalent only compares same metric+unit+measured', () => {
  const a = { metricKey: 'weight', unit: 'kg', status: 'measured', value: 90 };
  const b = { metricKey: 'weight', unit: 'kg', status: 'measured', value: 88 };
  assert.deepEqual(compareEquivalent(a, b), { comparable: true, deltaValue: -2 });
  assert.equal(compareEquivalent(a, { ...b, unit: 'lb' }).comparable, false);
  assert.equal(compareEquivalent(a, { ...b, status: 'reported' }).comparable, false);
  assert.equal(compareEquivalent(a, { ...b, metricKey: 'bodyfat' }).comparable, false);
});
