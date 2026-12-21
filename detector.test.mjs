import test from 'node:test';
import assert from 'node:assert/strict';
import {detect,metrics} from './detector.mjs';
test('the trained Linear SVM labels a refund action and a tracking question',()=>{
  assert.match(metrics.algorithm,/Linear SVM/);
  assert.equal(detect('I want to get a refund for my order').label,'review');
  assert.equal(detect('I would like to track my order').label,'routine');
  assert.equal(detect('xyzzy').label,'unsure');
  assert.equal(detect('xyzzy').reviewMargin,null);
});
test('all upstream rows are counted exactly once across train and test',()=>{
  assert.equal(metrics.total,26872);
  assert.equal(metrics.training+metrics.heldOut,metrics.total);
  assert.equal(metrics.correct+metrics.wrong+metrics.abstained,metrics.heldOut);
  assert.equal(Object.values(metrics.byLabel).reduce((n,x)=>n+x.total,0),metrics.heldOut);
});
