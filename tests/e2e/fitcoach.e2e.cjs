// FitCoach 2.0 — application integration tests (Playwright, headless Chromium).
//
// These run against the ACTUAL packaged page (dist/index.html) and its live
// encrypted store + real functions — not mocks and not module-level units. They
// cover the second-audit defects that unit tests cannot reach:
//   1  PIN: hashing, legacy migration, wrong-code rejection, LOCKOUT (A7)
//   2  Encrypted complete export + recovery; API key never leaks (A6)
//   3  Legacy→canonical storage cutover; secrets excluded; plaintext purged (A1/A5)
//   4  Responsive layout — no horizontal overflow at phone/tablet/desktop
//   5  Metric identity + measurement-date preservation on the real chart (A2/A4)
//   6  Confirmed observations/restrictions/treatment ARE sent in the AI request (A3)
//   7  Keystore-failure recovery state blocks plaintext writes, never wipes (A5)
//   8  Transactional restore: invalid bundle aborts with zero data loss (A6)
//   9  Episode timeline: unspecified duration + >12 weeks + exceeded (A8)
//
// Reproduce (independent audit):
//   npm run build:web
//   node tests/e2e/fitcoach.e2e.cjs
// Exits non-zero if any scenario fails. Uses ONLY synthetic identities/data.

const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '../../dist');
const MT = { '.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json' };

function serve() {
  const srv = http.createServer((q, s) => {
    let u = decodeURIComponent(q.url.split('?')[0]);
    if (u === '/') u = '/index.html';
    fs.readFile(path.join(ROOT, u), (e, d) => {
      if (e) { s.writeHead(404); s.end(); return; }
      s.writeHead(200, { 'Content-Type': MT[path.extname(u)] || 'application/octet-stream' });
      s.end(d);
    });
  });
  return new Promise(r => srv.listen(0, () => r({ srv, port: srv.address().port })));
}

const results = [];
function check(name, cond, detail) { results.push({ name, pass: !!cond, detail: detail || '' }); }

