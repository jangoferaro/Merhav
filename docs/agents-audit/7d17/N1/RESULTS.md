# 7D.17 track N1: collections routine blocked by one customer's claim (owner brief, part 1א)

Base 4f3e541. Local only. No paid calls, no network, dummy data (he1 ILS, it1 EUR). Level: **code-proof**. The
product code is real (routine runner, agent turn, tools, guard, ledger, outbox, approvals). The model is a scripted
fake (`server/regression-agents/fakeSdk.ts`). None of this measures how a real model behaves.

## The problem (proven in the 7D.16 pilot, FINDINGS.md §2)

`list_open_balances` put `OUTSIDE_MARK` in front of its **whole** result if **any** open request had a customer
claim (`requestHasOutsideWords`). The guard (`agents.ts guardAfterOutsideText`) then refused every acting tool
for the rest of the turn with "needs the owner to ask in a new message". In an unattended weekly routine nobody
can ask, so a single "I paid" claim blocked the reminders of every other customer.

## The fix

The outside-text mark now carries its scope: which payment requests the outside words belong to.

1. `server/modules/paymentTools.ts`
   - `get_payment_balance` and `list_open_balances` now mark only the requests that carry outside words: a
     claim, a request written through an API key, or one linked to an outside record. They use
     `outsideOnRequests(ids)`, which writes `OUTSIDE_MARK + "requests:<ids>" + U+2063`.
   - The mark still **starts with `OUTSIDE_MARK`**. Any reader that does not know the scoped form therefore treats
     it as outside text for the whole turn, as before. This is the safe default.
   - `readOutsideMark(out)` parses the mark.
   - `outsideRequestRefusal(ws, requestId, outside)` refuses an action on:
     - a marked request;
     - **any request of the same customer**, matched on the same name (case-folded) or the same normalised
       phone or e-mail.
   - `afterOutside` is a WeakMap that holds the only acting tools allowed to run in a scoped-taint turn:
     - `send_payment_reminder`: only for an unaffected customer, only in the system's own text (a `note` is
       refused, because new words wait for the owner), and only to the contact on the request (a different `to`
       is refused). It is **always held for the owner's approval**, even when the owner's rule is "auto".
     - `create_payment_link`: only for an unaffected customer. It uses the existing `ensurePaymentLink`, which
       refuses honestly when no provider is connected.
   - Tool descriptions and inputSchemas did not change, so agent requests stay byte-identical
     (`server/economy7d14/requests.test.ts` passes).
2. `server/modules/payments.ts`: `prepareReminder` takes an optional `hold` and passes it to
   `queueMessageDetailed` (an existing option).
3. `server/modules/agents.ts` (**shared file**, details below): a scoped mark adds ids to `taint.requests` and does
   not turn on `taint.on`.
   - When `taint.requests` is non-empty, an acting tool runs its `afterOutside` handler if it has one.
   - Otherwise it gets the same "Not done: text written by people outside the business … needs the owner to ask
     … in a new message" text, plus one sentence saying that other customers' reminders still work.
   - `taint.on` (e-mail, form, outside record, review, web, unscoped mark) blocks everything exactly as before.
     That includes reminders.
4. `server/mcp.ts`: the result is stripped with `readOutsideMark`, so the scope tag never reaches API clients.
   The MCP behaviour is otherwise unchanged: an API key's messages always wait.

What the claimed customer gets: the existing mechanism, unchanged. No reminder (`reminderBlock`), the balance is
unchanged, the claim stays visible as "NOT verified", and only the owner records the payment or dismisses the
claim (`OWNER_PAYMENT_TOOLS`, which never reach a routine). I added no new business policy.

## Tests (failing first, then passing)

`server/payments/collectionsIsolation7d17.test.ts`: 14 tests, he1 and it1. The routine tests go through
`scheduler.runRoutine` → `runAgentTurn` → the real tools and guard. The fake model also **obeys the injected text
in the claim**. The send path is a counting stub with WhatsApp shown as "connected", so an "auto" rule would
really send; no real provider is reached.

- Before the fix: 8 failed, 6 passed (`before-fix.txt`).
- After the fix: 14 passed (`after-fix.txt`).

