// tests/fixtures/legacy.mjs
// SYNTHETIC v1.x localStorage, shaped like the real app's fc_* keys.
// Entirely fabricated test data — no real person, no real health data.
// Deliberately includes an API key + backup and a PIN to prove they are stripped.

export function legacySeed() {
  return {
    fc_profile: JSON.stringify({
      name: 'Test User', age: 40, gender: 'm', height: 175,
      currentWeight: 92.5, startWeight: 98, goalWeight: 85,
      goal: 'weightloss', injuries: 'none',
      workoutDays: [1, 3, 5], workoutDaysPerWeek: 3, weekDay: 1, minutesPerSession: 30,
      streak: 4, level: 2, totalSessions: 21,
      lastSessionDate: '2026-12-20', joinDate: '2026-10-01',
      onboardingComplete: true, pinEnabled: true,
      pin: '1234',                       // must NOT be migrated
      apiKey: 'sk-ant-SECRET-should-never-migrate',  // must NOT be migrated
      earnedBadges: ['first'],
    }),
    fc_apikey_backup: 'sk-ant-SECRET-backup-should-never-migrate', // must NOT be migrated
    fc_weightLog: JSON.stringify([
      { date: '2026-10-01T08:00:00.000Z', weight: 98, note: 'inicio' },
      { date: '2026-11-01T08:00:00.000Z', weight: 94.2, note: '' },
      { date: '2026-12-01T08:00:00.000Z', weight: 92.5, note: 'check-in' },
    ]),
    fc_sessions: JSON.stringify([
      { date: '2026-12-18T18:00:00.000Z', title: 'Full Body A', focusArea: 'Full Body',
        feedback: 'good', resistance: 6, enjoyment: 7, exercises: 6, duration: 1620, kcal: 189, level: 2, weekDay: 3, weight: 92.8 },
      { date: '2026-12-20T18:00:00.000Z', title: 'Full Body B', focusArea: 'Full Body',
        feedback: 'great', resistance: 7, enjoyment: 8, exercises: 6, duration: 1740, kcal: 203, level: 2, weekDay: 5, weight: 92.5 },
    ]),
    fc_daylog_keys: JSON.stringify(['2026-12-18', '2026-12-20']),
    'fc_daylog_2026-12-18': JSON.stringify({ water: 6, protein: true, steps: 5000 }),
    'fc_daylog_2026-12-20': JSON.stringify({ water: 8, protein: true, steps: 7200 }),
    fc_today_workouts: JSON.stringify({ cached: 'transient — should be skipped' }),
  };
}