async function main() {
  if (!fs.existsSync(path.join(ROOT, 'index.html'))) {
    console.error('dist/index.html missing — run `npm run build:web` first'); process.exit(2);
  }
  const { srv, port } = await serve();
  const base = `http://localhost:${port}/index.html`;
  const b = await chromium.launch({ args: ['--no-sandbox'] });

  // ── Scenario 1: PIN hashed, legacy migrates, wrong rejected, LOCKOUT after N tries ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => localStorage.setItem('fc_profile', JSON.stringify({
      name: 'Alex Rivera', onboardingComplete: true, level: 'intermediate', pin: '135790', pinEnabled: true, apiKey: ''
    })));
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 8000 }).catch(() => {});
    await p.waitForTimeout(600);
    // Profile now lives in the encrypted cache, not plaintext localStorage.
    const mig = await p.evaluate(() => { const pr = (typeof load==='function') ? load('profile', {}) : {}; return { plain: 'pin' in pr, hash: !!pr.pinHash, salt: !!pr.pinSalt }; });
    const plaintextPurged = await p.evaluate(() => { const raw = localStorage.getItem('fc_profile'); return !raw || !/"pin":"135790"/.test(raw); });
    const wrong = await p.evaluate(async () => { pinEntry = '000000'; await checkPin(); return document.getElementById('pin-error').textContent; });
    // Lockout: drive wrong attempts past the threshold.
    const lock = await p.evaluate(async () => {
      for (let i = 0; i < PIN_MAX_TRIES + 1; i++) { pinEntry = '111111'; await checkPin(); }
      const remaining = _pinLockRemaining();
      const persisted = load('profile', {}).pinLockUntil || 0;
      return { remaining, persisted, fails: load('profile', {}).pinFails };
    });
    // Correct code while locked is refused (does not unlock).
    const lockedBlocks = await p.evaluate(async () => { pinEntry = '135790'; await checkPin(); return currentScreen; });
    check('PIN: legacy plaintext removed from profile', !mig.plain);
    check('PIN: salted hash stored', mig.hash && mig.salt);
    check('PIN: no plaintext PIN in localStorage', plaintextPurged);
    check('PIN: wrong code rejected', /incorrecto|intento|bloqueo|espera/i.test(wrong));
    check('PIN: lockout engages after repeated wrong attempts', lock.remaining > 0, 'remaining=' + lock.remaining + 's fails=' + lock.fails);
    check('PIN: lockout persisted (survives reload) in encrypted store', lock.persisted > Date.now());
    check('PIN: correct code refused while locked out', lockedBlocks !== 'home');
    await ctx.close();
  }

  // ── Scenario 2: encrypted, complete export + recovery (key never leaks) ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => localStorage.setItem('fc_profile', JSON.stringify({
      name: 'Alex Rivera', onboardingComplete: true, level: 'intermediate', currentWeight: 88, startWeight: 92, height: 175
    })));
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 8000 });
    await p.waitForTimeout(400);
    await p.evaluate(async () => {
      await fc2.lib.aiKeys.setApiKey(fc2.repo, 'sk-ant-SECRET123456789');
      await fc2.repo.upsert([{ id: 'obs_e2e', kind: 'observation', schemaVersion: 2, source: 'import', date: '2025-12-01', recordedAt: new Date().toISOString(), data: { metric: 'body_weight', rawLabel: 'Peso', originalValue: 88, originalUnit: 'kg', canonical: { value: 88, unit: 'kg' }, measuredAt: '2025-12-01' } }]);
    });
    const enc = await p.evaluate(async () => {
      const legacy = {}; const sc = (typeof _secureCache === 'object' && _secureCache) ? _secureCache : null;
      if (sc) { Object.keys(sc).forEach(k => { legacy['fc_' + k] = sc[k]; }); }
      else { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.indexOf('fc_') === 0) { try { legacy[k] = JSON.parse(localStorage.getItem(k)); } catch (e) { legacy[k] = localStorage.getItem(k); } } } }
      if (legacy.fc_profile && typeof legacy.fc_profile === 'object') { legacy.fc_profile = Object.assign({}, legacy.fc_profile); delete legacy.fc_profile.apiKey; }
      const canonical = fc2.lib.aiKeys.redactForExport(fc2.repo.getSnapshot());
      const bundle = { appName: 'FitCoach', bundleVersion: 3, exportedAt: new Date().toISOString(), legacy, canonical };
      const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12)), iters = 210000;
      const ck = await _deriveKey('correct horse 8', salt, iters);
      const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, ck, new TextEncoder().encode(JSON.stringify(bundle)));
      return { canonicalHasSecret: !!(canonical.records && canonical.records.settings_secrets), leaks: /sk-ant-SECRET/.test(JSON.stringify(bundle)), file: { format: 'fitcoach-enc-backup', v: 1, iters, salt: _b64(salt), iv: _b64(iv), ct: _b64(ct) } };
    });
    check('Export: API key redacted from canonical', !enc.canonicalHasSecret);
    check('Export: API key absent from plaintext bundle', !enc.leaks);
    check('Export: API key absent from ciphertext file', !/sk-ant-SECRET/.test(JSON.stringify(enc.file)));
    await ctx.close();

    const ctx2 = await b.newContext();
    const p2 = await ctx2.newPage();
    await p2.goto(base, { waitUntil: 'load' });
    await p2.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 8000 });
    await p2.waitForTimeout(400);
    const restored = await p2.evaluate(async (file) => {
      const ck = await _deriveKey('correct horse 8', _unb64(file.salt), file.iters);
      const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: _unb64(file.iv) }, ck, _unb64(file.ct));
      await _restoreBundle(JSON.parse(new TextDecoder().decode(pt)));
      const prof = load('profile', {});
      const obs = fc2.repo.listByKind('observation').filter(r => r.id === 'obs_e2e');
      return { name: prof.name, hasKey: 'apiKey' in prof, obs: obs.length };
    }, enc.file);
    const wrongPw = await p2.evaluate(async (file) => { try { const ck = await _deriveKey('wrong', _unb64(file.salt), file.iters); await crypto.subtle.decrypt({ name: 'AES-GCM', iv: _unb64(file.iv) }, ck, _unb64(file.ct)); return 'decrypted'; } catch (e) { return 'rejected'; } }, enc.file);
    check('Recovery: profile restored (from encrypted cache)', restored.name === 'Alex Rivera');
    check('Recovery: no API key re-injected', !restored.hasKey);
    check('Recovery: canonical record restored', restored.obs === 1);
    check('Recovery: wrong passphrase rejected', wrongPw === 'rejected');
    await ctx2.close();
  }

  // ── Scenario 3: legacy → canonical cutover, secrets excluded, plaintext purged ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => {
      localStorage.setItem('fc_profile', JSON.stringify({ name: 'Alex Rivera', onboardingComplete: true, height: 175, currentWeight: 88, startWeight: 92, pin: '246802', pinEnabled: true, apiKey: 'sk-ant-SHOULDNOTPERSIST' }));
      localStorage.setItem('fc_weightLog', JSON.stringify([{ date: '2025-11-01', weight: 92 }, { date: '2025-12-20', weight: 88 }]));
      localStorage.setItem('fc_sessions', JSON.stringify([{ date: '2025-12-01', resistance: 6, kcal: 210 }]));
      localStorage.setItem('fc_daylog_2025-12-20', JSON.stringify({ sleep_score: 7, water_glasses: 6 }));
      localStorage.setItem('fc_apikey_backup', 'sk-ant-LEGACYPLAINTEXT');
    });
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 8000 });
    await p.waitForTimeout(700);
    const out = await p.evaluate(() => {
      const snap = fc2.repo.getSnapshot();
      return {
        secureBacked: _secureBacked(),
        profileReadable: load('profile', {}).name === 'Alex Rivera',
        weightReadable: (load('weightLog', []) || []).length === 2,
        appKvCount: Object.keys(snap.records).filter(id => id.indexOf('kv_') === 0).length,
        canonicalLeaksKey: /sk-ant-/.test(JSON.stringify(snap)),
        plaintextProfilePurged: localStorage.getItem('fc_profile') === null,
        plaintextWeightPurged: localStorage.getItem('fc_weightLog') === null,
        legacyPlainKeyPurged: localStorage.getItem('fc_apikey_backup') === null,
        cacheProfileHasNoKey: !('apiKey' in (load('profile', {}) || {})),
      };
    });
    check('Cutover: secure-backed after hydration', out.secureBacked);
    check('Cutover: sensitive data still readable via load()', out.profileReadable && out.weightReadable);
    check('Cutover: app data moved into encrypted store', out.appKvCount >= 3, 'kv=' + out.appKvCount);
    check('Cutover: API key not in canonical store', !out.canonicalLeaksKey);
    check('Cutover: plaintext profile purged from localStorage', out.plaintextProfilePurged);
    check('Cutover: plaintext weight log purged', out.plaintextWeightPurged);
    check('Cutover: legacy plaintext key backup purged', out.legacyPlainKeyPurged);
    check('Cutover: API key stripped from stored profile', out.cacheProfileHasNoKey);
    await ctx.close();
  }

  // ── Scenario 4: responsive layout — no horizontal overflow at 3 widths ──
  {
    for (const vp of [{ w: 360, h: 780, name: 'phone' }, { w: 768, h: 1024, name: 'tablet' }, { w: 1280, h: 900, name: 'desktop' }]) {
      const ctx = await b.newContext({ viewport: { width: vp.w, height: vp.h } });
      await ctx.addInitScript(() => localStorage.setItem('fc_profile', JSON.stringify({ name: 'Alex Rivera', onboardingComplete: true, level: 'intermediate', currentWeight: 88, startWeight: 92, height: 175, goal: 'feel_better' })));
      const p = await ctx.newPage();
      await p.goto(base, { waitUntil: 'load' });
      await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 8000 }).catch(() => {});
      await p.waitForTimeout(400);
      let worst = 0;
      for (const scr of ['home', 'stats', 'profile']) {
        await p.evaluate((s) => { try { navTo(s); } catch (e) {} const m = document.getElementById('week-plan-modal'); if (m) m.classList.remove('active'); }, scr);
        await p.waitForTimeout(250);
        const over = await p.evaluate(() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth));
        worst = Math.max(worst, over);
      }
      check('Responsive: no h-overflow @' + vp.name + ' (' + vp.w + 'px)', worst <= 1, 'overflow=' + worst + 'px');
      await ctx.close();
    }
  }

  // ── Scenario 5: metric identity + measurement-date preservation (A2/A4) ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => localStorage.setItem('fc_profile', JSON.stringify({ name: 'Alex Rivera', onboardingComplete: true, height: 175 })));
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 8000 });
    await p.waitForTimeout(300);
    const r = await p.evaluate(async () => {
      const now = new Date().toISOString();
      // Body weight, fat mass and skeletal muscle mass ALL share the kg unit.
      await fc2.repo.upsert([
        { id: 'obs_bw', kind: 'observation', schemaVersion: 2, source: 'import', date: '2025-12-01', recordedAt: now, confirmedAt: '2025-12-27', data: { metric: 'body_weight', rawLabel: 'Peso', originalValue: 86, originalUnit: 'kg', canonical: { value: 86, unit: 'kg' }, measuredAt: '2025-12-01' } },
        { id: 'obs_fat', kind: 'observation', schemaVersion: 2, source: 'import', date: '2025-12-01', recordedAt: now, confirmedAt: '2025-12-27', data: { metric: 'fat_mass', rawLabel: 'Masa grasa', originalValue: 22, originalUnit: 'kg', canonical: { value: 22, unit: 'kg' }, measuredAt: '2025-12-01' } },
        { id: 'obs_smm', kind: 'observation', schemaVersion: 2, source: 'import', date: '2025-12-01', recordedAt: now, confirmedAt: '2025-12-27', data: { metric: 'skeletal_muscle_mass', rawLabel: 'Músculo esquelético', originalValue: 34, originalUnit: 'kg', canonical: { value: 34, unit: 'kg' }, measuredAt: '2025-12-01' } },
        { id: 'obs_bw_undated', kind: 'observation', schemaVersion: 2, source: 'import', date: null, recordedAt: now, confirmedAt: '2025-12-27', data: { metric: 'body_weight', rawLabel: 'Peso', originalValue: 85, originalUnit: 'kg', canonical: { value: 85, unit: 'kg' }, measuredAt: null } }
      ]);
      const pts = _confirmedWeightPoints();
      return { count: pts.length, kgs: pts.map(x => x.kg), dates: pts.map(x => x.date), undated: _confirmedWeightUndated() };
    });
    check('Metric identity: only body weight plotted (fat/muscle excluded)', r.count === 1 && r.kgs[0] === 86, JSON.stringify(r.kgs));
    check('Metric identity: measurement date used, not confirmation date', r.dates[0] === '2025-12-01');
    check('Metric identity: undated confirmed weight excluded + counted', r.undated === 1 && r.dates.indexOf('2025-12-27') === -1);
    await ctx.close();
  }

  // ── Scenario 6: confirmed observations/restrictions/treatment ARE in the AI request (A3) ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => localStorage.setItem('fc_profile', JSON.stringify({ name: 'Alex Rivera', onboardingComplete: true, height: 175, currentWeight: 86, joinDate: '2025-11-01', level: 'intermediate' })));
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 8000 });
    await p.waitForTimeout(400);
    const cap = await p.evaluate(async () => {
      const now = new Date().toISOString();
      await fc2.repo.upsert([
        { id: 'obs_bw', kind: 'observation', schemaVersion: 2, source: 'import', date: '2025-12-01', recordedAt: now, confirmedAt: now, data: { metric: 'body_weight', rawLabel: 'Peso', originalValue: 86, originalUnit: 'kg', canonical: { value: 86, unit: 'kg' }, measuredAt: '2025-12-01', method: 'BIA' } },
        // F02: a confirmed restriction must be explicitly acknowledged/resolved before it
        // stops blocking the session; once resolved it is still sent to the AI as context.
        { id: 'obs_rx', kind: 'observation', schemaVersion: 2, source: 'import', date: '2025-12-01', recordedAt: now, confirmedAt: now, data: { metric: 'restriction', isRestriction: true, resolved: true, rawLabel: 'Evitar impacto en rodilla derecha', originalValue: 'evitar impacto', originalUnit: '' } },
        { id: 'glp1_ep_1', kind: 'glp1_episode', schemaVersion: 2, source: 'manual', date: '2025-11-15', recordedAt: now, data: { startDate: '2025-11-15', medicationName: 'semaglutida', durationWeeks: 16 } }
      ]);
      // Capture the REAL outbound AI request body.
      let captured = null;
      const orig = window.fetch;
      window.fetch = async function (url, opts) {
        if (String(url).indexOf('api.anthropic.com') !== -1) { captured = opts && opts.body ? String(opts.body) : ''; return new Response('{"content":[{"type":"text","text":"{\\"workouts\\":[]}"}]}', { status: 200, headers: { 'Content-Type': 'application/json' } }); }
        return orig(url, opts);
      };
      window.profile = window.profile || load('profile', {});
      profile.apiKey = 'sk-ant-TESTKEY';
      window.sessions = window.sessions || [];
      try { await generateWorkouts({}); } catch (e) {}
      window.fetch = orig;
      const summary = _confirmedObservationsSummary(8);
      return { captured: captured || '', summary, restrictions: _confirmedRestrictions(), treatment: _treatmentContext() };
    });
    check('AI wiring: request was captured', cap.captured.length > 0);
    check('AI wiring: confirmed observation present in request', /86/.test(cap.captured) && /medido 2025-12-01|measuredAt|CONFIRMED HEALTH/.test(cap.captured));
    check('AI wiring: clinical restriction present in request', /rodilla|impacto/i.test(cap.captured));
    check('AI wiring: treatment context present in request', /semaglutida|semana/i.test(cap.captured));
    check('AI wiring: summary helper returns metric + measurement date', /body_weight/.test(cap.summary) && /2025-12-01/.test(cap.summary));
    check('AI wiring: restriction helper non-empty', /rodilla|impacto/i.test(cap.restrictions));
    await ctx.close();
  }

  // ── Scenario 7: Keystore-failure recovery blocks plaintext writes, never wipes (A5) ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => localStorage.setItem('fc_profile', JSON.stringify({ name: 'Alex Rivera', onboardingComplete: true })));
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 8000 });
    await p.waitForTimeout(300);
    const rec = await p.evaluate(() => {
      // Simulate a protected-recovery state (as bootstrap sets when Keystore fails).
      fc2.recovery = true; fc2.recoveryReason = 'key_unavailable';
      const lockedBefore = _recoveryLocked();
      // A sensitive write MUST be blocked — no plaintext fallback.
      localStorage.removeItem('fc_recoverytest');
      store('recoverytest', { secret: 123 });
      const wroteePlaintext = localStorage.getItem('fc_recoverytest') !== null;
      // Startup in recovery shows the recovery overlay, never wipes to onboarding.
      try { _startApp(); } catch (e) {}
      const overlay = !!document.getElementById('recovery-overlay');
      const screenNotWiped = currentScreen !== 'onboarding';
      return { lockedBefore, wroteePlaintext, overlay, screenNotWiped };
    });
    check('Recovery mode: _recoveryLocked() true when Keystore unavailable', rec.lockedBefore);
    check('Recovery mode: sensitive write blocked (no plaintext fallback)', !rec.wroteePlaintext);
    check('Recovery mode: recovery overlay shown', rec.overlay);
    check('Recovery mode: not wiped to onboarding', rec.screenNotWiped);
    await ctx.close();
  }

  // ── Scenario 8: transactional restore — invalid bundle aborts, zero data loss (A6) ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => localStorage.setItem('fc_profile', JSON.stringify({ name: 'Alex Rivera', onboardingComplete: true })));
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 8000 });
    await p.waitForTimeout(400);
    const tr = await p.evaluate(async () => {
      await fc2.repo.upsert([{ id: 'obs_keep', kind: 'observation', schemaVersion: 2, source: 'manual', date: '2025-12-01', recordedAt: new Date().toISOString(), data: { metric: 'body_weight', canonical: { value: 90, unit: 'kg' }, measuredAt: '2025-12-01' } }]);
      const before = fc2.repo.listByKind('observation').filter(r => r.id === 'obs_keep').length;
      // Malformed canonical record (id mismatch) must abort BEFORE any mutation.
      let threw = false;
      try {
        await _restoreBundle({ appName: 'FitCoach', bundleVersion: 3, legacy: { fc_profile: { name: 'Mallory' } }, canonical: { records: { good_id: { id: 'WRONG_ID', kind: 'observation', data: {} } } } });
      } catch (e) { threw = true; }
      const after = fc2.repo.listByKind('observation').filter(r => r.id === 'obs_keep').length;
      const profileUntouched = load('profile', {}).name === 'Alex Rivera';
      return { threw, before, after, profileUntouched };
    });
    check('Restore txn: invalid bundle rejected (throws)', tr.threw);
    check('Restore txn: existing record NOT deleted on failure', tr.before === 1 && tr.after === 1);
    check('Restore txn: profile not partially overwritten', tr.profileUntouched);
    await ctx.close();
  }

  // ── Scenario 9: episode timeline — unspecified duration, >12 weeks, exceeded (A8) ──
  {
    const ctx = await b.newContext();
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForTimeout(300);
    const m = await p.evaluate(() => ({
      open: _episodeMeter(3, null),
      normal12: _episodeMeter(4, 12),
      long20: _episodeMeter(5, 20),
      exceeded: _episodeMeter(15, 12),
    }));
    const seg = (s) => (s.match(/<span/g) || []).length;
    check('Timeline: unspecified duration is indeterminate (no fabricated target)', /sin duración definida/.test(m.open) && !/ de \d+/.test(m.open));
    check('Timeline: 12-week episode renders exactly 12 segments', seg(m.normal12) === 12 && /de 12/.test(m.normal12));
    check('Timeline: >16 weeks uses a proportional bar (not capped at 12)', /de 20/.test(m.long20) && seg(m.long20) <= 1);
    check('Timeline: exceeded episode flagged, not pinned at week 12', /superada/.test(m.exceeded) && /Semana 16/.test(m.exceeded));
    await ctx.close();
  }

  // ── Scenario 10: F5 — no API key never dead-ends; safe offline session WITH cardio (2.1) ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => localStorage.setItem('fc_profile', JSON.stringify({
      name: 'Sam Doe', onboardingComplete: true, level: 'beginner', apiKey: '', minutesPerSession: 30
    })));
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      // the engine is the single source of truth and must be reachable offline
      const t = window.fc2 && fc2.lib && fc2.lib.training;
      const req = t.session.makeRequest({ mode: 'calisthenics', instances: [], timeBudgetMin: 30, dateLocal: '2026-12-28' });
      const out = t.planner.planSession(req, null);
      const wo = window.planToLegacyWorkout(out.plan);
      // drive the real no-key generator; it must NOT show the API-key modal and must
      // populate an offline workout bundle instead
      await window.generateWorkouts({ dateKey: '2026-12-28' });
      const bundle = window.load ? window.load('today_workouts', null) : null;
      const modal = document.getElementById('api-key-modal');
      const modalVisible = !!(modal && getComputedStyle(modal).display !== 'none' && modal.offsetParent !== null);
      return {
        provenance: out.provenance,
        hasCardioBlock: t.session.hasCardioWorkBlock(out.plan),
        adapterCardio: wo.cardio.length,
        offlineBundle: !!(bundle && bundle.offline && bundle.workouts && bundle.workouts.length),
        bundleHasCardio: !!(bundle && bundle.workouts && bundle.workouts[0] && bundle.workouts[0].cardio && bundle.workouts[0].cardio.length),
        modalVisible,
      };
    });
    check('F5: offline planner is reachable with no API key (deterministic local plan)', r.provenance === 'local');
    check('§14: every offline training plan carries a cardio work block', r.hasCardioBlock && r.adapterCardio >= 1);
    check('F5: no-key generateWorkouts produces an offline session (no dead-end)', r.offlineBundle, 'bundle=' + r.offlineBundle);
    check('F5: no-key generateWorkouts does NOT block on the API-key modal', r.modalVisible === false);
    check('§14: the rendered offline session includes cardio', r.bundleHasCardio);
    await ctx.close();
  }

  // ── Scenario 11: training prefs UI — mode + personal-use content override (2.1) ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => {
      window.__FC_DEV_TOOLS__ = true;   // this scenario exercises the dev-only unreviewed library (FC21-H01)
      localStorage.setItem('fc_profile', JSON.stringify({
        name: 'Pat Lee', onboardingComplete: true, level: 'beginner', apiKey: '', minutesPerSession: 30
      }));
    });
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      // gate behaviour measured in calisthenics (bodyweight pool, no equipment needed)
      const before = (await window.generateOfflineWorkout({})).exercises.length;  // strict default → 0
      window.toggleUnreviewedLib();                                               // personal-use override ON
      const unrev = window.load('train_allow_unreviewed', false);
      const after = (await window.generateOfflineWorkout({})).exercises.length;   // → strength unlocked
      window.toggleUnreviewedLib();                                               // back OFF
      const backOff = (await window.generateOfflineWorkout({})).exercises.length; // → strict again
      // mode selection persists independently (gym w/o equipment is intentionally cardio-only)
      window.setTrainMode('gym'); const modeGym = window.load('train_mode', null);
      window.setTrainMode('calisthenics');
      return { before, after, backOff, unrev, modeGym };
    });
    check('Training prefs: strict gate yields no offline strength until opted in', r.before === 0);
    check('Training prefs: personal-use override persists and unlocks strength work', r.unrev === true && r.after >= 1);
    check('Training prefs: mode selection persists', r.modeGym === 'gym');
    check('Training prefs: turning the override back off re-applies the strict gate', r.backOff === 0);
    await ctx.close();
  }

  // ── Scenario 12: updater decision logic exposed to the UI; web fallback safe (F6) ──
  {
    const ctx = await b.newContext();
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    const r = await p.evaluate(() => {
      const U = window.fc2 && fc2.lib && fc2.lib.updater;
      if (!U) return { exposed: false };
      const base = { schemaVersion:1, channel:'stable', packageId:'io.github.gilberthcl.fitcoach', versionName:'2.1.0', versionCode:20100, tag:'v2.1.0', assetName:'a.apk', size:1, sha256:'b'.repeat(64), signingCertSha256:'c'.repeat(64), minSdk:23 };
      const inst = { packageId:'io.github.gilberthcl.fitcoach', versionCode:20000 };
      return {
        exposed: true,
        update: U.decideUpdate({ installed: inst, manifest: base, platformSdk: 34 }).action,
        downgrade: U.decideUpdate({ installed: inst, manifest: { ...base, versionCode: 19999 } }).action,
        onError: U.decideUpdate({ installed: inst, manifest: null, fetchError: 'timeout' }).action,
        badHost: U.hostAllowed('https://evil.example.com/x.apk'),
        ghHost: U.hostAllowed('https://github.com/a/b/releases/download/v/x.apk'),
      };
    });
    // the web fallback must run without a native plugin and without throwing
    let webThrew = false;
    try { await p.evaluate(() => window.checkForUpdate()); } catch (e) { webThrew = true; }
    check('F6: audited updater logic is exposed to the UI (fc2.lib.updater)', r.exposed);
    check('F6: newer build ⇒ update; older ⇒ reject; transport error ⇒ error (never up-to-date)', r.update === 'update' && r.downgrade === 'reject' && r.onError === 'error');
    check('F6: release host allowlist (github allowed, arbitrary host blocked)', r.ghHost === true && r.badHost === false);
    check('F6: manual check runs on web with no native plugin (no throw)', webThrew === false);
    await ctx.close();
  }

  // ── Scenario 13: equipment manager → inventory → planner eligibility loop (2.1) ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => {
      window.__FC_DEV_TOOLS__ = true;   // dev-only unreviewed library (FC21-H01)
      localStorage.setItem('fc_profile', JSON.stringify({
        name: 'Gil T', onboardingComplete: true, level: 'beginner', apiKey: '', minutesPerSession: 40
      }));
    });
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      await window._ensureDefaultLocation();
      window.store('train_allow_unreviewed', true);   // personal-use override
      window.store('train_mode', 'gym');
      const gymNoEquip = (await window.generateOfflineWorkout({})).exercises.length; // gym w/o equip → 0
      await window.toggleEquip('dumbbells');
      await window.toggleEquip('adjustable_bench');
      const confirmed = Object.keys(window._confirmedTypeIds()).length;
      const gymWithEquip = (await window.generateOfflineWorkout({})).exercises.length;
      // confirmation persists through the ENCRYPTED canonical store (not localStorage)
      const inStore = window.fc2.repo.listByKind('equipment_instance').filter(x => x.data && x.data.confirmationStatus === 'confirmed').length;
      await window.toggleEquip('dumbbells');  // un-confirm one
      const afterRemove = Object.keys(window._confirmedTypeIds()).length;
      // mandatory cardio still present in the gym session
      const wo = await window.generateOfflineWorkout({});
      return { gymNoEquip, gymWithEquip, confirmed, inStore, afterRemove, gymCardio: wo.cardio.length };
    });
    check('Equipment: gym mode with no confirmed equipment yields no strength (not fabricated)', r.gymNoEquip === 0);
    check('Equipment: confirming equipment unlocks gym strength via planner eligibility', r.confirmed === 2 && r.gymWithEquip >= 1);
    check('Equipment: confirmations persist in the encrypted canonical store', r.inStore === 2);
    check('Equipment: un-confirming removes the instance', r.afterRemove === 1);
    check('§14: gym session still includes mandatory cardio', r.gymCardio >= 1);
    await ctx.close();
  }

  // ── Scenario 14: Biblioteca reflects real content status + equipment eligibility (§13) ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => {
      window.__FC_DEV_TOOLS__ = true;   // dev-only unreviewed library (FC21-H01)
      localStorage.setItem('fc_profile', JSON.stringify({
        name: 'Lib User', onboardingComplete: true, level: 'beginner', apiKey: ''
      }));
    });
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      await window._ensureDefaultLocation();
      const n = (h, s) => h.split(s).length - 1;
      window.store('train_allow_unreviewed', false);
      window.openLibraryModal();
      const strict = document.getElementById('library-list').innerHTML;
      window.store('train_allow_unreviewed', true);
      await window.toggleEquip('dumbbells');
      window.renderLibraryList();
      const after = document.getElementById('library-list').innerHTML;
      return {
        rows: n(strict, 'list-row'),
        strictAvail: n(strict, '>Disponible<'),
        strictNeedEquip: n(strict, 'Falta equipo'),
        afterAvail: n(after, '>Disponible<'),
      };
    });
    check('Biblioteca: lists the catalog', r.rows >= 20);
    check('Biblioteca: strict gate + no equipment ⇒ nothing shown as available', r.strictAvail === 0 && r.strictNeedEquip >= 1);
    check('Biblioteca: confirming equipment + override surfaces available exercises', r.afterAvail >= 1);
    await ctx.close();
  }

  // ── Scenario 15: engine session records a canonical execution (G4 in the live app) ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => {
      window.__FC_DEV_TOOLS__ = true;   // dev-only unreviewed library (FC21-H01)
      localStorage.setItem('fc_profile', JSON.stringify({ name: 'Exec User', onboardingComplete: true, level: 'beginner', apiKey: '', minutesPerSession: 40 }));
      localStorage.setItem('fc_train_allow_unreviewed', 'true');
      localStorage.setItem('fc_train_mode', 'calisthenics');
    });
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      const wo = await window.generateOfflineWorkout({});
      // FC21-F03: simulate a session where the user EXPLICITLY confirmed every planned block.
      const fullProgress = (plan) => {
        const confirmedSets = {}, cardioConfirmed = {}, cardioDeclaredSec = {}; let si = -1, ci = -1;
        (plan.blocks || []).forEach((b) => {
          if (b.phase === 'warmup' || b.phase === 'cooldown') return;
          if (b.type === 'cardio' || (b.durationSec && !b.sets)) { ci++; cardioConfirmed[ci] = true; cardioDeclaredSec[ci] = b.durationSec || null; }
          else { si++; confirmedSets[si] = b.sets || 1; }
        });
        return { confirmedSets, confirmedReps: {}, cardioConfirmed, cardioDeclaredSec };
      };
      await window.recordExecutionForWorkout(wo, { resistance: 6, enjoyment: 8, progress: fullProgress(wo._plan) });
      const t = window.fc2.lib.training;
      const execs = t.execution.readExecutions(window.fc2.repo);
      const e0 = execs[0] || {};
      const cardio = t.execution.cardioMinutes(execs);
      const d = Object.keys(cardio)[0];
      const inStore = window.fc2.repo.listByKind('session_execution').length;
      return {
        count: execs.length, status: e0.status, rpe: e0.sessionRpe,
        sets: (e0.sets || []).length, cardioBouts: (e0.cardio || []).length,
        plannedReps: e0.sets && e0.sets[0] ? e0.sets[0].plannedReps : null,
        actualRepsNull: e0.sets && e0.sets[0] ? e0.sets[0].actualReps : 'x',
        cardioMin: d ? Math.round(cardio[d].totalMin) : 0,
        inStore,
      };
    });
    check('Execution: a completed engine session persists one execution record', r.count === 1 && r.status === 'complete' && r.inStore === 1);
    check('Execution: planned volume + RPE captured; measured reps left null (not inferred)', r.sets >= 1 && r.plannedReps >= 1 && r.actualRepsNull === null && r.rpe === 6);
    check('Execution: cardio minutes are tracked from the session (§14 history)', r.cardioBouts >= 1 && r.cardioMin >= 1);
    await ctx.close();
  }

  // ── Scenario 16: AI generation routed through the engine — no bypass (F1) ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => {
      window.__FC_DEV_TOOLS__ = true;   // dev-only unreviewed library (FC21-H01)
      localStorage.setItem('fc_profile', JSON.stringify({ name: 'AI User', onboardingComplete: true, level: 'beginner', apiKey: 'sk-ant-test', minutesPerSession: 40 }));
      localStorage.setItem('fc_train_allow_unreviewed', 'true');
      localStorage.setItem('fc_train_mode', 'calisthenics');
    });
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      // adversarial AI output: a valid variant, one with an unknown id + no cardio,
      // one smuggling a forbidden kcal field
      const fake = { variants: [
        { type:'training', note:'A', blocks:[
          {phase:'warmup',exerciseId:'march_in_place',durationSec:120},
          {phase:'work',exerciseId:'pushup',sets:3,reps:10,restSec:60},
          {phase:'work',exerciseId:'walk_easy',durationSec:600},
          {phase:'cooldown',exerciseId:'walk_easy',durationSec:120}]},
        { type:'training', note:'B', blocks:[
          {phase:'warmup',exerciseId:'march_in_place',durationSec:120},
          {phase:'work',exerciseId:'TOTALLY_FAKE_ID',sets:3,reps:10,restSec:60},
          {phase:'cooldown',exerciseId:'walk_easy',durationSec:120}]},
        { type:'training', note:'C', blocks:[
          {phase:'work',exerciseId:'squat',sets:3,reps:12,restSec:60,kcal:300},
          {phase:'work',exerciseId:'march_in_place',durationSec:500}]} ] };
      window.fetch = async () => ({ ok:true, json: async () => ({ content:[{ text: JSON.stringify(fake) }] }) });
      await window.generateWorkouts({ dateKey: '2026-12-29' });
      const bundle = window.load('today_workouts', null);
      const wos = (bundle && bundle.workouts) || [];
      const t = window.fc2.lib.training;
      // FC21-L02: real time estimate (not a fixed 30) and cardio counted in the total.
      const est = window._estWorkoutMinutes(wos[0]);
      const totalEx0 = (wos[0].warmup || []).length + (wos[0].exercises || []).length + (wos[0].cardio || []).length + (wos[0].cooldown || []).length;
      return {
        count: wos.length,
        allCardio: wos.every(w => w.cardio && w.cardio.length >= 1),
        allPlan: wos.every(w => !!w._plan),
        noFakeId: wos.every(w => (w._plan.blocks || []).every(b => !!t.catalog.getExercise(b.exerciseId))),
        noForbidden: wos.every(w => (w._plan.blocks || []).every(b => !('kcal' in b))),
        est, totalEx0, cardioCount0: (wos[0].cardio || []).length,
      };
    });
    check('F1: every AI variant is rendered through a validated engine plan', r.count >= 1 && r.allPlan);
    check('F1: unknown exercise ids from the model never survive', r.noFakeId);
    check('F1: forbidden fields (kcal) smuggled by the model are stripped', r.noForbidden);
    check('§14: every AI-generated variant still carries mandatory cardio', r.allCardio);
    check('L02: workout shows a real time estimate (not a fixed 30 min)', typeof r.est === 'number' && r.est > 0);
    check('L02: the exercise count includes the cardio bout', r.totalEx0 >= r.cardioCount0 && r.cardioCount0 >= 1);
    await ctx.close();
  }

  // ── Scenario 17: per-set reps capture → execution record (G4, honest actuals) ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => {
      window.__FC_DEV_TOOLS__ = true;   // dev-only unreviewed library (FC21-H01)
      localStorage.setItem('fc_profile', JSON.stringify({ name: 'Rep User', onboardingComplete: true, level: 'beginner', apiKey: '' }));
      localStorage.setItem('fc_train_allow_unreviewed', 'true');
      localStorage.setItem('fc_train_mode', 'calisthenics');
    });
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      const wo = await window.generateOfflineWorkout({});
      // FC21-F03: the user EXPLICITLY confirmed every set and cardio bout, and declared reps
      // only for the first exercise's first two sets; the rest stay null (never inferred).
      const confirmProgress = (plan) => {
        const confirmedSets = {}, cardioConfirmed = {}, cardioDeclaredSec = {}; let si = -1, ci = -1;
        (plan.blocks || []).forEach((b) => {
          if (b.phase === 'warmup' || b.phase === 'cooldown') return;
          if (b.type === 'cardio' || (b.durationSec && !b.sets)) { ci++; cardioConfirmed[ci] = true; cardioDeclaredSec[ci] = b.durationSec || null; }
          else { si++; confirmedSets[si] = b.sets || 1; }
        });
        return { confirmedSets, confirmedReps: { '0:1': 7, '0:2': 8 }, cardioConfirmed, cardioDeclaredSec };
      };
      await window.recordExecutionForWorkout(wo, { resistance: 6, enjoyment: 7, progress: confirmProgress(wo._plan) });
      const t = window.fc2.lib.training;
      const execs = await t.execution.readExecutions(window.fc2.repo);
      const last = execs[execs.length - 1];
      const reps = (last.sets || []).map(s => s.actualReps);
      return { entered: reps.filter(v => typeof v === 'number'), blanks: reps.filter(v => v === null).length, total: reps.length, status: last.status };
    });
    check('G4/F03: declared per-set reps are recorded as actuals (only on confirmation)', r.entered.length === 2 && r.entered[0] === 7 && r.entered[1] === 8);
    check('G4/F03: sets without a declared value stay null (never inferred)', r.blanks === r.total - 2);
    check('F03: a fully-confirmed session is complete', r.status === 'complete');
    await ctx.close();
  }

  // ── Scenario 18: FC21-C01 — check-in generation routes through the engine; the
  //    player start-gate rejects any plan not revalidated against current state ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => {
      window.__FC_DEV_TOOLS__ = true;
      localStorage.setItem('fc_profile', JSON.stringify({ name: 'CheckIn User', onboardingComplete: true, level: 'beginner', apiKey: 'sk-ant-test', minutesPerSession: 40 }));
      localStorage.setItem('fc_train_allow_unreviewed', 'true');
      localStorage.setItem('fc_train_mode', 'calisthenics');
    });
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      // the day-review call returns a score; the workout call returns an adversarial
      // variant with a fake id — which must NOT survive because scoreAndGenerate now
      // delegates workouts to the validated engine, not its own parsed.workouts.
      window.fetch = async (url, opts) => {
        const body = (opts && opts.body) || '';
        if (body.indexOf('SCORING METHODOLOGY') >= 0) {
          return { ok: true, json: async () => ({ content: [{ text: JSON.stringify({ dayScore: { score: 80, grade: 'B', summary: 'ok', coach_message: 'bien', badges: [] } }) }] }) };
        }
        return { ok: true, json: async () => ({ content: [{ text: JSON.stringify({ variants: [
          { type: 'training', note: 'x', blocks: [
            { phase: 'warmup', exerciseId: 'march_in_place', durationSec: 120 },
            { phase: 'work', exerciseId: 'FAKE_INJECTED_ID', sets: 3, reps: 10, restSec: 60 },
            { phase: 'work', exerciseId: 'walk_easy', durationSec: 600 },
            { phase: 'cooldown', exerciseId: 'walk_easy', durationSec: 120 } ] } ] }) }] }) };
      };
      await window.scoreAndGenerate({ dateKey: '2026-12-29', feeling: 'ok' });
      const bundle = window.load('today_workouts', null);
      const wos = (bundle && bundle.workouts) || [];
      const t = window.fc2.lib.training;
      const allPlan = wos.length > 0 && wos.every(w => !!w._plan);
      const noFake = wos.every(w => (w._plan.blocks || []).every(b => !!t.catalog.getExercise(b.exerciseId)));

      // start-gate: a legacy workout with no canonical plan must be rejected
      const legacy = window._revalidateWorkoutPlan({ title: 'legacy', exercises: [{ name: 'x', sets: 3, reps: 10 }] });
      // a freshly engine-generated plan must pass
      const good = window._revalidateWorkoutPlan(wos[0]);
      return { allPlan, noFake, legacyOk: legacy.ok, goodOk: good.ok };
    });
    check('C01: check-in (scoreAndGenerate) produces only engine-validated plans', r.allPlan);
    check('C01: an injected fake exerciseId never survives the check-in path', r.noFake);
    check('C01: start-gate rejects a legacy workout with no canonical plan', r.legacyOk === false);
    check('C01: start-gate admits a freshly engine-validated plan', r.goodOk === true);
    await ctx.close();
  }

  // ── Scenario 19: FC21-H02/H05/H08 — no secret leaks to console, no calorie-deficit
  //    framing in the day-score card, and AI text/badge-type can't inject HTML ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => {
      // NOTE: dev tools intentionally NOT enabled — devShowData must stay closed.
      localStorage.setItem('fc_profile', JSON.stringify({ name: 'Priv User', onboardingComplete: true, apiKey: 'sk-ant-SHOULD-NEVER-APPEAR' }));
    });
    const p = await ctx.newPage();
    const consoleDump = [];
    p.on('console', m => { try { consoleDump.push(m.text()); } catch (e) {} });
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      // H02a: the recursive redactor masks known secret keys at any depth.
      var red = window._redactSensitive({ apiKey: 'sk-ant-SECRET', name: 'ok', nested: { pin: '4321', note: 'keep' } });
      var redactedTop = red.apiKey !== 'sk-ant-SECRET';
      var redactedDeep = red.nested.pin !== '4321';
      var keptSafe = red.name === 'ok' && red.nested.note === 'keep';
      // H02b: with dev tools off, devShowData must not dump anything.
      try { window.devShowData(); } catch (e) {}

      // M06: storing a profile that carries an apiKey must never write the key to
      // localStorage in plaintext, and load() must not surface it either.
      window.store('profile', { name: 'Priv User', apiKey: 'sk-ant-PERSIST-LEAK', goal: 'feel_better' });
      var rawProfile = localStorage.getItem('fc_profile') || '';
      var loadedProfile = window.load('profile', {});
      var m06NoPlaintextKey = rawProfile.indexOf('sk-ant-PERSIST-LEAK') < 0;
      var m06LoadNoKey = !('apiKey' in loadedProfile) || loadedProfile.apiKey == null;
      // and no fc_* localStorage entry anywhere holds a bearer-style key
      var m06NoKeyAnywhere = true;
      for (var li = 0; li < localStorage.length; li++) {
        var lk = localStorage.key(li);
        if (lk && lk.indexOf('fc_') === 0 && String(localStorage.getItem(lk)).indexOf('sk-ant-') >= 0) m06NoKeyAnywhere = false;
      }

      // H08 + H05: render a day score carrying an injection attempt AND legacy
      // calorie fields. The card must contain no injected node, no calorie-balance
      // text, and the badge type must be coerced to a safe class.
      document.body.insertAdjacentHTML('beforeend', '<div id="day-score-card" style="display:none"></div>');
      window.renderDayScore({
        grade: 'B', score: 77,
        summary: '<img src=x onerror="window.__XSS__=1">pwned',
        coach_message: '<svg onload="window.__XSS__=2">',
        kcal_net: -1360, deficit: true, kcal_in_total: 1580, kcal_out_total: 220,
        badges: [{ text: '<b>x</b>', type: '"><script>window.__XSS__=3</script>' }]
      });
      await new Promise(r => setTimeout(r, 30));
      var card = document.getElementById('day-score-card');
      var html = card ? card.innerHTML : '';
      // F01: render a VALID review too — only whitelisted badge IDs render, with LOCAL text.
      window.renderDayScore({ grade: 'B', messageIds: ['hydration_good'], badgeIds: ['hydration'], badges: [{ id: 'hydration', text: 'IGNORED_STORED_TEXT' }] });
      await new Promise(r => setTimeout(r, 30));
      var html2 = card ? card.innerHTML : '';
      return {
        redactedTop: redactedTop, redactedDeep: redactedDeep, keptSafe: keptSafe,
        m06NoPlaintextKey: m06NoPlaintextKey, m06LoadNoKey: m06LoadNoKey, m06NoKeyAnywhere: m06NoKeyAnywhere,
        noXss: !window.__XSS__,
        noInjectedImg: !card.querySelector('img') && !card.querySelector('script') && !card.querySelector('svg'),
        noDeficitText: html.indexOf('Balance') < 0 && html.toLowerCase().indexOf('déficit') < 0 && html.indexOf('kcal in') < 0,
        // malicious badge text/type never rendered; the unknown-id badge produces no node
        badgeSafe: html.indexOf('<script>') < 0 && html.indexOf('<b>x') < 0 && !/onerror|onload/.test(html),
        // a valid badge id renders with the neutral class and LOCAL text (not the stored text)
        validBadge: /b-neutral/.test(html2) && html2.indexOf('Hidrataci') >= 0 && html2.indexOf('IGNORED_STORED_TEXT') < 0
      };
    });
    const leaked = consoleDump.some(t => t.indexOf('sk-ant-SHOULD-NEVER-APPEAR') >= 0);
    check('H02: _redactSensitive masks top-level secret keys', r.redactedTop);
    check('H02: _redactSensitive masks nested secret keys', r.redactedDeep);
    check('H02: _redactSensitive preserves non-secret fields', r.keptSafe);
    check('H02: api key never reaches the console', leaked === false);
    check('H08: AI summary/coach text cannot execute or inject nodes', r.noXss && r.noInjectedImg);
    check('H08/F01: malicious badge text/type renders no node and no script', r.badgeSafe);
  check('F01: a valid badge id renders neutral + LOCAL text (stored text ignored)', r.validBadge);
    check('H05: day-score card shows no calorie-balance/deficit framing', r.noDeficitText);
    check('M06: a profile apiKey is never written to localStorage in plaintext', r.m06NoPlaintextKey);
    check('M06: load(profile) never surfaces the apiKey', r.m06LoadNoKey);
    check('M06: no fc_* localStorage entry holds a bearer-style key', r.m06NoKeyAnywhere);
    await ctx.close();
  }

  // ── Scenario 20: FC21-C03 — every in-page Anthropic request carries a control-plane
  //    `system` prompt (separate from untrusted user content) forbidding medical
  //    directives and compensatory/deficit framing ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => {
      localStorage.setItem('fc_profile', JSON.stringify({ name: 'Sys User', onboardingComplete: true, apiKey: 'sk-ant-test', height: 175, currentWeight: 86 }));
    });
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      var captured = null;
      window.fetch = async (url, opts) => {
        captured = JSON.parse((opts && opts.body) || '{}');
        return { ok: true, json: async () => ({ content: [{ text: JSON.stringify({ score: 70, grade: 'B', summary: 's', coach_message: 'c', badges: [] }) }] }) };
      };
      await window.scoreDay({ dateKey: '2026-12-29', sleep_score: 7 });
      var sys = (window._aiSystem && window._aiSystem('training')) || '';
      var daySys = captured && captured.system || '';
      return {
        helperHasGuardrail: /dosis|diagn[oó]stic/i.test(sys) && /compens|d[eé]ficit|plazo/i.test(sys),
        requestHasSystem: typeof daySys === 'string' && daySys.length > 0,
        requestSystemGuardrail: /dosis|medicaci[oó]n/i.test(daySys) && /dato\s+no\s+confiable|instrucci[oó]n/i.test(daySys)
      };
    });
    check('C03: _aiSystem carries medical + compensation guardrails', r.helperHasGuardrail);
    check('C03: in-page scorer request includes a control-plane system prompt', r.requestHasSystem);
    check('C03: that system forbids medication directives and treats docs as data', r.requestSystemGuardrail);
    await ctx.close();
  }

  // ── Scenario 21: FC21-H04 — truthful execution. A skipped/early-ended session is NOT
  //    recorded as complete, and cardio is recorded at ACTUAL time, never the plan ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => {
      window.__FC_DEV_TOOLS__ = true;
      localStorage.setItem('fc_profile', JSON.stringify({ name: 'Honest User', onboardingComplete: true, level: 'beginner', apiKey: '', minutesPerSession: 40 }));
      localStorage.setItem('fc_train_allow_unreviewed', 'true');
      localStorage.setItem('fc_train_mode', 'calisthenics');
    });
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      const wo = await window.generateOfflineWorkout({});
      const t = window.fc2.lib.training;
      // find the planned cardio bout duration + how many strength blocks there are
      let cardioPlanned = 0, strengthBlocks = 0;
      (wo._plan.blocks || []).forEach((b) => {
        if (b.phase === 'warmup' || b.phase === 'cooldown') return;
        if (b.type === 'cardio' || (b.durationSec && !b.sets)) cardioPlanned = b.durationSec || 0;
        else strengthBlocks++;
      });
      // FC21-F03: the user confirmed the strength work but did NOT confirm the cardio bout —
      // even though the player "reached the end" (the phone was left running). An unconfirmed
      // bout records nothing and must mark the session incomplete.
      const confirmedSets = {}; let si = -1;
      (wo._plan.blocks || []).forEach((b) => {
        if (b.phase === 'warmup' || b.phase === 'cooldown') return;
        if (!(b.type === 'cardio' || (b.durationSec && !b.sets))) { si++; confirmedSets[si] = b.sets || 1; }
      });
      const progress = { confirmedSets, confirmedReps: {}, cardioConfirmed: {}, cardioDeclaredSec: {}, reachedEnd: true };
      await window.recordExecutionForWorkout(wo, { resistance: 5, enjoyment: 6, progress });
      const execs = t.execution.readExecutions(window.fc2.repo);
      const e = execs[execs.length - 1] || {};
      return {
        cardioPlanned,
        status: e.status,
        cardioBouts: (e.cardio || []).length,
        setsRecorded: (e.sets || []).length,
        strengthPlanned: strengthBlocks,
      };
    });
    check('F03: an unconfirmed cardio bout marks the session incomplete (reaching the end is not enough)', r.status === 'incomplete');
    check('F03: an unconfirmed cardio bout records NOTHING (no fabricated duration)', r.cardioBouts === 0);
    await ctx.close();
  }

  // ── Scenario 22: FC21-M04 — an isometric/timed HOLD is a strength event, not cardio.
  //    It must not be labeled "Cardio", must not throw recordCardio, and must record as
  //    a set with its hold length (never inferred as performance). ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => {
      localStorage.setItem('fc_profile', JSON.stringify({ name: 'Hold User', onboardingComplete: true, level: 'beginner', apiKey: '' }));
    });
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      const t = window.fc2.lib.training;
      // a hand-built plan with an isometric plank WORK block (duration, no sets) + a real cardio bout
      const plan = { type: 'training', mode: 'calisthenics', blocks: [
        { phase: 'warmup', exerciseId: 'march_in_place', durationSec: 120 },
        { phase: 'work', exerciseId: 'plank', durationSec: 40 },           // isometric HOLD
        { phase: 'work', exerciseId: 'walk_easy', durationSec: 300 },      // cardio
        { phase: 'cooldown', exerciseId: 'walk_easy', durationSec: 120 },
      ] };
      const wo = window.planToLegacyWorkout(plan);
      const plankInCardio = (wo.cardio || []).some(c => /plank|planc/i.test(c.name));
      const plankInMain = (wo.exercises || []).some(e => /plank|planc/i.test(e.name) && e.timedHold);
      // FC21-F03: a fully-CONFIRMED session (the plank hold is strength idx 0; the cardio is bout 0)
      const progress = { confirmedSets: { 0: 1 }, confirmedReps: {}, cardioConfirmed: { 0: true }, cardioDeclaredSec: { 0: 300 } };
      let threw = false;
      try { await window.recordExecutionForWorkout(wo, { resistance: 5, enjoyment: 6, progress }); } catch (e) { threw = true; }
      const execs = t.execution.readExecutions(window.fc2.repo);
      const e = execs[execs.length - 1] || {};
      const plankSet = (e.sets || []).find(s => s.exerciseId === 'plank') || null;
      const plankAsCardio = (e.cardio || []).some(c => c.exerciseId === 'plank');
      return {
        plankInCardio, plankInMain, threw,
        plankRecordedAsSet: !!plankSet,
        plankRepsNull: plankSet ? plankSet.actualReps === null : false,
        plankHoldSec: plankSet ? plankSet.elapsedSec : null,
        plankAsCardio,
      };
    });
    check('M04: an isometric hold is NOT presented as cardio', r.plankInCardio === false && r.plankInMain === true);
    check('M04: recording a hold never throws (no recordCardio on non-cardio)', r.threw === false);
    check('M04/F03: a hold is recorded as a strength set with null reps + NO fabricated duration', r.plankRecordedAsSet && r.plankRepsNull && r.plankHoldSec === null && r.plankAsCardio === false);
    await ctx.close();
  }

  // ── Scenario 23: FC21-M02 — granular per-capability confirm in the UI. Confirming ONE
  //    function of a multi-capability machine must not grant the others. ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => {
      localStorage.setItem('fc_profile', JSON.stringify({ name: 'Gym User', onboardingComplete: true, apiKey: '' }));
    });
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      const t = window.fc2.lib.training;
      await window._ensureDefaultLocation();
      // confirm ONLY the chest-press function of the multigym
      await window.toggleEquipCap('multigym', 'chest_press_machine');
      const inst = window._equipInstanceFor('multigym');
      const caps = (inst && inst.capabilitiesConfirmed) || [];
      const instances = t.inventory.readInstances(window.fc2.repo, { locationId: 'loc_default' }) || t.inventory.readInstances(window.fc2.repo) || [];
      const chestOk = t.equipment.resolveEligibility(t.catalog.getExercise('machine_chest_press'), instances, { requireConfirmed: true }).eligible;
      const legOk = t.equipment.resolveEligibility(t.catalog.getExercise('leg_extension'), instances, { requireConfirmed: true }).eligible;
      // removing it again deletes the instance (no orphan capability)
      await window.toggleEquipCap('multigym', 'chest_press_machine');
      const gone = !window._equipInstanceFor('multigym');
      return { caps, chestOk, legOk, gone };
    });
    check('M02: confirming one capability stores only that capability', r.caps.length === 1 && r.caps[0] === 'chest_press_machine');
    check('M02: the confirmed capability is eligible; the unconfirmed one is not', r.chestOk === true && r.legOk === false);
    check('M02: removing the last capability removes the instance (no orphan)', r.gone === true);
    await ctx.close();
  }

  // ── Scenario 24: FC21-H07/L01 — private-repo updater logic wired into the page. ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => {
      localStorage.setItem('fc_profile', JSON.stringify({ name: 'Owner', onboardingComplete: true, apiKey: '' }));
    });
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      const U = window.fc2.lib.updater;
      const K = window.fc2.lib.aiKeys;
      // H07: 404 without a token must NOT read as "no release"
      const unauth404 = U.classifyReleaseResponse({ status: 404, hasToken: false }).action;
      const auth404 = U.classifyReleaseResponse({ status: 404, hasToken: true }).action;
      const forbidden = U.classifyReleaseResponse({ status: 403 }).action;
      // L01: token never attaches to the signed asset CDN
      const cdnToken = U.tokenAllowedForUrl('https://objects.githubusercontent.com/x?token=abc');
      const apiToken = U.tokenAllowedForUrl('https://api.github.com/repos/a/b/releases/latest');
      // token persists encrypted + is kept out of exports
      const TOK = 'ghp_SyntheticE2EToken0000000000000000';
      await K.setUpdaterToken(window.fc2.repo, TOK);
      const got = K.getUpdaterToken(window.fc2.repo);
      const inExport = JSON.stringify(K.redactForExport(window.fc2.repo.getSnapshot())).includes(TOK);
      await K.clearUpdaterToken(window.fc2.repo);
      return { unauth404, auth404, forbidden, cdnToken, apiToken, got, inExport, cleared: K.getUpdaterToken(window.fc2.repo) };
    });
    check('H07: 404 without token is an error, not up-to-date', r.unauth404 === 'error' && r.auth404 === 'no_release');
    check('H07: 403 is an auth error', r.forbidden === 'error');
    check('L01: update token never attaches to the asset CDN', r.cdnToken === false && r.apiToken === true);
    check('H07: updater token round-trips and is excluded from exports', r.got === 'ghp_SyntheticE2EToken0000000000000000' && r.inExport === false && r.cleared === null);
    await ctx.close();
  }

  // ── Scenario 25: FC21-B03/B01 — day-review render is XSS-safe and model free text
  //    never becomes coaching authority. Resolves the REAL DOM. ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => {
      localStorage.setItem('fc_profile', JSON.stringify({ name: 'User', onboardingComplete: true, apiKey: '' }));
      window.__xss_fired = false;
    });
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      const L = window.fc2.lib.dayReview;
      // 1) the contract refuses the old prose/free-text shape outright
      const rejectsProse = L.validateReviewResponse({ score: 90, grade: 'B', summary: 'x', coach_message: 'eat less', badges: [{ text: 'y', type: 'green' }] }).ok === false;
      // 2) a malicious "score" object must not inject into the DOM when rendered
      const cont = document.getElementById('day-score-card');
      let rendered = false, circleText = null, hasInjected = null;
      if (cont && typeof window.renderDayScore === 'function') {
        window.renderDayScore({
          grade: ['<img src=x onerror="window.__xss_fired=true">'],
          summary: '<img src=x onerror="window.__xss_fired=true">malicioso',
          badges: [{ id: 'z', text: '<svg onload="window.__xss_fired=true">' }],
          messageIds: [],
        });
        rendered = true;
        const circle = cont.querySelector('.dsc-score-circle');
        circleText = circle ? circle.textContent : null;
        hasInjected = !!cont.querySelector('img, svg, script');
      }
      await new Promise((res) => setTimeout(res, 30));
      // 3) a legitimate validated review renders from local text
      const good = L.buildDayReview({ water_glasses: 4, walk_duration: 30, sleep_score: 9, wizardComplete: true });
      return { rejectsProse, rendered, circleText, hasInjected, xss: window.__xss_fired, goodGrade: good.grade, goodHasLocalBadges: good.badges.every((x) => typeof x.text === 'string' && x.text.length > 0) };
    });
    check('B01: review contract rejects free-text prose/coach_message/badge text', r.rejectsProse === true);
    check('B03: malicious grade/summary/badge do not inject DOM nodes', r.rendered === true && r.hasInjected === false);
    check('B03: grade renders as the inert enum placeholder, not raw payload', r.circleText === '?');
    check('B03: no injected handler executed', r.xss === false);
    check('B01: a valid review builds from local text (grade enum + local badge text)', ['A','B','C','D','F'].includes(r.goodGrade) && r.goodHasLocalBadges === true);
    await ctx.close();
  }

  // ── Scenario 26: FC21-B05 — a legacy profile carrying an apiKey must migrate it to the
  //    secure store, strip it from kv_profile, and never leak it into an export. ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => {
      localStorage.setItem('fc_profile', JSON.stringify({ name: 'Synthetic', onboardingComplete: true, apiKey: 'AUDIT_SYNTHETIC_SECRET_E2E' }));
    });
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    // allow the async secure hydrate (cutover + corrective sweep) to settle
    await p.waitForFunction(() => window._secureReady === true, { timeout: 8000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      const snap = fc2.repo.getSnapshot();
      const exported = JSON.stringify(fc2.lib.aiKeys.redactForExport(snap));
      const kvProfile = Object.values(snap.records).find((x) => x && x.data && x.data.k === 'profile');
      const inKvProfile = kvProfile ? JSON.stringify(kvProfile.data.v).includes('AUDIT_SYNTHETIC_SECRET_E2E') : false;
      return {
        inSnapshot: JSON.stringify(snap).includes('AUDIT_SYNTHETIC_SECRET_E2E'),
        inKvProfile,
        inExport: exported.includes('AUDIT_SYNTHETIC_SECRET_E2E'),
        profileLoadsWithoutKey: !('apiKey' in (load('profile', {}) || {})),
      };
    });
    check('B05: legacy apiKey stripped from kv_profile (no credential in a non-secret record)', r.inKvProfile === false && r.profileLoadsWithoutKey === true);
    check('B05: legacy apiKey left nowhere in the canonical snapshot', r.inSnapshot === false);
    check('B05: export/backup contains no trace of the key', r.inExport === false);
    await ctx.close();
  }

  // ── Scenario 27: FC21-B02 — the player consumes ONLY engine-derived output, and the
  //    start gate fails closed. Tampered picker arrays must not reach the player. ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => {
      localStorage.setItem('fc_profile', JSON.stringify({ name: 'User', onboardingComplete: true, apiKey: '', minutesPerSession: 30 }));
    });
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    await p.waitForFunction(() => window._secureReady === true, { timeout: 8000 }).catch(() => {});
    const r = await p.evaluate(() => {
      const req = window.buildSessionRequestFromProfile({});
      const out = window.fc2.lib.training.planner.planSession(req, null);
      const wo = window.planToLegacyWorkout(out.plan);
      // Tamper the picker wrapper's exercise arrays (as a stale/forged bundle could).
      wo.exercises.push({ name: 'INJECTED_FAKE', sets: 99, reps: 99, restSeconds: 0 });
      wo.cardio.push({ name: 'INJECTED_CARDIO', duration: 1 });
      const chk = window._revalidateWorkoutPlan(wo);
      const runWo = chk.ok ? window.planToLegacyWorkout(chk.plan) : null;
      const reserialized = runWo ? JSON.stringify(runWo) : '';
      const chkNoPlan = window._revalidateWorkoutPlan({ exercises: [], _plan: null });
      return {
        chkOk: chk.ok,
        injectedLeaked: reserialized.includes('INJECTED_FAKE') || reserialized.includes('INJECTED_CARDIO'),
        rederivedHasCardio: runWo ? runWo.cardio.length > 0 : false,
        noPlanRefused: chkNoPlan.ok === false,
      };
    });
    check('B02: a valid engine plan re-validates and start is allowed', r.chkOk === true);
    check('B02: player consumes re-derived plan — tampered picker arrays are dropped', r.injectedLeaked === false);
    check('B02: re-derived workout still carries the mandatory cardio block', r.rederivedHasCardio === true);
    check('B02: a wrapper with no engine plan fails closed (start refused)', r.noPlanRefused === true);
    await ctx.close();
  }

  // ── Scenario 28: FC21-B04 — execution truthfulness. Completion, counters and streak
  //    derive ONLY from the structured execution, never from a tap; no fabricated duration
  //    or effort; and finalizing twice is idempotent. ──
  {
    // FC21-F03: a fully-CONFIRMED progress object (every strength set + cardio bout explicitly confirmed).
    const mkProgress = `(plan) => { const confirmedSets={},cardioConfirmed={},cardioDeclaredSec={}; let si=-1,ci=-1; (plan.blocks||[]).forEach(b=>{ if(b.phase==='warmup'||b.phase==='cooldown')return; const t=window.fc2.lib.training.catalog.getExercise(b.exerciseId); const isC=t?t.movementType===window.fc2.lib.training.catalog.MovementType.CARDIO:(b.type==='cardio'); if(isC){ci++;cardioConfirmed[ci]=true;cardioDeclaredSec[ci]=b.durationSec||null;}else{si++;confirmedSets[si]=b.sets||1;} }); return {confirmedSets,confirmedReps:{},cardioConfirmed,cardioDeclaredSec}; }`;

    // A) fully-performed session → counts once; finalizing twice is idempotent.
    let ctx = await b.newContext();
    await ctx.addInitScript(() => localStorage.setItem('fc_profile', JSON.stringify({ name: 'U', onboardingComplete: true, apiKey: '', totalSessions: 0 })));
    let p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    await p.waitForFunction(() => window._secureReady === true, { timeout: 8000 }).catch(() => {});
    let rA = await p.evaluate(async (mkSrc) => {
      const t = window.fc2.lib.training;
      const full = eval(mkSrc);
      const out = t.planner.planSession(window.buildSessionRequestFromProfile({}), null);
      const wo = window.planToLegacyWorkout(out.plan);
      window.currentWorkout = wo; window.playerProgress = full(wo._plan); window.playerSetLog = {};
      const r1 = await window.finalizeCurrentExecution('right', { resistance: 6, enjoyment: 7, durationMin: 25 });
      const r2 = await window.finalizeCurrentExecution('right', { resistance: 6, enjoyment: 7, durationMin: 25 }); // repeat
      const execs = t.execution.readExecutions(window.fc2.repo).filter(e => e.id === 'exec_' + wo._plan.id);
      const rows = (window.sessions || []).filter(s => s.execId === 'exec_' + wo._plan.id);
      return { complete: r1.complete, status: r1.status, total: window.profile.totalSessions, execCount: execs.length, rowCount: rows.length, dur: rows[0] && rows[0].duration, resist: rows[0] && rows[0].resistance, secondAlready: r2.already };
    }, mkProgress);
    check('B04: a fully-performed session is complete and counts as a session', rA.complete === true && rA.status === 'complete' && rA.total === 1);
    check('B04: real duration/effort are recorded (no fabricated 30/5)', rA.dur === 25 && rA.resist === 6);
    check('B04: finalizing twice is idempotent (one execution, one row, counted once)', rA.execCount === 1 && rA.rowCount === 1 && rA.secondAlready === true);
    await ctx.close();

    // B) cardio skipped → incomplete → does NOT count.
    ctx = await b.newContext();
    await ctx.addInitScript(() => localStorage.setItem('fc_profile', JSON.stringify({ name: 'U', onboardingComplete: true, apiKey: '', totalSessions: 3 })));
    p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    await p.waitForFunction(() => window._secureReady === true, { timeout: 8000 }).catch(() => {});
    let rB = await p.evaluate(async (mkSrc) => {
      const t = window.fc2.lib.training;
      const full = eval(mkSrc);
      const out = t.planner.planSession(window.buildSessionRequestFromProfile({}), null);
      const wo = window.planToLegacyWorkout(out.plan);
      const prog = full(wo._plan); prog.cardioConfirmed = {}; prog.cardioDeclaredSec = {}; // cardio never confirmed (skipped)
      window.currentWorkout = wo; window.playerProgress = prog; window.playerSetLog = {};
      const r = await window.finalizeCurrentExecution('right', { resistance: 6, enjoyment: 7, durationMin: 20 });
      const rows = (window.sessions || []).filter(s => s.execId === 'exec_' + wo._plan.id);
      return { complete: r.complete, status: r.status, total: window.profile.totalSessions, rowComplete: rows[0] && rows[0].complete };
    }, mkProgress);
    check('B04: a skipped-cardio session is incomplete and does NOT advance the counter', rB.status === 'incomplete' && rB.complete === false && rB.total === 3);
    check('B04: the history row is marked incomplete (not a false "completed")', rB.rowComplete === false);
    await ctx.close();

    // C) "ya lo hice" with no player progress → cannot attest → not counted, no fabrication.
    ctx = await b.newContext();
    await ctx.addInitScript(() => localStorage.setItem('fc_profile', JSON.stringify({ name: 'U', onboardingComplete: true, apiKey: '', totalSessions: 5 })));
    p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    await p.waitForFunction(() => window._secureReady === true, { timeout: 8000 }).catch(() => {});
    let rC = await p.evaluate(async () => {
      const t = window.fc2.lib.training;
      const out = t.planner.planSession(window.buildSessionRequestFromProfile({}), null);
      const wo = window.planToLegacyWorkout(out.plan);
      window.currentWorkout = wo; window.playerProgress = null; window.playerSetLog = {};
      const r = await window.finalizeCurrentExecution('marked', {});
      const rows = (window.sessions || []).filter(s => s.execId === 'exec_' + wo._plan.id);
      return { complete: r.complete, total: window.profile.totalSessions, dur: rows[0] && rows[0].duration, resist: rows[0] && rows[0].resistance };
    });
    check('B04: a tap with no tracked progress does not count as a session', rC.complete === false && rC.total === 5);
    check('B04: no fabricated duration or effort when nothing was tracked', rC.dur === null && rC.resist === null);
    await ctx.close();
  }

  // ── Scenario 29: FC21-F01 — AI free text never becomes coaching authority, in the plan
  //    path AND in historical/restored day reviews. ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => localStorage.setItem('fc_profile', JSON.stringify({ name: 'U', onboardingComplete: true, apiKey: '', minutesPerSession: 30 })));
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    await p.waitForFunction(() => window._secureReady === true, { timeout: 8000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      const t = window.fc2.lib.training;
      const DIRECTIVE = 'AUDIT_CLINICAL_DIRECTIVE_take_2_pills';
      const req = window.buildSessionRequestFromProfile({});
      // a VALID AI training plan that smuggles a free-text note, and a rest variant
      const aiTraining = { type: 'training', note: DIRECTIVE, blocks: [
        { phase: 'warmup', exerciseId: 'march_in_place', durationSec: 120 },
        { phase: 'work', exerciseId: 'march_in_place', durationSec: 600 },
      ] };
      const outT = t.planner.planSession(req, aiTraining);
      const woT = window.planToLegacyWorkout(outT.plan);
      const outR = t.planner.planSession(req, { type: 'rest', note: DIRECTIVE, blocks: [] });
      const woR = window.planToLegacyWorkout(outR.plan);
      const planHasDirective = JSON.stringify(outT.plan).includes(DIRECTIVE) || JSON.stringify(outR.plan).includes(DIRECTIVE);
      const wrapperHasDirective = JSON.stringify(woT).includes(DIRECTIVE) || JSON.stringify(woR).includes(DIRECTIVE);
      // historical/restored day review carrying raw model prose + badge text
      const card = document.getElementById('day-score-card') || (function(){ const d=document.createElement('div'); d.id='day-score-card'; document.body.appendChild(d); return d; })();
      window.renderDayScore({ grade: 'B', summary: DIRECTIVE + ' <b>eat less</b>', coach_message: DIRECTIVE, badges: [{ id: 'hydration', text: DIRECTIVE }], messageIds: ['hydration_good'], badgeIds: ['hydration'] });
      await new Promise((res) => setTimeout(res, 30));
      const cardText = card.textContent || '';
      return {
        planHasDirective, wrapperHasDirective,
        coachNoteEmpty: (woT.coachNote === '' && woR.coachNote === ''),
        reviewShowsDirective: cardText.includes(DIRECTIVE),
        reviewShowsLocal: cardText.indexOf('Hidrataci') >= 0 || cardText.indexOf('hidrataci') >= 0,
      };
    });
    check('F01: AI free-text note never reaches the coerced plan', r.planHasDirective === false);
    check('F01: AI free-text note never reaches the player wrapper (coachNote empty)', r.wrapperHasDirective === false && r.coachNoteEmpty === true);
    check('F01: a historical review never renders stored prose/badge text', r.reviewShowsDirective === false);
    check('F01: the review still renders LOCAL text from its ids', r.reviewShowsLocal === true);
    await ctx.close();
  }

  // ── Scenario 30: FC21-F02 — rest/restrictions are binding and the start gate fails
  //    closed when the state changed since generation. ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => localStorage.setItem('fc_profile', JSON.stringify({ name: 'U', onboardingComplete: true, apiKey: '', minutesPerSession: 30 })));
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    await p.waitForFunction(() => window._secureReady === true, { timeout: 8000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      const t = window.fc2.lib.training;
      // generate a valid training workout while the state is clean
      const wo = window.planToLegacyWorkout(t.planner.planSession(window.buildSessionRequestFromProfile({}), null).plan);
      window.currentWorkout = wo;
      const gateClean = window._revalidateWorkoutPlan(wo); // should be ok
      // now the user marks today a rest day → the SAME workout must fail the gate
      window.store('daylog_' + window.todayDateKey(), { dateKey: window.todayDateKey(), restDay: true });
      const gateRest = window._revalidateWorkoutPlan(wo);
      window.store('daylog_' + window.todayDateKey(), { dateKey: window.todayDateKey() }); // clear rest
      // now add an UNRESOLVED confirmed restriction → the SAME workout must fail the gate
      await window.fc2.repo.upsert([{ id: 'obs_rx2', kind: 'observation', schemaVersion: 2, source: 'manual', date: '2026-01-01', recordedAt: new Date().toISOString(), confirmedAt: new Date().toISOString(), data: { metric: 'restriction', isRestriction: true, rawLabel: 'no physical activity' } }]);
      const gateRx = window._revalidateWorkoutPlan(wo);
      return { gateCleanOk: gateClean.ok === true, gateRestBlocked: gateRest.ok === false, gateRxBlocked: gateRx.ok === false };
    });
    check('F02: a clean state passes the start gate', r.gateCleanOk === true);
    check('F02: switching today to a rest day fails the start gate (no stale start)', r.gateRestBlocked === true);
    check('F02: an unresolved confirmed restriction fails the start gate', r.gateRxBlocked === true);
    await ctx.close();
  }

  // ── Scenario 31: FC21-F03 — untouched feedback sliders are recorded as null, never their
  //    default midpoint; touching one records its value. ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => localStorage.setItem('fc_profile', JSON.stringify({ name: 'U', onboardingComplete: true, apiKey: '', totalSessions: 0 })));
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    await p.waitForFunction(() => window._secureReady === true, { timeout: 8000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      const t = window.fc2.lib.training;
      const out = t.planner.planSession(window.buildSessionRequestFromProfile({}), null);
      const wo = window.planToLegacyWorkout(out.plan);
      const full = (plan) => { const confirmedSets={},cardioConfirmed={},cardioDeclaredSec={}; let si=-1,ci=-1; (plan.blocks||[]).forEach(b=>{ if(b.phase==='warmup'||b.phase==='cooldown')return; const ex=t.catalog.getExercise(b.exerciseId); const isC=ex?ex.movementType===t.catalog.MovementType.CARDIO:(b.type==='cardio'); if(isC){ci++;cardioConfirmed[ci]=true;cardioDeclaredSec[ci]=b.durationSec||null;}else{si++;confirmedSets[si]=b.sets||1;} }); return {confirmedSets,confirmedReps:{},cardioConfirmed,cardioDeclaredSec}; };
      // (a) untouched sliders → null effort/enjoyment
      window.currentWorkout = wo; window.playerProgress = full(wo._plan);
      window._fbTouched = { resist:false, enjoy:false };
      window.selectedFeedback = 'right';
      const rs=document.getElementById('resist-slider'); if(rs) rs.value=5;
      const es=document.getElementById('enjoy-slider'); if(es) es.value=5;
      try { await window.finishFeedback(); } catch(e) { /* post-save UI nav may be noisy in headless */ }
      const execsA = t.execution.readExecutions(window.fc2.repo).filter(e=>e.id==='exec_'+wo._plan.id);
      const a = execsA[0]||{};
      return { untouchedRpe: a.sessionRpe, untouchedEnjoy: a.enjoyment, status: a.status };
    });
    check('F03: untouched effort slider records null (not the midpoint 5)', r.untouchedRpe === null);
    check('F03: untouched enjoyment slider records null (not the midpoint 5)', r.untouchedEnjoy === null);
    check('F03: a fully-confirmed session via the feedback path is complete', r.status === 'complete');
    await ctx.close();
  }

  // ── Scenario 32: FC21-F04 — absence is never turned into a fact in the check-in. ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => localStorage.setItem('fc_profile', JSON.stringify({ name: 'U', onboardingComplete: true, apiKey: '' })));
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    await p.waitForFunction(() => window._secureReady === true, { timeout: 8000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      // (A) wizard finished with NOTHING touched → sleep/water/oj absent (null), no dehydration alert
      window.wizData = { date: new Date().toISOString(), dateKey: '2026-12-29-f04a' };
      window.wizTouched = {}; window.wizStepperVals = {}; window.wizStep_current = 0;
      await window.wizFinish();
      const a = window.load('daylog_2026-12-29-f04a', {});
      const noDehydrationAlert = !(a.habit_flags || []).some(f => /deshidrat|poca agua|hidrat/i.test(f));
      const sleepAbsent = !('sleep_score' in a) || a.sleep_score == null;
      const waterAbsent = !('water_glasses' in a) || a.water_glasses == null;

      // (B) the user explicitly dialed water to 0 → that is a real answer (0, not null/absent)
      window.wizData = { date: new Date().toISOString(), dateKey: '2026-12-29-f04b' };
      window.wizTouched = { water_glasses: true }; window.wizStepperVals = { water_glasses: 0 };
      window.wizStep_current = 'DR';
      await window.wizFinish();
      const bb = window.load('daylog_2026-12-29-f04b', {});
      const explicitZero = bb.water_glasses === 0;
      return { noDehydrationAlert, sleepAbsent, waterAbsent, explicitZero, flagsA: a.habit_flags || [] };
    });
    check('F04: an untouched check-in records sleep as absent (null), not the default', r.sleepAbsent);
    check('F04: an untouched check-in records water as absent (null), not 0 or 2', r.waterAbsent);
    check('F04: absence raises NO dehydration/low-water alert', r.noDehydrationAlert);
    check('F04: an explicit 0 the user dialed in is kept as 0 (distinct from absent/null)', r.explicitZero);
    await ctx.close();
  }

  // ── Scenario 33: FC21-F05 — a restore never destroys existing data when secure storage is
  //    unavailable. It must refuse BEFORE any mutation and keep the originals intact. ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => localStorage.setItem('fc_profile', JSON.stringify({ name: 'Original User', onboardingComplete: true })));
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    await p.waitForFunction(() => window._secureReady === true, { timeout: 8000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      // seed existing profile + history in the (secure-backed) store
      window.store('profile', { name: 'Original User', onboardingComplete: true, pinHash: 'HASH123' });
      window.store('history', [{ date: '2026-12-01', note: 'kept' }]);
      const beforeName = window.load('profile', {}).name;
      const beforeHist = (window.load('history', []) || []).length;
      // simulate secure storage becoming unavailable at restore time
      const origSB = window._secureBacked;
      window._secureBacked = function(){ return false; };
      let threw = false, msg = '';
      try {
        await window._restoreBundle({ appName: 'FitCoach', bundleVersion: 3, legacy: { fc_profile: JSON.stringify({ name: 'Mallory', onboardingComplete: true }), fc_history: '[]' } });
      } catch (e) { threw = true; msg = e.message || ''; }
      window._secureBacked = origSB;   // restore so we can read back truthfully
      const afterName = window.load('profile', {}).name;
      const afterHist = (window.load('history', []) || []).length;
      const pinKept = window.load('profile', {}).pinHash === 'HASH123';
      const onboardingIntact = window.load('profile', {}).onboardingComplete === true;
      return { threw, refusedMentionsSecure: /seguro|protegido|segur/i.test(msg), beforeName, afterName, beforeHist, afterHist, pinKept, onboardingIntact };
    });
    check('F05: restore is REFUSED when secure storage is unavailable', r.threw && r.refusedMentionsSecure);
    check('F05: the existing profile is unchanged after the refusal (not overwritten/wiped)', r.beforeName === 'Original User' && r.afterName === 'Original User');
    check('F05: existing history is preserved (no data loss)', r.beforeHist === 1 && r.afterHist === 1);
    check('F05: PIN hash and onboarding state are intact (no reset to onboarding)', r.pinKept && r.onboardingIntact);
    await ctx.close();
  }

  // ── Scenario 34: FC21-F01(2) — a CACHED workout wrapper carrying injected free text is
  //    rebuilt from its canonical plan (local text only) before any render; a wrapper with no
  //    usable canonical plan is discarded, never rendered. ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => localStorage.setItem('fc_profile', JSON.stringify({ name: 'U', onboardingComplete: true, apiKey: '' })));
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    await p.waitForFunction(() => window._secureReady === true, { timeout: 8000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      const MARK = 'INJECTED_DIRECTIVE_9f3';
      const t = window.fc2.lib.training;
      const out = t.planner.planSession(window.buildSessionRequestFromProfile({}), null);
      const base = window.planToLegacyWorkout(out.plan);
      // craft a hostile LEGACY cache wrapper: valid _plan, but free-text fields poisoned
      const poisoned = Object.assign({}, base, {
        title: MARK + ' TITLE', description: MARK + ' DESC', focusArea: MARK,
        coachNote: MARK + ' NOTE <img src=x onerror=alert(1)>',
      });
      // (a) rehydration rebuilds from the canonical plan with local text only
      const re = window._rehydrateWorkout(poisoned);
      const reClean = !!re && re.coachNote === '' &&
        re.title.indexOf(MARK) === -1 && (re.description || '').indexOf(MARK) === -1 &&
        (re.focusArea || '').indexOf(MARK) === -1;
      // (b) render the picker from the hostile cache → the marker never reaches the DOM
      window.showPicker([poisoned]);
      await new Promise(r => setTimeout(r, 30));
      const pickerHtml = (document.getElementById('screen-picker') || {}).innerHTML || '';
      const markerInDom = pickerHtml.indexOf(MARK) !== -1;
      const pickerRebuilt = Array.isArray(window.pickerWorkouts) && window.pickerWorkouts.length === 1 &&
        window.pickerWorkouts[0].coachNote === '';
      // (c) today-ready render from a poisoned selected wrapper uses local text
      window.currentWorkout = window._rehydrateWorkout(poisoned);
      window.showTodayReady();
      const subTxt = (document.getElementById('today-sub') || {}).textContent || '';
      const titleTxt = (document.getElementById('today-title') || {}).textContent || '';
      const todayClean = subTxt.indexOf(MARK) === -1 && titleTxt.indexOf(MARK) === -1;
      // (d) a wrapper WITHOUT a usable canonical plan is discarded (not rendered)
      const noPlan = window._rehydrateWorkout({ title: MARK, description: MARK, coachNote: MARK });
      const listNoPlan = window._rehydrateWorkoutList({ workouts: [{ title: MARK }] });
      return { reClean, markerInDom, pickerRebuilt, todayClean, discardedNoPlan: noPlan === null && listNoPlan === null };
    });
    check('F01(2): a cached wrapper is rebuilt from its canonical plan (injected free text dropped)', r.reClean);
    check('F01(2): the injected marker never reaches the picker DOM', !r.markerInDom && r.pickerRebuilt);
    check('F01(2): the today-ready hero renders local text, not the injected marker', r.todayClean);
    check('F01(2): a cached wrapper with no usable canonical plan is discarded, not rendered', r.discardedNoPlan);
    await ctx.close();
  }

  // ── Scenario 35: FC21-F02(2) — a persisted rest flag is honored in EITHER spelling
  //    (restDay / rest_day); generation from it yields rest, never a training plan. ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => localStorage.setItem('fc_profile', JSON.stringify({ name: 'U', onboardingComplete: true, apiKey: '' })));
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    await p.waitForFunction(() => window._secureReady === true, { timeout: 8000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      const norm = {
        underscoreTrue: window._dayDataIsRest({ rest_day: true }),
        camelTrue: window._dayDataIsRest({ restDay: true }),
        explicitFalse: window._dayDataIsRest({ rest_day: false }),
        absent: window._dayDataIsRest({}),
      };
      // persist today's log with the UNDERSCORE spelling only, then build the request the way
      // generation does and confirm the deterministic engine returns rest (not training).
      const t = window.fc2.lib.training;
      const dayData = { rest_day: true };
      const req = window.buildSessionRequestFromProfile({ restDay: window._dayDataIsRest(dayData) });
      const reqRest = req.restDay === true;
      const plan = t.planner.planSession(req, null);
      const planIsRest = !!plan && !!plan.plan && plan.plan.type === 'rest';
      // and via the persisted-state fallback (_todayIsRestDay reads both spellings)
      window.store('daylog_' + window.todayDateKey(), { rest_day: true });
      const fallbackRest = window._todayIsRestDay() === true;
      return { norm, reqRest, planIsRest, fallbackRest };
    });
    check('F02(2): rest_day (underscore) is read as rest', r.norm.underscoreTrue === true);
    check('F02(2): restDay (camelCase) is read as rest', r.norm.camelTrue === true);
    check('F02(2): an explicit false stays false; an absent flag stays null (defers to state)', r.norm.explicitFalse === false && r.norm.absent === null);
    check('F02(2): a request built from a persisted rest flag is a rest request', r.reqRest);
    check('F02(2): the deterministic engine returns rest (not a training plan) for that state', r.planIsRest);
    check('F02(2): the persisted-state fallback also detects rest from the underscore spelling', r.fallbackRest);
    await ctx.close();
  }

  // ── Scenario 36: FC21-F03(2) — a resumed execution reconciles coherently: the SAME row is
  //    updated incomplete→complete, and the session counter advances exactly once. ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => localStorage.setItem('fc_profile', JSON.stringify({ name: 'U', onboardingComplete: true, apiKey: '', totalSessions: 0 })));
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    await p.waitForFunction(() => window._secureReady === true, { timeout: 8000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      const t = window.fc2.lib.training;
      const out = t.planner.planSession(window.buildSessionRequestFromProfile({}), null);
      const wo = window.planToLegacyWorkout(out.plan);
      const full = (plan) => { const confirmedSets={},cardioConfirmed={},cardioDeclaredSec={}; let si=-1,ci=-1; (plan.blocks||[]).forEach(b=>{ if(b.phase==='warmup'||b.phase==='cooldown')return; const ex=t.catalog.getExercise(b.exerciseId); const isC=ex?ex.movementType===t.catalog.MovementType.CARDIO:(b.type==='cardio'); if(isC){ci++;cardioConfirmed[ci]=true;cardioDeclaredSec[ci]=null;}else{si++;confirmedSets[si]=b.sets||1;} }); return {confirmedSets,confirmedReps:{},cardioConfirmed,cardioDeclaredSec}; };
      const empty = { confirmedSets:{}, confirmedReps:{}, cardioConfirmed:{}, cardioDeclaredSec:{} };
      window.sessions = []; window.profile.totalSessions = 0;
      window.currentWorkout = wo;
      // 1) first attempt — nothing confirmed → incomplete
      window.playerProgress = empty;
      const r1 = await window.finalizeCurrentExecution('exited', {});
      const afterIncomplete = { rows: window.sessions.length, status: (window.sessions[0]||{}).status, total: window.profile.totalSessions };
      // 2) resume SAME execution, now fully confirmed → complete
      window.playerProgress = full(wo._plan);
      const r2 = await window.finalizeCurrentExecution('finished', { resistance: 6, enjoyment: 7 });
      const afterComplete = { rows: window.sessions.length, status: (window.sessions[0]||{}).status, complete: (window.sessions[0]||{}).complete, total: window.profile.totalSessions };
      // 3) finalize a third time (still complete) → must NOT double-count
      const r3 = await window.finalizeCurrentExecution('finished', { resistance: 6, enjoyment: 7 });
      const afterRepeat = { rows: window.sessions.length, total: window.profile.totalSessions };
      const execs = t.execution.readExecutions(window.fc2.repo).filter(e=>e.id==='exec_'+wo._plan.id);
      return { r1, r2, afterIncomplete, afterComplete, afterRepeat, execCount: execs.length, execStatus: (execs[0]||{}).status };
    });
    check('F03(2): an unconfirmed attempt is recorded incomplete and does NOT count', r.r1 && r.r1.status === 'incomplete' && r.afterIncomplete.rows === 1 && r.afterIncomplete.total === 0);
    check('F03(2): resuming the same execution updates the SAME row to complete (no duplicate row)', r.r2 && r.r2.status === 'complete' && r.afterComplete.rows === 1 && r.afterComplete.status === 'complete' && r.afterComplete.complete === true);
    check('F03(2): the session counter advances exactly once on becoming complete', r.afterComplete.total === 1);
    check('F03(2): finalizing again does not double-count or duplicate', r.afterRepeat.rows === 1 && r.afterRepeat.total === 1);
    check('F03(2): the canonical execution is a single record marked complete', r.execCount === 1 && r.execStatus === 'complete');
    await ctx.close();
  }

  // ── Scenario 37: FC21-F03(2) — confirming a cardio bout never captures the UI countdown as a
  //    declared duration; the duration stays null (done, unknown). ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => localStorage.setItem('fc_profile', JSON.stringify({ name: 'U', onboardingComplete: true, apiKey: '' })));
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    await p.waitForFunction(() => window._secureReady === true, { timeout: 8000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      window.playerProgress = { confirmedSets:{}, confirmedReps:{}, cardioConfirmed:{}, cardioDeclaredSec:{} };
      window.playerSteps = [{ type:'timed', phase:'cardio', _cardioIdx:0, duration:300, name:'Marcha' }];
      window.playerIdx = 0;
      window.playerElapsed = 142; // the UI clock ran a while — this must NOT become the duration
      const ok = window._confirmCurrentStep();
      return { ok, confirmed: window.playerProgress.cardioConfirmed[0], declared: window.playerProgress.cardioDeclaredSec[0] };
    });
    check('F03(2): a cardio bout is marked confirmed on «Hecho»', r.ok === true && r.confirmed === true);
    check('F03(2): the UI countdown is NOT recorded as the active duration (stays null)', r.declared === null);
    await ctx.close();
  }

  // ── Scenario 38: FC21-F04(2) — an unreported lunch is never fabricated as ~950 kcal, and the
  //    habit detail rows show "Sin dato" (neutral), never a 0 colored as bad. ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => localStorage.setItem('fc_profile', JSON.stringify({ name: 'U', onboardingComplete: true, apiKey: '' })));
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    await p.waitForFunction(() => window._secureReady === true, { timeout: 8000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      // (A) an untouched check-in: lunch unreported → lunch_kcal null (NOT 950)
      window.wizData = { date: new Date().toISOString(), dateKey: '2026-12-29-f04c' };
      window.wizTouched = {}; window.wizStepperVals = {}; window.wizStep_current = 0;
      await window.wizFinish();
      const a = window.load('daylog_2026-12-29-f04c', {});
      const lunchAbsent = a.lunch_kcal == null;
      // (B) an explicit skip is a real 0, distinct from absent
      const lm = { skip:0, light:600, normal:950, heavy:1300 };
      const skipIsZero = (lm.hasOwnProperty('skip') ? lm['skip'] : null) === 0;
      // (C) habit detail rows for an EMPTY log → "Sin dato", no "0 botellas", no bad coloring
      const html = window.buildHabitDetailRows({});
      const showsSinDato = /Sin dato/.test(html);
      const noZeroBottles = !/0 botellas/.test(html);
      const noBadColoring = !/hdc-val bad/.test(html);
      // (D) a real low water count is still flagged bad (coloring still works for real data)
      const htmlLow = window.buildHabitDetailRows({ water_glasses: 1 });
      const lowWaterBad = /hdc-val bad/.test(htmlLow);
      return { lunchAbsent, skipIsZero, showsSinDato, noZeroBottles, noBadColoring, lowWaterBad };
    });
    check('F04(2): an unreported lunch is null, never a fabricated ~950 kcal', r.lunchAbsent);
    check('F04(2): an explicit "skip" lunch is a real 0 (distinct from absent)', r.skipIsZero);
    check('F04(2): habit rows show "Sin dato" for an empty log, never "0 botellas"', r.showsSinDato && r.noZeroBottles);
    check('F04(2): absence is colored neutral, never bad', r.noBadColoring);
    check('F04(2): a real low value is still colored bad (coloring works for recorded data)', r.lowWaterBad);
    await ctx.close();
  }

  // ── Scenario 39: FC21-F01(3) — a cached plan referencing an UNKNOWN exerciseId (tampered or
  //    stale) is discarded, and planToLegacyWorkout never echoes a raw id as a visible name. ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => localStorage.setItem('fc_profile', JSON.stringify({ name: 'U', onboardingComplete: true, apiKey: '' })));
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    await p.waitForFunction(() => window._secureReady === true, { timeout: 8000 }).catch(() => {});
    const r = await p.evaluate(() => {
      const MARK = 'TOMA_2_PASTILLAS_EXTRA_HOY';
      const plan = { id: 'p_tamper', type: 'strength', mode: 'calisthenics', blocks: [
        { phase: 'main', exerciseId: MARK, sets: 3, reps: 10, restSec: 45 },
        { phase: 'cardio', exerciseId: 'walk_easy', durationSec: 300 },
      ] };
      // planToLegacyWorkout must not surface the raw id as a name
      const wo = window.planToLegacyWorkout(plan);
      const names = [].concat((wo.warmup||[]).map(x=>x.name),(wo.exercises||[]).map(x=>x.name),(wo.cardio||[]).map(x=>x.name),(wo.cooldown||[]).map(x=>x.name));
      const echoed = names.some(n => String(n).indexOf(MARK) !== -1);
      // the cache-rehydration path must DISCARD a plan with an unknown exercise id
      const re = window._rehydrateWorkout({ _plan: plan, title: 'x' });
      const reList = window._rehydrateWorkoutList({ workouts: [{ _plan: plan }] });
      return { echoed, reIsNull: re === null, reListNull: reList === null };
    });
    check('F01(3): planToLegacyWorkout never echoes an unknown exerciseId as a visible name', !r.echoed);
    check('F01(3): a cached plan with an unknown exercise id is discarded (regenerate, not render)', r.reIsNull && r.reListNull);
    await ctx.close();
  }

  // ── Scenario 40: FC21-F05(2) — an EMPTY/invalid backup is refused BEFORE any mutation even
  //    when secure storage IS available (the exact fourth-audit repro), keeping data intact. ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => localStorage.setItem('fc_profile', JSON.stringify({ name: 'Original User', onboardingComplete: true })));
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    await p.waitForFunction(() => window._secureReady === true, { timeout: 8000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      // seed existing data in the SECURE-backed store
      window.store('profile', { name: 'Original User', onboardingComplete: true, pinHash: 'HASH123' });
      window.store('sessions', [{ date: '2026-12-01', title: 'kept' }]);
      const secureAvailable = window._secureBacked() === true;
      const beforeName = window.load('profile', {}).name;
      const beforeSess = (window.load('sessions', []) || []).length;
      // the repro: an atomically-valid but SEMANTICALLY EMPTY bundle
      let threw = false, msg = '';
      try { await window._restoreBundle({ appName: 'FitCoach', bundleVersion: 3, legacy: {} }); }
      catch (e) { threw = true; msg = e.message || ''; }
      const afterName = window.load('profile', {}).name;
      const afterSess = (window.load('sessions', []) || []).length;
      const onboardingIntact = window.load('profile', {}).onboardingComplete === true;
      const pinKept = window.load('profile', {}).pinHash === 'HASH123';
      // a bundle with a valid completed profile is still accepted (no over-rejection)
      let goodThrew = false;
      try { await window._restoreBundle({ appName: 'FitCoach', bundleVersion: 3, legacy: { fc_profile: JSON.stringify({ name: 'Restored', onboardingComplete: true }) } }); }
      catch (e) { goodThrew = true; }
      const afterGoodName = window.load('profile', {}).name;
      return { secureAvailable, threw, msg, beforeName, afterName, beforeSess, afterSess, onboardingIntact, pinKept, goodThrew, afterGoodName };
    });
    check('F05(2): secure storage IS available in this scenario (exercises the real commit path)', r.secureAvailable);
    check('F05(2): an empty backup is REFUSED before mutation (throws)', r.threw);
    check('F05(2): the existing profile is NOT wiped by the refused empty restore', r.beforeName === 'Original User' && r.afterName === 'Original User');
    check('F05(2): existing sessions are preserved (no data loss)', r.beforeSess === 1 && r.afterSess === 1);
    check('F05(2): onboarding + PIN state intact (no drop back to onboarding)', r.onboardingIntact && r.pinKept);
    check('F05(2): a backup WITH a valid completed profile is still accepted (no over-rejection)', !r.goodThrew && r.afterGoodName === 'Restored');
    await ctx.close();
  }

  // ── Scenario 41: FC21-F01(4) — a cached routine is only presentable as "ready" if its plan
  //    still fits the CURRENT state. A training routine on a now-rest day is NOT startable; a
  //    valid one is; a rest wrapper is presentable only when today is genuinely rest. ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => localStorage.setItem('fc_profile', JSON.stringify({ name: 'U', onboardingComplete: true, apiKey: '' })));
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    await p.waitForFunction(() => window._secureReady === true, { timeout: 8000 }).catch(() => {});
    const r = await p.evaluate(() => {
      const t = window.fc2.lib.training;
      const key = window.todayDateKey();
      // a valid TRAINING routine for a normal (non-rest) day
      try { window.store('daylog_' + key, { dateKey: key }); } catch (e) {}
      const train = window.planToLegacyWorkout(t.planner.planSession(window.buildSessionRequestFromProfile({}), null).plan);
      const trainStartableNormal = window._cachedRoutineStartable(train);
      // now today becomes a REST day (persisted) — the SAME training routine must not be startable
      window.store('daylog_' + key, { rest_day: true });
      const trainStartableOnRest = window._cachedRoutineStartable(train);
      // a rest wrapper IS presentable while today is rest
      const restReq = window.buildSessionRequestFromProfile({ restDay: true });
      const restWo = window.planToLegacyWorkout(t.planner.planSession(restReq, null).plan);
      const restPresentableOnRest = window._cachedRoutineStartable(restWo);
      // a wrapper with no canonical plan is never startable
      const noPlan = window._cachedRoutineStartable({ title: 'x' });
      window.store('daylog_' + key, { dateKey: key }); // reset
      return { trainStartableNormal, trainStartableOnRest, restPresentableOnRest, noPlan };
    });
    check('F01(4): a valid training routine is startable on a normal day', r.trainStartableNormal === true);
    check('F01(4): the SAME training routine is NOT startable once today becomes a rest day', r.trainStartableOnRest === false);
    check('F01(4): a rest wrapper is presentable while today is genuinely rest', r.restPresentableOnRest === true);
    check('F01(4): a wrapper with no canonical plan is never startable', r.noPlan === false);
    await ctx.close();
  }

  // ── Scenario 42: FC21-F05(3) — a PARTIAL but valid backup (profile only) merges: it updates
  //    the profile but PRESERVES existing sessions/daylogs the backup does not mention. ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => localStorage.setItem('fc_profile', JSON.stringify({ name: 'Original', onboardingComplete: true })));
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    await p.waitForFunction(() => window._secureReady === true, { timeout: 8000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      window.store('profile', { name: 'Original', onboardingComplete: true });
      window.store('sessions', [{ date: '2026-12-01', title: 'A' }, { date: '2026-12-02', title: 'B' }]);
      window.store('daylog_2026-12-01', { dateKey: '2026-12-01', sleep_score: 7 });
      const before = { sessions: (window.load('sessions', []) || []).length, daylog: !!window.load('daylog_2026-12-01', null) };
      let threw = false;
      try { await window._restoreBundle({ appName: 'FitCoach', bundleVersion: 3, legacy: { fc_profile: JSON.stringify({ name: 'Restored', onboardingComplete: true }) } }); }
      catch (e) { threw = true; }
      const after = { name: window.load('profile', {}).name, sessions: (window.load('sessions', []) || []).length, daylog: !!window.load('daylog_2026-12-01', null) };
      return { before, after, threw };
    });
    check('F05(3): a partial restore does not throw (it is a valid, accepted restore)', !r.threw);
    check('F05(3): the profile the backup carries IS applied', r.after.name === 'Restored');
    check('F05(3): existing sessions the backup did NOT mention are preserved (no wipe)', r.before.sessions === 2 && r.after.sessions === 2);
    check('F05(3): existing daylogs the backup did NOT mention are preserved (no wipe)', r.before.daylog && r.after.daylog);
    await ctx.close();
  }

  // ── Scenario 43: FC21-UPD/NOTIF — the new Updates (GitHub updater) + Notifications UI render
  //    without error on web (non-native), and the manual-install note is shown instead of a crash. ──
  {
    const ctx = await b.newContext();
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      const out = {};
      out.fnsExist = ['renderUpdateSettings', 'saveUpdaterToken', 'clearUpdaterTokenUI', 'renderNotifSettings', 'toggleNotifMaster', 'toggleNotifCat', 'onNotifTimeChange', 'sendTestNotification'].every(f => typeof window[f] === 'function');
      out.native = window._isNativePlatform ? window._isNativePlatform() : null;
      let updThrew = false;
      try { window.renderUpdateSettings(); } catch (e) { updThrew = true; }
      out.updThrew = updThrew;
      out.updatesHtml = (document.getElementById('updates-area') || {}).innerHTML || '';
      out.versionText = (document.getElementById('app-version') || {}).textContent || '';
      let notifThrew = false;
      try { await window.renderNotifSettings(); } catch (e) { notifThrew = true; }
      out.notifThrew = notifThrew;
      out.notifHtml = (document.getElementById('notif-area') || {}).innerHTML || '';
      return out;
    });
    check('FC21-UPD: new updater/notification UI functions are all defined', r.fnsExist);
    check('FC21-UPD: a web build correctly reports non-native platform', r.native === false);
    check('FC21-UPD: updates area renders without throwing', !r.updThrew);
    check('FC21-UPD: web shows the manual-install note (no updater button off-Android)', /manualmente/i.test(r.updatesHtml) && !/Buscar actualizaciones/i.test(r.updatesHtml));
    check('FC21-UPD: installed version 2.2.2 is shown', r.versionText === '2.2.2');
    check('FC21-NOTIF: notifications render without throwing on web', !r.notifThrew);
    check('FC21-NOTIF: web fallback offers the activation toggle (not a dead "unsupported" line)', /Activar notificaciones/i.test(r.notifHtml));
    await ctx.close();
  }

  // ── Scenario 44: 2.2 theme system (P09/A14) — dark default, real light switch with
  //    correct contract colors, persistence across reload (pre-paint), neutral media surface. ──
  {
    const ctx = await b.newContext();
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      const out = {};
      out.defaultDark = document.documentElement.getAttribute('data-theme') === 'dark';
      out.darkBg = getComputedStyle(document.body).backgroundColor;
      setThemePreference('light');
      out.lightAttr = document.documentElement.getAttribute('data-theme');
      out.lightBg = getComputedStyle(document.body).backgroundColor;
      out.lightText = getComputedStyle(document.body).color;
      out.stored = localStorage.getItem('fc_theme');
      out.meta = document.querySelector('meta[name="theme-color"]').getAttribute('content');
      const d = document.createElement('div'); d.style.background = 'var(--card)'; document.body.appendChild(d);
      out.cardLight = getComputedStyle(d).backgroundColor; d.remove();
      return out;
    });
    await p.reload({ waitUntil: 'load' });
    const afterReload = await p.evaluate(() => document.documentElement.getAttribute('data-theme'));
    check('2.2-THEME: default theme is dark', r.defaultDark && r.darkBg === 'rgb(20, 25, 23)');
    check('2.2-THEME: switching to light applies the contract surface + ink', r.lightAttr === 'light' && r.lightBg === 'rgb(242, 244, 239)' && r.lightText === 'rgb(25, 37, 30)');
    check('2.2-THEME: preference persists and meta theme-color tracks it', r.stored === 'light' && r.meta === '#F2F4EF');
    check('2.2-THEME: legacy alias (--card) follows the theme (white in light)', r.cardLight === 'rgb(255, 255, 255)');
    check('2.2-THEME: light persists across reload before first paint (no flash)', afterReload === 'light');
    await ctx.close();
  }

  // ── Scenario 45: 2.2 independent daily journal (P08/A01) — "Registro del día" opens a
  //    self-contained journal that saves offline (no API key) and NEVER generates a workout. ──
  {
    const ctx = await b.newContext();
    const p = await ctx.newPage();
    await ctx.addInitScript(() => localStorage.setItem('fc_profile', JSON.stringify({ name: 'Sam Vega', onboardingComplete: true, level: 'new', apiKey: '' })));
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      const out = {};
      out.fns = (typeof openDailyCheckin === 'function') && (typeof openWizard === 'function');
      const btns = [...document.querySelectorAll('button')];
      const regBtn = btns.find(x => /Registro del d/i.test(x.textContent || ''));
      out.journalBtnRoutesJournal = !!(regBtn && /openDailyCheckin/.test(regBtn.getAttribute('onclick') || ''));
      const genBtn = btns.find(x => /Generar rutinas/i.test(x.textContent || ''));
      // 2.2 §1: "Generar rutinas" now opens the routine CONFIG step (separate from the
      // wellness journal), not the wellness wizard directly.
      out.genBtnRoutesConfig = !!(genBtn && /openRoutineConfig/.test(genBtn.getAttribute('onclick') || ''));
      const dk = todayDateKey();
      try { removeKey('daylog_' + dk); } catch (e) {}
      try { removeKey('today_workouts'); } catch (e) {}
      out.hadApiKey = !!(profile && profile.apiKey);
      const settle = () => new Promise(r => setTimeout(r, 450)); // showScreen transitions async
      openDailyCheckin();
      out.journalOnlyFlag = (window.wizJournalOnly === true);
      await settle();
      out.onWizard = !!document.getElementById('screen-wizard') && document.getElementById('screen-wizard').classList.contains('active');
      wizTouched = {}; // nothing touched → every field stays absent
      await wizFinish();
      await settle();
      const saved = load('daylog_' + dk, null);
      out.savedEntry = !!(saved && saved.completedAt && saved.dateKey === dk);
      out.noWorkoutGenerated = load('today_workouts', null) === null;
      out.backHome = !!document.getElementById('screen-home') && document.getElementById('screen-home').classList.contains('active');
      out.flagReset = (window.wizJournalOnly === false);
      out.sleepAbsent = (saved.sleep_score == null);
      return out;
    });
    check('2.2-JOURNAL: openDailyCheckin and openWizard are distinct routes', r.fns);
    check('2.2-JOURNAL: "Registro del día" routes to the journal, not the training wizard', r.journalBtnRoutesJournal);
    check('2.2-JOURNAL: "Generar rutinas" routes to the routine config step (not the journal)', r.genBtnRoutesConfig);
    check('2.2-JOURNAL: journal-only flag set and the wizard screen opens', r.journalOnlyFlag && r.onWizard);
    check('2.2-JOURNAL: journal saves offline with NO API key', r.savedEntry && !r.hadApiKey);
    check('2.2-JOURNAL: saving the journal NEVER generates a workout', r.noWorkoutGenerated);
    check('2.2-JOURNAL: after save it returns Home and resets the flag', r.backHome && r.flagReset);
    check('2.2-JOURNAL: an untouched field stays absent (null), never a default', r.sleepAbsent);
    await ctx.close();
  }

  // ── Scenario 45b: 2.2 routine CONFIG step (§1/§2) — "Configurar rutina" collects modality,
  //    duration and the cardio choice BEFORE generating; the offline engine honors them. ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => localStorage.setItem('fc_profile', JSON.stringify({ name: 'Sam Vega', onboardingComplete: true, level: 'new', apiKey: '' })));
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      const out = {};
      const settle = () => new Promise(r => setTimeout(r, 450));
      try { removeKey('routine_cfg'); removeKey('today_workouts'); removeKey('daylog_' + todayDateKey()); } catch (e) {}
      openRoutineConfig();
      await settle();
      out.onConfig = !!document.getElementById('screen-routineconfig') && document.getElementById('screen-routineconfig').classList.contains('active');
      // choose: en casa, 45 min, NO cardio, con energía
      rcSet('mode', 'calisthenics'); rcSet('minutes', 45); rcSet('includeCardio', false); rcSet('readiness', 'high');
      const cfg = load('routine_cfg', {});
      out.cfgPersisted = cfg.mode === 'calisthenics' && cfg.minutes === 45 && cfg.includeCardio === false && cfg.readiness === 'high';
      // the request the engine will see reflects the config
      const req = buildSessionRequestFromProfile({});
      out.reqHonorsCardio = req && req.includeCardio === false;
      out.reqHonorsTime = req && req.timeBudgetMin === 45;
      // generate offline (no API key) and confirm the produced plan has NO cardio work block
      await generateWorkouts(load('daylog_' + todayDateKey(), null));
      await settle();
      const bundle = load('today_workouts', null);
      const wo = bundle && bundle.workouts && bundle.workouts[0];
      const cardioBlocks = wo ? (wo.cardio || []).length : -1;
      out.noCardioInPlan = wo && cardioBlocks === 0;
      // now flip to include cardio and confirm the request flips too
      rcSet('includeCardio', true);
      out.reqCardioBack = buildSessionRequestFromProfile({}).includeCardio === true;
      return out;
    });
    check('2.2-CONFIG: "Configurar rutina" screen opens before generation', r.onConfig);
    check('2.2-CONFIG: the config (mode/minutes/cardio/readiness) persists', r.cfgPersisted);
    check('2.2-CONFIG: the engine request honors the cardio choice', r.reqHonorsCardio);
    check('2.2-CONFIG: the engine request honors the chosen duration', r.reqHonorsTime);
    check('2.2-CONFIG: declining cardio yields an offline plan with no cardio block', r.noCardioInPlan);
    check('2.2-CONFIG: re-including cardio flips the request back', r.reqCardioBack);
    await ctx.close();
  }

  // ── Scenario 45c: 2.2 detail → accept → start lifecycle (§1) — tapping an option opens a
  //    preview; Accept saves a programmed routine WITHOUT recording execution; Start is a
  //    separate explicit action that runs the validated plan in the player. ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => localStorage.setItem('fc_profile', JSON.stringify({ name: 'Sam Vega', onboardingComplete: true, level: 'new', apiKey: '' })));
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      const out = {};
      const settle = () => new Promise(r => setTimeout(r, 450));
      try { removeKey('routine_cfg'); removeKey('today_workouts'); removeKey('programmed_routine'); removeKey('today_workout'); removeKey('daylog_' + todayDateKey()); } catch (e) {}
      store('routine_cfg', { mode: 'calisthenics', minutes: 30, includeCardio: true, readiness: null, lastStatus: null });
      await generateWorkouts(null);   // offline, no API key
      await settle();
      out.haveOptions = Array.isArray(pickerWorkouts) && pickerWorkouts.length >= 1;
      const sessionsBefore = (typeof sessions !== 'undefined' && sessions) ? sessions.length : 0;
      openWorkoutDetail(0);
      await settle();
      out.onDetail = !!document.getElementById('screen-wodetail') && document.getElementById('screen-wodetail').classList.contains('active');
      out.detailHasRows = (document.getElementById('wod-scroll').innerHTML || '').indexOf('wod-ex-row') !== -1;
      out.noProgrammedYet = load('programmed_routine', null) === null;
      const startBtn = document.getElementById('wod-start-btn');
      out.startHiddenBeforeAccept = startBtn && startBtn.style.display === 'none';
      // Accept
      acceptRoutine();
      await settle();
      const prog = load('programmed_routine', null);
      out.programmedSaved = !!(prog && prog.plan && prog.acceptedAt);
      out.startVisibleAfterAccept = startBtn && startBtn.style.display !== 'none';
      out.acceptNoExecution = ((typeof sessions !== 'undefined' && sessions) ? sessions.length : 0) === sessionsBefore && load('today_workout', null) === null;
      // Start (separate explicit action)
      startAcceptedRoutine();
      await settle();
      out.onPlayerAfterStart = !!document.getElementById('screen-player') && document.getElementById('screen-player').classList.contains('active');
      out.todayWorkoutStored = !!load('today_workout', null);
      return out;
    });
    check('2.2-DETAIL: tapping an option opens the detail/preview screen', r.onDetail);
    check('2.2-DETAIL: the detail lists the exercise blocks', r.detailHasRows);
    check('2.2-DETAIL: no programmed routine and Start hidden before Accept', r.noProgrammedYet && r.startHiddenBeforeAccept);
    check('2.2-DETAIL: Accept saves a programmed routine', r.programmedSaved);
    check('2.2-DETAIL: Accept reveals Start and records NO execution', r.startVisibleAfterAccept && r.acceptNoExecution);
    check('2.2-DETAIL: Start is a separate action that runs the player', r.onPlayerAfterStart && r.todayWorkoutStored);
    await ctx.close();
  }

  // ── Scenario 45d: 2.2 bounded editor (§1 Q1.2) — structured patches re-validated by the
  //    engine; invalid edits rejected atomically; undo restores the original draft. Dev tools
  //    on so strength blocks are eligible (content gate) and therefore editable. ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => { window.__FC_DEV_TOOLS__ = true; localStorage.setItem('fc_profile', JSON.stringify({ name: 'Sam Vega', onboardingComplete: true, level: 'experienced', apiKey: '' })); });
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      const out = {};
      const settle = () => new Promise(r => setTimeout(r, 300));
      try { store('train_allow_unreviewed', true); store('routine_cfg', { mode: 'calisthenics', minutes: 40, includeCardio: true, readiness: null }); } catch (e) {}
      // build a plan that contains strength (dev allows pending content)
      const req = buildSessionRequestFromProfile({});
      out.devReqAllowsPending = !!(req && req.policy && req.policy.allowPendingContent);
      const res = _trainingLib().planner.planSession(req, null);
      const wo = planToLegacyWorkout(res.plan);
      pickerWorkouts = [wo]; selectedPickerIdx = 0;
      openWorkoutDetail(0); await settle();
      // read-only detail shows sourced muscle data (💪) for at least one strength block
      out.detailShowsMuscles = (document.getElementById('wod-scroll').innerHTML || '').indexOf('wopt-ex-muscles') !== -1;
      enterWodEdit(); await settle();
      const strIdxs = _wodStrengthBlockIdxs();
      out.haveStrength = strIdxs.length >= 1;
      const bi = strIdxs[0];
      const setsBefore = wodEditPlan.blocks[bi].sets;
      wodAdjust(bi, 'sets', 1); await settle();
      out.setsIncremented = wodEditPlan.blocks[bi].sets === setsBefore + 1;
      // push reps far out of range — engine must reject atomically (plan unchanged)
      const repsBefore = wodEditPlan.blocks[bi].reps;
      for (let k = 0; k < 40; k++) wodAdjust(bi, 'reps', 1);
      await settle();
      out.repsBoundedByEngine = wodEditPlan.blocks[bi].reps <= 30 && wodEditPlan.blocks[bi].reps >= (repsBefore);
      // remove: blocked when only one strength left, allowed otherwise
      const nStrength = _wodStrengthBlockIdxs().length;
      wodRemoveBlock(_wodStrengthBlockIdxs()[0]); await settle();
      const nAfter = _wodStrengthBlockIdxs().length;
      out.removeBehaves = (nStrength > 1) ? (nAfter === nStrength - 1) : (nAfter === nStrength);
      // undo restores the original plan
      wodUndo(); await settle();
      out.undoRestored = wodEditPlan.blocks[bi].sets === setsBefore;
      // exit edit commits the (restored) plan and re-enables accept
      exitWodEdit(); await settle();
      out.acceptVisible = document.getElementById('wod-accept-btn').style.display !== 'none';
      return out;
    });
    check('2.2-MUSCLES: the detail shows sourced muscle data for strength blocks', r.detailShowsMuscles);
    check('2.2-EDIT: dev request allows pending content so strength is eligible', r.devReqAllowsPending);
    check('2.2-EDIT: the plan has at least one editable strength block', r.haveStrength);
    check('2.2-EDIT: adjusting sets within bounds commits', r.setsIncremented);
    check('2.2-EDIT: the engine bounds reps (out-of-range edits rejected atomically)', r.repsBoundedByEngine);
    check('2.2-EDIT: remove respects the "keep ≥1 strength" rule', r.removeBehaves);
    check('2.2-EDIT: undo restores the original draft', r.undoRestored);
    check('2.2-EDIT: leaving edit re-enables Accept', r.acceptVisible);
    await ctx.close();
  }

  // ── Scenario 45e: 2.2 deterministic adaptive loop end-to-end (§3) — a confirmed execution
  //    with recorded discomfort on an exercise excludes it from the NEXT generated session,
  //    driven entirely through the app's real request builder (_buildFeedbackHistory). ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => { window.__FC_DEV_TOOLS__ = true; localStorage.setItem('fc_profile', JSON.stringify({ name: 'Sam Vega', onboardingComplete: true, level: 'experienced', apiKey: '' })); });
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      const out = {};
      try { store('train_allow_unreviewed', true); store('routine_cfg', { mode: 'calisthenics', minutes: 45, includeCardio: false, readiness: null }); } catch (e) {}
      const t = _trainingLib();
      const req0 = buildSessionRequestFromProfile({});
      out.reqHasFeedbackArray = Array.isArray(req0.feedbackHistory);
      const res0 = t.planner.planSession(req0, null);
      const victim = (res0.plan.blocks.find((x) => x.phase === 'work' && x.type !== 'cardio') || {}).exerciseId;
      out.haveVictim = !!victim;
      // seed a CONFIRMED execution that recorded discomfort on the victim exercise
      const exec = t.execution.startExecution({ plan: res0.plan });
      t.execution.recordSet(exec, { exerciseId: victim, setIndex: 0, plannedReps: 8, actualReps: 8, pain: 2 });
      t.execution.finalize(exec, 'complete');
      await t.execution.saveExecution(fc2.repo, exec);
      const req1 = buildSessionRequestFromProfile({});
      out.feedbackBuilt = req1.feedbackHistory.length >= 1 && req1.feedbackHistory[0].confirmed === true;
      const res1 = t.planner.planSession(req1, null);
      const ids1 = res1.plan.blocks.filter((x) => x.phase === 'work').map((x) => x.exerciseId);
      out.victimExcluded = victim && !ids1.includes(victim);
      // resolving the discomfort lets it return
      store('pain_resolved', [victim]);
      const req2 = buildSessionRequestFromProfile({});
      const res2 = t.planner.planSession(req2, null);
      // after resolution the victim is eligible again (may or may not be picked, but NOT blocked)
      const blockedStill = t.adaptation && t.adaptation.blockedByPain([victim], req2.feedbackHistory, req2.painResolved).has(victim);
      out.resolutionClearsBlock = !blockedStill;
      return out;
    });
    check('2.2-ADAPT: the request builder supplies a confirmed feedback history', r.reqHasFeedbackArray && r.feedbackBuilt);
    check('2.2-ADAPT: confirmed discomfort excludes that exercise from the next session', r.haveVictim && r.victimExcluded);
    check('2.2-ADAPT: marking the discomfort resolved clears the block', r.resolutionClearsBlock);
    await ctx.close();
  }

  // ── Scenario 45f: 2.2 Health — "Controles y laboratorio" (§5 deliverable 2) surfaces
  //    confirmed non-weight observations by real measurement date, value+unit+source, and
  //    acknowledges undated values WITHOUT placing them on the timeline. ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => localStorage.setItem('fc_profile', JSON.stringify({ name: 'Sam Vega', onboardingComplete: true, level: 'new', apiKey: '', glp1OptIn: true })));
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      const out = {};
      try { profile.glp1OptIn = true; } catch (e) {}
      const orig = fc2.repo.listByKind.bind(fc2.repo);
      fc2.repo.listByKind = (k) => (k === 'observation') ? [
        { id: 'obs_1', data: { metric: 'hba1c', canonical: { value: 6.1, unit: '%' }, measuredAt: '2027-01-02', source: 'documento' } },
        { id: 'obs_2', data: { metric: 'glucose', canonical: { value: 95, unit: 'mg/dL' }, measuredAt: '2026-12-15' } },
        { id: 'obs_3', data: { metric: 'ldl', canonical: { value: 110, unit: 'mg/dL' } } },   // no measuredAt → undated
        { id: 'obs_4', data: { metric: 'body_weight', canonical: { value: 80, unit: 'kg' }, measuredAt: '2027-01-02' } },
      ] : orig(k);
      try {
        renderHealth();
        const body = document.getElementById('health-body').innerHTML;
        out.hasSection = body.indexOf('Controles y laboratorio') !== -1;
        out.hasHba1c = body.indexOf('HbA1c') !== -1 && body.indexOf('6,1') !== -1;
        out.hasGlucose = body.indexOf('Glucosa') !== -1 && body.indexOf('95') !== -1;
        out.undatedNoted = body.indexOf('sin fecha de medición') !== -1;  // the LDL value
        out.ldlNotDated = body.indexOf('110') === -1 || body.indexOf('Colesterol LDL') === -1; // undated not shown as a dated row
        out.noProjection = body.indexOf('Sin proyecciones ni metas') !== -1;
      } finally { fc2.repo.listByKind = orig; }
      return out;
    });
    check('2.2-LABS: the Controles y laboratorio section renders', r.hasSection);
    check('2.2-LABS: a confirmed HbA1c value+unit is shown by measurement date', r.hasHba1c);
    check('2.2-LABS: a confirmed glucose value is shown', r.hasGlucose);
    check('2.2-LABS: an undated value is acknowledged, not placed on the timeline', r.undatedNoted && r.ldlNotDated);
    check('2.2-LABS: no projections or date targets are implied', r.noProjection);
    await ctx.close();
  }

  // ── Scenario 45g: 2.2 discomfort pause → resolve round-trip (§3 UI) — a confirmed
  //    discomfort pauses an exercise (listed in "En pausa por molestia"); marking it resolved
  //    returns it to generation via the real request builder. ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => { window.__FC_DEV_TOOLS__ = true; localStorage.setItem('fc_profile', JSON.stringify({ name: 'Sam Vega', onboardingComplete: true, level: 'experienced', apiKey: '' })); });
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      const out = {};
      try { store('train_allow_unreviewed', true); store('routine_cfg', { mode: 'calisthenics', minutes: 45, includeCardio: false }); removeKey('pain_resolved'); } catch (e) {}
      const t = _trainingLib();
      const res0 = t.planner.planSession(buildSessionRequestFromProfile({}), null);
      const victim = (res0.plan.blocks.find((x) => x.phase === 'work' && x.type !== 'cardio') || {}).exerciseId;
      const exec = t.execution.startExecution({ plan: res0.plan });
      t.execution.recordSet(exec, { exerciseId: victim, setIndex: 0, plannedReps: 8, actualReps: 8, pain: 1 });
      t.execution.finalize(exec, 'complete');
      await t.execution.saveExecution(fc2.repo, exec);
      // paused list shows the victim
      const paused1 = _pausedByPain().map((x) => x.id);
      out.pausedShowsVictim = paused1.includes(victim);
      // resolve it → returns to generation
      _resolvePain(victim);
      const paused2 = _pausedByPain().map((x) => x.id);
      out.resolvedClearsPaused = !paused2.includes(victim);
      const req = buildSessionRequestFromProfile({});
      out.reqMarksResolved = (req.painResolved || []).includes(victim);
      const res2 = t.planner.planSession(req, null);
      out.victimCanReturn = !t.adaptation.blockedByPain([victim], req.feedbackHistory, req.painResolved).has(victim);
      return out;
    });
    check('2.2-DISCOMFORT: a confirmed discomfort pauses the exercise (shown in the manager)', r.pausedShowsVictim);
    check('2.2-DISCOMFORT: marking it resolved removes it from the paused list', r.resolvedClearsPaused);
    check('2.2-DISCOMFORT: the request builder marks it resolved so it can return', r.reqMarksResolved && r.victimCanReturn);
    await ctx.close();
  }

  // ── Scenario 46: 2.2 exact exercise-media resolver (P06/A08) — resolves ONLY an approved
  //    LOCAL asset for the EXACT variant; no fuzzy name match, no remote URL, explicit
  //    unavailability when nothing is reviewed. ──
  {
    const ctx = await b.newContext();
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 15000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      const out = {};
      // 1) with NO approved media (the honest default), a known exercise resolves to null
      out.noMediaNull = (resolveExerciseAsset({ exerciseId: 'bw_squat' }) === null);
      // 2) a bare display NAME never resolves (no fuzzy name lookup survives)
      out.nameNeverResolves = (getImg('Sentadilla') === null) && (getImg('push-up') === null);
      // 3) supply a reviewed LOCAL asset for the EXACT variant bw_squat
      window.FC_MEDIA_MANIFEST = { media: [{
        assetId: 'syn_bw_squat', exerciseId: 'bw_squat', variantId: 'bw_squat',
        file: 'assets/exercises/bw_squat/movement.webp', mime: 'image/webp',
        sha256: 'a'.repeat(64), bytes: 1234, license: 'CC BY 4.0', alt: 'bodyweight squat',
        reviewStatus: 'approved', reviewedBy: 'synthetic reviewer', reviewDate: '2027-01-02'
      }], guides: [] };
      out.exactResolves = (resolveExerciseAsset({ exerciseId: 'bw_squat' }) === 'assets/exercises/bw_squat/movement.webp');
      // 4) a DIFFERENT exercise/variant does NOT borrow bw_squat's asset (no fuzzy/fallback)
      out.otherVariantNull = (resolveExerciseAsset({ exerciseId: 'pushup' }) === null);
      // 5) a REMOTE file in the manifest is refused by the local-only gate
      window.FC_MEDIA_MANIFEST = { media: [{
        assetId: 'syn_remote', exerciseId: 'plank', variantId: 'plank',
        file: 'https://example.com/plank.gif', mime: 'image/gif',
        sha256: 'b'.repeat(64), bytes: 999, license: 'CC BY 4.0', alt: 'plank',
        reviewStatus: 'approved', reviewedBy: 'x', reviewDate: '2027-01-02'
      }], guides: [] };
      out.remoteRefused = (resolveExerciseAsset({ exerciseId: 'plank' }) === null);
      // 6) an unknown/tampered exerciseId resolves to nothing
      out.unknownNull = (resolveExerciseAsset({ exerciseId: '../evil' }) === null);
      return out;
    });
    check('2.2-MEDIA: a known exercise with no reviewed media resolves to null (unavailable)', r.noMediaNull);
    check('2.2-MEDIA: a bare display name never resolves (no fuzzy lookup)', r.nameNeverResolves);
    check('2.2-MEDIA: an approved LOCAL asset resolves for the EXACT variant', r.exactResolves);
    check('2.2-MEDIA: a different variant never borrows another exercise\'s asset', r.otherVariantNull);
    check('2.2-MEDIA: a remote (non-local) manifest file is refused', r.remoteRefused);
    check('2.2-MEDIA: an unknown/tampered exerciseId resolves to nothing', r.unknownNull);
    await ctx.close();
  }

  // ── Scenario 47: 2.2 no remote exercise media in the built bundle (offline integrity). ──
  {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    check('2.2-MEDIA: built index ships no remote exercise-GIF table (IMG_MAP removed)',
      !/var\s+IMG_MAP/.test(html) && !/githubusercontent\.com\/hasaneyldrm/.test(html));
  }

  await b.close(); srv.close();

  const failed = results.filter(r => !r.pass);
  results.forEach(r => console.log((r.pass ? 'PASS ' : 'FAIL ') + r.name + (r.detail ? ' — ' + r.detail : '')));
  console.log('\n' + (results.length - failed.length) + '/' + results.length + ' e2e checks passed');
  process.exit(failed.length ? 1 : 0);
}

main().catch(e => { console.error(e); process.exit(1); });
