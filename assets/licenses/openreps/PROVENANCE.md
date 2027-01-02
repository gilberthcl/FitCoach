# OpenReps — data provenance (FitCoach 2.2)

Source repository: https://github.com/murillowelsi/openreps
Pinned commit: b08373dd56caa93510855110c685fb18e010785e
Data file used: exercises.json
exercises.json SHA-256: 964d7cd6ac7512d6bd51c1c0afa9788407c14b76476b6fac15155d606421d2f2

## What FitCoach uses from this source
- **Per-exercise muscle targeting** (primary/secondary), derived into
  `src/training/muscles.mjs` for 52 of our canonical variants. Each entry records the
  OpenReps exemplar id it was derived from. Variants with no faithful exemplar show no
  muscle data (never invented).

## Licensing
- Animations, images, descriptions, Portuguese names/steps: **CC BY 4.0**
  (see LICENSE-MEDIA.txt). English exercise data originates from free-exercise-db
  (public domain). Figure meshes are CC0 (Blender Studio Human Base Meshes).
- Required visible credit is shown in-app under the exercise library
  ("Créditos y licencias") and here.

## NOT yet imported
- The OpenReps **animations** are procedural (rendered by the project's JS from pose
  data), not stored binaries. No animation/image media has been imported or vendored
  yet. Any future media import stays review-pending until a competent technical review
  approves it; the content gate stays closed until then.
