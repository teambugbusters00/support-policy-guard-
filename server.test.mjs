import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { makeServer } from './server.mjs';

async function listen(t, options) {
  const server = makeServer(options);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port;
}
const run = url => fetch(url + '/api/policy-answer', { method: 'POST' }).then(r => r.json());

test('serves the frontend and returns the approved policy with no key', async t => {
  const url = await listen(t, { key: '' });
  assert.match(await (await fetch(url)).text(), /Support Policy Guard/);
  assert.equal((await fetch(url + '/healthz')).status, 200);
  assert.equal((await fetch(url + '/guard.mjs')).status, 200);
  assert.equal((await run(url)).reason, 'not_configured');
});
test('uses Groq model server-side and caches an allowed selection', async t => {
  let calls = 0;
  const url = await listen(t, { key: 'synthetic-test-key', fetcher: async (upstream, request) => {
    calls++;
    assert.equal(upstream, 'https://api.groq.com/openai/v1/chat/completions');
    assert.equal(JSON.parse(request.body).model, 'qwen/qwen3.8-27b');
    return Response.json({ choices: [{message:{content:'friendly'}}] });
  }});
  const first = await run(url);
  assert.equal(first.provider, 'groq');
  assert.match(first.text, /30 days/);
  assert.equal(first.source.id, 'RETURNS-003');
  assert.equal((await run(url)).cached, true);
  assert.equal(calls, 1);
});
test('rejects unapproved model output and accepts no client payload', async t => {
  const url = await listen(t, { key: 'synthetic-test-key', fetcher: async () =>
    Response.json({ choices: [{message:{content:'Refund approved without checks'}}] }) });
  const bad = await fetch(url + '/api/policy-answer', { method: 'POST', body: 'client data' });
  assert.equal(bad.status, 400);
  assert.equal((await run(url)).reason, 'unapproved_output');
  assert.equal((await fetch(url + '/api/refund', {method:'POST'})).status, 404);
});
