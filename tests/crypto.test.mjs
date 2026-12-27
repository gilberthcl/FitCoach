// tests/crypto.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seal, open, deriveKey, encrypt, decrypt } from '../src/storage/crypto.mjs';

test('seal/open round-trips an object', async () => {
  const obj = { a: 1, nested: { b: 'x', arr: [1, 2, 3] } };
  const env = await seal(obj, 'correct horse battery staple');
  assert.equal(env.alg, 'AES-GCM');
  assert.ok(env.ct && env.iv && env.salt);
  const out = await open(env, 'correct horse battery staple');
  assert.deepEqual(out, obj);
});

test('wrong passphrase fails to open (no silent wrong data)', async () => {
  const env = await seal({ secret: 42 }, 'right');
  await assert.rejects(() => open(env, 'wrong'));
});

test('tampered ciphertext is rejected (GCM auth)', async () => {
  const env = await seal({ x: 'y' }, 'pw');
  const bytes = Buffer.from(env.ct, 'base64'); bytes[0] ^= 0xff;  // flip a bit
  const tampered = { ...env, ct: bytes.toString('base64') };
  await assert.rejects(() => open(tampered, 'pw'));
});

test('ciphertext does not contain the plaintext', async () => {
  const env = await seal({ apiKey: 'sk-ant-SHOULD-NOT-APPEAR' }, 'pw');
  assert.ok(!JSON.stringify(env).includes('SHOULD-NOT-APPEAR'));
});

test('low-level encrypt/decrypt with a derived key', async () => {
  const salt = new Uint8Array(16).fill(7);
  const key = await deriveKey('pw', salt, 1000);
  const { iv, ct } = await encrypt(key, 'hello');
  assert.equal(await decrypt(key, { iv, ct }), 'hello');
});
