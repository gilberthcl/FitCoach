// src/training/media.mjs
// FitCoach 2.1 — media + guide manifest and the content-readiness gate (contract §7).
// This is the PIPELINE only. It does NOT ship any exercise media: acquiring licensed
// or professionally-reviewed clips and a biomechanical review are owner/professional
// steps that cannot happen in this environment. An exercise becomes contentStatus
// 'active' ONLY when this validator confirms: approved + licensed + LOCAL media for
// the exact variant, plus an approved setup guide and movement guide. No external
// runtime URL is ever trusted; sourceURL is provenance only.

export const MediaMime = Object.freeze({ WEBP: 'image/webp', MP4: 'video/mp4', GIF: 'image/gif', PNG: 'image/png' });
export const ReviewStatus = Object.freeze({ APPROVED: 'approved', PENDING: 'pending', REJECTED: 'rejected' });
export const GuideType = Object.freeze({ SETUP: 'setup', TECHNIQUE: 'technique', SESSION: 'session' });

const HEX64 = /^[0-9a-f]{64}$/i;
const REQUIRED_MEDIA = ['assetId', 'exerciseId', 'variantId', 'file', 'mime', 'sha256', 'bytes', 'license', 'reviewStatus', 'alt'];

/**
 * FC21-M03: a media `file` must be a LOCAL, app-relative path and nothing else. A browser
 * resolves a protocol-relative "//host/x.webp" to "https://host/x.webp" (a remote load), and
 * resolves a root-absolute "/x" or a "file:"/"data:" URL away from the app bundle, so all of
 * those are rejected — not just "scheme://". No "..", no NUL/backslash, no drive/scheme ":".
 */
export function isLocalAssetPath(file) {
  if (typeof file !== 'string' || !file.trim()) return false;
  const s = file.trim();
  if (s.startsWith('/') || s.startsWith('\\')) return false;         // root-absolute or UNC (also catches "//host")
  if (/[a-z][a-z0-9+.-]*:/i.test(s)) return false;                   // any scheme/drive ("http:", "data:", "c:")
  if (s.includes('\\') || /[\u0000-\u001f]/.test(s)) return false;   // backslashes / control chars
  if (s.split('/').some(seg => seg === '..')) return false;          // no parent traversal
  return true;
}

/** Validate one media manifest entry. Returns { valid, errors }. */
export function validateMediaEntry(e) {
  const errors = [];
  if (!e || typeof e !== 'object') return { valid: false, errors: ['entry not an object'] };
  for (const f of REQUIRED_MEDIA) if (e[f] === undefined || e[f] === null || e[f] === '') errors.push('missing ' + f);
  if (e.mime && !Object.values(MediaMime).includes(e.mime)) errors.push('unsupported mime: ' + e.mime);
  if (e.sha256 && !HEX64.test(e.sha256)) errors.push('sha256 must be 64 hex chars');
  if (e.bytes != null && !(Number.isInteger(e.bytes) && e.bytes > 0)) errors.push('bytes must be a positive integer');
  if (e.reviewStatus && !Object.values(ReviewStatus).includes(e.reviewStatus)) errors.push('invalid reviewStatus');
  // file MUST be a local app-relative path — never a URL, protocol-relative host, or absolute path.
  if (e.file && !isLocalAssetPath(e.file)) errors.push('file must be a local path (app-relative; no URL, "//host", leading "/", ".." or scheme)');
  if (e.reviewStatus === ReviewStatus.APPROVED) {
    if (!e.license) errors.push('approved media must declare a license');
    if (!e.reviewedBy || !e.reviewDate) errors.push('approved media must record reviewer + date');
  }
  return { valid: errors.length === 0, errors };
}

/** Validate one guide. Steps may reference media by assetId (resolved locally). */
export function validateGuide(g) {
  const errors = [];
  if (!g || typeof g !== 'object') return { valid: false, errors: ['guide not an object'] };
  if (!g.guideId) errors.push('missing guideId');
  if (!Object.values(GuideType).includes(g.type)) errors.push('invalid guide type');
  if (!Array.isArray(g.steps) || g.steps.length === 0) errors.push('guide needs at least one step');
  else g.steps.forEach((s, i) => { if (!s || typeof s.text !== 'string' || !s.text.trim()) errors.push(`step ${i} needs text`); });
  if (g.reviewStatus && !Object.values(ReviewStatus).includes(g.reviewStatus)) errors.push('invalid reviewStatus');
  return { valid: errors.length === 0, errors };
}

