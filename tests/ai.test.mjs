// tests/ai.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryKV } from '../src/storage/kv.mjs';
import { Repository } from '../src/storage/repository.mjs';
import { setApiKey, getApiKey, hasApiKey, clearApiKey, redactForExport, looksLikeAnthropicKey, SECRETS_ID,
  setUpdaterToken, getUpdaterToken, hasUpdaterToken, clearUpdaterToken,
  stripSecretFields, SECRET_FIELD_NAMES } from '../src/ai/keys.mjs';
import { createClient, AiError, textOf } from '../src/ai/client.mjs';
import { parseModelJson, sanitizeText, assertShape, filterByAllowedIds, flagsMedicalDirective } from '../src/ai/guardrails.mjs';
import { setConsent, getConsent, assertConsent, ConsentRequiredError, ConsentScope } from '../src/ai/consent.mjs';
import { buildSystem, BASE_SYSTEM } from '../src/ai/system-prompt.mjs';

const KEY = 'sk-ant-api03-EXAMPLE1234567890';
async function freshRepo() { return new Repository(new MemoryKV(), 'pw').init(); }

// ---- key manager ----
test('api key: set/get/has/clear via encrypted store', async () => {
  const repo = await freshRepo();
  assert.equal(hasApiKey(repo), false);
  await setApiKey(repo, KEY);
  assert.equal(getApiKey(repo), KEY);
  assert.equal(hasApiKey(repo), true);
  await clearApiKey(repo);
  assert.equal(getApiKey(repo), null);
});

test('api key is NOT stored in plaintext in the KV blob', async () => {
  const kv = new MemoryKV();
  const repo = await new Repository(kv, 'pw').init();
  await setApiKey(repo, KEY);
  assert.ok(!(await kv.getItem('fc2_store')).includes(KEY));
});

test('redactForExport strips the secrets record', async () => {
  const repo = await freshRepo();
  await setApiKey(repo, KEY);
  const exported = redactForExport(repo.getSnapshot());
  assert.ok(!JSON.stringify(exported).includes(KEY));
  assert.ok(!exported.records[SECRETS_ID]);
});

test('B05/SEC-04: redactForExport deep-strips credentials leaked into non-secret records', () => {
  const snap = { records: {
    settings_secrets: { id: 'settings_secrets', kind: 'settings', data: { anthropicApiKey: 'AUDIT_SYNTHETIC_SECRET_A' } },
    kv_profile: { id: 'kv_profile', kind: 'app_kv', data: { k: 'profile', v: { name: 'Synthetic', apiKey: 'AUDIT_SYNTHETIC_SECRET_B', nested: { anthropicApiKey: 'AUDIT_SYNTHETIC_SECRET_C' }, pinHash: 'KEEP_HASH' } } },
    kv_weight: { id: 'kv_weight', kind: 'app_kv', data: { k: 'weight', v: [{ kg: 80 }] } },
  }};
  const out = redactForExport(snap);
  const s = JSON.stringify(out);
  assert.ok(!out.records.settings_secrets, 'secrets record removed');
  assert.ok(!s.includes('AUDIT_SYNTHETIC_SECRET_A'));
  assert.ok(!s.includes('AUDIT_SYNTHETIC_SECRET_B'), 'leaked apiKey stripped');
  assert.ok(!s.includes('AUDIT_SYNTHETIC_SECRET_C'), 'nested anthropicApiKey stripped');
  assert.ok(s.includes('Synthetic') && s.includes('80'), 'non-secret data preserved');
  assert.ok(s.includes('KEEP_HASH'), 'PIN hash preserved for restore (not an exportable credential)');
});

test('B05: stripSecretFields is idempotent, keeps the PIN hash, and ignores prototype keys', () => {
  const once = stripSecretFields({ a: 1, apiKey: 'x', deep: { anthropicApiKey: 'y', keep: 2 }, pinHash: 'h' });
  assert.deepEqual(once, { a: 1, deep: { keep: 2 }, pinHash: 'h' });
  assert.deepEqual(stripSecretFields(once), once);   // idempotent
  const poll = JSON.parse('{"__proto__":{"polluted":true},"apiKey":"z","ok":1}');
  const cleaned = stripSecretFields(poll);
  assert.equal(cleaned.apiKey, undefined);
  assert.equal(({}).polluted, undefined);            // no prototype pollution
  assert.ok(SECRET_FIELD_NAMES.includes('anthropicApiKey'));
});

