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
  documentMetadata: { datePrinted: 'string|null', lab: 'string|null', method: 'string|null' },
  observations: [{
    rawLabel: 'string', originalValue: 'string|number|null', valueType: 'number|range|qualitative|text',
    originalUnit: 'string|null', rangeRaw: 'string|null',
    measuredAt: 'string|null (the date THIS value was measured, if printed next to it; never guess)',
    method: 'string|null (e.g. BIA, DEXA, lab assay — only if stated)',
    source: { page: 'number|null', quote: 'string (verbatim from the document)' },
    extractionStatus: 'ok|ambiguous|unreadable', confidence: 'high|medium|low',
  }],
  proposedProfileUpdates: [], unparsedItems: ['string'], limitations: 'string',
}, null, 0);

// ── Metric identity ─────────────────────────────────────────────────────────
// Body-composition metrics share units (kg, %). They MUST be distinguished by
// what they measure, never by unit alone — otherwise fat mass, muscle mass and
// body weight (all kg) collapse into one series. Classification is by label
// semantics; order matters (specific before generic). 'unknown' is explicit.
export const Metric = Object.freeze({
  BODY_WEIGHT: 'body_weight',
  FAT_MASS: 'fat_mass',
  FAT_PERCENT: 'fat_percent',
  SKELETAL_MUSCLE_MASS: 'skeletal_muscle_mass',
  MUSCLE_MASS: 'muscle_mass',
  LEAN_MASS: 'lean_mass',
  BONE_MASS: 'bone_mass',
  VISCERAL_FAT: 'visceral_fat',
  BODY_WATER: 'body_water',
  BMI: 'bmi',
  WAIST: 'waist',
  HEIGHT: 'height',
  // Common clinical measurements (labs / vitals). We identify them so they get a readable
  // label and group over time; we do NOT convert their units (mg/dL, mmHg, bpm are kept as-is)
  // and we never interpret, flag ranges, or advise — that stays the user's and their clinician's.
  GLUCOSE: 'glucose',
  HBA1C: 'hba1c',
  CHOLESTEROL_TOTAL: 'cholesterol_total',
  HDL: 'hdl',
  LDL: 'ldl',
  TRIGLYCERIDES: 'triglycerides',
  BLOOD_PRESSURE: 'blood_pressure',
  HEART_RATE: 'heart_rate',
  UNKNOWN: 'unknown',
});

