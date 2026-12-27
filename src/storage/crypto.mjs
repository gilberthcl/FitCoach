// src/storage/crypto.mjs
// Authenticated encryption for the canonical store (AES-256-GCM) with a key
// derived from a passphrase via PBKDF2-SHA-256. Uses Web Crypto, which exists
// both in the browser/WebView and in Node 22 (globalThis.crypto.subtle), so the
// same code is used in app and in tests. No home-grown crypto (ADR-0001 §5).
//
// On Android the real key is a random key held by the OS Keystore, not a
// passphrase; this module is the portable primitive. GCM gives tamper
// detection: a modified ciphertext fails to decrypt (it throws) rather than
// returning wrong data.

const subtle = globalThis.crypto.subtle;
const PBKDF2_ITERS = 210000;

function b64encode(bytes) { return Buffer.from(bytes).toString('base64'); }
function b64decode(str) { return new Uint8Array(Buffer.from(str, 'base64')); }
// Note: Buffer exists in Node; in the browser build we swap these two for the
// standard btoa/atob + Uint8Array helpers (kept out of this file's hot path).

export function randomBytes(n) {
  const a = new Uint8Array(n);
  globalThis.crypto.getRandomValues(a);
  return a;
}

export async function deriveKey(passphrase, salt, iterations = PBKDF2_ITERS) {
  const baseKey = await subtle.importKey(
    'raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']
  );
  return subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encrypt(key, plaintext) {
  const iv = randomBytes(12);
  const ct = await subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(plaintext));
  return { iv: b64encode(iv), ct: b64encode(new Uint8Array(ct)) };
}

export async function decrypt(key, { iv, ct }) {
  const pt = await subtle.decrypt({ name: 'AES-GCM', iv: b64decode(iv) }, key, b64decode(ct));
  return new TextDecoder().decode(pt);
}

/** Seal a JS object under a passphrase into a self-describing envelope. */
export async function seal(obj, passphrase) {
  const salt = randomBytes(16);
  const key = await deriveKey(passphrase, salt);
  const { iv, ct } = await encrypt(key, JSON.stringify(obj));
  return { v: 1, alg: 'AES-GCM', kdf: 'PBKDF2-SHA256', iter: PBKDF2_ITERS, salt: b64encode(salt), iv, ct };
}

/** Open an envelope. Throws if the passphrase is wrong or the data was tampered. */
export async function open(envelope, passphrase) {
  if (!envelope || envelope.alg !== 'AES-GCM') throw new Error('crypto.open: unrecognized envelope');
  const key = await deriveKey(passphrase, b64decode(envelope.salt), envelope.iter);
  const json = await decrypt(key, { iv: envelope.iv, ct: envelope.ct });
  return JSON.parse(json);
}
