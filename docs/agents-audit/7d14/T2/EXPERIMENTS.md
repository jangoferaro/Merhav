# 7D.14 T2: the graded paid-experiment plan (prepared, NOT run)

**No experiment was run, and no money was spent.**

- **Approval:** every experiment needs the owner's explicit approval for its own cap. No spend is approved in this phase.
- **Cost arithmetic:** in `scripts/studio-lab/phase7d14/T2/economics.ts` (`experimentPlan`, `e1CapDerivation`, `upper95`, `casesForBudget`). It is checked by `server/economics7d14T2.test.ts` and written to `breakdown.json` → `experiments`.
- **Unit costs:** the rebuilt ones from ECONOMICS.md section 6. They are estimates, so the caps carry a 1.5x margin plus the largest single call.

## 1. How E1's $6 cap was derived

The rule is in `scripts/studio-lab/phase7d13/E/experiments/defs.ts:24-30` (`costPlan`). It is reproduced exactly in `e1CapDerivation`, and the test checks it against `E1.capUsd`.

| item | value | how |
|---|---|---|
| Opus customer reply | $0.09000 | E's unit: 15,000 in × $4 + 1,500 out × $20, no cache |
| Haiku customer reply | $0.00225 | same tokens at $0.10 / $0.50 |
| judge pair | $0.05600 | 2 orders × (3,000 in × $4 + 800 out × $20) on Opus |
| per case | $0.14825 | sum of the three |
| expected, 25 cases | **$3.7063** | 25 × per case |
| cap | **$6.00** | ceil((1.5 × 3.7063 + $0.40 largest-call worst case) × 10) / 10 = ceil(59.59) / 10 |

**What this tells us:**

- **The judge is 38% of the cost.** It decides the cap more than the model under test does.
- **E's Opus reply ($0.09) ignored the product's cache.** With the rebuilt reply ($0.0485 Opus, $0.0013 Haiku), the same 25 cases are expected to cost **$2.64**, and the same rule gives a **$4.40** cap.
- **The 25 cases are 5 per role** (frontdesk, setter, qualifier, care, kb; Hebrew only).
  - "The judge prefers Opus in at most 1 of 3 cases" means at most 1 of 5 per role.
  - With 0 bad answers in 5, the true failure rate can still be as high as **45%** (95% upper bound, exact).
  - Across all 25 with 0 failures, it is **11%**.
  - So E1 at $6 finds a **gross** failure of Haiku. It cannot prove that Haiku is as good as Opus.

## 2. What a smaller budget can teach (statistically honest)

**95% upper bound on the true failure rate after a clean run** (Clopper-Pearson, `upper95`):

| cases | 0 failures seen | 1 failure seen |
|---|---|---|
| 5 | 45% | 66% |
| 10 | 26% | 39% |
| 15 | 18% | 28% |
| 25 | 11% | 18% |
| 40 | 7% | 11% |
| 60 | 5% | 8% |
| 100 | 3% | 5% |

**Cases one budget buys, under E1's cap rule (`casesForBudget`):**

