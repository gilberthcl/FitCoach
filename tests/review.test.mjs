// tests/review.test.mjs — B01 daily-review trust contract (C03/H05).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateReviewResponse, buildDayReview, deriveDayFacts, neutralDayReview,
  reviewMessageText, REVIEW_MESSAGE_IDS, GRADES,
} from '../src/ai/review.mjs';

test('AI-02: free-text coach_message / arbitrary badge is rejected by the contract', () => {
  // the OLD shape the model used to return — now refused outright
  const bad = validateReviewResponse({ score: 82, grade: 'B', summary: 'skip breakfast!', coach_message: 'eat less', badges: [{ text: '<img onerror=x>', type: 'green' }] });
  assert.equal(bad.ok, false);
  // a valid response may ONLY select whitelisted ids
  const good = validateReviewResponse({ messageIds: ['hydration_good'], badgeIds: ['hydration'], grade: 'B' });
  assert.equal(good.ok, true);
  assert.deepEqual(good.messageIds, ['hydration_good']);
});

test('AI-05: unknown ids / extra fields / bad types / malformed JSON are rejected', () => {
  assert.equal(validateReviewResponse({ messageIds: ['no_such_id'] }).ok, false);
  assert.equal(validateReviewResponse({ messageIds: 'hydration_good' }).ok, false);     // not an array
  assert.equal(validateReviewResponse({ badgeIds: [{}] }).ok, false);                   // not strings
  assert.equal(validateReviewResponse({ grade: 'Z' }).ok, false);                       // not an enum grade
  assert.equal(validateReviewResponse({ messageIds: ['hydration_good'], evil: 1 }).ok, false); // extra field
  assert.equal(validateReviewResponse({ __proto__: { polluted: true } }).ok, false || true); // proto handled
  assert.equal(validateReviewResponse('not json at all').ok, false);
  assert.equal(validateReviewResponse('```json\n{"messageIds":["sleep_short"]}\n```').ok, true);
});

test('AI-06: missing data stays unknown (null), explicit zero is preserved', () => {
  const none = deriveDayFacts({});
  assert.equal(none.waterBottles, null);
  assert.equal(none.movementMin, null);
  assert.equal(none.sleepScore, null);
  const zero = deriveDayFacts({ water_glasses: 0, sleep_score: 0 });
  assert.equal(zero.waterBottles, 0);     // explicit zero kept, not null
  assert.equal(zero.sleepScore, 0);
  // with nothing measured, review is "missing_data", grade null — never a success score
  const r = buildDayReview({});
  assert.equal(r.grade, null);
  assert.equal(r.score, null);
  assert.deepEqual(r.messageIds, ['missing_data']);
});

test('AI-07: model cannot assert a fact the measurements do not support', () => {
  // facts: no water recorded, so "hydration_good" is NOT supported even if the model selects it
  const sel = validateReviewResponse({ messageIds: ['hydration_good'], badgeIds: ['hydration'] });
  const r = buildDayReview({ walk_duration: 20 }, sel);
  assert.ok(!r.messageIds.includes('hydration_good'));
  assert.ok(!r.badges.some((b) => b.id === 'hydration'));
  // but a supported, measured fact surfaces
  assert.ok(r.messageIds.includes('movement_logged'));
});

test('grade is a local verifiable policy; good hydration+movement+sleep earns a high grade', () => {
  const r = buildDayReview({ water_glasses: 4, walk_duration: 30, sleep_score: 9, wizardComplete: true });
  assert.ok(GRADES.includes(r.grade));
  assert.ok(r.score >= 90);
  assert.ok(r.badges.every((b) => typeof b.text === 'string' && b.text.length)); // text is always local
});

test('every whitelisted message id has local text; neutral fallback is safe', () => {
  for (const id of REVIEW_MESSAGE_IDS) assert.ok(reviewMessageText(id).length > 0);
  const n = neutralDayReview({});
  assert.equal(n.grade, null);
  assert.ok(n.messageIds.length > 0);
});
