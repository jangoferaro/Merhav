# 7D.17-N7: professional audit of every agent row (94 = 31 team roles x he/it + 32 template roles)

Built by `docs/agents-audit/7d17/N7/build_audit.py` from `runtime-dump.json` (measured on the current code by
`server/agents7d14/agentsDump.test.ts`: the tools really offered to each agent on the owner path, a customer channel
and its routine, no model, no network) and from reading the code paths named in each row. Local only, no paid call.

**Verdict** is about the CODE (can the promised core action be carried out end to end through the real product
path?), never about a real model's quality:
- **CAN**: wired end to end; proven with a scripted model (SIM) or more.
- **PARTIAL**: works only on some paths or with some data, or an input the promise needs does not exist.
- **CANNOT**: the core promised action has no path at all.
No row is CANNOT: every role can produce its core output on at least one real path. The PARTIAL rows say where it
stops. Real-model evidence stays as in `docs/agents-audit/7d16/pilot/COVERAGE.md` (6 REAL rows, he only + designer it).

{{COUNTS}}

## What every row shares (not repeated in the table)

- **Info received** (measured for all 94): business profile and description, the owner's standing preferences,
  the agent's own instructions and rules, the team's shared rules, the channel note and the date. The business brain
  only for agents with `knowledge` (missing for followup, analyst and suppliers: the column says "NO business brain"). Customer channels add the verified WhatsApp customer's history.
- **Memory / learning**: no agent has a memory of its own. Owner preferences saved by the owner-facing agent (CEO, or
  a template manager in a template-only business) reach every agent. A delegated task starts with an empty history
  (each delegation is a fresh turn); a direct chat keeps its conversation. Nothing learns from outcomes (except the
  designer's owner-reason notes, studio K2).
- **Collaboration**: CEO -> 4 heads -> their specialists (`delegate_task`, depth 2, at most 6 hand-offs per request);
  peers only among designer/creative/copywriter/brand/social (`ask_teammate`, 2 per task). Template roles join
  customer service under the service head (cxo) when the team exists, else they report to the template manager.
- **Approval**: every message to a customer goes to the outbox under the owner's approval settings; owner decisions
  (send/discard waiting messages, publish review replies, approve pieces, receipts, broadcasts, payment corrections)
  only with the owner in the conversation and never in a routine; bookings per the owner's bookings setting.
- **Verification / failure**: tools return server-written state (ids, outbox state, refusals). Every failed or refused
  action is recorded (`server/actionResults.ts`) and travels up the delegation chain; the owner's own turn gets a
  plain notice of what did not fully work. **The 7B guard** (`guardAfterOutsideText`, agents.ts): once a turn (or any
  agent in its delegation chain) read text written by outsiders (public-form or chat records, service cases,
  appointments, e-mails, web pages), every acting tool in that request answers "Not done" until the owner's next
  message. This is a security protection and is kept; it is the single most common reason a row is PARTIAL.
- **Plan gate**: Starter keeps 8 agents active (landing says so); pausing over the allowance is a default-off owner
  decision (`productDecisions.ts`). A paused agent takes no task. Pro/Business/trial: all 31.

## Payments decision (owner, 7D.17; owned by track N10, findings only here)

- Core payment roles: **collections** (he/it) and the 6 `PAYMENT_TEMPLATE_ROLES` (he freelancer/lessons/fitness .1,
  it lessons/fitness/professional .1): `create_payment_request`, `create_payment_link`, `send_payment_reminder`.
- `create_payment_link` uses `bizPayProvider()` (server/modules/payments.ts): ONE process-wide provider (mock in
  tests, none in production), not a provider connected to the business's own account as the decision requires.
  With none it answers "No payment provider is connected" (no invented link: compliant).
- Off-role exposure (policy of 7D.13-C2 "tool access per permission set"): every `write_data` agent on the owner path
  (qualifier, suppliers, frontdesk, template roles) gets `create_payment_request`/`create_payment_link`; every
  `messaging` agent (email, reputation, retention, care, followup, reminders, collections, template roles) gets
  `send_payment_reminder`. Not changed here (no new policy); decision item for the owner / N10.
- Customer channels: only `customer_says_paid` (records a claim, marks nothing paid): compliant with §4.
- proposals ("payment terms") and the hospitality templates' deposit text must name only a payment method the owner
  set (decision §3); today that is instruction text, not enforced in code.
