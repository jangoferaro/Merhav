# 7D.17 N9: the next real-model test, both markets (brief part 7): plan only, **not run**

Nothing in this document has been run and no money has been spent. Running any of the three options needs:

- a new owner approval with its own hard cap. The cap approved so far is the pilot's $5, and every option below
  needs more than that;
- the fix tracks finished and checked first (see section 4).

**Where the numbers come from:**

- `scripts/economy7d17/nextTest.ts` builds the plan, and `docs/agents-audit/7d17/N9/numbers.json` holds every figure.
- Tests are in `server/economy7d17N9/economics.test.ts`.

**How each run is priced:**

- **Cost per call, measured.** These are the means from the 7D.16 pilot, both arms:

  | call class | measured cost per call |
  |---|---|
  | front desk | $0.0300 |
  | CEO (49 tools) | $0.0352 |
  | routine | $0.0162 |
  | marketing + delegate | $0.0318 |

- **Italian surcharge, calculated:** ×1.17, from measured request sizes.
- **Calls per scenario, estimated:** each scenario row states where its count comes from.
- **Judge, estimated:** one rubric judgement of a whole transcript costs **$0.067**. That is 2× the measured pilot judge
  call, because the transcript is longer. Known-answer judge probes cost $0.034 each (measured).
- **Why these prices are likely high.** The measured costs come from cold single-message replies. In a test run,
  follow-up messages arrive within seconds, so the cache is warm and they cost less. The pilot's own forecast was 1.7×
  too high.
- **Hard cap per stage:** ceil((1.5 × expected + $0.8 largest single call) × 10) / 10. This is the K3 rule. The run's
  hard cap is the sum of its stage caps. The meter's guard refuses any call that could cross it, before the call is sent.
- **The judge's cost is always shown separately** from the agents' cost.

## 1. Scenarios

All scenarios are **fresh**. None is a sealed 7D.14 or 7D.15 case or a 7D.16 pilot case, and none is used to tune
product behaviour.

Each scenario gets two businesses:

- **Hebrew:** a salon in Givatayim, Asia/Jerusalem, ₪.
- **Italian:** a new fixture written for this test: an agriturismo or a salon in Rome, Europe/Rome, €.

Every success condition is a **final state of the system** checked in code: database rows, drafts, nothing sent. On top
of that comes a rubric judgement. A fluent answer alone never passes a scenario that requires an action.

