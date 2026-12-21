import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, policy } from './guard.mjs';

test('a supported question includes the approved citation', () => {
  assert.deepEqual(evaluate('policy'), { state: 'answer', text: policy.text, source: policy });
});
test('stale or missing evidence escalates without a citation', () => {
  for (const scenario of ['stale', 'missing', '__proto__']) {
    const result = evaluate(scenario, { approved: true });
    assert.equal(result.state, 'escalate');
    assert.equal(result.source, null);
  }
});
test('a refund requires explicit approval and remains simulated', () => {
  assert.equal(evaluate('refund').state, 'needs_approval');
  assert.equal(evaluate('refund', { approved: 'true' }).state, 'needs_approval');
  const result = evaluate('refund', { approved: true });
  assert.equal(result.state, 'simulated');
  assert.match(result.text, /no refund was issued/i);
});
