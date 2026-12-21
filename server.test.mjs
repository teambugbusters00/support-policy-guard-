import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { makeServer } from './server.mjs';

async function listen(t, options) {
  const server = makeServer({integrationToken:'test-default',...options});
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port;
}
const auth = token => ({authorization:'Bearer ' + (token || 'test-default')});
const run = url => fetch(url + '/api/policy-answer', { method: 'POST', headers:auth() }).then(r => r.json());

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
  const bad = await fetch(url + '/api/policy-answer', { method: 'POST', headers:auth(), body: 'client data' });
  assert.equal(bad.status, 400);
  assert.equal((await run(url)).reason, 'unapproved_output');
  assert.equal((await fetch(url + '/api/refund', {method:'POST'})).status, 404);
});

test('workbench routes late shipping, missing data, and an ineligible refund', async t => {
  const url = await listen(t,{key:''});
  async function runCase(orderId, question) {
    const r = await fetch(url + '/api/cases',{method:'POST',headers:{'content-type':'application/json',...auth()},body:JSON.stringify({orderId,question})});
    assert.equal(r.status,201);
    return r.json();
  }
  const late = await runCase('A-309','My delivery is late');
  assert.equal(late.queue,'Shipping team');
  assert.equal(late.evidence[0].id,'SHIPPING-002');
  const missing = await runCase('A-999','Track my package');
  assert.equal(missing.queue,'Support triage');
  assert.deepEqual(missing.evidence,[]);
  assert.equal((await runCase('A-205','I need a refund')).state,'not_eligible');
});
test('workbench applies reviewer decisions once to the intended synthetic case', async t => {
  const url = await listen(t,{key:''});
  const post = (route,body) => fetch(url + route,{method:'POST',headers:{'content-type':'application/json',...auth()},body:JSON.stringify(body)});
  const {id,state} = await (await post('/api/cases',{orderId:'A-104',question:'Can I return this item?'})).json();
  assert.equal(state,'pending_review');
  assert.equal((await post('/api/decisions',{caseId:id,role:'agent',decision:'approve'})).status,403);
  const reviewed = await (await post('/api/decisions',{caseId:id,role:'supervisor',decision:'approve'})).json();
  assert.equal(reviewed.state,'simulated_approved');
  assert.equal(reviewed.trace.at(-1).step,'Refund ledger');
  const repeated=await (await post('/api/decisions',{caseId:id,role:'supervisor',decision:'approve'})).json();
  assert.equal(repeated.state,'already_processed');
  assert.equal(repeated.receipt.id,reviewed.receipt.id);
  const second = await (await post('/api/cases',{orderId:'A-104',question:'Can I return this item?'})).json();
  assert.equal(second.state,'already_processed');
  assert.equal(second.receipt.id,reviewed.receipt.id);
});

test('downloadable connector uses a separate server-only bearer token', async t => {
  const { createSupportGuard } = await import('./connector.mjs');
  const url = await listen(t, { key:'', integrationToken:'local-fixture-token' });
  const download = await fetch(url + '/connector.mjs');
  assert.equal(download.status, 200);
  assert.match(download.headers.get('content-disposition'), /attachment/);
  const input = {orderId:'A-104',question:'I need a refund'};
  await assert.rejects(createSupportGuard({baseUrl:url,token:'wrong'}).evaluate(input), /401/);
  const result = await createSupportGuard({baseUrl:url,token:'local-fixture-token'}).evaluate(input);
  assert.equal(result.state,'pending_review');
  assert.equal(result.evidence[0].id,'RETURNS-003');
  assert.equal((await fetch(url + '/api/cases',{method:'POST',headers:{'content-type':'application/json',...auth('local-fixture-token')},body:JSON.stringify(input)})).status,201);
});

test('load protection bounds requests and replies with Retry-After', async t => {
  const url = await listen(t, {key:''});
  for (let i=0; i<120; i++) {
    const r=await fetch(url+'/api/policy-answer',{method:'POST',headers:auth()});
    assert.equal(r.status,200);
    await r.arrayBuffer();
  }
  const limited=await fetch(url+'/api/policy-answer',{method:'POST',headers:auth()});
  assert.equal(limited.status,429);
  assert.ok(Number(limited.headers.get('retry-after'))>0);
  assert.equal((await fetch(url+'/healthz')).status,200);
});

test('keeps integration cases outside the public reviewer sandbox and protects the page', async t => {
  const { createSupportGuard } = await import('./connector.mjs');
  const url = await listen(t, {key:'', integrationToken:'test-key'});
  const post = (route, body) => fetch(url + route, {method:'POST',headers:{'content-type':'application/json',...auth('test-key')},body:JSON.stringify(body)});
  const isolated = await createSupportGuard({baseUrl:url,token:'test-key'}).evaluate({orderId:'A-104',question:'Refund please'});
  assert.equal((await post('/api/decisions',{caseId:isolated.id,role:'supervisor',decision:'approve'})).status,404);
  assert.equal((await post('/api/cases',{orderId:'A-104',question:'Refund please',role:'supervisor'})).status,400);
  const page = await fetch(url);
  assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.match(page.headers.get('content-security-policy'), /script-src 'self' 'sha256-[A-Za-z0-9+/]+=+'/);
  assert.equal(page.headers.get('referrer-policy'),'no-referrer');
  const {createHash} = await import('node:crypto');
  const script = (await page.text()).match(/<script type="module">([\s\S]*?)<\/script>/)[1];
  assert.ok(page.headers.get('content-security-policy').includes(createHash('sha256').update(script).digest('base64')));
});

