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

/**
 * A copy of the snapshot safe to export/back up: the API key (and anything under
 * the secrets record) is removed. Use this for ALL export/backup paths.
 */
export function redactForExport(snapshot) {
  const clone = structuredClone(snapshot);
  if (clone.records?.[SECRETS_ID]) delete clone.records[SECRETS_ID];
  return clone;
}
