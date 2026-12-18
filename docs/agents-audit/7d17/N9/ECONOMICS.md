# 7D.17 N9 — Economics (brief part 6)

No paid call, no network, no price or plan change. All figures come from `docs/agents-audit/7d17/N9/numbers.json`,
which `npx tsx scripts/economy7d17/build.mts` writes. The checks are in `server/economy7d17N9/economics.test.ts`
(15 tests).

**Tags.** Every number carries one of three tags:

- **measured**: read from the usage of a paid run, or from the code.
- **calculated**: arithmetic on measured numbers only.
- **estimated**: at least one assumption is involved. Each assumption is named.

**Prices.** Prices are not copied into this document. They come from `server/llm.ts` through `costOf()`:

- Opus 5.5 input: $4 per million tokens.
- Output: $20 per million tokens.
- Cache write: $5 per million tokens.
- Cache read: $0.20 per million tokens.

A test re-prices every stored pilot call with these prices and matches each one to $0.000001.

**Payments decision (7D.17, binding).** We do not process end-customer payments. Each business connects its own
provider, and the money goes straight to the business.

- **What I checked.** I searched for any revenue or cost that depends on end-customer payments:
  - `scripts/studio-lab/phase7d13/E/forecast.ts`
  - `scripts/studio-lab/phase7d14/T2/economics.ts`
  - `server/economy7d14/margins.ts`
  - `shared/plans.ts`
  - `shared/addons.ts`
- **Result: none exists.** No forecast has a take rate, an application fee, or processing revenue or cost.
- **The one card fee in these models** is 3% (estimated) on our own subscription charge. The decision leaves that
  charge unchanged, so the fee stays.
- **Provider fees.** The connected provider's fees are paid by the business, not by us.
- **Model cost of the decision.** With a provider connected, the collections agent makes a few extra tool calls (create a
  link, read a status). These are priced inside the routine unit. Checking provider webhooks is code, not model work.

## 1. The measured pilot, corrected (7D.16 he pilot, Opus 5.5, cold cache, single message)

### Why the record shows 100 calls when 50 were made, and $1.945 when $1.476 was spent

I read this from the code. The stored rows match it exactly (`scripts/economy7d17/pilot.ts`, tested).

**How the extra rows arose.** The K3 meter wraps `messages.create`, `messages.parse` and `messages.stream`. Two SDK
paths pass through two of these wrappers:

- **Agent calls (streamed).** `messages.stream()` sends its request through `messages.create({stream:true})`
  (`@anthropic-ai/sdk/lib/MessageStream.js:171`).
  - The stream wrapper records the call with its usage.
  - The create wrapper records it a second time, with no usage: 0 tokens, $0, about 0.55 s (the time to the response
    headers).
  - Result: **36 extra rows, all agent calls, $0 in total.**
- **Judge calls (parsed).** `messages.parse()` is `this.create(...).then(parse)` (`resources/messages/messages.js:297`).
  - Both wrappers record the call with the full usage.
  - Result: **14 extra rows, all judge calls, worth exactly the judge total.**

**The row count.** 36 + 36 + 14 + 14 = 100 rows, for 36 + 14 = **50 real calls**.

**The dollars.**

- What the record shows: $1.0066 agents + 2 × $0.4694 judge = **$1.9454**.
- What was really spent: $1.0066 + $0.4694 = **$1.4760**. This equals the product's budget ledger to $0.000001.

The owner's reading is right: the whole $0.469 excess is the judging counted twice. The doubled agent rows added $0.

The meter fix itself belongs to the harness track. This track only reads the stored rows.

### Per role (measured; arm A = the product as shipped, guidance off)

