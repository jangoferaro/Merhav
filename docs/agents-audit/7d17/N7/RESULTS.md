# 7D.17-N7 results: professional audit of every agent (part 4 of the owner's brief)

Local only. No paid call, no network, no push, no customer data. Level of every proof here: **SIM** (real code,
scripted model). Nothing here says a real model would choose these steps or write well.

## Deliverables

| file | what |
|---|---|
| `docs/agents-audit/7d17/N7/AUDIT.md` | 94 rows (31 roles x he/it + 32 template roles): promise, must know, must do, tools needed, keys, measured access (owner / customer / routine), info received, gaps, memory, collaboration, approval, verify / failure, payments-decision flag, verdict, evidence |
| `docs/agents-audit/7d17/N7/build_audit.py`, `AUDIT.header.md` | builder of AUDIT.md (re-run: `python3 build_audit.py`) |
| `docs/agents-audit/7d17/N7/runtime-dump.json` | measured tools of all 94 agents on the current code (after the fix below) |
| `server/agents7d17N7/noneRoles.test.ts` | 22 tests: the 18 no-evidence rows through the real paths |
| `server/agents7d17N7/templateReminders.test.ts` | 3 tests: the bug fixed below (failed before the fix) |

Counts (code verdicts): he CAN 33, PARTIAL 14, CANNOT 0; it CAN 33, PARTIAL 14, CANNOT 0.

## The 18 rows with no evidence: now SIM-proven, each through the real path

Path: owner -> CEO -> department head -> specialist with the real `delegate_task` (team roles), or the template
role's own routine (`channel: "routine"`). Both markets.

| role | verdict | what the test proves | what it cannot do (precisely) |
|---|---|---|---|
| ads he/it | CAN | reached via marketing; reads the business documents; web search is on; its plan returns to the CEO; it has no tool that spends, publishes or sends | runs no campaign (by design, card says so); web pages read make every later action in that request wait for the owner |
| qualifier he/it | PARTIAL | rates and updates the owner's own leads (record changed) | a lead from the public form (or any outside record) in the list refuses every update in that request: via the CEO it never updates them (each delegation is a fresh turn). In a direct chat it works over two owner messages (read, then "go") |
| closer he/it | CAN | script built from the real advantages in the documents; tools: only `search_knowledge` | no lead records (not promised) |
| pricing he/it | PARTIAL | sees the price list (prompt) and the money summary; web search on; no tool can change a price | **profitability has no input**: a service in the profile has price and duration, never a cost (`ServiceSchema` drops `cost`) |
| suppliers he/it | CAN | finds low stock in the owner's stock app, marks it ordered, returns a draft order; queues nothing | cannot send the order (draft only, as the instructions say); no business documents; needs a stock app the owner builds; gets customer-payment tools it should not need (decision item) |
| research he/it | CAN | web search on, sources come back to the CEO | once web pages were read, **nothing in the whole request can act**: the CEO's own `remember_preference` after the research was refused |
| hr he/it | CAN | job post / questions / onboarding from documents; only `search_knowledge` | - |
| beauty .1 he/it | PARTIAL | installed with 2 paused routines; reachable from the CEO via service; routine queues a reminder from the template's appointments app (owner-entered) for approval; nothing sent | appointments booked online live in `bookings`, not the app its instructions point at; booking reminders come from the system; a **review request after `list_appointments` is refused** in the routine, and **without the reviews add-on the system asks nobody** either |
| trades .1 he/it | CAN | follow-up for an owner-entered quote queued once; a second run is refused ("already waits") | quotes come only from the owner (the receptionist saves requests, not quotes) |

## Fixed (failing test first)

**he-fitness retention role reminders were not bound to the booking** (he/it parity bug).
`industry.he-fitness.1` runs the routine "תזכורות לאימוני ניסיון של מחר" exactly like `industry.it-fitness.1`, but
the code recognised a template reminder sender only by "תזכור/promemoria" in the role's name or description; the
Hebrew description says "מזכיר". Effect before the fix (test failed: 2 pending messages): the role's reminder was not
bound to the booking, the system then queued its own day-before reminder too (two reminders for one booking waiting
for approval), and cancelling the booking did not withdraw the role's reminder. Italian: one reminder, withdrawn on
cancel.
Fix: `server/modules/tools.ts` (shared file, minimal): a template role is also a reminder sender when one of its own
template routines is a reminder routine. The set changes only by `industry.he-fitness.1` (asserted by a test);
payment/lead follow-up roles stay out, so a payment reminder is never taken for a booking reminder.
Evidence: `server/agents7d17N7/templateReminders.test.ts` (3/3 after, 2 failing before). Commit `f3c7ba4`.
No prompt or tool text changed: requests stay byte-identical (`server/economy7d14/requests.test.ts` passes).

## Not fixed, with the reason (decisions or other tracks)

1. **7B guard makes many roles PARTIAL** (qualifier, followup, email, retention, reputation, care, reminders,
   beauty .1, collections): reading outside text blocks acting in the same request. It is a security protection the
   owner told us to keep. The per-customer / per-charge isolation track N1 builds for collections is the candidate
   pattern for the others; extending it is a decision, not a local fix.
2. **Off-role payment tools** (`create_payment_request/link` by `write_data`; `send_payment_reminder` by `messaging`):
   documented policy of 7D.13-C2. Narrowing is a permission-policy change -> decision item for the owner / N10.
3. **Payment provider is process-global** (`bizPayProvider()`), not connected per business as the payments decision
   requires. N10 owns payments.
4. **quality** cannot see the outbox and nothing routes drafts to it: its promise "checks drafts before they go out"
   holds only for drafts pasted into its task. Adding a gate would be new product behaviour.
5. **pricing** profitability: no cost data exists in the product (profile has no cost field). Product-promise gap.
6. **beauty .1 instructions** point at the app's appointments while online bookings are in `bookings`; changing
   catalog text needs a release (catalog versions) and changes prompt bytes; left for the catalog owner.
7. **proposals** cannot save or send a quote; followup sees a quote only if the owner records it.
8. Booking (N4), hand-off states (N2), time zones (N3), collections (N1), doctrine/guidance (N6): referenced, not
   duplicated.

## Product promises we still cannot keep (from the code)

- "בודק ... רווחיות" (pricing): no cost input anywhere.
- "בודק טיוטות לפני שהן יוצאות" (quality): not in the send path; only on request.
- "בודק כל ליד ... ומעדכן" (qualifier card + instructions): not for outside leads when asked through the CEO.
- "בקשות ביקורת אחרי טיפול" (beauty .1) for online bookings without the reviews add-on.
- Payments: payment links per business provider (decision §1-2): not built (global provider only).

## Tests run (targeted)

- `npx vitest run server/agents7d13/ server/agents7d14/ server/approvals7d13/ server/economy7d14/requests.test.ts server/agents7d17N7/`:
  25 files, 279 tests passed (after the fix).
- `npx tsc --noEmit -p .`: clean.
- No existing test expectation changed. Studio files not touched.

## Shared files

- `server/modules/tools.ts`: the template reminder-sender set (8 lines) and an exported read-only accessor
  `templateReminderSenders()`.
