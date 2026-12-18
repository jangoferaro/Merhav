# 7D.14-T6: product decisions (track 6)

Local only. No paid calls, no keys, no network, no push, no deploy, no real data. Base: `claude/stoic-babbage-5od09h`
at `1d3a58c` (contains `de1694d`). Production = `origin/claude/stoic-babbage-5od09h` (`d6903c8`).

The owner's decisions (verbatim): "אין כרגע אישור להעלאת מחירים או לצמצום מכסות. אין להשבית אוטומטית סוכנים קיימים או לשנות
את השירות לעסקים קיימים ללא החלטה מפורשת. הכן תצוגה מקדימה של השפעת המעבר על כל סוג תוכנית באמצעות נתוני דמה. לעובדים קיימים
לא תינתן הרשאת אישור אוטומטית. רק הבעלים רשאי להעניק הרשאה מפורשת, מוגדרת וניתנת לביטול."

Prices and plan allowances: **not touched** (`shared/plans.ts` unchanged).

## 1. The mechanism: `server/productDecisions.ts`

A pending decision is read, first answer wins:
1. a per-business override `on` / `off` set by the platform admin (`setBusinessDecision`, table `product_decisions`,
   recorded in that business's activity: who, when, what, he/it);
2. the system switch: environment variable `DECISION_<KEY>=on`;
3. the default: **off = today's production behaviour**, for existing and new businesses alike.

Security and authority fixes are deliberately **not** switches (they stay on; nothing can weaken them).

## 2. Every 7D.13 change that alters the service of an existing business (diff vs production)

| # | Change (since production) | Classification | Now | Switch / default |
|---|---|---|---|---|
| 1 | Free plan: customer WhatsApp / e-mail handed to the owner, no AI (`agents.ts` runTurn) | service reduction | **off** unless decided | `free_channel_handoff`, `DECISION_FREE_CHANNEL_HANDOFF`, default off |
| 2 | Agents over the plan's allowance paused: nightly `dueEntitlements`, plan page (`/api/plan`, `/api/agents-limit`), before every turn and routine (`agentLimit.ts`, `scheduler.ts`) | service reduction ("השבתה אוטומטית") | **off** unless decided | `pause_over_allowance`, `DECISION_PAUSE_OVER_ALLOWANCE`, default off |
| 2b | Allowance counted on *active* agents (paused don't count) for new agents, templates, team builder, upgrade engine | tied to #2 | off: every agent counts, as production | same switch (`countedAgents`) |
| 3 | Staff approval: only owner, or staff with explicit per-kind grant (`authority.ts`) | authority fix (owner decided) | **on**; no migration; verified (§4) | none, by decision |
| 4 | API keys / MCP never approve; their messages always wait | security fix | on | none |
| 5 | Review requests and come-back invitations are "marketing": not sent to people who opted out | consent (customer's permission) | on | none. Only withholds messages from people who said STOP; switching it off would weaken a permission mechanism. Listed for the owner as a question, not a switch. |
| 6 | No review request while the customer has an open complaint (asked later, inside the window) | quality fix | on | none (delays, never drops) |
| 7 | One reminder per booking and time; a reminders agent's draft without `booking_id` is tied to the person's next booking within 48 h (dedupe, withdrawn on cancel/move) | bug fix (duplicate reminders) | on | none. Edge noted by track A: an agent's other message to the same person within 48 h that is a "reminder" is treated as that booking's reminder. |
| 8 | Follow-ups withdrawn when the lead writes in / quote rejected; booking messages withdrawn on cancel/move | bug fix (stale messages) | on | none |
| 9 | New owner notices: reminder failed (WhatsApp to owner), handoff notice retried for a day, morning brief also lists booking requests / payment claims | owner-only information | on | none (no customer-facing message is added) |
| 10 | Releases (`7d13-agents`, `-payments`, `-booking-agents`, `-promises`) | — | **nothing auto-applied**: `rollout.ts` has no scheduler step; only a person starts a stage (checked: no `runStage`/`applyUpgrade` caller outside the upgrade module and tests) | n/a |
| 11 | A template's receptionist maps onto the existing desk (P decision 6) | changes the result of an owner's own action, never automatic | on | none (owner-initiated) |
| 12 | Booking default `auto` | unchanged from production | — | — |

New businesses: production behaviour too (both switches off), as asked.

### Code (files changed)
- `server/productDecisions.ts` (new): registry, `decisionOn`, `setBusinessDecision`, `countedAgents`.
- `server/db.ts`: table `product_decisions` (create-if-missing; no data change).
- `server/modules/agents.ts`: the Free-channel hand-off only with `free_channel_handoff`.
- `server/modules/agentLimit.ts`: with `pause_over_allowance` off, `enforceAgentLimit` pauses nobody and brings back
  any plan-paused agent (owner-paused stay); the owner's "choose who works" becomes the owner's own pause and is not
  capped; `resumeAgent` is always allowed (every agent already counts). New read-only `overAllowance` for the preview.
- `server/plans.ts`, `server/upgrades/engine.ts`: agent count via `countedAgents` (all agents when off = production).
- `server/decisionPreview.ts` (new, read only) and `GET /api/admin/decisions/preview[?ws=]` (`server/routes/core.ts`,
  platform admin only).
- `scripts/decisions/preview.ts` (new): writes `PREVIEW.md` from dummy data.

Runtime files (`llm.ts`, `env.ts`, `economy/budget.ts`, `outputBudget.ts`, `spendGuard.ts`): **not touched**. Studio
files: not touched.

## 3. Tests (`server/decisions7d14/`, he1 + it1 / dummy businesses)

| File | What | Level | Before fix |
|---|---|---|---|
| `defaults.test.ts` (18) | default off: Starter (8) and Free (2) after a 31-agent trial: nobody paused by plan page / nightly step / turn; every agent works (task, routine); new agent still blocked counting all agents; owner pause / resume; owner's choice is the owner's; Free WhatsApp (he) and e-mail (it) answered by AI. Switched on: system-wide, per-business on (audited), system on + business off, switched back off (plan-paused return, owner-paused stay), only known keys/states | code-proof | 13 failed (`evidence/defaults-before.txt`) |
| `staff.test.ts` (8) | a pre-7D.13 database file (no approval tables) with owner + `member` + `admin` staff, started twice: no grant, no audit "grant", staff can approve nothing, `/team/my-approvals` empty for staff and full for owner; someone invited after the upgrade has nothing; an owner grant is scoped to the kind and audited | code-proof (real HTTP) | passed on base: **verification, no gap found** |
| `preview.test.ts` (4) | preview leaves the database byte-identical; per plan and market the expected numbers; admin route 403 for a business owner, 200 for the platform admin, 404 unknown id, read only | code-proof (real HTTP) | new feature |

7D.13 tests of the new behaviour now run with the switches on (same assertions, nothing weakened):
`server/plans7d13/agentLimit.test.ts` (both switches) and `server/review7d13R2/ownerPausedChoose.test.ts` (pause switch).
Not repeated: owner-only grant/revoke/audit over HTTP is already proven in `approvals7d13/authority.test.ts` A2-A6.

Runs (targeted, as the rules ask): `npx tsc --noEmit -p .` clean. 15 files / 276 tests pass:
`decisions7d14/*`, `plans7d13/*`, `review7d13R2/ownerPausedChoose`, `templates`, `upgrades/tests/{rollout,acceptance,x7}`,
`aiteam`, `plans`, `channels`, `approvals7d13/authority`, `billing`. Evidence: `evidence/*.txt`. Full suite not run.

## 4. Staff: verified

- No code path creates an `approval_grants` row except `grantApproval`, reached only by `POST /api/team/approval-grants`
  with a signed-in **owner session** (not staff, not an API key, not the WhatsApp line or an agent tool).
- Every grant is per kind (7 kinds), revocable (`DELETE`), audited (`approval_audit` grant/revoke/refused/approved);
  a member who leaves loses their grants; a revoked grant never comes back by itself.
- The Settings › Team UI is one checkbox per member and kind, nothing pre-ticked.
- Upgrade of an existing database: nobody gets anything (`staff.test.ts`).
- Consequence for existing businesses (preview §3): every existing staff member who used to send/confirm/publish now
  needs the owner's grant. This is the owner's decision; the preview lists who.

## 5. Preview (`PREVIEW.md`, generated from dummy data, calculated numbers)

`node_modules/.bin/tsx scripts/decisions/preview.ts` → `docs/agents-audit/7d14/T6/PREVIEW.md`. 12 dummy businesses
(he and it × free-after-trial, free-small, starter, pro, business, on-trial), each market in its own database as in
production. Highlights (calculated on dummy data, not measured):
- `pause_over_allowance` on: Free after trial pauses 29 of 31, Starter 23 of 31, Pro / Business none; a business on the
  trial pauses 29 when the trial ends with no plan. **The two routines the owner switched on stop** in each affected
  business. The front desk is never among the paused.
- `free_channel_handoff` on: only Free businesses; all their WhatsApp / e-mail conversations (5 per dummy business,
  10 customer messages) would go to the owner.
- Staff: 24 of 24 dummy staff lose the approval they had; one keeps the bookings grant the owner gave explicitly.

On real data the platform admin can run the same, read only, at `GET /api/admin/decisions/preview` (not run here).

## 6. What remains / for the owner

1. Decide `pause_over_allowance` (switch, default off). If on: consider telling owners before the nightly step pauses
   (today the activity log and the plan page tell them after).
2. Decide `free_channel_handoff` (switch, default off).
3. Question, no switch: review requests / come-back invitations treated as marketing (not sent after an opt-out).
4. Known side effect with the pause switch **off**: a business over its allowance (from the trial) keeps all agents and
   cannot add new ones until it is under the allowance — exactly production.
5. Not done: an admin UI to set per-business overrides (function only, `setBusinessDecision`); a Railway variable is
   needed to switch a decision on system-wide (not touched, per the rules).
