// src/training/equipment.mjs
// FitCoach 2.1 — equipment instances + eligibility resolution.
//
// An EquipmentInstance is a real item the owner has (one per physical unit — two
// spin bikes are two instances, two multi-gyms are two instances). Nothing is
// usable for an active exercise until the owner CONFIRMS it (contract §3, A14):
// `confirmationStatus:'pending'` is the default and is NOT eligible. Loads/units
// are never invented — `loadScale.kind:'unknown'` is a first-class state.

import { getEquipmentType, Capability, isFloorExercise } from './catalog.mjs';

export const ConfirmationStatus = Object.freeze({ PENDING: 'pending', CONFIRMED: 'confirmed', UNKNOWN: 'unknown' });
export const Condition = Object.freeze({ OK: 'ok', OUT_OF_SERVICE: 'out_of_service', NEEDS_CHECK: 'needs_check' });
export const LoadScaleKind = Object.freeze({ KG: 'kg', LB: 'lb', STACK_INDEX: 'stack_index', LEVEL: 'level', NONE: 'none', UNKNOWN: 'unknown' });

function uuid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return 'inst_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
}

/**
 * Build an EquipmentInstance. Unknown facts stay null/unknown — never fabricated.
 * The default state is pending + unknown load, so a fresh item is not usable until
 * the owner reviews it.
 */
export function makeInstance({
  id, locationId, typeId, nickname = null, brand = null, model = null,
  confirmationStatus = ConfirmationStatus.PENDING, condition = Condition.NEEDS_CHECK,
  availableNow = true, capabilitiesConfirmed = null, accessoryCapabilities = [],
  loadScale = null, settings = [], localPhotoId = null, observedAt = null, confirmedAt = null,
} = {}) {
  const type = getEquipmentType(typeId);
  if (!type) throw new Error('makeInstance: unknown equipment typeId: ' + typeId);
  // If the caller did not say which capabilities are confirmed, start from NONE
  // (pending) rather than assuming the type's full capability set.
  const baseCaps = Array.isArray(capabilitiesConfirmed)
    ? capabilitiesConfirmed.filter(c => type.capabilities.includes(c))
    : [];
  const accCaps = (accessoryCapabilities || []).filter(c => (type.accessoryTypes || []).includes(c));
  return {
    id: id || uuid(),
    locationId: locationId || null,
    typeId,
    family: type.family,
    nickname,
    brand, model,
    confirmationStatus,
    condition,
    availableNow: !!availableNow,
    capabilitiesConfirmed: [...new Set([...baseCaps, ...accCaps])],
    loadScale: normalizeLoadScale(loadScale),
    settings: Array.isArray(settings) ? settings : [],
    localPhotoId,
    observedAt, confirmedAt,
  };
}

function normalizeLoadScale(ls) {
  if (!ls || typeof ls !== 'object') return { kind: LoadScaleKind.UNKNOWN, values: [] };
  const kind = Object.values(LoadScaleKind).includes(ls.kind) ? ls.kind : LoadScaleKind.UNKNOWN;
  const values = Array.isArray(ls.values) ? ls.values.filter(v => typeof v === 'number' && isFinite(v)) : [];
  const out = { kind, values };
  if (typeof ls.barMass === 'number' && isFinite(ls.barMass)) out.barMass = ls.barMass;
  return out;
}

/** Can this instance contribute capabilities to a session right now? */
export function instanceUsable(inst, { requireConfirmed = true, requireAvailable = true } = {}) {
  if (!inst) return false;
  if (requireConfirmed && inst.confirmationStatus !== ConfirmationStatus.CONFIRMED) return false;
  // FC21-M02: only equipment the owner has affirmed is in working order (condition OK) is
  // eligible. OUT_OF_SERVICE and NEEDS_CHECK are BOTH excluded — "I own this" is not "it
  // works". NEEDS_CHECK is the default condition, so an instance stays ineligible until the
  // owner explicitly marks it OK.
  if (inst.condition !== Condition.OK) return false;
  if (requireAvailable && inst.availableNow === false) return false;
  return true;
}