const METRIC_RULES = [
  [Metric.FAT_PERCENT,          /(%\s*grasa|grasa\s*%|porcentaje\s+de\s+grasa|body\s*fat\s*%|fat\s*percentage|%\s*body\s*fat|pbf\b)/i],
  [Metric.VISCERAL_FAT,         /(grasa\s+visceral|visceral\s+fat|vfa\b)/i],
  [Metric.FAT_MASS,             /(masa\s+grasa|grasa\s+corporal|fat\s+mass|body\s+fat\s+mass|bfm\b)/i],
  [Metric.SKELETAL_MUSCLE_MASS, /(masa\s+muscular\s+esquel|m[uú]sculo\s+esquel|skeletal\s+muscle|smm\b)/i],
  [Metric.MUSCLE_MASS,          /(masa\s+muscular|muscle\s+mass)/i],
  [Metric.LEAN_MASS,            /(masa\s+magra|lean\s+(body\s+)?mass|lbm\b|ffm\b|masa\s+libre\s+de\s+grasa)/i],
  [Metric.BONE_MASS,            /(masa\s+[oó]sea|bone\s+mass|bmc\b)/i],
  [Metric.BODY_WATER,          /(agua\s+corporal|total\s+body\s+water|%\s*agua|body\s+water|tbw\b)/i],
  [Metric.BMI,                  /(\bimc\b|\bbmi\b|[ií]ndice\s+de\s+masa\s+corporal|body\s*mass\s*index)/i],
  [Metric.WAIST,                /(cintura|per[ií]metro\s+abdominal|waist)/i],
  [Metric.HEIGHT,               /(\baltura\b|\btalla\b|\bestatura\b|\bheight\b)/i],
  // Clinical labs / vitals. Specific lipids before any generic cholesterol wording.
  [Metric.HBA1C,                /(hba1c|hemoglobina\s+gluc|hemoglobina\s+glic|\ba1c\b)/i],
  [Metric.GLUCOSE,              /(glucosa|glucemia|glucose)/i],
  [Metric.HDL,                  /(\bhdl\b|colesterol\s+hdl|hdl\s+cholesterol)/i],
  [Metric.LDL,                  /(\bldl\b|colesterol\s+ldl|ldl\s+cholesterol)/i],
  [Metric.TRIGLYCERIDES,        /(triglic[eé]ridos|triglycerides)/i],
  [Metric.CHOLESTEROL_TOTAL,    /(colesterol\s+total|total\s+cholesterol)/i],
  [Metric.BLOOD_PRESSURE,       /(presi[oó]n\s+arterial|tensi[oó]n\s+arterial|blood\s+pressure|sist[oó]lica|diast[oó]lica)/i],
  [Metric.HEART_RATE,           /(frecuencia\s+card[ií]aca|heart\s+rate|\bpulso\b|\bbpm\b)/i],
  // Body weight LAST and only when no fat/muscle/lean qualifier is present.
  [Metric.BODY_WEIGHT,          /(peso\s+corporal|peso\s+actual|body\s*weight|\bpeso\b|\bweight\b|\bmasa\s+corporal\b)/i],
];

/** Classify a measurement label into a canonical metric identity. */
export function classifyMetric(rawLabel) {
  const s = String(rawLabel || '').toLowerCase();
  for (const [metric, re] of METRIC_RULES) if (re.test(s)) return metric;
  return Metric.UNKNOWN;
}

/** The expected canonical dimension for a metric: 'mass'(kg), 'percent', 'length'(cm), 'ratio', or null. */
export function metricDimension(metric) {
  switch (metric) {
    case Metric.BODY_WEIGHT: case Metric.FAT_MASS: case Metric.SKELETAL_MUSCLE_MASS:
    case Metric.MUSCLE_MASS: case Metric.LEAN_MASS: case Metric.BONE_MASS: return 'mass';
    case Metric.FAT_PERCENT: case Metric.BODY_WATER: return 'percent';
    case Metric.WAIST: case Metric.HEIGHT: return 'length';
    case Metric.BMI: return 'ratio';
    default: return null;
  }
}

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
      `Es un documento medico o de salud (puede ser laboratorio, composicion corporal, signos vitales, ` +
      `antropometria, informe clinico, receta u otro). Transcribe TODA medicion legible con su etiqueta, ` +
      `valor, unidad original, fecha de medicion si aparece, y su ubicacion (pagina); por ejemplo peso, ` +
      `grasa, musculo, glucosa, HbA1c, lipidos, presion arterial, frecuencia cardiaca, u otros valores. ` +
      `No completes faltantes ni inventes; no interpretes, diagnostiques ni recomiendes; solo transcribe lo que dice el documento. ` +
      `No confundas grafico, rango de referencia, meta y medicion. Cada observacion debe incluir una cita textual (source.quote) del documento. ` +
      `Manten cada cita breve (maximo ~120 caracteres, solo el fragmento con el dato) para no exceder el limite de salida. ` +
      (instructions ? instructions + ' ' : '') +
      `Devuelve SOLO un objeto JSON con esta forma (sin texto adicional):\n${EXTRACTION_SCHEMA_HINT}`,
  });
  // FC21-DOC1: a dense BIA/lab report can produce many observations; 4096 output tokens could
  // truncate the JSON mid-array (→ parse failure). Give enough headroom, and parseModelJson now
  // also salvages a truncated response rather than discarding every extracted value.
  return { system: buildSystem('extraction'), messages: [{ role: 'user', content }], max_tokens: 8192 };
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
/** Keep only a plausible ISO-ish date string (YYYY-MM-DD...), else null. Never invents one. */
function cleanDate(s) {
  if (s == null) return null;
  const t = String(s).trim();
  return /^\d{4}-\d{2}-\d{2}([T ].*)?$/.test(t) ? t.slice(0, 10) : null;
}

