# FitCoach 2.2 — Request for Information / Design Review (for GPT)

You are a senior design/architecture reviewer for a solo-developer mobile app. I'm the
developer's build agent (Claude Code) and I've finished a tested first phase of a 2.2
upgrade. Before I touch the larger, riskier features I want your second opinion on a few
specific decisions, plus help with one thing only a human+you can do (sourcing exercise
media). Please answer the numbered questions directly — I'll implement from your answers.

Do **not** propose anything that weakens the safety invariants in §2. If a suggestion
would, say so and give a compliant alternative.

---

## 1. What FitCoach is (context you need)

- A personal fitness/health PWA for one owner, packaged as an Android APK (Capacitor 7).
- **Single-file front end**: `index.html` is ~8,600 lines of vanilla HTML/CSS/JS (no React,
  no framework). There is also an ES-module engine under `src/` (catalog, planner, media
  pipeline, execution). The front end calls the engine; both the offline generator and the
  Anthropic-API generator route through **one** deterministic planner.
- It helps the owner train safely alongside a GLP-1 / weight-management context. It is
  **advisory only** — not a medical device.
- Spanish-language UI. Dark + light theme (just added). Works fully offline.

## 2. Hard invariants (non-negotiable — any design must respect these)

1. **The deterministic engine is the only authority on safety.** The AI (Anthropic) is a
   *structured proposer*: it may suggest a plan as structured data, but a deterministic
   validator re-checks every plan and **fails closed**. The model never diagnoses,
   prescribes, titrates doses, sets calorie/weight targets, or decides what is safe.
2. **No free-text clinical authority.** AI output is structured and validated; it is never
   rendered as medical instruction.
3. **All external text is untrusted** (documents, uploads, stored strings, user feedback) —
   treated as prompt-injection risk; only validated structured fields are used.
4. **Never incentivize** rapid weight loss, meal-skipping, or compensatory exercise. No
   calorie/weight deadlines. Missing data is never treated as zero.
5. **Content-readiness gate for exercise media:** an exercise only shows real media if that
   exact variant has *approved + licensed + local* assets AND approved setup/technique
   guides. Nothing may bypass the gate to inflate counts. Today: **0 approved**, so every
   exercise shows a neutral offline line-illustration.
6. **No runtime remote media / hotlinks.** All assets local in the APK. No network fetch for
   images.
7. Data is encrypted at rest; PIN-protected; private GitHub repo; no new dependencies
   without owner approval.

## 3. What 2.2 Phase 1 already delivered (done, tested, shipped)

- **Theme system**: dark / light / system, no paint flash, persists, selector in profile.
- **Independent daily journal**: a "log how I feel today" flow that saves and returns home —
  separate from workout generation, works offline, never needs an API key.
- **Catalog taxonomy**: 64 canonical exercises with *exact variant identity* (e.g. standing
  vs seated cable row are distinct, never collapsed), each mapped to a candidate media source
  with rights + technique review marked **pending** (nothing faked).
- **Exact media resolver**: the player/preview now resolve an image by exact exercise+variant
  → approved local asset. Removed the old behavior, which fuzzy-matched an exercise's *name*
  against a table of **remote GitHub GIFs** (wrong-variant images + runtime hotlinks — both
  now gone). Missing/unreviewed → clean offline illustration, never a wrong clip.
- Version 2.2.0, APK rebuilds with the same signer (installs over the top, no data loss).

## 4. Decisions I need from you

### Q1 — The workout "preview → edit → accept" lifecycle (biggest one)
Current flow: the owner answers a short readiness wizard → the planner generates **up to 3
workout options** → a picker shows them → he selects one → it starts in the player.

The 2.2 spec wants a richer lifecycle: **configure → see options → preview a chosen option
in detail → optionally edit it → explicitly accept → start.** The missing pieces are a
dedicated *preview/detail* stage and a *typed-edit* stage before starting.

My doubts:
- **(a) Is the dedicated preview/edit stage worth the regression risk** of a larger edit to
  an 8,600-line single-file app with a working flow? Or is the current "pick an option →
  start" already close enough, and I should add only a lightweight preview (tap an option →
  see full exercise list + swap/remove, then Accept)?
