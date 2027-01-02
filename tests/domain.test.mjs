// tests/domain.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  canonicalizeMass, canonicalizeLength, value, Status, isKnown, emptySnapshot, SCHEMA_VERSION,
} from '../src/domain/records.mjs';

test('mass canonicalization to kg', () => {
  assert.equal(canonicalizeMass(100, 'kg').value, 100);
  assert.equal(canonicalizeMass(1000, 'g').value, 1);
  assert.equal(canonicalizeMass(200, 'lb').value, 90.718);     // 200 * 0.45359237
  assert.equal(canonicalizeMass(200, 'lb').unit, 'kg');
  assert.equal(canonicalizeMass(200, 'lb').originalUnit, 'lb');
});

test('length canonicalization to cm', () => {
  assert.equal(canonicalizeLength(2, 'm').value, 200);
  assert.equal(canonicalizeLength(70, 'in').value, 177.8);
  assert.equal(canonicalizeLength(6, 'ft').value, 182.88);
});

test('unknown unit is rejected, not guessed', () => {
  assert.equal(canonicalizeMass(100, 'stone'), null);
  assert.equal(canonicalizeLength(100, 'furlong'), null);
});

test('missing value becomes explicit not_reported, never zero', () => {
  const v = value(undefined, Status.REPORTED);
  assert.equal(v.value, undefined);
  assert.equal(v.status, Status.NOT_REPORTED);
  const z = value(0, Status.MEASURED);        // a real zero is kept
  assert.equal(z.value, 0);
  assert.equal(z.status, Status.MEASURED);
});

test('NaN is treated as missing', () => {
  assert.equal(value(NaN, Status.MEASURED).value, undefined);
});

test('isKnown classifies status', () => {
  assert.ok(isKnown(Status.MEASURED));
  assert.ok(isKnown(Status.ESTIMATED));
  assert.ok(!isKnown(Status.UNKNOWN));
  assert.ok(!isKnown(Status.PENDING));
});

test('empty snapshot carries current schema version', () => {
  assert.equal(emptySnapshot().schemaVersion, SCHEMA_VERSION);
});
