# Safety remediation register — unsafe legacy behaviors

Tracks every unsafe behavior found in the v1.1.0 monolith (doc 02 §2, doc 03 §2),
whether it is removed yet, and where. The new engine (G4) replaces the generation
and scoring logic wholesale; behaviors entangled with that logic are removed there
to avoid leaving the app in a half-broken intermediate state. Safety-critical AI
*directives* (pure prompt strings) are removed immediately because they carry no
control-flow risk.

Legend: ✅ REMOVED (verified) · ⏳ DEFERRED (gate) with reason.

## ✅ Removed in G1 increment 2 (branch `feature/fitcoach-2.0`, verified by headless boot)

| Risk | What it was | Change |
|---|---|---|
| R-SAFE-1/4 | `generateWorkouts` "FAT LOSS SCIENCE RULES": "burns 3-5x more calories", "metabolic conditioning minimal rest", "shorter rest = more fat burn", "legs are the biggest calorie-burning group", "Target 200-280 kcal/30-min". | Replaced with non-punitive **TRAINING PRINCIPLES** (technique, low impact, progression by tolerance/recovery, no burn framing). |
| R-SAFE-2 | `scoreAndGenerate` rule #6: "If athlete ate out or excess carbs yesterday: add 1 extra metabolic exercise to offset". | **Removed.** Replaced with "Never prescribe exercise to compensate for food". |
| R-SAFE-1 | `scoreAndGenerate` "FAT LOSS RULES": burn 3-5x, kcal target. | Replaced with safe TRAINING PRINCIPLES. |
| R-SAFE-3 | `scoreDay` + `scoreAndGenerate` punitive scoring: `no dinner(+10)`, `ate out(-15)`, deficit bonuses, meal-skipping rewards. | Replaced with non-punitive **DAY REVIEW** (adequacy of hydration/movement/rest; missing data = unknown, not zero; food is not earned or burned off). |
| R-DATA-1 | Static hardcoded weight placeholders `75 kg` / `98 kg` in the projection card HTML. | Replaced with `—` (populated only from confirmed data). |

**Verification:** `node boot_check.cjs` (Playwright, Chromium) — no page errors, no console
errors, `generateWorkouts`/`scoreAndGenerate`/`bootApp` still defined, and the strings
`burn 3-5x`, `to offset`, `no dinner (+10)` are absent from the served document. The JSON
output contracts the UI parses are unchanged, so rendering is unaffected.

## ⏳ Deferred to G4 (engine + player + stats rebuild) — entangled with logic/UI that G4 replaces

| Risk | What it is | Why deferred |
|---|---|---|
| R-SAFE-4 | `kcal = elapsed*7` invented energy (endWorkout, finishFeedback, player preview) + "kcal quemadas" hero UI + `kcal` field in AI workout variants. | Removing requires replacing the player's metrics and the feedback/stats UI that display kcal; done in G4 §6 (real active/total duration, no invented energy). |
| R-SAFE-5 | Linear weekly-rate projection (`ratePerWeek`, "Ritmo semanal") and goal-date framing in the progress panel. | Replaced by G3/G4 progress views (measured vs estimated, no linear promise); needs the canonical observation series. |
| R-DATA-1 | Fabricated fallbacks `||75` / `||98` for current/start/goal weight and fixed name/height in prompts (`calcBMI`, `renderProgressPanel`, prompt builders). | Removed when prompts move to the single context builder (G4 §5) sourced from confirmed data with explicit unknowns. |
| R-SAFE-3 | `wizFinish` hardcoded lunch kcal estimates (600/950/1300) and the nutrition wizard's deficit scoring/`kcal_net`/`deficit` output schema. | The nutrition module (G4 §nutrition / doc 05 Nutrición) replaces the scoring paradigm and its UI; the output schema change cascades into rendering. |
| — (T01) | "Generate EXACTLY 3 variants" preset and rotation-by-last-focus. | Replaced by the longitudinal planner (G4 §3/§5): recommended/reduced/alternative, A/B on non-consecutive days. |
| R-SEC-2 | `bmiCategory` labels ("Peso normal", etc.) used as a health judgment, and BMI-driven framing. | BMI shown as context only, never as authorization or verdict; handled with the analysis layer (G3). |

## Audit 2026-12-27 — line-pinned inventory (index.html) and safe replacements now built

Re-audited the monolith and pinned exact locations. **Safe replacements now exist as
tested modules** (G3/G4), so the remaining removal is a *cutover* (swap call sites), not a
rewrite — this is why it is still deferred: the swap must be verified end-to-end, not done
blind.

| Risk | Current location(s) in `index.html` | Safe replacement already built & tested |
|---|---|---|
| R-SAFE-4 (`elapsed*7`) | lines 2770, 2808, 3817 (`Math.round(elapsed*7)`); hero "kcal quemadas" 1904, 4071; `estimatedKcal` field 2770, 3171, 3286 | `src/training/engine.mjs` — no calorie-from-time function exists (asserted by test) |
| R-SAFE-5 (linear projection) | lines 5532–5554 (`ratePerWeek`, `lossPerDay*7`, "A este ritmo llegarás a tu meta en ~X") | `src/analytics/trend.mjs` `trendReport` — observed changes only; `derivedDeadline`/`requiredWeeklyRate` always null |
| R-DATA-1 (`‖75`/`‖98`, fixed name/height) | lines 2983–2986, 3075–3079, 3125, 3163, 3961, 4705–4709, 4776–4820, 4977–4979 (`profile.currentWeight‖98`, `goalWeight‖75`, `height‖170`); hardcoded name in prompt example 4876 | canonical records use explicit `not_reported`/`unknown` (never a fabricated number); context builder sources confirmed data |
| **R-SAFE-3b (NEW — not caught by the G1 prompt edit)** | line 4876 example-output JSON in the daily flow: green badge **"Sin cena"** (rewards skipping dinner), `"a destruirlo hoy"`, `"compensar"`, `deficit:true`, `kcal_net`; line 4829 hardcoded `lunch_kcal‖950` + "Do not ask for more detail" | `src/nutrition/review.mjs` — non-punitive review, `score:null`, `rewardedRestriction:false`, skipping surfaces a sufficiency note (never a reward) |
| R-SAFE-1 (metabolic/burn framing) | lines 3165–3166 ("Variant 2: Full Body with metabolic emphasis (higher kcal burn)"), 3163 ("estimated kcal burned") | engine proposes by pattern/recovery, no burn framing |
| T01 (3-variant preset) | lines 3036, 3158, 3164–3166 ("Generate EXACTLY 3 workout variants") | `proposeSession` + `sanitizeAiPlan` (recommended session; rest valid) |

**R-SAFE-3b is the most serious still-present item** (an active prompt example that rewards
skipping dinner and frames exercise as compensation). It is a prompt *example string*: editing
it changes the model's output shape in the daily flow, so it is removed as part of the nutrition
cutover (where the whole `kcal_net/deficit` schema is replaced and re-verified), not patched in
isolation. It currently affects only the unmerged `feature/fitcoach-2.0` branch and the unmerged
PWA/APK; production `main` is untouched.

Each deferred item is tracked in `REQUIREMENTS_TRACEABILITY.md` under its G4/G3 test
(T04, T10, T15, N07). Until the cutover, these live only on the `feature/fitcoach-2.0` branch and
the unmerged PWA/APK; production `main` is unchanged.