| role (he) | arm | calls | $ per reply/task | first call $ | first-call prompt tokens | first-call output | loop calls, $ each | delegate $ | wall s / reply | call latency p50 / max s |
|---|---|---|---|---|---|---|---|---|---|---|
| frontdesk (4 replies) | A | 5 | **$0.0338** | $0.0321 | 5,331 | 271 | 1, $0.0070 | – | 4.3 | 3.2 / 5.1 |
| frontdesk | B | 5 | $0.0411 | $0.0388 | 6,374 | 345 | 1, $0.0093 | – | 5.2 | 4.4 / 4.6 |
| ceo (owner request) | A | 3 | **$0.1035** | $0.0783 | 15,356 (49 tools) | 76 | 2, $0.0126 | – | 10.8 | 1.3 / 8.2 |
| ceo | B | 3 | $0.1075 | $0.0808 | 15,860 | 76 | 2, $0.0133 | – | 11.3 | 1.7 / 8.2 |
| collections (routine) | A | 4 | **$0.0696** | $0.0324 | 5,729 | 188 | 3, $0.0124 | – | 16.8 | 2.8 / 9.3 |
| collections | B | 5 | $0.0767 | $0.0325 | 5,960 | 133 | 4, $0.0111 | – | 21.5 | 2.4 / 11.7 |
| cmo (+ social delegate) | A | 6 | **$0.1578** | $0.0282 | 4,596 | 263 | 3, $0.0198 | $0.0702 | 55.6 | 5.8 / 28.2 |
| cmo (+ social delegate) | B | 5 | $0.1918 | $0.0336 | 5,415 | 326 | 2, $0.0269 | $0.1044 | 72.5 | 9.6 / 42.5 |

**What these rows show about the cache (measured):**

- **No first call ever read the cache.** That holds for all 16 first calls.
- **The shared prompt is not reused across conversations today.** Two pairs of conversations had byte-identical system
  text and tools, and each was sent within minutes of the other. The second conversation of each pair still wrote its
  whole prefix again (5,289 and 6,332 tokens) and read 0 tokens.
  - The reason: the only cache breakpoint sits after the conversation's own messages. This confirms 7D.14 T3's code
    reading.
- **Tool-loop calls inside a turn are warm.** 92% of their prompt was read from the cache, at about $0.007–0.027 a call.
- **What drives a reply's cost.** A cold first call costs 25× more per prompt token than a warm one ($5 against $0.20 per
  million).

**Output is far below what earlier forecasts assumed (measured).**

- The front desk wrote 186–394 output tokens a reply, thinking included.
- 7D.13 E assumed 1,500. 7D.14 T2 assumed 933 a turn.
- This is the largest correction to the earlier forecasts.

**The pilot's own forecast was too high (measured against plan).**

- Agent work: planned $1.69, measured $1.007. That is 0.59× the plan.
- Judge: planned $1.10, measured $0.469. That is 0.43× the plan.
- The next test is therefore priced on measured per-call means, not on the 7D.13 unit sizes.

## 2. One customer reply, rebuilt on measured anchors (`costModel.ts`)

**What is measured and what is assumed.**

