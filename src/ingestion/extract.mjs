// src/ingestion/extract.mjs
// Document ingestion: build an extraction request for a PDF/image, validate the
// model's structured output, and map CONFIRMED items into canonical records.
// The extractor only proposes; the user confirms before anything is persisted
// (doc 02 §ingestion, doc 04). Valid JSON is not truth: every observation must
// carry a verifiable source quote, values are never invented, units never guessed.

import { buildSystem } from '../ai/system-prompt.mjs';
import { parseModelJson, sanitizeText, assertShape } from '../ai/guardrails.mjs';
import { makeRecord, Kind, Source, Status, canonicalizeMass, canonicalizeLength } from '../domain/records.mjs';

export const EXTRACTION_SCHEMA_HINT = JSON.stringify({
  documentType: 'string',
  documentMetadata: { datePrinted: 'string|null', lab: 'string|null' },
  observations: [{
    rawLabel: 'string', originalValue: 'string|number|null', valueType: 'number|range|qualitative|text',
    originalUnit: 'string|null', rangeRaw: 'string|null',
    source: { page: 'number|null', quote: 'string (verbatim from the document)' },
    extractionStatus: 'ok|ambiguous|unreadable', confidence: 'high|medium|low',
  }],
  proposedProfileUpdates: [], unparsedItems: ['string'], limitations: 'string',
}, null, 0);

const MEDIA = { pdf: 'application/pdf', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

/** Build the Anthropic request (content blocks + extraction instructions). */
export function buildExtractionRequest({ documentType = 'unknown', files = [], instructions = '' } = {}) {
  if (!Array.isArray(files) || files.length === 0) throw new Error('buildExtractionRequest: no files');
  const content = [];
  for (const f of files) {
    if (f.kind === 'pdf') {
      content.push({ type: 'document', source: { type: 'base64', media_type: MEDIA.pdf, data: f.dataBase64 } });
    } else if (f.kind === 'image') {
      content.push({ type: 'image', source: { type: 'base64', media_type: f.mediaType || MEDIA.jpeg, data: f.dataBase64 } });
    } else {
      throw new Error('buildExtractionRequest: unsupported file kind ' + f.kind);
    }
  }
  content.push({
    type: 'text',
    text:
      `Tipo de documento declarado: ${documentType}. ` +
      `Transcribe SOLO lo legible, con su ubicacion (pagina) y unidad original; no completes faltantes; ` +
      `no confundas grafico, rango, meta y medicion. Cada observacion debe incluir una cita textual (source.quote) del documento. ` +
      (instructions ? instructions + ' ' : '') +
      `Devuelve SOLO un objeto JSON con esta forma (sin texto adicional):\n${EXTRACTION_SCHEMA_HINT}`,
  });
  return { system: buildSystem('extraction'), messages: [{ role: 'user', content }], max_tokens: 4096 };
}

const OBS_SPEC = {
  rawLabel: { type: 'string', required: true },
  valueType: { type: 'string', enum: ['number', 'range', 'qualitative', 'text'] },
  extractionStatus: { type: 'string', enum: ['ok', 'ambiguous', 'unreadable'] },
};

/**
 * Validate and sanitize the extractor's output. Observations without a source
 * quote or a label are rejected into `unparsed` (not silently accepted). All
 * text is sanitized; document content is treated as data, never instructions.
 */
export function parseExtraction(text) {
  const obj = parseModelJson(text);
  const out = {
    documentType: sanitizeText(obj.documentType || 'unknown'),
    limitations: sanitizeText(Array.isArray(obj.limitations) ? obj.limitations.join('; ') : (obj.limitations || '')),
    observations: [],
    unparsed: Array.isArray(obj.unparsedItems) ? obj.unparsedItems.map(sanitizeText) : [],
  };
  const list = Array.isArray(obj.observations) ? obj.observations : [];
  for (const raw of list) {
    const quote = raw?.source?.quote;
    if (!raw?.rawLabel || !quote) { out.unparsed.push(sanitizeText(JSON.stringify(raw))); continue; }
    try { assertShape(raw, OBS_SPEC); } catch { out.unparsed.push(sanitizeText(JSON.stringify(raw))); continue; }
    out.observations.push({
      rawLabel: sanitizeText(raw.rawLabel),
      originalValue: typeof raw.originalValue === 'number' ? raw.originalValue : sanitizeText(raw.originalValue ?? ''),
      valueType: raw.valueType || 'text',
      originalUnit: raw.originalUnit ? sanitizeText(raw.originalUnit) : null,
      rangeRaw: raw.rangeRaw ? sanitizeText(raw.rangeRaw) : null,
      source: { page: Number.isFinite(raw.source.page) ? raw.source.page : null, quote: sanitizeText(quote) },
      extractionStatus: raw.extractionStatus || 'ok',
      confidence: ['high', 'medium', 'low'].includes(raw.confidence) ? raw.confidence : 'low',
    });
  }
  return out;
}

/**
 * Map accepted extraction items to PROPOSED canonical records (status PENDING).
 * Nothing is persisted here — the user confirms first.
 */
export function toProposedRecords(extraction) {
  return (extraction.observations || []).map((o) => {
    let canonical = null;
    if (o.valueType === 'number' && o.originalUnit != null) {
      canonical = canonicalizeMass(o.originalValue, o.originalUnit) || canonicalizeLength(o.originalValue, o.originalUnit) || null;
    }
    return makeRecord(Kind.OBSERVATION, `obs_pending_${o.rawLabel}_${o.source.quote}`.slice(0, 120).replace(/\s+/g, '_'), {
      rawLabel: o.rawLabel,
      originalValue: o.originalValue,
      originalUnit: o.originalUnit,
      valueType: o.valueType,
      rangeRaw: o.rangeRaw,
      canonical,                                   // null when unit unknown/incompatible (NOT fabricated)
      sourceRef: o.source,
      confidence: o.confidence,
      status: Status.PENDING,                      // awaiting user confirmation
    }, { source: Source.IMPORT });
  });
}

/**
 * Persist user-confirmed records to the canonical store, promoting status from
 * PENDING to a confirmed status and stamping confirmedAt. Only the records the
 * user passes are stored.
 */
export async function confirmObservations(repo, proposedRecords, { status = Status.REPORTED } = {}) {
  const confirmed = proposedRecords.map((r) => {
    const rec = structuredClone(r);
    rec.id = rec.id.replace('obs_pending_', 'obs_');
    rec.data.status = status;
    rec.confirmedAt = new Date().toISOString();
    return rec;
  });
  await repo.upsert(confirmed);
  return confirmed;
}
