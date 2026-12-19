# 7D.17 N4: front desk and booking (part 1 ד; acceptance scenarios 1 and 7 of part 5)

Base 4f3e541. N1 (cd2437c) is merged in. Local only. Fake model, no network, no money.

## What was built

`server/frontdesk7d17/harness.ts` is a multi-message harness. The model is a script, and everything else is the real product:
- The front desk is the one in the market catalog (`installTeam`) for he and it.
- Turns run through the real turn handler (`runAgentTurn`), with the real booking, availability and calendar tools and customer memory (`customerContext`).
- The **site chat** messages go through the real HTTP route (`POST /api/public/agents/:token/chat`, SSE).
- The **WhatsApp** messages go through the real inbound handler (`answerWhatsApp`), with `From = "whatsapp:+…"` the way Twilio sends it. The provider is mocked.

The script plays the model one step at a time. Each step sees the real request: the system prompt, the tools offered and the tool results of that turn. Slots are chosen **from the real `check_availability` output**. Evidence is written with `N4_EVIDENCE=1` to `docs/agents-audit/7d17/N4/evidence/*.json`. All data in it is dummy.

Tests:
- `server/frontdesk7d17/frontdesk.test.ts`: 14 scenarios (7 per market).
- `server/frontdesk7d17/gaps.test.ts`: 12 tests, one per gap per market. Each failed on 4f3e541 and passes with the fix. I checked this by swapping the two product files back to base and rerunning: 12/12 failed in gaps and 10/14 failed in frontdesk.

## Scenarios (he and it, all passing)

