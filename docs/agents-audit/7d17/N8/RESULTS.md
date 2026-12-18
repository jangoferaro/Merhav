# 7D.17-N8: end-to-end acceptance scenarios (part 5 of the brief): scenarios 2, 3, 4, 5, 6, 8, 9, he + it

**Level of proof.** Everything here ran for free: a SCRIPTED fake model (`server/regression-agents/fakeSdk.ts`), mocked
Twilio/mail (captured in-process), a mock payment provider, an in-memory DB, dummy data. A pass proves the MECHANICS:
the tool is reachable on that real path, guards and approvals hold whatever the model does, and the system ends in
the stated state. It does **not** prove that a real model would choose these steps, notice the problem, or write well.
No paid call, no network, nothing pushed or deployed.

## Framework: `server/acceptance7d17/harness.ts`

Real product paths, one HTTP server per test file over a fresh in-memory DB per business:
- **UI API** with a real login cookie: `POST /api/agents/:id/chat` (SSE; the answer is then read back through
  `GET /api/conversations/:id` as the chat page does), `/api/outbox/:id/send`, `/api/inbox*`, `PUT /api/approvals`,
  `GET/PUT /api/agents/:id`, `POST /api/routines/:id/run` (the same `runRoutine` the scheduler calls).
- **WhatsApp**: customer webhook `/hooks/whatsapp/:token` and the owner line `/hooks/whatsapp`, Twilio-signed with a
  dummy token; background answers awaited through `wa_answering`. The owner's number is verified as after the code.
- **Delegation**: `delegate_task` chains (CEO → head → specialist) run each agent's own turn and tools.
- **Script**: `B.script({ roleKey: [step0, step1, ...] })` — step i answers after i tool results of the current turn
  (history of earlier turns is not counted). Agents are recognised by their system prompt. Every model call is
  recorded on a tape (who, tools offered, results seen, action) → evidence.
- **State** (`B.state()`): outbox, provider sends (to customers / to the owner), bookings, records, memories,
  conversations (mode, hand-off), activity log, action_results, studio productions, payment requests.
- Plug-in for N4 (scenarios 1 and 7): `const B = await business("he")`, `B.script({ frontdesk: [...] })`,
  `B.whatsapp("frontdesk", phone, text)`, assert on `B.state().bookings` / `outbox`. Helpers `workday()`, `stubStudio()`.
- Evidence JSON only with `N8_EVIDENCE=1`: `docs/agents-audit/7d17/N8/evidence/*.json` (tapes without system prompts).

## Scenario × market

| # | scenario (file) | he | it | final-state conditions checked |
|---|---|---|---|---|
| 2 | lead → quote → follow-up (`s2-lead-quote.test.ts`) | pass | pass | lead record (status moved), one quote record 450, quote pending → owner sends in app → sent once (2nd click nothing), follow-up pending, lead writes back → follow-up withdrawn, nothing pending to the lead |
| 2' | the daily follow-up **routine** drafts a follow-up for an open quote | **fail (product gap G2)** | **fail (G2)** | — (it.fails, see below) |
| 3 | angry customer → documented human handling (`s3-angry-handoff.test.ts`) | pass | pass | conversation `mode=human` + summary, activity `handoff`, `handoff.notify` SUCCESS, owner WhatsApp notice with /inbox link, AI disclosure + one reply to customer, AI silent on next message (0 model calls), inbox lists it, owner reply delivered once, case `closed`, nothing open; owner-unreachable variant: FAILED notice, needs_human, customer told "saved", no promise |
| 3' | report shows "viewed" / "answered", never "nobody has it" | expected-fail (N2) | expected-fail (N2) | `list_service_cases` description; state after inbox open + reply |
| 4 | multi-customer collections → drafts for approval, **no provider** (`s4-collections.test.ts`) | pass (after N1 merge) | pass | one reminder (A, current balance 600) pending; B (claims paid) refused, claim kept unverified, nothing marked paid; C/D/E nothing; no URL/IBAN/card in the text; owner approves → sent once; 2nd run adds nothing |
| 4 | same, **connected provider** (mock) | pass (after N1 merge) | pass | as above + A's reminder carries only the provider's link; no link for B/C/D/E |
| 4 | mechanics, ledger without a claim; WhatsApp claim path | pass | pass | create_payment_link refused "no provider" when none; `customer_says_paid` marks nothing paid |
| 4' | owner-recorded vs provider-verified kept apart in the agent's view | expected-fail (N10) | expected-fail (N10) | `describeRequest` wording |
| 4' | provider is per business (one without gets no link) | expected-fail (N10) | expected-fail (N10) | today `bizPayProvider()` is one per process |
| 5 | CEO delegates to sales, operations, marketing and verifies (`s5-ceo-delegates.test.ts`) | pass | pass | per-department tools, no owner-decision tools below the CEO; CEO received 3 outputs + its own `list_appointments` check; one booking at 11:00 business-local (UTC stored = zonedToUtc), one piece `in_review`, ledger untouched, nothing sent, 5 delegations logged, no FAILED actions; false "Booked ✔" → CEO sees `[FAILED]` from the server, owner notice appended, no booking |
| 6 | marketing need → real artefact awaiting approval (`s6-marketing.test.ts`) | pass | pass | owner states the need → CMO → creative → one draft `in_review`, made once when asked again, approved only by the owner from the WhatsApp owner line → `approved`, nothing published/sent/queued; routine reads the calendar on local dates and hands off; customer cannot approve |
| 6' | the weekly routine's OWN detection ends in a draft | **fail (product gap G1)** | **fail (G1)** | — (it.fails) |
| 8 | owner changes instructions → later conversation (`s8-owner-instructions.test.ts`) | pass | pass | (a) owner WhatsApp → `remember_preference` row → next customer WhatsApp turn and a routine carry it (marked internal); "forget" removes it; customer can't set one; "noted" without the tool saves nothing; (b) PUT agent rules → next turn has new rule, old gone, tools kept; (c) PUT approvals → next follow-up pending; back to auto → sent |
| 9 | an agent catches another's mistake within its authority (`s9-peer-mistake.test.ts`) | pass | pass | (a) duplicate booking: CEO routine finds it, the cancel is refused after reading customer data, it reports; owner's go in the app → setter cancels exactly the duplicate, one booking left; (b) wrong-price draft: routine sees it, cannot discard (not on routine tools), owner's "discard" on WhatsApp → `discarded`, nothing sent; (c) false "booked" = s5 |

