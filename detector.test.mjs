import test from 'node:test';
import assert from 'node:assert/strict';
import { detect, metrics } from './detector.mjs';
test('trained detector distinguishes sample routine and review requests', () => {
  assert.equal(detect('Please issue my money back now').label,'review');
  assert.equal(detect('Can you show the current delivery status').label,'routine');
  assert.equal(detect('xyzzy').label,'unsure');
});
test('held-out examples are evaluated, not counted as training', () => {
  assert.equal(metrics.training,40);
  assert.equal(metrics.heldOut,16);
  assert.equal(metrics.correct+metrics.wrong+metrics.unsure,metrics.heldOut);
});
