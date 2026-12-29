// src/ai/keys.mjs
// API key manager. The user's Anthropic key lives ONLY in the encrypted canonical
// store (ADR-0002). Never logged, never exported, never in the service worker.

import { makeRecord, Kind, Source } from '../domain/records.mjs';

export const SECRETS_ID = 'settings_secrets';
const FIELD = 'anthropicApiKey';
const UPDATER_FIELD = 'updaterToken';   // H07: GitHub token for the PRIVATE release repo

/** Loose shape check — do not over-validate; just reject empty/obviously-wrong. */
export function looksLikeAnthropicKey(key) {
  return typeof key === 'string' && /^sk-ant-[A-Za-z0-9_\-]{10,}$/.test(key.trim());
}

export async function setApiKey(repo, key) {
  const k = (key ?? '').trim();
  if (!k) throw new Error('API key is empty');
  await repo.commit(async (d) => {
    const existing = d.records[SECRETS_ID]?.data || {};
    d.records[SECRETS_ID] = makeRecord(Kind.SETTINGS, SECRETS_ID, { ...existing, [FIELD]: k }, { source: Source.MANUAL });
  });
}

export function getApiKey(repo) {
  return repo.getSnapshot().records[SECRETS_ID]?.data?.[FIELD] || null;
}

export function hasApiKey(repo) { return !!getApiKey(repo); }

export async function clearApiKey(repo) {
  await repo.commit(async (d) => {
    const r = d.records[SECRETS_ID];
    if (r?.data && FIELD in r.data) { const { [FIELD]: _drop, ...rest } = r.data; r.data = rest; }
  });
}

// ── H07: GitHub access token for the private update repository ───────────────
// Stored in the SAME encrypted secrets record as the API key, so it is covered by
// redactForExport (never backed up/exported) and never written to plaintext storage.
export async function setUpdaterToken(repo, token) {
  const k = (token ?? '').trim();
  if (!k) throw new Error('updater token is empty');
  await repo.commit(async (d) => {
    const existing = d.records[SECRETS_ID]?.data || {};
    d.records[SECRETS_ID] = makeRecord(Kind.SETTINGS, SECRETS_ID, { ...existing, [UPDATER_FIELD]: k }, { source: Source.MANUAL });
  });
}

export function getUpdaterToken(repo) {
  return repo.getSnapshot().records[SECRETS_ID]?.data?.[UPDATER_FIELD] || null;
}

export function hasUpdaterToken(repo) { return !!getUpdaterToken(repo); }

export async function clearUpdaterToken(repo) {
  await repo.commit(async (d) => {
    const r = d.records[SECRETS_ID];
    if (r?.data && UPDATER_FIELD in r.data) { const { [UPDATER_FIELD]: _drop, ...rest } = r.data; r.data = rest; }
  });
}

// B05 (M06): credential field names that must NEVER appear in an export/backup, wherever
// they are nested. The secrets record is removed wholesale; these names are also stripped
// recursively from every other record, in case a legacy value leaked one into, e.g., a
// profile record.
// Only the externally-dangerous API credentials that have a dedicated secure home. The
// PIN hash/salt are NOT here: they are themselves protected data that legitimately lives in
// the encrypted canonical store and encrypted backup, and generic words like "token"/"secret"
// are too broad to strip blindly from arbitrary records.
export const SECRET_FIELD_NAMES = Object.freeze([
  'apiKey', 'api_key', 'anthropicApiKey', 'anthropicKey', 'updaterToken',
]);
const PROTO = new Set(['__proto__', 'prototype', 'constructor']);

/** Deep-remove any credential-named field from an arbitrary value (returns a clean copy). */
export function stripSecretFields(value, depth = 0) {
  if (depth > 16 || value == null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v) => stripSecretFields(v, depth + 1));
  const out = {};
  for (const k of Object.keys(value)) {
    if (PROTO.has(k) || SECRET_FIELD_NAMES.includes(k)) continue;
    out[k] = stripSecretFields(value[k], depth + 1);
  }
  return out;
}

/**
 * A copy of the snapshot safe to export/back up: the secrets record is removed AND every
 * remaining record is deep-stripped of credential-named fields, so a credential that leaked
 * into a non-secret record (e.g. kv_profile) can never ride along in a backup.
 */
export function redactForExport(snapshot) {
  const clone = structuredClone(snapshot);
  if (clone.records?.[SECRETS_ID]) delete clone.records[SECRETS_ID];
  if (clone.records && typeof clone.records === 'object') {
    for (const id of Object.keys(clone.records)) {
      const rec = clone.records[id];
      if (rec && 'data' in rec) rec.data = stripSecretFields(rec.data);
    }
  }
  return clone;
}
