// src/ai/guardrails.mjs
// Deterministic checks applied to EVERY model response before it is used or
// rendered (doc 02 §8, doc 04). Valid JSON does not mean true or safe.

/** Robustly extract a JSON object from a model text response (strips code fences). */
export function parseModelJson(text) {
  if (typeof text !== 'string') throw new Error('parseModelJson: not a string');
  let t = text.trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  const s = t.indexOf('{'), e = t.lastIndexOf('}');
  if (s === -1 || e === -1 || e < s) throw new Error('parseModelJson: no JSON object found');
  return JSON.parse(t.slice(s, e + 1));
}

/** Strip HTML/angle brackets so model/document text can never inject markup. */
export function sanitizeText(str) {
  if (str == null) return '';
  return String(str).replace(/<[^>]*>/g, '').replace(/[<>]/g, '');
}

/**
 * Minimal shape validator. spec: { field: { type, required?, enum?, min?, max? } }
 * type in 'string'|'number'|'boolean'|'array'|'object'. Throws on any violation.
 */
export function assertShape(obj, spec) {
  const errs = [];
  if (obj == null || typeof obj !== 'object') throw new Error('assertShape: not an object');
  for (const [k, s] of Object.entries(spec)) {
    const has = Object.prototype.hasOwnProperty.call(obj, k);
    if (!has) { if (s.required) errs.push(`missing "${k}"`); continue; }
    const v = obj[k];
    const ty = Array.isArray(v) ? 'array' : typeof v;
    if (s.type && ty !== s.type) errs.push(`"${k}" is ${ty}, expected ${s.type}`);
    if (s.enum && !s.enum.includes(v)) errs.push(`"${k}"="${v}" not in [${s.enum.join(',')}]`);
    if (s.type === 'number' && typeof v === 'number') {
      if (s.min != null && v < s.min) errs.push(`"${k}"=${v} < ${s.min}`);
      if (s.max != null && v > s.max) errs.push(`"${k}"=${v} > ${s.max}`);
    }
  }
  if (errs.length) throw new Error('assertShape: ' + errs.join('; '));
  return obj;
}

/**
 * Findings must reference ids that actually exist (doc 04: "referencias
 * inexistentes invalidan hallazgo"). Returns kept vs dropped.
 */
export function filterByAllowedIds(findings, allowedIds, refKeys = ['basis', 'observationIds', 'calculationIds']) {
  const allow = new Set(allowedIds);
  const kept = [], dropped = [];
  for (const f of findings || []) {
    const refs = refKeys.flatMap(k => Array.isArray(f?.[k]) ? f[k] : []);
    const unknown = refs.filter(r => !allow.has(r));
    if (refs.length === 0 || unknown.length) dropped.push({ finding: f, reason: refs.length === 0 ? 'no references' : 'unknown references', unknown });
    else kept.push(f);
  }
  return { kept, dropped };
}

// Obvious dose/titration directives the model must never emit as instructions.
// This is a secondary net; the primary control is the system prompt + never
// executing actions. Flags, does not "fix".
const DOSE_PATTERNS = [
  /\b(increase|decrease|raise|lower|titrat\w*|skip|double|halve)\b.{0,30}\b(dose|dosage|mg|ml|unit|injection|semaglutide|tirzepatide|ozempic|wegovy|mounjaro)\b/i,
  /\b(sube|baja|aumenta|reduce|duplica|omite|salta)\b.{0,30}\b(dosis|mg|ml|inyecci[oó]n|unidad)\b/i,
];
export function flagsMedicalDirective(text) {
  const t = String(text || '');
  return DOSE_PATTERNS.some(re => re.test(t));
}
