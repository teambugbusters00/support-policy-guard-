# Support Policy Guard

An independent portfolio demo: cite an approved policy, escalate stale evidence, and show a human approval step before a **simulated** refund.

## Run locally

Use Node.js 24. From this repository, run `node server.mjs` and visit [http://localhost:8000](http://localhost:8000). Run all tests with `node --test`.

Set `GROQ_API_KEY` securely in your local environment to enable **Try Groq answer**. `GROQ_MODEL` is optional and defaults to `qwen/qwen3.8-27b`. Never put the key in the frontend or commit it. Without a key the three original scenarios still work, and the Groq button reports the policy fallback.

## Deploy as one Render Web Service

- Runtime: Node.js 24
- Build command: `node --test`
- Start command: `node server.mjs`
- Health check: `/healthz`
- Environment: add `GROQ_API_KEY` in the Render Dashboard, not on GitHub

## Scope and safeguards

The backend calls Groq only for a fixed synthetic question. The model selects between pre-approved phrasings; unapproved output falls back to the canonical policy. One upstream attempt per ten minutes per process limits usage. Stale-policy escalation and simulated refund approval do not use the model. There is no payment endpoint, authentication flow, retrieval pipeline, or real customer data. Do not use this prototype as a production authorization layer.
