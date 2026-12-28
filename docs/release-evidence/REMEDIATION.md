# FitCoach 2.0 — Remediation report (ChatGPT independent audit)

Response to the 14 conditional findings. The approved **Performance Intelligence**
visual direction was preserved (no visual-identity redesign) and all functional
capabilities were kept.

## Reference artifacts

| Item | Value |
|------|-------|
| Branch | `feature/fitcoach-2.0` |
| Source commit (APK build) | `68e28878de680e54cc0464ad170c92c4a1065311` |
| Debug APK SHA-256 | `889190e096a534738128ae5fba74bfe4acc8107e4b8816312bdf09c1862b94ac` |
| APK size | 4,442,542 bytes |
| APK signature | `CN=Android Debug` (apksigner verify exit 0) — **debug only** |
| Package / version | `io.github.gilberthcl.fitcoach` · versionName `2.0.0` · versionCode `20000` |
| Unit tests | 83/83 (`npm test`) |
| E2E / integration tests | 45/45 (`npm run test:e2e`, Playwright, against the packaged page) |

> The SHA-256 and size above are for the **second-audit** APK, built from commit
> `68e2887`. The prior first-audit APK was `3ed0b2ac…c174189`.

The exact commit reference is the head of `feature/fitcoach-2.0` at submission.
Commits after the APK build that only add files under `docs/` do not change `dist/`
or the APK. Debug APKs are **not** bit-for-bit reproducible (archive timestamps +
ephemeral debug key); verify by comparing the APK's `assets/public/` tree against the
repo source (as in the prior audit), not by matching the debug SHA.

## Reproduce

```bash
npm ci
npm run build:web        # → dist/
npm test                 # 83/83 unit
npm run test:e2e         # 45/45 e2e integration (headless Chromium; needs dist/)
npx cap copy android
cd android && ./gradlew assembleDebug
```

## Findings

| # | Finding | Status | Evidence |
|---|---------|--------|----------|
| 1 | Workout Player overlapping controls / horizontal overflow | **Fixed** | Secondary controls now a 2×2 grid (no flex collision); label shortened. Screenshot `g5-screens/11-player.png`; e2e no-overflow @360/768/1280. |
| 2 | Weekly-planning modal over Documents | **Fixed** | `openWeekPlanModal` + its scheduler guard only fire when `currentScreen` is `home`/`train`. |
| 3 | Visual refinement of Stats/Profile/Onboarding/Check-in/Feedback | **Fixed** | Screens conform to the contract; regenerated screenshots `g5-screens/2,3,6,8,9`. |
| 4 | Calorie-deficit emphasis + punitive cheat-day terms | **Fixed** | "Déficit" → "Balance (informativo)" (Stats KPI, monthly section, day-score); day-score balance shown neutral/gray (no ▼▲ green/red); removed every reward-for-skipping / penalty-for-eating class in the check-in summary; removed the "kcal IN vs kcal quemadas" scoreboard; "cheat day" wording neutralised throughout; removed hardcoded 950-kcal lunch from the nutrition prompt. Guardrail scrub still PASS. |
| 5 | Migrate sensitive legacy localStorage + PIN to protected storage | **Fixed** | PIN now stored only as salted SHA-256 (`pinHash`+`pinSalt`); legacy plaintext `pin` migrated then deleted; hardcoded `CORRECT_PIN` and the `GILBERTH_DEFAULTS` personal block removed. Reversible migration moves profile/weight/sessions/day-logs into the AES-256-GCM canonical store; secrets (API key, `fc_apikey_backup`) excluded and purged. e2e: PIN + migration scenarios. |
| 6 | Encrypted, complete export + recovery (legacy + canonical) | **Fixed** | Export bundles legacy `fc_*` **and** the canonical snapshot (secrets redacted), encrypted with a user passphrase via PBKDF2-SHA256(210k)→AES-256-GCM. Recovery decrypts, rebuilds both stores (canonical re-encrypted on-device), never wipes or re-injects the API key. e2e: key redacted + absent from ciphertext, round-trip restore, wrong passphrase rejected. |
| 7 | Confirmed document observations into Health/charts/AI | **Fixed** | Confirmed weight observations merge into the composition chart as dated points; `_confirmedObservationsSummary()` exposes user-confirmed values (never raw document text) for AI context. |
| 8 | Explicit consent before sending documents to Anthropic | **Fixed** | `docsExtract()` renders a per-send consent panel naming the file and that its contents leave the device; only an explicit confirm proceeds (`docsDoExtract`). No implicit/remembered consent. |
| 9 | Exercise visuals offline + accuracy/licensing | **Resolved per owner decision** | Owner chose **keep remote + offline fallback**. Player degrades gracefully offline (image `onerror` → glyph fallback; images start hidden until load, so no broken-image flash). Assets remain third-party remote GIFs (`raw.githubusercontent.com/hasaneyldrm/exercises-dataset`); bundling unlicensed content was explicitly avoided. License verification / accuracy review of the dataset is deferred by owner decision. |
| 10 | Date-based chart spacing + configurable episode duration | **Fixed** | Weight chart X axis is proportional to real elapsed time between measurements. GLP-1 episode duration is editable after creation and can be cleared. Screenshot `g5-screens/4-health.png`. |
| 11 | Manifest personal identifiers + old theme colors | **Fixed** | `manifest.json` description de-personalised; `theme_color`/`background_color` → `#141917`; duplicate `<meta theme-color>` updated. (The `io.github.gilberthcl.fitcoach` appId is the stable publishing namespace, not a personal identifier, and is retained.) |
| 12 | Accessible zoom + responsive layouts | **Fixed** | Removed `user-scalable=no` (pinch-zoom restored). e2e asserts zero horizontal overflow @360/768/1280px across Home/Stats/Profile. |
| 13 | Android backup exclusions + production signing | **Backup fixed; signing deferred per owner** | `allowBackup=false` + `fullBackupContent`/`dataExtractionRules` exclude all app-private domains from cloud backup and device transfer (verified in the packaged `AndroidManifest`). Owner chose to **stay debug-signed** for now; production signing (release keystore under owner custody) is deferred. |
| 14 | Synthetic-only data in screenshots + fixtures | **Fixed** | All 11 committed screenshots regenerated with a synthetic identity ("Alex Rivera"); removed the last real-name literal from AI prompt examples. Fixtures/tests use synthetic identities and obvious placeholder keys (`sk-ant-…EXAMPLE`); no real name, PIN, API key or medical data in committed artifacts. |

