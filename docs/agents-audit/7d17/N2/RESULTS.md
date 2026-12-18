# 7D.17 N2: customer service hand-off states (owner brief, part 1-ב)

Base 4f3e541. Local only, fake model, dummy data, no network, no money. Level: **code-proof** (what the system records
and what the model is GIVEN). It does not prove what a real model writes from it.

## The defect (7D.16 pilot, FINDINGS §1)
- `list_service_cases` description said "owner_notified false: the notice failed, so nobody has it yet"
  (server/modules/tools.ts). The CEO turned that into "nobody saw it", while the case was saved in the team inbox,
  marked `mode='human'`, logged and retried.
- `handoff_to_human` (failed notice) always said "If they have not given a phone number or e-mail, ask for one",
  so the front desk asked a WhatsApp customer for the number the channel already had.

## What changed (product)
| File | Change |
|---|---|
| server/modules/handoff.ts | `handoffRecord()` new: six states from existing evidence only; `markHandoffSeen()` new; `knownContact()` new; `handoff_to_human` result texts rewritten (see below). |
| server/modules/serviceCases.ts | each case gets `record` (from `handoffRecord`); `owner_notified` now derived from it (same values: true / false / null). Time formatting untouched (N3 area). |
| server/modules/tools.ts (**shared, studio-frozen file**) | `list_service_cases` description only. |
| server/routes/inbox.ts | GET /api/inbox/:id (a signed-in person opening the case; the notice link leads there) records `handoff_seen_at`. API keys are not recorded. |
| server/db.ts | `conversations.handoff_seen_at INTEGER` (addColumnIfMissing). |

### The six states and their evidence (`record` in each list_service_cases case)
| Owner's state | Field | Evidence used | Without evidence |
|---|---|---|---|
| פנייה נשמרה | `request_saved: "yes"` | `conversations.handoff_at` set (case in the team inbox) | no `record` (not a hand-off) |
| התראה נשלחה | `owner_notice: "sent"`, `owner_notice_via` | `action_results` handoff.notify SUCCESS (provider accepted; incl. a later successful retry). Not "read". | — |
| התראה נכשלה | `owner_notice: "failed"`, `owner_notice_retry: retrying/stopped` | handoff.notify FAILED (needs_human, <24h → retrying) | `owner_notice: "no_record"` (older data), `owner_notified: null` |
| הפנייה נצפתה | `seen_by_team: "yes"` | `handoff_seen_at >= handoff_at` (a person opened it in the inbox after this hand-off) | `"unknown"` (never "no": the owner may have read the e-mail/WhatsApp notice) |
| הפנייה בטיפול | `in_handling: "yes"`, `handled_by` | a team message (author set) after the hand-off, or the team closed it / gave it back (only setMode via the inbox changes mode) | `"unknown"` |
| הלקוח קיבל תשובה | `customer_answer` | team reply + outbox row status: `sent` / `waiting_to_send` / `send_failed`; widget `in_chat`; phone `stored_only`; no outbox row `unknown` | `"none_recorded"` (no reply here; the team may have answered another way) |

"sent" is never "read by the customer" and `in_chat` is never "seen by the customer": the product has no such evidence.

### Tool result text of `handoff_to_human` (runtime text, not in the first-request bytes)
- Reached, before: `Handed off. Tell the customer, in one short sentence in their language, that a person from the team will continue here soon.`
- Reached, after: `Handed off: the request is saved in the team's inbox and the owner was notified (<channels>). A notice that went out does not mean a person has read it yet. Tell the customer, in one short sentence in their language, that a person from the team will continue here soon.`
- Failed, before: `... The request is saved in the team's inbox and the notice will be retried. Tell the customer honestly ... If they have not given a phone number or e-mail, ask for one.`
- Failed, after: `... The request is saved in the team's inbox, where the team sees it when they open the app, and the notice will be retried. It is not known whether anyone has seen it yet: do not say that nobody saw it, or that someone did. Tell the customer honestly ... ` + either `The customer's <WhatsApp number | e-mail address | phone number> is already known from this conversation: do not ask for it.` (whatsapp with a number, e-mail with an address, phone with a caller number) or the old ask (website chat, withheld caller).
- Kept on purpose: "could not reach the owner", "Handed off" prefix (existing tests F03, handoff.test), no "will continue here soon" on failure (f4).

## Request bytes changed (agents' first request, guidance layer OFF)
- Only `list_service_cases.description`: 481 → 979 characters (+498, about +125 tokens, **estimated** at ~4 chars/token)
  per request of every role that has the tool.
