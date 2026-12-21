import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { evaluate, policy, scenarios } from './guard.mjs';

import { makeWorkflow } from './agent.mjs';

const endpoint = 'https://api.groq.com/openai/v1/chat/completions';
const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/guard.mjs', ['guard.mjs', 'text/javascript; charset=utf-8']],
]);
const phrases = Object.freeze({
  concise: policy.text,
  friendly: 'Yes, if the item is unused, you have 30 days from delivery to return it.'
});

export function makeServer({ key = process.env.GROQ_API_KEY, model = process.env.GROQ_MODEL || 'qwen/qwen3.8-27b', fetcher = fetch } = {}) {
  const workflow = makeWorkflow();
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

  return http.createServer(async (req, res) => {
    const send = (status, body, type = 'application/json; charset=utf-8') => {
      res.writeHead(status, { 'content-type': type, 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' });
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    const json = (status, data) => send(status, JSON.stringify(data));
    const path = req.url?.split('?')[0];
    if (['/api/cases', '/api/decisions'].includes(path) && req.method === 'POST') {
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
        if (path === '/api/cases') {
          const record = workflow.create(input);
          return record ? json(201, record) : json(400, { error: 'Enter a valid demo order ID and a question of up to 500 characters.' });
        }
        const result = workflow.decide(input);
        return json(result.status, result.record ?? { error: 'No review decision accepted. Check role and case status.' });
      } catch {
        return json(400, { error: 'Invalid request.' });
      }
    }
    if (path === '/healthz' && req.method === 'GET') return json(200, { ok: true });
    if (path === '/api/policy-answer' && req.method === 'POST') {
      // This endpoint accepts no input and sends only synthetic fixtures to Groq.
      if (req.headers['transfer-encoding'] || Number(req.headers['content-length'] || 0) !== 0) {
        return json(400, { error: 'This endpoint does not accept a body.' });
      }
      return json(200, await policyAnswer());
    }
    const asset = assets.get(path);
    if (!asset || !['GET', 'HEAD'].includes(req.method)) return json(404, { error: 'Not found' });
    try {
      return send(200, await readFile(new URL(asset[0], import.meta.url)), asset[1]);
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