Counts: 7 files, 49 tests green (it.fails count as green while they still fail). he and it identical in outcome.

## Product gaps found (not fixed: changing them would loosen the outside-text security guard; owner/security decision)

- **G1 (scenario 6, routine).** The CMO weekly routine promises "create them in the studio as drafts". Reading the
  calendar (`list_appointments`, customer-written names) marks the whole run as outside text, so the creative's
  `produce_piece` (a DRAFT that still waits for the owner) is refused. Evidence: tool result "Not done: text written
  by people outside the business…" (`s6` it.fails). Matches pilot finding "CMO output is chat text only".
- **G2 (scenario 2, routine).** A quote record the team saved has `created_by` = the agent, not "user", so
  `query_records` marks it outside; the follow-up routine's `send_message` is refused. Template routines "prepare
  follow-ups for open quotes" cannot draft anything once they read the quotes. N1 scoped this mechanism for payment
  requests only; records are not covered. Suggested direction (decision needed): treat records written by the
  business's own agents in owner turns as the business's own, or scope like N1 per contact.

## Fixed (failing test first)

- **Approved payment reminders could never go out** (`server/channels.ts` `knownContact`). A customer the owner
  entered in the payments ledger was not a "known contact" for the shared WhatsApp line, so `POST /api/outbox/:id/send`
  answered 400 `err.unknownContact` for the reminder the owner had just approved. Now a payment request's contact
  counts (local forms too), except requests written through an API key (`created_by` "API" / "… (via API key)"),
  so an automation still can't make a cold list. Test: `s4-collections.test.ts` (mechanics test failed with 400
  before; new unit test for API exclusion). Regression run: channels, payments, security4, spamCannon, forget,
  flows7d12, agents7d14 acceptance: 154 + 22 tests green.

## Shared files

- `server/channels.ts` (the fix above, +7 lines). No change to agents.ts, tools.ts, llm.ts. No prompt/tool text
  changed: the baseline requests stay byte-identical. Guidance layer untouched (off).

## Expected-fails to flip after merge

- N2: two tests in `s3-angry-handoff.test.ts` (`[expected-fail N2]`). The assertions are generic (/view|seen|opened/,
  state ≠ waiting_for_person after a team reply); adjust to N2's field names if needed, never drop them.
- N10: two tests in `s4-collections.test.ts` (`[expected-fail N10]`).
- N1: merged (cd2437c) and flipped here: both variants of scenario 4 pass. B's attempt is now refused by N1's
  per-customer guard rather than the ledger's claim rule; the test accepts either refusal and checks the state.

## Not proven

- Any real-model behaviour: choosing the tools, noticing the duplicate / wrong price, the tone with an angry customer,
  following a preference in its words (8a/8b prove the instruction REACHES later conversations; only 8c is enforced).
- Scenarios 1 and 7 (N4). Email channel, voice, the widget path beyond what earlier suites cover.

## Run

`npx vitest run server/acceptance7d17/` (≈10 s). Evidence: `N8_EVIDENCE=1 npx vitest run server/acceptance7d17/`.
`npx tsc --noEmit -p .` clean.