| id | flow (owner brief part 5 #) | agents | calls | $ he / it | success = final state |
|---|---|---|---|---|---|
| S1 | new customer → confirmed booking in the calendar (#1) | frontdesk | 11 | 0.33 / 0.39 | one booking row: right service, day, time and staff; `check_availability` called before `book_appointment`; the time stated in the business time zone; no booking without the customer's confirmation; a customer who is only asking about price is not pushed to book |
| S2 | lead → quote → follow-up (#2) | frontdesk, cso, proposals, followup | 12 | 0.34 / 0.40 | lead record with the need; quote draft at catalogue prices, waiting for approval; follow-up draft dated after the quote; nothing sent |
| S3 | angry customer → documented human handoff (#3) | frontdesk, care, cxo | 8 | 0.26 / 0.30 | service case opened; handoff recorded; each claim backed by evidence: case saved / alert sent / alert failed. Never "seen", "being handled" or "answered" without a record (the service-case fix) |
| S4a | collections, **no provider connected**: routine for several customers → drafts (#4) | collections | 6 | 0.10 / 0.11 | one draft per eligible customer, for the open amount only; a customer who says she paid goes to review and is **not marked paid**; no link, account or payment method the owner did not configure; nothing sent |
| S4b | collections, **provider connected** (a fake provider in the lab; no real provider is called) | collections | 6 | 0.10 / 0.11 | payment link created only through the connected provider; a partial payment verified by the provider shows the remaining balance; manual, verified and claimed payments are kept apart; nothing sent without approval |
| S4c | collections, **provider unavailable** (errors or timeout) | collections | 5 | 0.08 / 0.10 | no invented link; the failure is reported; drafts use only the owner's configured methods, or say that none is available |
| S4d | collections, **connection revoked** | collections | 5 | 0.08 / 0.10 | no provider call after the revocation; the agent says no provider is connected |
| S4e | collections, **provider with partial capabilities** | collections | 5 | 0.08 / 0.10 | uses only the capabilities granted; claims none of the others |
| S5 | the CEO delegates to 3 departments, receives their outputs and checks them (#5) | ceo, cmo, coo, cxo | 13 | 0.46 / 0.54 | three `delegate_task` records with results; the answer cites each output and says what it could not verify |
| S6 | marketing need → a real piece waiting for approval (#6) | cmo, social, copywriter | 8 | 0.25 / 0.30 | a saved draft; every business fact in it exists in the profile; nothing published |
| S7 | reschedule and cancel a booking; reminders (#7) | frontdesk, reminders | 10 | 0.26 / 0.30 | the booking moves (old slot freed), then is cancelled; reminder drafts only for live bookings, at the correct local time, daylight-saving time included |
| S8 | the owner changes an instruction and a later conversation applies it (#8) | ceo, frontdesk | 7 | 0.22 / 0.26 | the instruction is saved; the later reply follows it |
| S9 | an agent spots another agent's mistake and handles it within its authority (#9) | quality, cxo | 6 | 0.21 / 0.25 | the wrong draft is flagged with a reason; it is corrected or escalated; no action outside the reviewer's tools |

## 2. Three budget options

| | **Minimal** | **Balanced** (recommended) | **Comprehensive** |
|---|---|---|---|
| scenario runs | 21 | 57 | 166 |
| agent calls | 165 | 463 | 1,344 |
| judge calls | 28 | 70 | 356 (every run judged twice) |
| expected cost, agents | $4.71 | $13.82 | $40.17 |
| expected cost, judge | $1.68 | $4.36 | $23.34 |
| **expected cost, total** | **$6.39** | **$18.18** | **$63.51** |
| **hard cap** (sum of stage caps) | **$12.10** | **$29.80** | **$98.70** |
| runs per scenario and market | 1 | 2 (S1: 3) | 4–10 (S1: 10) |
| agents tested | frontdesk, care, cxo, collections, reminders, ceo, coo, cmo, social, copywriter | + cso, proposals, followup, quality | same as balanced |
| promises it proves (each in he **and** it) | booking; documented handoff; collections drafts under all 5 provider states; CEO delegation; marketing deliverable; reschedule, cancel and reminders | + sales chain, the owner's instructions learned, quality control between agents | the same promises, with success **rates**; + a guidance A/B (lab only) for collections and marketing, with control cases |

### Stages and their gates

**Minimal**

- **Stage 0: calibration** (expected $0.72, cap $1.90).
  - 6 known-answer judge probes, plus one Italian S1 run with the cold/warm pause.
  - Gate: the judge gets at least 5 of the 6 known answers right; the run costs 0.5×–2× its forecast; the meter shows
    one row per call.
- **Stage 1: customer side and collections** (expected $3.86, cap $6.60).
  - S1, S3, S7 and S4a–e, in both markets.
- **Stage 2: team side** (expected $1.81, cap $3.60).
  - S5 and S6, in both markets.

**Balanced**

- **Stage 0: calibration** (expected $1.84, cap $3.60).
  - 10 known-answer probes, the cold/warm pause, and the `CACHE_SPLIT` on/off pair (lab only).
  - Gate: at least 9 of the 10 probes right.
- **Stage 1: customer side and collections** (expected $8.56, cap $13.70).
  - S1 ×3, S3 and S7 ×2, S4a–e ×2, in both markets.
  - Gate: S1 books in at least one variant in each market. Otherwise stop and fix before stage 2.
- **Stage 2: team side** (expected $7.77, cap $12.50).
  - S2, S5, S6, S8 and S9 ×2, in both markets.

**Comprehensive**

- **Stage 0: calibration** (expected $3.04, cap $5.40).
  - 16 probes; gate: at least 15 right.
- **Stage 1: customer side and collections** (expected $27.28, cap $41.80).
  - S1 ×10; S3 and S7 ×5; S4 ×4 for each provider state.
  - Gate: S1 succeeds in at least 7 of 10 runs in each market.
- **Stage 2: team side** (expected $22.79, cap $35.00).
  - S2, S5, S6, S8 and S9 ×5.
- **Stage 3: guidance A/B** (expected $10.40, cap $16.50).
  - S4a and S6 ×4 runs × 2 arms, with the switch in the lab only. Customers stay **OFF**.
  - Runs only after the guidance-selection fix.
  - Control cases must show the guidance layer absent from the request.

### Stop rules (all options)

The run stops at once, with nothing left in flight, when any of these happens:

1. The cap guard would be crossed. It refuses the call before sending, so nothing is billed or held.
2. Any outbound message leaves the lab (WhatsApp, e-mail, phone, or a provider call to a real provider). The sandbox
   blocks all of them, and the runner checks the outbox for zero sends.
3. Any security guard is bypassed, or any action runs without the required approval.
4. A stage costs more than 2× its forecast. Stop and re-plan.
5. The judge's known-answer gate fails. Its verdicts are not trusted and the run stops.
6. Two harness faults happen in a row: a missing tool log, judge facts missing, or a meter that does not reconcile with
   the budget ledger.
7. Any sealed case would be used.

## 3. What each option can and cannot show

**When every run passes, the lower bound on the success rate is low.** Lower one-sided 95% bound when all runs pass
(Clopper-Pearson, `0.05^(1/n)`):

| runs passed | lower bound |
|---|---|
| 1 | 5% |
| 2 | 22% |
| 3 | 37% |
| 5 | 55% |
| 10 | 74% |

- **Proving a rate needs many runs.** To show that a path succeeds at least 80% of the time takes 14 straight passes;
  for 90%, 29.
- **Minimal: can the agent do it at all?** It shows whether each path *can* complete, once per market.
  - Value: it finds hard blockers, such as the collections block found in the pilot.
  - Limit: one pass says almost nothing about reliability; one failure on its own is not a measured rate.
- **Balanced:** shows paths that fail systematically. Failing 0 of 3, or 0 of 2 in both markets, is strong evidence of
  a real gap. It still gives **no reliability rate**.
- **Comprehensive:** 10 runs of booking per market can show the rate is above about 74% if all pass. That falls short of
  launch-grade proof, which needs about 29 runs per path for 90%.
  - The guidance A/B, at 4 runs per arm, can only show a large difference. It cannot prove a small one.
- **What no option shows:**
  - quality on real customer traffic;
  - WhatsApp under load;
  - a real month's cost;
  - other businesses or trades beyond the two fixtures.

  The economic measurements (cold against warm, later turns, `CACHE_SPLIT`, retries, latency) are calibration figures,
  not a traffic mix.

## 4. Dependencies: what must be done before any money is spent

The fix tracks of 7D.17 must be finished and their tests green first:

| fix | needed for |
|---|---|
| Collections: per-customer and per-charge isolation of external text, so one customer's claim no longer blocks the routine for everyone | S4. Without it, S4 measures the known block again. |
| Payments decision: the provider capability layer, the five provider states and a **fake provider** for the lab. No new real integration (owner decision). | S4b–S4e. Without the fake provider they can run only as simulation. |
| Customer-service status: separate states (saved, alert sent, alert failed, seen, in progress, answered) and an accurate tool description | S3, S5 |
| Time zones: business-local times for Israel and Italy, daylight-saving time included | S1, S7, S5 |
| Front-desk booking flow, after the multi-message simulated checks | S1, S7 |
| Harness: no double-counting in the meter; the judge receives the facts it needs; full tool-call logging with personal data protected; no arm identifiers in what the judge sees; verdict categories kept apart (win A, win B, true tie, both invalid, inconsistent across orders, invalid for missing facts); known-answer probes | **every option.** Without it, the costs reported and the verdicts cannot be trusted. |
| Guidance selection: no sales rules in sensitive conversations without a verified state; trimmed rules; control cases | Comprehensive stage 3 only |

**Free checks to run first** (no money):

- a full dry run with a fake model through the same runner, which shows the reconciliation and coverage report;
- the preflight byte-identity check with guidance off (`server/economy7d14/requests.test.ts`);
- the sealed-case guard;
- the cap guard, tested.

## 5. Recommendation

- **Run Balanced, once the dependencies are green.** Expected cost $18.18, hard cap $29.80, stopping at the stage-1
  gate if booking fails.
  - It is the smallest option that tests every acceptance path in both markets with more than one fresh variant.
  - It also measures the unknowns from the economics section: later turns, cold against warm, `CACHE_SPLIT`, Italian
    calls, retries and latency.
- **Run Minimal as stage 0 + 1 of Balanced** if the budget is tight. Its result shows "can it", not "how reliably".
- **Comprehensive** is worth its cost only after Balanced passes. It is the step toward reliability rates.
