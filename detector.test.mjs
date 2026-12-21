import test from 'node:test';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { detect, metrics } from './detector.mjs';
test('trained detector distinguishes sample routine and review requests', () => {
  assert.equal(detect('Please issue my money back now').label,'review');
  assert.equal(detect('Can you show the current delivery status').label,'routine');
  assert.equal(detect('xyzzy').label,'unsure');
});
test('held-out examples are evaluated, not counted as training', () => {
  assert.equal(metrics.training,160);
  assert.equal(metrics.heldOut,40);
  assert.equal(metrics.correct+metrics.wrong+metrics.unsure,metrics.heldOut);
});

test('the 200 unique examples split by original Bitext style flag with no overlap', async () => {
  const data=JSON.parse(await readFile(new URL('dataset.json',import.meta.url),'utf8'));
  assert.equal(new Set([...data.train,...data.holdout].map(r=>r.text)).size,200);
  const training=new Set(data.train.map(r=>r.family));
  assert.ok(data.holdout.every(r=>!training.has(r.family)));
  assert.ok(training.size>2);
  assert.deepEqual([...new Set(data.holdout.map(r=>r.family))].sort(),['BILQZ','BLQZ']);
});
