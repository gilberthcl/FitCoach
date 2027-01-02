// src/updates/updater.mjs
// FitCoach 2.1 — native update decision + verification logic (contract §8).
// Pure functions: no network here. The native layer performs the TLS fetch, the
// streaming SHA-256, and (authoritatively) the APK signature check; this module
// decides whether an update is valid, compatible, and safe to offer, and refuses
// to report "up to date" on a failure. It fixes F6's root cause: the old updater
// rode the service worker (absent on native) and never consulted GitHub releases.

export const CHANNELS = Object.freeze(['stable']);           // only stable is offered in-app
export const SCHEMA_VERSION = 1;                             // L01: the only manifest schema this build understands
export const ALLOWED_ASSET_HOSTS = Object.freeze([
  'api.github.com', 'github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com',
]);
// L01: the bearer token is only ever attached to GitHub's own API/web hosts. Release-asset
// downloads redirect to a signed CDN URL (objects.githubusercontent.com) that already carries
// its own auth in the query string — sending our token there would leak it, so these hosts
// are explicitly NOT token-bearing.
export const TOKEN_HOSTS = Object.freeze(['api.github.com', 'github.com']);
const HEX64 = /^[0-9a-f]{64}$/i;
const REQUIRED = ['schemaVersion', 'channel', 'packageId', 'versionName', 'versionCode', 'tag', 'assetName', 'size', 'sha256', 'signingCertSha256', 'minSdk'];

/** L01: may the GitHub token be attached to a request to this URL? Only GitHub's own hosts. */
export function tokenAllowedForUrl(url) {
  let u; try { u = new URL(String(url)); } catch { return false; }
  return u.protocol === 'https:' && TOKEN_HOSTS.includes(u.hostname);
}

export function latestReleaseEndpoint(owner, repo) {
  return `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases/latest`;
}

/** Is a URL host in the GitHub release allowlist and HTTPS? */
export function hostAllowed(url) {
  let u; try { u = new URL(String(url)); } catch { return false; }
  if (u.protocol !== 'https:') return false;
  return ALLOWED_ASSET_HOSTS.includes(u.hostname);
}

/** Strict validation of the update manifest (fitcoach-update.json). */
export function validateUpdateManifest(m) {
  const errors = [];
  if (!m || typeof m !== 'object' || Array.isArray(m)) return { valid: false, errors: ['manifest not an object'] };
  for (const f of REQUIRED) if (m[f] === undefined || m[f] === null || m[f] === '') errors.push('missing ' + f);
  // L01: refuse a manifest written for a schema this build does not understand, rather than
  // mis-reading fields that may have changed meaning.
  if (m.schemaVersion != null && m.schemaVersion !== SCHEMA_VERSION) errors.push('unsupported schemaVersion: ' + m.schemaVersion + ' (expected ' + SCHEMA_VERSION + ')');
  if (m.channel && !CHANNELS.includes(m.channel)) errors.push('unsupported channel: ' + m.channel);
  if (m.sha256 && !HEX64.test(m.sha256)) errors.push('sha256 must be 64 hex chars');
  if (m.signingCertSha256 && !HEX64.test(String(m.signingCertSha256).replace(/:/g, ''))) errors.push('signingCertSha256 must be a sha256');
  if (m.versionCode != null && !(Number.isInteger(m.versionCode) && m.versionCode > 0)) errors.push('versionCode must be a positive integer');
  if (m.size != null && !(Number.isInteger(m.size) && m.size > 0)) errors.push('size must be a positive integer');
  if (m.minSdk != null && !(Number.isInteger(m.minSdk) && m.minSdk > 0)) errors.push('minSdk must be a positive integer');
  if (m.assetUrl && !hostAllowed(m.assetUrl)) errors.push('assetUrl host not allowed');
  if (m.notes != null && typeof m.notes !== 'string') errors.push('notes must be a string');
  return { valid: errors.length === 0, errors };
}

/** Escape release notes before display (treated as untrusted text). */
export function safeNotes(notes) {
  return typeof notes === 'string' ? notes.replace(/[\u0000-\u001f]/g, ' ').replace(/[<>]/g, '').slice(0, 4000) : '';
}

/**
 * Extract the update manifest + APK asset download URLs from a GitHub release JSON.
 * Returns { ok, manifestUrl, apkUrl, tag } or { ok:false, reason }.
 */