## Owner decisions (recorded)

- **#13 Production signing — stay debug-signed.** The submitted APK is debug-signed and
  must not ship to production; a release keystore (owner custody) is deferred to a later
  release step.
- **#9 Exercise media — keep remote + offline fallback.** No unlicensed assets are bundled;
  the app shows a glyph fallback offline. Dataset license/accuracy review is deferred.

---

# Second independent audit (ChatGPT) — functional defects

The first-audit suite (75/75) passed but missed critical functional defects. This
section addresses the 10 mandatory items. Every claim below is backed by an
**application-integration** test (run against the actual packaged page and its live
encrypted store, not mocks) in `tests/e2e/fitcoach.e2e.cjs`, plus module unit tests.

| # | Defect | Status | Evidence |
|---|--------|--------|----------|
| A1 | Storage cutover incomplete — sensitive data still read/written through plaintext `localStorage` | **Fixed** | A secure in-memory cache hydrates from the AES-256-GCM canonical store at startup; `store()`/`load()`/`removeKey()` route all sensitive keys there. On first run it seeds from legacy `localStorage`, persists to the encrypted store, **then** purges the plaintext (only after a successful persist — a throw leaves the user in legacy mode, never a false cutover). Startup gates on the store opening so a returning user is never mis-detected as "not onboarded". e2e: *Cutover* (8 checks) — secure-backed, data readable via `load()`, plaintext profile/weight/key-backup purged, API key absent from canonical. |
| A2 | `_confirmedWeightPoints()` returned fat mass / muscle mass as body weight (all share kg) | **Fixed** | Observations are classified **semantically** (`classifyMetric`: `body_weight`/`fat_mass`/`skeletal_muscle_mass`/…); the chart plots `metric==='body_weight'` only. e2e: *Metric identity* — fat/muscle excluded, only the 86 kg body-weight point plotted. Units: `classifyMetric`/`metricDimension` + "full body-composition report keeps each kg metric's identity". |
| A3 | `_confirmedObservationsSummary()` defined but never invoked | **Fixed** | `_confirmedObservationsSummary` + `_confirmedRestrictions` + `_treatmentContext` are injected into the workout, combined and day-review prompt builders. e2e: *AI wiring* — the **real captured outbound request body** to `api.anthropic.com` contains the confirmed observation (86 kg, measured 2025-12-01), the clinical restriction, and the treatment context (semaglutida / week). |
| A4 | Measurement metadata lost; confirmation date silently substituted for measurement date | **Fixed** | Observations preserve `measuredAt`, `method`, `sourceDocumentId`, `documentType`, metric identity, `originalUnit` and evidence (page + verbatim quote). `confirmObservations` stamps `confirmedAt` **separately** and never overwrites the measurement date; the chart uses the measurement date only and undated confirmed weights are disclosed, not misdated. e2e: *Metric identity* (measurement date used, undated excluded + counted). Units: metadata preserved / never fabricated / `confirmedAt` ≠ measurement date. |
| A5 | On Android, Keystore failure silently fell back to the web key | **Fixed** | `openStore` returns an explicit `{recovery:true, recoveryReason}` on key-provider failure; `bootstrap.mjs` no longer catches→web-key. The app shows a recovery screen, blocks plaintext sensitive writes, and never wipes to onboarding. Unit: *key-provider failure → recovery, web key NOT touched*. e2e: *Recovery mode* — `_recoveryLocked()` true, sensitive write blocked, overlay shown, not wiped. |
| A6 | Restore deleted data before validating / could report success after partial failure | **Fixed** | `_restoreBundle` validates every record up front; the secure path is **one atomic** `repo.commit` (all-or-nothing), deletes nothing before validation, refuses rather than partially restoring when the encrypted store is unavailable, and purges plaintext only after a successful commit. e2e: *Restore txn* — invalid bundle throws, existing record not deleted, profile not partially overwritten; plus the round-trip restore in *Recovery*. |
| A7 | PIN had no protection against repeated wrong attempts | **Fixed** | Wrong attempts are counted; after 5 the PIN locks with escalating backoff (30 s → 15 min), persisted **encrypted** so a reload cannot reset it; a correct PIN is refused while locked. e2e: *PIN* — lockout engages, persisted `pinLockUntil` in encrypted store, correct code refused while locked. |
| A8 | Episode timeline fabricated a 12-week target for unspecified durations and capped episodes > 12 weeks | **Fixed** | `_episodeMeter` renders: unspecified duration → **indeterminate** (no target/deadline); 1–16 weeks → exactly N segments; > 16 weeks → proportional bar; elapsed ≥ duration → "duración estimada superada" (never pinned at week 12). The GLP-1 module derives no deadline/rate from duration or goal. e2e: *Timeline* — indeterminate has no "de N", 12→12 segments, 20 proportional, week-16-of-12 flagged exceeded. |
| A9 | Media licensing/offline + production signing unfinished | **Fixed (signing owner-custody)** | Offline: a **self-authored**, license-clean inline SVG exercise illustration + name is shown whenever the remote demo asset fails (offline or error) — always a meaningful offline visual; no third-party media bundled. Signing: `android/app/build.gradle` has a release `signingConfig` that activates only from owner-supplied `keystore.properties`/`FITCOACH_*` (git-ignored); no key/password committed; full owner instructions in `docs/RELEASE_SIGNING.md`. The owner retains custody of the release key (the agent does not generate or hold it). |
| A10 | Need application-integration regression evidence, not mock/module-only | **Delivered** | `tests/e2e/fitcoach.e2e.cjs` = **45 checks against the live packaged page and store** (above). `npm test` = **83/83** units (ingestion metric-identity/metadata + storage-service recovery added). APK rebuilt: SHA-256 `889190e0…862b94ac`, commit `68e2887`. |

## Note on APK reproducibility

Debug APKs are **not** bit-for-bit reproducible (archive timestamps + the ephemeral
debug key differ per build), so an independent `./gradlew assembleDebug` will produce
a different SHA-256. Reproducibility here is at the **source and test** level: check
out commit `68e2887`, run `npm test` (83/83) and `npm run test:e2e` (45/45), and
diff the APK's `assets/public/` tree against `dist/`. The SHA-256 above identifies the
specific artifact this report describes.

## Not a release sign-off

Per your instruction, this is **not** a release-completion declaration based on unit tests.
It reports verified changes with application-integration tests, the commit reference and the
APK hash for independent verification. The app remains **debug-signed** by owner decision
(#13 / A9): a production release requires the owner to sign with their own keystore per
`docs/RELEASE_SIGNING.md` before it can ship.
