import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
const indexHtml = await readFile(new URL('index.html', import.meta.url), 'utf8');
const indexScript = indexHtml.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1];
if (!indexScript) throw new Error('Demo module missing');
const scriptHash = createHash('sha256').update(indexScript).digest('base64');
const csp = [
  "default-src 'none'",
  "script-src 'self' 'sha256-" + scriptHash + "' https://cdn.jsdelivr.net",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'"
].join('; ');
import { evaluate, policy, scenarios } from './guard.mjs';

import { makeWorkflow } from './agent.mjs';

const endpoint = 'https://api.groq.com/openai/v1/chat/completions';
const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/guard.mjs', ['guard.mjs', 'text/javascript; charset=utf-8']],
  ['/connector.mjs', ['connector.mjs', 'text/javascript; charset=utf-8']],
]);
const phrases = Object.freeze({
  concise: policy.text,
  friendly: 'Yes, if the item is unused, you have 30 days from delivery to return it.'
});

export function makeServer({ key = process.env.GROQ_API_KEY, model = process.env.GROQ_MODEL || 'qwen/qwen3.8-27b', fetcher = fetch, integrationToken = process.env.GUARD_API_TOKEN } = {}) {
  const workflow = makeWorkflow();
  const integrationWorkflow = makeWorkflow();
  const demoSessions = new Map();
  function getDemoSession(req) {
    const cookie = req.headers.cookie?.match(/(?:^|;\s*)spg_demo=([a-f0-9-]{36})(?:;|$)/i)?.[1];
    const session = cookie && demoSessions.get(cookie);
    if (!session || session.expiresAt <= Date.now()) return null;
    return session;
  }
  function startDemoSession(req, res) {
    const existing = getDemoSession(req);
    if (existing) return existing;
    for (const [id, entry] of demoSessions) {
      if (entry.expiresAt <= Date.now()) demoSessions.delete(id);
    }
    if (demoSessions.size >= 300) demoSessions.delete(demoSessions.keys().next().value);
    const id = randomUUID();
    const session = { csrf: randomUUID(), expiresAt: Date.now() + 900_000, requests: 0, workflow: makeWorkflow({limit:16}) };
    demoSessions.set(id, session);
    res.setHeader('set-cookie', 'spg_demo=' + id + '; Path=/; Max-Age=900; HttpOnly; Secure; SameSite=Strict');
    return session;
  }
  let modelCalls = 0;
  let modelWindowEnd = Date.now() + 600_000;
  const variants = {
    pending_review: 'This demo order meets the return criteria. A supervisor still needs to review the refund.',
    not_eligible: 'The order record does not meet the return criteria. No refund request was created.',
    answered: 'The delivery state shown here comes from the demo order record.',
    escalated: 'This request needs a human reviewer. The agent cannot confirm an outcome from the available evidence.'
  };
  async function explainCase(record, session) {
    const alt = Object.hasOwn(variants, record.state) ? variants[record.state] : record.message;
    const fallback = reason => ({provider:'policy-fallback',reason,text:record.message});
    if (!key) return fallback('not_configured');
    if (Date.now() >= modelWindowEnd) { modelCalls = 0; modelWindowEnd = Date.now() + 600_000; }
    if (modelCalls >= 40 || (session.aiCalls || 0) >= 8) return fallback('demo_limit');
    modelCalls++;
    session.aiCalls = (session.aiCalls || 0) + 1;
    try {
      const r = await fetcher(endpoint,{
        method:'POST',
        headers:{authorization:'Bearer '+key,'content-type':'application/json'},
        body:JSON.stringify({model,temperature:0,max_completion_tokens:24,reasoning_effort:'none',messages:[
          {role:'system',content:'Choose one approved support reply. Return only the label standard or plain. Do not invent a reply.'},
          {role:'user',content:JSON.stringify({state:record.state, queue:record.queue, evidence:record.evidence.map(({id,text})=>({id,text})), approved:{standard:record.message,plain:alt}})}
        ]}),
        signal:AbortSignal.timeout(6000)
      });
      if (!r.ok) return fallback('provider_unavailable');
      const data = await r.json();
      const label = data.choices?.[0]?.message?.content?.trim().toLowerCase();
      if (!['standard','plain'].includes(label)) return fallback('unapproved_output');
      return {provider:'groq',model,text:label==='plain'?alt:record.message};
    } catch { return fallback('provider_unavailable'); }
  }
  let inFlight;
  let cached;
  let nextRequest = 0;
  const fallback = reason => ({ ...evaluate('policy'), provider: 'policy-fallback', reason });
  async function policyAnswer() {
    if (!key) return fallback('not_configured');
    if (cached && Date.now() < nextRequest) return { ...cached, cached: true };
    if (inFlight) return inFlight;
    if (Date.now() < nextRequest) return fallback('provider_unavailable');
    nextRequest = Date.now() + 600_000;
    inFlight = (async () => {
      try {
        const response = await fetcher(endpoint, {
          method: 'POST',
          headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
          body: JSON.stringify({
            model,
            messages: [
              { role: 'system', content: 'Select the clearest approved answer. Output only its label: concise or friendly.' },
              { role: 'user', content: JSON.stringify({ question: scenarios.policy.prompt, approvedAnswers: phrases }) }
            ],
            temperature: 0,
            max_completion_tokens: 32,
            reasoning_effort: 'none'
          }),
          signal: AbortSignal.timeout(6000)
        });
        if (!response.ok) return fallback('provider_unavailable');
        const payload = await response.json();
        const label = payload.choices?.[0]?.message?.content?.trim().toLowerCase();
        if (!Object.hasOwn(phrases, label)) return fallback('unapproved_output');
        cached = { ...evaluate('policy'), text: phrases[label], provider: 'groq', model };
        return cached;
      } catch {
        return fallback('provider_unavailable');
      } finally {
        inFlight = undefined;
      }
    })();
    return inFlight;
  }

  // Bound per-process work without pretending to provide distributed rate limits.
  let active = 0;
  const WINDOW_MS = 60_000;
  let windowEnds = Date.now() + WINDOW_MS;
  let requests = 0;
  return http.createServer({ requestTimeout: 10000, headersTimeout: 5000 }, async (req, res) => {
    const send = (status, body, type = 'application/json; charset=utf-8') => {
      res.writeHead(status, { 'content-type': type, 'x-content-type-options': 'nosniff', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'content-security-policy': csp });
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    const json = (status, data) => send(status, JSON.stringify(data));
    const path = req.url?.split('?')[0];
    const demo = ['/demo/cases', '/demo/decisions', '/demo/policy-answer'].includes(path);
    if ((path?.startsWith('/api/') || demo) && req.method === 'POST') {
      if (Date.now() >= windowEnds) { windowEnds = Date.now() + WINDOW_MS; requests = 0; }
      if (active >= 16 || requests >= 120) {
        res.setHeader('retry-after', String(Math.max(1, Math.ceil((windowEnds - Date.now()) / 1000))));
        return json(429, { error: 'Demo capacity reached. Try again shortly.' });
      }
      active++;
      requests++;
      let counted = true;
      const release = () => { if (counted) { counted = false; active--; } };
      res.once('finish', release);
      res.once('close', release);
    }
    let demoSession;
    if (demo) {
      demoSession = getDemoSession(req);
      if (!demoSession || demoSession.csrf !== req.headers['x-demo-csrf'] || req.headers['sec-fetch-site'] === 'cross-site') {
        return json(401, { error: 'Demo session missing or expired. Reload the page.' });
      }
      if (++demoSession.requests > 30) return json(429, { error: 'Demo session limit reached.' });
    }
    if (['/api/integration/cases', '/api/cases', '/api/decisions', '/api/policy-answer'].includes(path)) {
      if (!integrationToken) return json(401, { error: 'Unauthorized' });
      const got = Buffer.from(req.headers.authorization || '');
      const expected = Buffer.from('Bearer ' + integrationToken);
      if (got.length !== expected.length || !timingSafeEqual(got, expected)) return json(401, { error: 'Unauthorized' });
    }
    if (['/api/cases', '/api/decisions', '/api/integration/cases', '/demo/cases', '/demo/decisions'].includes(path) && req.method === 'POST') {
      if (req.headers['sec-fetch-site'] === 'cross-site') return json(403, { error: 'Use the same-origin demo.' });
      if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) return json(415, { error: 'Expected JSON.' });
      if (Number(req.headers['content-length'] || 0) > 2048) return json(413, { error: 'Request too large.' });
      let size = 0;
      const chunks = [];
      try {
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 2048) { json(413, { error: 'Request too large.' }); return; }
          chunks.push(chunk);
        }
        const input = JSON.parse(Buffer.concat(chunks).toString());
        if (['/api/cases','/api/integration/cases','/demo/cases'].includes(path)) {
          if (!input || typeof input !== 'object' || Array.isArray(input) ||
              Object.keys(input).some(k => k !== 'orderId' && k !== 'question')) return json(400, { error: 'Expected orderId and question only.' });
          if (typeof input.orderId === 'string') {
            input.orderId = input.orderId.trim().toUpperCase();
            if (/^\d{3}$/.test(input.orderId)) input.orderId = 'A-' + input.orderId;
          }
          const record = (demoSession?.workflow ?? (path === '/api/integration/cases' ? integrationWorkflow : workflow)).create(input);
          if (!record) return json(400, { error: 'Enter a valid demo order ID and a question of up to 500 characters.' });
          if (path === '/demo/cases') {
            const ai = await explainCase(record,demoSession);
            return json(201,{...record, ai});
          }
          return json(201,record);
        }
        const result = (demoSession?.workflow ?? workflow).decide(input);
        return json(result.status, result.record ?? { error: 'No review decision accepted. Check role and case status.' });
      } catch {
        return json(400, { error: 'Invalid request.' });
      }
    }
    if (path === '/healthz' && req.method === 'GET') return json(200, { ok: true });
    if (['/api/policy-answer','/demo/policy-answer'].includes(path) && req.method === 'POST') {
      // This endpoint accepts no input and sends only synthetic fixtures to Groq.
      if (req.headers['transfer-encoding'] || Number(req.headers['content-length'] || 0) !== 0) {
        return json(400, { error: 'This endpoint does not accept a body.' });
      }
      return json(200, await policyAnswer());
    }
    const asset = assets.get(path);
    if (!asset || !['GET', 'HEAD'].includes(req.method)) return json(404, { error: 'Not found' });
    try {
      if (path === '/connector.mjs') res.setHeader('content-disposition', 'attachment; filename="support-guard-connector.mjs"');
      return send(200, path === '/' ? indexHtml.replace('DEMO_CSRF_PLACEHOLDER', startDemoSession(req, res).csrf) : await readFile(new URL(asset[0], import.meta.url)), asset[1]);
    } catch {
      return json(500, { error: 'Static asset unavailable.' });
    }
  });
}

if (import.meta.main) {
  makeServer().listen(Number(process.env.PORT || 8000), '0.0.0.0', () => {
    console.log('Support Policy Guard listening');
  });
}
