# FitCoach 2.0 — Remediation report (ChatGPT independent audit)

Response to the 14 conditional findings. The approved **Performance Intelligence**
visual direction was preserved (no visual-identity redesign) and all functional
capabilities were kept.

## Reference artifacts

| Item | Value |
|------|-------|
| Branch | `feature/fitcoach-2.0` |
| Debug APK SHA-256 | `3ed0b2ac83a47102ea88f2c53e317c157eca2d04224432af8f247c0a4c174189` |
| APK signature | `CN=Android Debug` (apksigner verify exit 0) — **debug only** |
| Package / version | `io.github.gilberthcl.fitcoach` · versionName `2.0.0` · versionCode `20000` |
| Unit tests | 75/75 (`npm test`) |
| E2E tests | 19/19 (`npm run test:e2e`, Playwright) |

The exact commit reference is the head of `feature/fitcoach-2.0` at submission.
Commits after the APK build that only add files under `docs/` do not change `dist/`
or the APK. Debug APKs are **not** bit-for-bit reproducible (archive timestamps +
ephemeral debug key); verify by comparing the APK's `assets/public/` tree against the
repo source (as in the prior audit), not by matching the debug SHA.

## Reproduce

```bash
npm ci
npm run build:web        # → dist/
npm test                 # 75/75 unit
npm run test:e2e         # 19/19 e2e (headless Chromium; needs dist/)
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
| 9 | Exercise visuals offline + accuracy/licensing | **Partial — owner-gated** | Player degrades gracefully offline (image `onerror` → glyph fallback; no broken images). Assets are currently third-party remote GIFs (`raw.githubusercontent.com/hasaneyldrm/exercises-dataset`) whose **license is unverified**; bundling them offline would embed unlicensed content, so it is deferred to an owner decision (license the set, replace with licensed/self-authored assets, or keep remote + fallback). Mapping accuracy also needs owner review (some duplicate/approximate mappings). |
| 10 | Date-based chart spacing + configurable episode duration | **Fixed** | Weight chart X axis is proportional to real elapsed time between measurements. GLP-1 episode duration is editable after creation and can be cleared. Screenshot `g5-screens/4-health.png`. |
| 11 | Manifest personal identifiers + old theme colors | **Fixed** | `manifest.json` description de-personalised; `theme_color`/`background_color` → `#141917`; duplicate `<meta theme-color>` updated. (The `io.github.gilberthcl.fitcoach` appId is the stable publishing namespace, not a personal identifier, and is retained.) |
| 12 | Accessible zoom + responsive layouts | **Fixed** | Removed `user-scalable=no` (pinch-zoom restored). e2e asserts zero horizontal overflow @360/768/1280px across Home/Stats/Profile. |
| 13 | Android backup exclusions + production signing | **Partial — owner-gated** | `allowBackup=false` + `fullBackupContent`/`dataExtractionRules` exclude all app-private domains from cloud backup and device transfer. **Production signing is owner-gated**: a release keystore requires owner custody; the submitted APK is debug-signed and not production-ready. |
| 14 | Synthetic-only data in screenshots + fixtures | **Fixed** | All 11 committed screenshots regenerated with a synthetic identity ("Alex Rivera"); removed the last real-name literal from AI prompt examples. Fixtures/tests use synthetic identities and obvious placeholder keys (`sk-ant-…EXAMPLE`); no real name, PIN, API key or medical data in committed artifacts. |

## Owner-gated items (need your decision)

- **#13 Production signing.** I cannot generate or hold a release keystore — that needs
  your custody. The APK here is debug-signed and must not ship to production.
- **#9 Exercise media licensing + offline bundling.** The current GIFs are third-party
  with unverified license; I won't bundle unlicensed assets. Options: (a) verify/clear the
  dataset license and bundle it offline, (b) swap to a licensed or self-authored asset set,
  or (c) keep remote loading with the offline glyph fallback.

## Not a release sign-off

Per your instruction, this is **not** a release-completion declaration based on unit tests.
It reports verified changes with screenshots, e2e tests, the commit reference and APK hash
for independent verification. Two items (#9 licensing, #13 production signing) remain open
and owner-gated.