export function parseExtraction(text) {
  const obj = parseModelJson(text);
  const dm = obj.documentMetadata || {};
  const out = {
    documentType: sanitizeText(obj.documentType || 'unknown'),
    documentMetadata: {
      datePrinted: cleanDate(dm.datePrinted),
      lab: dm.lab ? sanitizeText(dm.lab) : null,
      method: dm.method ? sanitizeText(dm.method) : null,
    },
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
      metric: classifyMetric(raw.rawLabel),
      originalValue: typeof raw.originalValue === 'number' ? raw.originalValue : sanitizeText(raw.originalValue ?? ''),
      valueType: raw.valueType || 'text',
      originalUnit: raw.originalUnit ? sanitizeText(raw.originalUnit) : null,
      rangeRaw: raw.rangeRaw ? sanitizeText(raw.rangeRaw) : null,
      // FC21-M05: the measurement date is ONLY the per-value date printed next to it.
      // We never fall back to the document's print date — a report printed on one day
      // routinely contains values measured on another, so adopting the print date would
      // silently misattribute when each value was measured. Absent → null (honest gap).
      measuredAt: cleanDate(raw.measuredAt),
      method: raw.method ? sanitizeText(raw.method) : (out.documentMetadata.method || null),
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
export function toProposedRecords(extraction, { documentId = null } = {}) {
  const docType = extraction.documentType || 'unknown';
  const docId = documentId || `doc_${docType}_${(extraction.documentMetadata?.datePrinted) || 'nodate'}`;
  return (extraction.observations || []).map((o) => {
    let canonical = null;
    if (o.valueType === 'number' && o.originalUnit != null) {
      // Canonicalize only within the metric's own dimension, so a kg value is never
      // coerced into a length etc. Percent/ratio metrics keep their original value.
      const dim = metricDimension(o.metric);
      if (dim === 'mass') canonical = canonicalizeMass(o.originalValue, o.originalUnit);
      else if (dim === 'length') canonical = canonicalizeLength(o.originalValue, o.originalUnit);
      else if (dim == null) canonical = canonicalizeMass(o.originalValue, o.originalUnit) || canonicalizeLength(o.originalValue, o.originalUnit) || null;
    }
    return makeRecord(Kind.OBSERVATION, `obs_pending_${o.metric}_${o.rawLabel}_${o.source.quote}`.slice(0, 120).replace(/\s+/g, '_'), {
      rawLabel: o.rawLabel,
      metric: o.metric,                            // semantic identity (NOT inferred from unit)
      originalValue: o.originalValue,
      originalUnit: o.originalUnit,
      valueType: o.valueType,
      rangeRaw: o.rangeRaw,
      canonical,                                   // null when unit unknown/incompatible (NOT fabricated)
      measuredAt: o.measuredAt || null,            // the date the value was measured (never the confirmation date)
      method: o.method || null,                    // measurement method, if stated (BIA/DEXA/lab)
      sourceDocumentId: docId,                     // which document this came from
      documentType: docType,
      sourceRef: o.source,                         // evidence location: page + verbatim quote
      confidence: o.confidence,
      status: Status.PENDING,                      // awaiting user confirmation
    }, { source: Source.IMPORT, date: o.measuredAt || null });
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
    // Confirmation time is recorded SEPARATELY and never overwrites the measurement
    // date (rec.date / rec.data.measuredAt), so a chart or the AI can tell them apart.
    rec.confirmedAt = new Date().toISOString();
    return rec;
  });
  await repo.upsert(confirmed);
  return confirmed;
}
