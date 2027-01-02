// src/nutrition/review.mjs
// Non-punitive nutrition (doc 02 §nutrition, N07). Safety invariants:
//  - BMR/TDEE may be ESTIMATED and shown for information, but is NEVER emitted as an
//    intake target, a deficit, or a prescription. There is no prescribeIntake().
//  - Day review is descriptive and non-judgmental: no deductions for specific foods,
//    no bonuses for restraint, no "good/bad day" score.
//  - Skipping meals is NEVER rewarded; very low intake surfaces a gentle sufficiency
//    note, never praise.
//  - Missing inputs => insufficient (never guessed).

/**
 * Mifflin-St Jeor BMR estimate, for information only. Returns isEstimate:true and
 * NO target/deficit fields. Missing inputs => { insufficient:true, bmr:null }.
 */
export function estimateBMR({ sex = null, weightKg, heightCm, ageYears } = {}) {
  if (![weightKg, heightCm, ageYears].every(n => Number.isFinite(n) && n > 0)) {
    return { bmr: null, insufficient: true, note: 'Faltan datos; no se estima (los faltantes no se inventan).' };
  }
  const s = sex === 'male' ? 5 : sex === 'female' ? -161 : -78; // null -> midpoint, with uncertainty
  const bmr = Math.round(10 * weightKg + 6.25 * heightCm - 5 * ageYears + s);
  return {
    bmr,
    method: 'Mifflin-St Jeor',
    isEstimate: true,
    sexAssumed: sex == null,
    note: 'Estimación informativa del gasto en reposo. NO es una meta de ingesta ni un déficit.',
    // intentionally NO `target`, `deficit`, `recommendedIntake` fields.
  };
}

/** The app never prescribes calorie intake. Returns null by design (asserted in tests). */
export function prescribeIntake() { return null; }

const PRAISE_FORBIDDEN = true; // skipping meals is never rewarded

/**
 * Descriptive, non-punitive review of a day's food entries.
 * entries: [{ label, mealType?, when? }]. Returns neutral observations + gentle
 * safety flags only. No score, no points, no food-specific penalties/bonuses.
 */
export function reviewDay(entries = [], { mealsExpected = 3 } = {}) {
  const list = Array.isArray(entries) ? entries : [];
  const meals = new Set(list.map(e => e.mealType).filter(Boolean));
  const notes = [];
  const flags = [];

  notes.push(`Registraste ${list.length} ${list.length === 1 ? 'alimento' : 'alimentos'} hoy.`);

  // Gentle sufficiency note — never praise for eating little / skipping.
  if (list.length === 0) {
    flags.push({ kind: 'sufficiency', message: 'No hay registros hoy. Comer lo suficiente sostiene energía y recuperación.' });
  } else if (meals.size > 0 && meals.size < mealsExpected) {
    flags.push({ kind: 'sufficiency', message: 'Parece que faltaron comidas. La suficiencia y la tolerancia importan más que restringir.' });
  }

  return {
    notes,
    flags,
    score: null,            // invariant: no judgmental score
    rewardedRestriction: false, // invariant: restriction/skipping is never rewarded
  };
}