test('unauthenticated callers cannot access any business API route', async t => {
  const url = await listen(t,{key:''});
  for (const path of ['/api/cases','/api/integration/cases','/api/decisions','/api/policy-answer']) {
    assert.equal((await fetch(url + path,{method:'POST'})).status,401);
    assert.equal((await fetch(url + path,{method:'POST',headers:auth('wrong')})).status,401);
  }
  assert.equal((await fetch(url+'/healthz')).status,200);
  assert.equal((await fetch(url+'/agent.mjs')).status,404);
});
test('API is locked even when the server token has not been configured', async t => {
  const url = await listen(t,{key:'',integrationToken:''});
  assert.equal((await fetch(url+'/api/policy-answer',{method:'POST',headers:auth()})).status,401);
});

test('a recruiter session exercises the live backend without an integration token', async t => {
  const url=await listen(t,{key:'',integrationToken:''});
  const page=await fetch(url);
  const body=await page.text();
  const cookie=page.headers.get('set-cookie').split(';')[0];
  const csrf=body.match(/name="demo-csrf" content="([^"]+)"/)[1];
  const send=(route,input,headers={}) => fetch(url+route,{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(input)});
  const payload={orderId:'A-104',question:'Can I get a refund?'};
  assert.equal((await send('/demo/cases',payload)).status,401);
  assert.equal((await send('/demo/cases',payload,{cookie})).status,401);
  const session={cookie,'x-demo-csrf':csrf};
  const result=await (await send('/demo/cases',payload,session)).json();
  assert.equal(result.state,'pending_review');
  const approved=await (await send('/demo/decisions',{caseId:result.id,role:'supervisor',decision:'approve'},session)).json();
  assert.equal(approved.state,'simulated_approved');
  assert.equal((await send('/api/integration/cases',payload,session)).status,401);
  const model=await (await fetch(url+'/demo/policy-answer',{method:'POST',headers:session})).json();
  assert.equal(model.provider,'policy-fallback');
});


test('Qwen assesses synthetic eligibility and the backend rejects a false approval', async t => {
  let calls=0;
  const url=await listen(t,{key:'mock',fetcher:async (_url,req)=>{
    calls++;
    const sent=JSON.parse(req.body);
    assert.equal(sent.model,'qwen/qwen3.8-27b');
    assert.doesNotMatch(sent.messages[1].content,/PRIVATE-SENTINEL|A-104|A-108|A-205/);
    const facts=JSON.parse(sent.messages[1].content);
    assert.equal(facts.intent,'refund');
    assert.equal(facts.order?.daysSinceDelivery, [12,43,undefined][calls-1]);
    const proposal = calls===1 ? {state:'pending_review',policyId:'RETURNS-003'}
      : calls===2 ? {state:'pending_review',policyId:'RETURNS-003'} : {state:'escalated',policyId:null};
    return Response.json({choices:[{message:{content:JSON.stringify(proposal)}}]});
  }});
  const page=await fetch(url);
  const csrf=(await page.text()).match(/name="demo-csrf" content="([^"]+)"/)[1];
  const cookie=page.headers.get('set-cookie').split(';')[0];
  const run=async orderId=>(await fetch(url+'/demo/cases',{method:'POST',headers:{cookie,'x-demo-csrf':csrf,'content-type':'application/json'},body:JSON.stringify({orderId,question:'refund PRIVATE-SENTINEL'})})).json();
  const found=await run('104');
  assert.equal(found.orderId,'A-104');
  assert.equal(found.state,'pending_review');
  assert.ok(['routine','review','unsure'].includes(found.detection.label));
  assert.equal(found.ai.verified,true);
  assert.equal(found.trace.at(-1).step,'Qwen assessment');
  const expired=await run('205');
  assert.equal(expired.state,'not_eligible');
  assert.equal(expired.ai.reason,'policy_mismatch');
  assert.equal(expired.ai.proposedState,'pending_review');
  const missing=await run('108');
  assert.equal(missing.orderId,'A-108');
  assert.equal(missing.state,'escalated');
  assert.deepEqual(missing.evidence,[]);
  assert.equal(missing.ai.verified,true);
  assert.equal(calls,3);
});

test('stale demo credentials can renew without unlocking protected API', async t => {
  const url=await listen(t,{key:'',integrationToken:''});
  const post=(path,headers)=>fetch(url+path,{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify({orderId:'A-104',question:'Refund please'})});
  assert.equal((await post('/demo/cases',{'x-demo-csrf':'old'})).status,401);
  const renewed=await fetch(url+'/demo/session');
  assert.equal(renewed.status,200);
  const auth={cookie:renewed.headers.get('set-cookie').split(';')[0],'x-demo-csrf':(await renewed.json()).csrf};
  assert.equal((await post('/demo/cases',auth)).status,201);
  assert.equal((await post('/api/integration/cases',auth)).status,401);
  assert.equal((await fetch(url+'/demo/session',{headers:{'sec-fetch-site':'cross-site'}})).status,403);
});
