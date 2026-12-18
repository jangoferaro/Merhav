# 7D.14 T3: the economic architecture (track 3)

Everything here ran locally. There were no paid calls, no network, no keys, no push and no deploy. No default model changed: every route keeps its model until it is listed in `ROUTES_PROVEN`. No price or allowance changed.

**Labels:**
- **measured**: characters of the real request the product assembles, captured from a fake model.
- **calculated**: derived from measured sizes, list prices and stated rules.
- **estimated / assumed**: a planning assumption.

None of the dollar figures below was billed. None of them is a measured spend.

> **For the integrator: runtime and frozen-group files changed.**
> - `server/llm.ts` gains `systemParam` / `cacheSplitOn` and a `systemTail` option on the loop. With `CACHE_SPLIT` unset, every request is byte-identical to before. This is proven per agent and channel in both markets (`requests.test.ts`).
> - `server/modules/agents.ts` (system-prompt assembly, budget hand-off) and `server/scheduler.ts` (routine precheck) also changed.
> - The 7D.12 fingerprint sha will change. Re-run the studio regression.
> - The designer is excluded from the split: its requests are byte-identical with the flag on too (asserted in the test).
> - No frozen studio file was touched (designer prompt/tools, `visual*`, knowledge, critic).
> - `env.ts`, `budget.ts`, `outputBudget.ts` and `spendGuard.ts` are unchanged.

## 1. What was built (each change has tests; all are off by default or inert without a cap)

| # | change | flag / default | what changes when on | evidence |
|---|---|---|---|---|
| A | **CACHE_SPLIT**: the system prompt goes in two blocks. The stable part (role, owner instructions, rules, style, preferences, product facts, company map) carries a cache breakpoint. The volatile part comes after it: today's date, the known customer's details, the owner's open items (needs, errands, interview, preference ids). Order stays tools → system → messages. The loop's top-level automatic cache still covers the conversation (2 of 4 breakpoints). `CACHE_SPLIT_TTL=1h` sets the 1-hour cache on the stable block. | `CACHE_SPLIT=1`, **off** | Two customers of the same agent share the tools + stable prompt prefix byte for byte. Today each new conversation writes it again (the automatic breakpoint sits after the unique tail, so nothing is read across conversations). The model sees the same paragraphs; only the date sentence moves to the end. | `server/economy7d14/requests.test.ts` (3 tests). Flag off: 122 agent×channel requests (he + it) hash-identical to the pre-change code (`requests-before.json`, captured from HEAD de1694d). Flag on: breakpoint on the stable block only, no date or customer detail before it, the same paragraphs as before, same tools. Designer unchanged. |
| B | **ROUTINE_PRECHECK**: code checks before a paid routine run, conservative. Only five routines are checked; an unreadable table means "run". | `ROUTINE_PRECHECK=1`, **off** | **follow-up**: no records at all → skip. **Collections**: no records and no payment request ever → skip. **Reminders**: no stay arriving in 48 h, no records, and no booking in 48 h, unless code already reminds bookings (the default). **Weekly report and CEO brief**: nothing new in 7 days (records, bookings, stays, payments, messages) → skip. Each skip is logged in the activity with its reason (he/it), at no cost. | `server/economy7d14/routinePrecheck.test.ts` (5 tests): an empty business skips; any lead, booking, stay or message makes it run; a missing table means run; flag off makes the paid call as before; he and it log lines. |
| C | **A customer is never dropped by the money cap.** Before: if a `business_month` (or task/system) cap refused the first call of a customer turn, WhatsApp answered "temporary issue", the widget answered "something went wrong", and nothing was handed over. Now the customer gets the plan's holding reply ("a team member will get back to you") and the conversation is handed off with the reason, as when AI replies run out. | always on; changes behaviour only when a cap refuses | It makes a per-business cap usable as loss protection without silently cutting service. No cap is set by default, so nothing changes today. | `server/economy7d14/budgetHandoff.test.ts` (4 tests). Written failing first: he and it get the holding reply with no model call and the conversation handed off. With no cap the turn runs. An owner request over the cap still gets the budget error. |
| D | **Margin model and scenarios**: per-turn cost from measured request sizes and the API cache rules, then 60/70/75/80% for every plan in both markets, for a realistic usage and a heavy usage (every allowance used). | script | none | `server/economy7d14/margins.ts`, `margins.test.ts` (4 tests), `scripts/studio-lab/phase7d14/T3/print-margins.mts` → `MARGINS.md` |

