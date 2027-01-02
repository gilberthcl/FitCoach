// tests/training-execution.test.mjs — G4 execution model: per-set/cardio recording,
// unit separation, no inference from time, idempotent resume, legacy compatibility.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryKV } from '../src/storage/kv.mjs';
import { Repository } from '../src/storage/repository.mjs';
import { Kind, makeRecord } from '../src/domain/records.mjs';
import {
  startExecution, recordSet, recordCardio, finalize, saveExecution, readExecutions,
  convertMass, comparableLoads, strengthHistory, cardioMinutes, fromLegacySession,
  ExecStatus, LoadRef, LB_PER_KG,
} from '../src/training/execution.mjs';

async function freshRepo() { return new Repository(new MemoryKV(), 'pw').init(); }

test('a set not recorded stays null — performance is never inferred from the timer', () => {
  const ex = startExecution({ mode: 'gym' });
  const s = recordSet(ex, { exerciseId: 'leg_press', setIndex: 0, plannedReps: 10, elapsedSec: 48 });
  assert.equal(s.actualReps, null);          // timer elapsed, but no reps entered → null, not 10, not 0
  assert.equal(s.observedLoad, null);
  assert.equal(s.elapsedSec, 48);            // kept, but only informational
});

test('observed load keeps unit + reference; missing load is null not zero', () => {
  const ex = startExecution({ mode: 'gym' });
  const s = recordSet(ex, { exerciseId: 'db_press', setIndex: 0, actualReps: 8, observedLoad: { value: 12, unit: 'kg', perHandOrTotal: LoadRef.PER_HAND } });
  assert.deepEqual(s.observedLoad, { value: 12, unit: 'kg', perHandOrTotal: LoadRef.PER_HAND });
  const s2 = recordSet(ex, { exerciseId: 'db_press', setIndex: 1, actualReps: 8 });
  assert.equal(s2.observedLoad, null);
});

test('idempotent resume: re-recording the same eventId overwrites, not duplicates', () => {
  const ex = startExecution({ mode: 'gym' });
  recordSet(ex, { eventId: 'set_1', exerciseId: 'leg_press', setIndex: 0, actualReps: 10 });
  recordSet(ex, { eventId: 'set_1', exerciseId: 'leg_press', setIndex: 0, actualReps: 12 });
  assert.equal(ex.sets.length, 1);
  assert.equal(ex.sets[0].actualReps, 12);
});

test('cardio records only observed values; unknown sensors stay null', () => {
  const ex = startExecution({ mode: 'gym' });
  const c = recordCardio(ex, { exerciseId: 'treadmill_walk', activeDurationSec: 600, speed: 5.2, speedUnit: 'km/h' });
  assert.equal(c.activeDurationSec, 600);
  assert.equal(c.speed, 5.2);
  assert.equal(c.incline, null);            // not reported → null
  assert.equal(c.distance, null);
  assert.throws(() => recordCardio(ex, { exerciseId: 'leg_press', activeDurationSec: 60 })); // not a cardio movement
});

test('mass conversion is exact kg↔lb; levels/stacks never convert', () => {
  assert.equal(convertMass(100, 'kg', 'kg'), 100);
  assert.ok(Math.abs(convertMass(10, 'kg', 'lb') - 10 / LB_PER_KG) < 1e-9);
  assert.ok(Math.abs(convertMass(10, 'lb', 'kg') - 10 * LB_PER_KG) < 1e-9);
  assert.equal(convertMass(5, 'level', 'kg'), null);
  assert.equal(convertMass(3, 'stack_index', 'lb'), null);
});

test('comparableLoads: kg vs lb comparable; kg per_hand vs total NOT; levels only same instance', () => {
  assert.equal(comparableLoads({ value: 10, unit: 'kg', perHandOrTotal: 'total' }, { value: 22, unit: 'lb', perHandOrTotal: 'total' }), true);
  assert.equal(comparableLoads({ value: 10, unit: 'kg', perHandOrTotal: 'per_hand' }, { value: 10, unit: 'kg', perHandOrTotal: 'total' }), false);
  assert.equal(comparableLoads({ value: 5, unit: 'level' }, { value: 5, unit: 'level' }, { instanceA: 'a', instanceB: 'b' }), false);
  assert.equal(comparableLoads({ value: 5, unit: 'level' }, { value: 6, unit: 'level' }, { instanceA: 'a', instanceB: 'a' }), true);
});

test('strengthHistory never mixes incompatible loads on one series key', () => {
  const ex = startExecution({ mode: 'gym' });
  recordSet(ex, { exerciseId: 'db_press', setIndex: 0, actualReps: 8, observedLoad: { value: 12, unit: 'kg', perHandOrTotal: 'per_hand' } });
  recordSet(ex, { exerciseId: 'db_press', setIndex: 1, actualReps: 8, observedLoad: { value: 26, unit: 'lb', perHandOrTotal: 'total' } });
  const hist = strengthHistory([finalize(ex)]);
  const keys = new Set(hist['db_press'].map(p => p.seriesKey));
  assert.ok(keys.size >= 2, 'kg/per_hand and lb/total are separate series');
});

test('cardioMinutes sums only recorded durations; never fabricates', () => {
  const a = startExecution({ mode: 'gym' }); a.startedAt = '2025-12-20T10:00:00.000Z';
  recordCardio(a, { exerciseId: 'treadmill_walk', activeDurationSec: 600 });
  recordCardio(a, { exerciseId: 'cycle_recumbent' });   // no duration → not counted
  const m = cardioMinutes([a]);
  assert.equal(Math.round(m['2025-12-20'].totalMin), 10);
  assert.equal(m['2025-12-20'].byExercise['cycle_recumbent'], undefined);
});

test('persist + read back executions (resume-safe, idempotent save)', async () => {
  const repo = await freshRepo();
  const ex = startExecution({ mode: 'calisthenics' });
  recordSet(ex, { exerciseId: 'pushup', setIndex: 0, actualReps: 12 });
  await saveExecution(repo, ex);
  await saveExecution(repo, finalize(ex));     // save again after finishing
  const all = readExecutions(repo);
  assert.equal(all.length, 1);                 // same id overwritten, not duplicated
  assert.equal(all[0].status, ExecStatus.COMPLETE);
});

test('legacy 2.0 workout_session reads as unknown-mode, no fabricated per-set data', () => {
  const legacy = makeRecord(Kind.SESSION, 'ws_1', { date: '2025-11-01', focusArea: 'Full Body', resistance: 6 });
  const view = fromLegacySession(legacy);
  assert.equal(view.mode, 'unknown');
  assert.equal(view.sets.length, 0);
  assert.equal(view.legacy, true);
  assert.equal(view.legacySummary.focusArea, 'Full Body');
});