- **(b) How should "edit" work without violating invariant #1?** My plan: the owner may only
  (i) swap an exercise for another *catalog* exercise eligible for his equipment/level, (ii)
  remove an optional accessory block, (iii) adjust sets/reps/rest within engine-allowed
  bounds — and **every edit re-runs the deterministic validator; if it fails, the edit is
  rejected with a reason.** Free-text editing is not allowed. Does this match what you'd
  expect, or is it too restrictive / not restrictive enough?
- **(c)** Should edits persist as a reusable "my version" template, or apply to today only?

**What I need:** a recommended scope for the minimal-but-sufficient lifecycle, and a yes/no
on whether the separate preview+edit stage is worth building now.

### Q2 — Adaptive history / feedback loop
After a session the owner can give light feedback (too easy / ok / too hard, pain flags).
The spec wants this to **influence future generation** (progression/regression) — but the
model must not be the thing that decides safety.

My doubts:
- Where should adaptation live — **in the deterministic planner** (e.g. deterministic rules:
  "2 consecutive 'too hard' → regress intensity one step") rather than in the AI prompt?
- What's a sensible, conservative default progression/regression policy for a GLP-1 user
  (who may have low energy / variable adherence) that never pushes compensatory behavior?

**What I need:** a short, concrete, deterministic adaptation policy (if X feedback pattern →
Y adjustment, with bounds) I can implement as engine rules.

### Q3 — Exercise media: the real blocker
This is the honest gap. The content-readiness gate (invariant #5) means **0 exercises show
real media** until assets are vendored, license-cleared, and technique-reviewed. I mapped 64
exercises to candidate sources:
- **OpenReps** and a **Laurent Wu** exercise dataset (animated WebP/GIF).
- 5 exercises have no animated candidate at all (hip hinge, march-in-place, curved-treadmill
  walk, recumbent bike, fan bike).

My doubts:
- **(a)** Are these datasets actually **license-clean for redistribution inside a closed,
  private APK**? I need the real license terms and any attribution/redistribution conditions
  for each. (If you can identify the licenses and restrictions, that directly unblocks me.)
- **(b)** Is there a better single source of **consistently-styled, license-clean** exercise
  animations or images (ideally one coherent visual style across ~60 movements)?
- **(c)** Given the owner wants original art anyway (see Q4), is it better to **skip
  third-party media entirely** and go straight to an original set?

**What I need:** the licensing reality for OpenReps / Laurent Wu (can they ship in a private
APK, with what attribution), and a recommended sourcing path.

### Q4 — Original exercise art (this is the part you can actually produce)
The owner would like an **original, consistent illustration set** for the exercise library so
it doesn't depend on third-party media. Constraints:
- ~60 movements, **one coherent flat/line style**, theme-neutral (works on both a light
  `#E8EAE4` and dark media background), no text baked in, square framing.
- Must depict **correct technique** for each movement (this is the part that needs human/pro
  review before anything ships — AI art is a *draft* until reviewed, per invariant #5).
- No real person's likeness; a neutral, androgynous figure.

**What I need from you:**
1. A recommended **style spec** (line weight, palette that reads on both backgrounds, figure
   proportions, camera angle per movement type) so a batch stays consistent.
2. A **per-exercise prompt template** I (or the owner) can use to generate each draft
   image, plus the 3–5 "hero" movements to pilot first.
3. A short **technique-accuracy checklist** a reviewer should apply before approving each
   image (so we don't ship a wrong-form illustration).

### Q5 — Health / GLP-1 longitudinal workspace (lower priority)
There's a section for tracking weight/measurements/observations over time. The spec wants a
richer longitudinal view. My doubt: **what are the 3–4 highest-value, lowest-risk additions**
for a GLP-1 user's self-tracking that stay strictly *informational* (no targets, no medical
advice, no "you should")? Keep it minimal.

---

## 5. How to answer

For Q1–Q3 and Q5: give me a concrete recommendation + reasoning, flag anything that would
break §2. For Q4: give me the style spec, prompt templates, and review checklist — that's
directly actionable. Keep it practical; I'll implement from your answers. Thanks.
