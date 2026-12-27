// src/storage/crypto.mjs
// Authenticated encryption for the canonical store (AES-256-GCM).
// Two key sources:
//   - passphrase (PBKDF2-SHA-256) — used by tests and optional user unlock;
//   - a raw 256-bit key — used in the app, where the key is provided by the
//     platform: a random device key (web ceiling) or an Android Keystore-backed
//     key (native). No home-grown crypto — only Web Crypto (ADR-0001 §5).
// GCM authenticates: a tampered ciphertext fails to decrypt (throws), rather
// than returning wrong data. Runs unchanged in the browser/WebView and Node 22.

const subtle = globalThis.crypto.subtle;
const PBKDF2_ITERS = 210000;

// Universal base64 (btoa/atob exist in both modern browsers and Node >=16).
function b64encode(bytes) {
  const a = new Uint8Array(bytes); let bin = '';
  for (let i = 0; i < a.length; i++) bin += String.fromCharCode(a[i]);
  return btoa(bin);
}
function b64decode(str) {
  const bin = atob(str); const a = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
  return a;
}

export function randomBytes(n) {
  const a = new Uint8Array(n);
  globalThis.crypto.getRandomValues(a);
  return a;
}

// --- raw AES-GCM key helpers (device/native key) ---
export function generateKey() {
  return subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
}
export async function exportKeyRaw(key) {
  return b64encode(new Uint8Array(await subtle.exportKey('raw', key)));
}
export function importKeyRaw(b64) {
  return subtle.importKey('raw', b64decode(b64), 'AES-GCM', true, ['encrypt', 'decrypt']);
}

// --- passphrase-derived key ---
export async function deriveKey(passphrase, salt, iterations = PBKDF2_ITERS) {
  const baseKey = await subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    baseKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']
  );
}

// --- primitives ---
export async function encrypt(key, plaintext) {
  const iv = randomBytes(12);
  const ct = await subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(plaintext));
  return { iv: b64encode(iv), ct: b64encode(new Uint8Array(ct)) };
}
export async function decrypt(key, { iv, ct }) {
  const pt = await subtle.decrypt({ name: 'AES-GCM', iv: b64decode(iv) }, key, b64decode(ct));
  return new TextDecoder().decode(pt);
}

// --- envelopes ---
/** Seal under a passphrase (self-describing: salt + KDF params + iv + ct). */
export async function seal(obj, passphrase) {
  const salt = randomBytes(16);
  const key = await deriveKey(passphrase, salt);
  const { iv, ct } = await encrypt(key, JSON.stringify(obj));
  return { v: 1, alg: 'AES-GCM', kdf: 'PBKDF2-SHA256', iter: PBKDF2_ITERS, salt: b64encode(salt), iv, ct };
}
export async function open(envelope, passphrase) {
  if (!envelope || envelope.alg !== 'AES-GCM') throw new Error('crypto.open: unrecognized envelope');
  const key = await deriveKey(passphrase, b64decode(envelope.salt), envelope.iter);
  return JSON.parse(await decrypt(key, { iv: envelope.iv, ct: envelope.ct }));
}

/** Seal/open with a raw CryptoKey (no KDF). */
export async function sealWithKey(key, obj) {
  const { iv, ct } = await encrypt(key, JSON.stringify(obj));
  return { v: 1, alg: 'AES-GCM', iv, ct };
}
export async function openWithKey(key, envelope) {
  if (!envelope || envelope.alg !== 'AES-GCM') throw new Error('crypto.openWithKey: unrecognized envelope');
  return JSON.parse(await decrypt(key, { iv: envelope.iv, ct: envelope.ct }));
}

// --- cipher factories: a {seal, open} pair the Repository can use ---
export function passphraseCipher(passphrase) {
  return { seal: (o) => seal(o, passphrase), open: (e) => open(e, passphrase) };
}
export function keyCipher(cryptoKey) {
  return { seal: (o) => sealWithKey(cryptoKey, o), open: (e) => openWithKey(cryptoKey, e) };
}