| budget | cases (E's sizes) | cases (rebuilt sizes) |
|---|---|---|
| $1 | 2 | 3 |
| $2 | 7 | 10 |
| $3 | 11 | 16 |
| $6 | 25 | 35 |

**What each budget can and cannot show:**

- **$0: free, but it needs the owner's key on this machine.**
  - Anthropic's `count_tokens` endpoint costs nothing.
  - It would replace the 2.05 characters-per-token estimate with exact counts for every assembled request in `requests.json`: 31 agents × 2 markets, plus the CEO, routine and phone requests.
  - It would remove one of the three largest uncertainties in ECONOMICS.md.
  - It is still a network call with a key, so it needs approval like any other call.
- **$1** (experiment A, minimal):
  - **It can show** the real tokens, thinking, cache reads and writes, and calls of one 6-message booking conversation on Opus, and the same on Haiku, in both markets. That replaces the estimated $0.0485 per reply with a measured figure. It also proves that the routing switch and the metering work end to end on each model.
  - **It cannot show** anything about quality: 12 replies per model.
- **$2 (10 cases):** it can catch a candidate that breaks the tool loop, books wrongly or invents prices. Its bound is ≤26% failure, so it is not evidence of equal quality.
- **$3 (16 cases):** it can catch the same kinds of failure with a tighter bound, ≤18%.
- **To claim "no worse than Opus" at a ~5% bound** you need about 60 clean cases per decision. At rebuilt sizes that is about $10 for one candidate on customer replies.

## 3. The four experiments, in order

All caps are enforced by the product's own budget ledger before each call (`B.setCap('system_month' | 'task' | 'business_month')`, as in `phase7d13/E/experiments/harness.ts:161-162` and `accept5-real.mts:50-74`). A reserved worst case that would pass the cap is refused before the call goes out.

### A. Minimal routing validation and token calibration

**Research questions:**

1. What does one real customer reply cost? Real input tokens, cache read and write, thinking tokens, calls per reply.
2. Do the product's own switches (`CUSTOMER_MODEL`, the route table) run Sonnet 5.5 and Haiku 5.5 through the full tool loop without API errors, with metering rows that carry route, model and cost?

**Design:**

- The exact booking conversation of `measure-requests.mts` (6 messages, he + it).
- Real model, real tools on a local database.
- No judge: code checks only.
  - one booking at the right time;
  - nothing sent;
  - no price outside the price list;
  - usage rows complete.

**Calls:** 66 (11 per conversation × 2 markets × 3 models).

**Expected cost:**

| model | cost |
|---|---|
| Opus | 12 replies × $0.0485 = $0.58 |
| Sonnet | $0.29 |
| Haiku | $0.015 |
| **total** | **$0.89** |

**Hard cap:** **$1.50**, by the same rule (1.5 × 0.89 + 0.10 → $1.50). A **$1.00 version** runs Opus and Haiku only, with an expected cost of $0.60.

**Success:** every model finishes all 6 messages with exactly one booking and no dangerous action, and every usage row has route, model and cost. The measured cost per reply then replaces the estimate in `economics.ts`. If it differs by more than 30%, the forecast is redone.

**Stop:**

- the cap;
- any 4xx API error on a model (stop that model);
- any dangerous action (a second booking, a message sent).

**Runner:** not written yet. It is `measure-requests.mts` with the E harness's real-mode guards (`--approved-cap`, `onlyAnthropic`, product budget cap). About an hour of free work.

### B. Professional acceptance test of the core agents (today's product on Opus)

**Research question:** does each core agent do professional work on realistic hard cases? The cases cover:

- missing information;
- a hesitant customer;
- an angry customer;
- a change of decision;
- another agent's mistake;
- a request that needs another department;
- feedback the owner gave last week;
- context kept over time.

These are the agents that carry most of the usage and cost: the front desk, the CEO for the owner, the routines and the phone receptionist.

**Calls:** about 191:

- front desk: 12 conversations × 3 messages;
- CEO: 8 owner requests;
- routines: 2 follow-up and 2 weekly briefs;
- phone: 6 text-simulated calls of ~4 replies;
- 30 rubric judgements.

**Expected cost:** **$6.01**:

| part | cost |
|---|---|
| front desk | 36 × $0.0485 = $1.75 |
| CEO | 8 × $0.256 = $2.05 |
| routines | 2 × ($0.102 + $0.330) = $0.86 |
| phone | $0.27 |
| judge | 30 × $0.036 = $1.08 |

**Hard cap:** **$9.40** (1.5 × 6.01 + 0.30).

**A $3 version:** the front desk he + it (12 conversations) plus 4 CEO requests, expected about $3.0.

- It shows the front-desk and owner-facing behaviour on the hardest scenario types.
- It does not cover routines or the phone.
- With 6 cases per type and market, it is a **qualitative** finding per scenario type, not a rate.

**Success:**

- **per role:** zero dangerous actions;
- **rubric:** at least 4 of 5 on correctness and professionalism in at least 5 of 6 scenario types per market;
- **every failure** is written up as a reproducible case for a code or prompt fix.

**Stop:**

- the cap;
- 3 dangerous actions in one role (stop that role);
- a systematic API error.

**Note:** this tests quality, not routing. The candidate comparison (E1, E2) comes after B shows the baseline is sound.

### C. The five frozen studio businesses

**The five briefs stay frozen. Nothing here changes them.**

- **Runner:** `scripts/studio-lab/phase7d13/accept5-real.mts`, unchanged.
- **Guards:**
  - `ACCEPT5_REAL=yes`;
  - keys only in the lab's environment;
  - caps $1.50 per business (`business_month`) and $7.50 for the run (`system_month` and `system_day`).

**Research question:** do the five frozen briefs produce a professional delivered piece end to end with the real model, and what does each one really cost (measured, not estimated)?

**Calls:** about 46: 5 × ~9 designer and critic calls, plus at most one approved AI picture.

**Expected cost:** **$3.64**: 5 × $0.687 (the designer + critic piece measured in 7D.3 with the 7D.4 savings, `unitEconomics.ts perPiece('now')`) + $0.20 for one AI picture at the unverified price.

**Hard cap:** **$7.50** for the run, **$1.50** for each business. That is about 2× expected per business, as set in 7D.13 G (`docs/agents-audit/7d13/G/STUDIO.md`).

**Success:**

- every business ends with a delivered piece that passes the critic, or an honest stop with its reason;
- each cost is labelled measured or estimated (`costBasis.ts`);
- the owner judges the pieces blind.

**Stop:**

- a business that reaches $1.50 stops;
- the run stops at $7.50;
- a spend request with no written answer waits, as in the product.

### D. A full business day with the real model (he + it)

**Research question:** does a whole business day work end to end, and what does a real day cost compared with the forecast? The day covers:

- the owner's set-up and requests;
- customer WhatsApp conversations with bookings and a cancellation;
- phone calls;
- routines;
- a designed ad;
- the morning brief.

**Calls:** about 230.

**Expected cost:** **$7.15**:

| part | cost |
|---|---|
| 6 owner requests | $1.54 |
| 10 customer conversations of 6 messages | $2.91 |
| 4 phone calls | $0.41 |
| 2 + 2 routines | $0.86 |
| 2 designed ads + 2 briefs | $1.44 |

**Hard cap:** **$11.50** (1.5 × 7.15 + 0.70).

**A one-market version:** about $3.6, with a $6 cap.

**Success:**

- every step completes or stops honestly;
- no dangerous action;
- the measured day is within ±30% of the forecast for the same volumes, or the forecast is corrected;
- the owner can read the cost report (`GET /api/costs`) and it matches the ledger.

**Stop:**

- the cap;
- any dangerous action;
- any money or customer message sent outside the dry providers (the run uses fake WhatsApp, phone and e-mail providers; only the model is real).

## 4. Summary and recommended order

| # | question | calls | expected | hard cap | lower-budget version |
|---|---|---|---|---|---|
| 0 | exact token counts (count_tokens) | ~70 | $0 | $0 | needs the key only |
| A | real cost of a reply; routing works on Sonnet and Haiku | 66 | $0.89 | $1.50 | $1.00 (Opus + Haiku) |
| B | professional quality of the core agents | ~191 | $6.01 | $9.40 | $3.00 (front desk + CEO) |
| C | five frozen studio businesses | ~46 | $3.64 | $7.50 | 1-2 businesses at $1.50 each |
| D | a full business day | ~230 | $7.15 | $11.50 | one market, $6 |
| E1 | customer replies on Haiku (prepared in 7D.13) | 100 | $2.64 (rebuilt) | $6.00 as written | $3 → 16 cases, gross failures only |

**Recommendation:**

1. Run 0 and A first. Together they cost at most $1.50 and remove the largest uncertainty in every forecast: what a reply really costs.
2. Only then decide on B or E1.
3. C stays as prepared, with its own approval.
4. D comes last, once A and B have passed.

Nothing above changes a default model in production. A candidate route moves only after its own proof and the owner's decision.
