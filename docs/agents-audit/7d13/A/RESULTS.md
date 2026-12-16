# 7D.13 track A: approvals and messaging launch blockers

Everything here is local. There were no paid calls, no real keys, no network, no push and no deploy. Both markets are covered: every test runs on `he1` (Asia/Jerusalem) and `it1` (Europe/Rome).

Evidence is in `evidence/`:
- `*-before.txt` and `*-after.txt`: the vitest output before and after each fix.
- `*.before.json` and `*.after.json`: the state at each step.

To regenerate the evidence:

```
A_EVIDENCE=1 A_TAG=after npx vitest run server/approvals7d13
```

Proof levels:
- **code-proof**: a test on the real code with mock providers.
- **simulation**: a scripted model, which proves the guards in code but not the model's choices.

## 1. Approval permissions (`server/authority.ts`, one central check)

**Rule:**
- Approving is the owner's by default. This covers sending or discarding a waiting message or quote, marking it sent, confirming a booking request, publishing, spending, review replies, receipts and broadcasts.
- A staff member can approve only the kinds the owner granted them. Grants are explicit, revocable and audited (`approval_grants`, `approval_audit`).
- An API key (REST or MCP) never approves. It can only prepare drafts, and its messages wait for the owner even when the rule is "auto".
- A routine and a customer never approve.
- Identity comes from the session or from the owner's verified WhatsApp line. It is checked when the action runs, so a grant revoked mid-turn stops the action.

**Paths enforced:**
- `POST /outbox/:id/send` and `PATCH /outbox/:id`.
- `PATCH /calendar/bookings/:id` when confirming a pending booking.
- `POST /social/publish`.
- `POST /inbox/:id/reply`: refused for API keys.
- Every approval tool in any agent turn: `APPROVAL_TOOLS`, wrapped in `runTurn`, and `decide_pending_message` itself.
- MCP `ask_agent` and MCP tools run as `api_key`.
- Routines run as `routine`.

**Owner UI:**
- Settings › Team has a "מי מאשר" / "Chi approva" box with a checkbox per staff member and per kind.
- The outbox hides the approve buttons from people who may not approve.
- Removing a member revokes that member's grants.

| Case | Before | After | Level |
|---|---|---|---|
| A1: an API key through MCP `ask_agent` makes the CEO send what waits | **sent** | not sent | simulation |
| A2: a staff web chat without a grant makes the CEO send | **sent** | not sent; with a grant for messages it sends | simulation |
| A3: a grant revoked mid-turn | n/a | stops the send | simulation |
| A4: outbox routes, API key or staff: send, discard, mark sent | **200** | 403; a scoped grant works (a bookings grant does not cover messages) | code-proof |
| A5: confirming a booking request, API key or staff | **200** | 403; works with a bookings grant | code-proof |
| A6: grant and revoke are owner-only and audited; a member who leaves loses their grants | (no API) | pass | code-proof |
| A7: owner web chat and owner WhatsApp still approve | pass | pass | simulation |
| A8: API key inbox reply (sent to the customer) / API key or staff publish | **200** | 403 | code-proof |
| U1/U2: a release that gives the approval tools, or an upgrade plus rollback, cannot hand out approval; revoked grants and the owner's tool removal stay | (guard written after the fix) | pass | simulation |

Tests: `server/approvals7d13/authority.test.ts`, `upgrade.test.ts`.

## 2. Duplicate reminders

The fix is `outbox.dedupe_key = reminder:<booking>@<start>`. A partial unique index enforces it while the message is pending, sending, sent or failed. The system reminder and the agents use the same key.

The reminders agent's draft is tied to the booking in one of two ways:
- the agent passes a `booking_id`, or
- the booking is inferred as the person's next booking within 48 hours.

The same holds for industry-template reminder agents (he-beauty, it-lessons, and the others). Marketing messages, such as review requests, are never taken for a reminder.

| Case | Before | After | Level |
|---|---|---|---|
| R1: system reminder, then the agent's routine | **2** | 1 | simulation |
| R2: e-mail customer, agent first without an id, then the system | **2** | 1, tied to the booking | simulation |
| R3: two routines and the system in parallel | **2** | 1 | simulation |
| R4: moved booking | **2** | 1, for the new time | simulation |
| R5: template reminder agent and the system | **2** | 1 | simulation |
| R6: the same agent's review request is not swallowed | pass | pass | simulation |

Test: `drafts.test.ts`.

## 3. Messages after opt-out

The 7D.12 check (at queue time and at send time) is extended to every path:
- Review requests and come-back invitations are now marketing. Before, they were queued without a purpose and never checked.
- A lead the team wrote to who answers STOP or "הסרה" is recorded in the new `marketing_optouts` table. Before, the answer was ignored unless the person was on the broadcast list.
- An e-mail opt-out ("unsubscribe", "הסרה", "cancellami") is recorded, from the subject or the first line.
- The opt-out is recorded before held WhatsApp parts are delivered, and the held rest of a marketing message is dropped.
- Broadcasts skip, and take off the list, people who opted out another way.
- More phrasings are recognised.
- Service messages are never blocked.

