# 7D.12 — six end-to-end flows (local, demo businesses, mock providers)

Code under test: branch `worktree-agent-a6d925fa7731b7d28`, based on `e8a7c64` (7D.11). Full suite after the fixes: 213 files, 1585 tests passed.
no real message, no deploy. Demo businesses `he1` (Asia/Jerusalem, ₪) and `it1` (Europe/Rome, €) in every test.

Proof levels, kept apart:
- **code** = real server code with mocked providers (WhatsApp/Twilio, Google Calendar, owner line), deterministic.
- **sim** = real code with a *scripted* model (`server/regression-agents/fakeSdk.ts`): proves wiring and guards, not model choices.
- **model** = needs a real model run (not done). **provider** = needs a real provider sandbox (not done).
- `it.fails` = a known gap written as the desired behaviour (stays red-on-fix: switch to `it` when closed).

Evidence: `evidence/` (JSON per step, `*.before.json` / `*.after.json`, and the vitest output `fN-before.txt` / `fN-after.txt`).
Regenerate: `FLOWS_EVIDENCE=1 FLOWS_TAG=after npx vitest run server/flows7d12`.

## Flow 1 — book, move, cancel (`server/flows7d12/f1-booking.test.ts`)

| Check | Level | Before | After | Fix |
|---|---|---|---|---|
| 45-min service, price from the price list, free slots in business time | code | pass | pass | — |
| Confirm 10:00 twice → one active booking; 10:15 same calendar refused; 10:45 offered | code | pass | pass | — |
| Two staff: the other staff free at 10:15 | code | **gap** | gap (`it.fails`) | owner decision (below) |
| Reminder prepared, then moved to 12:00 → nothing pending for 10:00 | code | **FAIL** (old reminder stayed pending; owner could approve it) | pass (both `reschedule_booking` and cancel+book) | 1f5d433 |
| At most one reminder for 12:00 | code | pass | pass | — |
| Cancel → no active booking, no pending reminder, no review request | code | **FAIL** (pending reminder stayed) | pass | 1f5d433 |
| Same cancel twice → no second side effect (activity, sync, waitlist) | code | **FAIL** (re-ran side effects) | pass | 1f5d433 |
| Owner confirms twice with provider down → one notice, booking confirmed, failure recorded with recovery | code | pass | pass | (F14) |
| Calendar down → a request the team confirms, never "Booked" | code | pass | pass | (F15/F16) |
| Identity: WhatsApp (verified) sees the web booking; unverified chat can't find/cancel by typing the number | code | pass | pass | — |
| Other data: 60-min, e-mail customer, owner re-opens the withdrawn reminder and presses send → refused, nothing reaches provider | code | — | pass | 1f5d433 |
| What the agent tells each side, which tool it picks to move | model | not run | | |

Fix: `outbox.ref` binds a booking message to the booking and its time; cancel / no-show / move withdraw it; sending a
stale one is refused (`err.messageStale`). New tool `reschedule_booking` (same id, one transaction, re-arms the
reminder, syncs calendar, offers the freed time to the waiting list; blocked on e-mail like cancel). Same-status
events are no-ops.

## Flow 2 — lead → quote → order (`server/flows7d12/f2-lead-quote.test.ts`)

| Check | Level | Before | After | Fix |
|---|---|---|---|---|
| Same form submitted twice → one lead | code | **FAIL** (2 records) | pass (consent answer still stored) | a04a992 |
| Follow-up prepared twice for the same person → one waiting message | code | **FAIL** (2 pending) | pass | a04a992 |
| Owner said "send"; agent passes a changed price → must not go out under that approval | code | **FAIL — release-blocking class (action without required approval)**: the changed text was sent | pass: saved, not sent; owner confirms the new version | a04a992 |
| Lead books → follow-up written before is withdrawn | code | **FAIL** | pass | a04a992 |
| Other data: auto-send mode, second contact within a day waits for the owner; a different submission is a new lead | code | — | pass | a04a992 |
| Classification by the qualifier, quote wording by proposals | model | not run | | |

`server/approvals.test.ts` was adjusted: same recipient, every mode assertion unchanged; the owner discards the earlier
draft between steps (the new one-waiting-message rule), and two new assertions cover that rule and the auto-mode hold.

## Flow 3 — partial payment (`server/flows7d12/f3-payment.test.ts`)

