// src/ai/keys.mjs
// API key manager. The user's Anthropic key lives ONLY in the encrypted canonical
// store (ADR-0002). Never logged, never exported, never in the service worker.

import { makeRecord, Kind, Source } from '../domain/records.mjs';

export const SECRETS_ID = 'settings_secrets';
const FIELD = 'anthropicApiKey';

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

/**
 * A copy of the snapshot safe to export/back up: the API key (and anything under
 * the secrets record) is removed. Use this for ALL export/backup paths.
 */
export function redactForExport(snapshot) {
  const clone = structuredClone(snapshot);
  if (clone.records?.[SECRETS_ID]) delete clone.records[SECRETS_ID];
  return clone;
}
