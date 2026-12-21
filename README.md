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
    subgraph OFF["1. Offline training · full Bitext dataset"]
      direction LR
      DATA["26,872 instructions · 27 source intents"] --> SPLIT["Split by normalized text"]
      SPLIT --> TRAIN["21,619 train · hashed TF-IDF + Linear SVM"]
      SPLIT --> TEST["5,253 held out · evaluate only"]
      TRAIN --> MODEL["Deploy trained weights · no training on Render"]
      MODEL --> TEST
    end
    subgraph LIVE["2. Live request · Render backend"]
      direction TB
      WEB["Recruiter · short-lived demo session"] --> API["Guard API · schema and rate limits"]
      APP["Chatbot backend · private bearer token"] --> API
      API --> FACTS["Synthetic order lookup + versioned policy"]
      MODEL --> SIGNAL["Advisory SVM review flag"]
      API -->|"Demo request text stays local"| SIGNAL
      FACTS -->|"Synthetic facts only"| QWEN["Qwen via Groq · proposed state + citation"]
      FACTS --> RULE["Independent deterministic policy decision"]
      QWEN --> RULE
      SIGNAL -.-> TRACE["Decision timeline · explain outcome"]
      RULE -->|"Unsupported or mismatch"| FALL["Safe outcome · escalate or use policy fallback"]
      RULE -->|"Supported information"| REPLY["Reply with policy source"]
      RULE -->|"Eligible refund"| WAIT["Wait for simulated supervisor"]
    end
    subgraph ACTION["3. Simulated action · no real payment"]
      WAIT -->|"Approve"| LEDGER{"Order already has a receipt?"}
      WAIT -->|"Deny"| DENIED["No refund"]
      LEDGER -->|"No"| ONCE["Write one simulated receipt"]
      LEDGER -->|"Yes or retry"| DUP["Already processed · reuse original receipt"]
    end
    FALL --> TRACE
    REPLY --> TRACE
    DENIED --> TRACE
    ONCE --> TRACE
    DUP --> TRACE
    classDef offline fill:#e8ece3,stroke:#65806d,color:#182b20;
    classDef decision fill:#f4dfad,stroke:#80652e,color:#332818;
    classDef done fill:#dbebde,stroke:#52785d,color:#1b3323;
    class DATA,SPLIT,TRAIN,TEST,MODEL offline;
    class RULE,WAIT,LEDGER decision;
    class ONCE,DUP,TRACE done;
```

### Scaling boundaries

This free demo runs on a single instance. It bounds request size, request duration, concurrent API work and requests per minute; the optional model call has a deadline, one in-flight call, a cache and deterministic fallback. In-memory records are intentionally bounded and are not durable. Before horizontal scaling, move cases and the audit trail to a shared database, use atomic conditional updates for review, and use a shared rate limiter. Real handoffs need an authenticated reviewer, an idempotent action sink, and a durable queue. The diagram marks these as future changes, not deployed components.

### Security boundaries

The browser sandbox cannot modify cases created by a token-authenticated integration. The backend serves only allowlisted assets, validates the accepted case fields and bounds requests. The page uses CSP with a hash for its own inline script, a restricted Mermaid CDN entry and no framing. Tokens and Groq keys are not sent to the browser. The optional model only receives a hardcoded synthetic question and can select allowed reply labels; other output never becomes an answer. These protections do not turn the demo supervisor switch into production authentication.

The quick-fill buttons only populate inputs; **Run support case** calls Render and shows the HTTP status, response time and case ID. Valid example orders: A-104, A-205 and A-309. A typed ID like 108 becomes A-108 and escalates if missing. Each run asks Qwen to propose the outcome and policy citation from synthetic order facts and approved policies. Qwen does not receive raw input or the order ID. The backend independently derives and validates the result; disagreements, invalid output and provider errors visibly fall back to the backend decision. Qwen cannot bypass supervisor approval or issue a refund.

## Trained review detector

The detector uses hashed TF-IDF features (word 1–3 grams and character trigrams) and a one-vs-rest **linear SVM** trained offline with hinge-loss updates. It is advisory, not a refund authorization rule. The model abstains near the decision boundary; `reviewMargin` is not a probability. Out-of-scope intents produce no review classification.

### Dataset and reproducibility

All 26,872 rows and 27 source intents from the [Bitext Customer Support dataset](https://huggingface.co/datasets/bitext/Bitext-customer-support-llm-chatbot-training-dataset) enter the experiment. No small sample is taken. Train and test are separated by a deterministic hash of normalized instruction text; identical normalized instructions stay in the same split. Only the training split contributes to weights and IDF. The held-out metrics are stored with the model. This is dataset evaluation, not evidence of production accuracy or independence from all near-paraphrases.

`get_refund` maps to advisory review; tracking, delivery information and refund-policy questions map to routine; all other intents map to out of scope. Only instructions and intent labels enter training, not the source replies. The full CSV is not bundled in the app; Render loads the compact trained model.

Source: © Bitext Innovations, 2023; revision `430d1a89bd93bd1fa23c16f29dd53e73f0087443`; [Community Data License Agreement – Sharing – Version 1.0](https://raw.githubusercontent.com/bitext/customer-support-llm-chatbot-training-dataset/main/LICENSE.txt). Download the [pinned source CSV](https://huggingface.co/datasets/bitext/Bitext-customer-support-llm-chatbot-training-dataset/resolve/430d1a89bd93bd1fa23c16f29dd53e73f0087443/Bitext_Sample_Customer_Support_Training_Dataset_27K_responses-v11.csv), then run:

```sh
python3 prepare-full-bitext.py bitext.csv > bitext-instructions.jsonl
node train-svm.mjs bitext-instructions.jsonl
node --test
```

### Duplicate refund demo

Run A-104 twice in the same browser session. Approve the first eligible case as the demo supervisor. A new case for that order, or a retry of the approval, returns **Already processed** and the original simulated receipt. Concurrent approvals on different eligible cases are guarded by a synchronous check-and-insert in the in-memory ledger. This is one simulated refund per order per demo session, not a universal rule for refunds. In production, use a durable unique constraint keyed by the actual refund operation, an atomic transaction or outbox, and the payment provider’s idempotency key. No funds move in this app.

The older `prepare-bitext.py` and `training-seeds.json` are from the 200-example prototype and are not used by the current model or deployment.