- **Measured anchors** (pilot, arm A): prefix 5,331 tokens, output 271 a call, loop write 425, loop output 206.
- **Estimated:**
  - 6 messages a conversation;
  - 0.83 extra tool calls a reply (7D.14 T2's simulated booking conversation);
  - the history grows by 400 tokens a turn (simulated characters ÷ 2.05);
  - the Italian prefix is ×1.17. This factor is calculated from measured request sizes.

**The model reproduces the pilot.** It returns $0.0339 for the pilot's reply shape; the pilot measured $0.0338.

| case | he | it | tag |
|---|---|---|---|
| first message, cold, no tool call | $0.0321 | $0.0366 | calculated |
| 6-message booking, **every message cold** (WhatsApp gaps > 5 min) | $0.0434 | $0.0481 | estimated |
| 6-message booking, half the follow-ups warm (**central**) | **$0.0311** | **$0.0340** | estimated |
| 6-message booking, all follow-ups warm | $0.0188 | $0.0199 | estimated |
| central, output ×2 (booking turns may think longer) | $0.0399 | $0.0428 | estimated |
| central, history +800 tokens/turn (thinking carried) | $0.0347 | $0.0375 | estimated |
| central + `CACHE_SPLIT` with the business prefix warm (85% stable assumed; switch **off**, never run on a real model) | $0.0184 | $0.0191 | estimated |
| central on Sonnet 5.5 (route not proven) | $0.0155 | $0.0170 | estimated |
| central on Haiku 5.5 (route not proven) | $0.0008 | $0.0009 | estimated |

**Comparison with earlier figures** (all estimated):

| source | cost per reply |
|---|---|
| 7D.13 E | $0.090 |
| 7D.14 T2 | $0.0485 |
| this rebuild, cold | $0.046 |
| this rebuild, central | $0.033 |

**Range of a reply:** $0.019–0.048 (estimated).

**What is still unmeasured:**

- any later turn of a conversation;
- any Italian call;
- a booking turn;
- any retry.

## 3. The $424 business against $219 of revenue, re-examined

### Where $219.16 comes from (verified)

It is the average of the two markets' **Business subscription** in `shared/plans.ts`:

| market | price | conversion | in dollars | tag |
|---|---|---|---|---|
| Israel | ₪949 including VAT | ÷ 1.18, then ÷ ₪3.6 | **$223.40** | calculated |
| Italy | €199 before IVA | × $1.08 | **$214.92** | calculated |

- The exchange rates are 7D.13 E's assumption (estimated).
- The figure includes no end-customer payment money, consistent with the payments decision.

### What "busy" was

The 7D.13 E profile assumed:

- 3,600 customer replies;
- 65 phone calls;
- 200 owner requests;
- 77 routine runs;
- 40 designed ads.

That needs **4,185 AI replies against the 4,000 allowed, and 277 team tasks against the 200 allowed.** The product
refuses the excess: it hands the conversation to a person or returns `err.planTeamLimit` (`agents.ts:606-618`). So
**the $424 business cannot exist on the Business plan.** Cut to what the product lets through, its volumes are 3,415
customer replies and 200 team tasks (calculated, 7D.14 T2).

### Bridge (monthly model cost on Opus 5.5)

| step | model $ | tag |
|---|---|---|
| 7D.13 E: E's volumes and sizes, no cache | $424.46 | estimated |
| cut to the plan's allowances | $393.55 | calculated |
| 7D.14 T2: rebuilt request sizes, product cache, 400 thinking tokens a call assumed | $253.87 | estimated |
| **7D.17: measured pilot units, central** | **$180.83** | measured $30.49 + estimated $150.34 |
| 7D.17: every customer message cold | $225.81 | estimated |
| 7D.17: pessimistic (all cold, output ×2, history +800) | $273.68 | estimated |
| 7D.17: central + `CACHE_SPLIT` (switch off today, unmeasured) | $133.80 | estimated |

**How the 7D.17 central figure is built (per unit):**

| unit | cost | tag | basis |
|---|---|---|---|
| customer reply | $0.0325 | estimated | from measured parts |
| owner request | $0.139 | estimated | 50% assumed to delegate once; CEO alone measured $0.1035, a delegation measured $0.0702 |
| daily routine | $0.0696 | measured | n = 1; this run made no reminder (blocked) |
| weekly routine | $0.314 | estimated | CEO + 3 delegations |
| designed ad | $0.687 | measured | 7D.3 |
| phone and the small content lines | unchanged | estimated | 7D.14 T2 / 7D.13 E |

**Most of the month is still estimated.** Only $30 of the $181 is directly measured. The customer-reply line ($111) is
built from measured parts but rests on assumed conversation shapes.

**Against revenue,** central case:

| item | amount | tag |
|---|---|---|
| model | $180.83 | estimated |
| services (picture, voice, phone) | $36.40 | unverified prices |
| card fee on our subscription, 3% | $6.57 | estimated |
| **total** | **$223.80** | estimated |
| revenue | $219.16 | calculated |
| **gross margin** | **−2%** | estimated |

The same margin in the other cases:

| case | gross margin |
|---|---|
| all cold | −23% |
| pessimistic | −44% |
| with `CACHE_SPLIT` | +19% |

### The Business plan in realistic use (7D.14 T2's construction, measured units)

| share of the allowances used | cache | model $ | services $ | total $ | margin he / it |
|---|---|---|---|---|---|
| typical 45% | central | 81.4 | 16.8 | 105.0 | **53% / 51%** |
| typical 45% | all cold | 101.6 | 16.8 | 125.2 | 44% / 42% |
| busy-realistic 75% | central | 135.1 | 28.1 | 169.8 | 24% / 21% |
| busy-realistic 75% | all cold | 168.7 | 28.1 | 203.5 | 9% / 5% |
| full allowance 100% | central | 179.7 | 37.4 | 223.8 | 0% / −4% |
| full allowance 100% | all cold | 224.6 | 37.4 | 268.7 | −20% / −25% |

**The most one customer reply may cost** (calculated from the above):

| target | most a reply may cost |
|---|---|
| typical use, 70% margin | **$0.0078 (he) / $0.0063 (it)** |
| typical use, 50% margin | $0.037 / $0.034 |
| full allowance, 0% margin | $0.032 / $0.030 |
| full allowance, 70% margin | unreachable: the other lines plus services already exceed 30% of revenue |

### What the risk really is

1. **It is not "$424 against $219".** That business is beyond the plan's allowances and was priced with no cache and
   five times the measured output.
2. **The real risk is margin, not loss.**
   - A Business customer in typical use leaves about 51–53% gross margin on Opus today, or 42–44% if most messages
     arrive cold. That is below a 70% target (estimated).
   - A customer who uses the whole allowance is at about break-even, or loses up to about 25% when conversations are
     cold (estimated).
   - Nothing caps this today. The budget engine supports a `business_month` cap, but none is set. 7D.14 T3 lists
     per-plan caps for the owner to decide.
3. **What moves it, largest first.** These are all decisions or measurements; none is made here.
   - **Customer-reply cost:**
     - a cheaper model route, once proven (E1);
     - `CACHE_SPLIT`, which could cut a cold reply from ~$0.032 to ~$0.010 (calculated from the measured first call with 85% of its prefix read instead of written; the 85% is estimated) when the business's prefix is warm.
       It is off and has never been run on a real model.
   - **The share of cold messages.** This is real traffic behaviour, unmeasured.
   - **Services, $37.40 at full allowance.** That is 17% of revenue, at prices never checked at the source.
   - **The CEO's 49 tool definitions,** a 15.4K-token prefix (measured), sent on every owner request.
   - **Owner decisions:** a monthly cap per business, and allowances or prices. These are not changed here (no approval).
4. **The largest unknowns:**
   - the cost of later turns;
   - output on booking turns;
   - the warm share;
   - Italian calls;
   - retries;
   - a real usage month.

## 4. The measurement plan: real cost per role and task

### The free tooling: `scripts/economy7d17/measure.ts`

**The record.** `CostRecord` is one billed attempt. It carries:

- market, role and task kind;
- task id, conversation id, turn and call index;
- the gap since the previous turn;
- parent task and delegation depth;
- attempt number and retry reason;
- call outcome and task outcome;
- the four token counts and the dollars;
- latency and turn wall time;
- the state changes the run verified (for example "booking" or "draft").

**The tools around it:**

- `cacheState()` classifies each call as cold, warm or partial.
- `priceCheck()` re-prices every record with `costOf`.
- `aggregate()` reports, per market, role and task:
  - $ per task, and **$ per finished task** (failures included);
  - calls per task;
  - cold against warm $ per call;
  - the delegation, retry and failure shares of the dollars;
  - latency p50, p90 and maximum;
  - first-turn against later-turn $ per reply.

  Delegated calls are charged to the task they serve.
- `coverage()` lists which required measurements exist so far.
- **Two adapters:**
  - `fromPilot()` reads the 7D.16 sealed record. Its coverage: cold first reply yes; delegation yes; latency yes; failed
    action yes (collections). No warm later reply, multi-turn conversation, retry, failed call, Italian call or booking.
  - `fromUsageRows()` reads the product's own `usage` table.

**What the product's metering does not record.** It has no latency, conversation or turn index, attempt number or
parent task. Until it does, the test runner must fill these fields, as the K3 meter does.

- Adding them to `server/llm.ts recordAttempt` is a small product change. It touches a shared, studio-frozen file, so it
  is left as a proposal.

### What each run must measure

| what | how | where |
|---|---|---|
| ongoing conversation | 6-message conversations; $ per reply by turn index | S1, S7 (`NEXT-REAL-TEST.md`) |
| cold vs warm cache | one S1 conversation per market with a **6-minute pause** before message 4; others with no pause | stage 0 |
| cross-conversation cache | two S1 conversations of the same business within 5 minutes, `CACHE_SPLIT=1` in the lab only, against the same pair with it off | stage 0 (balanced and up) |
| delegations | `parentTaskId` and depth; the delegation share of a task's dollars | S5, S6, S2 |
| retries | attempts from `sendState.ts`'s probed fetch (7D.16 M1) copied into `attempt`; the loop's re-sends of tool input that did not parse (`llm.ts`) | all |
| failed calls and actions | `callOutcome`; `taskOutcome = failed_action` (provider unavailable, revoked connection); report $ per finished task | S4c, S4d |
| latency | per call, and wall time per turn; p50 and p90 per role | all |
| per role and task | `aggregate()` keyed `market/role/taskKind` | all |

**After launch.** The same `aggregate()` runs over a real month of `usage` rows (`fromUsageRows`). That replaces the
estimated usage shares (20/45/75/100%) with measured ones. No paid call is needed for that.
