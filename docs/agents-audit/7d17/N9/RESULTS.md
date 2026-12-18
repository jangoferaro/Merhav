# 7D.17 N9: results (economics, part 6; next real test, part 7)

This was local work only. No paid call was made, no network was used, and nothing was pushed. Prices, plans,
Railway and customer data were not touched. No product file was changed, and there are no shared-file edits.

**Files added:**

| path | what it holds |
|---|---|
| `scripts/economy7d17/pilot.ts` | the 7D.16 pilot read back from `sealed.json`: deduplication of the meter's echo rows, reconciliation with the ledger, per-role figures, cache facts, forecast calibration, judge cost |
| `scripts/economy7d17/costModel.ts` | the cost of a customer reply turn by turn (cold or warm, CACHE_SPLIT, Sonnet and Haiku); unit costs; the $219 revenue check; the busy business rebuilt; Business-plan scenarios; break-even per reply |
| `scripts/economy7d17/measure.ts` | **the measurement harness**: the `CostRecord` schema, `cacheState`, `priceCheck`, `aggregate`, `coverage`, `fromPilot` and `fromUsageRows` |
| `scripts/economy7d17/nextTest.ts` | 13 fresh scenarios (S4 covers 5 payment-provider states) and 3 options with stages, costs, caps and confidence bounds |
| `scripts/economy7d17/build.mts` | writes `numbers.json` |
| `server/economy7d17N9/economics.test.ts` | the tests for all of the above |
| `docs/agents-audit/7d17/N9/numbers.json` | every number in the documents below |
| `docs/agents-audit/7d17/N9/ECONOMICS.md` | the economics |
| `docs/agents-audit/7d17/N9/NEXT-REAL-TEST.md` | the plan for the next real test |
| `docs/agents-audit/7d17/N9/SUMMARY.he.md` | Hebrew summary |

**Verification:**

- `npx vitest run server/economy7d17N9/economics.test.ts`: **15 of 15 tests pass.**
- `npx tsc --noEmit -p .`: clean.

## Proven (from stored data and the code)

### 1. The pilot's 100 recorded calls are 50 real calls

- **What the 100 rows hold:** 36 agent calls and 14 judge calls, each recorded twice.
- **The 36 agent duplicates** come from `stream`, which goes through `create`. They carry 0 tokens and $0.
- **The 14 judge duplicates** come from `parse`, which also goes through `create`. They carry the full usage.
- **The duplicates are exactly the judge's cost.** The shown $1.9454 minus the real $1.4760 leaves $0.4694, which is the
  judge total to the cent. So the owner's hunch is right: the excess comes from counting the judging twice.
- **The real calls match the product's budget ledger** to $0.000001.
- **Pricing matches the product.** Every stored call re-prices with `server/llm.ts` `costOf`, using the product's own
  prices.

### 2. Cache behaviour in the pilot (measured)

- **First calls were always cold.** Not one first call read the cache.
  - This held even for conversations with identical system text and tools, sent minutes apart.
  - In today's default setup, the shared prompt prefix is re-written at $5 per million tokens for every new
    conversation.
- **Tool-loop calls were warm.** They read 92% of their prompt from the cache.

### 3. Measured cost per reply or task (he, guidance off)

| agent | cost per reply or task | prompt and output | wall time |
|---|---|---|---|
| front desk | $0.0338 | 5.3K-token prompt, 271 output tokens | 4.3 s |
| CEO | $0.1035 | 15.4K-token prompt (49 tools) | 10.8 s |
| collections routine | $0.0696 | (it did not finish its task) | 16.8 s |
| CMO with one delegation to social | $0.1578 | delegation: $0.0702 | 55.6 s |

**Output was far below earlier assumptions.** The front desk wrote 186–394 output tokens per reply. The earlier
assumptions were 933–1,500.

**The pilot's own plan over-estimated its cost:**

| | plan | measured | ratio |
|---|---|---|---|
| agent work | $1.69 | $1.007 | 0.59× |
| judge | $1.10 | $0.469 | 0.43× |

### 4. The $219.16 revenue figure

It is the average of the Business plan price in the two markets:

- Israel: ₪949 including VAT, which is $223.40 net.
- Italy: €199, which is $214.92.

The prices come from `shared/plans.ts`. The exchange rate is estimated. The figure contains no end-customer payment
money.

**Payments decision:** no forecast in the repo counts processing revenue or processing cost on end-customer payments.

### 5. The "busy" business cannot exist on the Business plan

It needs 4,185 AI replies against an allowance of 4,000, and 277 team tasks against 200. This repeats 7D.14 T2's finding,
recomputed here.

## Calculated or estimated (not proven)

**Customer reply** (estimated; the measured anchors reproduce the pilot at $0.0339 against the measured $0.0338):

| case | he | it |
|---|---|---|
| central | $0.031 | $0.034 |
| all cold | $0.043 | $0.048 |
| all warm | $0.019 | $0.020 |
| with CACHE_SPLIT | $0.018 | $0.019 |

**The busy business, monthly model cost:** central $180.83, all cold $225.81, pessimistic $273.68, with CACHE_SPLIT
$133.80.

- Only $30.49 of the central figure is directly measured.
- Gross margin after services (at unverified prices) and our card fee: −2% central, −23% all cold, +19% with CACHE_SPLIT.

**Business plan in realistic use:**

| use | gross margin (he / it) |
|---|---|
| typical, 45% of the allowances | 53% / 51% (all cold: 44% / 42%) |
| full allowance | 0% / −4% (all cold: −20% / −25%) |

**Reaching a 70% margin:**

- At typical use, it needs a customer reply at $0.006–0.008 or less.
- At full allowance, it is unreachable, because the other lines and the services already exceed 30% of revenue.

**The risk.** The risk is a thin or negative margin for heavy Business users, with no cap set. It is not the earlier
"$424 against $219".

**What would move it** (all decisions, none taken here):

- a proven cheaper model for customer replies;
- CACHE_SPLIT, once measured;
- the real share of cold messages;
- service prices checked at the source;
- the CEO's 49 tool definitions;
- an owner-set monthly cap per business.

## Not yet measured (listed by `coverage()` on the pilot data)

- a later turn in a conversation, warm or cold;
- a conversation of four or more messages;
- any Italian call;
- a retry;
- a failed or unknown call;
- a completed booking;
- CACHE_SPLIT on a real model;
- a real month of usage.

The product's `usage` table does not record latency, turn index, attempt number or parent task. Adding them to
`recordAttempt` is proposed but not done: `server/llm.ts` is a shared file under the studio freeze.

## Next real test (not run)

Three options, all with judging priced separately:

| option | expected cost | hard cap | scenario runs |
|---|---|---|---|
| Minimal | $6.39 | $12.10 | 21 |
| Balanced (recommended) | $18.18 | $29.80 | 57 |
| Comprehensive | $63.51 | $98.70 | 166 |

- **Every option needs a new owner approval.** The cap approved so far is $5.
- **Dependencies first:** the collections isolation fix, the payments provider layer and a fake provider, the service
  states, time zones, the front-desk booking flow, the harness fixes (meter, judge facts, blinding, verdict categories,
  known-answer probes), and the guidance selection fix (stage 3 only).
- **What the options can show:** one or two runs per cell show only whether an agent can do the task at all. A
  reliability rate needs 14 or more straight passes per path for 80%, and 29 for 90%.

## Notes

- **Worktree reset.** The worktree started on an unrelated branch with a clean tree, so it was reset to `4f3e541`, as
  RULES.md asks.
- **No baselines changed.** No existing test expectation, request baseline or frozen studio file was changed.
