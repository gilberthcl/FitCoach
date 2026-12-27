// tests/integration.test.mjs
// Proves the canonical modules compose: encrypted store -> API key (redacted from
// export) -> consent -> document extraction -> confirm -> analytics -> episode +
// dosing -> training plan validation. Pure (no network, no real AI).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryKV } from '../src/storage/kv.mjs';
import { Repository } from '../src/storage/repository.mjs';
import { Kind } from '../src/domain/records.mjs';
import { setApiKey, hasApiKey, redactForExport } from '../src/ai/keys.mjs';
import { setConsent, getConsent, ConsentScope } from '../src/ai/consent.mjs';
import { parseExtraction, toProposedRecords, confirmObservations } from '../src/ingestion/extract.mjs';
import { weightSeries, trendReport } from '../src/analytics/trend.mjs';
import { buildEpisode, buildDoseEvent, adherenceSummary } from '../src/glp1/episode.mjs';
import { proposeSession, validatePlan } from '../src/training/engine.mjs';

test('end-to-end: key+consent, ingest->confirm->trend, episode, training', async () => {
  const kv = new MemoryKV();
  const repo = await new Repository(kv, 'pw').init();

  // 1. API key stored encrypted; excluded from export.
  await setApiKey(repo, 'sk-ant-api03-INTEGRATION-TEST-KEY');
  assert.ok(hasApiKey(repo));
  assert.ok(!JSON.stringify(redactForExport(repo.getSnapshot())).includes('sk-ant'));
  assert.ok(!(await kv.getItem('fc2_store')).includes('sk-ant'));     // not plaintext at rest

  // 2. Consent before sending anything.
  await setConsent(repo, ConsentScope.DOC_INGESTION, true);
  assert.ok(getConsent(repo, ConsentScope.DOC_INGESTION));

  // 3. Simulated extraction of two dated weight readings -> confirm into the store.
  const modelResponse = JSON.stringify({ observations: [
    { rawLabel: 'Weight', originalValue: 90, valueType: 'number', originalUnit: 'kg', source: { page: 1, quote: 'Peso 90 kg (2026-01-01)' }, extractionStatus: 'ok', confidence: 'high' },
    { rawLabel: 'Weight', originalValue: 87, valueType: 'number', originalUnit: 'kg', source: { page: 2, quote: 'Peso 87 kg (2026-02-01)' }, extractionStatus: 'ok', confidence: 'high' },
  ] });
  const proposed = toProposedRecords(parseExtraction(modelResponse));
  proposed[0].id += '_a'; proposed[1].id += '_b';   // distinct ids (same label)
  proposed[0].date = '2026-01-01'; proposed[1].date = '2026-02-01';  // user confirms measurement dates
  await confirmObservations(repo, proposed);
  assert.equal(repo.listByKind(Kind.OBSERVATION).length, 2);

  // 4. Analytics: observed change only, no projected deadline.
  const series = weightSeries(repo.listByKind(Kind.OBSERVATION));
  const trend = trendReport(series, { goal: { targetKg: 80 } });
  assert.equal(trend.netChangeKg, -3);
  assert.equal(trend.derivedDeadline, null);
  assert.equal(trend.requiredWeeklyRate, null);

  // 5. GLP-1 episode + dosing (facts only).
  const ep = buildEpisode({ startDate: '2026-01-01', medicationName: 'semaglutide', durationWeeks: 16, goal: { note: 'stronger' } });
  await repo.upsert([ep, buildDoseEvent({ episodeId: ep.id, date: '2026-01-08', taken: true }), buildDoseEvent({ episodeId: ep.id, date: '2026-01-15', taken: false })]);
  assert.deepEqual(adherenceSummary(repo.listByKind(Kind.DOSE)), { total: 2, taken: 1, missed: 1 });

  // 6. Training proposal is always a valid, safe plan.
  const plan = proposeSession({ equipment: ['bodyweight'] });
  assert.equal(validatePlan(plan).valid, true);
  assert.ok(!JSON.stringify(plan).toLowerCase().match(/kcal|calor|compensa/));

  // 7. Store survived every commit (reopen with same key).
  const repo2 = await new Repository(kv, 'pw').init();
  assert.equal(repo2.listByKind(Kind.OBSERVATION).length, 2);
  assert.equal(repo2.listByKind(Kind.EPISODE).length, 1);
});