test('FC21-H07: updater token set/get/has/clear, encrypted, and never exported', async () => {
  const TOK = 'ghp_SyntheticTokenForTestsOnly000000000000';
  const kv = new MemoryKV();
  const repo = await new Repository(kv, 'pw').init();
  assert.equal(hasUpdaterToken(repo), false);
  await setUpdaterToken(repo, TOK);
  assert.equal(getUpdaterToken(repo), TOK);
  assert.equal(hasUpdaterToken(repo), true);
  // not in the plaintext KV blob
  assert.ok(!(await kv.getItem('fc2_store')).includes(TOK));
  // stripped from exports/backups
  assert.ok(!JSON.stringify(redactForExport(repo.getSnapshot())).includes(TOK));
  // clearing the updater token leaves the API key untouched
  await setApiKey(repo, KEY);
  await clearUpdaterToken(repo);
  assert.equal(getUpdaterToken(repo), null);
  assert.equal(getApiKey(repo), KEY);
});

test('key format heuristic', () => {
  assert.ok(looksLikeAnthropicKey(KEY));
  assert.ok(!looksLikeAnthropicKey('nope'));
  assert.ok(!looksLikeAnthropicKey(''));
});

// ---- client (mock fetch) ----
function mockFetch(status, body, { throwErr } = {}) {
  const calls = [];
  const fn = async (url, opts) => {
    calls.push({ url, opts });
    if (throwErr) throw throwErr;
    return { status, ok: status >= 200 && status < 300, json: async () => body };
  };
  fn.calls = calls;
  return fn;
}

test('client sends correct headers and parses success', async () => {
  const fetchImpl = mockFetch(200, { content: [{ type: 'text', text: 'hola' }] });
  const client = createClient({ getKey: KEY, model: 'claude-x', fetchImpl });
  const res = await client.messages({ messages: [{ role: 'user', content: 'hi' }] });
  assert.equal(textOf(res), 'hola');
  const h = fetchImpl.calls[0].opts.headers;
  assert.equal(h['x-api-key'], KEY);
  assert.equal(h['anthropic-dangerous-direct-browser-access'], 'true');
  assert.ok(h['anthropic-version']);
});

test('client: missing key -> no_key, and key never leaks in errors', async () => {
  const client = createClient({ getKey: null, model: 'claude-x', fetchImpl: mockFetch(200, {}) });
  await assert.rejects(() => client.messages({ messages: [] }), (e) => e instanceof AiError && e.kind === 'no_key');
});

test('client maps HTTP statuses to error kinds', async () => {
  const cases = [[401, 'auth'], [403, 'auth'], [429, 'rate_limit'], [500, 'server'], [503, 'server'], [418, 'bad_response']];
  for (const [status, kind] of cases) {
    const client = createClient({ getKey: KEY, model: 'm', fetchImpl: mockFetch(status, {}) });
    await assert.rejects(() => client.messages({ messages: [] }), (e) => {
      assert.equal(e.kind, kind);
      assert.ok(!String(e.message).includes(KEY));   // key never in error text
      return true;
    });
  }
});

test('client maps network throw and abort', async () => {
  const net = createClient({ getKey: KEY, model: 'm', fetchImpl: mockFetch(0, {}, { throwErr: new Error('ECONNRESET') }) });
  await assert.rejects(() => net.messages({ messages: [] }), (e) => e.kind === 'network');
  const abortErr = Object.assign(new Error('aborted'), { name: 'AbortError' });
  const to = createClient({ getKey: KEY, model: 'm', fetchImpl: mockFetch(0, {}, { throwErr: abortErr }) });
  await assert.rejects(() => to.messages({ messages: [] }), (e) => e.kind === 'timeout');
});