- 78 of 122 baseline keys changed: web + routine of analyst, care, ceo, cmo, collections, coo, cso, cxo, email, followup,
  kb, pricing, proposals, qualifier, quality, reminders, reputation, retention, setter, suppliers (he and it; CEO web only).
  List: `changed-request-keys.json`. Front desk (whatsapp, widget) and all other keys unchanged.
- Proof that nothing else changed: substituting the old description back into the captured requests restores all
  122 hashes (`only-description-proof.json`, measured by a throwaway fake-model capture).
- Baselines updated with this reason: docs/agents-audit/7d14/T3/requests-before.json and
  docs/agents-audit/7d15/baseline/agent-requests.json (identical files; note appended to BASELINE.md).
- Not changed: handoff_to_human description, system prompts, releases.ts guidance texts (they reference
  `owner_notified false`, which still exists with the same meaning).

## Tests (failing first)
- server/agents7d17N2/handoffStates.test.ts (21, he+it, different data): failed but saved; sent; retried → sent; seen
  (session yes, API key no); seen before a re-hand-off does not count; in handling (closed by team); answered on
  WhatsApp (queued → sent from outbox); answered in website chat; unknown (no notice record); no contact ask on
  WhatsApp/e-mail/phone, ask on widget; description no longer says "nobody has it".
- server/agents7d17N2/handoffTurns.test.ts (4, fake model, whole installed team, he+it): front desk on WhatsApp
  calls handoff_to_human → the tool_result the model reads next; an owner-side role calls list_service_cases → the
  definition and the result.
- server/agents7d17N2/inboxSeen.test.ts (1, HTTP, it): unknown → list view alone is not "seen" → opening the case → yes.
- Before the fix: `tests-before-fix.log` (21/21 failed), `turns-before-fix.log` (4/4 failed). After: `tests-after-fix.log` (26/26).
- Regression (targeted): handoff, F03, F17, f4-handoff, 7d13 serviceCases/crossDept/promises/upgrade, 7d12
  handoffViaManager/reach/templates, 7d14 acceptance/agentsDump, requests (baseline), guidance turns/registry/stages,
  sealed, trial, tenant, forget, authz matrix, authority, staffLimits, reviews, abuse: all pass. `npx tsc --noEmit -p .`: clean.

## Known failure caused on purpose: server/agents7d16M3/pilot.test.ts (2 tests)
The 7D.16 pilot freeze (arm A snapshot, recorded on code 4ff5603) refuses because arm A's first request changed on
the cases whose roles have `list_service_cases` (he-ceo-crossdept, he-ceo-feedback, he-ceo-mistake,
he-collections-routine, he-reminders-routine, he-cmo-initiative, he-setter-combined; `pilot-freeze-after.log`).
It passes on 4f3e541. This guard does its job: the 7D.16 freeze is history and must not be silently rewritten. Any
product fix of 7D.17 that changes request bytes trips it. **Integrator decision**: a new freeze for the next real
test (part 7), not an edit of the 7D.16 snapshot. Not changed by N2.

## Shared / frozen files
- server/modules/tools.ts is in the studio freeze (runtime group): one description string changed. The integrator
  must re-run the studio regression and refreeze.
- server/db.ts: one addColumnIfMissing line.

## Proven / not proven
- Proven (code): the record separates the six states; no state is reported without its evidence; unknown stays
  unknown; the model is given that text in real turns (fake model); the WhatsApp/e-mail/phone customer is not asked
  for contact details the channel has.
- Not proven: that a real model reports these states correctly to the owner (needs a real-model run); the owner's
  "seen" depends on opening the case in the app: a browser tab left open on that conversation records a new
  hand-off of it as seen within 8 s (Inbox polls). The e-mail/WhatsApp notice itself has no read receipt, so a case
  read only from the notice stays "unknown".
- Not touched: the morning brief/business_snapshot count `waitingForYou` (mode='human' count; it makes no seen/notice
  claim), the owner's action-results block (its handoff line is accurate: "waits in the inbox; the notice is retried").

## After merging N1 (cd2437c)
Merged cleanly (N1 touches agents.ts, paymentTools.ts, payments.ts, mcp.ts; no overlap). Re-run: agents7d17N2 (26),
requests baseline, guidance turns (43, with `--testTimeout=60000`: at load ~14 on 4 CPUs the first capture exceeds the
5 s default; no assertion failed), N1 collectionsIsolation, 7d13 serviceCases, f4-handoff: all pass. tsc clean.
The baseline hashes did not need another update after the merge.
