// src/ai/consent.mjs
// Consent gate. No health data / document is transmitted to Anthropic without an
// explicit, scoped, revocable consent (doc 04). Manual logging/review needs none.

import { makeRecord, Kind, Source } from '../domain/records.mjs';

const CONSENT_ID = 'settings_consent';

export const ConsentScope = Object.freeze({
  AI_ANALYSIS: 'ai_analysis',       // send confirmed observations for analysis/chat
  DOC_INGESTION: 'doc_ingestion',   // send an uploaded document/photo for extraction
});

export function getConsent(repo, scope) {
  return !!repo.getSnapshot().records[CONSENT_ID]?.data?.[scope];
}

export async function setConsent(repo, scope, granted) {
  await repo.commit(async (d) => {
    const existing = d.records[CONSENT_ID]?.data || {};
    d.records[CONSENT_ID] = makeRecord(Kind.SETTINGS, CONSENT_ID,
      { ...existing, [scope]: !!granted, updatedAt: new Date().toISOString() }, { source: Source.MANUAL });
  });
}

export class ConsentRequiredError extends Error {
  constructor(scope) { super(`Consent required: ${scope}`); this.name = 'ConsentRequiredError'; this.scope = scope; }
}

export function assertConsent(repo, scope) {
  if (!getConsent(repo, scope)) throw new ConsentRequiredError(scope);
}
