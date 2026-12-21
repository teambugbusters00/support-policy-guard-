# Support Policy Guard

An independent portfolio demo of a decision layer for support bots: cite an approved policy, escalate when evidence is stale or missing, and require a human decision for sensitive actions.

## Try it locally

From the repository folder, run `python3 -m http.server 8000` and open [http://localhost:8000](http://localhost:8000). The demo needs no package install, account, or API key. Use a local server rather than opening the HTML file directly because it imports a JavaScript module.

| Scenario | Expected behavior |
| --- | --- |
| Policy question | Returns the approved 30-day policy with a citation. |
| Outdated policy | Escalates instead of answering from superseded material. |
| Refund request | Waits for approval; clicking approve records only a simulation. |

Run the three decision-rule tests with Node.js 22+: `node --test guard.test.mjs`.

## Scope

This is a deterministic prototype with synthetic cases, not an LLM or a production authorization layer. It uses a fixed mapping from scenarios to source IDs; it does not perform retrieval or verify the accuracy of generated claims. The browser approval button demonstrates the interaction only; it does not authenticate a reviewer or perform any external action. A production version would validate the active policy and enforce authenticated approvals and audit logging on the server.
