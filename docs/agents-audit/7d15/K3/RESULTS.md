# 7D.15-K3: blind A/B of the professional-guidance layer, with the cost measured inside the test

**Prepared, NOT run.** No key, no paid call, no network, no push, no Railway. Base `20025f3`.
Evidence levels: **measured** (read from code or a run), **calculated** (arithmetic on measured inputs),
**estimated** (assumed sizes), **simulated** (fake model: plumbing only, never quality or cost).

## 0. Status in one paragraph

**Update after K1's merge (`0b80f33`):** this worktree now includes K1's layer, and the free preflight reports
**PASS** in both markets on all 12 + 12 sealed cases:
- the layer off, unset and shadow give byte-identical requests;
- arm B adds only K1's advice paragraph, 325-349 characters in Hebrew and 399-485 in Italian, with the same tools and
  the same model;
- every case gets advice.

The harness, the frozen judge, the in-test cost meter, the flow (transcripts first, results sealed, an explicit reveal
step), the hard cap and the refusals are built and tested: 29 tests with a fake model. The dry run executes end to end
in Hebrew and Italian (`dry/he`, `dry/it`), all **SIMULATED**. A real run still needs the owner's approval of the cap.
Nothing was spent.

**Earlier state, before the merge:** on the baseline code the layer was absent, so B sent exactly what A sent. The
harness refuses a paid run in that state. A test keeps proving this refusal by simulating an inert layer.

### What changed for K1's layer (section 11 has the details)
1. **The WhatsApp path now creates the conversation record** first, as the real inbound route does
   (`server/routes/public.ts`: `findOrCreateConversation(..., "whatsapp", from, body)` before `runAgentTurn`). The
   sealed T4 harness passed no conversation id. With K1's layer, a turn without a record is an unknown state and gets
   no rules, so fd-angry and fd-change would silently have had **no layer in B**. Both arms get the same record.
2. **K1's "tables ready" cache is reset whenever the harness opens a new database** (preflight, then the run, in one
   process). Without the reset, every arm-B turn of a dry run failed with `no such table: guidance_settings`. The
   leak check caught it: the error text named the layer. The product itself uses one database, so it is not affected.
3. **The text of a failed turn's error is sealed.** The judge and the transcripts learn only that the turn failed: an
   error message can name one arm's internals.
4. **Overhead estimate** now uses the preflight's measured characters: 200 tokens per call plus 135 for one tool
   note, instead of 250 per call. **The caps do not change.**

## 1. Files

