import assert from 'node:assert/strict';
import test from 'node:test';
import {makeWorkflow} from './agent.mjs';
const makeCase = () => ({orderId:'A-104',question:'Can I get a refund?'});
test('two pre-existing review cases cannot create two refunds for the same order', async () => {
  const agent=makeWorkflow();
  const a=agent.create(makeCase()), b=agent.create(makeCase());
  assert.equal(a.state,'pending_review'); assert.equal(b.state,'pending_review');
  const approve = caseId => Promise.resolve().then(()=>agent.decide({caseId,role:'supervisor',decision:'approve'}).record);
  const results=await Promise.all([approve(a.id),approve(b.id)]);
  assert.deepEqual(results.map(o=>o.state).sort(),['already_processed','simulated_approved']);
  assert.equal(results[0].receipt.id,results[1].receipt.id);
  assert.equal(agent.create(makeCase()).receipt.id,results[0].receipt.id);
  assert.equal(makeWorkflow().create(makeCase()).state,'pending_review');
});
test('denied requests do not consume the refund key', () => {
  const agent=makeWorkflow();
  const a=agent.create(makeCase());
  assert.equal(agent.decide({caseId:a.id,role:'supervisor',decision:'deny'}).record.state,'denied');
  const b=agent.create(makeCase());
  assert.equal(b.state,'pending_review');
  assert.equal(agent.decide({caseId:b.id,role:'supervisor',decision:'approve'}).record.state,'simulated_approved');
});