Tests run (targeted):
- `server/economy7d14/*` (16 tests).
- Regression on the files touched: metering, precedence, loopSavings, agents7d13/ledger, platform, outputBudget, budgetPaths7d5, economy, handoff, i18n, routineApproval, agentLimit, promises (all pass).
- `npx tsc --noEmit -p .` is clean.

## 2. Measured request sizes (fake model, fresh demo business; `request-sizes.json`)

| request | tools (count / chars) | system chars | tokens (calculated at 3.8 and 3.0 chars per token) |
|---|---|---|---|
| front desk, customer on WhatsApp (he) | 12 / 5,865 | 5,918 (it: 7,762) | ~3,500 |
| CEO, owner in the dashboard (he) | 49 / 26,361 | 11,844 (it: 14,055) | ~10,900 |
| lead follow-up routine (he) | 15 / 9,033 | 3,724 | ~3,600 |
| designer (he) | 36 / 34,388 | 5,091 | ~10,700 |

- A real business adds a profile, owner instructions and preferences. That is assumed at +1,500 tokens.
- **Finding (calculated):** the first call of a customer turn reads about 5K tokens, not 15K. With the loop's own cache, later calls read at 0.05×. On Opus a customer turn comes to about **$0.052**: about 57% is output (reply + thinking at effort medium), and the rest is cache writes.
  - 7D.13 E assumed $0.090 uncached.
  - The cache-read share is **not measured**: no local test can see `cache_read_input_tokens`.
  - Track T2 is decomposing the $424 forecast against this.

## 3. The 13 options, checked against the code

Savings are calculated per month on the realistic profiles in `MARGINS.md` unless marked estimated.