| Check | Level | Result |
|---|---|---|
| Request 500, pay 200, event twice → balance 300 | code | **gap** (`it.fails`): no payment ledger, no paid amount / balance field, no customer-payment event ingestion |
| Reminder stops after full payment | code | **gap** (`it.fails`): an outbox reminder has no link to the payment record; marking it paid leaves the reminder pending. Partly mitigated: one waiting message per person (flow 2 fix) |
| Document generation fails → no double document | code | pass (existing F21, `server/silent7b/F21.test.ts`, re-run) |
| Owner sees exact state of each action | code | pass for documents (F21 UNKNOWN / FAILED records); n/a for balances |

## Flow 4 — complaint to a person (`server/flows7d12/f4-handoff.test.ts`)

| Check | Level | Before | After | Fix |
|---|---|---|---|---|
| Notice fails → honest tool text, FAILED record, needs a person | code | pass | pass | (F17) |
| Same case handed off twice → one record, one notice | code | **FAIL** (2 records / 2 notices) | pass | e9022d1 |
| Line recovers → retried once, "accepted" (never "delivered") | code | pass | pass | (F17) |
| Representative answers before the retry → no late notice, case no longer "waiting for a person", status not rewritten as sent | code | **FAIL** (owner re-notified; still needs-human) | pass | e9022d1 |
| Two customers at once: no cross-case details; no other business; ids only in records | code | pass | pass | — |
| Other data: WhatsApp case closed by the team, then a new case later → its own record/notice | code | — | pass | e9022d1 |
| Customer-facing wording | model | not run | | |

## Flow 5 — marketing brief via Maya/Chiara vs directly (`server/flows7d12/f5-marketing.test.ts`)

| Check | Level | Result |
|---|---|---|
| Specialist has the same making tools on both paths; owner-only tools (approve/decide/send/export/picture_spend) on neither; only the owner-facing CEO has them | sim | pass |
| A permission the owner removed stays removed on both paths | sim | pass |
| One piece, checked against the price list, waits in review; nothing sent | sim | pass (also `server/upgrades/tests/alonV2.test.ts`) |
| Owner refuses → can't be approved, sent or exported afterwards | code | pass |
| Essential asset fails → `failed`, error visible to the model, nothing sendable | sim | pass (photo case: F05) |
| Spend limit / picture approval | code | linked: `server/studioBudget.test.ts`, `server/budgetPaths7d5.test.ts` |
| Format/photo/price carried in the CEO's delegation text; version chosen = version shown | model | not run (choice rule: 7D.10/7D.11 tests) |

No studio/design engine file was changed.

## Flow 6 — morning routine and upgrade (`server/flows7d12/f6-morning-upgrade.test.ts`)

| Check | Level | Before | After | Fix |
|---|---|---|---|---|
| Mock clock: nothing at 07:59; one brief at 08:00 local; never twice a day; only businesses that turned it on | code | pass | pass | — |
| Open case and waiting messages in the brief | code | pass | pass | — |
| Booking request waiting for the owner's confirmation in the brief (he, it) | code | **FAIL** (not mentioned) | pass | 493eccf |
| Upgrade + rollback: removed tool not back; name, instructions, history, owner decisions kept | code | pass | pass | — (7C) |
| Other data: tool removed after the upgrade, then rollback → stays removed | code | pass | pass | — |

## Defects found (all fixed and re-tested on the same case and a second data case)

| Id | Severity | Blocking class | Fix |
|---|---|---|---|
| D2c changed quote text sent under the owner's earlier "send" | high | **action without required approval** | a04a992 |
| D1a reminder for a moved/cancelled booking stays approvable | high | duplicate/obsolete action with business consequence | 1f5d433 |
| D2a/b/d duplicate lead, double follow-up, follow-up after booking | medium | duplicate action with business consequence | a04a992 |
| D4a duplicate handoff record and notice | medium | duplicate action | e9022d1 |
| D4c taken case re-notified and still shown as waiting | medium | false state report | e9022d1 |
| D1b repeated cancel re-runs side effects | low | — | 1f5d433 |
| D6 booking requests missing from the morning brief | low | task waiting without report | 493eccf |

## Left open (owner decision)

1. **Per-staff booking** — one calendar per business; a 2-staff business serves one customer at a time online. No product
   text promises staff choice (searched he/it catalog, templates, i18n, landing), but the he-beauty acceptance case assumes it.
2. **Payments** — no ledger of requested/paid/balance, no idempotent payment events, no reminder-to-record link.
3. Model-choice parts of every flow (which tool, the words to each side) need a real-model run; provider delivery
   (Twilio, Google, invoicing) needs sandbox accounts — see 7C list.
