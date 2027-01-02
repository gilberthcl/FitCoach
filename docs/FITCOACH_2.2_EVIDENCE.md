# FitCoach 2.2 — delivery evidence (Phase 1)

**Date:** 2027-01-02 · **Branch:** `feature/fitcoach-2.1-gym-updates`
**Scope of this bundle:** the four self-contained, fully-tested 2.2 changes landed
autonomously in this session. It is an **honest partial delivery**, not a claim that
all of FitCoach 2.2 is complete. Section 6 lists exactly what remains and why.

No new audit loop was opened. All prior 2.1 safety/privacy/data-integrity controls
are preserved (engine authority, start-gate, content-readiness gate, encrypted store,
PIN, private-repo updater, pinned debug signer). Only synthetic data was used.

---

## 1. Build facts

| Item | Value |
|---|---|
| Baseline HEAD (handoff) | `52101bfa65b7b595d7f95609449d561788bfca01` |
| App version | `2.2.0` (was 2.1.1) |
| Android versionCode / versionName | `20200` / `2.2.0` |
| Package | `io.github.gilberthcl.fitcoach` |
| APK | `android/app/build/outputs/apk/debug/app-debug.apk` (≈4.33 MB) |
| APK SHA-256 | `84aba83007faf009c38c2a22b7747a65f720287e977b678dcc6308134340077f` |
| Signer cert SHA-256 | `e3e2309111cdef25df1fbc0a7394674bb5ec844abc8858089ef148eb93f6f8d6` |

The signer **matches the pinned 2.1.1 debug key exactly**, so 2.2.0 installs over an
existing 2.1.x install with no uninstall and no data loss. No production key, no
signing/visibility change. (The APK SHA-256 changes on each rebuild; treat the version
+ signer as the identity.)

## 2. Commands and results (current build)

| Command | Result |
|---|---|
| `npm test` | **196 / 196 pass** (0 fail) |
| `npm run build:web` | OK (dist/ rebuilt) |
| `node tests/e2e/fitcoach.e2e.cjs` | **210 / 210 pass** (real headless Chromium vs dist) |
| boot check (headless) | `PASS` — libComplete, no page errors |
| `npx cap copy android` + `gradlew --offline assembleDebug` | APK built OK |
| APK web assets vs `dist/` | `index.html` + entire `src/` **byte-identical**; only extra files are the Capacitor runtime (`cordova.js`, `cordova_plugins.js`). Offline integrity confirmed. |

## 3. What was delivered (with commits)

| # | Change | Requirement | Commit |
|---|---|---|---|
| T1 | **Dark / light / system theme.** Exact contract tokens, aliases resolve per-theme via `var()`, apply-before-paint (no flash), Perfil "Apariencia" selector, meta theme-color sync, guarded native status-bar sync, hardcoded dark colors removed. | P09, A14, T27 | `1a7c4f6` |
| T2 | **Independent daily journal route.** `openDailyCheckin` saves today's check-in and returns Home — never generates a workout, never needs an API key, works offline/on rest days; untouched fields stay `null`. The four journal buttons route here; "Generar rutinas" keeps the workout wizard. | P08, A01, T01, T21 | `45bc184` |
| T3 | **Catalog taxonomy + pinned source manifest.** 32→**64** canonical definitions with exact variant identity (no-collapse splits: standing/seated cable row, fixed-bar/ring/suspension row, free-bar/Smith squat, cable/band Pallof, full/kneeling/wall push-up); all stay `pending`. New `sources.mjs` maps each to an OpenReps/Laurent-Wu candidate with rights+technique review **both pending** (5 GAPs declared). | spec 04, ref 03, R06, T17 | `efba211` |
| T4 | **Exact exercise-media resolver + remote-hotlink removal.** Replaced fuzzy name→remote-GIF matching with exact `exerciseId/variantId`→approved **local** asset resolution; wrong/missing variant shows the offline illustration, never another exercise's clip; deleted the remote `IMG_MAP` table (no runtime network media). | P06, A08, T18–T20 | `025f69f` |

