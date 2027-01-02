// tests/training-media.test.mjs — G3 media/guide pipeline + content-readiness gate.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateMediaEntry, validateGuide, validateManifest, resolveContentStatus,
  applyContentStatus, runtimeAssetsFor, isLocalAssetPath, verifyAssetBytes,
  MediaMime, ReviewStatus, GuideType,
} from '../src/training/media.mjs';
import { EXERCISES, ContentStatus } from '../src/training/catalog.mjs';

const sha = 'a'.repeat(64);
const approvedMedia = (over) => ({ assetId: 'm1', exerciseId: 'goblet_squat', variantId: 'goblet_squat', file: 'media/goblet.webp', mime: MediaMime.WEBP, sha256: sha, bytes: 50000, license: 'CC-BY-4.0', attribution: 'Studio', sourceURL: 'https://example.com/src', reviewStatus: ReviewStatus.APPROVED, reviewedBy: 'Prof. X', reviewDate: '2026-01-01', version: 1, alt: 'Sentadilla goblet', ...over });
const guide = (id, type) => ({ guideId: id, type, exerciseId: 'goblet_squat', steps: [{ text: 'Paso 1' }], reviewStatus: ReviewStatus.APPROVED });

test('valid approved media entry passes; missing fields fail', () => {
  assert.equal(validateMediaEntry(approvedMedia()).valid, true);
  assert.equal(validateMediaEntry(approvedMedia({ sha256: undefined })).valid, false);
  assert.equal(validateMediaEntry(approvedMedia({ alt: '' })).valid, false);
});

test('media file must be a local path, never a runtime URL', () => {
  const r = validateMediaEntry(approvedMedia({ file: 'https://cdn.example.com/x.webp' }));
  assert.equal(r.valid, false);
  assert.ok(r.errors.some(e => /local path/.test(e)));
});

test('FC21-M03: protocol-relative / absolute / scheme paths are all rejected (not just scheme://)', () => {
  for (const bad of ['//evil.com/x.webp', '/etc/passwd', 'data:image/webp;base64,AAA', 'file:///x', 'c:\\x.webp', '..\\x', 'media/../../secret.webp']) {
    assert.equal(isLocalAssetPath(bad), false, 'should reject ' + bad);
    assert.equal(validateMediaEntry(approvedMedia({ file: bad })).valid, false, 'manifest should reject ' + bad);
  }
  assert.equal(isLocalAssetPath('media/clips/goblet.webp'), true);
  assert.equal(validateMediaEntry(approvedMedia({ file: 'media/clips/goblet.webp' })).valid, true);
});

test('FC21-M03: verifyAssetBytes corroborates real bytes against the declared sha256 + length', async () => {
  const bytes = new TextEncoder().encode('fake-clip-bytes');
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const realSha = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
  const good = await verifyAssetBytes({ sha256: realSha, bytes: bytes.byteLength }, bytes);
  assert.equal(good.ok, true);
  // wrong hash → rejected
  const badHash = await verifyAssetBytes({ sha256: 'b'.repeat(64), bytes: bytes.byteLength }, bytes);
  assert.equal(badHash.ok, false);
  assert.ok(badHash.reasons.some(r => /sha256 mismatch/.test(r)));
  // right hash but wrong declared length → rejected
  const badLen = await verifyAssetBytes({ sha256: realSha, bytes: bytes.byteLength + 1 }, bytes);
  assert.equal(badLen.ok, false);
  assert.ok(badLen.reasons.some(r => /byte length/.test(r)));
});

test('approved media must declare license + reviewer + date', () => {
  assert.equal(validateMediaEntry(approvedMedia({ license: '' })).valid, false);
  assert.equal(validateMediaEntry(approvedMedia({ reviewedBy: undefined })).valid, false);
});

test('bad sha / mime / bytes rejected', () => {
  assert.equal(validateMediaEntry(approvedMedia({ sha256: 'xyz' })).valid, false);
  assert.equal(validateMediaEntry(approvedMedia({ mime: 'image/tiff' })).valid, false);
  assert.equal(validateMediaEntry(approvedMedia({ bytes: 0 })).valid, false);
});

test('guide validation requires type + steps', () => {
  assert.equal(validateGuide(guide('g1', GuideType.SETUP)).valid, true);
  assert.equal(validateGuide({ guideId: 'g', type: 'bogus', steps: [] }).valid, false);
});

test('exercise becomes active ONLY with approved media + approved setup + technique guides', () => {
  const ex = { ...EXERCISES.find(e => e.exerciseId === 'goblet_squat'), setupGuideId: 'g_setup', movementGuideId: 'g_tech' };
  const manifest = validateManifest({
    media: [approvedMedia()],
    guides: [guide('g_setup', GuideType.SETUP), guide('g_tech', GuideType.TECHNIQUE)],
  });
  assert.equal(manifest.valid, true);
  assert.equal(resolveContentStatus(ex, manifest).status, 'active');

  // remove the technique guide → pending
  const partial = validateManifest({ media: [approvedMedia()], guides: [guide('g_setup', GuideType.SETUP)] });
  const r = resolveContentStatus(ex, partial);
  assert.equal(r.status, 'pending');
  assert.ok(r.reasons.some(x => /technique guide/.test(x)));
});

test('pending media (not approved) does not make an exercise active', () => {
  const ex = { ...EXERCISES.find(e => e.exerciseId === 'goblet_squat'), setupGuideId: 'g_setup', movementGuideId: 'g_tech' };
  const manifest = validateManifest({
    media: [approvedMedia({ reviewStatus: ReviewStatus.PENDING })],
    guides: [guide('g_setup', GuideType.SETUP), guide('g_tech', GuideType.TECHNIQUE)],
  });
  assert.equal(resolveContentStatus(ex, manifest).status, 'pending');
});

test('applyContentStatus leaves unprovisioned exercises pending (nothing shipped as complete)', () => {
  const out = applyContentStatus(EXERCISES, { media: [], guides: [] });
  assert.ok(out.every(e => e.contentStatus === 'pending'));
});

test('runtimeAssetsFor returns local files only', () => {
  const manifest = validateManifest({ media: [approvedMedia()], guides: [] });
  const ex = EXERCISES.find(e => e.exerciseId === 'goblet_squat');
  const assets = runtimeAssetsFor(ex, manifest);
  assert.equal(assets.length, 1);
  assert.ok(!/^[a-z]+:\/\//i.test(assets[0].file));
});
