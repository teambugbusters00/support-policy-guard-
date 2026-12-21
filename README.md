# Support Policy Guard

An independent portfolio demo: cite an approved policy, escalate stale evidence, and show a human approval step before a **simulated** refund.

## Run locally

Use Node.js 24. From this repository, run `node server.mjs` and visit [http://localhost:8000](http://localhost:8000). Run all tests with `node --test`.

Set `GROQ_API_KEY` and `GUARD_API_TOKEN` securely in your server environment to enable authenticated `POST /api/policy-answer`. `GROQ_MODEL` is optional and defaults to `qwen/qwen3.8-27b`. Never put the key in the frontend or commit it. Without a Groq key the authenticated answer endpoint uses the policy fallback. The public browser sandbox calls the live server with a short-lived anonymous session, without storing a private key in the browser.

## Deploy as one Render Web Service

- Runtime: Node.js 24
- Build command: `node --test`
- Start command: `node server.mjs`
- Health check: `/healthz`
- Environment: add `GROQ_API_KEY` in the Render Dashboard, not on GitHub

## Scope and safeguards

The backend calls Groq only for a fixed synthetic question. The model selects between pre-approved phrasings; unapproved output falls back to the canonical policy. One upstream attempt per ten minutes per process limits usage. Stale-policy escalation and simulated refund approval do not use the model. There is no payment endpoint, authentication flow, retrieval pipeline, or real customer data. Do not use this prototype as a production authorization layer.

## Agent workbench

Try A-104 for a refund held for supervisor approval, A-205 for a return outside the window, A-309 for a late delivery routed to shipping, and A-999 to see the missing-data handoff. The trace shows intake, synthetic lookup, routing, versioned evidence and disposition. Choose the simulated supervisor role to approve or deny once.

This independent prototype demonstrates customer problems described in JnanamAI's public materials, not bugs in or access to their product:

| Public theme | What the prototype demonstrates |
| --- | --- |
| [Grounded enterprise chatbots](https://www.jnanam.ai/enterprise-chatbots) | Versioned synthetic policies, citations, missing-context escalation. |
| [Intelligent workflow automation](https://www.jnanam.ai/workflow-automation) | Shipping and refund handoffs, supervisor decision, audit trail. |
| [Enterprise integrations](https://www.jnanam.ai/enterprise-integrations) | Synthetic order lookup behind a local integration boundary. |

The workbench routing is deterministic; the separately labeled Groq button is model-assisted. There is no genuine user authentication or external ticketing. Review roles and queues are simulated. Case state is in memory (bounded to 400 cases) and resets after process restart. Requests are not forwarded to Groq.

## Connect a chatbot backend

Download [the Node.js connector](connector.mjs) or use `POST /api/integration/cases` with JSON containing `orderId` and `question`. Set `GUARD_API_TOKEN` on the Guard server and the same value as `SUPPORT_GUARD_TOKEN` on your chatbot server. The connector is server-side only. This API evaluates a case, not a real refund. The browser sandbox accesses separate synthetic demo endpoints using a short-lived anonymous session and an anti-CSRF value. The integration API and server-side case, decision, and model endpoints require a Bearer token. Anonymous sessions are not logins or automation-proof; a client can obtain one by visiting the public demo. Each demo session has isolated synthetic case state and an upper request limit. Bare requests without session or token credentials are rejected. A valid token can still be used by a server or an authorized CLI client; we do not rely on the User-Agent header.

```mermaid
flowchart TD
  P["Recruiter browser"] -->|"Short-lived session + CSRF check"| B
  A["Chatbot backend: API client"] -->|"HTTPS + Bearer token"| B["Guard: token check, schema, rate and concurrency limits"]
  B --> C["Deterministic rules: synthetic order lookup + versioned policy"]
  C --> D{"Workflow state machine"}
  D -->|"Supported"| E["Reply with policy citation"]
  D -->|"Missing data / overdue"| F["Escalation / handoff routing"]
  D -->|"Eligible refund"| G["Human-in-the-loop: wait for demo supervisor"]
  G --> H["One-time simulated decision + audit trace"]
  H --> I["Now: bounded in-memory case store"]
  B --> J["Qwen: structured assessment, guard cross-check and deadline"]
  J -->|"Failure or invalid output"| E
  I -.-> K["Scale next: shared database + atomic review transition"]
  B -.-> L["Scale next: distributed rate limits + multiple stateless instances"]
  F -.-> M["Scale next: durable queue + retry / idempotency keys"]
```

### Scaling boundaries

This free demo runs on a single instance. It bounds request size, request duration, concurrent API work and requests per minute; the optional model call has a deadline, one in-flight call, a cache and deterministic fallback. In-memory records are intentionally bounded and are not durable. Before horizontal scaling, move cases and the audit trail to a shared database, use atomic conditional updates for review, and use a shared rate limiter. Real handoffs need an authenticated reviewer, an idempotent action sink, and a durable queue. The diagram marks these as future changes, not deployed components.

### Security boundaries

The browser sandbox cannot modify cases created by a token-authenticated integration. The backend serves only allowlisted assets, validates the accepted case fields and bounds requests. The page uses CSP with a hash for its own inline script, a restricted Mermaid CDN entry and no framing. Tokens and Groq keys are not sent to the browser. The optional model only receives a hardcoded synthetic question and can select allowed reply labels; other output never becomes an answer. These protections do not turn the demo supervisor switch into production authentication.

The quick-fill buttons only populate inputs; **Run support case** calls Render and shows the HTTP status, response time and case ID. Valid example orders: A-104, A-205 and A-309. A typed ID like 108 becomes A-108 and escalates if missing. Each run asks Qwen to propose the outcome and policy citation from synthetic order facts and approved policies. Qwen does not receive raw input or the order ID. The backend independently derives and validates the result; disagreements, invalid output and provider errors visibly fall back to the backend decision. Qwen cannot bypass supervisor approval or issue a refund.

## Trained review detector

The Node backend fits an L2-regularized logistic classifier on training-only TF-IDF features (word unigrams, bigrams, trigrams and character trigrams). This is supervised text classification, not recommendation filtering. The detector is English-only and advisory; it cannot approve, deny, or execute a refund. Intermediate scores abstain and are not calibrated probabilities. Run `node detector.mjs` to reproduce the held-out results.

### Dataset and attribution

[`dataset.json`](dataset.json) contains **160 training examples (120 Bitext + 40 project-written) and 40 Bitext testing examples**. The public examples come from [Bitext Customer Support LLM Chatbot Training Dataset](https://huggingface.co/datasets/bitext/Bitext-customer-support-llm-chatbot-training-dataset), © Bitext Innovations, 2023, revision `430d1a89bd93bd1fa23c16f29dd53e73f0087443`; distributed under the [Community Data License Agreement – Sharing – Version 1.0](https://raw.githubusercontent.com/bitext/customer-support-llm-chatbot-training-dataset/main/LICENSE.txt). This modified subset keeps selected input instructions only, omits the original responses, replaces template placeholders with a generic reference, removes exact normalized duplicates, and maps `get_refund` to review and `track_refund`, `check_refund_policy`, and `track_order` to routine. Those are advisory intent labels, not outcomes or refund permissions.

The two held-out source style-flag combinations never enter training. On that 40-item test set: 35 correct, one false positive and four abstentions. This tests an unseen subset of wording styles, not production accuracy or total paraphrase independence. Keep the included project-written `training-seeds.json` next to the import script, download the original CSV from the pinned revision above, and run `python3 prepare-bitext.py path/to/file.csv > dataset.json` to recreate the subset.

### Duplicate refund demo

Run A-104 twice in the same browser session. Approve the first eligible case as the demo supervisor. A new case for that order, or a retry of the approval, returns **Already processed** and the original simulated receipt. Concurrent approvals on different eligible cases are guarded by a synchronous check-and-insert in the in-memory ledger. This is one simulated refund per order per demo session, not a universal rule for refunds. In production, use a durable unique constraint keyed by the actual refund operation, an atomic transaction or outbox, and the payment provider’s idempotency key. No funds move in this app.