| # | Path | Measured end state |
|---|---|---|
| Acceptance 1, site chat | "next week?" → the desk asks which service (pilot case 1 behaviour; the length depends on the service) → "cut, Wed/Thu afternoon" → `check_availability` 7 days → offers Wed/Thu afternoon times taken from the result → customer picks Wed 14:00 → desk asks name and phone together → `book_appointment` → `find_booking` reads it back → reply | One `confirmed` row at 14:00 local, phone in international form, `conversation_id` = the widget conversation. The day before, exactly one reminder is prepared (a second run makes 0), with 14:00 in the text, `pending` in the outbox. The provider sent **0** messages. |
| Acceptance 1, WhatsApp | Same, but only the name is asked (the request now states the sender's number); booked **without typing a number** | Row `phone` = the WhatsApp number. `find_booking` finds it. 0 sent. |
| Acceptance 7, WhatsApp | Booking made earlier on the public booking page under the same number, reminder already prepared → "I need to move it" → `find_booking` finds it → availability → Thu 16:00 → `reschedule_booking` → two days later (the product opens a new conversation) "cancel" → `find_booking` → `cancel_booking` | Same booking id, moved to 16:00 local. The 10:00 reminder is withdrawn. Exactly one reminder for 16:00 after two runs. After the cancel: `cancelled`, no pending reminder. 0 sent. |
| Acceptance 7, site chat in another conversation | `find_booking` for a booking made elsewhere | Still hidden (security unchanged). The result now says it cannot be looked up here and tells the desk not to say they have none. |
| Slot conflict and retry | Customer A's booking call is repeated; customer B, who was offered the same time earlier, takes it | A: `Booked`, then `Already booked` with the same id. B: `Not booked … not free` plus at least 2 real free times, each re-checked as free. Exactly 1 confirmed row. |
| Hesitating, price only | Price question → answer; "thanks, I'll think" → goodbye | 0 bookings, 0 new records, empty outbox, conversation still `ai` (no hand-off). The request contains the price and the "offer the next step once / no 'want to book?' on every answer" guidance. |
| What the request carries | Tools: check, book, find, reschedule, cancel, waitlist, handoff. Services with length and price. Owner instruction "offer a free slot and book after the customer chose". "Never say you are doing something before a tool did it" (he and it wording). | Present |

## Gaps found and fixed (proven by failing tests on base)

1. **WhatsApp customers could not see their own bookings.** Twilio sends `From = "whatsapp:+972…"`. `verifiedContact` passed the prefix through, and `findCustomerBookings` compared it to `+972…`, so it never matched. Find, move and cancel from WhatsApp only saw bookings made in the same conversation. A booking made on the booking page, by phone, or in an earlier WhatsApp conversation (the product opens a new one after a quiet day) was invisible. Fix: `verifiedContact` strips `whatsapp:` (`agents.ts`). Tests exercising this used numbers without the prefix, which is why it was never caught.
2. **The desk had to ask for a number the channel already has.** On WhatsApp the model was never given the sender's number for a new customer, and `book_appointment` / `join_waitlist` refused without a phone. On a phone call the channel note says "the caller's number is known, don't ask for it", but the tool refused without one, so the prompt and the tool contradicted each other. Fix:
   - New `channelPhone(channel, contact)` covers the WhatsApp sender or the caller ID.
   - It is used **only** as the default contact of a NEW booking or waiting-list place in that conversation, and never for a lookup. Lookups stay on `verifiedContact`, and a caller ID is still not proof.
   - Plus one volatile prompt line on WhatsApp (see the bytes below).
3. **`check_availability` silently dropped most of the week.** It stopped at the first 40 times: with 30-minute steps and a 45-minute service, a 7-day look showed about two days and nothing more. "Wednesday afternoon?" looked full. Fix: still at most 40 times, but spread so every open day keeps its first, last and evenly spaced times, with a note that it is a sample and how to get one day's full list. One-day results are unchanged. The booking page and `availability()` are unchanged.
4. **"No upcoming appointments" in an unverified chat.** The desk could tell a customer "you have no appointment" about a booking it simply cannot see. The customer-side result now says why nothing was found and what to offer (hand-off, or write from the WhatsApp number). The team side is unchanged.
5. **One calendar (no staff set up), which covers most businesses:**
   - A repeated `book_appointment` (a retry, or a second "yes") came back as a **Hebrew error even in Italian businesses** ("השעה הזו כבר לא פנויה"). The desk could tell a customer their own slot was taken. It now returns `Already booked` with the same id.
   - A slot taken by someone else, or a move onto a taken slot, threw that same error with no alternatives. It now returns `Not booked` / `Not moved (the booking stays as it was)` with the nearest real free times. The calendar with staff and services already worked like this.

### Existing test expectations changed on purpose (behaviour changed)
- `server/booking.test.ts:74`: a taken time used to expect a throw. It now expects `Not booked … Nearest free times`.
- `server/flows7d12/f1-booking.test.ts` 1b:
  - The repeat used to expect a throw. It now expects `Already booked` with the same id.
  - B's 10:15 used to expect a throw. It now expects `Not booked … Nearest free times`.
- On the team side, a `Not booked` result is now recorded as a FAILED `booking.request` action by `withRefusalRecords` (a throw was not recorded), the same as the calendar with staff and services already does.

## Prompt bytes changed (stated exactly)
Only for **customer WhatsApp turns** (`channel === "whatsapp"` with a sender). One new volatile part, after the cache breakpoint when `CACHE_SPLIT=1`, placed before the returning-customer context:

`The customer is writing from WhatsApp number <+number>: that is their phone number. Use it for a booking or a saved request, and don't ask for a phone number unless they want to give another one.`

- No tool description or schema changed, so tool bytes are identical. Only tool **results** changed.
- Every other agent and channel is byte-identical. Exactly two baseline hashes changed, and I updated them for this reason only:
  - `he:frontdesk:whatsapp`: ac3b25c28d162a18 → 22d11222afb83cc4
  - `it:frontdesk:whatsapp`: db38c6af933de9e6 → d492323c0b455bbf
  - Updated in `docs/agents-audit/7d14/T3/requests-before.json` and `docs/agents-audit/7d15/baseline/agent-requests.json`. Neither file is in SHA256SUMS.
- The guidance layer stays off, and its requests are otherwise unchanged.
- **Front-desk prompt for moving toward a booking: not changed.** The request already carries "offer a free time and book after the customer chose" (owner instructions), "check first, offer 2–3 listed times" (tool) and "offer the next step once, when the customer shows interest" (style). The pilot's case 1 (asking the service first) is correct with the tools as they are. No proof of a prompt gap, so no extra push was added.

## Shared files
- `server/modules/agents.ts`:
  - `verifiedContact` strips the `whatsapp:` prefix.
  - New `channelPhone`, passed into `bookingTools`.
  - One volatile WhatsApp line.
  - `stayTools` and the guidance still receive `verifiedContact`, which is now the bare number. That is also a fix for the stay tools' lookup on WhatsApp, but I did not test the stay path in its own right.
- `server/modules/booking.ts`: all the tool changes, plus the exported `spread`.
- No studio or frozen files touched.

## Tests run (targeted)
- Mine: `server/frontdesk7d17/*` 26/26.
- Booking, agent and channel tests, all green:
  - `booking.test`, `booking7d13.test`, `flows7d12/f1`, `flows7d12/f2`
  - `agents7d12/templates`, `agents7d13/*` (booking, stay, crossDept, promisesP)
  - `agents7d14/acceptance`, `approvals7d13/authority`, `decisions7d14/defaults`
  - `economy7d14/budgetHandoff`, `economy7d14/requests`
  - `guidance/stages`, `guidance/turns`
  - `lodging7d13`, `mcp`, `metering`, `plans7d13/agentLimit`
  - `regression-agents/*`, `review7d14T1A`, `security`, `security7d13S/*`
  - `silent7b/F15`, `silent7b/matrix`, `upgrade7d14T1B`, `waitlistRecall`
  - `memory`, `handoff`, `channels`, `continuity`
  - `agents7d15K3/sealed`, and N1's `collectionsIsolation7d17` after the merge
- `npx tsc --noEmit -p .` is clean.
- `requests.test` and `turns.test` timed out once under CPU load from other tracks. They pass with `--testTimeout=60000`.

## Proven vs not proven
- **Proven (calculated by tests, fake model):**
  - The mechanics a model depends on: the tools offered, what they answer, the calendar rows, the read-back, and reminders prepared, withdrawn and prepared again once.
  - Nothing is sent without approval (provider sent 0).
  - Contact reuse, the conflict alternatives, and channel delivery over the real HTTP route and WhatsApp handler, in he and it.
- **Not proven:** that a real model asks the service, offers times, collects only what is missing, does not push a hesitating customer, or reports the booking truthfully. The script plays those choices. **A fake model cannot prove real-model behaviour.** That needs the graded paid test (part 7).
- **Not covered here:** the Google Calendar event write (covered at tool level by f1 1g, sync failure → request), the phone channel end to end (only the tool default is tested), the calendar with staff and services through the turn (tool-level tests exist in 7d13), and DST.

## Noted for other tracks (not changed by me)
- **Time zone (N3):**
  - `memory.ts:90` (`customerContext`) shows a returning customer's bookings in UTC. A WhatsApp returning customer's 11:00 shows as 09:00.
  - `todayLine` / `buildSystemPrompt` use the UTC date. Between 00:00 and 02:00/03:00 local, "today" is yesterday, so a "tomorrow" booking could land on the wrong day.
- **Shared team rules (prompt owner):** the front desk receives "כל הודעה ללקוח היא טיוטה שבעל העסק מאשר" ("every message to a customer is a draft the owner approves"). For an agent that answers customers live, this contradicts its job, and a real model might hesitate to confirm a booking.
- **Customer-channel `write_data` line in `agents.ts`:** "If contact details are missing, ask for name and phone together" can push a price-only customer for contact details. Not proven with a fake model. A candidate case for the real test.