| # | option | exists today | missing | saving | quality risk |
|---|---|---|---|---|---|
| 1 | deterministic actions in code | Day-before booking reminders from a template every 4 minutes (`booking.prepareReminders`, one per booking via `reminderKey`). Opt-out "STOP / הסרה / cancellami" with no model (`public.ts`). A short "ok" that only fetches waiting messages gets no reply. AI-allowance exhaustion gets a holding reply + handoff. Code closing of a job out of budget (`closeInCode`). Local design routes (resize, fitting, checks). | The reminders **routine** repeats what code already does for bookings: its model call is paid daily while its drafts are de-duplicated away. Precheck B now covers it (flag). Payment reminders come from templates too (`renderReminder`). | Reminders routine skipped where code reminds and there are no records/stays: ~$0.12 per run, ≤$3.6 per business per month (calculated). | Low. The customer still gets the code reminder; its text has no "what to bring" line, which the routine's draft could add. Owner decision. |
| 2–5 | routing by complexity, cheap models, strong models, escalation | `economy/routing.ts`: 74 named routes, tiers, candidates; `ROUTES_PROVEN` switches a route only after proof; `CUSTOMER_MODEL` / `PHONE_MODEL` env. Every unproven route stays on Opus (`callSites.test.ts`). | **No runtime escalation**: nothing moves a turn from a cheap model to Opus mid-turn on a money action, a complaint, a handoff or a refusal. Not built: building it is only worth it once a cheap model passes E1. Design: a cheap first call, then escalate to the strong model before any tool in `APPROVAL_TOOLS`/money tools runs, on `handoff_to_human`, or on refusal; one model per conversation so caches are not split. | Customer turns on Sonnet: Business model cost $273 → $155; on Haiku → $74 (calculated, **needs E1 proof**). | High until proven. A cache is per model, so switching models mid-conversation re-writes the prefix. |
| 6 | cache for stable instructions and business knowledge | The loop sends top-level automatic caching: later calls of a turn read earlier ones, and so does the next turn of a conversation within 5 minutes. Tool order is deterministic. The system prompt was one string ending with the date and, for known customers, their details. | **Built: A (CACHE_SPLIT)**, off by default. Lets every conversation of an agent read the shared prefix. | Business: $273 → $245 (5 min) or $225 (1 h). Pro: $85 → $83 / $77. Starter: no gain; 1 h costs $1 more (few warm hits). All calculated. Suggest 5 min for all, 1 h only for busy agents (future: choose by traffic). | None to the text: the same paragraphs, the date moved to the end. Needs one cheap paid check that `cache_read_input_tokens` > 0 across two conversations. |
| 7 | retrieve only what is relevant | Knowledge is fetched on demand (`search_knowledge`), not injected. `customerContext` is capped (5 bookings, 5 records). History is trimmed (40 customer / 120 team messages). Memories and profile are injected whole (small). | Nothing urgent found. | — | — |
| 8 | fewer tool definitions sent | Tools are built per agent permission, per channel (customer-safe set: 12 for the front desk on WhatsApp vs 20 in the dashboard), and per stage for the designer. | The owner-facing CEO sends 49 tools (26K chars, ~6.9K tokens) on every request. Candidates for deferral: domains, launch, interview, nudges, errands, Gmail. Tool search / `defer_loading` would cut cold writes. Not built: it changes how the model finds tools, so a paid check of tool choice is needed. | ~$0.035 per cold owner turn × 30–200 turns = $1–7 per month (estimated). | Medium: a deferred tool may be missed. |
| 9 | needless hand-offs between agents | `MAX_DELEGATIONS` 6 per request, `PEER_MAX` 2, peers only in 5 creative kinds, no second-hand delegation. Each hop is a full turn (prefix written again). | The weekly CEO brief asks every department head for an update: 4–6 hops. A code-built data block (`business_snapshot`) could feed one CEO call instead. Prompt/product change, not built. CACHE_SPLIT makes repeated hops to the same specialist within 5 minutes read their prefix. | ~$0.15–0.25 per weekly brief (estimated). | Medium: the heads' own judgement is lost. |
| 10 | no paid routines without new data | None. Routines ran on schedule whatever the data (they are installed **disabled**: `enabled=0` in `team.ts`; 7D.13 E's profiles assume they are on). | **Built: B (ROUTINE_PRECHECK)**, off by default. | A business with no records or activity: up to $7.2/month (2 daily routines) + weekly reports (calculated per skipped run: $0.12 daily, $0.24 weekly). A business with data: $0. | Low by construction (raw-material checks only). The owner sees a "did not run, no cost: <reason>" line instead of a model report. Owner decision. |
| 11 | reuse valid outputs and decisions | Design production is idempotent per brief. Drafts are de-duplicated (reminders, follow-ups withdrawn when the customer writes). A refused tool input is kept as a draft and the fix sends only the failing fields (7D.5-D). A picture already seen is not resent. Cache reads within a turn. | Nothing further found that is safe without product decisions. | — | — |
| 12 | one call instead of several | The morning brief is one structured call. | `wa-tighten` re-writes an owner WhatsApp reply over 650 characters in a second call. The channel note already asks for 2–6 lines. Measuring how often tighten fires (metering report) comes first. | ≤ $1.4 per month (calculated from 7D.13 E). | Low. |
| 13 | no re-charges on technical failures fixable in code | SDK errors are not retried by the loop (the SDK retries 429/5xx itself, unbilled). A budget refusal is never retried as a broken stream. Invalid tool input goes back to the model as an error with the draft kept. A structured answer that does not parse is an error, not a blind retry. | The loop re-issues the whole call up to 2 times on an unparseable streamed tool input (each re-issue is paid). A failed try is settled in the ledger at its worst case (counts against caps, not real money). Neither was changed: no measured frequency yet. The metering report's `basis=estimated` ledger rows will show it. | unknown (estimated small) | — |

## 4. Margin scenarios (full tables in `MARGINS.md`)

What a business may cost, for everything, at each gross margin (calculated from plan prices before VAT; FX assumed ₪3.6/$, $1.08/€, Israeli VAT 18% removed):

| plan | he: 60 / 70 / 75 / 80% | it: 60 / 70 / 75 / 80% |
|---|---|---|
| Starter (₪169 / €39) | ₪57 / ₪43 / ₪36 / ₪29 | €16 / €12 / €10 / €8 |
| Pro (₪399 / €89) | ₪135 / ₪101 / ₪85 / ₪68 | €36 / €27 / €22 / €18 |
| Business (₪949 / €199) | ₪322 / ₪241 / ₪201 / ₪161 | €80 / €60 / €50 / €40 |

**Realistic usage, all calculated.** The 7D.13 E profiles: small on Starter, medium on Pro, busy on Business. Every routine is on. Margin after model, services (unverified prices), WhatsApp fees ($0.005 per message, unverified), card fees (2.5%, assumed) and compute ($1, assumed):

| plan (he) | today | + CACHE_SPLIT | Sonnet for customer/phone/routines (proof) | Haiku for customer/phone (proof) |
|---|---|---|---|---|
| Starter | 12% | 12% | 37% | 51% |
| Pro | −15% | −13% | 19% | 43% |
| Business | −57% | −45% | −5% | 31% |

Italy is within ±7 points.

- **70% is not reached in any configuration, and is not presented as reachable without proof.**
- Model money left at 70% after services and fees: Starter ~$6, Pro ~$5. For Business it is negative: its assumed services (200 phone minutes ≈ $16, 150 voice minutes ≈ $15) and WhatsApp fees ($36) alone exceed 30% of revenue. Without the WhatsApp fee assumption, Business still leaves only ~$24.
- **What would reach 70%, together** (each needs proof or an owner decision):
  1. A cheap model for customer turns (E1).
  2. The routine and candidate routes on their candidates (E2–E4).
  3. Fewer output tokens per customer turn. Output is ~57–77% of a turn on Opus, so effort `low` or a length bound would need a blind test.
  4. Owner requests (`agent-team`, ~$0.14 a turn, 49 tools) on a cheaper route with escalation.
  5. The service and fee prices confirmed at the source (they move Business by ~35 points).

**Heavy usage** (every allowance used): every plan loses money in every configuration (−11% to −140%). **Loss protection** needs a per-business monthly cap (§4 of `MARGINS.md`). These are values for the owner, not set:
- Starter: $25–27 for "never a loss" (heavy model cost today: $66).
- Pro: $48–50 (today: $179).
- Business: $101–109 (today: $372).

With change C, a capped business's customers get the holding reply and a person; they are not left with "temporary issue". Degrading to a cheaper model before the cap would be gentler. That needs E1 proof first.

## 5. What is not proven

- Every number in §4 comes from assumptions: traffic, turn shape, output length, chars per token, services, fees, FX. Replace them with `GET /api/admin/costs` (7D.13 E metering) after a real month.
- Cache hits are not measured. CACHE_SPLIT's gain needs one paid check: two conversations of one agent within 5 minutes, then read `cache_read_input_tokens`. Estimate: under $0.10.
- The precheck and the budget hand-off change what the owner and a capped customer see. A flag or a cap value is the owner's decision.

## 6. Recommendation

1. Approve one small paid check (≈$0.10 cap) that CACHE_SPLIT really reads the shared prefix, then turn it on (5-minute TTL). It does not change the model or the text.
2. Decide whether to turn on ROUTINE_PRECHECK (no paid runs on empty or quiet businesses). Consider retiring the reminders routine where the calendar's code reminders are on.
3. Run E1 (customer turns on a cheaper model, $6 cap). It is the only lever that moves margins by tens of points. Add a blind test of effort `low` for customer replies, since output dominates.
4. Verify the WhatsApp/Twilio, voice and card-fee prices at the source. At 70% they decide whether Business can be profitable at all.
5. Set per-plan `business_month` caps as loss protection: values in `MARGINS.md` §4, the owner's decision.

Files:
- `server/economy7d14/` (capture.ts, margins.ts and 4 test files)
- `server/modules/economy/routinePrecheck.ts`
- `server/llm.ts`, `server/modules/agents.ts`, `server/scheduler.ts`
- `shared/i18n/{he,it}.ts` (5 keys each)
- `scripts/studio-lab/phase7d14/T3/print-margins.mts`
- `docs/agents-audit/7d14/T3/` (RESULTS, SUMMARY.he, MARGINS, request-sizes.json, requests-before.json)