| Case | Before | After | Level |
|---|---|---|---|
| O1: a lead answers STOP to a follow-up; the next marketing message | **queued** | not queued | code-proof (real webhook) |
| O2: review request after an opt-out | **sent** | not sent | code-proof |
| O3: come-back invitation after form consent was withdrawn | **sent** | not sent | code-proof |
| O4/O8: e-mail unsubscribe, then a marketing e-mail (queued, or already waiting) | **queued / sendable** | not queued / failed "opted out" | code-proof |
| O5: held rest of a long marketing WhatsApp message delivered by the "הסרה" reply | **delivered** | not delivered | code-proof |
| O6: service reminder to someone who opted out | sent | sent (not over-blocked) | code-proof |
| O7: phrasings (הסירו אותי, תסירו אותי, annulla iscrizione) | **missed** | recognised; ordinary sentences are not | code-proof |
| O9: broadcast to a listed person who withdrew form consent | **sent** | skipped | code-proof |

Test: `optout.test.ts`.

## 4. Drafts withdrawn

| Case | Before | After | Level |
|---|---|---|---|
| D1: the reminders agent's draft after a cancel; the owner reopens it and sends | **pending, sendable** | withdrawn; the send is refused | simulation |
| D2: follow-up drafted, then the lead writes on WhatsApp | **pending** | withdrawn (also on e-mail) | code-proof (real webhook) |
| D3: quote follow-up, then the quote is marked rejected (נדחתה / Rifiutato) | **pending** | withdrawn (also when accepted, closed or lost) | code-proof |
| D4: the person books another time; the reminder for tomorrow | **withdrawn wrongly** | stays | simulation |
| D5: a care answer to what the person wrote | stays | stays | code-proof |

Test: `drafts.test.ts`.

**Follow-up**, as used here: anything written on the sender's own initiative by one of these:
- the followup, closer, retention, email or collections agents;
- an industry-template specialist that sends messages;
- any marketing message.

## 5. Track D items (after merging `claude/stoic-babbage-5od09h`)

**Routines could never leave a draft.** The follow-up, collections and reminders routines read the records first, and the outside-text guard then refused every action in the run.

The fix is general. `query_records` marks its result as outside text only when a returned record came from outside: a public form, an import, the API, or an agent in a customer chat (`created_by != 'user'`). The business's own records, entered in the app, no longer taint the run. After real outside text the guard is unchanged: every action is still refused. MCP strips the internal mark.

| Case | Before | After | Level |
|---|---|---|---|
| T1: routine reads own records, then drafts | **"Not done", 0 drafts** | 1 draft queued | simulation |
| T2: record from the public form with planted instructions | refused | still refused: nothing queued, 0 provider calls, record change refused | simulation |

Tests: `routineDrafts.test.ts`, plus `server/agents7d13/routineDrafts.test.ts`.

**Review requests during an open complaint.** `dueReviewRequests` skips a customer with an open service case (with a person, or closed with the customer's message unanswered), matched by phone or e-mail. The booking is not marked, so it is asked once the case is over, within the window. Opt-out was already covered (O2).

| Case | Before | After | Level |
|---|---|---|---|
| C1: complaint with a person (WhatsApp) | **queued** | not queued | code-proof |
| C2: closed, customer's e-mail unanswered | **queued** | not queued | code-proof |
| C3/C4: case over, or someone else's complaint | asked | asked (not over-blocked) | code-proof |

Test: `reviewComplaint.test.ts`.

## Changed tests (not weakened)

`server/ownerline.test.ts` called `decide_pending_message` with no identity, which was the 7D.12 gap itself. It now passes the owner's identity, and it asserts that without one nothing is approved.

`server/agents7d13/routineDrafts.test.ts` (track D) documented the old refusal as an open decision. It now asserts both sides: own records give a draft, and public-form records give "Not done" with 0 drafts.

In `server/security.test.ts`, the "shared taint" stub of `query_records` now returns the outside mark, as the real tool does for outside records. The assertion is unchanged.

## Not done or needs a decision

- **Staff behaviour change.** Staff can no longer send or confirm from the outbox, booking requests or social publishing until the owner grants them. Existing businesses with staff need the owner to grant (Settings › Team). Decision: should existing staff get the "messages" and "bookings" grants once, by migration? Not done: the default stays owner-only, as asked.
- **Review requests count as marketing.** They are now blocked for people who opted out. This is a legal and product call; we followed 7D.12's classification.
- **Inferring the booking** for a reminder uses the person's next booking within 48 hours. If a reminder agent writes about a later booking without a `booking_id`, the draft is not tied to it.
- **Model choices need a real model**: whether the model passes `booking_id`, and what it tells the owner when it is refused. Nothing was run.
- **Records changed later.** A record entered by the owner and later edited from a customer chat keeps `created_by = 'user'`, so its edited text does not taint. There is no `updated_by` column; adding one is a possible follow-up.
- Full run at the end: 238 files, 1804 passed, 1 failed (below).
- **`server/upgrades/tests/d1.test.ts` fails in this worktree.** It spawns `node_modules/.bin/tsx`, which is missing here; this is the environment, not the code.
