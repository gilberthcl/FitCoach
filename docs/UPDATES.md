# FitCoach — in-app updates from GitHub (private repo)

FitCoach can check your **private** `gilberthcl/FitCoach` repo for a newer release and
install it over the top, with no manual re-download. This document explains the one-time
setup and the per-release steps.

## How it stays safe
- **Stable signature.** Every build is signed with a single pinned key
  (`android/app/fitcoach-update-signing.keystore`, a DEBUG-grade key — standard debug
  credentials, committed on purpose). Android only installs an update over an app that has the
  **same** signature, so pinning one key means updates install over the top with **no uninstall
  and no data loss**. This is *not* the ADR-0001 owner-held production key.
- **Verified downloads.** The app downloads the APK, checks its **SHA-256** and its **signing
  certificate** against the release manifest, and confirms the package id and versionCode
  *before* handing it to the Android installer. A mismatch is refused, never silently installed.
- **Private access.** Because the repo is private, the app reads releases with a **read-only,
  fine-grained GitHub token** you create once. The token is stored **encrypted on the device**
  (same protected store as the API key — never exported, never in a backup) and is only ever
  sent to GitHub's own hosts.

## One-time setup

### 1. Create the read-only token
GitHub → **Settings → Developer settings → Personal access tokens → Fine-grained tokens →
Generate new token**:
- Name: `FitCoach updater (read-only)`
- **Repository access → Only select repositories → `FitCoach`**
- **Permissions → Repository → Contents: Read-only** (Metadata read-only is added automatically)
- Generate, copy the token.

### 2. Put the token in the app
On the phone: **Perfil → Actualizaciones**, paste the token, **Guardar token y activar**.
(Stored encrypted; you can remove it anytime with **Quitar token**.)

## Publishing an update (each new version)

1. Claude builds the new APK and generates its manifest:
   ```
   node tools/make-update-manifest.cjs dist/FitCoach-<version>.apk v<version>
   ```
   producing `dist/FitCoach-<version>.apk` and `dist/fitcoach-update.json`.
2. In **`gilberthcl/FitCoach` → Releases → Draft a new release**:
   - **Tag**: `v<version>` (e.g. `v2.1.2`)
   - **Attach both files**: the `.apk` and `fitcoach-update.json`
   - **Publish release** (not a draft, not a pre-release — the app only offers stable releases).
3. On the phone: **Perfil → Actualizaciones → Buscar actualizaciones**. The app finds the
   release, verifies it, and installs it over the top.

Notes:
- The release must have a **higher `versionCode`** than what's installed, or the app reports
  "already on the latest version". `versionCode` is bumped in `android/app/build.gradle`.
- The APK must be signed with the pinned key (it is, for every build from this repo), so its
  signing certificate matches what's installed.
