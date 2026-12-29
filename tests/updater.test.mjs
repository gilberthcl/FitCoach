// tests/updater.test.mjs — G5 native updater decision + verification logic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  latestReleaseEndpoint, hostAllowed, validateUpdateManifest, safeNotes,
  parseRelease, compareVersionCode, decideUpdate,
  classifyReleaseResponse, tokenAllowedForUrl, SCHEMA_VERSION,
} from '../src/updates/updater.mjs';

const CERT = 'e3e2309111cdef25df1fbc0a7394674bb5ec844abc8858089ef148eb93f6f8d6';
const manifest = (over) => ({
  schemaVersion: 1, channel: 'stable', packageId: 'io.github.gilberthcl.fitcoach',
  versionName: '2.1.0', versionCode: 20100, tag: 'v2.1.0', commit: 'abc',
  minSdk: 23, assetName: 'FitCoach-2.1.0.apk', size: 4400000, sha256: 'b'.repeat(64),
  signingCertSha256: CERT, publishedAt: '2026-01-01T00:00:00Z', notes: 'Gym & updates',
  assetUrl: 'https://github.com/gilberthcl/FitCoach/releases/download/v2.1.0/FitCoach-2.1.0.apk', ...over,
});
const installed = { packageId: 'io.github.gilberthcl.fitcoach', versionCode: 20000, signerSha256: CERT };

test('endpoint + host allowlist', () => {
  assert.match(latestReleaseEndpoint('gilberthcl', 'FitCoach'), /releases\/latest$/);
  assert.equal(hostAllowed('https://github.com/x/y/releases/download/v/z.apk'), true);
  assert.equal(hostAllowed('https://objects.githubusercontent.com/z'), true);
  assert.equal(hostAllowed('http://github.com/x'), false);   // not https
  assert.equal(hostAllowed('https://evil.example.com/x.apk'), false);
});

test('manifest validation: valid passes; bad fields fail', () => {
  assert.equal(validateUpdateManifest(manifest()).valid, true);
  assert.equal(validateUpdateManifest(manifest({ sha256: 'short' })).valid, false);
  assert.equal(validateUpdateManifest(manifest({ channel: 'beta' })).valid, false);
  assert.equal(validateUpdateManifest(manifest({ versionCode: -1 })).valid, false);
  assert.equal(validateUpdateManifest(manifest({ assetUrl: 'https://evil.com/a.apk' })).valid, false);
  assert.equal(validateUpdateManifest(manifest({ packageId: undefined })).valid, false);
});

test('release parsing rejects draft/prerelease/missing assets and bad hosts', () => {
  const good = { draft: false, prerelease: false, tag_name: 'v2.1.0', assets: [
    { name: 'fitcoach-update.json', browser_download_url: 'https://github.com/gilberthcl/FitCoach/releases/download/v2.1.0/fitcoach-update.json' },
    { name: 'FitCoach-2.1.0.apk', browser_download_url: 'https://github.com/gilberthcl/FitCoach/releases/download/v2.1.0/FitCoach-2.1.0.apk' },
  ] };
  assert.equal(parseRelease(good).ok, true);
  assert.equal(parseRelease({ ...good, draft: true }).ok, false);
  assert.equal(parseRelease({ ...good, prerelease: true }).ok, false);
  assert.equal(parseRelease({ ...good, assets: [good.assets[1]] }).ok, false);  // no manifest
  const badHost = { ...good, assets: [good.assets[0], { name: 'x.apk', browser_download_url: 'https://evil.com/x.apk' }] };
  assert.equal(parseRelease(badHost).ok, false);
});

test('decideUpdate: transport failure is an ERROR, never "up to date"', () => {
  assert.equal(decideUpdate({ installed, manifest: manifest(), fetchError: 'timeout' }).action, 'error');
});

test('decideUpdate: no published release ⇒ up_to_date; invalid manifest ⇒ reject', () => {
  assert.equal(decideUpdate({ installed, manifest: null }).action, 'up_to_date');
  assert.equal(decideUpdate({ installed, manifest: manifest({ sha256: 'bad' }) }).action, 'reject');
});

test('decideUpdate: same version up_to_date; downgrade rejected', () => {
  assert.equal(decideUpdate({ installed, manifest: manifest({ versionCode: 20000 }) }).action, 'up_to_date');
  assert.equal(decideUpdate({ installed, manifest: manifest({ versionCode: 19999 }) }).action, 'reject');
});

test('decideUpdate: package mismatch / minSdk / signer mismatch ⇒ incompatible', () => {
  assert.equal(decideUpdate({ installed, manifest: manifest({ packageId: 'com.other.app' }) }).action, 'incompatible');
  assert.equal(decideUpdate({ installed, manifest: manifest(), platformSdk: 21 }).action, 'incompatible');   // minSdk 23 > 21
  const diffSigner = decideUpdate({ installed, manifest: manifest({ signingCertSha256: 'f'.repeat(64) }) });
  assert.equal(diffSigner.action, 'incompatible');
  assert.ok(/migration/.test(diffSigner.reason));
});

test('decideUpdate: newer version, same signer, compatible ⇒ update', () => {
  const d = decideUpdate({ installed, manifest: manifest(), platformSdk: 34 });
  assert.equal(d.action, 'update');
  assert.match(d.reason, /2\.1\.0/);
});

test('safeNotes strips control chars and angle brackets', () => {
  assert.ok(!/[<>]/.test(safeNotes('<script>alert(1)</script> notes')));
  assert.equal(compareVersionCode(20100, 20000) > 0, true);
});

test('FC21-L01: unknown schemaVersion is rejected', () => {
  const r = validateUpdateManifest(manifest({ schemaVersion: SCHEMA_VERSION + 1 }));
  assert.equal(r.valid, false);
  assert.ok(r.errors.some(e => /schemaVersion/.test(e)));
  assert.equal(validateUpdateManifest(manifest()).valid, true);   // current schema still valid
});

test('FC21-L01: compareVersionCode is safe for large codes and non-finite input', () => {
  assert.equal(compareVersionCode(5_000_000_000, 4_000_000_000) > 0, true);  // beyond 32-bit, no wrap
  assert.equal(compareVersionCode('abc', 20000) < 0, true);                  // garbage never "newer"
  assert.equal(compareVersionCode(20000, 20000), 0);
});

test('FC21-H07: a 404 WITHOUT a token is an error (private repo), not "no release"', () => {
  assert.equal(classifyReleaseResponse({ status: 404, hasToken: false }).action, 'error');
  assert.equal(classifyReleaseResponse({ status: 404, hasToken: true }).action, 'no_release');
  assert.equal(classifyReleaseResponse({ status: 401 }).action, 'error');
  assert.equal(classifyReleaseResponse({ status: 403 }).action, 'error');
  assert.equal(classifyReleaseResponse({ status: 200 }).action, 'proceed');
  assert.equal(classifyReleaseResponse({ status: 500 }).action, 'error');
});

test('FC21-L01: token is attached only to GitHub API/web hosts, never the asset CDN', () => {
  assert.equal(tokenAllowedForUrl('https://api.github.com/repos/x/y/releases/latest'), true);
  assert.equal(tokenAllowedForUrl('https://github.com/x/y/releases/download/v1/a.apk'), true);
  assert.equal(tokenAllowedForUrl('https://objects.githubusercontent.com/signed?token=abc'), false);
  assert.equal(tokenAllowedForUrl('http://api.github.com/x'), false);   // not https
  assert.equal(tokenAllowedForUrl('https://evil.example.com/x'), false);
});