export function parseRelease(release, { manifestAssetName = 'fitcoach-update.json', apkAssetName = null } = {}) {
  if (!release || typeof release !== 'object') return { ok: false, reason: 'no release' };
  if (release.draft) return { ok: false, reason: 'release is draft' };
  if (release.prerelease) return { ok: false, reason: 'release is prerelease' };     // stable channel only
  const assets = Array.isArray(release.assets) ? release.assets : [];
  const man = assets.find(a => a.name === manifestAssetName);
  if (!man) return { ok: false, reason: 'update manifest asset missing' };
  const apk = assets.find(a => (apkAssetName ? a.name === apkAssetName : /\.apk$/i.test(a.name || '')));
  if (!apk) return { ok: false, reason: 'apk asset missing' };
  const manUrl = man.browser_download_url || man.url;
  const apkUrl = apk.browser_download_url || apk.url;
  if (!hostAllowed(manUrl) || !hostAllowed(apkUrl)) return { ok: false, reason: 'asset host not allowed' };
  return { ok: true, manifestUrl: manUrl, apkUrl, tag: release.tag_name || null };
}

// L01: safe integer comparison — no bitwise `| 0` (which truncates to 32 bits and would
// wrap a large versionCode). Non-finite inputs sort as "not newer" so a garbage value can
// never be read as an upgrade.
export function compareVersionCode(a, b) {
  const x = Number(a), y = Number(b);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return Number.isFinite(y) ? -1 : 0;
  return x < y ? -1 : x > y ? 1 : 0;
}

/**
 * H07: classify the HTTP response from the releases/latest request BEFORE deciding anything.
 * A 404 means "no published release" ONLY when the request was authenticated (a token was
 * sent). On a private repo an UNauthenticated request also returns 404 — that is a
 * "cannot verify", never "up to date". 401/403 is always an auth error.
 *
 * @returns {{action:'proceed'|'no_release'|'error', reason:string}}
 */
export function classifyReleaseResponse({ status, hasToken = false } = {}) {
  const s = Number(status);
  if (s === 200) return { action: 'proceed', reason: 'ok' };
  if (s === 401 || s === 403) return { action: 'error', reason: 'update check not authorized (token missing, invalid, or expired)' };
  if (s === 404) {
    return hasToken
      ? { action: 'no_release', reason: 'no published stable release' }
      : { action: 'error', reason: 'cannot verify updates: this is a private repository and no access token is configured' };
  }
  if (s >= 400) return { action: 'error', reason: 'update check failed (HTTP ' + s + ')' };
  return { action: 'error', reason: 'unexpected update-check status: ' + status };
}

/**
 * Decide whether to offer an update. Conservative: unknown/mismatched signer or
 * package is INCOMPATIBLE (an in-place Android update needs the same signer), a
 * same/older versionCode is never offered, and a transport failure must surface as
 * an error — never as "up to date".
 *
 * @returns {{action:'update'|'up_to_date'|'incompatible'|'reject'|'error', reason:string}}
 */
export function decideUpdate({ installed, manifest, platformSdk = null, fetchError = null } = {}) {
  if (fetchError) return { action: 'error', reason: 'could not check for updates: ' + fetchError };
  if (manifest == null) return { action: 'up_to_date', reason: 'no published stable release' }; // 404 = none published
  const v = validateUpdateManifest(manifest);
  if (!v.valid) return { action: 'reject', reason: 'invalid update manifest: ' + v.errors.join('; ') };
  if (!installed || !installed.packageId) return { action: 'error', reason: 'installed package info unavailable' };
  if (manifest.packageId !== installed.packageId) return { action: 'incompatible', reason: 'different package id' };

  const cmp = compareVersionCode(manifest.versionCode, installed.versionCode);
  if (cmp === 0) return { action: 'up_to_date', reason: 'already on the latest version' };
  if (cmp < 0) return { action: 'reject', reason: 'manifest version is older than installed (downgrade refused)' };

  if (platformSdk != null && manifest.minSdk > platformSdk) return { action: 'incompatible', reason: 'requires a newer Android version' };

  // In-place update requires the SAME signing certificate. A debug-signed install
  // cannot be updated in place by an owner-release-signed APK — that needs the
  // explicit backup→migrate flow, never a silent swap.
  const installedSigner = normCert(installed.signerSha256);
  const manifestSigner = normCert(manifest.signingCertSha256);
  if (installedSigner && manifestSigner && installedSigner !== manifestSigner) {
    return { action: 'incompatible', reason: 'signing certificate differs — requires a one-time backup + manual migration, not an in-place update' };
  }
  return { action: 'update', reason: `update available: ${manifest.versionName} (${manifest.versionCode})` };
}

function normCert(s) { return s ? String(s).replace(/:/g, '').toLowerCase() : null; }