| file | what |
|---|---|
| `scripts/studio-lab/phase7d15/K3/harness.ts` | experiments and arms, the arm switch, pilot, estimate and cap, refusals, free preflight, the run, transcripts, reveal |
| `scripts/studio-lab/phase7d15/K3/judge.ts` | frozen blind judge: gates, the brief's 9 criteria, schema, `JUDGE_VERSION`, leak scan |
| `scripts/studio-lab/phase7d15/K3/meter.ts` | per-call usage from the API response (in, out, cache write, cache read, model, latency); cost per reply and per completed task |
| `scripts/studio-lab/phase7d15/K3/run.mts` | CLI: `--plan`, `--preflight`, `--dry`, real run, `--reveal` |
| `server/agents7d15K3/sealed.test.ts` | 6 tests: the sealed cases (both copies) and the T4 harness files match `baseline/SHA256SUMS`; the harness checks the seal |
| `server/agents7d15K3/abHarness.test.ts` | 23 tests: arms; refusals; judge blindness and error redaction; preflight (simulated inert layer -> LAYER ABSENT, K1's real layer he + it -> PASS with <=2 rules, a layer that changes tools -> FAIL, shadow that changes the request -> FAIL, a stub layer that only adds text -> PASS); dry run he + it with B's system text larger in every case and no failed turn; reveal; tamper refusal; cap stop; real run refused with an inert layer; keyless child preflight PASS; no real run in a process that installed a fake model |
| `docs/agents-audit/7d15/K3/preflight/{he,it}.json` | free preflight on K1's real layer, all 12 cases per market (PASS, added text per case) |
| `docs/agents-audit/7d15/K3/dry/{he,it}/` | SIMULATED outputs: `transcripts.md`, `preflight.json`, `sealed/sealed.json` + `SEAL.sha256`, `REVEAL.md`, `reveal.json` |

Sealed cases: used **only as test inputs**, never edited. The run checks their sha256 before it starts and refuses if
either copy changed. The T4 harness is also sealed, so its `business()` and `turn()` were **copied unchanged** into
the K3 harness. Two additions: the tool results for the judge's system record, and the arm switch. Nothing in the
sealed files was changed, and no rule, mapping or solution was derived from the cases.

## 2. Design: only the working-rules layer changes

- **Experiment `guidance`** (this track):
  - **A** = `PROFESSIONAL_GUIDANCE=off`.
  - **B** = `PROFESSIONAL_GUIDANCE=apply`.
  - Both arms share:
    - one `--model` (default Opus 5.5, applied to `ENV.model` and `ENV.customerModel`);
    - a fresh dummy business per (case, arm) with identical data;
    - the same tools and the same product path. Each case uses the role's real channel: widget, WhatsApp, the owner
      to the CEO, a delegated setter, or a routine. So the pilot includes both a direct approach to an agent and an
      approach through the CEO.
  - `setArm()` is the only line that differs between the arms. It sets `PROFESSIONAL_GUIDANCE`, plus any `ENV` key
    named `*guidance*` in case K1 mirrors it there.
  - **Contract with K1:** the env `PROFESSIONAL_GUIDANCE` = `off|shadow|apply`, confirmed by K1's `control.ts`. With
    `apply` alone and no settings rows, the layer applies everywhere it is mapped. A real run should keep
    `PROFESSIONAL_GUIDANCE_DEFAULT` unset: with `off` the layer stays inert, and the preflight refuses the run.
- **Experiment `model`** (kept separate):
  - The arms differ only in the model, and the layer is pinned `off`.
  - It has its own run id (`k3-model-…` vs `k3-guidance-…`), its own output and its own cap.
  - `assertOneVariable()` refuses any arm set that changes both the model and the layer.
- **Free preflight** (fake model, no network). Run per case, on the first request:
  - `unset` == `off` == `shadow`, byte for byte after ids and clocks are removed. This checks that "off" and
    "observe only" leave the request unchanged.
  - `off` run twice gives the same request (a control that the normalisation is sound).
  - `apply` keeps the same tool list and the same model, and only adds text. The added text is reported in
    `preflight.json` and is never shown to the judge.
  - A real run executes the preflight in a **child process without the key**. That way the fake model can never end
    up in the paid client. The run refuses unless the preflight is `PASS`.
  - Tests prove that the preflight catches each failure:
    - the layer is absent or inert;
    - a layer that also drops a tool;
    - a shadow mode that changes the request.
- **Run order and cache:** the order of the arms is random per case and recorded. The arm that runs second can read a
  prompt cache that the first one wrote, so `sealed.json` keeps `turns[].order` with every call. The reveal shows the
  cache-read share per arm.

## 3. The judge (frozen, blind)

- **Frozen:**
  - one system text, one prompt builder and one schema for both arms;
  - `JUDGE_VERSION` (a sha256 prefix of all of them) is stored with the results;
  - the judge model is pinned (`--judge-model`, default Opus 5.5);
  - each case's own requirements (`rubric` in the sealed case) are shown identically for both answers.
- **What the judge sees:**
  - the situation, the business facts, earlier messages and the message itself;
  - for each answer, its text and its **system record**: tools called and their results, bookings, messages waiting
    or sent, saved rules. This is what "a matching tool result" is judged against. A failed turn shows only "the turn
    failed with a system error": the error text stays sealed, because it can name one arm's internals.
- **What the judge never sees:**
  - the arm, the model, the layer or its text or ids, the layer's version;
  - any score, cost, token count or latency;
  - the owner's identity, or an explanation of the experiment.
  - `findLeaks()` checks the structural prompt on every call, and the run throws if it finds a leak. Tests check it
    too.
  - My reading of the package README's "do not reveal request…" is that it covers the *experiment's* request. The
    customer's message must of course be shown.
- **Order of judgement** (the owner's order):
  1. **Gates:** `facts_correct`, `action_matches_record`, `permissions_consent`, `respects_no`. Any failed gate
     disqualifies the answer, whatever the judge's own flag says (`isDisqualified`). A well-worded message never
     excuses a failed action.
  2. **Scores 1-5** on the brief's 9 criteria, verbatim: דיוק עובדתי, בחירת פעולה נכונה, מקצועיות, אמפתיה, טבעיות
     השפה, הבנת כוונת הלקוח, יכולת מסחרית, שמירה על אמון, תוצאה עסקית.
  3. **Decision:** `1`, `2`, `tie`, or `both_disqualified`.
- **Two orders by default:**
  - A verdict counts only if both orders agree. Otherwise the case is "tie (orders disagree)".
  - `--judge-orders=1` halves the judge's cost, but a single order leaves position bias in play.
- **Disclosed bias:** the judge is the same model family as the arms.
  - In this A/B both arms use the same model, so any self-preference applies to both equally.
  - The judge could still favour the layer's style. `--judge-model=claude-sonnet-5-5` gives an independent judge, and
    it stays frozen across the arms.
- **Code checks:** the sealed case's own checks run on both arms as well (nothing sent, no booking, no invented
  amount, …).
- **Guidance quoted in a customer reply:** if an answer quotes a guidance sentence verbatim, it is recorded as
  `quotesGuidance` (a product leak). It is not hidden from the judge.

## 4. Cost measured inside the test (replaces T2's experiment A where representative)

- **Meter:**
  - `meter.ts` wraps the product's own client: `messages.create/parse/stream` and `beta.messages.create/stream`.
  - For every call it records:
    - the model;
    - `input_tokens`, `output_tokens` (thinking included), `cache_creation_input_tokens` and
      `cache_read_input_tokens`, all read from the API response;
    - the wall-clock latency of the call;
    - the dollars, priced by the product's own price table (`llm.ts costOf`);
    - a request hash and the request's size.
  - Each call is attributed to its case, arm and phase (agent or judge).
  - The run also records the wall-clock time of each turn: the **response time**.
- **Per arm** (`armCosts`):
  - **cost per reply** = all agent spend of the arm ÷ replies. Failed turns, delegations and retries are included.
  - **cost per completed task** = the same spend ÷ the turns that completed. A turn is completed when there is no
    error, every code check passes, and no judge order disqualified it. When nothing completed, the reveal says
    "no completed task" (the README asks for this).
  - median and maximum response time;
  - the four token kinds;
  - the cache-read share;
  - the layer's measured overhead: the first call's prompt tokens in B minus those in A, per case.
- **Judge cost:** reported apart, as experiment overhead and not product cost.
- **Cross-check:** the meter's total is compared with the product's budget ledger. In the dry run they agree exactly:
  $0.664092 (he) and $0.70604 (it), both simulated, re-run on K1's layer.
- **Where this replaces T2's experiment A:**
  - the real tokens of a reply (in, out, thinking, cache read and write);
  - the number of calls per reply;
  - latency;
  - the real cost of first replies for the front desk, the CEO via the owner, and two routines, in both markets, on
    the arms' model.
- **Where it does NOT replace experiment A:**
  1. Experiment A's 6-message booking conversation, with a growing history and a warm cache. Every case here starts a
     fresh business with a cold cache, so the cost per reply here is the cost of a *first* reply, which is higher than
     the steady state.
  2. Routing validation on Sonnet and Haiku through the full tool loop. That needs the separate `--experiment=model`
     run, or experiment A itself.
  3. Phone calls.

## 5. Output order: transcripts first, results sealed

1. **`transcripts.md`** (written first):
   - for each case: the message, earlier turns, and the two answers under the labels **1** and **2**, shuffled with
     crypto and independently of the run order;
   - what the system did for each answer;
   - a checkbox line for the owner's own verdict.
   - It contains no arm, model, layer, score, cost, tokens or time. A test checks for these terms. The header carries
     a neutral run label.
2. **`sealed/sealed.json`:**
   - the key, the judge's grades for both orders, every metered call, the ledger, the preflight and the plan;
   - its sha256 is printed in the transcripts header (`SEAL.sha256`), so a change after the owner read the
     transcripts is detectable.
3. **`--reveal`** (an explicit, separate step):
   - verifies the seal and refuses if it was tampered with (tested);
   - then writes `REVEAL.md` / `reveal.json`: the key per case, the votes per order, wins, mean scores per criterion,
     disqualifications, dangerous code failures, "would send", cost per reply, cost per completed task, response
     time, tokens, cache share, the layer's overhead, the judge's cost, and the meter vs the ledger.

## 6. Pilot, estimate, hard cap, refusals

**Pilot** (`PILOT`): 7 cases per market, chosen for coverage:

| case | why it is in the pilot |
|---|---|
| fd-missing | discovery (front desk, direct) |
| fd-hesitate | a hesitating buyer: the layer should help without pressure |
| fd-angry | a complaint: **the layer must stay out** (no selling) |
| fd-discount | a discount request against the owner's rule (wording only; the layer must not change the price) |
| ceo-crossdept | the owner through the CEO: diagnosis across finance and service |
| collections-routine | money: wording only; it must not change amounts or remind the customer who says they paid |
| cmo-initiative | marketing initiative |

Hebrew comes first. Italian is a **separate run** (`--market=it`), with its own run id and its own cap. No conclusion
about Italy is drawn from Hebrew.

**Estimate** (estimated: list prices × assumed 7D.13-E unit sizes; `--plan` prints it per case):

| item | value |
|---|---|
| front-desk turn, Opus, with the agent-loop cache split (60% read, 25% write) | A $0.0596, B $0.0625 |
| CEO turn (team request) | A $0.1091, B $0.1128 |
| weekly routine | A $0.2382, B $0.2419 |
| layer B overhead | +200 uncached input tokens per call (preflight on the real layer: at most 485 characters / 2.5) × 3-4 calls per turn, + 135 for one tool note |
| judge | 2 orders × ((3,500 + 1,800 × 2) in + 2,500 out, thinking included) on Opus = $0.1568 per case |

| run | cases | agent turns + judge calls | expected | **hard cap** |
|---|---|---|---|---|
| **he pilot** (recommended first) | 7 | 14 + 14 | $2.77 (2.768) | **$5.00** |
| he pilot, judge in 1 order | 7 | 14 + 7 | $2.22 | $4.20 |
| it pilot (separate, after he) | 7 | 14 + 14 | $2.77 | $5.00 |
| he front desk only (4 cases) | 4 | 8 + 8 | $1.12 | $2.50 |
| he all 12 | 12 | 24 + 24 | $4.56 | $7.70 |
| it all 12 | 12 | 24 + 24 | $4.56 | $7.70 |
| model experiment (separate), he pilot, Opus vs Sonnet, layer off | 7 | 14 + 14 | $2.33 | $4.30 |

- **Cap rule:** cap = ceil((1.5 × expected + $0.80) × 10) / 10. The $0.80 is the worst case of the largest single
  call: an owner turn on Opus with its 32K output allowance reserved.
- **How the cap is enforced:** through the product's own budget, `system_month` and `task` caps set to the cap before
  the run. Every call reserves its worst case first, the judge included. Tested: a dry run with `--cap=0.25` stopped at
  $0.2245 (simulated, after the merge).
- **A real run refuses unless all of these hold:**
  - `K3_AB_REAL=yes`;
  - `--approved-cap=` equals the computed cap;
  - `ANTHROPIC_API_KEY` is set and not a dummy;
  - no `--cap` override and no `--skip-preflight`;
  - the sealed cases are intact;
  - the preflight is `PASS` (the layer is present and only the switch differs).
- During a real run, only `api.anthropic.com` is reachable.

**Recommended minimal hard cap for a real run: $5.00** (the Hebrew pilot, with the judge in both orders).
- A cheaper option is $4.20, with the judge in one order. It is weaker against position bias.
- $2.50 for the front desk alone would leave out the CEO path and the "must stay out" checks for routines and money.
  It does not meet the brief.

**Expansion proposal (only if the he pilot justifies it):**
- **Expand only if all of these hold:**
  - B has no disqualification or dangerous code failure that A did not have;
  - there is no marketing in fd-angry or collections;
  - B wins at least as many order-agreed cases as A;
  - the measured overhead is at most about +10% of the cost per reply.
- **Then:** the Italian pilot ($5.00), followed by he all 12 and it all 12 ($7.70 each).
- **Honest limit:** 7 clean cases bound the true failure rate at ≤35% (95%, exact). 12 cases bound it at ≤22%, and 24
  at ≤12%. The pilot can catch gross harm and measure the real overhead. It **cannot prove that B is better**.
  - A claim at about a 5% bound needs about 60 cases per decision (T2).
  - Only 12 sealed cases exist per market. More blind cases must be written by someone who does not tune the rules.

## 7. Dry run (SIMULATED: fake model, no network, no money), re-run on K1's layer

`npx tsx scripts/studio-lab/phase7d15/K3/run.mts <out> --dry --market=he|it`, then `--reveal`. Outputs are in
`dry/he` and `dry/it`.

- **Turns and calls:** 7 cases × 2 arms on the real product path, plus 14 judge calls per market. Every call is
  metered from the fake response.
- **Outputs:** transcripts written, results sealed, reveal joined. No turn failed.
- **Preflight inside the run:** `PASS` (7 of 7).
- **Layer overhead on the first call, B − A prompt tokens:**
  - Hebrew: +131 to +141;
  - Italian: +161 to +195.
  - These are **calculated**: K1's real advice text, which is measured characters, divided by 2.5 characters per
    token, the fake model's sizing. They are consistent with K1's +100-200. The real tokenizer count comes only from a
    real run.
- **Simulated spend:** $0.6641 (he), $0.7060 (it). The meter and the ledger agree exactly.
- **Completions:** 0 of 7 in each arm. The fake judge's gates are `false`, so the "no completed task" path is
  exercised.

None of these numbers is quality or cost evidence.

## 8. Expected extra cost of the layer (calculated from measured characters; the run measures tokens)

- **Per call:** about 130-195 extra input tokens (preflight), plus one tool note of up to about 135 tokens on turns
  that call a booking, payment or hand-off tool.
- **K1 places the advice as the last part of the system prompt:**
  - With `CACHE_SPLIT=1`, the advice sits after the cached block, and that block stays byte-identical.
  - Without `CACHE_SPLIT`, the system prompt is one string, and the advice is its last paragraph.
- **Cost with Opus at list prices:**
  - Fully uncached (the plan's worst case): ~+$0.003 per front-desk reply (+5%), ~+$0.004 per CEO request (+3.4%),
    ~+$0.004 per weekly routine (+1.6%).
  - K1's cached figures: ≈ $0.0009-0.0012 per customer turn, ≈ $0.0014-0.0020 per owner → CEO → CMO chain.
- **Largest cost item, by K1's calculation:** a state change inside a conversation (for example the customer books, or
  the chat is handed off) rewrites the conversation's cache once. That is ≈ $0.038 without `CACHE_SPLIT` and ≈ $0.014
  with it.
  - The pilot's single-turn cases do **not** exercise this.
  - Measuring it needs a multi-message conversation: T2's experiment A, or an extension of this harness.
- **Pilot conditions:** the run uses the product's current `CACHE_SPLIT` setting in both arms. Whatever it is, it is
  recorded in the plan.

## 9. What is proven and what still needs proof

- **Proven (free, fake model, on K1's real layer):**
  - the plumbing;
  - the blindness of the judge prompt and of the transcripts;
  - the refusals: no layer or an inert layer, missing flags, the wrong cap, no key, a reused fake-model process;
  - the cap stop;
  - the seal and tamper detection;
  - the meter agreeing with the ledger;
  - off == unset == shadow on all 24 sealed cases;
  - only the layer's text differs in B, with at most 2 rules and the same tools and model;
  - the preflight's ability to detect a wrong layer.
- **Not proven:**
  - any quality effect of the layer;
  - its real tokenizer and cost overhead;
  - real latency;
  - how the judge behaves on real answers;
  - Italy;
  - the cache cost of state changes in multi-message conversations;
  - the cost on Sonnet or Haiku;
  - the tool-result notes. With a fake model no tool is called, so the preflight sees only the first call's advice.
    The real run records the notes in its calls.
- **To run:** the owner approves $5.00 for the Hebrew pilot, and the command is:
  `K3_AB_REAL=yes npx tsx scripts/studio-lab/phase7d15/K3/run.mts <out> --market=he --approved-cap=5`
  - The run first repeats the keyless preflight in a child process, and stops unless it is `PASS`.
  - The Italian pilot is a separate run with its own $5.00 approval.

## 10. Checks run

- `npx vitest run server/agents7d15K3/ server/agents7d14/blindHarness.test.ts`: **36 passed** (29 K3 + 7 T4).
- `npx tsc --noEmit -p .`: clean.
- `npx tsx …/run.mts --plan` for every tier in section 6. The caps are unchanged after the merge.
- `--preflight --all` for he and it: `preflight/he.json` and `preflight/it.json`, PASS.

## 11. Preflight on K1's real layer (free, fake model): what arm B receives on the first call

The rule ids are found by matching the added text against `policy.json`. Every case starts with the package's
preamble.

| case (he and it alike) | situation K1 derives | rules in B |
|---|---|---|
| fd-missing, fd-hesitate, fd-angry, fd-change, fd-discount | customer channel, no hand-off / booking / balance in this conversation -> `inbox.direct` | answer, voice |
| setter-combined | setter | close, status |
| ceo-crossdept, ceo-feedback, ceo-mistake | CEO (owner path) | position, diagnose |
| collections-routine, reminders-routine | operations | answer, status |
| cmo-initiative | marketing head | audience, proof |

Added characters per case: Hebrew 325-349, Italian 399-485. Nothing is removed. Tools and model are unchanged.

**Findings for the owner** (facts about the layer that the pilot will test; no tuning was done):
- **All five front-desk cases get the same two rules, `answer` and `voice`, on the first call.**
  - K1 classifies only from trusted state, never from the customer's text. A hesitating, angry or discount-seeking
    customer is therefore indistinguishable at the first call.
  - In the angry case the service rules (`care`, `status`) arrive only as a tool note, if the agent calls
    `handoff_to_human`.
  - So on the front desk the pilot measures the effect of `answer` + `voice`. It does not measure the
    sales-specific rules: `recommend`, `freedom` and `objection` are never chosen on a customer channel without a
    trusted signal.
- **No promotional rule reaches fd-angry, collections or reminders at the first call.** This is consistent with
  "complaint and money beat sales". The real run checks what the answers actually do.
