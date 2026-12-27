# Building FitCoach 2.0

FitCoach 2.0 ships as a **Capacitor Android app** (primary) and a **PWA** (secondary).
This document is the consolidated, reproducible build procedure.

## Toolchain (verified 2026-12-27)

| Component | Version |
|---|---|
| Node | 22.x |
| JDK | 21 |
| Capacitor (core/cli/android) | 7.6.11 |
| Android Gradle Plugin | 8.7.2 (via Capacitor template) |
| Gradle | wrapper (downloaded on first build) |
| compileSdk / targetSdk | 35 |
| minSdk | 23 |
| Build-tools | 35.0.0 |
| App id | `io.github.gilberthcl.fitcoach` |
| versionName / versionCode | 2.0.0 / 20000 |

Network hosts required: `registry.npmjs.org`, `services.gradle.org`, `plugins.gradle.org`,
`repo.maven.apache.org` (Maven Central), `dl.google.com` (SDK + Google Maven).
Maven Central may return transient HTTP 429 (rate limit) on a cold build — just re-run;
Gradle caches what it fetched, so retries converge (the first green build here took 6 attempts).

## 1. Provision the Android SDK (one-time per machine)

```bash
export ANDROID_HOME="$HOME/android-sdk"
bash scripts/provision-android-sdk.sh
```

## 2. Install JS dependencies

```bash
npm install
```

## 3. Build the web bundle + sync + debug APK

```bash
export ANDROID_HOME="$HOME/android-sdk"
npm run apk:debug      # build:web -> cap sync android -> gradlew assembleDebug
```

Output: `android/app/build/outputs/apk/debug/app-debug.apk` (debug-signed).

## 4. Verify the APK

```bash
BT="$ANDROID_HOME/build-tools/35.0.0"
APK=android/app/build/outputs/apk/debug/app-debug.apk
"$BT/apksigner" verify --print-certs -v "$APK"
"$BT/aapt2" dump badging "$APK" | grep -E "package|application-label|SdkVersion"
sha256sum "$APK"
```

## Release signing (NOT automated — owner decision)

The **release** APK must be signed with the **owner's** keystore, kept **outside** the repo
and CI (see `docs/release-evidence/adr/ADR-0001-architecture.md`). Debug builds use the
Android debug key and are **not** for distribution. Release signing is wired only after the
owner provisions and takes custody of the keystore. Never commit `*.jks` / `*.keystore` /
`keystore.properties` (they are git-ignored).

## The PWA channel

The repo root (`index.html`, `sw.js`, `manifest.json`, icons) is the PWA source and is
unaffected by the native build. The native bundle (`dist/`) is assembled by
`scripts/build-web.mjs`, which disables service-worker registration on the native platform
only (so the SW cache never shadows native asset updates).
