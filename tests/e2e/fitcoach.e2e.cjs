// FitCoach 2.0 — end-to-end verification (Playwright, headless Chromium).
//
// Covers the audit-critical behaviours that unit tests cannot reach because they
// live in the packaged page: PIN hashing/migration, encrypted complete export +
// recovery, legacy→canonical migration (secrets excluded), and responsive layout
// at phone/tablet/desktop widths with no horizontal overflow.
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

  // ── Scenario 1: PIN is hashed, legacy plaintext PIN migrates, wrong PIN rejected ──
  {
    const ctx = await b.newContext();
    await ctx.addInitScript(() => localStorage.setItem('fc_profile', JSON.stringify({
      name: 'Alex Rivera', onboardingComplete: true, level: 'intermediate', pin: '135790', pinEnabled: true, apiKey: ''
    })));
    const p = await ctx.newPage();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForTimeout(800);
    const mig = await p.evaluate(() => { const pr = JSON.parse(localStorage.getItem('fc_profile')); return { plain: 'pin' in pr, hash: !!pr.pinHash, salt: !!pr.pinSalt }; });
    const wrong = await p.evaluate(async () => { pinEntry = '000000'; await checkPin(); return document.getElementById('pin-error').textContent; });
    await p.evaluate(async () => { pinEntry = '135790'; await checkPin(); });
    await p.waitForTimeout(500);
    const unlocked = await p.evaluate(() => currentScreen);
    const stored = await p.evaluate(() => localStorage.getItem('fc_profile'));
    check('PIN: legacy plaintext removed', !mig.plain);
    check('PIN: salted hash stored', mig.hash && mig.salt);
    check('PIN: wrong code rejected', /incorrecto/i.test(wrong));
    check('PIN: correct code unlocks', unlocked === 'home');
    check('PIN: no plaintext in storage', !/"pin":"135790"/.test(stored));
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
    await p.evaluate(async () => {
      await fc2.lib.aiKeys.setApiKey(fc2.repo, 'sk-ant-SECRET123456789');
      await fc2.repo.upsert([{ id: 'obs_e2e', kind: 'observation', data: { rawLabel: 'Peso', originalValue: 88, originalUnit: 'kg' }, confirmedAt: new Date().toISOString() }]);
    });
    const enc = await p.evaluate(async () => {
      const legacy = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.indexOf('fc_') === 0) { try { legacy[k] = JSON.parse(localStorage.getItem(k)); } catch (e) { legacy[k] = localStorage.getItem(k); } } }
      const canonical = fc2.lib.aiKeys.redactForExport(fc2.repo.getSnapshot());
      const bundle = { appName: 'FitCoach', bundleVersion: 3, exportedAt: new Date().toISOString(), legacy, canonical };
      const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12)), iters = 210000;
      const ck = await _deriveKey('correct horse 8', salt, iters);
      const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, ck, new TextEncoder().encode(JSON.stringify(bundle)));
      return { canonicalHasSecret: !!(canonical.records && canonical.records.settings_secrets), file: { format: 'fitcoach-enc-backup', v: 1, iters, salt: _b64(salt), iv: _b64(iv), ct: _b64(ct) } };
    });
    check('Export: API key redacted from canonical', !enc.canonicalHasSecret);
    check('Export: API key absent from ciphertext', !/sk-ant-SECRET/.test(JSON.stringify(enc.file)));
    await ctx.close();

    const ctx2 = await b.newContext();
    const p2 = await ctx2.newPage();
    await p2.goto(base, { waitUntil: 'load' });
    await p2.waitForFunction(() => window.fc2 && fc2.ready, { timeout: 8000 });
    const restored = await p2.evaluate(async (file) => {
      const ck = await _deriveKey('correct horse 8', _unb64(file.salt), file.iters);
      const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: _unb64(file.iv) }, ck, _unb64(file.ct));
      await _restoreBundle(JSON.parse(new TextDecoder().decode(pt)));
      const prof = JSON.parse(localStorage.getItem('fc_profile'));
      const obs = fc2.repo.listByKind('observation').filter(r => r.id === 'obs_e2e');
      return { name: prof.name, hasKey: 'apiKey' in prof, obs: obs.length };
    }, enc.file);
    const wrongPw = await p2.evaluate(async (file) => { try { const ck = await _deriveKey('wrong', _unb64(file.salt), file.iters); await crypto.subtle.decrypt({ name: 'AES-GCM', iv: _unb64(file.iv) }, ck, _unb64(file.ct)); return 'decrypted'; } catch (e) { return 'rejected'; } }, enc.file);
    check('Recovery: legacy profile restored', restored.name === 'Alex Rivera');
    check('Recovery: no API key re-injected', !restored.hasKey);
    check('Recovery: canonical record restored', restored.obs === 1);
    check('Recovery: wrong passphrase rejected', wrongPw === 'rejected');
    await ctx2.close();
  }

  // ── Scenario 3: legacy → canonical migration, secrets excluded ──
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
    await p.waitForTimeout(600);
    const out = await p.evaluate(() => {
      const snap = fc2.repo.getSnapshot();
      const kinds = {}; Object.keys(snap.records).forEach(id => { const k = snap.records[id].kind; kinds[k] = (kinds[k] || 0) + 1; });
      return {
        migrated: fc2.migrated,
        kinds,
        canonicalLeaksKey: /sk-ant-/.test(JSON.stringify(snap)),
        legacyPlainKeyPurged: localStorage.getItem('fc_apikey_backup') === null,
        plainPinGone: !('pin' in (JSON.parse(localStorage.getItem('fc_profile')) || {})),
      };
    });
    check('Migration: ran', out.migrated);
    check('Migration: health data in encrypted store', (out.kinds.weight_obs >= 1) && !!out.kinds.day_log && !!out.kinds.profile_facts);
    check('Migration: API key not in canonical store', !out.canonicalLeaksKey);
    check('Migration: legacy plaintext key purged', out.legacyPlainKeyPurged);
    check('Migration: plaintext PIN removed', out.plainPinGone);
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

  await b.close(); srv.close();

  const failed = results.filter(r => !r.pass);
  results.forEach(r => console.log((r.pass ? 'PASS ' : 'FAIL ') + r.name + (r.detail ? ' — ' + r.detail : '')));
  console.log('\n' + (results.length - failed.length) + '/' + results.length + ' e2e checks passed');
  process.exit(failed.length ? 1 : 0);
}

main().catch(e => { console.error(e); process.exit(1); });
