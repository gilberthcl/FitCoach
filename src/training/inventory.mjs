// src/training/inventory.mjs
// FitCoach 2.1 — persistence for the owner's training locations and equipment
// instances, on top of the existing encrypted canonical store (Repository).
// Pure (de)serialization is separated from repo I/O so it is unit-testable without
// a DOM or a live store. No inventory is hardcoded; everything is owner-entered.

import { Kind, makeRecord, Source } from '../domain/records.mjs';
import { makeInstance, ConfirmationStatus, Condition } from './equipment.mjs';

const LOC_PREFIX = 'loc_';
const EQ_PREFIX = 'equip_';

// ── locations ──
export function locationToRecord(loc) {
  const id = loc.id && loc.id.startsWith(LOC_PREFIX) ? loc.id : LOC_PREFIX + (loc.id || cryptoId());
  return makeRecord(Kind.LOCATION, id, { id, name: String(loc.name || 'Ubicación'), kind: loc.kind || 'other' }, { source: Source.MANUAL });
}
export function readLocations(repo) {
  return repo.listByKind(Kind.LOCATION).map(r => r.data).filter(Boolean);
}

// ── equipment instances ──
export function instanceToRecord(inst) {
  const norm = inst.id ? inst : makeInstance(inst);           // normalize if a raw object was passed
  const rid = EQ_PREFIX + norm.id;
  return makeRecord(Kind.EQUIPMENT, rid, norm, { source: Source.MANUAL });
}
export function recordToInstance(rec) { return rec && rec.data ? rec.data : null; }

export function readInstances(repo, { locationId = null } = {}) {
  let list = repo.listByKind(Kind.EQUIPMENT).map(recordToInstance).filter(Boolean);
  if (locationId) list = list.filter(i => i.locationId === locationId);
  return list;
}

export async function upsertInstance(repo, inst) {
  const norm = inst.id ? inst : makeInstance(inst);
  await repo.upsert([instanceToRecord(norm)]);
  return norm;
}

export async function removeInstance(repo, instanceId) {
  const rid = EQ_PREFIX + instanceId;
  await repo.commit((draft) => { delete draft.records[rid]; });
}

/** Owner confirms an instance: sets confirmed + records when, optionally capabilities/load. */
export async function confirmInstance(repo, instanceId, patch = {}) {
  const inst = readInstances(repo).find(i => i.id === instanceId);
  if (!inst) throw new Error('instance not found: ' + instanceId);
  // FC21-M02: confirming that an instance EXISTS does not silently mark it in working order.
  // The owner must set condition OK explicitly (via patch) for it to become eligible; absent
  // that, condition is preserved (NEEDS_CHECK stays NEEDS_CHECK → not eligible).
  const updated = {
    ...inst,
    ...patch,
    confirmationStatus: ConfirmationStatus.CONFIRMED,
    condition: patch.condition || inst.condition,
    confirmedAt: new Date().toISOString(),
  };
  await repo.upsert([instanceToRecord(updated)]);
  return updated;
}

/** Mark available / busy / out-of-service without re-confirming. */
export async function setInstanceState(repo, instanceId, { availableNow, condition } = {}) {
  const inst = readInstances(repo).find(i => i.id === instanceId);
  if (!inst) throw new Error('instance not found: ' + instanceId);
  const updated = { ...inst };
  if (typeof availableNow === 'boolean') updated.availableNow = availableNow;
  if (condition) updated.condition = condition;
  await repo.upsert([instanceToRecord(updated)]);
  return updated;
}

function cryptoId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}