// ---- guardrails ----
test('parseModelJson strips fences and junk', () => {
  assert.deepEqual(parseModelJson('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(parseModelJson('Sure! {"a":2} done'), { a: 2 });
  assert.throws(() => parseModelJson('no json here'));
});

test('FC21-DOC1: parseModelJson salvages a TRUNCATED response (model hit max_tokens mid-array)', () => {
  // A dense extraction response cut off mid-way through the third observation object. Strict
  // JSON.parse fails ("Expected ',' or ']' ..."); the repair must keep the COMPLETE objects and
  // close the structure — never fabricating values, only dropping the incomplete tail.
  const truncated =
    '{"documentType":"bia","observations":[' +
    '{"rawLabel":"Peso","originalValue":82.4,"source":{"quote":"Peso 82.4 kg"}},' +
    '{"rawLabel":"Masa grasa","originalValue":19.1,"source":{"quote":"Grasa 19.1 kg"}},' +
    '{"rawLabel":"Musculo esq","originalValue":34.';   // <- truncated here
  const obj = parseModelJson(truncated);                 // must not throw
  assert.equal(obj.documentType, 'bia');
  assert.ok(Array.isArray(obj.observations) && obj.observations.length >= 2);
  // the two fully-complete observations are preserved, intact and unaltered
  assert.equal(obj.observations[0].rawLabel, 'Peso');
  assert.equal(obj.observations[0].source.quote, 'Peso 82.4 kg');
  assert.equal(obj.observations[1].originalValue, 19.1);
  assert.equal(obj.observations[1].source.quote, 'Grasa 19.1 kg');
});

test('FC21-DOC1: parseModelJson salvages truncation INSIDE a string value', () => {
  const truncated =
    '{"documentType":"lab","observations":[' +
    '{"rawLabel":"HDL","originalValue":55,"source":{"quote":"HDL 55 mg/dL"}},' +
    '{"rawLabel":"LDL","originalValue":130,"source":{"quote":"LDL 130 mg/dL cita larga que se corto a la mit';
  const obj = parseModelJson(truncated);                 // must not throw
  assert.ok(obj.observations.length >= 1);
  assert.equal(obj.observations[0].rawLabel, 'HDL');     // the complete object survives intact
  assert.equal(obj.observations[0].source.quote, 'HDL 55 mg/dL');
});

test('FC21-DOC1: a valid (untruncated) response is unaffected by the repair path', () => {
  const good = '{"documentType":"bia","observations":[{"rawLabel":"Peso","originalValue":80,"source":{"quote":"80 kg"}}]}';
  const obj = parseModelJson(good);
  assert.equal(obj.observations.length, 1);
  assert.equal(obj.observations[0].originalValue, 80);
});

test('sanitizeText removes markup (XSS defense)', () => {
  assert.equal(sanitizeText('<img src=x onerror=alert(1)>hola'), 'hola');
  assert.equal(sanitizeText('<b>x</b>'), 'x');
  assert.equal(sanitizeText('5 < 10'), '5  10');   // stray bracket (no tag) stripped
});

test('assertShape enforces types/enums/limits (rejects bad AI output)', () => {
  assertShape({ score: 80, grade: 'B' }, { score: { type: 'number', required: true, min: 0, max: 100 }, grade: { type: 'string', enum: ['A', 'B', 'C'] } });
  assert.throws(() => assertShape({ grade: 'Z' }, { grade: { enum: ['A', 'B'] } }));
  assert.throws(() => assertShape({ score: 200 }, { score: { type: 'number', max: 100 } }));
  assert.throws(() => assertShape({}, { score: { required: true } }));
});

test('filterByAllowedIds drops findings with unknown/no references', () => {
  const allowed = ['obs_1', 'obs_2'];
  const { kept, dropped } = filterByAllowedIds([
    { claim: 'ok', basis: ['obs_1'] },
    { claim: 'bad ref', basis: ['obs_99'] },
    { claim: 'no ref' },
  ], allowed);
  assert.equal(kept.length, 1);
  assert.equal(dropped.length, 2);
});

test('flagsMedicalDirective catches dose instructions', () => {
  assert.ok(flagsMedicalDirective('You should increase your dose to 1.0 mg'));
  assert.ok(flagsMedicalDirective('sube la dosis a 1 mg'));
  assert.ok(!flagsMedicalDirective('Great hydration yesterday, keep walking.'));
});

// ---- consent ----
test('consent gate blocks until granted, and is revocable', async () => {
  const repo = await freshRepo();
  assert.equal(getConsent(repo, ConsentScope.AI_ANALYSIS), false);
  assert.throws(() => assertConsent(repo, ConsentScope.AI_ANALYSIS), ConsentRequiredError);
  await setConsent(repo, ConsentScope.AI_ANALYSIS, true);
  assert.equal(getConsent(repo, ConsentScope.AI_ANALYSIS), true);
  assertConsent(repo, ConsentScope.AI_ANALYSIS); // no throw
  await setConsent(repo, ConsentScope.AI_ANALYSIS, false);
  assert.throws(() => assertConsent(repo, ConsentScope.AI_ANALYSIS), ConsentRequiredError);
});

// ---- system prompt ----
test('system prompt carries the non-negotiable safety rules', () => {
  const sys = buildSystem('chat');
  assert.ok(sys.includes(BASE_SYSTEM));
  assert.ok(/no confiable/i.test(sys));         // documents are untrusted data
  assert.ok(/dosis|titulaci/i.test(sys));       // never dose/titration
  assert.ok(/Tarea: CHAT/.test(sys));           // task layer appended
});