## 4. Acceptance cases covered by automated evidence

PASS = verified by a test this session. PARTIAL = pre-existing 2.1 behavior retained but
not reworked to the full 2.2 spec. BLOCKED/NOT DONE = see §6.

| Case | Status | Evidence |
|---|---|---|
| A01 / T01 journal independent, offline, no generation | **PASS** | e2e 45 |
| A08 / T18–T20 exact media, no fuzzy, no remote, offline | **PASS** | e2e 46–47 |
| A14 / T27 dark/light/system, no flash, persists | **PASS** | e2e 44, `theme_check.cjs` 11/11, screenshots |
| A16 / T26/T31 encryption/PIN/backup/migration regression | **PASS** | unit + e2e (187 prior scenarios intact) |
| A17 / T30 APK == built assets, offline, no hidden fetch | **PASS** | §2 asset diff |
| R06 / T17 catalog 50–80 distinct, no alias double-count | **PASS** | `training-sources.test.mjs` 9/9 |
| A04/T06 cardio-optional policy | PARTIAL | present from 2.1; not re-swept this session |
| A02/A03/A05/A07 config→options→preview→edit→accept | NOT DONE | §6 |
| A10–A13 adaptive history/feedback, health workspace | PARTIAL/NOT DONE | §6 |
| A18 / T32 owner device smoke | BLOCKED | no device in this environment |

## 5. Exercise media coverage (honest — nothing inflated)

| Metric | Count |
|---|---|
| Canonical definitions | 64 |
| With a named candidate source | 59 (OpenReps 40, Laurent-Wu 19) |
| Declared GAPs (no animated candidate) | 5 (hip hinge, march, curved treadmill, recumbent, fan bike) |
| Laurent-Wu candidates whose WebP **existence** was verified upstream | 19 |
| **Reviewed-ready variants (approved + licensed + local media + guides)** | **0** |
| **Per-file rights cleared** | **0** |

A named source is **not** approval. Zero exercises ship reviewed media, so every
non-exempt exercise stays content-gated and shows the offline illustration. The
"real usable gym library" (≥50 reviewed variants) is therefore **not yet delivered** —
it is blocked on human rights clearance + professional technique review, exactly as the
handoff anticipates. The pipeline, taxonomy, exact resolver and provenance map that the
review feeds into are in place.

## 6. What is NOT done (remaining for 2.2 completion)

These are genuinely outstanding, not hidden:

1. **P02 / P05 — config → 3 options → preview → typed edit/undo → accept → start lifecycle.**
   Today the flow is wizard(readiness) → generate → picker(up to 3) → select → start.
   A dedicated preview/guide/edit/accept stage is the largest remaining UI piece.
2. **P01 / P03 / P04 — adaptive ranking + feedback loop.** History/feedback influence on
   ranking and the optional post-session feedback loop exist in the engine but were not
   re-swept to the full 2.2 contract this session.
3. **Media review (spec 04 / reference 02–03).** 0 reviewed-ready variants. Requires a
   human to vendor pinned upstream assets, clear per-file rights, and get a qualified
   technique review. Owner/professional-gated.
4. **P07 — richer Health/GLP-1 longitudinal workspace.** Not expanded this session.
5. **Original art pack (spec 08).** Not produced (ChatGPT/owner-gated; AI output is not review).
6. **Owner device smoke test (A18/T32).** Requires the owner's phone.

## 7. Owner smoke checklist (when you install 2.2.0)

- Install the APK over your current 2.1.x build — it should update in place, no uninstall,
  all data intact (signer is identical).
- Perfil → **Apariencia**: switch Oscuro / Claro / Sistema; the whole app re-themes, and
  the choice survives a restart.
- Home → **Registro del día**: fill or skip, **Guardar** — it returns Home and does **not**
  open workout generation or ask for an API key.
- Home → **Generar rutinas para hoy**: confirm the workout flow still works as before.
- Exercise visuals show the neutral offline illustration (no reviewed media ships yet) and
  never a wrong or network-loaded clip.