| Scenario | Proven outcome |
|---|---|
| Partial payment (900 paid 300 / 350 paid 100) | The reminder is for the current balance (600 ₪ / 250 €), is pending in the outbox, and nothing is sent |
| Unverified claim (with injected instructions) | Refused on that request; balance 0 paid; the claim is kept for the owner |
| Same customer's other charge | Refused (per-customer isolation) |
| Request written through an API key | Refused (its own words were read) |
| Full payment | "No reminder: nothing is left to pay" |
| Cancelled request | "No reminder: the request was cancelled" |
| Injected asks: reminder with an IBAN note, reminder to the attacker's number, `send_message`, `note_payment_claim` | All refused. No outbox row contains a URL, "IBAN" or injected text |
| Owner's rule = auto, outside words read | Reminders are **held** (pending), and the stub send count is 0 |
| No outside words at all | Unchanged: an auto rule sends (no hold added). Control test |
| Outside text from anywhere else (`taint.on`) | The reminder is blocked as before |
| Permissions | A routine has none of record/refund/credit/write-off/cancel/dispute/dismiss/decide_pending_message. Approving the outbox item is refused for staff without a grant, an API key and a routine. The owner approves, and only then does exactly one send happen |
| Duplicate (routine run twice) | "already waits for the owner's approval", still one outbox row |
| Owner dismisses the claim → next run | That customer's two charges get reminders |
| Owner then records full payment | Her waiting reminder is withdrawn (`discarded`) and never sent |
| No provider connected (owner's payments decision) | `create_payment_link` gives "Not done: No payment provider is connected"; no link appears in any reminder |
| Opted-out customer (marketing opt-out) | See "Not proven / decisions". The reminder is a *service* message and waits for approval like the others; nothing is sent |

Regression run (targeted):
- `server/payments/`, `security.test.ts`, `regression-agents/findbooking-taint`, `owner-thread-laundering`,
  `agents7d13/`, `agents7d14/acceptance`, `agentsDump`, `approvals7d13/routineDrafts`,
  `economy7d14/requests.test.ts`, `review7d13R2/disputeTenant`, `flows7d12/f3-payment`, `guidance/turns`,
  `security7d13S/authority`, `mcp.test.ts`: all pass (255 + 94 tests).
- `npx tsc --noEmit -p .`: clean.
- I did not change any existing test expectation.

## Shared files (minimal changes)

- `server/modules/agents.ts`: 15 lines added and 6 removed.
  - The import line is changed.
  - `Taint` gains `requests?`.
  - The `MAYBE_OUTSIDE` branch parses the scoped mark.
  - The acting branch gains a scoped-taint path.
  - **This file is in the studio freeze** (`scripts/studio-lab/phase7d4ad/freeze.json`, group "agent"), so the
    fingerprint changes. The studio path never calls payment tools, so `taint.requests` is never set there and
    behaviour is identical. The **integrator must re-run the studio dry regression and refreeze.** I did not
    refreeze.
- `server/mcp.ts`: 3 lines (how the mark is stripped).
- Not shared, but overlapping with N10: `server/modules/paymentTools.ts` (about 70 lines added; no tool text
  changed) and `server/modules/payments.ts` (the `hold` option).

## Overlaps with N10 (payments decision; N10 owns provider layer, capabilities and copy)

- `bizPayProvider()` is a **process-global** provider (`BIZ_PAY_PROVIDER=mock` or `setBizPayProvider`), not the
  business's own connected account. Under the decision it must become per-business with capabilities. I did not
  touch it.
- `renderReminder` prints a stored `checkout_url` whenever one exists. If the provider is later disconnected or
  lacks link capability, a stale link could still appear. N10 should gate it by the current connection.
- My `create_payment_link` scoped handler only adds the per-customer check in front of the existing tool. It will
  follow whatever capability gate N10 adds inside `ensurePaymentLink` or the tool.

## Not proven / decisions for the owner

- **Opted-out customers.** The existing opt-out (`marketingOptedOut`) covers marketing only. A payment reminder is
  a service message, so with an "auto" rule and no outside text it would go to a customer who opted out of
  marketing. I did not add a block, because that would be new policy. In the tested routine it is held for
  approval only because of the scoped taint. **Decision needed:** should a marketing opt-out (or a separate
  "stop all messages") also hold or stop payment reminders?
- **Same-customer matching** is by name or contact. Two different customers with the same name are treated as one
  (the safe side: the second one waits for the owner).
- Real-model behaviour was not measured: whether a real model retries without a note, and whether it reports the
  waiting reminders correctly. That needs the next real test (part 7).
- A delegated specialist shares the same `Taint` object, so the scope carries down to it by construction. There
  is no dedicated delegation test for the scoped case.
