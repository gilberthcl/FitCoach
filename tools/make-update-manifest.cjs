#!/usr/bin/env node
// tools/make-update-manifest.cjs
// Generate `fitcoach-update.json` for a built APK — the manifest the in-app GitHub
// updater (src/updates/updater.mjs) validates before installing an update.
// Pure build tooling: it is NOT shipped inside the app. Run after assembling the APK:
//   node tools/make-update-manifest.cjs <apk> <tag> [outfile]
// e.g. node tools/make-update-manifest.cjs dist/FitCoach-2.1.1.apk v2.1.1
const fs = require('fs'), cp = require('child_process'), path = require('path'), crypto = require('crypto');

function gradleVal(re) {
  const g = fs.readFileSync(path.join(__dirname, '..', 'android', 'app', 'build.gradle'), 'utf8');
  const m = g.match(re); return m ? m[1] : null;
}
function minSdk() {
  try {
    const v = fs.readFileSync(path.join(__dirname, '..', 'android', 'variables.gradle'), 'utf8');
    const m = v.match(/minSdkVersion\s*=\s*(\d+)/); return m ? parseInt(m[1], 10) : 23;
  } catch (e) { return 23; }
}
function apksigner() {
  const base = process.env.ANDROID_HOME ? path.join(process.env.ANDROID_HOME, 'build-tools') : '/home/user/android-sdk/build-tools';
  const dirs = fs.readdirSync(base).filter(d => fs.statSync(path.join(base, d)).isDirectory()).sort();
  return path.join(base, dirs[dirs.length - 1], 'apksigner');
}

const apk = process.argv[2], tag = process.argv[3];
const out = process.argv[4] || path.join(path.dirname(apk || '.'), 'fitcoach-update.json');
if (!apk || !tag) { console.error('usage: make-update-manifest.cjs <apk> <tag> [outfile]'); process.exit(1); }

const buf = fs.readFileSync(apk);
const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
const versionName = gradleVal(/versionName\s+"([^"]+)"/);
const versionCode = parseInt(gradleVal(/versionCode\s+(\d+)/), 10);
const packageId = gradleVal(/applicationId\s+"([^"]+)"/);

const certOut = cp.execFileSync(apksigner(), ['verify', '--print-certs', apk], { encoding: 'utf8' });
const cm = certOut.match(/certificate SHA-256 digest:\s*([0-9a-fA-F]{64})/);
if (!cm) { console.error('could not read signer certificate from APK'); process.exit(2); }

const manifest = {
  schemaVersion: 1,
  channel: 'stable',
  packageId,
  versionName,
  versionCode,
  tag,
  assetName: path.basename(apk),
  size: buf.length,
  sha256,
  signingCertSha256: cm[1].toLowerCase(),
  minSdk: minSdk(),
};
fs.writeFileSync(out, JSON.stringify(manifest, null, 2) + '\n');
console.log('wrote ' + out);
console.log(JSON.stringify(manifest, null, 2));