/** Validate a whole manifest (media[] + guides[]). Returns indexes + errors. */
export function validateManifest({ media = [], guides = [] } = {}) {
  const errors = [];
  const mediaByVariant = new Map();     // variantId -> approved media entries
  const guidesById = new Map();
  media.forEach((e, i) => {
    const v = validateMediaEntry(e);
    if (!v.valid) { errors.push(`media[${i}] (${e?.assetId || '?'}): ${v.errors.join('; ')}`); return; }
    if (e.reviewStatus === ReviewStatus.APPROVED) {
      if (!mediaByVariant.has(e.variantId)) mediaByVariant.set(e.variantId, []);
      mediaByVariant.get(e.variantId).push(e);
    }
  });
  guides.forEach((g, i) => {
    const v = validateGuide(g);
    if (!v.valid) { errors.push(`guide[${i}] (${g?.guideId || '?'}): ${v.errors.join('; ')}`); return; }
    guidesById.set(g.guideId, g);
  });
  return { valid: errors.length === 0, errors, mediaByVariant, guidesById };
}

/**
 * Decide an exercise's content readiness from a validated manifest. 'active' ONLY
 * when the exact variant has approved+licensed+local media AND an approved setup
 * guide AND an approved technique (movement) guide. Anything short ⇒ 'pending'
 * (nothing fabricated, nothing shipped as complete).
 */
export function resolveContentStatus(exercise, { mediaByVariant, guidesById } = {}) {
  const reasons = [];
  const media = (mediaByVariant && mediaByVariant.get(exercise.variantId)) || [];
  if (!media.length) reasons.push('no approved media for variant');
  const setup = exercise.setupGuideId && guidesById?.get(exercise.setupGuideId);
  const move = exercise.movementGuideId && guidesById?.get(exercise.movementGuideId);
  if (!(setup && setup.type === GuideType.SETUP && setup.reviewStatus === ReviewStatus.APPROVED)) reasons.push('missing approved setup guide');
  if (!(move && move.type === GuideType.TECHNIQUE && move.reviewStatus === ReviewStatus.APPROVED)) reasons.push('missing approved technique guide');
  return { status: reasons.length === 0 ? 'active' : 'pending', reasons };
}

/** Apply manifest readiness to catalog exercises → list with resolved contentStatus. */
export function applyContentStatus(exercises, manifest) {
  const idx = (manifest && manifest.mediaByVariant) ? manifest : validateManifest(manifest || {});
  return exercises.map(ex => ({ ...ex, contentStatus: resolveContentStatus(ex, idx).status }));
}

/** The media manifest an exercise is allowed to load at runtime: local assets only. */
export function runtimeAssetsFor(exercise, manifest) {
  const media = (manifest.mediaByVariant?.get(exercise.variantId)) || [];
  // Defense in depth: never hand a non-local path to the loader even if a bad entry slipped
  // past validation; carry the declared sha256/bytes so the loader can corroborate the bytes.
  return media
    .filter(m => isLocalAssetPath(m.file))
    .map(m => ({ assetId: m.assetId, file: m.file, mime: m.mime, alt: m.alt, sha256: m.sha256, bytes: m.bytes }));
}

/**
 * FC21-M03: corroborate ACTUAL asset bytes against the manifest before trusting a clip.
 * A matching sha256 AND byte length is required — a declared hash alone is not proof. The
 * loader calls this with the fetched bytes; a mismatch means the asset is NOT shown.
 * `data` may be an ArrayBuffer or a Uint8Array. Returns { ok, reasons }.
 */
export async function verifyAssetBytes(entry, data, { subtle = (typeof crypto !== 'undefined' ? crypto.subtle : undefined) } = {}) {
  const reasons = [];
  if (!entry || typeof entry !== 'object') return { ok: false, reasons: ['no manifest entry'] };
  if (!HEX64.test(String(entry.sha256 || ''))) return { ok: false, reasons: ['manifest sha256 missing/invalid'] };
  const buf = data instanceof Uint8Array ? data : (data instanceof ArrayBuffer ? new Uint8Array(data) : null);
  if (!buf) return { ok: false, reasons: ['bytes not provided as ArrayBuffer/Uint8Array'] };
  if (Number.isInteger(entry.bytes) && entry.bytes > 0 && buf.byteLength !== entry.bytes) {
    reasons.push(`byte length ${buf.byteLength} != declared ${entry.bytes}`);
  }
  if (!subtle || !subtle.digest) return { ok: false, reasons: reasons.concat(['no SubtleCrypto to verify hash']) };
  const digest = await subtle.digest('SHA-256', buf);
  const hex = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
  if (hex.toLowerCase() !== String(entry.sha256).toLowerCase()) reasons.push('sha256 mismatch (actual ' + hex.slice(0, 12) + '…)');
  return { ok: reasons.length === 0, reasons };
}