/**
 * Map each available capability → the id of an instance that provides it.
 * Only usable instances contribute. (If several provide the same capability, the
 * first usable one wins; callers that care about a specific instance pass a
 * filtered list.)
 */
export function capabilityIndex(instances = [], policy = {}) {
  const idx = new Map();
  for (const inst of instances) {
    if (!instanceUsable(inst, policy)) continue;
    for (const cap of inst.capabilitiesConfirmed) if (!idx.has(cap)) idx.set(cap, inst.id);
  }
  return idx;
}

/**
 * Resolve an exercise's EQUIPMENT eligibility against the owner's instances.
 * Implements the allOf/anyOf expression: every group must be satisfied by ANY
 * confirmed+available capability. "bodyweight" is implicit and satisfies only the
 * empty requirement (floor exercises) — it never satisfies a machine group.
 *
 * @returns {{ eligible:boolean, instanceId:(string|null), reasons:string[] }}
 */
export function resolveEligibility(exercise, instances = [], policy = {}) {
  const reasons = [];
  if (!exercise || !exercise.eligibility) return { eligible: false, instanceId: null, reasons: ['no exercise'] };
  const groups = exercise.eligibility.allOf || [];

  // Floor / pure bodyweight: no equipment needed.
  if (groups.length === 0) return { eligible: true, instanceId: null, reasons: [] };

  const idx = capabilityIndex(instances, policy);
  let primaryInstanceId = null;
  for (let gi = 0; gi < groups.length; gi++) {
    const g = groups[gi];
    const match = (g.anyOf || []).find(cap => idx.has(cap));
    if (!match) {
      reasons.push(`unsatisfied requirement: one of [${(g.anyOf || []).join(', ')}]`);
      return { eligible: false, instanceId: null, reasons };
    }
    if (gi === 0) primaryInstanceId = idx.get(match);   // bind to the primary group's instance
  }
  return { eligible: true, instanceId: primaryInstanceId, reasons: [] };
}

/**
 * Content / experience / supervision gate — separate from equipment eligibility.
 * A release build requires `contentStatus:'active'`; dev/offline may allow pending.
 */
export function contentSelectable(exercise, { allowPendingContent = false, maxExperience = null, allowSupervised = false } = {}) {
  if (!exercise) return { selectable: false, reasons: ['no exercise'] };
  const reasons = [];
  // Floor movements (march/easy walk) are trivially safe and need no reviewed media,
  // so the content gate does not apply to them (it still gates everything else).
  const floor = isFloorExercise(exercise.exerciseId);
  if (exercise.contentStatus === 'inactive') reasons.push('content inactive');
  if (!floor && exercise.contentStatus === 'pending' && !allowPendingContent) reasons.push('content pending review/media');
  if (exercise.supervisionRequired && !allowSupervised) reasons.push('supervision required');
  if (maxExperience) {
    const order = { new: 0, learning: 1, familiar: 2 };
    if ((order[exercise.minExperience] ?? 0) > (order[maxExperience] ?? 2)) reasons.push('experience below requirement');
  }
  return { selectable: reasons.length === 0, reasons };
}

/**
 * Fully eligible = equipment eligible AND content/experience/supervision selectable.
 * Returns the bound instanceId when a machine/implement is used (null for floor).
 */
export function eligibleExercises(exercises, instances, { equipmentPolicy = {}, contentPolicy = {} } = {}) {
  const out = [];
  for (const ex of exercises) {
    const eq = resolveEligibility(ex, instances, equipmentPolicy);
    if (!eq.eligible) continue;
    const cs = contentSelectable(ex, contentPolicy);
    if (!cs.selectable) continue;
    out.push({ exercise: ex, instanceId: eq.instanceId });
  }
  return out;
}
